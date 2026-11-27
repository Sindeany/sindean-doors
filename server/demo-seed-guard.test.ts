/**
 * Demo seed stays out of a real database unless development opts in.
 * The database is an in-memory mock. These tests never open MySQL.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { assertDemoSeedAllowed } from "./demo-seed-guard.js";

const originalNodeEnv = process.env.NODE_ENV;
const originalAllowDemoSeed = process.env.ALLOW_DEMO_SEED;

const harness = vi.hoisted(() => ({
  accesses: [] as string[],
  inserted: [] as Array<Record<string, unknown>>,
  mode: "block" as "block" | "inventory",
}));

vi.mock("./admin-sessions.js", () => ({
  validateAdminSession: vi.fn(async (token: string | undefined) => token === "valid-admin-token"),
}));

vi.mock("./factory-settings.js", () => import("./test-support/strict-factory-settings.js"));
vi.mock("./db.js", async () => {
  const schema = await import("../drizzle/schema.js");

  const blocked = new Proxy(function blockedCall() {}, {
    get(_target, prop) {
      if (prop === "then" || typeof prop === "symbol") return undefined;
      harness.accesses.push(`get:${String(prop)}`);
      return blocked;
    },
    apply() {
      harness.accesses.push("apply");
      return blocked;
    },
  });

  const inventoryDb = {
    query: {
      inventoryItems: {
        async findFirst() {
          harness.accesses.push("query.inventoryItems.findFirst");
          return undefined;
        },
      },
    },
    insert(table: unknown) {
      harness.accesses.push(table === schema.inventoryItems ? "insert:inventoryItems" : "insert:other");
      return {
        async values(row: Record<string, unknown>) {
          harness.accesses.push("insert.values");
          harness.inserted.push(row);
          return [{ insertId: harness.inserted.length }];
        },
      };
    },
  };

  const db = new Proxy({} as Record<string, unknown>, {
    get(_target, prop) {
      if (prop === "then" || typeof prop === "symbol") return undefined;
      if (harness.mode === "inventory" && typeof prop === "string" && prop in inventoryDb) {
        return inventoryDb[prop as keyof typeof inventoryDb];
      }
      harness.accesses.push(String(prop));
      return blocked;
    },
  });

  return { schema, pool: {}, db };
});

import { complaintsRouter } from "./complaints.router.js";
import { decisionLogRouter } from "./decisionLog.router.js";
import { distributorsAdminRouter } from "./distributors-admin.router.js";
import { inventoryRouter } from "./inventory.router.js";
import { packingRouter } from "./packing.router.js";
import { postOrderReviewRouter } from "./postOrderReview.router.js";
import { productsRouter } from "./products.router.js";

const FORBIDDEN = {
  code: "FORBIDDEN",
  message: "البيانات التجريبية معطلة في هذه البيئة",
};

const adminCtx = { adminToken: "valid-admin-token" };

const demoSeeds = [
  ["inventory", () => inventoryRouter.createCaller(adminCtx).seed()],
  ["complaints", () => complaintsRouter.createCaller(adminCtx).seed()],
  ["decisionLog", () => decisionLogRouter.createCaller(adminCtx).seed()],
  ["distributorsAdmin", () => distributorsAdminRouter.createCaller(adminCtx).seed()],
  ["packing", () => packingRouter.createCaller(adminCtx).seed()],
  ["postOrderReview", () => postOrderReviewRouter.createCaller(adminCtx).seed()],
  ["products", () => productsRouter.createCaller(adminCtx).seed()],
] as const;

function restoreEnv() {
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalNodeEnv;
  if (originalAllowDemoSeed === undefined) delete process.env.ALLOW_DEMO_SEED;
  else process.env.ALLOW_DEMO_SEED = originalAllowDemoSeed;
}

afterEach(() => {
  restoreEnv();
  harness.accesses = [];
  harness.inserted = [];
  harness.mode = "block";
});

describe("assertDemoSeedAllowed", () => {
  it("rejects production even when the opt-in flag is set", () => {
    process.env.NODE_ENV = "production";
    process.env.ALLOW_DEMO_SEED = "true";
    expect(() => assertDemoSeedAllowed()).toThrowError(expect.objectContaining(FORBIDDEN));
  });

  it("rejects development when the opt-in flag is absent", () => {
    process.env.NODE_ENV = "development";
    delete process.env.ALLOW_DEMO_SEED;
    expect(() => assertDemoSeedAllowed()).toThrowError(expect.objectContaining(FORBIDDEN));
  });

  it("rejects production when the opt-in flag is absent", () => {
    process.env.NODE_ENV = "production";
    delete process.env.ALLOW_DEMO_SEED;
    expect(() => assertDemoSeedAllowed()).toThrowError(expect.objectContaining(FORBIDDEN));
  });

  it("allows development only when the opt-in flag is true", () => {
    process.env.NODE_ENV = "development";
    process.env.ALLOW_DEMO_SEED = "true";
    expect(() => assertDemoSeedAllowed()).not.toThrow();
  });
});

describe("demo seed procedures", () => {
  it.each(demoSeeds)(
    "%s.seed is forbidden and does not touch db when production opts in",
    async (_name, call) => {
      process.env.NODE_ENV = "production";
      process.env.ALLOW_DEMO_SEED = "true";
      harness.mode = "block";
      await expect(call()).rejects.toMatchObject(FORBIDDEN);
      expect(harness.accesses).toEqual([]);
    }
  );

  it("inventory.seed still inserts the demo rows when development opts in", async () => {
    process.env.NODE_ENV = "development";
    process.env.ALLOW_DEMO_SEED = "true";
    harness.mode = "inventory";

    const result = await inventoryRouter.createCaller(adminCtx).seed();

    expect(result).toEqual({ ok: true, count: 10 });
    expect(harness.accesses).toContain("query.inventoryItems.findFirst");
    expect(harness.accesses.filter(access => access === "insert:inventoryItems")).toHaveLength(10);
    expect(harness.inserted).toHaveLength(10);
    expect(harness.inserted[0]).toMatchObject({
      code: "WPC-45-WHT",
      name: "لوح WPC 45mm أبيض مطفي",
      currentQty: 320,
      supplier: "شركة البلاستيك المتحدة",
      supplierPhone: "0501234567",
    });
    expect(harness.accesses).not.toContain("insert:other");
  });
});
