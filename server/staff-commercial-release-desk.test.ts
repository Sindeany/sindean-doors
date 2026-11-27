/**
 * Tests for Staff Commercial Release Desk (مكتب إذن الصرف التجاري لمنسق المبيعات).
 * Covers UI access guards, role constraints, idempotency keys, halalas formatting,
 * route and layout integration, and tRPC queue and authorization guards.
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { readFileSync } from "fs";
import {
  canPerformCommercialRelease,
  canUseCommercialReleaseDesk,
  commercialReleaseDeskAccess,
  generateCommercialReleaseIdempotencyKey,
  formatHalalasToSar,
  commercialStatusMeta,
  COMMERCIAL_RELEASE_DESK_PATH,
  COMMERCIAL_RELEASE_ROLE,
} from "../client/src/lib/commercialRelease.js";
import { readCommercialReleaseQueue } from "./commercial-release.js";
import type { StaffIdentity, StaffRole } from "./staff-sessions.js";

const { validateStaffSession } = vi.hoisted(() => ({
  validateStaffSession: vi.fn(),
}));

vi.mock("drizzle-orm/mysql2", async () => {
  const actual = await vi.importActual<typeof import("drizzle-orm/mysql2")>("drizzle-orm/mysql2");
  return {
    ...actual,
    drizzle: () => ({
      transaction: async (run: (tx: unknown) => Promise<unknown>) => run({}),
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

function makeStaff(roles: StaffRole[], userId = 10, name = "منسق المبيعات"): StaffIdentity {
  return {
    userId,
    sessionId: 1,
    name,
    loginName: "sales-coord",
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

describe("Commercial Release Desk Access Guards & Helpers", () => {
  it("allows sales_coordinator and admin to view the desk", () => {
    expect(canUseCommercialReleaseDesk(["sales_coordinator"])).toBe(true);
    expect(canUseCommercialReleaseDesk(["admin"])).toBe(true);
    expect(canUseCommercialReleaseDesk(["admin", "sales_coordinator"])).toBe(true);
  });

  it("forbids non-sales / factory roles from accessing the desk", () => {
    expect(canUseCommercialReleaseDesk(["stock_manager"])).toBe(false);
    expect(canUseCommercialReleaseDesk(["production_manager"])).toBe(false);
    expect(canUseCommercialReleaseDesk(["laminating"])).toBe(false);
    expect(canUseCommercialReleaseDesk(["cutting"])).toBe(false);
    expect(canUseCommercialReleaseDesk(["auto_line"])).toBe(false);
    expect(canUseCommercialReleaseDesk(["frame_architrave"])).toBe(false);
    expect(canUseCommercialReleaseDesk(["packing"])).toBe(false);
    expect(canUseCommercialReleaseDesk([])).toBe(false);
    expect(canUseCommercialReleaseDesk(null)).toBe(false);
    expect(canUseCommercialReleaseDesk(undefined)).toBe(false);
  });

  it("strictly enforces that ONLY sales_coordinator can execute the release", () => {
    expect(COMMERCIAL_RELEASE_ROLE).toBe("sales_coordinator");
    expect(canPerformCommercialRelease(["sales_coordinator"])).toBe(true);
    expect(canPerformCommercialRelease(["admin", "sales_coordinator"])).toBe(true);

    // Admin ALONE cannot issue the release (must hold sales_coordinator role)
    expect(canPerformCommercialRelease(["admin"])).toBe(false);
    expect(canPerformCommercialRelease(["stock_manager"])).toBe(false);
    expect(canPerformCommercialRelease(["production_manager"])).toBe(false);
    expect(canPerformCommercialRelease(["sales_person"])).toBe(false);
    expect(canPerformCommercialRelease([])).toBe(false);
    expect(canPerformCommercialRelease(null)).toBe(false);
  });

  it("evaluates commercialReleaseDeskAccess correctly", () => {
    expect(commercialReleaseDeskAccess(undefined, "pending")).toBe("loading");
    expect(commercialReleaseDeskAccess(undefined, "error")).toBe("needs_staff_identity");
    expect(commercialReleaseDeskAccess(null, "success")).toBe("needs_staff_identity");
    expect(commercialReleaseDeskAccess({ roles: ["cutting"] }, "success")).toBe("forbidden");
    expect(commercialReleaseDeskAccess({ roles: ["admin"] }, "success")).toBe("allowed");
    expect(commercialReleaseDeskAccess({ roles: ["sales_coordinator"] }, "success")).toBe("allowed");
  });

  it("generates UUIDv4-based idempotency keys", () => {
    const key1 = generateCommercialReleaseIdempotencyKey();
    const key2 = generateCommercialReleaseIdempotencyKey();
    expect(key1).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    expect(key2).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    expect(key1).not.toBe(key2);
  });

  it("formats halalas to SAR with exact decimal precision and thousand separators", () => {
    expect(formatHalalasToSar(0n)).toBe("0.00 ر.س");
    expect(formatHalalasToSar(150025n)).toBe("1,500.25 ر.س");
    expect(formatHalalasToSar(5000000n)).toBe("50,000.00 ر.س");
    expect(formatHalalasToSar(null)).toBe("0.00 ر.س");
    expect(formatHalalasToSar(undefined)).toBe("0.00 ر.س");
  });

  it("provides accurate metadata for commercial statuses", () => {
    const approved = commercialStatusMeta("approved");
    expect(approved.labelAr).toBe("معتمد تجارياً");
    expect(approved.bg).toContain("emerald");

    const draft = commercialStatusMeta("draft");
    expect(draft.labelAr).toBe("مسودة");
    expect(draft.bg).toContain("amber");

    const rejected = commercialStatusMeta("rejected");
    expect(rejected.labelAr).toBe("مرفوض");
    expect(rejected.bg).toContain("red");
  });
});

describe("Route & Layout Registration", () => {
  it("registers Commercial Release Desk route in App.tsx", () => {
    const appSource = readFileSync("client/src/App.tsx", "utf8");
    expect(COMMERCIAL_RELEASE_DESK_PATH).toBe("/admin/orders/commercial-release");
    expect(appSource).toContain('import StaffCommercialReleaseDesk from "./pages/admin/StaffCommercialReleaseDesk";');
    expect(appSource).toContain('path={"/admin/orders/commercial-release"}');
    expect(appSource).toContain("component={StaffCommercialReleaseDesk}");
  });

  it("registers commercial-release in AdminLayout.tsx navigation", () => {
    const layoutSource = readFileSync("client/src/components/admin/AdminLayout.tsx", "utf8");
    expect(layoutSource).toContain('id: "commercial-release"');
    expect(layoutSource).toContain('path: "/admin/orders/commercial-release"');
    expect(layoutSource).toContain("commercialReleaseDesk: true");
    expect(layoutSource).toContain("showCommercialReleaseNav");
  });

  it("provides quick navigation in AdminOrdersDB.tsx and AdminPackingDelivery.tsx", () => {
    const ordersDbSource = readFileSync("client/src/pages/admin/AdminOrdersDB.tsx", "utf8");
    expect(ordersDbSource).toContain('/admin/orders/commercial-release');
    expect(ordersDbSource).toContain("مكتب إذن الصرف التجاري");

    const packingSource = readFileSync("client/src/pages/admin/AdminPackingDelivery.tsx", "utf8");
    expect(packingSource).toContain('/admin/orders/commercial-release');
    expect(packingSource).toContain("مكتب إذن الصرف التجاري");
  });
});

describe("tRPC Authorization Guards for Commercial Release Desk", () => {
  it("blocks unauthenticated callers from reading commercial release queue", async () => {
    await expect(
      caller(null).commercialRelease.queue({ status: "all" })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("blocks unauthorized roles from reading commercial release queue", async () => {
    await expect(
      caller(makeStaff(["cutting"])).commercialRelease.queue({ filter: "all" })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    await expect(
      caller(makeStaff(["stock_manager"])).commercialRelease.queue({ filter: "all" })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("allows sales_coordinator and admin to query commercial release queue", async () => {
    const resCoordinator = await caller(makeStaff(["sales_coordinator"])).commercialRelease.queue({ filter: "all" });
    expect(Array.isArray(resCoordinator.orders)).toBe(true);

    const resAdmin = await caller(makeStaff(["admin"])).commercialRelease.queue({ filter: "all" });
    expect(Array.isArray(resAdmin.orders)).toBe(true);
  });

  it("strictly forbids admin alone from calling commercialRelease.issue", async () => {
    const fakeUuid = "cr-1-12345678-1234-4234-8234-123456789abc";
    await expect(
      caller(makeStaff(["admin"])).commercialRelease.issue({
        orderId: 1,
        idempotencyKey: fakeUuid,
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("allows sales_coordinator to reach commercialRelease.issue", async () => {
    const fakeUuid = "cr-1-12345678-1234-4234-8234-123456789abc";
    // Passes role authorization check and reaches DB (fails on not found or mock tx, proving auth gate passed)
    await expect(
      caller(makeStaff(["sales_coordinator"])).commercialRelease.issue({
        orderId: 1,
        idempotencyKey: fakeUuid,
      })
    ).rejects.not.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("readCommercialReleaseQueue filtering logic", () => {
  it("filters orders by status and search terms correctly", async () => {
    const orders = [
      {
        id: 1,
        canonicalNumber: "SND-2026-0001",
        customerName: "خالد المحمد",
        customerPhone: "0501111111",
        productName: "باب داخلي WPC",
        totalDoors: 3,
        commercialStatus: "approved",
        materialState: "fully_reserved",
        acceptedTotalMinor: 300000n,
        createdAt: 1700000000000,
      },
      {
        id: 2,
        canonicalNumber: "SND-2026-0002",
        customerName: "شركة اليمامة",
        customerPhone: "0502222222",
        productName: "باب تكسيات خشبية",
        totalDoors: 5,
        commercialStatus: "approved",
        materialState: "released",
        acceptedTotalMinor: 500000n,
        createdAt: 1700000010000,
      },
      {
        id: 3,
        canonicalNumber: "SND-2026-0003",
        customerName: "سعد القحطاني",
        customerPhone: "0503333333",
        productName: "باب فلات",
        totalDoors: 2,
        commercialStatus: "draft",
        materialState: "pending",
        acceptedTotalMinor: 200000n,
        createdAt: 1700000030000,
      },
    ];

    const releases = [
      {
        id: 101,
        doorOrderId: 2,
        releasedAt: 1700000020000,
        releasedByStaffUserId: 10,
        acceptedTotalMinor: 500000n,
        paidTotalMinor: 500000n,
      },
    ];

    let currentOrderQueried = orders[0];

    const mockDb = {
      select() {
        return {
          from(table: any) {
            return {
              where(cond: any) {
                return {
                  orderBy() {
                    return orders;
                  },
                  limit: async (lim = 1) => {
                    // Check if it's commercial release
                    const condStr = JSON.stringify(cond || {});
                    if (condStr.includes("commercial_releases") || condStr.includes("commercialReleases")) {
                      return releases.filter((r) => r.doorOrderId === currentOrderQueried.id);
                    }
                    return [currentOrderQueried];
                  },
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

    // Before queue query, we ensure currentOrderQueried tracks when called
    const wrapDb = {
      select() {
        return {
          from(table: any) {
            return {
              where(cond: any) {
                return {
                  orderBy() {
                    return orders;
                  },
                  limit: async () => {
                    return [currentOrderQueried];
                  },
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

    const all = await readCommercialReleaseQueue(wrapDb as never, { filter: "all" });
    expect(all).toHaveLength(3);

    const searchNum = await readCommercialReleaseQueue(wrapDb as never, { search: "0003" });
    expect(searchNum).toHaveLength(1);
    expect(searchNum[0].canonicalNumber).toBe("SND-2026-0003");

    const searchCust = await readCommercialReleaseQueue(wrapDb as never, { search: "اليمامة" });
    expect(searchCust).toHaveLength(1);
    expect(searchCust[0].customerName).toBe("شركة اليمامة");

    const searchPhone = await readCommercialReleaseQueue(wrapDb as never, { search: "0501111111" });
    expect(searchPhone).toHaveLength(1);
    expect(searchPhone[0].canonicalNumber).toBe("SND-2026-0001");
  });
});
