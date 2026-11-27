/**
 * Tests for Material Release Desk (مكتب صرف المواد لمسؤول المستودع).
 * Covers UI access guards, idempotency key constraints, status metadata,
 * and server authorization / desk queries.
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  canPerformMaterialRelease,
  canUseMaterialReleaseDesk,
  generateMaterialReleaseIdempotencyKey,
  materialReleaseDeskAccess,
  materialStateMeta,
  commercialStatusMeta,
} from "../client/src/lib/materialRelease.js";
import {
  readMaterialReleaseDeskDetails,
  readMaterialReleaseQueue,
} from "./material-release.js";
import type { StaffIdentity, StaffRole } from "./staff-sessions.js";

const { validateStaffSession } = vi.hoisted(() => ({
  validateStaffSession: vi.fn(),
}));

vi.mock("drizzle-orm/mysql2", async () => {
  const actual = await vi.importActual<typeof import("drizzle-orm/mysql2")>("drizzle-orm/mysql2");
  return {
    ...actual,
    drizzle: () => ({
      transaction: async (run: (tx: unknown) => Promise<unknown>) => {
        const tx = {
          select() {
            return {
              from() {
                return {
                  where() {
                    return {
                      for() {
                        return { limit: async () => [] };
                      },
                      limit: async () => [],
                      orderBy() {
                        return { for: () => [] };
                      },
                    };
                  },
                };
              },
            };
          },
          insert() {
            return { values: async () => ({ insertId: 1 }) };
          },
          update() {
            return { set: () => ({ where: async () => undefined }) };
          },
        };
        return run(tx);
      },
    }),
  };
});

vi.mock("./staff-sessions.js", async () => {
  const actual = await vi.importActual<typeof import("./staff-sessions.js")>("./staff-sessions.js");
  return { ...actual, validateStaffSession };
});

vi.mock("./factory-settings.js", () => import("./test-support/strict-factory-settings.js"));
vi.mock("./db.js", async () => {
  const schema = await import("../drizzle/schema.js");
  return {
    schema,
    db: {
      select() {
        return {
          from() {
            return {
              where() {
                return {
                  orderBy: () => [],
                  limit: async () => [],
                };
              },
              orderBy: () => [],
            };
          },
        };
      },
    },
    pool: {
      async getConnection() {
        return {
          async query(text: string) {
            if (text.includes("GET_LOCK")) return [[{ locked: 1 }]];
            if (text.includes("RELEASE_LOCK")) return [[{ released: 1 }]];
            throw new Error(text);
          },
          release() {},
          destroy() {},
        };
      },
    },
  };
});

import { appRouter } from "./routers.js";

function makeStaff(roles: StaffRole[], userId = 10, name = "أمين المخزون"): StaffIdentity {
  return {
    userId,
    sessionId: 1,
    name,
    loginName: "stock-user",
    roles,
    expiresAt: Date.now() + 60_000,
  };
}

const sessions = new Map<string, StaffIdentity>();

function caller(identity: StaffIdentity | null) {
  const token = identity ? `staff-${identity.userId}-${identity.roles.join(".")}` : undefined;
  if (identity && token) sessions.set(token, identity);
  validateStaffSession.mockImplementation(async (presented: string | undefined) =>
    presented ? sessions.get(presented) ?? null : null
  );
  return appRouter.createCaller({ staffToken: token });
}

beforeEach(() => {
  sessions.clear();
  validateStaffSession.mockReset();
});

describe("Material Release Desk Access Guards", () => {
  it("allows stock_manager and admin to open the desk", () => {
    expect(canUseMaterialReleaseDesk(["stock_manager"])).toBe(true);
    expect(canUseMaterialReleaseDesk(["admin"])).toBe(true);
    expect(canUseMaterialReleaseDesk(["admin", "stock_manager"])).toBe(true);
  });

  it("forbids unauthorized factory roles from opening the desk", () => {
    expect(canUseMaterialReleaseDesk(["sales_person"])).toBe(false);
    expect(canUseMaterialReleaseDesk(["laminating"])).toBe(false);
    expect(canUseMaterialReleaseDesk(["cutting"])).toBe(false);
    expect(canUseMaterialReleaseDesk(["auto_line"])).toBe(false);
    expect(canUseMaterialReleaseDesk(["frame_architrave"])).toBe(false);
    expect(canUseMaterialReleaseDesk(["packing"])).toBe(false);
    expect(canUseMaterialReleaseDesk(null)).toBe(false);
    expect(canUseMaterialReleaseDesk(undefined)).toBe(false);
  });

  it("enforces that only stock_manager can perform material release", () => {
    expect(canPerformMaterialRelease(["stock_manager"])).toBe(true);
    expect(canPerformMaterialRelease(["admin", "stock_manager"])).toBe(true);
    // Admin alone cannot release materials: physical release is strictly stock_manager
    expect(canPerformMaterialRelease(["admin"])).toBe(false);
    expect(canPerformMaterialRelease(["sales_coordinator"])).toBe(false);
    expect(canPerformMaterialRelease(["production_manager"])).toBe(false);
  });

  it("handles desk access status states correctly", () => {
    expect(materialReleaseDeskAccess(undefined, "pending")).toBe("loading");
    expect(materialReleaseDeskAccess(null, "error")).toBe("needs_staff_identity");
    expect(materialReleaseDeskAccess(null, "success")).toBe("needs_staff_identity");
    expect(materialReleaseDeskAccess({ roles: ["sales_person"] }, "success")).toBe("forbidden");
    expect(materialReleaseDeskAccess({ roles: ["stock_manager"] }, "success")).toBe("allowed");
  });
});

describe("Material Release Idempotency Key", () => {
  it("generates a valid, collision-resistant key matching the regex constraint", () => {
    const key1 = generateMaterialReleaseIdempotencyKey(42);
    const key2 = generateMaterialReleaseIdempotencyKey(42);

    expect(key1).toMatch(/^[A-Za-z0-9][A-Za-z0-9_-]{7,63}$/);
    expect(key2).toMatch(/^[A-Za-z0-9][A-Za-z0-9_-]{7,63}$/);
    expect(key1).toContain("mr-ord42-");
    expect(key1).not.toBe(key2);
  });
});

describe("Material State & Commercial Metadata", () => {
  it("provides accurate Arabic labels and status styles for all material states", () => {
    const fully = materialStateMeta("fully_reserved");
    expect(fully.labelAr).toContain("محجوز بالكامل");
    expect(fully.color).toContain("text-emerald-700");

    const partial = materialStateMeta("partially_reserved");
    expect(partial.labelAr).toContain("حجز جزئي");
    expect(partial.color).toContain("text-amber-800");

    const pending = materialStateMeta("pending_materials");
    expect(pending.labelAr).toContain("بانتظار الحجز");

    const released = materialStateMeta("released");
    expect(released.labelAr).toContain("تم صرف المواد");
  });

  it("provides commercial status labels", () => {
    expect(commercialStatusMeta("approved").labelAr).toBe("معتمد");
    expect(commercialStatusMeta("draft").labelAr).toBe("مسودة");
    expect(commercialStatusMeta("rejected").labelAr).toBe("مرفوض");
  });
});

describe("Material Release tRPC Router Authorization", () => {
  it("restricts queue procedure to stock_manager and admin", async () => {
    // Unauthenticated
    await expect(caller(null).materialRelease.queue()).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });

    // Unauthorized role
    await expect(caller(makeStaff(["sales_person"])).materialRelease.queue()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });

    // Allowed roles
    await expect(caller(makeStaff(["stock_manager"])).materialRelease.queue()).resolves.toBeDefined();
    await expect(caller(makeStaff(["admin"])).materialRelease.queue()).resolves.toBeDefined();
  });

  it("allows stock_manager, admin, production_manager, sales_coordinator to inspect desk details", async () => {
    // Unauthenticated
    await expect(
      caller(null).materialRelease.deskDetails({ orderId: 1 })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });

    // Unauthorized role
    await expect(
      caller(makeStaff(["sales_person"])).materialRelease.deskDetails({ orderId: 1 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    // Allowed role (will return NOT_FOUND on fake DB because order 9999 does not exist)
    await expect(
      caller(makeStaff(["stock_manager"])).materialRelease.deskDetails({ orderId: 9999 })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    await expect(
      caller(makeStaff(["production_manager"])).materialRelease.deskDetails({ orderId: 9999 })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("strictly enforces stock_manager for material release mutation", async () => {
    const input = { orderId: 1, idempotencyKey: "mr-ord1-abc-12345" };

    // Unauthenticated
    await expect(caller(null).materialRelease.release(input)).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });

    // Admin alone is forbidden from executing the physical release
    await expect(caller(makeStaff(["admin"])).materialRelease.release(input)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });

    // Sales coordinator is forbidden
    await expect(caller(makeStaff(["sales_coordinator"])).materialRelease.release(input)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });

    // Production manager is forbidden
    await expect(caller(makeStaff(["production_manager"])).materialRelease.release(input)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });

    // stock_manager is authorized (fails on NOT_FOUND with mock DB, proving auth gate passed!)
    await expect(caller(makeStaff(["stock_manager"])).materialRelease.release(input)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });

    // Dual admin + stock_manager is authorized
    await expect(
      caller(makeStaff(["admin", "stock_manager"])).materialRelease.release(input)
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("Material Release Desk Query Logic", () => {
  it("readMaterialReleaseQueue filters and maps candidate orders accurately", async () => {
    const mockDb = {
      select() {
        return {
          from() {
            return {
              where() {
                return {
                  orderBy: () => [
                    {
                      id: 1,
                      canonicalNumber: "SND-2026-0001",
                      customerName: "عميل تجربة",
                      customerPhone: "0501234567",
                      productName: "باب WPC رئيسي",
                      totalDoors: 5,
                      commercialStatus: "approved",
                      materialState: "fully_reserved",
                      createdAt: 1700000000000,
                    },
                    {
                      id: 2,
                      canonicalNumber: "SND-2026-0002",
                      customerName: "شركة البناء",
                      customerPhone: "0507654321",
                      productName: "باب داخلي",
                      totalDoors: 10,
                      commercialStatus: "approved",
                      materialState: "partially_reserved",
                      createdAt: 1700000001000,
                    },
                    {
                      id: 3,
                      canonicalNumber: "SND-2026-0003",
                      customerName: "مؤسسة الأبواب",
                      customerPhone: "0559998888",
                      productName: "باب مقاوم للماء",
                      totalDoors: 2,
                      commercialStatus: "approved",
                      materialState: "released",
                      createdAt: 1700000002000,
                    },
                  ],
                };
              },
            };
          },
        };
      },
    };

    const all = await readMaterialReleaseQueue(mockDb as never, { status: "all" });
    expect(all).toHaveLength(3);
    expect(all[0].canRelease).toBe(true);
    expect(all[1].canRelease).toBe(false);
    expect(all[2].canRelease).toBe(false);

    const readyOnly = await readMaterialReleaseQueue(mockDb as never, { status: "ready_for_release" });
    expect(readyOnly).toHaveLength(1);
    expect(readyOnly[0].id).toBe(1);

    const searchResult = await readMaterialReleaseQueue(mockDb as never, { search: "البناء" });
    expect(searchResult).toHaveLength(1);
    expect(searchResult[0].canonicalNumber).toBe("SND-2026-0002");
  });

  it("readMaterialReleaseDeskDetails blocks release if advance payment is missing or shortage exists", async () => {
    // Mock DB where order 10 is approved but partially_reserved with shortage
    let queryStep = 0;
    const mockDb = {
      select() {
        queryStep++;
        return {
          from() {
            return {
              where() {
                return {
                  limit: async () => {
                    // Step 1: Order
                    if (queryStep === 1) {
                      return [
                        {
                          id: 10,
                          canonicalNumber: "SND-2026-0010",
                          customerName: "العميل أ",
                          customerPhone: "0500000001",
                          productName: "باب WPC",
                          totalDoors: 4,
                          commercialStatus: "approved",
                          materialState: "partially_reserved",
                          acceptedTotalMinor: 500000n,
                          reservationAdvancePolicyId: 1,
                          createdAt: 1700000000000,
                        },
                      ];
                    }
                    // Step 2: Release (not released yet)
                    if (queryStep === 2) return [];
                    // Step 4: Advance policy (50% = 5000 bps)
                    if (queryStep === 4) return [{ requiredAdvanceBps: 5000 }];
                    // Step 5: Snapshot header
                    if (queryStep === 5) {
                      return [
                        {
                          id: 101,
                          ruleSetVersion: 2,
                          lineageCode: "LIN-101",
                        },
                      ];
                    }
                    return [];
                  },
                  orderBy: () => [
                    {
                      id: 201,
                      lineNumber: 1,
                      inventoryItemId: 5,
                      requiredQty: 4,
                      unit: "لوح",
                    },
                  ],
                  then(fn: any) {
                    return Promise.resolve([]).then(fn);
                  },
                };
              },
            };
          },
        };
      },
    };

    const details = await readMaterialReleaseDeskDetails(mockDb as never, { orderId: 10 });
    expect(details.order.canonicalNumber).toBe("SND-2026-0010");
    expect(details.canRelease).toBe(false);
    expect(details.blockingReason).toBe("يوجد نقص في بعض مواد المخزون، الحجز جزئي فقط");
  });
});
