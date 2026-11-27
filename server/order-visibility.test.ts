import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StaffIdentity, StaffRole } from "./staff-sessions.js";
import { resetTestFactorySettings, setTestFactorySettings } from "./test-support/strict-factory-settings.js";
import { isSalesPersonOnly, orderVisibleTo } from "./order-visibility.js";

const store = vi.hoisted(() => ({ orders: [] as Array<Record<string, unknown>>, audits: [] as unknown[] }));
const { validateStaffSession } = vi.hoisted(() => ({ validateStaffSession: vi.fn() }));

vi.mock("./staff-sessions.js", async () => {
  const actual = await vi.importActual<typeof import("./staff-sessions.js")>("./staff-sessions.js");
  return { ...actual, validateStaffSession };
});
vi.mock("./factory-settings.js", () => import("./test-support/strict-factory-settings.js"));

function boundNumbers(condition: unknown): number[] {
  const found: number[] = [];
  const seen = new Set<unknown>();
  const walk = (node: unknown) => {
    if (node === null || typeof node !== "object" || seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) return node.forEach(walk);
    const record = node as Record<string, unknown>;
    if ("value" in record && typeof record.value === "number") found.push(record.value);
    Object.values(record).forEach(walk);
  };
  walk(condition);
  return found;
}

vi.mock("./db.js", async () => {
  const schema = await import("../drizzle/schema.js");
  const reader = {
    select() {
      return {
        from(table: unknown) {
          return {
            where(cond: unknown) {
              const rows = () => {
                if (table !== schema.doorOrders) return [];
                const ids = boundNumbers(cond);
                return ids.length > 0 ? store.orders.filter((o) => o.id === ids[0]) : [...store.orders];
              };
              const chain = {
                orderBy: async () => rows(),
                limit: async () => rows(),
                for: () => chain,
                then: (resolve: (value: unknown) => unknown) => Promise.resolve(rows()).then(resolve),
              };
              return chain;
            },
          };
        },
      };
    },
  };
  return {
    schema,
    pool: {},
    db: {
      ...reader,
      transaction: async (work: (tx: unknown) => unknown) =>
        work({
          ...reader,
          update: () => ({ set: () => ({ where: async () => undefined }) }),
          insert: () => ({ values: async (value: unknown) => store.audits.push(value) }),
        }),
    },
  };
});

import { appRouter } from "./routers.js";

function staff(roles: StaffRole[], userId: number): StaffIdentity {
  return { userId, sessionId: 1, name: "موظف", loginName: `u${userId}`, roles, expiresAt: Date.now() + 60_000 };
}
function caller(identity: StaffIdentity) {
  validateStaffSession.mockImplementation(async (token: string | undefined) => (token ? identity : null));
  return appRouter.createCaller({ staffToken: "t" });
}

function order(id: number, createdByStaffUserId: number | null) {
  return {
    id,
    canonicalNumber: `SD-2026-00000${id}`,
    customerName: `عميل ${id}`,
    customerPhone: "0500000000",
    customerEmail: null,
    productId: "wpc",
    productName: "باب WPC",
    totalDoors: 1,
    basePrice: 0,
    totalPrice: 0,
    commercialStatus: "draft",
    materialState: "not_started",
    acceptedTotalMinor: null,
    contractTotalMinor: null,
    approvedBomRuleSetId: null,
    selections: {},
    subSelections: {},
    dimensions: {},
    notes: null,
    priority: "normal",
    createdByStaffUserId,
    createdAt: id,
    updatedAt: id,
  };
}

beforeEach(() => {
  store.orders = [order(1, 41), order(2, 99), order(3, null)];
  store.audits = [];
  validateStaffSession.mockReset();
});
afterEach(() => resetTestFactorySettings());

describe("sales person visibility rules", () => {
  it("restricts only a sales person without coordinator or admin roles", () => {
    expect(isSalesPersonOnly(["sales_person"])).toBe(true);
    expect(isSalesPersonOnly(["sales_person", "sales_coordinator"])).toBe(false);
    expect(isSalesPersonOnly(["sales_person", "admin"])).toBe(false);
    expect(isSalesPersonOnly(["sales_coordinator"])).toBe(false);
    expect(orderVisibleTo({ restricted: true, userId: 41 }, { createdByStaffUserId: null })).toBe(false);
    expect(orderVisibleTo({ restricted: false, userId: 41 }, { createdByStaffUserId: null })).toBe(true);
  });

  it("own: the sales person lists only their orders, never orders without a creator", async () => {
    setTestFactorySettings({ salesPersonVisibility: "own" });
    const rows = await caller(staff(["sales_person"], 41)).orders.commercialQueue();
    expect(rows.map((row) => row.id)).toEqual([1]);
  });

  it("own: opening another person's order or an old order is refused", async () => {
    setTestFactorySettings({ salesPersonVisibility: "own" });
    const sales = caller(staff(["sales_person"], 41));
    await expect(sales.orders.commercialDetails({ orderId: 2 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(sales.orders.commercialDetails({ orderId: 3 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(sales.orders.commercialDetails({ orderId: 1 })).resolves.toMatchObject({ id: 1 });
    await expect(sales.orders.submitForCoordinatorReview({ orderId: 2 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(sales.bomRules.previewOrderReadiness({ orderId: 2 })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("all: the sales person sees every commercial order", async () => {
    setTestFactorySettings({ salesPersonVisibility: "all" });
    const rows = await caller(staff(["sales_person"], 41)).orders.commercialQueue();
    expect(rows.map((row) => row.id).sort()).toEqual([1, 2, 3]);
  });

  it.each<StaffRole[]>([["sales_coordinator"], ["admin"], ["sales_person", "sales_coordinator"]])(
    "own never narrows %s",
    async (...roles) => {
      setTestFactorySettings({ salesPersonVisibility: "own" });
      const rows = await caller(staff(roles, 50)).orders.commercialQueue();
      expect(rows.map((row) => row.id).sort()).toEqual([1, 2, 3]);
      await expect(caller(staff(roles, 50)).orders.commercialDetails({ orderId: 3 })).resolves.toMatchObject({ id: 3 });
    }
  );

  it.each<StaffRole>(["stock_manager", "production_manager", "packing"])("does not open the sales queue to %s", async (role) => {
    await expect(caller(staff([role], 60)).orders.commercialQueue()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
