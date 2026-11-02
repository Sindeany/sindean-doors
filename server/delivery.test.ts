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
});

describe("readOrderDeliveryStatus query", () => {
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
                if (tableName === "order_payments") return resolve([{ amountMinor: "200000" }]);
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
