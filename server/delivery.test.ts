import { describe, expect, it, vi } from "vitest";
import { getTableName } from "drizzle-orm";
import {
  DeliveryDomainError,
  conflictFromDeliveryDatabaseError,
  readOrderDeliveryStatus,
  recordDelivery,
} from "./delivery.js";
import { deliveryRouter } from "./delivery.router.js";

describe("conflictFromDeliveryDatabaseError", () => {
  it("maps duplicate key for order_door_id to CONFLICT message", () => {
    const error = {
      errno: 1062,
      code: "ER_DUP_ENTRY",
      message: "Duplicate entry '42' for key 'delivery_doors.delivery_doors_order_door_id_uq'",
    };
    const mapped = conflictFromDeliveryDatabaseError(error);
    expect(mapped).toBeInstanceOf(DeliveryDomainError);
    expect(mapped?.code).toBe("CONFLICT");
    expect(mapped?.message).toContain("تم تسليمه مسبقاً");
  });

  it("maps duplicate key for idempotency_key to CONFLICT message", () => {
    const error = {
      errno: 1062,
      code: "ER_DUP_ENTRY",
      message: "Duplicate entry 'idemp-123' for key 'deliveries.deliveries_idempotency_uq'",
    };
    const mapped = conflictFromDeliveryDatabaseError(error);
    expect(mapped?.code).toBe("CONFLICT");
    expect(mapped?.message).toContain("مفتاح منع التكرار");
  });

  it("returns null for non-database errors", () => {
    expect(conflictFromDeliveryDatabaseError(new Error("random error"))).toBeNull();
  });
});

function boundNumbers(condition: unknown): number[] {
  const found: number[] = [];
  const seen = new Set<unknown>();
  const walk = (node: unknown) => {
    if (node === null || typeof node !== "object") return;
    if (seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    const record = node as Record<string, unknown>;
    if ("value" in record && typeof record.value === "number") found.push(record.value);
    for (const value of Object.values(record)) walk(value);
  };
  walk(condition);
  return found;
}

describe("recordDelivery domain engine", () => {
  const baseOrder = {
    id: 10,
    canonicalNumber: "SND-2026-0010",
    commercialStatus: "approved",
    materialState: "released",
    status: "in_production",
    totalDoors: 3,
    acceptedTotalMinor: "300000", // 3,000 SAR
  };

  const baseRelease = {
    id: 1,
    doorOrderId: 10,
    releasedAt: 1_700_000_000_000,
    releasedByStaffUserId: 2,
  };

  const orderDoors = [
    { id: 101, orderId: 10, doorNumber: 1, doorCode: "SND-2026-0010-D01" },
    { id: 102, orderId: 10, doorNumber: 2, doorCode: "SND-2026-0010-D02" },
    { id: 103, orderId: 10, doorNumber: 3, doorCode: "SND-2026-0010-D03" },
  ];

  function createMockTx(options?: {
    order?: any;
    release?: any;
    existingDeliveries?: any[];
    existingDeliveryDoors?: any[];
    payments?: any[];
    workOrders?: any[];
    qcInspections?: any[];
    doors?: any[];
  }) {
    const order = options?.order !== undefined ? options.order : baseOrder;
    const release = options?.release !== undefined ? options.release : baseRelease;
    const existingDeliveries = options?.existingDeliveries ? [...options.existingDeliveries] : [];
    const existingDeliveryDoors = options?.existingDeliveryDoors ? [...options.existingDeliveryDoors] : [];
    const payments = options?.payments !== undefined ? options.payments : [{ amountMinor: "300000" }];
    const workOrders = options?.workOrders !== undefined ? options.workOrders : [{ id: 50, woNumber: "WO-050", status: "completed" }];
    const qcInspections = options?.qcInspections !== undefined ? options.qcInspections : [{ id: 1, result: "pass" }];
    const doors = options?.doors !== undefined ? options.doors : orderDoors;

    const insertedDeliveries: any[] = [];
    const insertedDeliveryDoors: any[] = [];
    const insertedAuditEvents: any[] = [];
    const updatedOrders: any[] = [];

    const tx: any = {
      select: vi.fn((fields?: any) => ({
        from: vi.fn((table: any) => {
          const tableName = getTableName(table as never);
          return {
            where: vi.fn((condition: any) => {
              const ids = boundNumbers(condition).filter((n) => n > 10);
              const matchedDoors =
                ids.length > 0 && ids.some((id) => id >= 100)
                  ? doors.filter((d) => ids.includes(d.id))
                  : doors;
              const matchedDeliveryDoors =
                ids.length > 0
                  ? existingDeliveryDoors.filter((d) => ids.includes(d.orderDoorId))
                  : existingDeliveryDoors;

              return {
                for: vi.fn((mode?: string) => {
                  if (tableName === "order_doors") {
                    return Promise.resolve(matchedDoors);
                  }
                  if (tableName === "delivery_doors") {
                    return Promise.resolve(matchedDeliveryDoors);
                  }
                  return {
                    limit: vi.fn(async () => {
                      if (tableName === "door_orders") return order ? [order] : [];
                      if (tableName === "commercial_releases") return release ? [release] : [];
                      if (tableName === "deliveries") {
                        return existingDeliveries.filter((d: any) => d.idempotencyKey === "same-idemp-key-123456");
                      }
                      return [];
                    }),
                    orderBy: vi.fn(() => ({
                      limit: vi.fn(async () => qcInspections),
                    })),
                  };
                }),
                limit: vi.fn(async () => {
                  if (tableName === "door_orders") return order ? [order] : [];
                  if (tableName === "commercial_releases") return release ? [release] : [];
                  if (tableName === "deliveries") return existingDeliveries;
                  return [];
                }),
                orderBy: vi.fn(() => ({
                  limit: vi.fn(async () => qcInspections),
                })),
                then: (resolve: any) => {
                  if (tableName === "order_payments") return resolve(payments);
                  if (tableName === "order_payment_confirmations") return resolve(payments.map((p: any) => ({ paymentId: p.id })));
                  if (tableName === "work_orders") return resolve(workOrders);
                  if (tableName === "deliveries") return resolve(existingDeliveries);
                  if (tableName === "order_doors") return resolve(doors);
                  if (tableName === "delivery_doors") return resolve(existingDeliveryDoors);
                  return resolve([]);
                },
              };
            }),
          };
        }),
      })),
      insert: vi.fn((table: any) => ({
        values: vi.fn(async (row: any) => {
          if (row.deliveryNumber) {
            insertedDeliveries.push({ id: existingDeliveries.length + insertedDeliveries.length + 1, ...row });
            return [{ insertId: insertedDeliveries.length }];
          }
          if (row.orderDoorId) {
            insertedDeliveryDoors.push({ id: existingDeliveryDoors.length + insertedDeliveryDoors.length + 1, ...row });
            return [{ insertId: insertedDeliveryDoors.length }];
          }
          if (row.eventType) {
            insertedAuditEvents.push(row);
            return [{ insertId: insertedAuditEvents.length }];
          }
          return [{ insertId: 1 }];
        }),
      })),
      update: vi.fn((table: any) => ({
        set: vi.fn((values: any) => ({
          where: vi.fn(async () => {
            updatedOrders.push(values);
            return [{ affectedRows: 1 }];
          }),
        })),
      })),
      _data: {
        insertedDeliveries,
        insertedDeliveryDoors,
        insertedAuditEvents,
        updatedOrders,
      },
    };

    return tx;
  }

  it("successfully performs full delivery when all doors are delivered in one batch", async () => {
    const tx = createMockTx();

    const input = {
      orderId: 10,
      doorIds: [101, 102, 103],
      recipientName: "سالم المري",
      recipientPhone: "0555555555",
      recipientType: "customer" as const,
      proofOfDeliveryType: "signature" as const,
      idempotencyKey: "test-idemp-full-123456",
    };

    const result = await recordDelivery(tx, input, { userId: 2 });

    expect(result.isExisting).toBe(false);
    expect(result.isCompleted).toBe(true);
    expect(result.remainingDoorsCount).toBe(0);
    expect(result.delivery.deliveryType).toBe("final");
    expect(result.delivery.deliveredDoorsCount).toBe(3);
    expect(result.delivery.deliveryNumber).toBe("SND-2026-0010-DEL-01");
    expect(result.deliveredDoors).toHaveLength(3);

    // Verify order was marked delivered
    expect(tx._data.updatedOrders).toHaveLength(1);
    expect(tx._data.updatedOrders[0].status).toBe("delivered");

    // Verify audit event
    expect(tx._data.insertedAuditEvents).toHaveLength(1);
    expect(tx._data.insertedAuditEvents[0].eventType).toBe("order.delivery.recorded");
    expect(tx._data.insertedAuditEvents[0].afterJson.isCompleted).toBe(true);
  });

  it("successfully performs partial delivery for a subset of doors", async () => {
    const tx = createMockTx();

    const input = {
      orderId: 10,
      doorIds: [101, 102], // 2 out of 3 doors
      recipientName: "عبدالله الشمري",
      recipientPhone: "0501234567",
      recipientType: "driver" as const,
      proofOfDeliveryType: "signed_receipt" as const,
      idempotencyKey: "test-idemp-partial-123456",
    };

    const result = await recordDelivery(tx, input, { userId: 2 });

    expect(result.isExisting).toBe(false);
    expect(result.isCompleted).toBe(false);
    expect(result.remainingDoorsCount).toBe(1);
    expect(result.delivery.deliveryType).toBe("partial");
    expect(result.delivery.deliveredDoorsCount).toBe(2);
    expect(result.delivery.deliveryNumber).toBe("SND-2026-0010-DEL-01");

    // Order status should NOT be transitioned to delivered on partial
    expect(tx._data.updatedOrders).toHaveLength(0);

    // Audit event recorded with isCompleted: false
    expect(tx._data.insertedAuditEvents).toHaveLength(1);
    expect(tx._data.insertedAuditEvents[0].afterJson.isCompleted).toBe(false);
  });

  it("prevents double delivery: rejects delivering a door that was already delivered", async () => {
    // Door 101 was already delivered in a previous delivery
    const existingDeliveryDoors = [
      { orderDoorId: 101, doorCode: "SND-2026-0010-D01", doorOrderId: 10 },
    ];

    const tx = createMockTx({ existingDeliveryDoors });

    const input = {
      orderId: 10,
      doorIds: [101, 102],
      recipientName: "فهد العتيبي",
      recipientPhone: "0509999999",
      idempotencyKey: "test-idemp-double-123456",
    };

    await expect(recordDelivery(tx, input, { userId: 2 })).rejects.toThrowError(
      new DeliveryDomainError(
        "CONFLICT",
        "تم تسليم الأبواب التالية مسبقاً ولا يمكن تسليمها مرة أخرى: SND-2026-0010-D01"
      )
    );
  });

  it("rejects delivery if commercial release is not issued", async () => {
    const tx = createMockTx({ release: null });

    const input = {
      orderId: 10,
      doorIds: [101],
      recipientName: "محمد الشهري",
      recipientPhone: "0500000000",
      idempotencyKey: "test-idemp-no-release-123456",
    };

    await expect(recordDelivery(tx, input, { userId: 2 })).rejects.toThrowError(
      new DeliveryDomainError(
        "PRECONDITION_FAILED",
        "لا يمكن التسليم دون وجود إذن صرف تجاري صادر ومعتمد للطلب"
      )
    );
  });

  it("rejects delivery if order is not fully paid", async () => {
    // Only 1,000 SAR paid out of 3,000 SAR
    const tx = createMockTx({ payments: [{ amountMinor: "100000" }] });

    const input = {
      orderId: 10,
      doorIds: [101],
      recipientName: "سعد القحطاني",
      recipientPhone: "0500000000",
      idempotencyKey: "test-idemp-unpaid-123456",
    };

    await expect(recordDelivery(tx, input, { userId: 2 })).rejects.toThrowError(
      /لم يكتمل سداد المبلغ المستحق للطلب/
    );
  });

  it("phase 2: delivers an order the admin released before full payment", async () => {
    const tx = createMockTx({
      payments: [{ id: 1, amountMinor: "100000" }],
      release: { ...baseRelease, releasedBeforeFullPayment: true, overrideReason: "خطاب اعتماد مالي موقّع" },
    });
    const result = await recordDelivery(
      tx,
      {
        orderId: 10,
        doorIds: [101],
        recipientName: "سعد القحطاني",
        recipientPhone: "0500000000",
        idempotencyKey: "test-idemp-early-123456",
      },
      { userId: 2 }
    );
    expect(result.isExisting).toBe(false);
  });

  it("rejects delivery if final QC is not passed on any active work order", async () => {
    const tx = createMockTx({
      qcInspections: [{ id: 1, result: "fail" }],
    });

    const input = {
      orderId: 10,
      doorIds: [101],
      recipientName: "سعد القحطاني",
      recipientPhone: "0500000000",
      idempotencyKey: "test-idemp-qc-failed-123456",
    };

    await expect(recordDelivery(tx, input, { userId: 2 })).rejects.toThrowError(
      /لم يجتز فحص الجودة النهائي/
    );
  });

  it("rejects delivery if order is cancelled or rejected", async () => {
    const txCancelled = createMockTx({
      order: { ...baseOrder, status: "cancelled", commercialStatus: "cancelled" },
    });

    await expect(
      recordDelivery(
        txCancelled,
        {
          orderId: 10,
          doorIds: [101],
          recipientName: "عميل",
          recipientPhone: "0500000000",
          idempotencyKey: "test-idemp-cancelled-123456",
        },
        { userId: 2 }
      )
    ).rejects.toThrowError(new DeliveryDomainError("CONFLICT", "لا يمكن تسجيل تسليم لطلب ملغى"));
  });

  it("rejects delivery if requested door ID does not belong to the order", async () => {
    // Door 999 does not exist in orderDoors
    const tx = createMockTx();

    await expect(
      recordDelivery(
        tx,
        {
          orderId: 10,
          doorIds: [999],
          recipientName: "عميل",
          recipientPhone: "0500000000",
          idempotencyKey: "test-idemp-alien-door-123456",
        },
        { userId: 2 }
      )
    ).rejects.toThrowError(
      new DeliveryDomainError("BAD_REQUEST", "أحد الأبواب المحددة لا ينتمي لهذا الطلب أو غير موجود")
    );
  });

  it("is idempotent: returns existing delivery record when called with same idempotency key", async () => {
    const existingDelivery = {
      id: 1,
      doorOrderId: 10,
      deliveryNumber: "SND-2026-0010-DEL-01",
      deliveryType: "partial",
      status: "completed",
      deliveredDoorsCount: 1,
      recipientName: "سالم المري",
      recipientPhone: "0555555555",
      deliveredAt: 1_700_000_100_000,
      idempotencyKey: "same-idemp-key-123456",
    };

    const existingDeliveryDoors = [
      { orderDoorId: 101, doorNumber: 1, doorCode: "SND-2026-0010-D01", deliveryId: 1, doorOrderId: 10 },
    ];

    const tx = createMockTx({
      existingDeliveries: [existingDelivery],
      existingDeliveryDoors,
    });

    // Mock select returning existing delivery when queried by idempotencyKey
    tx.select = vi.fn((fields?: any) => ({
      from: vi.fn((table: any) => ({
        where: vi.fn(() => ({
          for: vi.fn(() => ({
            limit: vi.fn(async () => {
              if (fields?.id && fields?.acceptedTotalMinor) {
                return [baseOrder];
              }
              // Existing delivery
              return [existingDelivery];
            }),
          })),
          then: (resolve: any) => {
            return resolve(existingDeliveryDoors);
          },
        })),
      })),
    }));

    const result = await recordDelivery(
      tx,
      {
        orderId: 10,
        doorIds: [101],
        recipientName: "سالم المري",
        recipientPhone: "0555555555",
        idempotencyKey: "same-idemp-key-123456",
      },
      { userId: 2 }
    );

    expect(result.isExisting).toBe(true);
    expect(result.delivery.deliveryNumber).toBe("SND-2026-0010-DEL-01");
    expect(tx._data.insertedDeliveries).toHaveLength(0); // No new inserts
  });

  it("completes the order on subsequent delivery when all remaining doors are delivered", async () => {
    // 2 doors were delivered in batch 1, door 103 remains
    const existingDeliveries = [
      { id: 1, deliveryNumber: "SND-2026-0010-DEL-01", deliveryType: "partial", doorOrderId: 10 },
    ];
    const existingDeliveryDoors = [
      { orderDoorId: 101, doorCode: "SND-2026-0010-D01", doorOrderId: 10 },
      { orderDoorId: 102, doorCode: "SND-2026-0010-D02", doorOrderId: 10 },
    ];

    const tx = createMockTx({
      existingDeliveries,
      existingDeliveryDoors,
    });

    const input = {
      orderId: 10,
      doorIds: [103], // Final remaining door
      recipientName: "سالم المري",
      recipientPhone: "0555555555",
      idempotencyKey: "test-idemp-subsequent-123456",
    };

    const result = await recordDelivery(tx, input, { userId: 2 });

    expect(result.isExisting).toBe(false);
    expect(result.isCompleted).toBe(true);
    expect(result.remainingDoorsCount).toBe(0);
    expect(result.delivery.deliveryType).toBe("final");
    expect(result.delivery.deliveryNumber).toBe("SND-2026-0010-DEL-02"); // Derived sequential batch number
    expect(tx._data.updatedOrders).toHaveLength(1);
    expect(tx._data.updatedOrders[0].status).toBe("delivered");
  });

  // ── P0 Phase 1: material release + contractual door count ─────────
  const tenDoors = Array.from({ length: 10 }, (_, i) => ({
    id: 201 + i,
    orderId: 10,
    doorNumber: i + 1,
    doorCode: `SND-2026-0010-D${String(i + 1).padStart(2, "0")}`,
  }));
  const contractTenOrder = { ...baseOrder, totalDoors: 10, acceptedTotalMinor: "300000" };
  const deliveryInput = (doorIds: number[], key: string) => ({
    orderId: 10,
    doorIds,
    recipientName: "سالم المري",
    recipientPhone: "0555555555",
    idempotencyKey: key,
  });
  function expectNoWrites(tx: any) {
    expect(tx.insert).not.toHaveBeenCalled();
    expect(tx.update).not.toHaveBeenCalled();
    expect(tx._data.insertedDeliveries).toHaveLength(0);
    expect(tx._data.insertedDeliveryDoors).toHaveLength(0);
    expect(tx._data.insertedAuditEvents).toHaveLength(0);
    expect(tx._data.updatedOrders).toHaveLength(0);
  }

  it("rejects delivery when materials are not released, with no writes", async () => {
    for (const materialState of ["not_started", "pending_materials", "partially_reserved", "fully_reserved", null]) {
      const tx = createMockTx({ order: { ...baseOrder, materialState } });
      await expect(
        recordDelivery(tx, deliveryInput([101], "test-idemp-material-123456"), { userId: 2 })
      ).rejects.toMatchObject({
        name: "DeliveryDomainError",
        code: "PRECONDITION_FAILED",
        message: expect.stringContaining("صرف المواد"),
      });
      expectNoWrites(tx);
    }
  });

  it("rejects delivery when contract is 10 doors but only 3 are registered, with no writes", async () => {
    const tx = createMockTx({ order: contractTenOrder, doors: orderDoors });
    await expect(
      recordDelivery(tx, deliveryInput([101, 102, 103], "test-idemp-mismatch-123456"), { userId: 2 })
    ).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: expect.stringContaining("عدد الأبواب المسجلة (3) لا يطابق العدد التعاقدي (10)"),
    });
    expectNoWrites(tx);
  });

  it("rejects delivery when more doors are registered than the contract count", async () => {
    const tx = createMockTx({ order: { ...baseOrder, totalDoors: 2 }, doors: orderDoors });
    await expect(
      recordDelivery(tx, deliveryInput([101], "test-idemp-excess-123456"), { userId: 2 })
    ).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: expect.stringContaining("لا يطابق العدد التعاقدي (2)"),
    });
    expectNoWrites(tx);
  });

  it("rejects delivery when the contract door count is missing", async () => {
    const tx = createMockTx({ order: { ...baseOrder, totalDoors: null } });
    await expect(
      recordDelivery(tx, deliveryInput([101], "test-idemp-nocontract-123456"), { userId: 2 })
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    expectNoWrites(tx);
  });

  it("delivers 4 doors partially then the final 6 doors; order is delivered only after the second batch", async () => {
    // Batch 1: 4 of 10
    const tx1 = createMockTx({ order: contractTenOrder, doors: tenDoors });
    const first = await recordDelivery(
      tx1,
      deliveryInput([201, 202, 203, 204], "test-idemp-batch-1-123456"),
      { userId: 2 }
    );
    expect(first.delivery.deliveryType).toBe("partial");
    expect(first.isCompleted).toBe(false);
    expect(first.remainingDoorsCount).toBe(6);
    expect(tx1._data.updatedOrders).toHaveLength(0); // order NOT marked delivered
    expect(tx1._data.insertedDeliveryDoors).toHaveLength(4);

    // Batch 2: remaining 6 (state of DB after batch 1 reproduced in the mock)
    const tx2 = createMockTx({
      order: contractTenOrder,
      doors: tenDoors,
      existingDeliveries: [
        { id: 1, deliveryNumber: "SND-2026-0010-DEL-01", deliveryType: "partial", doorOrderId: 10 },
      ],
      existingDeliveryDoors: tx1._data.insertedDeliveryDoors,
    });
    const second = await recordDelivery(
      tx2,
      deliveryInput([205, 206, 207, 208, 209, 210], "test-idemp-batch-2-123456"),
      { userId: 2 }
    );
    expect(second.delivery.deliveryType).toBe("final");
    expect(second.delivery.deliveryNumber).toBe("SND-2026-0010-DEL-02");
    expect(second.isCompleted).toBe(true);
    expect(second.remainingDoorsCount).toBe(0);
    expect(tx2._data.updatedOrders).toEqual([{ status: "delivered" }]);
  });

  it("does not mark the order delivered when 5 of 10 contractual doors are delivered", async () => {
    const tx = createMockTx({ order: contractTenOrder, doors: tenDoors });
    const res = await recordDelivery(
      tx,
      deliveryInput([201, 202, 203, 204, 205], "test-idemp-half-123456"),
      { userId: 2 }
    );
    expect(res.isCompleted).toBe(false);
    expect(res.remainingDoorsCount).toBe(5);
    expect(tx._data.updatedOrders).toHaveLength(0);
  });

  it("idempotent retry computes remaining doors from the contract count", async () => {
    const existingDelivery = {
      id: 1,
      doorOrderId: 10,
      deliveryNumber: "SND-2026-0010-DEL-01",
      deliveryType: "partial",
      status: "completed",
      deliveredDoorsCount: 4,
      recipientName: "سالم المري",
      recipientPhone: "0555555555",
      deliveredAt: 1_700_000_100_000,
      idempotencyKey: "same-idemp-key-123456",
    };
    const delivered = [201, 202, 203, 204].map((id) => ({ orderDoorId: id, doorOrderId: 10, doorCode: `D${id}` }));
    const tx = createMockTx({ order: contractTenOrder, doors: tenDoors });
    tx.select = vi.fn((fields?: any) => ({
      from: vi.fn((table: any) => {
        const tableName = getTableName(table as never);
        return {
          where: vi.fn(() => ({
            for: vi.fn(() => ({
              limit: vi.fn(async () => (tableName === "door_orders" ? [contractTenOrder] : [existingDelivery])),
            })),
            then: (resolve: any) =>
              resolve(tableName === "order_doors" ? tenDoors : tableName === "delivery_doors" ? delivered : []),
          })),
        };
      }),
    }));
    const result = await recordDelivery(tx, deliveryInput([201], "same-idemp-key-123456"), { userId: 2 });
    expect(result.isExisting).toBe(true);
    expect(result.remainingDoorsCount).toBe(6);
    expect(tx.insert).not.toHaveBeenCalled();
  });

  // ── Review corrections: idempotent replay vs material state, overflow ──
  function replayTx(order: any, existingDelivery: any, deliveredDoors: any[]) {
    const tx = createMockTx({ order, doors: tenDoors });
    tx.select = vi.fn(() => ({
      from: vi.fn((table: any) => {
        const tableName = getTableName(table as never);
        return {
          where: vi.fn(() => ({
            for: vi.fn(() => ({
              limit: vi.fn(async () => (tableName === "door_orders" ? [order] : [existingDelivery])),
            })),
            then: (resolve: any) =>
              resolve(tableName === "order_doors" ? tenDoors : tableName === "delivery_doors" ? deliveredDoors : []),
          })),
        };
      }),
    }));
    return tx;
  }
  const historicalDelivery = {
    id: 1,
    doorOrderId: 10,
    deliveryNumber: "SND-2026-0010-DEL-01",
    deliveryType: "partial",
    status: "completed",
    deliveredDoorsCount: 4,
    recipientName: "سالم المري",
    recipientPhone: "0555555555",
    deliveredAt: 1_700_000_100_000,
    idempotencyKey: "same-idemp-key-123456",
  };
  const historicalDoors = [201, 202, 203, 204].map((id) => ({ orderDoorId: id, doorOrderId: 10, doorCode: `D${id}` }));

  it("replays a historical delivery for the same order and key even if materialState is no longer released", async () => {
    const tx = replayTx({ ...contractTenOrder, materialState: "pending_materials" }, historicalDelivery, historicalDoors);
    const result = await recordDelivery(tx, deliveryInput([201], "same-idemp-key-123456"), { userId: 2 });
    expect(result.isExisting).toBe(true);
    expect(result.delivery.deliveryNumber).toBe("SND-2026-0010-DEL-01");
    expect(result.remainingDoorsCount).toBe(6);
    expect(tx.insert).not.toHaveBeenCalled();
    expect(tx.update).not.toHaveBeenCalled();
  });

  it("refuses to replay a key that belongs to a different order", async () => {
    const tx = replayTx(contractTenOrder, { ...historicalDelivery, doorOrderId: 99 }, historicalDoors);
    await expect(
      recordDelivery(tx, deliveryInput([201], "same-idemp-key-123456"), { userId: 2 })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(tx.insert).not.toHaveBeenCalled();
  });

  it("still rejects a NEW delivery (unknown key) before materials are released", async () => {
    const tx = createMockTx({ order: { ...contractTenOrder, materialState: "fully_reserved" }, doors: tenDoors });
    await expect(
      recordDelivery(tx, deliveryInput([201], "brand-new-idemp-key-123456"), { userId: 2 })
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED", message: expect.stringContaining("صرف المواد") });
    expectNoWrites(tx);
  });

  it("rejects a batch that would push cumulative deliveries past the contract (inconsistent data), with no writes", async () => {
    // Contract = 3 and 3 doors registered, but 3 delivery_doors rows already exist for other door ids.
    const staleDeliveryDoors = [901, 902, 903].map((id) => ({ orderDoorId: id, doorOrderId: 10, doorCode: `X${id}` }));
    const tx = createMockTx({ existingDeliveryDoors: staleDeliveryDoors });
    await expect(
      recordDelivery(tx, deliveryInput([101], "test-idemp-overflow-123456"), { userId: 2 })
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: expect.stringContaining("سيتجاوز العدد التعاقدي (3)"),
    });
    expectNoWrites(tx);
  });

  it("marks final only on exact match: the 10th door completes after 9 delivered", async () => {
    const nine = tenDoors.slice(0, 9).map((d) => ({ orderDoorId: d.id, doorOrderId: 10, doorCode: d.doorCode }));
    const tx = createMockTx({ order: contractTenOrder, doors: tenDoors, existingDeliveryDoors: nine });
    const res = await recordDelivery(tx, deliveryInput([210], "test-idemp-tenth-123456"), { userId: 2 });
    expect(res.delivery.deliveryType).toBe("final");
    expect(res.remainingDoorsCount).toBe(0);
    expect(tx._data.updatedOrders).toEqual([{ status: "delivered" }]);
  });
});

describe("readOrderDeliveryStatus query", () => {
  function makeReader(opts: {
    order: Record<string, unknown>;
    registeredDoors: number;
    deliveredDoorIds?: number[];
  }) {
    const doors = Array.from({ length: opts.registeredDoors }, (_, i) => ({
      id: i + 1,
      doorNumber: i + 1,
      doorCode: `SND-2026-0010-D${String(i + 1).padStart(2, "0")}`,
      model: "WPC",
      width: 90,
      height: 210,
      direction: "right",
    }));
    const deliveryDoors = (opts.deliveredDoorIds ?? []).map((id) => ({
      id,
      deliveryId: 1,
      doorOrderId: 10,
      orderDoorId: id,
      doorNumber: id,
      doorCode: `SND-2026-0010-D${String(id).padStart(2, "0")}`,
    }));
    const base = {
      id: 10,
      canonicalNumber: "SND-2026-0010",
      customerName: "عميل",
      customerPhone: "0500000000",
      commercialStatus: "approved",
      materialState: "released",
      status: "in_production",
      acceptedTotalMinor: "200000",
    };
    return {
      select: vi.fn(() => ({
        from: vi.fn((table: any) => {
          const tableName = getTableName(table as never);
          return {
            where: vi.fn(() => ({
              limit: vi.fn(async () => {
                if (tableName === "door_orders") return [{ ...base, ...opts.order }];
                if (tableName === "commercial_releases") return [{ id: 1, releasedAt: 1000, releasedByStaffUserId: 1 }];
                return [];
              }),
              orderBy: vi.fn(() =>
                Object.assign(Promise.resolve([]), {
                  limit: vi.fn(async () => [{ id: 1, result: "pass" }]),
                })
              ),
              then: (resolve: any) => {
                if (tableName === "order_payments") return resolve([{ id: 1, amountMinor: "200000" }]);
                if (tableName === "order_payment_confirmations") return resolve([{ paymentId: 1 }]);
                if (tableName === "work_orders") return resolve([{ id: 1, woNumber: "WO-1", status: "completed" }]);
                if (tableName === "order_doors") return resolve(doors);
                if (tableName === "delivery_doors") return resolve(deliveryDoors);
                return resolve([]);
              },
            })),
          };
        }),
      })),
    } as any;
  }

  it("is not ready when materials are not released", async () => {
    const status = await readOrderDeliveryStatus(
      makeReader({ order: { totalDoors: 2, materialState: "fully_reserved" }, registeredDoors: 2 }),
      10
    );
    expect(status.canDeliver).toBe(false);
    expect(status.deliveryState).toBe("not_ready");
    expect(status.ineligibilityReasons.join(" | ")).toContain("لم يتم صرف المواد");
  });

  it("is not deliverable when registered doors differ from the contract count", async () => {
    const status = await readOrderDeliveryStatus(
      makeReader({ order: { totalDoors: 10 }, registeredDoors: 3 }),
      10
    );
    expect(status.canDeliver).toBe(false);
    expect(status.totalDoorsCount).toBe(10);
    expect(status.remainingDoorsCount).toBe(10);
    expect(status.ineligibilityReasons.join(" | ")).toContain("عدد الأبواب المسجلة (3) لا يطابق العدد التعاقدي (10)");
  });

  it("never reports completed when all registered doors are delivered but fewer than the contract", async () => {
    const status = await readOrderDeliveryStatus(
      makeReader({ order: { totalDoors: 10 }, registeredDoors: 3, deliveredDoorIds: [1, 2, 3] }),
      10
    );
    expect(status.deliveryState).toBe("partially_delivered");
    expect(status.deliveredDoorsCount).toBe(3);
    expect(status.remainingDoorsCount).toBe(7);
    expect(status.canDeliver).toBe(false);
  });

  it("never reports completed when delivered doors exceed the contract count", async () => {
    const status = await readOrderDeliveryStatus(
      makeReader({ order: { totalDoors: 3 }, registeredDoors: 3, deliveredDoorIds: [1, 2, 3, 4] }),
      10
    );
    expect(status.deliveryState).not.toBe("completed");
    expect(status.canDeliver).toBe(false);
    expect(status.ineligibilityReasons.join(" | ")).toContain("يتجاوز العدد التعاقدي (3)");
  });

  it("stays partially_delivered after 4 of 10 doors and completed only after all 10", async () => {
    const partial = await readOrderDeliveryStatus(
      makeReader({ order: { totalDoors: 10 }, registeredDoors: 10, deliveredDoorIds: [1, 2, 3, 4] }),
      10
    );
    expect(partial.deliveryState).toBe("partially_delivered");
    expect(partial.remainingDoorsCount).toBe(6);
    expect(partial.canDeliver).toBe(true);

    const done = await readOrderDeliveryStatus(
      makeReader({ order: { totalDoors: 10 }, registeredDoors: 10, deliveredDoorIds: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] }),
      10
    );
    expect(done.deliveryState).toBe("completed");
    expect(done.remainingDoorsCount).toBe(0);
    expect(done.canDeliver).toBe(false);
  });

  it("derives ready_for_delivery when release is issued, fully paid, QC passed, and 0 doors delivered", async () => {
    const mockReader: any = {
      select: vi.fn((fields?: any) => ({
        from: vi.fn((table: any) => {
          const tableName = getTableName(table as never);
          return {
            where: vi.fn(() => ({
              limit: vi.fn(async () => {
                if (tableName === "door_orders") {
                  return [
                    {
                      id: 10,
                      canonicalNumber: "SND-2026-0010",
                      customerName: "عميل",
                      customerPhone: "0500000000",
                      commercialStatus: "approved",
                      materialState: "released",
                      status: "in_production",
                      totalDoors: 2,
                      acceptedTotalMinor: "200000",
                    },
                  ];
                }
                if (tableName === "commercial_releases") {
                  return [{ id: 1, releasedAt: 1000, releasedByStaffUserId: 1 }];
                }
                return [];
              }),
              orderBy: vi.fn(() =>
                Object.assign(Promise.resolve([]), {
                  limit: vi.fn(async () => [{ id: 1, result: "pass" }]),
                })
              ),
              then: (resolve: any) => {
                if (tableName === "order_payments") return resolve([{ id: 1, amountMinor: "200000" }]);
                if (tableName === "order_payment_confirmations") return resolve([{ paymentId: 1 }]);
                if (tableName === "work_orders") return resolve([{ id: 1, woNumber: "WO-1", status: "completed" }]);
                if (tableName === "order_doors") {
                  return resolve([
                    { id: 1, doorNumber: 1, doorCode: "SND-2026-0010-D01", model: "WPC", width: 90, height: 210, direction: "right" },
                    { id: 2, doorNumber: 2, doorCode: "SND-2026-0010-D02", model: "WPC", width: 90, height: 210, direction: "left" },
                  ]);
                }
                if (tableName === "deliveries" || tableName === "delivery_doors") return resolve([]);
                return resolve([]);
              },
            })),
          };
        }),
      })),
    };

    const status = await readOrderDeliveryStatus(mockReader, 10);
    expect(status.deliveryState).toBe("ready_for_delivery");
    expect(status.canDeliver).toBe(true);
    expect(status.totalDoorsCount).toBe(2);
    expect(status.deliveredDoorsCount).toBe(0);
    expect(status.remainingDoorsCount).toBe(2);
    expect(status.remainingDoors).toHaveLength(2);
  });
});

describe("deliveryRouter permissions", () => {
  it("rejects unauthorized caller without staff session", async () => {
    const caller = deliveryRouter.createCaller({});
    await expect(caller.getStatus({ orderId: 1 })).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    await expect(
      caller.record({
        orderId: 1,
        doorIds: [1],
        recipientName: "اختبار",
        recipientPhone: "0500000000",
        idempotencyKey: "valid-idemp-key-123456",
      })
    ).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });
});
