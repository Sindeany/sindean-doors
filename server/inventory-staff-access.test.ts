/**
 * Phase 2 item 10 — stock pages under staff login.
 * inventory.list/create/update/delete accept the legacy admin session, or a staff session
 * with stock_manager or admin. Every other inventory procedure keeps its old guard.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StaffIdentity, StaffRole } from "./staff-sessions.js";

const { validateAdminSession, validateStaffSession, memory } = vi.hoisted(() => ({
  validateAdminSession: vi.fn(),
  validateStaffSession: vi.fn(),
  memory: { reads: 0, writes: 0 },
}));

vi.mock("./admin-sessions.js", () => ({ validateAdminSession }));
vi.mock("./staff-sessions.js", () => ({ validateStaffSession }));
vi.mock("./factory-settings.js", () => import("./test-support/strict-factory-settings.js"));
vi.mock("./db.js", async () => {
  const schema = await import("../drizzle/schema.js");
  const reached = () => {
    memory.writes += 1;
    throw new Error("HANDLER_REACHED");
  };
  return {
    schema,
    pool: {},
    db: {
      query: {
        inventoryItems: {
          async findMany() {
            memory.reads += 1;
            return [];
          },
        },
        inventoryTransactions: {
          async findMany() {
            return [];
          },
        },
      },
      insert: () => ({ values: async () => reached() }),
      transaction: async () => reached(),
      select: reached,
      update: reached,
      delete: reached,
    },
  };
});

import { inventoryRouter } from "./inventory.router.js";

const ALL_ROLES = [
  "admin",
  "stock_manager",
  "production_manager",
  "sales_coordinator",
  "sales_person",
  "laminating",
  "cutting",
  "auto_line",
  "frame_architrave",
  "packing",
] as const satisfies readonly StaffRole[];

const STOCK_DESK_ROLES: StaffRole[] = ["stock_manager", "admin"];

function identity(roles: StaffRole[], userId = 41): StaffIdentity {
  return {
    userId,
    sessionId: 900 + userId,
    name: "مسؤول مخزون",
    loginName: "stock-" + userId,
    roles,
    expiresAt: Date.now() + 60_000,
  };
}

function caller(options: { staff?: StaffIdentity | null; adminToken?: string; origin?: string }) {
  validateStaffSession.mockImplementation(async (token: string | undefined) => {
    if (!token || !options.staff) return null;
    return options.staff;
  });
  return inventoryRouter.createCaller({
    adminToken: options.adminToken,
    staffToken: options.staff ? "staff-session" : undefined,
    req: { headers: options.origin ? { origin: options.origin } : {} } as never,
  });
}

const metadata = {
  code: "WPC-1",
  name: "لوح",
  category: "wpc_board" as const,
  unit: "لوح",
  minQty: 1,
  maxQty: 10,
  reorderQty: 5,
  unitCost: 1,
};

const movement = {
  itemId: 7,
  type: "receive" as const,
  quantity: 4,
  reference: "PO-1",
  date: "2026-10-05",
};

const stocktake = {
  sessionRef: "ST-1",
  date: "2026-10-05",
  adjustments: [{ itemId: 7, actualQty: 3 }],
};

beforeEach(() => {
  memory.reads = 0;
  memory.writes = 0;
  validateAdminSession.mockReset();
  validateAdminSession.mockImplementation(async (token: string) => token === "valid-admin");
  validateStaffSession.mockReset();
});

describe("inventory.list under staff login", () => {
  it.each(STOCK_DESK_ROLES)("opens for a staff session with %s", async (role) => {
    await expect(caller({ staff: identity([role]) }).list()).resolves.toEqual([]);
    expect(memory.reads).toBe(1);
  });

  it("still opens for the legacy admin session", async () => {
    await expect(caller({ adminToken: "valid-admin" }).list()).resolves.toEqual([]);
    expect(validateStaffSession).not.toHaveBeenCalled();
  });

  it.each(ALL_ROLES.filter((role) => !STOCK_DESK_ROLES.includes(role)))(
    "refuses a staff session with only %s",
    async (role) => {
      await expect(caller({ staff: identity([role]) }).list()).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(memory.reads).toBe(0);
    }
  );

  it("refuses a staff session with no roles", async () => {
    await expect(caller({ staff: identity([]) }).list()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("refuses no session and an invalid admin token", async () => {
    await expect(caller({}).list()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(caller({ adminToken: "forged" }).list()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(memory.reads).toBe(0);
  });

  it("falls back to the staff session when the admin token is invalid", async () => {
    await expect(caller({ adminToken: "forged", staff: identity(["stock_manager"]) }).list()).resolves.toEqual([]);
  });

  it("runs the Origin check on the staff path", async () => {
    await expect(
      caller({ staff: identity(["stock_manager"]), origin: "http://evil.example" }).list()
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(memory.reads).toBe(0);
  });
});

describe("inventory item metadata under staff login", () => {
  const writes = {
    create: (api: ReturnType<typeof caller>) => api.create(metadata),
    update: (api: ReturnType<typeof caller>) => api.update({ id: 7, ...metadata }),
    delete: (api: ReturnType<typeof caller>) => api.delete({ id: 7 }),
  };

  for (const [name, run] of Object.entries(writes)) {
    it(`${name} passes the guard for stock_manager, admin staff and the admin session`, async () => {
      for (const options of [
        { staff: identity(["stock_manager"]) },
        { staff: identity(["admin"]) },
        { adminToken: "valid-admin" },
      ]) {
        await expect(run(caller(options))).rejects.toThrow("HANDLER_REACHED");
      }
      expect(memory.writes).toBe(3);
    });

    it(`${name} refuses other staff roles and anonymous callers before any write`, async () => {
      await expect(run(caller({ staff: identity(["sales_person"]) }))).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(run(caller({ staff: identity(["production_manager"]) }))).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      await expect(run(caller({}))).rejects.toMatchObject({ code: "UNAUTHORIZED" });
      expect(memory.writes).toBe(0);
    });
  }
});

describe("other inventory procedures keep their guards", () => {
  it("movements still need a stock_manager staff session", async () => {
    await expect(caller({ adminToken: "valid-admin" }).addTransaction(movement)).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    await expect(caller({ staff: identity(["admin"]) }).addTransaction(movement)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(caller({ staff: identity(["stock_manager"]) }).addTransaction(movement)).rejects.toThrow(
      "HANDLER_REACHED"
    );
  });

  it("stocktake approval still needs a stock_manager staff session", async () => {
    await expect(
      caller({ adminToken: "valid-admin" }).bulkAdjustForStocktaking(stocktake)
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(
      caller({ staff: identity(["admin"]) }).bulkAdjustForStocktaking(stocktake)
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("seed and the retired consume route stay on the admin session only", async () => {
    const stock = caller({ staff: identity(["stock_manager", "admin"]) });
    await expect(stock.seed()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(
      stock.consumeForWorkOrder({ workOrderRef: "WO-1", consumptions: [{ itemId: 7, quantity: 1 }] })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(memory.writes).toBe(0);
  });
});
