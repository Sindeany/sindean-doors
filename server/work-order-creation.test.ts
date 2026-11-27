/**
 * P0 phase 3: server-owned work order create / cancel / preview / list.
 *
 * The database is an in-memory engine that evaluates the real drizzle conditions, records every
 * read, row lock and write, queues concurrent transactions on the door_orders row lock, and
 * restores a snapshot when a transaction fails. It never opens MySQL.
 * Lock interleavings are deterministic mock serialization, not InnoDB evidence.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StaffIdentity, StaffRole } from "./staff-sessions.js";

type Row = Record<string, unknown> & { id: number };

const h = vi.hoisted(() => {
  const tables: Record<string, Row[]> = {
    door_orders: [],
    commercial_releases: [],
    work_orders: [],
    audit_events: [],
    order_doors: [],
    material_releases: [],
    deliveries: [],
    qc_inspections: [],
    reservation_lines: [],
    product_options: [],
  };
  const waiters: Array<() => void> = [];
  return {
    tables,
    /** read:/lock: <table> in call order. */
    events: [] as string[],
    /** insert:/update: <table> attempted. */
    writes: [] as string[],
    failAuditInsert: false,
    transactions: 0,
    locks: new Map<number, { owner: object | null; queue: Array<() => void> }>(),
    onWaiter: null as null | (() => void),
    waiters,
  };
});

vi.mock("./staff-sessions.js", async () => {
  const actual = await vi.importActual<typeof import("./staff-sessions.js")>("./staff-sessions.js");
  return { ...actual, validateStaffSession: vi.fn() };
});

vi.mock("./admin-sessions.js", () => ({
  validateAdminSession: vi.fn(async (token: string | undefined) => token === "legacy-admin"),
}));

vi.mock("./factory-settings.js", () => import("./test-support/strict-factory-settings.js"));
vi.mock("./db.js", async () => {
  const schema = await import("../drizzle/schema.js");
  const { getTableColumns } = await import("drizzle-orm");

  const TABLES: Array<[string, unknown]> = [
    ["door_orders", schema.doorOrders],
    ["commercial_releases", schema.commercialReleases],
    ["work_orders", schema.workOrders],
    ["audit_events", schema.auditEvents],
    ["order_doors", schema.orderDoors],
    ["material_releases", schema.materialReleases],
    ["deliveries", schema.deliveries],
    ["qc_inspections", schema.qcInspections],
    ["reservation_lines", schema.reservationLines],
    ["product_options", schema.productOptions],
  ];
  const nameOf = (table: unknown): string => {
    const found = TABLES.find(([, t]) => t === table);
    if (!found) throw new Error("unexpected table in test engine");
    return found[0];
  };
  const keyOf = (table: unknown, dbColumnName: string): string => {
    const columns = getTableColumns(table as never) as Record<string, { name: string }>;
    const key = Object.keys(columns).find((k) => columns[k].name === dbColumnName);
    if (!key) throw new Error(`unknown column ${dbColumnName}`);
    return key;
  };
  const clone = <T,>(value: T): T => structuredClone(value);

  // Reads (column, value) pairs out of a drizzle condition.
  function pairsOf(clause: unknown): Array<{ column: string; value: unknown; op: "eq" | "ne" }> {
    const pairs: Array<{ column: string; value: unknown; op: "eq" | "ne" }> = [];
    const visit = (node: unknown, column: string, op: "eq" | "ne") => {
      if (Array.isArray(node)) {
        for (const item of node) visit(item, column, op);
        return;
      }
      if (!node || typeof node !== "object") return;
      const record = node as { queryChunks?: unknown[]; name?: unknown; table?: unknown; encoder?: unknown; value?: unknown };
      if ("encoder" in record && "value" in record) {
        pairs.push({ column, value: record.value, op });
        return;
      }
      if (Array.isArray(record.queryChunks)) {
        let current = column;
        let currentOp: "eq" | "ne" = "eq";
        for (const chunk of record.queryChunks) {
          if (chunk && typeof chunk === "object" && "name" in chunk && "table" in chunk) {
            current = String((chunk as { name: unknown }).name);
            currentOp = "eq";
          } else if (
            chunk &&
            typeof chunk === "object" &&
            !("encoder" in chunk) &&
            !("queryChunks" in chunk) &&
            Array.isArray((chunk as { value?: unknown }).value)
          ) {
            // StringChunk between the column and the parameter, e.g. " <> ".
            if (((chunk as { value: string[] }).value).join("").includes("<>")) currentOp = "ne";
          } else {
            visit(chunk, current, currentOp);
          }
        }
      }
    };
    visit(clause, "", "eq");
    return pairs;
  }

  function matchRows(table: unknown, clause: unknown): Row[] {
    const rows = h.tables[nameOf(table)];
    if (!clause) return rows;
    const eq = new Map<string, unknown[]>();
    const ne = new Map<string, unknown[]>();
    for (const pair of pairsOf(clause)) {
      if (!pair.column) continue;
      const target = pair.op === "ne" ? ne : eq;
      target.set(pair.column, [...(target.get(pair.column) ?? []), pair.value]);
    }
    return rows.filter(
      (row) =>
        [...eq.entries()].every(([column, values]) => values.includes(row[keyOf(table, column)])) &&
        [...ne.entries()].every(([column, values]) => !values.includes(row[keyOf(table, column)]))
    );
  }

  type TxState = { id: object; held: Set<number>; snapshot: string | null; snapshotData: Record<string, Row[]> | null };

  function acquire(tx: TxState, rowId: number): Promise<void> {
    if (tx.held.has(rowId)) return Promise.resolve();
    let lock = h.locks.get(rowId);
    if (!lock) {
      lock = { owner: null, queue: [] };
      h.locks.set(rowId, lock);
    }
    const take = () => {
      lock!.owner = tx.id;
      tx.held.add(rowId);
      if (!tx.snapshotData) tx.snapshotData = clone(h.tables);
    };
    if (!lock.owner) {
      take();
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      lock!.queue.push(() => {
        take();
        resolve();
      });
      h.onWaiter?.();
    });
  }

  function release(tx: TxState) {
    for (const rowId of tx.held) {
      const lock = h.locks.get(rowId);
      if (!lock) continue;
      lock.owner = null;
      const next = lock.queue.shift();
      if (next) next();
    }
    tx.held.clear();
  }

  function makeSelect(tx: TxState | null) {
    return (fields?: Record<string, { name: string }>) => ({
      from(table: unknown) {
        const name = nameOf(table);
        return {
          where(clause: unknown) {
            let locking = false;
            const run = async () => {
              await Promise.resolve();
              if (locking) {
                if (name === "door_orders" && tx) {
                  const id = pairsOf(clause).find((p) => typeof p.value === "number")?.value as number;
                  await acquire(tx, id);
                }
                h.events.push(`lock:${name}`);
              } else {
                h.events.push(`read:${name}`);
              }
              const rows = matchRows(table, clause).map((row) => clone(row));
              if (!fields) return rows;
              return rows.map((row) => {
                const picked: Record<string, unknown> = {};
                for (const [alias, column] of Object.entries(fields)) picked[alias] = row[keyOf(table, column.name)];
                return picked;
              });
            };
            const node = {
              for(mode: string) {
                if (mode !== "update") throw new Error(`unexpected lock mode ${mode}`);
                locking = true;
                return node;
              },
              orderBy() {
                return node;
              },
              limit: async (n: number) => (await run()).slice(0, n),
              then(ok: (rows: unknown[]) => unknown, bad?: (e: unknown) => unknown) {
                return run().then(ok, bad);
              },
            };
            return node;
          },
        };
      },
    });
  }

  function makeWrites() {
    return {
      insert(table: unknown) {
        return {
          async values(value: Record<string, unknown>) {
            await Promise.resolve();
            const name = nameOf(table);
            h.writes.push(`insert:${name}`);
            if (name === "audit_events" && h.failAuditInsert) throw new Error("forced audit failure");
            const rows = h.tables[name];
            if (name === "work_orders" && rows.some((r) => r.woNumber === value.woNumber)) {
              throw { errno: 1062, code: "ER_DUP_ENTRY" };
            }
            if (
              name === "order_doors" &&
              rows.some((r) => r.doorCode === value.doorCode || (r.orderId === value.orderId && r.doorNumber === value.doorNumber))
            ) {
              throw { errno: 1062, code: "ER_DUP_ENTRY" };
            }
            const id = rows.reduce((max, r) => Math.max(max, r.id), 0) + 1;
            rows.push({ ...clone(value), id });
            return [{ insertId: id }];
          },
        };
      },
      update(table: unknown) {
        return {
          set(values: Record<string, unknown>) {
            return {
              async where(clause: unknown) {
                await Promise.resolve();
                h.writes.push(`update:${nameOf(table)}`);
                for (const row of matchRows(table, clause)) Object.assign(row, clone(values));
                return [{ affectedRows: 1 }];
              },
            };
          },
        };
      },
      delete() {
        throw new Error("delete is not expected");
      },
    };
  }

  const db = {
    select: makeSelect(null),
    query: {
      workOrders: {
        findMany: async () => clone(h.tables.work_orders),
      },
      doorOrders: {
        findMany: async () => clone(h.tables.door_orders ?? []),
      },
      orderDoors: {
        findMany: async () => clone(h.tables.order_doors ?? []),
      },
    },
    async transaction(work: (tx: unknown) => Promise<unknown>) {
      h.transactions += 1;
      const tx: TxState = { id: {}, held: new Set(), snapshot: null, snapshotData: null };
      try {
        return await work({ select: makeSelect(tx), ...makeWrites() });
      } catch (error) {
        if (tx.snapshotData) {
          for (const key of Object.keys(h.tables)) h.tables[key] = tx.snapshotData[key];
        }
        throw error;
      } finally {
        release(tx);
      }
    },
    ...makeWrites(),
  };

  return { schema, pool: {}, db };
});

import { appRouter } from "./routers.js";
import { validateStaffSession } from "./staff-sessions.js";

const sessions = new Map<string, StaffIdentity>();

function caller(roles: StaffRole[], userId = 10, name = "مدير الإنتاج") {
  const identity: StaffIdentity = { userId, sessionId: 1, name, loginName: `u${userId}`, roles, expiresAt: Date.now() + 60_000 };
  const token = `staff-${userId}-${roles.join(".")}`;
  sessions.set(token, identity);
  vi.mocked(validateStaffSession).mockImplementation(async (presented: string | undefined) =>
    presented ? sessions.get(presented) ?? null : null
  );
  return appRouter.createCaller({ staffToken: token });
}

const GROUPS = [
  { quantity: 6, direction: "right", frameType: "Standard", edgeType: "ABS", frameColor: "White" },
  { quantity: 4, direction: "left", frameType: "Standard", edgeType: "ABS", frameColor: "White" },
] as const;

// Every door identical: the only shape that may be split into partial work orders.
const SINGLE = [{ quantity: 10, direction: "right", frameType: "Standard", edgeType: "ABS", frameColor: "White" }] as const;

const baseInput = {
  orderId: 1,
  startDate: "2026-11-01",
  dueDate: "2026-11-15",
  priority: "normal" as const,
  supervisorName: "مشرف",
};

function seedOrder(patch: Record<string, unknown> = {}, id = 1) {
  h.tables.door_orders.push({
    id,
    canonicalNumber: `SD-2026-000${id}`,
    status: "confirmed",
    commercialStatus: "approved",
    materialState: "not_started",
    totalDoors: 10,
    acceptedTotalMinor: 1_000_000n,
    productName: "Flush Door",
    dimensions: { width: 90, door_leaf_height: 210, opening_height: 215 },
    selections: { color_choice: "White", frame_color: "same_as_door", lock: "Mortise", hinge: "3 مفصلات" },
    customerName: "عميل",
    customerPhone: "0555555555",
    ...patch,
  });
}

function workOrderRows() {
  return h.tables.work_orders;
}
function snapshot() {
  return structuredClone(h.tables);
}

beforeEach(() => {
  for (const key of Object.keys(h.tables)) h.tables[key] = [];
  h.events = [];
  h.writes = [];
  h.failAuditInsert = false;
  h.transactions = 0;
  h.locks = new Map();
  h.onWaiter = null;
  sessions.clear();
});

// ── Authorization and the removed paths ────────────────────────────────

describe("work order administration is staff-only and the old paths are gone", () => {
  it("has no updateProgress or updateStatus procedure", () => {
    const procedures = Object.keys((appRouter as unknown as { _def: { procedures: Record<string, unknown> } })._def.procedures);
    expect(procedures).toContain("workOrders.create");
    expect(procedures).toContain("workOrders.cancel");
    expect(procedures).not.toContain("workOrders.updateProgress");
    expect(procedures).not.toContain("workOrders.updateStatus");
  });

  it("rejects the legacy admin cookie, anonymous callers, distributors and other staff roles", async () => {
    seedOrder();
    const input = { ...baseInput, manufactureConfirmations: GROUPS.map((g) => ({ ...g })) };
    const legacy = appRouter.createCaller({ adminToken: "legacy-admin" });
    await expect(legacy.workOrders.create(input)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(legacy.workOrders.cancel({ id: 1, cancelReason: "x" })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(legacy.workOrders.list()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(appRouter.createCaller({}).workOrders.create(input)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(appRouter.createCaller({ distributorToken: "d" }).workOrders.list()).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    for (const role of ["sales_person", "sales_coordinator", "stock_manager", "packing", "cutting"] as StaffRole[]) {
      await expect(caller([role]).workOrders.create(input)).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(caller([role]).workOrders.list()).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(caller([role]).workOrders.cancel({ id: 1, cancelReason: "x" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    expect(h.transactions).toBe(0);
    expect(h.writes).toEqual([]);
  });

  it("lets admin and production_manager list work orders", async () => {
    workOrderRows().push({ id: 1, orderId: 1, woNumber: "A" });
    await expect(caller(["admin"]).workOrders.list()).resolves.toHaveLength(1);
    await expect(caller(["production_manager"]).workOrders.list()).resolves.toHaveLength(1);
  });

  it("keeps the shop-floor roles on their own procedures only", async () => {
    await expect(caller(["laminating"]).workOrders.floorQueue()).resolves.toBeDefined();
    await expect(caller(["laminating"]).workOrders.list()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("rejects every client-owned field (strict input) before opening a transaction", async () => {
    seedOrder();
    const staff = caller(["admin"]);
    const forbidden: Record<string, unknown> = {
      woNumber: "WO-1",
      poNumber: "PO-1",
      distributorName: "x",
      distributorPhone: "1",
      issuedAt: 1,
      status: "completed",
      orderType: "standard",
      totalDoors: 1,
      totalValue: 1,
      doors: [],
      deptTasks: [],
      progressPercent: 100,
      cancelledBy: "x",
    };
    for (const [key, value] of Object.entries(forbidden)) {
      await expect(
        staff.workOrders.create({ ...baseInput, [key]: value } as never)
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
    await expect(staff.workOrders.create({ ...baseInput, startDate: "2026-02-30" } as never)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(staff.workOrders.create({ ...baseInput, dueDate: "2026-10-01" } as never)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    for (const orderId of [0, -4, 1.5, "8"]) {
      await expect(staff.workOrders.create({ ...baseInput, orderId } as never)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
    await expect(
      staff.workOrders.create({ ...baseInput, manufactureConfirmations: [{ ...GROUPS[0], direction: "universal" }] } as never)
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(h.transactions).toBe(0);
    expect(h.writes).toEqual([]);
  });
});

// ── create ─────────────────────────────────────────────────────────────

describe("workOrders.create", () => {
  const create = (extra: Record<string, unknown> = {}, roles: StaffRole[] = ["production_manager"]) =>
    caller(roles).workOrders.create({ ...baseInput, manufactureConfirmations: GROUPS.map((g) => ({ ...g })), ...extra } as never);

  it("creates a server-owned work order, registers the whole contract once and audits it", async () => {
    seedOrder();
    const result = await create();
    expect(result).toMatchObject({ success: true, woNumber: "SD-2026-0001-WO1", totalDoors: 10, orderDoors: "created" });

    const wo = workOrderRows()[0];
    expect(wo).toMatchObject({
      orderId: 1,
      woNumber: "SD-2026-0001-WO1",
      poNumber: "SD-2026-0001",
      distributorName: "عميل",
      status: "issued",
      progressPercent: 0,
      totalDoors: 10,
      orderType: "standard",
      totalValue: 10000,
    });
    const tasks = wo.deptTasks as Array<{ deptId: string; quantity: number; status: string; completedQty: number }>;
    expect(tasks.map((t) => t.deptId)).toEqual(["laminating", "cutting", "auto_line", "frame_architrave", "packing"]);
    expect(tasks.every((t) => t.quantity === 10 && t.status === "issued" && t.completedQty === 0)).toBe(true);
    expect(wo.doors).toHaveLength(2);

    const doors = h.tables.order_doors;
    expect(doors).toHaveLength(10);
    expect(doors.map((d) => d.doorCode)).toEqual(
      Array.from({ length: 10 }, (_, i) => `SD-2026-0001-D${String(i + 1).padStart(2, "0")}`)
    );
    expect(doors.every((d) => d.width === 90 && d.height === 210 && d.model === "Flush Door")).toBe(true);
    expect(doors.filter((d) => d.direction === "right")).toHaveLength(6);
    expect(doors.filter((d) => d.direction === "left")).toHaveLength(4);

    const created = h.tables.audit_events.find((e) => e.eventType === "work_order.created");
    expect(created).toMatchObject({ entityType: "work_order", entityId: wo.id, actorStaffUserId: 10, canonicalNumber: "SD-2026-0001" });
    expect(created?.afterJson).toMatchObject({ woNumber: "SD-2026-0001-WO1", quantity: 10, valueMinor: "1000000", orderDoors: "created" });
    expect(h.tables.audit_events.some((e) => e.eventType === "order.doors.registered")).toBe(true);
  });

  it("locks door_orders, then commercial_releases, then every work order, then order_doors", async () => {
    seedOrder();
    await create();
    const locks = h.events.filter((e) => e.startsWith("lock:"));
    expect(locks.slice(0, 4)).toEqual(["lock:door_orders", "lock:commercial_releases", "lock:work_orders", "lock:order_doors"]);
    expect(h.events.indexOf("lock:door_orders")).toBe(0);
  });

  it("refuses draft, review, rejected, cancelled, delivered and legacy NULL orders, writing nothing", async () => {
    const cases: Array<Record<string, unknown>> = [
      { commercialStatus: "draft" },
      { commercialStatus: "coordinator_review" },
      { commercialStatus: "admin_review" },
      { commercialStatus: "rejected" },
      { commercialStatus: "cancelled" },
      { commercialStatus: "approved", status: "cancelled" },
      { commercialStatus: "approved", status: "delivered" },
      { commercialStatus: null }, // legacy order
      { commercialStatus: null, status: "confirmed", canonicalNumber: null }, // confirmed distributor order
    ];
    for (const patch of cases) {
      for (const key of Object.keys(h.tables)) h.tables[key] = [];
      seedOrder(patch);
      const before = snapshot();
      await expect(create()).rejects.toMatchObject({ code: expect.stringMatching(/CONFLICT|NOT_FOUND/) });
      expect(snapshot(), JSON.stringify(patch)).toEqual(before);
    }
    await expect(create({ orderId: 99 })).rejects.toMatchObject({ code: "NOT_FOUND", message: "الطلب التجاري غير موجود" });
  });

  it("states the legacy rule clearly: block new, finish old", async () => {
    seedOrder({ commercialStatus: null });
    await expect(create()).rejects.toThrow("لا تُنشأ له أوامر تشغيل جديدة");
  });

  it("allows creation while materials are not released (execution stays blocked by the production gate)", async () => {
    for (const materialState of ["not_started", "pending_materials", "fully_reserved", "released"]) {
      for (const key of Object.keys(h.tables)) h.tables[key] = [];
      seedOrder({ materialState });
      await expect(create()).resolves.toMatchObject({ success: true });
    }
  });

  it("refuses after a commercial release, without an accepted total, or without a canonical number", async () => {
    seedOrder();
    h.tables.commercial_releases.push({ id: 1, doorOrderId: 1 });
    await expect(create()).rejects.toThrow("صدر له إذن صرف تجاري");
    expect(h.writes).toEqual([]);

    h.tables.commercial_releases = [];
    h.tables.door_orders[0].acceptedTotalMinor = null;
    await expect(create()).rejects.toThrow("الإجمالي التعاقدي المقبول");
    h.tables.door_orders[0].acceptedTotalMinor = 0n;
    await expect(create()).rejects.toThrow("الإجمالي التعاقدي المقبول");
    h.tables.door_orders[0].acceptedTotalMinor = 1_000_000n;
    h.tables.door_orders[0].canonicalNumber = null;
    await expect(create()).rejects.toThrow("بلا رقم موحد");
    expect(h.writes).toEqual([]);
  });

  it("refuses incomplete order data with the fields to fix, never rounding or defaulting", async () => {
    const cases: Array<[unknown, string]> = [
      [{ door_leaf_height: 210 }, "عرض الباب غير موجود"],
      [{ width: 87.5, door_leaf_height: 210 }, "كسري"],
      [{ width: 90, opening_height: 215 }, "طول الدرفة غير موجود"],
      [{ width: 90, door_leaf_width: 91, height: 210 }, "متعارض"],
      [null, "مقاسات الطلب غير موجودة"],
    ];
    for (const [dimensions, expected] of cases) {
      for (const key of Object.keys(h.tables)) h.tables[key] = [];
      seedOrder({ dimensions });
      const before = snapshot();
      await expect(create()).rejects.toThrow(expected);
      expect(snapshot()).toEqual(before);
    }
  });

  it("requires valid confirmations on the first registration", async () => {
    seedOrder();
    const staff = caller(["admin"]);
    await expect(staff.workOrders.create({ ...baseInput } as never)).rejects.toThrow("تأكيدات التصنيع");
    await expect(
      staff.workOrders.create({ ...baseInput, manufactureConfirmations: [{ ...GROUPS[0] }] } as never)
    ).rejects.toThrow("مجموع كميات التأكيدات (6) لا يساوي عدد أبواب العقد (10)");
    expect(h.writes).toEqual([]);
    expect(h.tables.order_doors).toHaveLength(0);
  });

  it("never lets confirmations or any client value change dimensions, color, lock, hinge or the count", async () => {
    seedOrder();
    await create();
    const row = h.tables.order_doors[0];
    expect(row).toMatchObject({ width: 90, height: 210, doorColor: "White", lockType: "Mortise", hingeType: "3 مفصلات" });
    expect(h.tables.order_doors).toHaveLength(10);
  });

  it("rolls everything back when the audit insert fails (single transaction)", async () => {
    seedOrder();
    h.failAuditInsert = true;
    await expect(create()).rejects.toThrow("forced audit failure");
    expect(workOrderRows()).toHaveLength(0);
    expect(h.tables.order_doors).toHaveLength(0);
    expect(h.tables.audit_events).toHaveLength(0);
  });

  it("does not write to another order or its work orders", async () => {
    seedOrder();
    seedOrder({}, 2);
    workOrderRows().push({ id: 50, orderId: 2, woNumber: "SD-2026-0002-WO1", status: "in_progress", totalDoors: 10 });
    await create();
    expect(workOrderRows().find((w) => w.id === 50)).toMatchObject({ status: "in_progress", totalDoors: 10 });
    expect(h.tables.order_doors.every((d) => d.orderId === 1)).toBe(true);
  });
});

// ── multiple work orders, contract quantity, value, numbering ──────────

describe("several work orders for one order", () => {
  const staff = () => caller(["production_manager"]);
  const first = (quantity: number) =>
    staff().workOrders.create({ ...baseInput, quantity, manufactureConfirmations: SINGLE.map((g) => ({ ...g })) } as never);
  const later = (quantity?: number, extra: Record<string, unknown> = {}) =>
    staff().workOrders.create({ ...baseInput, ...(quantity ? { quantity } : {}), ...extra } as never);

  it("splits the contract: partial first, remainder second, exact money, one door registration", async () => {
    seedOrder({ acceptedTotalMinor: 1_000_001n });
    await expect(first(6)).resolves.toMatchObject({ woNumber: "SD-2026-0001-WO1", totalDoors: 6, orderDoors: "created" });
    expect(h.tables.order_doors).toHaveLength(10); // the whole contract, not just this order's 6
    const tasks1 = workOrderRows()[0].deptTasks as Array<{ quantity: number }>;
    expect(tasks1.every((t) => t.quantity === 6)).toBe(true);
    // A homogeneous order keeps the exact manufacturing fields on the partial work order's line.
    expect(workOrderRows()[0].doors).toEqual([
      expect.objectContaining({ quantity: 6, width: 90, height: 210, direction: "right", frameType: "Standard", edgeType: "ABS", frameColor: "White" }),
    ]);

    const writesBefore = h.writes.filter((w) => w === "insert:order_doors").length;
    await expect(later()).resolves.toMatchObject({ woNumber: "SD-2026-0001-WO2", totalDoors: 4, orderDoors: "reused" });
    expect(h.writes.filter((w) => w === "insert:order_doors").length).toBe(writesBefore); // no new door rows
    expect(h.tables.order_doors).toHaveLength(10);

    const values = h.tables.audit_events
      .filter((e) => e.eventType === "work_order.created")
      .map((e) => BigInt((e.afterJson as { valueMinor: string }).valueMinor));
    expect(values).toEqual([600000n, 400001n]); // floor(1000001*6/10), then the exact remainder
    expect(values[0] + values[1]).toBe(1_000_001n);

    await expect(later()).rejects.toThrow("لا يوجد عدد متبقٍ");
  });

  it("refuses a quantity above the remaining contract and never exceeds it", async () => {
    seedOrder();
    await first(6);
    await expect(later(5)).rejects.toThrow("تتجاوز المتبقي من العدد التعاقدي (4)");
    await later(4);
    const total = workOrderRows().reduce((s, w) => s + (w.totalDoors as number), 0);
    expect(total).toBe(10);
  });

  it("forbids sending confirmations again for a later work order", async () => {
    seedOrder();
    await first(6);
    const before = snapshot();
    await expect(later(4, { manufactureConfirmations: SINGLE.map((g) => ({ ...g })) })).rejects.toThrow(
      "ولا تُرسل مع أوامر لاحقة"
    );
    expect(snapshot()).toEqual(before);
  });

  it("serializes concurrent creates on the order lock: Σ quantity never exceeds the contract", async () => {
    seedOrder();
    await first(2); // registers the doors and leaves 8
    const results = await Promise.allSettled([later(4), later(4), later(4)]);
    const ok = results.filter((r) => r.status === "fulfilled");
    const refused = results.filter((r) => r.status === "rejected");
    expect(ok).toHaveLength(2);
    expect(refused).toHaveLength(1);
    expect((refused[0] as PromiseRejectedResult).reason).toMatchObject({ code: "CONFLICT" });
    const numbers = workOrderRows().map((w) => w.woNumber);
    expect(numbers).toEqual(["SD-2026-0001-WO1", "SD-2026-0001-WO2", "SD-2026-0001-WO3"]);
    expect(workOrderRows().reduce((s, w) => s + (w.totalDoors as number), 0)).toBe(10);
    const values = h.tables.audit_events
      .filter((e) => e.eventType === "work_order.created")
      .map((e) => BigInt((e.afterJson as { valueMinor: string }).valueMinor));
    expect(values.reduce((a, b) => a + b, 0n)).toBe(1_000_000n); // Σ == accepted total exactly
    expect(h.tables.order_doors).toHaveLength(10);
  });

  it("serializes 6 + 6 on a 10-door contract: exactly one wins", async () => {
    seedOrder();
    const attempt = () =>
      staff().workOrders.create({ ...baseInput, quantity: 6, manufactureConfirmations: SINGLE.map((g) => ({ ...g })) } as never);
    const results = await Promise.allSettled([attempt(), attempt()]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(workOrderRows()).toHaveLength(1);
    expect(h.tables.order_doors).toHaveLength(10);
  });

  it("returns the quantity after a cancellation and allows a replacement", async () => {
    seedOrder();
    await first(10);
    await expect(later()).rejects.toThrow("لا يوجد عدد متبقٍ");
    await caller(["admin"]).workOrders.cancel({ id: workOrderRows()[0].id, cancelReason: "خطأ إدخال" });
    // The first order proved its own value; the cancelled one no longer counts.
    await expect(later()).resolves.toMatchObject({ woNumber: "SD-2026-0001-WO2", totalDoors: 10 });
    const created = h.tables.audit_events.filter((e) => e.eventType === "work_order.created");
    expect((created[1].afterJson as { valueMinor: string }).valueMinor).toBe("1000000");
  });
});

describe("financial allocation fails closed for legacy or unproven siblings", () => {
  const staff = () => caller(["production_manager"]);
  const registerDoors = () => {
    for (let n = 1; n <= 10; n += 1) {
      h.tables.order_doors.push({
        id: n,
        orderId: 1,
        doorNumber: n,
        doorCode: `SD-2026-0001-D${String(n).padStart(2, "0")}`,
        model: "Flush Door",
        width: 90,
        height: 210,
        // Homogeneous: the only registration that may be split into partial work orders.
        direction: "right",
        doorColor: "White",
        frameColor: "White",
        frameType: "Standard",
        edgeType: "ABS",
        lockType: "Mortise",
        hingeType: "3 مفصلات",
      });
    }
  };
  const legacyWo = (patch: Record<string, unknown> = {}) => ({
    id: 100,
    orderId: 1,
    woNumber: "WO-2026-1111",
    status: "in_progress",
    totalDoors: 4,
    totalValue: 4321.5, // FLOAT, deliberately misleading: must never be used
    ...patch,
  });

  it("refuses an additional work order when an active legacy sibling has no creation audit", async () => {
    seedOrder();
    registerDoors();
    workOrderRows().push(legacyWo());
    const before = snapshot();
    await expect(staff().workOrders.create({ ...baseInput } as never)).rejects.toThrow(
      "تعذر ضمان التوزيع المالي (الأمر WO-2026-1111 بلا قيمة مالية دقيقة موثقة)"
    );
    expect(snapshot()).toEqual(before);
    expect(h.writes).toEqual([]);
    // The legacy work order and the audit trail were not touched or back-filled.
    expect(workOrderRows()[0]).toMatchObject({ totalValue: 4321.5, status: "in_progress" });
    expect(h.tables.audit_events).toHaveLength(0);
  });

  it("refuses when the sibling's audit is incomplete, duplicated or contradicts its door count", async () => {
    seedOrder();
    registerDoors();
    workOrderRows().push(legacyWo());
    const variants: Array<unknown[]> = [
      [{ valueMinor: "400000", quantity: 5 }],
      [{ valueMinor: 400000, quantity: 4 }],
      [{ valueMinor: "400000", quantity: 4 }, { valueMinor: "400000", quantity: 4 }],
    ];
    for (const events of variants) {
      h.tables.audit_events = events.map((afterJson, index) => ({
        id: index + 1,
        eventType: "work_order.created",
        entityType: "work_order",
        entityId: 100,
        canonicalNumber: "SD-2026-0001",
        afterJson,
      }));
      const before = snapshot();
      await expect(staff().workOrders.create({ ...baseInput } as never)).rejects.toThrow("تعذر ضمان التوزيع المالي");
      expect(snapshot()).toEqual(before);
    }
  });

  it("accepts a sibling whose own audit proves its exact value, ignoring the FLOAT column", async () => {
    seedOrder();
    registerDoors();
    workOrderRows().push(legacyWo());
    h.tables.audit_events.push({
      id: 1,
      eventType: "work_order.created",
      entityType: "work_order",
      entityId: 100,
      canonicalNumber: "SD-2026-0001",
      afterJson: { woNumber: "WO-2026-1111", quantity: 4, valueMinor: "400000" },
    });
    await expect(staff().workOrders.create({ ...baseInput } as never)).resolves.toMatchObject({ totalDoors: 6 });
    const created = h.tables.audit_events.find((e) => e.entityId !== 100 && e.eventType === "work_order.created");
    expect((created?.afterJson as { valueMinor: string }).valueMinor).toBe("600000"); // 1,000,000 − 400,000, not 4321.5
  });

  it("ignores cancelled legacy work orders and never counts them", async () => {
    seedOrder();
    registerDoors();
    workOrderRows().push(legacyWo({ status: "cancelled" }));
    await expect(staff().workOrders.create({ ...baseInput } as never)).resolves.toMatchObject({ totalDoors: 10 });
  });

  it("reports no remaining quantity when an active legacy order already covers the contract", async () => {
    seedOrder();
    registerDoors();
    workOrderRows().push(legacyWo({ totalDoors: 10 }));
    await expect(staff().workOrders.create({ ...baseInput } as never)).rejects.toThrow("لا يوجد عدد متبقٍ");
  });
});

describe("work order numbering", () => {
  const staff = () => caller(["production_manager"]);
  const make = () =>
    staff().workOrders.create({ ...baseInput, manufactureConfirmations: GROUPS.map((g) => ({ ...g })) } as never);

  it("uses the highest sequence + 1: gaps and cancelled orders never reuse a number", async () => {
    seedOrder();
    workOrderRows().push(
      { id: 1, orderId: 1, woNumber: "SD-2026-0001-WO1", status: "cancelled", totalDoors: 3 },
      { id: 2, orderId: 1, woNumber: "SD-2026-0001-WO3", status: "cancelled", totalDoors: 3 },
      { id: 3, orderId: 1, woNumber: "WO-2026-5555", status: "cancelled", totalDoors: 3 } // old format: ignored
    );
    await expect(make()).resolves.toMatchObject({ woNumber: "SD-2026-0001-WO4" });
  });

  it("does not reuse the number of a work order that was deleted but still has its creation audit", async () => {
    seedOrder();
    h.tables.audit_events.push({
      id: 1,
      eventType: "work_order.created",
      entityType: "work_order",
      entityId: 77,
      canonicalNumber: "SD-2026-0001",
      afterJson: { woNumber: "SD-2026-0001-WO7", quantity: 3, valueMinor: "300000" },
    });
    await expect(make()).resolves.toMatchObject({ woNumber: "SD-2026-0001-WO8" });
  });

  it("keeps numbers of different orders independent", async () => {
    seedOrder();
    seedOrder({}, 2);
    await make();
    await expect(
      staff().workOrders.create({ ...baseInput, orderId: 2, manufactureConfirmations: GROUPS.map((g) => ({ ...g })) } as never)
    ).resolves.toMatchObject({ woNumber: "SD-2026-0002-WO1" });
  });

  it("turns a duplicate-number collision into a retryable conflict and writes nothing", async () => {
    seedOrder();
    // A number the engine will pick, present on a row the order lock cannot see (other order id).
    workOrderRows().push({ id: 9, orderId: 99, woNumber: "SD-2026-0001-WO1", status: "issued", totalDoors: 1 });
    const before = snapshot();
    await expect(make()).rejects.toMatchObject({ code: "CONFLICT", message: expect.stringContaining("أعد المحاولة") });
    expect(snapshot()).toEqual(before);
  });
});

// ── order_doors that already exist ─────────────────────────────────────

describe("pre-registered order_doors", () => {
  const staff = () => caller(["production_manager"]);
  const doorRow = (n: number, patch: Record<string, unknown> = {}) => ({
    id: n,
    orderId: 1,
    doorNumber: n,
    doorCode: `SD-2026-0001-D${String(n).padStart(2, "0")}`,
    model: "Flush Door",
    width: 90,
    height: 210,
    direction: n <= 6 ? "right" : "left",
    doorColor: "White",
    frameColor: "White",
    frameType: "Standard",
    edgeType: "ABS",
    lockType: "Mortise",
    hingeType: "3 مفصلات",
    ...patch,
  });
  const register = (mutate: (rows: Array<Record<string, unknown>>) => Array<Record<string, unknown>> = (r) => r) => {
    const rows = mutate(Array.from({ length: 10 }, (_, i) => doorRow(i + 1)));
    h.tables.order_doors = rows as Row[];
  };
  const confirmations = GROUPS.map((g) => ({ ...g }));

  it("reuses a complete, consistent registration without inserting or updating any door", async () => {
    seedOrder();
    register();
    const before = structuredClone(h.tables.order_doors);
    await expect(staff().workOrders.create({ ...baseInput } as never)).resolves.toMatchObject({ orderDoors: "reused", totalDoors: 10 });
    expect(h.tables.order_doors).toEqual(before);
    expect(h.writes).not.toContain("insert:order_doors");
    expect(h.writes).not.toContain("update:order_doors");
    const created = h.tables.audit_events.find((e) => e.eventType === "work_order.created");
    expect(created?.afterJson).toMatchObject({ orderDoors: "reused" });
    expect(h.tables.audit_events.some((e) => e.eventType === "order.doors.registered")).toBe(false);
  });

  it("accepts matching confirmations and rejects different ones, leaving the rows untouched", async () => {
    seedOrder();
    register();
    await expect(
      staff().workOrders.create({ ...baseInput, manufactureConfirmations: confirmations } as never)
    ).resolves.toMatchObject({ orderDoors: "reused", totalDoors: 10 });

    for (const key of Object.keys(h.tables)) h.tables[key] = [];
    seedOrder();
    register();
    const before = snapshot();
    await expect(
      staff().workOrders.create({
        ...baseInput,
        manufactureConfirmations: [
          { ...GROUPS[0], quantity: 5 },
          { ...GROUPS[1], quantity: 5 },
        ],
      } as never)
    ).rejects.toThrow("المسجل");
    expect(snapshot()).toEqual(before);
  });

  it("refuses every inconsistency with a difference report and changes nothing", async () => {
    const mutations: Array<[string, (rows: Array<Record<string, unknown>>) => Array<Record<string, unknown>>, string]> = [
      ["missing door", (r) => r.slice(0, 9), "عدد الأبواب المسجلة (9)"],
      ["gap", (r) => r.filter((x) => x.doorNumber !== 4), "ناقص: 4"],
      ["extra door", (r) => [...r, doorRow(11)], "عدد الأبواب المسجلة (11)"],
      ["wrong code", (r) => r.map((x) => (x.doorNumber === 2 ? { ...x, doorCode: "OLD-D02" } : x)), "الباب 2: الكود"],
      ["width", (r) => r.map((x) => (x.doorNumber === 3 ? { ...x, width: 91 } : x)), "العرض 91"],
      ["height", (r) => r.map((x) => (x.doorNumber === 3 ? { ...x, height: 200 } : x)), "الطول 200"],
      ["model", (r) => r.map((x) => ({ ...x, model: "Other" })), "الموديل"],
      ["color", (r) => r.map((x) => (x.doorNumber === 1 ? { ...x, doorColor: "Black" } : x)), "لون الباب"],
      ["direction none", (r) => r.map((x) => (x.doorNumber === 9 ? { ...x, direction: "none" } : x)), "تأكيدات التصنيع غير صالحة"],
      ["direction universal", (r) => r.map((x) => (x.doorNumber === 9 ? { ...x, direction: "universal" } : x)), "تأكيدات التصنيع غير صالحة"],
      ["frame type", (r) => r.map((x) => (x.doorNumber === 9 ? { ...x, frameType: "Wood" } : x)), "تأكيدات التصنيع غير صالحة"],
    ];
    for (const [label, mutate, expected] of mutations) {
      for (const key of Object.keys(h.tables)) h.tables[key] = [];
      seedOrder();
      register(mutate);
      const before = snapshot();
      await expect(staff().workOrders.create({ ...baseInput } as never), label).rejects.toThrow(expected);
      expect(snapshot(), label).toEqual(before);
      expect(h.writes, label).toEqual([]);
    }
  });

  it("refuses to register doors automatically when an active work order exists without any", async () => {
    seedOrder();
    workOrderRows().push({ id: 1, orderId: 1, woNumber: "SD-2026-0001-WO1", status: "issued", totalDoors: 4 });
    h.tables.audit_events.push({
      id: 1,
      eventType: "work_order.created",
      entityType: "work_order",
      entityId: 1,
      canonicalNumber: "SD-2026-0001",
      afterJson: { woNumber: "SD-2026-0001-WO1", quantity: 4, valueMinor: "400000" },
    });
    const before = snapshot();
    await expect(
      staff().workOrders.create({ ...baseInput, manufactureConfirmations: confirmations } as never)
    ).rejects.toThrow("لا تُسجَّل تلقائياً");
    expect(snapshot()).toEqual(before);
    expect(h.tables.order_doors).toHaveLength(0);
  });

  it("registers the whole contract once when only cancelled work orders exist and no doors are registered", async () => {
    seedOrder();
    workOrderRows().push({ id: 1, orderId: 1, woNumber: "SD-2026-0001-WO1", status: "cancelled", totalDoors: 4 });
    await expect(
      staff().workOrders.create({ ...baseInput, manufactureConfirmations: confirmations } as never)
    ).resolves.toMatchObject({ orderDoors: "created", woNumber: "SD-2026-0001-WO2" });
    expect(h.tables.order_doors).toHaveLength(10);
  });

  it("never duplicates doors when a create races a manual registration of the same order", async () => {
    seedOrder();
    const manual = caller(["admin"]).orderDoors.register({
      orderId: 1,
      doors: [
        { width: 90, height: 210, direction: "right", quantity: 6, model: "Flush Door", doorColor: "White", frameColor: "White", frameType: "Standard", edgeType: "ABS", lockType: "Mortise", hingeType: "3 مفصلات" },
        { width: 90, height: 210, direction: "left", quantity: 4, model: "Flush Door", doorColor: "White", frameColor: "White", frameType: "Standard", edgeType: "ABS", lockType: "Mortise", hingeType: "3 مفصلات" },
      ],
    });
    const created = staff().workOrders.create({ ...baseInput, manufactureConfirmations: confirmations } as never);
    await Promise.allSettled([manual, created]);
    const numbers = h.tables.order_doors.map((d) => d.doorNumber);
    expect(numbers).toHaveLength(10);
    expect(new Set(numbers).size).toBe(10);
    expect(new Set(h.tables.order_doors.map((d) => d.doorCode)).size).toBe(10);
  });
});

// ── hardened ensureOrderDoors (used by orderDoors.register) ────────────

describe("orderDoors.register stays strict", () => {
  const staff = () => caller(["admin"]);
  it("refuses fractional sizes, a missing contract count and a count mismatch instead of coercing", async () => {
    seedOrder();
    await expect(staff().orderDoors.register({ orderId: 1, doors: [{ width: 87.5, height: 210, quantity: 10 }] })).rejects.toThrow("كسري");
    h.tables.door_orders[0].totalDoors = null;
    await expect(staff().orderDoors.register({ orderId: 1, doors: [{ width: 90, height: 210, quantity: 10 }] })).rejects.toThrow(
      "عدد الأبواب التعاقدي للطلب غير محدد أو غير صالح"
    );
    h.tables.door_orders[0].totalDoors = 10;
    await expect(staff().orderDoors.register({ orderId: 1, doors: [{ width: 90, height: 210, quantity: 3 }] })).rejects.toThrow(
      "لا يطابق العدد المعتمد"
    );
    expect(h.tables.order_doors).toHaveLength(0);
  });
});

// ── cancel ─────────────────────────────────────────────────────────────

describe("workOrders.cancel", () => {
  const admin = (name = "أحمد المدير") => caller(["admin"], 21, name);

  function seedActive() {
    seedOrder();
    workOrderRows().push({
      id: 7,
      orderId: 1,
      woNumber: "SD-2026-0001-WO1",
      status: "issued",
      totalDoors: 10,
      cancelReason: null,
    });
  }

  it("cancels with the actor from the session, a mandatory reason and one audit event", async () => {
    seedActive();
    await expect(admin().workOrders.cancel({ id: 7, cancelReason: "  تعديل التعاقد  " })).resolves.toEqual({ success: true, applied: true });
    expect(workOrderRows()[0]).toMatchObject({ status: "cancelled", cancelReason: "تعديل التعاقد", cancelledBy: "أحمد المدير" });
    expect(typeof workOrderRows()[0].cancelledAt).toBe("number");
    const events = h.tables.audit_events.filter((e) => e.eventType === "work_order.cancelled");
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ entityType: "work_order", entityId: 7, actorStaffUserId: 21, canonicalNumber: "SD-2026-0001" });
  });

  it("does not accept a client-supplied cancelledBy and requires a real reason", async () => {
    seedActive();
    await expect(admin().workOrders.cancel({ id: 7, cancelReason: "x", cancelledBy: "المدير العام" } as never)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    for (const cancelReason of ["", "   "]) {
      await expect(admin().workOrders.cancel({ id: 7, cancelReason })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
    expect(h.writes).toEqual([]);
    expect(workOrderRows()[0].status).toBe("issued");
  });

  it("is idempotent: a second cancel writes nothing", async () => {
    seedActive();
    await admin().workOrders.cancel({ id: 7, cancelReason: "سبب" });
    const writes = h.writes.length;
    const audits = h.tables.audit_events.length;
    await expect(admin().workOrders.cancel({ id: 7, cancelReason: "سبب" })).resolves.toEqual({ success: true, applied: false });
    expect(h.writes.length).toBe(writes);
    expect(h.tables.audit_events).toHaveLength(audits);
  });

  it("treats a work order cancelled by the old path (no audit) as already cancelled without back-filling", async () => {
    seedActive();
    workOrderRows()[0].status = "cancelled";
    await expect(admin().workOrders.cancel({ id: 7, cancelReason: "سبب" })).resolves.toEqual({ success: true, applied: false });
    expect(h.tables.audit_events).toHaveLength(0);
    expect(h.writes).toEqual([]);
  });

  it("refuses after a commercial release, material release, any material-release row or any delivery", async () => {
    const blockers: Array<[string, () => void, string]> = [
      ["commercial release", () => h.tables.commercial_releases.push({ id: 1, doorOrderId: 1 }), "إصدار إذن الصرف التجاري"],
      ["materials released", () => (h.tables.door_orders[0].materialState = "released"), "بعد صرف المواد"],
      ["material release row", () => h.tables.material_releases.push({ id: 1, doorOrderId: 1 }), "سُجّل له صرف مواد"],
      ["delivery", () => h.tables.deliveries.push({ id: 1, doorOrderId: 1 }), "سُجّل له تسليم"],
    ];
    for (const [label, apply, expected] of blockers) {
      for (const key of Object.keys(h.tables)) h.tables[key] = [];
      seedActive();
      apply();
      const before = snapshot();
      await expect(admin().workOrders.cancel({ id: 7, cancelReason: "سبب" }), label).rejects.toThrow(expected);
      expect(snapshot(), label).toEqual(before);
      expect(h.writes, label).toEqual([]);
      h.writes = [];
    }
  });

  describe("historical work orders whose production started without a material release", () => {
    // commercialStatus NULL orders never have a material release, so the release checks alone cannot protect them.
    function seedLegacy(patch: Record<string, unknown>) {
      seedOrder({ commercialStatus: null, materialState: "not_started", canonicalNumber: null });
      workOrderRows().push({
        id: 7,
        orderId: 1,
        woNumber: "WO-2026-1111",
        status: "issued",
        progressPercent: 0,
        totalDoors: 10,
        deptTasks: [
          { deptId: "laminating", status: "issued", quantity: 10, completedQty: 0 },
          { deptId: "packing", status: "issued", quantity: 10, completedQty: 0 },
        ],
        ...patch,
      });
    }

    it("refuses to cancel once the work order or a task started, or any quantity was completed", async () => {
      const started: Array<[string, Record<string, unknown>]> = [
        ["work order in progress", { status: "in_progress" }],
        ["work order completed", { status: "completed" }],
        ["progress percent", { progressPercent: 20 }],
        [
          "task in progress",
          { deptTasks: [{ deptId: "laminating", status: "in_progress", quantity: 10, completedQty: 0 }] },
        ],
        [
          "task completed",
          { deptTasks: [{ deptId: "laminating", status: "completed", quantity: 10, completedQty: 10 }] },
        ],
        [
          "completed quantity on an issued task",
          { deptTasks: [{ deptId: "laminating", status: "issued", quantity: 10, completedQty: 3 }] },
        ],
      ];
      for (const [label, patch] of started) {
        for (const key of Object.keys(h.tables)) h.tables[key] = [];
        h.events = [];
        h.writes = [];
        seedLegacy(patch);
        const before = snapshot();
        await expect(admin().workOrders.cancel({ id: 7, cancelReason: "سبب" }), label).rejects.toThrow(
          "بدأ إنتاجه أو سُجّل له إنجاز فعلي"
        );
        expect(snapshot(), label).toEqual(before);
        expect(h.writes, label).toEqual([]);
      }
    });

    it("refuses to cancel a work order that has a final QC inspection, but not unrelated inspections", async () => {
      seedLegacy({});
      h.tables.qc_inspections.push(
        { id: 1, sourceId: 7, orderSource: "door_order", qcType: "incoming", orderNumber: "WO-2026-1111" },
        { id: 2, sourceId: 7, orderSource: "distributor_order", qcType: "final", orderNumber: "X" },
        { id: 3, sourceId: 99, orderSource: "door_order", qcType: "final", orderNumber: "Y" }
      );
      await expect(admin().workOrders.cancel({ id: 7, cancelReason: "سبب" })).resolves.toMatchObject({ applied: true });

      for (const key of Object.keys(h.tables)) h.tables[key] = [];
      h.writes = [];
      seedLegacy({});
      h.tables.qc_inspections.push({ id: 1, sourceId: 7, orderSource: "door_order", qcType: "final", orderNumber: "WO-2026-1111" });
      const before = snapshot();
      await expect(admin().workOrders.cancel({ id: 7, cancelReason: "سبب" })).rejects.toThrow("فحص جودة نهائي");
      expect(snapshot()).toEqual(before);
      expect(h.writes).toEqual([]);
    });

    it("still cancels an untouched historical work order, keeping the lock order and the audit", async () => {
      seedLegacy({});
      h.events = [];
      await expect(admin().workOrders.cancel({ id: 7, cancelReason: "طلب ملغى من العميل" })).resolves.toEqual({
        success: true,
        applied: true,
      });
      expect(workOrderRows()[0].status).toBe("cancelled");
      expect(h.events.filter((e) => e.startsWith("lock:"))).toEqual([
        "lock:door_orders",
        "lock:commercial_releases",
        "lock:work_orders",
      ]);
      expect(h.tables.audit_events.filter((e) => e.eventType === "work_order.cancelled")).toHaveLength(1);
    });

    it("stays idempotent for a historical order already cancelled, even though it had progress", async () => {
      seedLegacy({ status: "cancelled", progressPercent: 40 });
      h.tables.qc_inspections.push({ id: 1, sourceId: 7, orderSource: "door_order", qcType: "final", orderNumber: "WO-2026-1111" });
      await expect(admin().workOrders.cancel({ id: 7, cancelReason: "سبب" })).resolves.toEqual({ success: true, applied: false });
      expect(h.writes).toEqual([]);
    });
  });

  it("refuses an unknown work order", async () => {
    await expect(admin().workOrders.cancel({ id: 99, cancelReason: "سبب" })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("takes door_orders, then commercial_releases, then work_orders — never work_orders before commercial_releases", async () => {
    seedActive();
    await admin().workOrders.cancel({ id: 7, cancelReason: "سبب" });
    const locks = h.events.filter((e) => e.startsWith("lock:"));
    expect(locks).toEqual(["lock:door_orders", "lock:commercial_releases", "lock:work_orders"]);
    expect(h.events[0]).toBe("read:work_orders"); // only the unlocked peek comes first
    expect(h.events.indexOf("lock:commercial_releases")).toBeLessThan(h.events.indexOf("lock:work_orders"));
  });

  it("loses to a commercial release that commits first, and never cancels after it", async () => {
    seedActive();
    // Another transaction holds the order lock (a commercial release being issued).
    const releaser = {};
    h.locks.set(1, { owner: releaser, queue: [] });
    const waiting = new Promise<void>((resolve) => (h.onWaiter = resolve));
    const pending = admin().workOrders.cancel({ id: 7, cancelReason: "سبب" });
    const settled = pending.then(
      () => ({ ok: true as const }),
      (error: unknown) => ({ ok: false as const, error })
    );
    await waiting;
    // The release commits while the cancel is queued, then the lock is handed over.
    h.tables.commercial_releases.push({ id: 1, doorOrderId: 1 });
    const lock = h.locks.get(1)!;
    lock.owner = null;
    lock.queue.shift()!();
    const result = await settled;
    expect(result.ok).toBe(false);
    expect(workOrderRows()[0].status).toBe("issued");
    expect(h.tables.audit_events).toHaveLength(0);
    expect(h.writes).toEqual([]);
  });

  it("wins when it commits first: a later release sees no active work order", async () => {
    seedActive();
    await admin().workOrders.cancel({ id: 7, cancelReason: "سبب" });
    expect(workOrderRows().filter((w) => w.status !== "cancelled")).toHaveLength(0);
  });
});

// ── preview ────────────────────────────────────────────────────────────

describe("workOrders.creationPreview", () => {
  it("is read-only and tells the wizard what the server will derive", async () => {
    seedOrder();
    const preview = await caller(["production_manager"]).workOrders.creationPreview({ orderId: 1 });
    expect(preview).toMatchObject({
      eligible: true,
      blockers: [],
      totalDoors: 10,
      remaining: 10,
      confirmationsRequired: true,
      confirmationsAllowed: true,
      spec: { model: "Flush Door", width: 90, height: 210, doorColor: "White" },
    });
    expect(h.writes).toEqual([]);
    expect(h.events.every((e) => e.startsWith("read:"))).toBe(true);
  });

  it("reports blockers for legacy, unapproved or incomplete orders", async () => {
    seedOrder({ commercialStatus: null, dimensions: { height: 210 }, acceptedTotalMinor: null });
    const preview = await caller(["admin"]).workOrders.creationPreview({ orderId: 1 });
    expect(preview.eligible).toBe(false);
    expect(preview.blockers.join(" ")).toContain("طلب قديم");
    expect(preview.blockers.join(" ")).toContain("عرض الباب غير موجود");
    expect(preview.blockers.join(" ")).toContain("الإجمالي التعاقدي المقبول");
    await expect(caller(["admin"]).workOrders.creationPreview({ orderId: 5 })).resolves.toMatchObject({ eligible: false });
    await expect(caller(["sales_person"]).workOrders.creationPreview({ orderId: 1 })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

// ── partial work orders need reliably identifiable doors ───────────────

describe("partial work orders and manufacturing specifications", () => {
  const staff = () => caller(["production_manager"]);
  const partial = (quantity: number, groups: ReadonlyArray<Record<string, unknown>>) =>
    staff().workOrders.create({ ...baseInput, quantity, manufactureConfirmations: groups.map((g) => ({ ...g })) } as never);
  const registerRows = (groups: Array<{ count: number; direction: string }>) => {
    let n = 0;
    for (const group of groups) {
      for (let i = 0; i < group.count; i += 1) {
        n += 1;
        h.tables.order_doors.push({
          id: n,
          orderId: 1,
          doorNumber: n,
          doorCode: `SD-2026-0001-D${String(n).padStart(2, "0")}`,
          model: "Flush Door",
          width: 90,
          height: 210,
          direction: group.direction,
          doorColor: "White",
          frameColor: "White",
          frameType: "Standard",
          edgeType: "ABS",
          lockType: "Mortise",
          hingeType: "3 مفصلات",
        });
      }
    }
  };

  it("refuses a partial work order over several confirmation groups before registering any door", async () => {
    seedOrder();
    const before = snapshot();
    await expect(partial(6, GROUPS)).rejects.toThrow("لا يمكن تقسيم طلب تختلف فيه تأكيدات التصنيع");
    expect(snapshot()).toEqual(before);
    expect(h.writes).toEqual([]);
    expect(h.tables.order_doors).toHaveLength(0);
  });

  it("still allows the whole contract over several groups, with one door line per group", async () => {
    seedOrder();
    await expect(partial(10, GROUPS)).resolves.toMatchObject({ totalDoors: 10, orderDoors: "created" });
    expect(workOrderRows()[0].doors).toEqual([
      expect.objectContaining({ quantity: 6, direction: "right" }),
      expect.objectContaining({ quantity: 4, direction: "left" }),
    ]);
  });

  it("refuses a partial order when pre-registered doors carry several groups, changing nothing", async () => {
    seedOrder();
    registerRows([{ count: 6, direction: "right" }, { count: 4, direction: "left" }]);
    const before = snapshot();
    await expect(staff().workOrders.create({ ...baseInput, quantity: 4 } as never)).rejects.toThrow(
      "لا يمكن تقسيم طلب تختلف فيه تأكيدات التصنيع"
    );
    expect(snapshot()).toEqual(before);
    expect(h.writes).toEqual([]);
    // The same registration is fine for one work order covering the whole contract.
    await expect(staff().workOrders.create({ ...baseInput } as never)).resolves.toMatchObject({ totalDoors: 10 });
  });

  it("splits a homogeneous order and keeps the exact fields on every partial line", async () => {
    seedOrder();
    await partial(4, SINGLE);
    await expect(staff().workOrders.create({ ...baseInput, quantity: 6 } as never)).resolves.toMatchObject({
      totalDoors: 6,
      orderDoors: "reused",
    });
    for (const wo of workOrderRows()) {
      expect(wo.doors).toEqual([
        expect.objectContaining({ direction: "right", frameType: "Standard", edgeType: "ABS", frameColor: "White" }),
      ]);
    }
    expect(h.tables.order_doors).toHaveLength(10);
  });

  it("accepts two identical groups (4 + 6) for a partial order of a 10-door contract", async () => {
    seedOrder();
    const same = [
      { quantity: 4, direction: "right", frameType: "Standard", edgeType: "ABS", frameColor: "White" },
      { quantity: 6, direction: "right", frameType: "Standard", edgeType: "ABS", frameColor: "White" },
    ];
    await expect(partial(4, same)).resolves.toMatchObject({ totalDoors: 4, orderDoors: "created" });
    expect(h.tables.order_doors).toHaveLength(10);
    expect(workOrderRows()[0].doors).toEqual([
      expect.objectContaining({ quantity: 4, direction: "right", frameType: "Standard", edgeType: "ABS", frameColor: "White" }),
    ]);
    await expect(staff().workOrders.create({ ...baseInput } as never)).resolves.toMatchObject({
      totalDoors: 6,
      orderDoors: "reused",
    });
  });

  it("still refuses groups that differ in any manufacturing field, whatever the quantities", async () => {
    for (const other of [{ direction: "left" }, { frameType: "Flush" }, { edgeType: "film" }, { frameColor: "Black" }]) {
      for (const key of Object.keys(h.tables)) h.tables[key] = [];
      h.writes = [];
      seedOrder();
      const groups = [
        { quantity: 4, direction: "right", frameType: "Standard", edgeType: "ABS", frameColor: "White" },
        { quantity: 6, direction: "right", frameType: "Standard", edgeType: "ABS", frameColor: "White", ...other },
      ];
      const before = snapshot();
      const expected = "frameColor" in other
        ? "لا يطابق لون الإطار المحلول من الطلب"
        : "لا يمكن تقسيم طلب تختلف فيه تأكيدات التصنيع";
      await expect(partial(4, groups), JSON.stringify(other)).rejects.toThrow(expected);
      expect(snapshot()).toEqual(before);
      expect(h.writes).toEqual([]);
    }
  });

  it("splits a homogeneous pre-registered order without re-entering confirmations", async () => {
    seedOrder();
    registerRows([{ count: 10, direction: "left" }]);
    await expect(staff().workOrders.create({ ...baseInput, quantity: 3 } as never)).resolves.toMatchObject({
      totalDoors: 3,
      orderDoors: "reused",
    });
    expect(workOrderRows()[0].doors).toEqual([expect.objectContaining({ direction: "left", quantity: 3 })]);
    expect(h.writes).not.toContain("insert:order_doors");
  });
});

// ── pre-registered doors: preview and the wizard contract ──────────────

describe("creationPreview for pre-registered doors", () => {
  const preview = () => caller(["production_manager"]).workOrders.creationPreview({ orderId: 1 });
  const registerAll = (patch: Record<string, unknown> = {}, count = 10) => {
    for (let n = 1; n <= count; n += 1) {
      h.tables.order_doors.push({
        id: n,
        orderId: 1,
        doorNumber: n,
        doorCode: `SD-2026-0001-D${String(n).padStart(2, "0")}`,
        model: "Flush Door",
        width: 90,
        height: 210,
        direction: n <= 6 ? "right" : "left",
        doorColor: "White",
        frameColor: "White",
        frameType: "Standard",
        edgeType: "ABS",
        lockType: "Mortise",
        hingeType: "3 مفصلات",
        ...patch,
      });
    }
  };

  it("does not ask for confirmations when the registered doors are complete and consistent", async () => {
    seedOrder();
    registerAll();
    await expect(preview()).resolves.toMatchObject({
      eligible: true,
      blockers: [],
      doorsRegistered: true,
      registeredDoorsConsistent: true,
      confirmationsRequired: false,
      partialSplitAllowed: false, // two groups
    });
  });

  it("asks for confirmations only when nothing is registered and no work order is active", async () => {
    seedOrder();
    await expect(preview()).resolves.toMatchObject({
      doorsRegistered: false,
      registeredDoorsConsistent: false,
      confirmationsRequired: true,
      confirmationsAllowed: true,
      partialSplitAllowed: null,
    });
  });

  it("blocks with the difference report when the registration is inconsistent", async () => {
    seedOrder();
    registerAll({ width: 91 });
    const result = await preview();
    expect(result.eligible).toBe(false);
    expect(result.registeredDoorsConsistent).toBe(false);
    expect(result.blockers.join(" ")).toContain("أبواب الطلب المسجلة غير متسقة");
    expect(result.blockers.join(" ")).toContain("العرض 91");
  });

  it("blocks when an active work order exists but no door is registered, like createWorkOrder", async () => {
    seedOrder();
    workOrderRows().push({ id: 1, orderId: 1, woNumber: "SD-2026-0001-WO1", status: "issued", totalDoors: 4 });
    const result = await preview();
    expect(result.eligible).toBe(false);
    expect(result.doorsRegistered).toBe(false);
    expect(result.blockers.join(" ")).toContain("لا توجد هويات أبواب مسجلة رغم وجود أوامر تشغيل نشطة");
    // Consistent with the create path (the sibling proves its value, so the doors check is what refuses).
    h.tables.audit_events.push({
      id: 1,
      eventType: "work_order.created",
      entityType: "work_order",
      entityId: 1,
      canonicalNumber: "SD-2026-0001",
      afterJson: { woNumber: "SD-2026-0001-WO1", quantity: 4, valueMinor: "400000" },
    });
    await expect(
      caller(["production_manager"]).workOrders.create({ ...baseInput, manufactureConfirmations: GROUPS.map((g) => ({ ...g })) } as never)
    ).rejects.toThrow("لا تُسجَّل تلقائياً");

    // Only cancelled work orders and no doors: nothing blocks.
    workOrderRows()[0].status = "cancelled";
    await expect(preview()).resolves.toMatchObject({ eligible: true, confirmationsRequired: true });
  });

  it("reports a homogeneous registration as splittable", async () => {
    seedOrder();
    registerAll({ direction: "right" });
    await expect(preview()).resolves.toMatchObject({ registeredDoorsConsistent: true, partialSplitAllowed: true });
  });
});

// ── create racing with commercial cancel / reject ──────────────────────

describe("create racing with commercial cancel and reject", () => {
  // The first operation owns the door_orders lock queue slot, so the order is deterministic.
  async function inOrder(operations: Array<() => Promise<unknown>>) {
    h.locks.set(1, { owner: {}, queue: [] });
    const settled: Array<Promise<{ ok: boolean; value?: unknown; error?: unknown }>> = [];
    for (const operation of operations) {
      const waiting = new Promise<void>((resolve) => (h.onWaiter = resolve));
      settled.push(
        operation().then(
          (value) => ({ ok: true, value }),
          (error: unknown) => ({ ok: false, error })
        )
      );
      await waiting;
    }
    const lock = h.locks.get(1)!;
    lock.owner = null;
    lock.queue.shift()!();
    return Promise.all(settled);
  }

  const admin = () => caller(["admin"]);
  const createOp = () =>
    caller(["production_manager"]).workOrders.create({
      ...baseInput,
      manufactureConfirmations: GROUPS.map((g) => ({ ...g })),
    } as never);
  const cancelOp = () => admin().orders.cancel({ orderId: 1, reason: "سبب اختبار الإلغاء" });
  const rejectOp = () => admin().orders.reject({ orderId: 1, reason: "سبب اختبار الرفض" });
  const auditTypes = () => h.tables.audit_events.map((e) => e.eventType);

  it("create first: the order cancel is refused because the work order now exists, and nothing else is written", async () => {
    seedOrder();
    const [created, cancelled] = await inOrder([createOp, cancelOp]);
    expect(created.ok).toBe(true);
    expect(cancelled.ok).toBe(false);
    expect(cancelled.error).toMatchObject({ code: "CONFLICT", message: expect.stringContaining("أوامر تشغيل نشطة") });
    expect(h.tables.door_orders[0]).toMatchObject({ commercialStatus: "approved" });
    expect(workOrderRows()).toHaveLength(1);
    expect(workOrderRows()[0].status).toBe("issued"); // never cancelled for them
    expect(auditTypes()).not.toContain("order.commercial.cancelled");
    expect(h.writes).not.toContain("update:door_orders");
  });

  it("cancel first: the work order is refused and no work order, door or audit is written", async () => {
    seedOrder();
    const [cancelled, created] = await inOrder([cancelOp, createOp]);
    expect(cancelled.ok).toBe(true);
    expect(created.ok).toBe(false);
    expect(created.error).toMatchObject({ code: "CONFLICT", message: "لا يمكن ربط أمر تشغيل بطلب ملغى" });
    expect(h.tables.door_orders[0]).toMatchObject({ commercialStatus: "cancelled" });
    expect(workOrderRows()).toHaveLength(0);
    expect(h.tables.order_doors).toHaveLength(0);
    expect(auditTypes()).toEqual(["order.commercial.cancelled"]);
    expect(h.writes).not.toContain("insert:work_orders");
    expect(h.writes).not.toContain("insert:order_doors");
  });

  it("reject first: the work order is refused against the order sent back to draft and writes nothing", async () => {
    seedOrder({ commercialStatus: "admin_review" });
    const [rejected, created] = await inOrder([rejectOp, createOp]);
    expect(rejected.ok).toBe(true);
    expect(created.ok).toBe(false);
    // Phase 2: a rejection returns the order to draft; an unapproved order never gets a work order.
    expect(created.error).toMatchObject({ code: "CONFLICT" });
    expect(h.tables.door_orders[0]).toMatchObject({ commercialStatus: "draft" });
    expect(workOrderRows()).toHaveLength(0);
    expect(auditTypes()).toEqual(["order.commercial.rejected"]);
  });

  it("an active historical work order blocks the reject, and a create against the unapproved order is refused too", async () => {
    seedOrder({ commercialStatus: "admin_review" });
    workOrderRows().push({ id: 5, orderId: 1, woNumber: "WO-2026-2222", status: "in_progress", totalDoors: 10 });
    const before = snapshot();
    const [created, rejected] = await inOrder([createOp, rejectOp]);
    expect(created.ok).toBe(false);
    expect(rejected.ok).toBe(false);
    expect(rejected.error).toMatchObject({ code: "CONFLICT", message: expect.stringContaining("أوامر تشغيل نشطة") });
    expect(snapshot()).toEqual(before);
    expect(h.writes).toEqual([]);
  });

  it("never cancels work orders automatically; the order cancel succeeds only after staff cancel them", async () => {
    seedOrder();
    await createOp();
    await expect(cancelOp()).rejects.toMatchObject({ code: "CONFLICT" });
    await caller(["admin"]).workOrders.cancel({ id: workOrderRows()[0].id, cancelReason: "إلغاء الطلب" });
    await expect(cancelOp()).resolves.toMatchObject({ commercialStatus: "cancelled" });
    expect(workOrderRows()[0].status).toBe("cancelled");
  });
});

// ── compatibility with the production gate and final QC ────────────────

describe("a created work order passes the phase 2 gates", () => {
  it("has exactly the shape the production gate and final inspection expect", async () => {
    seedOrder({ materialState: "released" });
    await caller(["production_manager"]).workOrders.create({
      ...baseInput,
      manufactureConfirmations: GROUPS.map((g) => ({ ...g })),
    } as never);
    const { evaluateProductionExecution, finalInspectionBlockers } = await import("./production-gate.js");
    const wo = workOrderRows()[0] as unknown as { status: string; totalDoors: number; deptTasks: Array<Record<string, unknown>> };
    expect(evaluateProductionExecution(wo, { status: "confirmed", commercialStatus: "approved", materialState: "released" })).toEqual({
      ok: true,
      mode: "commercial",
      materialsPending: false,
    });
    expect(evaluateProductionExecution(wo, { status: "confirmed", commercialStatus: "approved", materialState: "not_started" })).toMatchObject({ ok: false });
    // Completing every task with the exact quantity makes the work order ready for final QC.
    const done = {
      ...wo,
      status: "completed",
      deptTasks: wo.deptTasks.map((t) => ({ ...t, status: "completed", completedQty: t.quantity })),
    };
    expect(finalInspectionBlockers(done, { status: "confirmed", commercialStatus: "approved", materialState: "released" })).toEqual([]);
  });
});

// ── Recovery scenario 1 (staging bug): a Beige WPC door must stay Beige end to end ──────────────
describe("recovery: ordered door color survives into the work order, door identities and tasks", () => {
  const beigeOrder = {
    totalDoors: 1,
    acceptedTotalMinor: 250_000n,
    productName: "باب WPC",
    dimensions: { width: 90, door_leaf_height: 210 },
    selections: { color_choice: "beige", frame_color: "brown", lock: "mortise", hinge: "3_hinges" },
  };
  const confirmation = [{ quantity: 1, direction: "left", frameType: "Standard", edgeType: "ABS", frameColor: "brown" }];
  const createBeige = (extra: Record<string, unknown> = {}) =>
    caller(["production_manager"]).workOrders.create({ ...baseInput, manufactureConfirmations: confirmation, ...extra } as never);

  it("previews the beige spec and the customer header from the approved order", async () => {
    seedOrder(beigeOrder);
    const preview = await caller(["production_manager"]).workOrders.creationPreview({ orderId: 1 });
    expect(preview.spec).toMatchObject({ width: 90, height: 210, doorColor: "beige", lockType: "mortise" });
    expect(preview.header).toEqual({
      canonicalNumber: "SD-2026-0001",
      customerName: "عميل",
      customerPhone: "0555555555",
      notes: null,
    });
    expect(preview.confirmationsRequired).toBe(true);
  });

  it("keeps beige on the work order lines, every door identity and the laminating task; frame color stays independent", async () => {
    seedOrder(beigeOrder);
    await expect(createBeige()).resolves.toMatchObject({ success: true, totalDoors: 1 });
    const wo = workOrderRows()[0];
    const lines = wo.doors as Array<Record<string, unknown>>;
    expect(lines).toEqual([
      expect.objectContaining({ width: 90, height: 210, doorColor: "beige", frameColor: "brown", quantity: 1 }),
    ]);
    expect(h.tables.order_doors).toEqual([
      expect.objectContaining({ width: 90, height: 210, doorColor: "beige", frameColor: "brown", direction: "left" }),
    ]);
    const laminating = (wo.deptTasks as Array<{ deptId: string; specs: string }>).find((t) => t.deptId === "laminating");
    expect(laminating?.specs).toContain("beige");
    const everything = JSON.stringify({ wo, doors: h.tables.order_doors });
    expect(everything).not.toMatch(/white/i);
    expect(wo).toMatchObject({ poNumber: "SD-2026-0001", distributorName: "عميل", distributorPhone: "0555555555" });
  });

  it("refuses an injected door color or dimension in the confirmations (strict API)", async () => {
    seedOrder(beigeOrder);
    for (const injected of [{ doorColor: "White" }, { width: 100 }, { lockType: "Smart Lock" }]) {
      await expect(
        createBeige({ manufactureConfirmations: [{ ...confirmation[0], ...injected }] })
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
    for (const injected of [{ doorColor: "White" }, { doors: [] }, { poNumber: "X" }, { distributorName: "X" }]) {
      await expect(createBeige(injected)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
    expect(workOrderRows()).toHaveLength(0);
    expect(h.tables.order_doors).toHaveLength(0);
  });

  it("refuses a work order for an order without a door color instead of defaulting one", async () => {
    seedOrder({ ...beigeOrder, selections: { lock: "mortise" } });
    await expect(createBeige()).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: expect.stringContaining("color_choice"),
    });
    expect(workOrderRows()).toHaveLength(0);
    expect(h.tables.order_doors).toHaveLength(0);
  });
});

describe("frame color is resolved before anything is stored", () => {
  const catalog = [
    {
      id: "door_color",
      enabled: true,
      groups: [
        {
          id: "frame_color",
          label: "لون الإطار",
          enabled: true,
          values: [
            { id: "same_as_door", label: "نفس لون الباب" },
            { id: "beige", label: "بيج" },
            { id: "white", label: "أبيض" },
          ],
        },
        { id: "color_choice", label: "اللون", enabled: true, values: [{ id: "beige", label: "بيج" }] },
      ],
    },
  ];
  const confirm = (frameColor: string) => [
    { quantity: 1, direction: "left" as const, frameType: "Standard" as const, edgeType: "ABS" as const, frameColor },
  ];

  function seedCatalog() {
    h.tables.product_options.push({
      id: 1,
      sectionsJson: JSON.stringify(catalog),
      updatedAt: 1,
      updatedBy: "admin",
    });
  }

  it("stores beige for same_as_door and never the token itself", async () => {
    seedOrder({
      totalDoors: 1,
      acceptedTotalMinor: 250_000n,
      selections: { color_choice: "beige", frame_color: "same_as_door" },
    });
    seedCatalog();
    await expect(
      caller(["production_manager"]).workOrders.create({ ...baseInput, manufactureConfirmations: confirm("beige") } as never)
    ).resolves.toMatchObject({ success: true });
    const stored = JSON.stringify({ doors: h.tables.order_doors, wo: workOrderRows() });
    expect(h.tables.order_doors[0]).toMatchObject({ doorColor: "beige", frameColor: "beige" });
    expect(stored).not.toContain("same_as_door");
    const frameTask = (workOrderRows()[0].deptTasks as Array<{ deptId: string; specs: string }>).find(
      (task) => task.deptId === "frame_architrave"
    );
    expect(frameTask?.specs).toContain("بيج (نفس لون الباب)");
  });

  it("keeps an explicit white frame separate from a beige door", async () => {
    seedOrder({
      totalDoors: 1,
      acceptedTotalMinor: 250_000n,
      selections: { color_choice: "beige", frame_color: "white" },
    });
    await expect(
      caller(["production_manager"]).workOrders.create({ ...baseInput, manufactureConfirmations: confirm("white") } as never)
    ).resolves.toMatchObject({ success: true });
    expect(h.tables.order_doors[0]).toMatchObject({ doorColor: "beige", frameColor: "white" });
  });

  it("refuses a confirmation color that is not the resolved color and writes nothing", async () => {
    for (const selections of [
      { color_choice: "beige", frame_color: "same_as_door" },
      { color_choice: "beige", frame_color: "white" },
    ]) {
      h.tables.door_orders = [];
      h.tables.order_doors = [];
      h.tables.work_orders = [];
      seedOrder({ totalDoors: 1, acceptedTotalMinor: 250_000n, selections });
      const wrong = selections.frame_color === "white" ? "beige" : "white";
      await expect(
        caller(["production_manager"]).workOrders.create({ ...baseInput, manufactureConfirmations: confirm(wrong) } as never)
      ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
      expect(h.tables.order_doors).toHaveLength(0);
      expect(workOrderRows()).toHaveLength(0);
    }
  });

  it("accepts a legacy order color from the catalog, resolves same_as_door, and rejects an unknown key", async () => {
    seedCatalog();
    seedOrder({
      totalDoors: 1,
      acceptedTotalMinor: 250_000n,
      selections: { color_choice: "beige", lock: "mortise" },
    });
    await expect(
      caller(["production_manager"]).workOrders.create({ ...baseInput, manufactureConfirmations: confirm("white") } as never)
    ).resolves.toMatchObject({ success: true });
    expect(h.tables.order_doors[0]).toMatchObject({ frameColor: "white" });

    h.tables.door_orders = [];
    h.tables.order_doors = [];
    h.tables.work_orders = [];
    h.tables.audit_events = [];
    seedCatalog();
    seedOrder({
      totalDoors: 1,
      acceptedTotalMinor: 250_000n,
      selections: { color_choice: "beige" },
    });
    await expect(
      caller(["production_manager"]).workOrders.create({
        ...baseInput,
        manufactureConfirmations: confirm("same_as_door"),
      } as never)
    ).resolves.toMatchObject({ success: true });
    expect(h.tables.order_doors[0]).toMatchObject({ doorColor: "beige", frameColor: "beige" });
    expect(JSON.stringify(h.tables.order_doors)).not.toContain("same_as_door");

    h.tables.door_orders = [];
    h.tables.order_doors = [];
    h.tables.work_orders = [];
    seedCatalog();
    seedOrder({ totalDoors: 1, acceptedTotalMinor: 250_000n, selections: { color_choice: "beige" } });
    await expect(
      caller(["production_manager"]).workOrders.create({ ...baseInput, manufactureConfirmations: confirm("brown") } as never)
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    expect(h.tables.order_doors).toHaveLength(0);
  });
});
