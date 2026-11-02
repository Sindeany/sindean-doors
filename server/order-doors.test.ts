import { describe, expect, it, vi } from "vitest";
import {
  expandDoorSpecifications,
  ensureOrderDoors,
  listOrderDoors,
  inspectHistoricalOrderDoors,
  OrderDoorDomainError,
  type DoorSpecificationInput,
} from "./order-doors.js";
import { orderDoorsRouter } from "./order-doors.router.js";

describe("expandDoorSpecifications", () => {
  it("expands a single specification with quantity = 3 into 3 distinct doors with sequential doorNumber and sticker doorCode", () => {
    const specs: DoorSpecificationInput[] = [
      {
        model: "WPC-Deluxe",
        width: 90,
        height: 215,
        direction: "right",
        doorColor: "Walnut",
        frameColor: "Dark Brown",
        frameType: "Rebated",
        edgeType: "ABS",
        lockType: "Magnetic",
        hingeType: "Hidden",
        location: "Master Bedroom",
        quantity: 3,
        specialReqs: "Soundproof core",
      },
    ];

    const result = expandDoorSpecifications(10, "SND-2026-0042", specs, 1, 1_700_000_000_000);

    expect(result).toHaveLength(3);

    // Door 1
    expect(result[0]).toMatchObject({
      orderId: 10,
      doorNumber: 1,
      doorCode: "SND-2026-0042-D01",
      model: "WPC-Deluxe",
      width: 90,
      height: 215,
      direction: "right",
      doorColor: "Walnut",
      frameColor: "Dark Brown",
      frameType: "Rebated",
      edgeType: "ABS",
      lockType: "Magnetic",
      hingeType: "Hidden",
      location: "Master Bedroom",
      specialReqs: "Soundproof core",
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_000_000,
    });

    // Door 2
    expect(result[1]).toMatchObject({
      orderId: 10,
      doorNumber: 2,
      doorCode: "SND-2026-0042-D02",
      model: "WPC-Deluxe",
      width: 90,
      height: 215,
      direction: "right",
      doorColor: "Walnut",
      frameColor: "Dark Brown",
      frameType: "Rebated",
      edgeType: "ABS",
      lockType: "Magnetic",
      hingeType: "Hidden",
      location: "Master Bedroom",
      specialReqs: "Soundproof core",
    });

    // Door 3
    expect(result[2]).toMatchObject({
      orderId: 10,
      doorNumber: 3,
      doorCode: "SND-2026-0042-D03",
      model: "WPC-Deluxe",
      width: 90,
      height: 215,
      direction: "right",
      doorColor: "Walnut",
    });
  });

  it("handles multiple spec lines with mixed quantities and normalizes Arabic direction strings", () => {
    const specs: DoorSpecificationInput[] = [
      {
        width: 80,
        height: 200,
        direction: "يمين" as any,
        quantity: 2,
      },
      {
        width: 100,
        height: 220,
        direction: "يسار" as any,
        quantity: 1,
      },
    ];

    const result = expandDoorSpecifications(5, "SND-2026-0005", specs);

    expect(result).toHaveLength(3);
    expect(result[0].doorNumber).toBe(1);
    expect(result[0].doorCode).toBe("SND-2026-0005-D01");
    expect(result[0].direction).toBe("right");

    expect(result[1].doorNumber).toBe(2);
    expect(result[1].doorCode).toBe("SND-2026-0005-D02");
    expect(result[1].direction).toBe("right");

    expect(result[2].doorNumber).toBe(3);
    expect(result[2].doorCode).toBe("SND-2026-0005-D03");
    expect(result[2].direction).toBe("left");
  });

  it("rejects an empty specification array", () => {
    expect(() => expandDoorSpecifications(1, "SND-1", [])).toThrowError(
      new OrderDoorDomainError("BAD_REQUEST", "قائمة مواصفات الأبواب فارغة")
    );
  });

  it("rejects non-positive or non-finite dimensions", () => {
    expect(() =>
      expandDoorSpecifications(1, "SND-1", [
        { width: 0, height: 200, quantity: 1 },
      ])
    ).toThrowError(/عرض الباب غير صالح/);

    expect(() =>
      expandDoorSpecifications(1, "SND-1", [
        { width: 90, height: -10, quantity: 1 },
      ])
    ).toThrowError(/ارتفاع الباب غير صالح/);

    expect(() =>
      expandDoorSpecifications(1, "SND-1", [
        { width: NaN, height: 200, quantity: 1 },
      ])
    ).toThrowError(/عرض الباب غير صالح/);
  });
});

describe("ensureOrderDoors", () => {
  it("creates order doors and audit event when none exist", async () => {
    const insertedDoors: any[] = [];
    const insertedAuditEvents: any[] = [];

    const mockTx: any = {
      select: vi.fn((fields?: any) => ({
        from: vi.fn((table: any) => ({
          where: vi.fn((condition: any) => ({
            for: vi.fn((mode: string) => ({
              limit: vi.fn(async () => [
                {
                  id: 100,
                  canonicalNumber: "SND-2026-0100",
                  commercialStatus: "approved",
                  status: "in_production",
                  totalDoors: 2,
                },
              ]),
            })),
            // For order_doors check where no limit is called:
            then: (resolve: any) => resolve([]),
            // When .for("update") is called on order_doors:
            ...(mode => ({
              limit: vi.fn(async () => []),
            })),
          })),
        })),
      })),
      insert: vi.fn((table: any) => ({
        values: vi.fn(async (row: any) => {
          if (row.eventType) {
            insertedAuditEvents.push(row);
          } else {
            insertedDoors.push({ id: `door-${insertedDoors.length + 1}`, ...row });
          }
          return [{ insertId: 1 }];
        }),
      })),
    };

    mockTx.select = vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          for: vi.fn(async () => []),
          then: (resolve: any) => resolve(insertedDoors),
        })),
      })),
    }));

    const specs: DoorSpecificationInput[] = [
      { width: 90, height: 210, quantity: 2, direction: "right" },
    ];

    const result = await ensureOrderDoors(mockTx, 100, specs, {
      actorStaffUserId: 7,
      now: 1_700_000_100_000,
      lockedOrder: {
        id: 100,
        canonicalNumber: "SND-2026-0100",
        commercialStatus: "approved",
        status: "in_production",
        totalDoors: 2,
      },
    });

    expect(result.orderId).toBe(100);
    expect(result.isExisting).toBe(false);
    expect(insertedDoors).toHaveLength(2);
    expect(insertedDoors[0].doorCode).toBe("SND-2026-0100-D01");
    expect(insertedDoors[1].doorCode).toBe("SND-2026-0100-D02");

    // Verify audit event
    expect(insertedAuditEvents).toHaveLength(1);
    expect(insertedAuditEvents[0].eventType).toBe("order.doors.registered");
    expect(insertedAuditEvents[0].entityId).toBe(100);
    expect(insertedAuditEvents[0].actorStaffUserId).toBe(7);
  });

  it("is idempotent: returns existing order doors without re-creating or altering", async () => {
    const existingDoors = [
      {
        id: "d-1",
        orderId: 200,
        doorNumber: 1,
        doorCode: "SND-2026-0200-D01",
        model: "WPC",
        width: 90,
        height: 210,
        direction: "right",
      },
    ];

    const inserted: any[] = [];
    const mockTx: any = {
      select: vi.fn(() => ({
        from: vi.fn(() => ({
          where: vi.fn(() => ({
            for: vi.fn(async () => [...existingDoors]),
          })),
        })),
      })),
      insert: vi.fn(() => ({
        values: vi.fn(async (row: any) => {
          inserted.push(row);
        }),
      })),
    };

    const specs: DoorSpecificationInput[] = [
      { width: 90, height: 210, quantity: 1, direction: "right" },
    ];

    const result = await ensureOrderDoors(mockTx, 200, specs, {
      lockedOrder: {
        id: 200,
        canonicalNumber: "SND-2026-0200",
        commercialStatus: "approved",
        status: "in_production",
        totalDoors: 1,
      },
    });

    expect(result.isExisting).toBe(true);
    expect(result.doors).toHaveLength(1);
    expect(result.doors[0].doorCode).toBe("SND-2026-0200-D01");
    expect(inserted).toHaveLength(0); // No new inserts occurred
  });

  it("refuses to register doors for a cancelled or rejected commercial order", async () => {
    const mockTx: any = {};
    const specs: DoorSpecificationInput[] = [{ width: 90, height: 210, quantity: 1 }];

    await expect(
      ensureOrderDoors(mockTx, 300, specs, {
        lockedOrder: {
          id: 300,
          canonicalNumber: "SND-2026-0300",
          commercialStatus: "cancelled",
          status: "cancelled",
          totalDoors: 1,
        },
      })
    ).rejects.toThrowError(
      new OrderDoorDomainError("CONFLICT", "لا يمكن تسجيل أو إنشاء أبواب لطلب ملغى")
    );

    await expect(
      ensureOrderDoors(mockTx, 301, specs, {
        lockedOrder: {
          id: 301,
          canonicalNumber: "SND-2026-0301",
          commercialStatus: "rejected",
          status: "draft",
          totalDoors: 1,
        },
      })
    ).rejects.toThrowError(
      new OrderDoorDomainError("CONFLICT", "لا يمكن تسجيل أو إنشاء أبواب لطلب مرفوض")
    );
  });

  it("refuses to create doors if specs quantity does not match approved order totalDoors", async () => {
    const mockTx: any = {
      select: vi.fn(() => ({
        from: vi.fn(() => ({
          where: vi.fn(() => ({
            for: vi.fn(async () => []),
          })),
        })),
      })),
    };

    // Approved total is 3, but specs only provide 2
    const specs: DoorSpecificationInput[] = [
      { width: 90, height: 210, quantity: 2, direction: "right" },
    ];

    await expect(
      ensureOrderDoors(mockTx, 400, specs, {
        lockedOrder: {
          id: 400,
          canonicalNumber: "SND-2026-0400",
          commercialStatus: "approved",
          status: "in_production",
          totalDoors: 3,
        },
      })
    ).rejects.toThrowError(
      new OrderDoorDomainError(
        "BAD_REQUEST",
        "عدد الأبواب في المواصفات (2) لا يطابق العدد المعتمد للطلب (3)"
      )
    );
  });
});

describe("inspectHistoricalOrderDoors protocol", () => {
  it("correctly identifies historical order with work order doors matching totalDoors count", async () => {
    const mockReader: any = {
      select: vi.fn((fields: any) => ({
        from: vi.fn((table: any) => ({
          where: vi.fn((condition: any) => {
            // If selecting doorOrders
            if (fields && fields.dimensions) {
              return {
                limit: vi.fn(async () => [
                  {
                    id: 500,
                    canonicalNumber: "SND-2026-0500",
                    totalDoors: 3,
                    dimensions: null,
                    selections: null,
                    commercialStatus: "approved",
                    status: "in_production",
                  },
                ]),
              };
            }
            // If selecting orderDoors (listOrderDoors)
            if (fields === undefined) {
              return {
                orderBy: vi.fn(async () => []), // No existing registered doors
              };
            }
            // If selecting workOrders
            return Promise.resolve([
              {
                id: 12,
                woNumber: "WO-2026-0012",
                doors: [
                  { width: 90, height: 210, quantity: 2, direction: "right" },
                  { width: 80, height: 200, quantity: 1, direction: "left" },
                ],
                totalDoors: 3,
                status: "issued",
              },
            ]);
          }),
        })),
      })),
    };

    const inspection = await inspectHistoricalOrderDoors(mockReader, 500);

    expect(inspection.orderId).toBe(500);
    expect(inspection.canonicalNumber).toBe("SND-2026-0500");
    expect(inspection.totalDoors).toBe(3);
    expect(inspection.existingRegisteredDoors).toBe(0);
    expect(inspection.hasWorkOrderDoors).toBe(true);
    expect(inspection.calculatedDoorQuantity).toBe(3);
    expect(inspection.isConsistent).toBe(true);
    expect(inspection.canSafelyRegister).toBe(true);
    expect(inspection.issues).toHaveLength(0);
  });

  it("flags inconsistency when work order doors quantity does not match commercial totalDoors", async () => {
    const mockReader: any = {
      select: vi.fn((fields: any) => ({
        from: vi.fn(() => ({
          where: vi.fn(() => {
            if (fields && fields.dimensions) {
              return {
                limit: vi.fn(async () => [
                  {
                    id: 501,
                    canonicalNumber: "SND-2026-0501",
                    totalDoors: 5, // Order expects 5
                    commercialStatus: "approved",
                    status: "in_production",
                  },
                ]),
              };
            }
            if (fields === undefined) {
              return {
                orderBy: vi.fn(async () => []),
              };
            }
            // Work order only has 3
            return Promise.resolve([
              {
                id: 13,
                woNumber: "WO-2026-0013",
                doors: [{ width: 90, height: 210, quantity: 3 }],
                totalDoors: 3,
                status: "issued",
              },
            ]);
          }),
        })),
      })),
    };

    const inspection = await inspectHistoricalOrderDoors(mockReader, 501);

    expect(inspection.isConsistent).toBe(false);
    expect(inspection.canSafelyRegister).toBe(false);
    expect(inspection.issues).toEqual(
      expect.arrayContaining([expect.stringContaining("عدم تطابق في الكميات")])
    );
  });
});

describe("orderDoorsRouter authorization guards", () => {
  it("rejects unauthenticated requests", async () => {
    const caller = orderDoorsRouter.createCaller({});
    await expect(caller.listByOrderId({ orderId: 1 })).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    await expect(caller.inspectHistorical({ orderId: 1 })).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });
});
