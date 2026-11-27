/**
 * Work-order commercial linkage.
 * The database is an in-memory mock. These tests never open MySQL.
 * Lock interleavings below are deterministic mock serialization, not InnoDB evidence.
 */
import { readFileSync } from "fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getTableName } from "drizzle-orm";
import {
  assertSubmittableOrderId,
  isLinkableCommercialOrder,
  activeWorkOrderDoorCount,
  isWorkOrderEligibleOrder,
  orderSelectionError,
  remainingContractDoors,
  parseOrderIdInput,
} from "@/components/admin/workOrderLink";

type OrderRow = {
  id: number;
  status: string;
  commercialStatus: string | null;
};

type LockEvent = {
  kind: "lock" | "insert" | "commit" | "rollback";
  tx: object;
  order: OrderRow | null;
};

type RowLock = {
  owner: object | null;
  queue: Array<{ tx: object; resume: () => void }>;
};

const { validateAdminSession, memory } = vi.hoisted(() => ({
  validateAdminSession: vi.fn(async (token: string | undefined) => token === "valid-admin-token"),
  memory: {
    orders: [] as OrderRow[],
    inserts: [] as Array<{ table: string; row: unknown; tx: object }>,
    selects: [] as string[],
    insertError: null as unknown,
    events: [] as LockEvent[],
    locks: new Map<number, RowLock>(),
    transactions: 0,
    onWaiter: null as null | (() => void),
    onLocked: null as null | (() => void),
    pauseAfterLock: null as null | Promise<void>,
  },
}));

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

vi.mock("./admin-sessions.js", () => ({
  validateAdminSession,
}));

function orderIdFrom(condition: unknown): number {
  const ids = boundNumbers(condition);
  if (ids.length === 0) {
    const name = condition && typeof condition === "object" ? condition.constructor.name : typeof condition;
    const keys = condition && typeof condition === "object" ? Object.keys(condition).join(",") : "";
    throw new Error(`order id was not readable (${name}: ${keys})`);
  }
  return ids[0];
}

function rowLock(id: number): RowLock {
  let lock = memory.locks.get(id);
  if (!lock) {
    lock = { owner: null, queue: [] };
    memory.locks.set(id, lock);
  }
  return lock;
}

function acquireRowLock(id: number, tx: object): Promise<void> {
  const lock = rowLock(id);
  if (!lock.owner) {
    lock.owner = tx;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    lock.queue.push({
      tx,
      resume: () => {
        lock.owner = tx;
        resolve();
      },
    });
    memory.onWaiter?.();
  });
}

function releaseRowLocks(tx: object) {
  for (const lock of memory.locks.values()) {
    if (lock.owner !== tx) continue;
    lock.owner = null;
    const next = lock.queue.shift();
    if (next) next.resume();
  }
}

function snapshotOrder(id: number): OrderRow | null {
  const order = memory.orders.find((row) => row.id === id);
  return order ? { ...order } : null;
}

vi.mock("./factory-settings.js", () => import("./test-support/strict-factory-settings.js"));
vi.mock("./db.js", async () => {
  const schema = await import("../drizzle/schema.js");
  return {
    schema,
    pool: {},
    db: {
      select() {
        throw new Error("select outside transaction");
      },
      insert() {
        throw new Error("insert outside transaction");
      },
      async transaction(work: (tx: object) => Promise<unknown>) {
        const tx = {};
        const staged: Array<{ table: string; row: unknown; tx: object }> = [];
        memory.transactions += 1;
        try {
          const result = await work({
            select() {
              return {
                from(table: unknown) {
                  const tableName = getTableName(table as never);
                  return {
                    where(condition: unknown) {
                      return {
                        for(mode: string) {
                          if (mode !== "update") throw new Error(`unexpected lock mode ${mode}`);
                          return {
                            async limit() {
                              if (tableName !== "door_orders") return [];
                              const id = orderIdFrom(condition);
                              await acquireRowLock(id, tx);
                              const order = snapshotOrder(id);
                              memory.selects.push(tableName);
                              memory.events.push({ kind: "lock", tx, order });
                              memory.onLocked?.();
                              if (memory.pauseAfterLock) {
                                const pause = memory.pauseAfterLock;
                                memory.pauseAfterLock = null;
                                await pause;
                              }
                              return order ? [order] : [];
                            },
                          };
                        },
                      };
                    },
                  };
                },
              };
            },
            insert(table: unknown) {
              const tableName = getTableName(table as never);
              return {
                async values(row: unknown) {
                  memory.events.push({ kind: "insert", tx, order: null });
                  if (memory.insertError) throw memory.insertError;
                  staged.push({ table: tableName, row, tx });
                  return [{ insertId: staged.length }];
                },
              };
            },
          });
          memory.inserts.push(...staged);
          memory.events.push({ kind: "commit", tx, order: null });
          return result;
        } catch (error) {
          memory.events.push({ kind: "rollback", tx, order: null });
          throw error;
        } finally {
          releaseRowLocks(tx);
        }
      },
    },
  };
});

import { DEMO_WORK_ORDER_SEED_DISABLED, workOrderLinkRefusal, workOrdersRouter } from "./workOrders.router.js";

const previousNodeEnv = process.env.NODE_ENV;

function admin() {
  return workOrdersRouter.createCaller({ adminToken: "valid-admin-token" });
}

function resetMemory() {
  memory.orders = [];
  memory.inserts = [];
  memory.selects = [];
  memory.insertError = null;
  memory.events = [];
  memory.locks = new Map();
  memory.transactions = 0;
  memory.onWaiter = null;
  memory.onLocked = null;
  memory.pauseAfterLock = null;
}

beforeEach(() => {
  resetMemory();
  validateAdminSession.mockClear();
  validateAdminSession.mockImplementation(async (token: string | undefined) => token === "valid-admin-token");
});

afterEach(() => {
  process.env.NODE_ENV = previousNodeEnv;
});

// The create/lock contract tests of the old client-trusting `create` moved to
// work-order-creation.test.ts, which exercises the server-owned create under a staff session.

describe("work order link eligibility", () => {
  it("classifies only missing, cancelled, and rejected orders as refused", () => {
    expect(workOrderLinkRefusal(null)).toBe("missing");
    expect(workOrderLinkRefusal({ status: "cancelled", commercialStatus: null })).toBe("cancelled");
    expect(workOrderLinkRefusal({ status: "confirmed", commercialStatus: "cancelled" })).toBe("cancelled");
    expect(workOrderLinkRefusal({ status: "reviewing", commercialStatus: "rejected" })).toBe("rejected");
    expect(workOrderLinkRefusal({ status: "new", commercialStatus: null })).toBeNull();
    expect(workOrderLinkRefusal({ status: "new", commercialStatus: "draft" })).toBeNull();
    expect(workOrderLinkRefusal({ status: "confirmed", commercialStatus: "approved" })).toBeNull();
    expect(workOrderLinkRefusal({ status: "new", commercialStatus: "coordinator_review" })).toBeNull();
    expect(workOrderLinkRefusal({ status: "new", commercialStatus: "admin_review" })).toBeNull();
  });
});

describe("work order wizard order selection", () => {
  it("blocks a missing, zero, negative, or non-integer order before submission", () => {
    expect(orderSelectionError(null)).toMatch(/اختر الطلب التجاري/);
    expect(orderSelectionError(undefined)).toMatch(/اختر الطلب التجاري/);
    expect(orderSelectionError("")).toMatch(/اختر الطلب التجاري/);
    for (const value of [0, -1, 1.5, "4", Number.NaN]) {
      expect(orderSelectionError(value)).toMatch(/غير صالح/);
      expect(() => assertSubmittableOrderId(value)).toThrow(/غير صالح/);
    }
    expect(() => assertSubmittableOrderId(null)).toThrow(/اختر الطلب التجاري/);
    expect(parseOrderIdInput("")).toBeNull();
    expect(parseOrderIdInput("0")).toBeNull();
    expect(parseOrderIdInput("-3")).toBeNull();
    expect(parseOrderIdInput("1.5")).toBeNull();
    expect(parseOrderIdInput("12abc")).toBeNull();
  });

  it("keeps a positive selected orderId for the create mutation", () => {
    expect(assertSubmittableOrderId(15)).toBe(15);
    expect(parseOrderIdInput("15")).toBe(15);
    expect(isLinkableCommercialOrder({ status: "cancelled", commercialStatus: null })).toBe(false);
    expect(isLinkableCommercialOrder({ status: "new", commercialStatus: "rejected" })).toBe(false);
    expect(isLinkableCommercialOrder({ status: "confirmed", commercialStatus: "cancelled" })).toBe(false);
    expect(isLinkableCommercialOrder({ status: "new", commercialStatus: null })).toBe(true);
    expect(isLinkableCommercialOrder({ status: "new", commercialStatus: "draft" })).toBe(true);
    expect(isLinkableCommercialOrder({ status: "confirmed", commercialStatus: "approved" })).toBe(true);
  });

  it("offers only approved, undelivered lifecycle orders for a NEW work order", () => {
    expect(isWorkOrderEligibleOrder({ status: "confirmed", commercialStatus: "approved" })).toBe(true);
    for (const order of [
      { status: "new", commercialStatus: null }, // legacy and distributor orders: block new, finish old
      { status: "new", commercialStatus: "draft" },
      { status: "new", commercialStatus: "coordinator_review" },
      { status: "new", commercialStatus: "admin_review" },
      { status: "new", commercialStatus: "rejected" },
      { status: "cancelled", commercialStatus: "approved" },
      { status: "delivered", commercialStatus: "approved" },
      { status: "confirmed", commercialStatus: "cancelled" },
    ]) {
      expect(isWorkOrderEligibleOrder(order)).toBe(false);
    }
  });

  it("counts remaining contract doors from active work orders only", () => {
    const workOrders = [
      { orderId: 4, status: "issued", totalDoors: 3 },
      { orderId: 4, status: "cancelled", totalDoors: 9 },
      { orderId: 5, status: "in_progress", totalDoors: 2 },
    ];
    expect(activeWorkOrderDoorCount(4, workOrders)).toBe(3);
    expect(remainingContractDoors(10, 3)).toBe(7);
    expect(remainingContractDoors(3, 3)).toBe(0);
    expect(remainingContractDoors(null, 0)).toBeNull();
  });

  it("wires the selected orderId into the existing four-step wizard", () => {
    const wizard = readFileSync("client/src/components/admin/CreateWorkOrderWizard.tsx", "utf8");
    expect(wizard).toContain("بيانات الطلب");
    expect(wizard).toContain("جدول الأبواب");
    expect(wizard).toContain("توزيع الأقسام");
    expect(wizard).toContain("المراجعة والتأكيد");
    expect(wizard).toContain("autoDistribute");
    expect(wizard).toContain("trpc.orders.list.useQuery");
    const submitStart = wizard.indexOf("async function handleSubmit");
    const submit = wizard.slice(submitStart, wizard.indexOf("onCreated({ woNumber })", submitStart));
    expect(submit.indexOf("assertSubmittableOrderId")).toBeGreaterThan(-1);
    expect(submit.indexOf("assertSubmittableOrderId")).toBeLessThan(submit.indexOf("mutateAsync"));
    expect(submit).toContain("orderId");
    expect(wizard).not.toContain("linkableOrders[0]");
    expect(wizard).not.toContain("orders[0]");
  });
});

describe("demonstration work-order seed safety", () => {
  it("never selects or creates a commercial order, including the first existing one", async () => {
    memory.orders = [{ id: 1, status: "new", commercialStatus: "approved" }];
    await expect(admin().seed(undefined)).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: DEMO_WORK_ORDER_SEED_DISABLED,
    });
    await expect(admin().seed({ testOrderId: 1 })).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: DEMO_WORK_ORDER_SEED_DISABLED,
    });
    expect(memory.selects).toEqual([]);
    expect(memory.inserts).toEqual([]);
  });

  it("is unavailable in production even when a test order id is supplied", async () => {
    process.env.NODE_ENV = "production";
    memory.orders = [{ id: 9, status: "new", commercialStatus: "approved" }];
    await expect(admin().seed({ testOrderId: 9 })).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "بذر أوامر التشغيل غير متاح في بيئة الإنتاج",
    });
    expect(memory.selects).toEqual([]);
    expect(memory.inserts).toEqual([]);
  });

  it("rejects an invalid or unverifiable test order id without writing partial work orders", async () => {
    memory.orders = [{ id: 3, status: "new", commercialStatus: "approved" }];
    for (const testOrderId of [0, -2, 2.5]) {
      await expect(admin().seed({ testOrderId } as never)).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
    }
    await expect(admin().seed({ testOrderId: 3 })).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
    });
    expect(memory.inserts).toEqual([]);
    expect(memory.selects).toEqual([]);
  });

  it("rejects an anonymous seed call", async () => {
    await expect(workOrdersRouter.createCaller({}).seed({ testOrderId: 1 })).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    expect(memory.inserts).toEqual([]);
  });
});
