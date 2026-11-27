/**
 * P0 phase 2: unified production execution gate.
 * Covers startTask / completeTask (workOrders.router), recordFinalInspection and
 * deskQueue (qc.router), and floorQueue. The database is an in-memory mock that
 * records every read, row lock and write so the tests can prove lock order
 * (door_orders -> work_orders) and that rejections write nothing.
 * No real database is opened. Lock order evidence here is call order on the mock,
 * not InnoDB behaviour.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StaffIdentity, StaffRole } from "./staff-sessions.js";

type Task = {
  deptId: string;
  status: string;
  quantity?: number;
  unit?: string;
  completedQty?: number;
};

type WorkOrderRow = {
  id: number;
  orderId: number;
  woNumber: string;
  poNumber: string;
  distributorName: string;
  distributorPhone: string;
  priority: string;
  status: string;
  progressPercent: number;
  totalDoors: number;
  startDate: string;
  dueDate: string;
  doors: unknown[];
  deptTasks: Task[];
  createdAt: number;
  updatedAt: number;
};

type DoorOrderRow = {
  id: number;
  customerName: string;
  customerPhone: string;
  productName: string;
  status: string;
  commercialStatus: string | null;
  materialState: string;
};

const { state, validateStaffSession } = vi.hoisted(() => ({
  state: {
    workOrders: [] as unknown[],
    doorOrders: [] as unknown[],
    qcInspections: [] as Array<Record<string, unknown>>,
    /** Ordered log: read:/lock: per table. */
    events: [] as string[],
    /** Every mutation attempted: insert:/update: per table. */
    writes: [] as string[],
    /** Runs once right after the first unlocked work_orders read. */
    afterPeek: null as null | (() => void),
  },
  validateStaffSession: vi.fn(),
}));

vi.mock("./staff-sessions.js", async () => {
  const actual = await vi.importActual<typeof import("./staff-sessions.js")>("./staff-sessions.js");
  return { ...actual, validateStaffSession };
});

vi.mock("./factory-settings.js", () => import("./test-support/strict-factory-settings.js"));
vi.mock("./db.js", async () => {
  const schema = await import("../drizzle/schema.js");

  function boundNumbers(condition: unknown): number[] {
    const found: number[] = [];
    const seen = new Set<unknown>();
    const walk = (node: unknown) => {
      if (node === null || typeof node !== "object" || seen.has(node)) return;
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

  const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
  const tableName = (table: unknown): string =>
    table === schema.doorOrders
      ? "door_orders"
      : table === schema.workOrders
        ? "work_orders"
        : table === schema.qcInspections
          ? "qc_inspections"
          : "other";

  const db = {
    async transaction(this: unknown, work: (tx: unknown) => Promise<unknown>) {
      return await work(this);
    },
    select() {
      return {
        from(table: unknown) {
          const name = tableName(table);
          return {
            where(cond: unknown) {
              let locked = false;
              let logged = false;
              const rows = async () => {
                const ids = boundNumbers(cond);
                if (!logged) {
                  logged = true;
                  state.events.push(`${locked ? "lock" : "read"}:${name}`);
                }
                if (name === "door_orders") {
                  return (state.doorOrders as DoorOrderRow[]).filter((o) => o.id === ids[0]);
                }
                if (name === "work_orders") {
                  const found = (state.workOrders as WorkOrderRow[]).filter((w) => w.id === ids[0]);
                  if (!locked && state.afterPeek) {
                    const hook = state.afterPeek;
                    state.afterPeek = null;
                    const snapshot = clone(found);
                    hook();
                    return snapshot;
                  }
                  return found;
                }
                if (name === "qc_inspections") {
                  return state.qcInspections
                    .filter((i) => i.sourceId === ids[0] && i.qcType === "final")
                    .sort((a, b) => (b.id as number) - (a.id as number));
                }
                return [];
              };
              const query = {
                then: (resolve: (value: unknown[]) => void) => {
                  void rows().then((r) => resolve(clone(r)));
                },
                for: () => {
                  locked = true;
                  return query;
                },
                orderBy: () => query,
                limit: async (n: number) => clone((await rows()).slice(0, n)),
              };
              return query;
            },
          };
        },
      };
    },
    insert(table: unknown) {
      return {
        values: async (row: Record<string, unknown>) => {
          const name = tableName(table);
          state.writes.push(`insert:${name}`);
          if (name === "qc_inspections") {
            const id = state.qcInspections.length + 1;
            state.qcInspections.push({ ...row, id });
            return [{ insertId: id }];
          }
          return [{ insertId: 1 }];
        },
      };
    },
    update(table: unknown) {
      return {
        set: (values: Record<string, unknown>) => ({
          where: async (cond: unknown) => {
            const name = tableName(table);
            state.writes.push(`update:${name}`);
            if (name === "work_orders") {
              const ids = boundNumbers(cond);
              const target = (state.workOrders as WorkOrderRow[]).find((w) => w.id === ids[0]);
              if (target) Object.assign(target, values);
            }
            return [{ affectedRows: 1 }];
          },
        }),
      };
    },
    query: {
      workOrders: {
        findMany: async ({ where }: { where?: unknown } = {}) => {
          const ids = boundNumbers(where);
          const all = state.workOrders as WorkOrderRow[];
          const rows = ids.length > 0 ? all.filter((w) => w.id === ids[0]) : all.filter((w) => w.status !== "cancelled");
          return clone(rows);
        },
      },
      doorOrders: {
        findMany: async ({ where }: { where?: unknown } = {}) => {
          const ids = boundNumbers(where);
          return clone((state.doorOrders as DoorOrderRow[]).filter((o) => ids.includes(o.id)));
        },
      },
      orderDoors: {
        findMany: async () => [],
      },
      qcInspections: {
        findMany: async () => clone(state.qcInspections),
      },
    },
  };

  return { schema, pool: {}, db };
});

import { appRouter } from "./routers.js";
import { mapDeptToTeam } from "./workOrders.router.js";
import { STAGE_OF_DEPT } from "./production-gate.js";

const sessions = new Map<string, StaffIdentity>();

function caller(roles: StaffRole[]) {
  const identity: StaffIdentity = {
    userId: 10,
    sessionId: 1,
    name: "مدير الإنتاج",
    loginName: "pm",
    roles,
    expiresAt: Date.now() + 60_000,
  };
  const token = `staff-${roles.join(".")}`;
  sessions.set(token, identity);
  validateStaffSession.mockImplementation(async (presented: string | undefined) =>
    presented ? sessions.get(presented) ?? null : null
  );
  return appRouter.createCaller({ staffToken: token });
}

const TEAMS = ["laminating", "cutting", "auto_line", "frame_architrave", "packing"] as const;

function makeTasks(overrides: Partial<Record<(typeof TEAMS)[number], Partial<Task>>> = {}, qty = 10): Task[] {
  return TEAMS.map((deptId) => ({
    deptId,
    status: "issued",
    quantity: qty,
    unit: deptId === "frame_architrave" || deptId === "packing" ? "طقم" : "باب",
    completedQty: 0,
    ...overrides[deptId],
  }));
}

function allCompleted(qty = 10): Task[] {
  return makeTasks(
    Object.fromEntries(TEAMS.map((t) => [t, { status: "completed", completedQty: qty }])),
    qty
  );
}

function makeWorkOrder(patch: Partial<WorkOrderRow> = {}): WorkOrderRow {
  return {
    id: 101,
    orderId: 501,
    woNumber: "WO-2026-001",
    poNumber: "PO-501",
    distributorName: "مؤسسة الأبواب الراقية",
    distributorPhone: "0500000001",
    priority: "normal",
    status: "issued",
    progressPercent: 0,
    totalDoors: 10,
    startDate: "2026-11-01",
    dueDate: "2026-11-05",
    doors: [],
    deptTasks: makeTasks(),
    createdAt: 1792900000000,
    updatedAt: 1792900000000,
    ...patch,
  };
}

function makeOrder(patch: Partial<DoorOrderRow> = {}): DoorOrderRow {
  return {
    id: 501,
    customerName: "عميل",
    customerPhone: "0555555555",
    productName: "باب",
    status: "in_production",
    commercialStatus: "approved",
    materialState: "released",
    ...patch,
  };
}

function setup(order: DoorOrderRow, wo: WorkOrderRow) {
  state.doorOrders = [order];
  state.workOrders = [wo];
}

const storedWo = () => (state.workOrders as WorkOrderRow[])[0];

beforeEach(() => {
  sessions.clear();
  validateStaffSession.mockReset();
  state.workOrders = [];
  state.doorOrders = [];
  state.qcInspections = [];
  state.events = [];
  state.writes = [];
  state.afterPeek = null;
});

// ── startTask / completeTask ───────────────────────────────────────────

describe("production gate: startTask / completeTask", () => {
  it("rejects startTask and completeTask before materials are released, writing nothing", async () => {
    for (const materialState of ["not_started", "pending_materials", "partially_reserved", "fully_reserved"]) {
      setup(makeOrder({ materialState }), makeWorkOrder());
      const pm = caller(["production_manager"]);
      await expect(pm.workOrders.startTask({ workOrderId: 101, deptId: "laminating" })).rejects.toThrow(
        "لم يتم صرف المواد"
      );
      await expect(pm.workOrders.completeTask({ workOrderId: 101, deptId: "laminating" })).rejects.toThrow(
        "لم يتم صرف المواد"
      );
      expect(state.writes).toEqual([]);
      expect(storedWo().status).toBe("issued");
    }
  });

  it("rejects a commercial order that is not approved", async () => {
    setup(makeOrder({ commercialStatus: "admin_review" }), makeWorkOrder());
    await expect(
      caller(["production_manager"]).workOrders.startTask({ workOrderId: 101, deptId: "laminating" })
    ).rejects.toThrow("لم يُعتمد");
    expect(state.writes).toEqual([]);
  });

  it("rejects execution of a cancelled legacy order even when commercialStatus is NULL", async () => {
    setup(makeOrder({ status: "cancelled", commercialStatus: null }), makeWorkOrder());
    const pm = caller(["production_manager"]);
    await expect(pm.workOrders.startTask({ workOrderId: 101, deptId: "laminating" })).rejects.toThrow("ملغى");
    await expect(pm.workOrders.completeTask({ workOrderId: 101, deptId: "laminating" })).rejects.toThrow("ملغى");
    expect(state.writes).toEqual([]);
  });

  it("rejects cancelled and rejected commercial orders", async () => {
    for (const commercialStatus of ["cancelled", "rejected"]) {
      setup(makeOrder({ commercialStatus }), makeWorkOrder());
      await expect(
        caller(["production_manager"]).workOrders.startTask({ workOrderId: 101, deptId: "laminating" })
      ).rejects.toThrow();
      expect(state.writes).toEqual([]);
    }
  });

  it("rejects cancelled and on_hold work orders; on_hold never becomes in_progress", async () => {
    for (const status of ["cancelled", "on_hold"]) {
      setup(makeOrder(), makeWorkOrder({ status }));
      const pm = caller(["production_manager"]);
      await expect(pm.workOrders.startTask({ workOrderId: 101, deptId: "laminating" })).rejects.toThrow();
      await expect(pm.workOrders.completeTask({ workOrderId: 101, deptId: "laminating" })).rejects.toThrow();
      expect(state.writes).toEqual([]);
      expect(storedWo().status).toBe(status);
    }
  });

  it("lets a legacy order (commercialStatus NULL, not cancelled) continue an existing work order", async () => {
    setup(makeOrder({ commercialStatus: null, materialState: "not_started" }), makeWorkOrder());
    const pm = caller(["production_manager"]);
    const started = await pm.workOrders.startTask({ workOrderId: 101, deptId: "laminating" });
    expect(started.status).toBe("in_progress");
    const done = await pm.workOrders.completeTask({ workOrderId: 101, deptId: "laminating", completedQty: 10 });
    expect(done.status).toBe("completed");
    expect(storedWo().deptTasks[0].completedQty).toBe(10);
  });

  it("succeeds for an approved order with released materials", async () => {
    setup(makeOrder(), makeWorkOrder());
    const pm = caller(["production_manager"]);
    await expect(pm.workOrders.startTask({ workOrderId: 101, deptId: "laminating" })).resolves.toMatchObject({
      success: true,
    });
    expect(storedWo().status).toBe("in_progress");
  });

  it("rejects completing a task with quantity zero or below the required quantity", async () => {
    setup(makeOrder(), makeWorkOrder());
    const pm = caller(["production_manager"]);
    await expect(
      pm.workOrders.completeTask({ workOrderId: 101, deptId: "laminating", completedQty: 0 })
    ).rejects.toThrow("صفر أو أقل");
    await expect(
      pm.workOrders.completeTask({ workOrderId: 101, deptId: "laminating", completedQty: 9 })
    ).rejects.toThrow("أقل من الكمية المطلوبة");
    expect(state.writes).toEqual([]);
    expect(storedWo().deptTasks[0].status).toBe("issued");
  });

  it("defaults to the required quantity when completedQty is omitted", async () => {
    setup(makeOrder(), makeWorkOrder());
    await caller(["production_manager"]).workOrders.completeTask({ workOrderId: 101, deptId: "laminating" });
    expect(storedWo().deptTasks[0].completedQty).toBe(10);
  });

  it("falls back to totalDoors only for door units, and refuses a corrupt present quantity", async () => {
    const missing = makeTasks();
    delete missing[0].quantity;
    setup(makeOrder(), makeWorkOrder({ deptTasks: missing }));
    const pm = caller(["production_manager"]);
    await expect(
      pm.workOrders.completeTask({ workOrderId: 101, deptId: "laminating", completedQty: 9 })
    ).rejects.toThrow("أقل من الكمية المطلوبة (10)");
    await pm.workOrders.completeTask({ workOrderId: 101, deptId: "laminating", completedQty: 10 });

    const corrupt = makeTasks({ laminating: { quantity: 0 } });
    setup(makeOrder(), makeWorkOrder({ deptTasks: corrupt }));
    state.writes = [];
    await expect(
      pm.workOrders.completeTask({ workOrderId: 101, deptId: "laminating", completedQty: 5 })
    ).rejects.toThrow("كمية المهمة المطلوبة غير صالحة");
    expect(state.writes).toEqual([]);

    const foreignUnit = makeTasks({ laminating: { unit: "متر" } });
    delete foreignUnit[0].quantity;
    setup(makeOrder(), makeWorkOrder({ deptTasks: foreignUnit }));
    await expect(pm.workOrders.completeTask({ workOrderId: 101, deptId: "laminating" })).rejects.toThrow(
      "وحدة قياس المهمة غير معتمدة"
    );
    expect(state.writes).toEqual([]);
  });

  it("keeps the predecessor sequence", async () => {
    setup(makeOrder(), makeWorkOrder());
    await expect(
      caller(["production_manager"]).workOrders.startTask({ workOrderId: 101, deptId: "cutting" })
    ).rejects.toThrow("قبل اكتمال مرحلة التلبيس");
    expect(state.writes).toEqual([]);
  });

  it("locks door_orders before work_orders, after an unlocked work_orders peek", async () => {
    setup(makeOrder(), makeWorkOrder());
    const pm = caller(["production_manager"]);
    await pm.workOrders.startTask({ workOrderId: 101, deptId: "laminating" });
    expect(state.events).toEqual(["read:work_orders", "lock:door_orders", "lock:work_orders"]);

    state.events = [];
    await pm.workOrders.completeTask({ workOrderId: 101, deptId: "laminating" });
    expect(state.events).toEqual(["read:work_orders", "lock:door_orders", "lock:work_orders"]);
  });

  it("re-verifies the work order/order link under both locks", async () => {
    setup(makeOrder(), makeWorkOrder());
    // Another order exists; the work order is re-pointed right after the unlocked peek.
    state.doorOrders = [makeOrder(), makeOrder({ id: 502 })];
    state.afterPeek = () => {
      storedWo().orderId = 502;
    };
    await expect(
      caller(["production_manager"]).workOrders.startTask({ workOrderId: 101, deptId: "laminating" })
    ).rejects.toThrow("تغير ارتباط أمر التشغيل");
    expect(state.writes).toEqual([]);
  });
});

// ── floorQueue ─────────────────────────────────────────────────────────

describe("production gate: floorQueue", () => {
  it("flags unreleased materials and on_hold as executionBlocked with a reason, and disables actions", async () => {
    state.doorOrders = [
      makeOrder({ id: 501, materialState: "fully_reserved" }),
      makeOrder({ id: 502 }),
      makeOrder({ id: 503, commercialStatus: null, materialState: "not_started" }),
      makeOrder({ id: 504, status: "cancelled", commercialStatus: null }),
      makeOrder({ id: 505, commercialStatus: "rejected" }),
    ];
    state.workOrders = [
      makeWorkOrder({ id: 1, orderId: 501, woNumber: "A" }),
      makeWorkOrder({ id: 2, orderId: 502, woNumber: "B", status: "on_hold" }),
      makeWorkOrder({ id: 3, orderId: 503, woNumber: "C" }),
      makeWorkOrder({ id: 4, orderId: 502, woNumber: "D", status: "cancelled" }),
      makeWorkOrder({ id: 5, orderId: 504, woNumber: "E" }),
      makeWorkOrder({ id: 6, orderId: 505, woNumber: "F" }),
      makeWorkOrder({ id: 7, orderId: 502, woNumber: "G" }),
    ];
    const res = await caller(["production_manager"]).workOrders.floorQueue();
    const byId = new Map(res.orders.map((o) => [o.id, o]));

    expect(byId.has(4)).toBe(false); // cancelled work order
    expect(byId.has(5)).toBe(false); // cancelled legacy order
    expect(byId.has(6)).toBe(false); // rejected order

    expect(byId.get(1)?.executionBlocked).toBe(true);
    expect(byId.get(1)?.executionBlockedReason).toContain("لم يتم صرف المواد");
    expect(byId.get(1)?.tasks.every((t) => t.canAct === false)).toBe(true);

    expect(byId.get(2)?.executionBlocked).toBe(true);
    expect(byId.get(2)?.executionBlockedReason).toContain("موقوف");
    expect(byId.get(2)?.tasks.every((t) => t.canAct === false)).toBe(true);

    expect(byId.get(3)?.executionBlocked).toBe(false);
    expect(byId.get(3)?.executionBlockedReason).toBeNull();
    expect(byId.get(3)?.tasks.some((t) => t.canAct)).toBe(true);

    expect(byId.get(7)?.executionBlocked).toBe(false);
  });
});

// ── recordFinalInspection / deskQueue ──────────────────────────────────

describe("production gate: final inspection", () => {
  const readyWo = () => makeWorkOrder({ status: "completed", progressPercent: 100, deptTasks: allCompleted() });

  it("rejects pass and fail when only 4 of 5 tasks are completed", async () => {
    const tasks = allCompleted();
    tasks[4] = { ...tasks[4], status: "in_progress", completedQty: 0 };
    setup(makeOrder(), makeWorkOrder({ status: "in_progress", progressPercent: 80, deptTasks: tasks }));
    const pm = caller(["production_manager"]);
    await expect(pm.qc.recordFinalInspection({ workOrderId: 101, result: "pass" })).rejects.toThrow(
      "لم يصل إلى مرحلة الفحص النهائي بعد"
    );
    await expect(
      pm.qc.recordFinalInspection({
        workOrderId: 101,
        result: "fail",
        defects: [{ responsibleTeam: "packing", defectType: "خدش", defectDescription: "خدش" }],
      })
    ).rejects.toThrow("لم يصل إلى مرحلة الفحص النهائي بعد");
    expect(state.writes).toEqual([]);
    expect(state.qcInspections).toHaveLength(0);
  });

  it("rejects when packing is in_progress, even at 75% or above", async () => {
    const tasks = allCompleted();
    tasks[4] = { ...tasks[4], status: "in_progress", completedQty: 0 };
    setup(makeOrder(), makeWorkOrder({ status: "in_progress", progressPercent: 90, deptTasks: tasks }));
    await expect(
      caller(["production_manager"]).qc.recordFinalInspection({ workOrderId: 101, result: "pass" })
    ).rejects.toThrow("المهمة packing لم تكتمل");
    expect(state.writes).toEqual([]);
  });

  it("rejects a completed work order whose task quantities are missing or short", async () => {
    const short = allCompleted();
    short[2] = { ...short[2], completedQty: 7 };
    setup(makeOrder(), makeWorkOrder({ status: "completed", progressPercent: 100, deptTasks: short }));
    await expect(
      caller(["production_manager"]).qc.recordFinalInspection({ workOrderId: 101, result: "pass" })
    ).rejects.toThrow("لا تطابق المطلوب");

    const missing = allCompleted();
    delete missing[1].completedQty;
    setup(makeOrder(), makeWorkOrder({ status: "completed", progressPercent: 100, deptTasks: missing }));
    await expect(
      caller(["production_manager"]).qc.recordFinalInspection({ workOrderId: 101, result: "pass" })
    ).rejects.toThrow("لا تطابق المطلوب");
    expect(state.writes).toEqual([]);
  });

  it("rejects inspection when materials are unreleased, the order is cancelled, or the work order is held/cancelled", async () => {
    const cases: Array<[DoorOrderRow, WorkOrderRow]> = [
      [makeOrder({ materialState: "fully_reserved" }), readyWo()],
      [makeOrder({ status: "cancelled", commercialStatus: null }), readyWo()],
      [makeOrder(), { ...readyWo(), status: "on_hold" }],
      [makeOrder(), { ...readyWo(), status: "cancelled" }],
    ];
    for (const [order, wo] of cases) {
      setup(order, wo);
      await expect(
        caller(["production_manager"]).qc.recordFinalInspection({ workOrderId: 101, result: "pass" })
      ).rejects.toThrow();
      expect(state.writes).toEqual([]);
    }
  });

  it("accepts the inspection when all tasks and quantities are complete, locking DO then WO", async () => {
    setup(makeOrder(), readyWo());
    const res = await caller(["production_manager"]).qc.recordFinalInspection({
      workOrderId: 101,
      result: "pass",
      notes: "مطابق",
    });
    expect(res.qcStatus).toBe("passed");
    expect(state.writes).toEqual(["insert:qc_inspections"]);
    const locks = state.events.filter((e) => e.startsWith("lock:"));
    expect(locks).toEqual(["lock:door_orders", "lock:work_orders"]);
    expect(state.events.indexOf("read:work_orders")).toBeLessThan(state.events.indexOf("lock:door_orders"));
  });

  it("accepts a legacy order (commercialStatus NULL) that is fully completed", async () => {
    setup(makeOrder({ commercialStatus: null, materialState: "not_started" }), readyWo());
    await expect(
      caller(["production_manager"]).qc.recordFinalInspection({ workOrderId: 101, result: "pass" })
    ).resolves.toMatchObject({ qcStatus: "passed" });
  });

  it("deskQueue reflects real readiness and never lists cancelled work orders", async () => {
    const fourOfFive = allCompleted();
    fourOfFive[4] = { ...fourOfFive[4], status: "in_progress", completedQty: 0 };
    state.doorOrders = [
      makeOrder({ id: 501 }),
      makeOrder({ id: 502 }),
      makeOrder({ id: 503, materialState: "fully_reserved" }),
      makeOrder({ id: 504, status: "cancelled", commercialStatus: null }),
      makeOrder({ id: 505 }),
    ];
    state.workOrders = [
      { ...readyWo(), id: 1, orderId: 501, woNumber: "READY" },
      { ...makeWorkOrder({ deptTasks: fourOfFive, status: "in_progress", progressPercent: 90 }), id: 2, orderId: 502, woNumber: "PACKING" },
      { ...readyWo(), id: 3, orderId: 503, woNumber: "NOMAT" },
      { ...readyWo(), id: 4, orderId: 504, woNumber: "CANCELLED_ORDER" },
      { ...readyWo(), id: 5, orderId: 505, woNumber: "WOCANCELLED", status: "cancelled" },
      { ...readyWo(), id: 6, orderId: 505, woNumber: "HELD", status: "on_hold" },
    ];
    const { queue } = await caller(["production_manager"]).qc.deskQueue();
    const byId = new Map(queue.map((w) => [w.id, w]));

    expect(byId.has(5)).toBe(false);
    expect(byId.get(1)).toMatchObject({ isStageReady: true, qcStatus: "pending", inspectionBlockers: [] });
    for (const id of [2, 3, 4, 6]) {
      expect(byId.get(id)?.isStageReady).toBe(false);
      expect(byId.get(id)?.qcStatus).toBe("not_ready");
      expect(byId.get(id)?.inspectionBlockers.length).toBeGreaterThan(0);
    }
  });
});

// ── Review round: required stages, duplicates, exact quantities ────────

describe("production gate: required stages and exact quantities", () => {
  const completedWo = (deptTasks: Task[], patch: Partial<WorkOrderRow> = {}) =>
    makeWorkOrder({ status: "completed", progressPercent: 100, deptTasks, ...patch });
  const legacyTasks = (qty = 10): Task[] =>
    [
      ["door_line", "باب"],
      ["frame_line", "طقم"],
      ["accessories", "طقم"],
      ["qc", "طقم"],
    ].map(([deptId, unit]) => ({ deptId, unit, status: "completed", quantity: qty, completedQty: qty }));
  const inspect = () =>
    caller(["production_manager"]).qc.recordFinalInspection({ workOrderId: 101, result: "pass" });

  it("keeps the local stage map in sync with mapDeptToTeam", () => {
    for (const [deptId, stage] of Object.entries(STAGE_OF_DEPT)) {
      expect(mapDeptToTeam(deptId)).toBe(stage);
    }
  });

  it("rejects the inspection when the packing task is missing", async () => {
    const withoutPacking = allCompleted().filter((t) => t.deptId !== "packing");
    setup(makeOrder(), completedWo(withoutPacking));
    await expect(inspect()).rejects.toThrow("مهمة التغليف مفقودة");

    const onlyOne = [allCompleted()[0]];
    setup(makeOrder(), completedWo(onlyOne));
    await expect(inspect()).rejects.toThrow("مهمة التغليف مفقودة");
    expect(state.writes).toEqual([]);
  });

  it("rejects the inspection when a required production stage was deleted", async () => {
    for (const removed of ["cutting", "laminating", "auto_line", "frame_architrave"]) {
      setup(makeOrder(), completedWo(allCompleted().filter((t) => t.deptId !== removed)));
      await expect(inspect()).rejects.toThrow(`مرحلة ${removed} المطلوبة مفقودة`);
    }
    expect(state.writes).toEqual([]);
  });

  it("rejects duplicated task ids and a stage defined twice (packing + qc)", async () => {
    const duplicated = [...allCompleted(), { ...allCompleted()[0] }];
    setup(makeOrder(), completedWo(duplicated));
    await expect(inspect()).rejects.toThrow("مكررة في أمر التشغيل");

    const doubleStage: Task[] = [
      ...allCompleted(),
      { deptId: "qc", unit: "طقم", status: "completed", quantity: 10, completedQty: 10 },
    ];
    setup(makeOrder(), completedWo(doubleStage));
    await expect(inspect()).rejects.toThrow("معرّفة بأكثر من مهمة");
    expect(state.writes).toEqual([]);
  });

  it("still accepts a legitimate legacy work order (door_line/frame_line/accessories/qc, no cutting)", async () => {
    setup(makeOrder({ commercialStatus: null, materialState: "not_started" }), completedWo(legacyTasks()));
    await expect(inspect()).resolves.toMatchObject({ qcStatus: "passed" });
  });

  it("rejects a legacy work order missing its qc or frame stage", async () => {
    setup(makeOrder({ commercialStatus: null }), completedWo(legacyTasks().filter((t) => t.deptId !== "qc")));
    await expect(inspect()).rejects.toThrow("مهمة التغليف مفقودة");
    setup(makeOrder({ commercialStatus: null }), completedWo(legacyTasks().filter((t) => t.deptId !== "frame_line")));
    await expect(inspect()).rejects.toThrow("مرحلة frame_architrave المطلوبة مفقودة");
    expect(state.writes).toEqual([]);
  });

  it("rejects completing 11 of 10, and accepts exactly 10 of 10", async () => {
    setup(makeOrder(), makeWorkOrder());
    const pm = caller(["production_manager"]);
    await expect(
      pm.workOrders.completeTask({ workOrderId: 101, deptId: "laminating", completedQty: 11 })
    ).rejects.toThrow("أكبر من الكمية المطلوبة (10)");
    expect(state.writes).toEqual([]);
    expect(storedWo().deptTasks[0].status).toBe("issued");

    await pm.workOrders.completeTask({ workOrderId: 101, deptId: "laminating", completedQty: 10 });
    expect(storedWo().deptTasks[0].completedQty).toBe(10);
  });

  it("rejects the inspection when a task recorded 11 of 10, and accepts the exact match", async () => {
    const over = allCompleted();
    over[3] = { ...over[3], completedQty: 11 };
    setup(makeOrder(), completedWo(over));
    await expect(inspect()).rejects.toThrow("الكمية المنجزة (11) لا تطابق المطلوب (10)");
    expect(state.writes).toEqual([]);

    setup(makeOrder(), completedWo(allCompleted()));
    await expect(inspect()).resolves.toMatchObject({ qcStatus: "passed" });
  });

  it("refuses a task quantity lowered below the work order door count (completeTask and QC)", async () => {
    const lowered = makeTasks({ laminating: { quantity: 5 } });
    setup(makeOrder(), makeWorkOrder({ deptTasks: lowered }));
    await expect(
      caller(["production_manager"]).workOrders.completeTask({
        workOrderId: 101,
        deptId: "laminating",
        completedQty: 5,
      })
    ).rejects.toThrow("لا تطابق عدد أبواب أمر التشغيل (10)");
    expect(state.writes).toEqual([]);

    const loweredDone = allCompleted();
    loweredDone[0] = { ...loweredDone[0], quantity: 5, completedQty: 5 };
    setup(makeOrder(), completedWo(loweredDone));
    await expect(inspect()).rejects.toThrow("لا تطابق عدد أبواب أمر التشغيل (10)");
    expect(state.writes).toEqual([]);
  });

  it("deskQueue does not report a work order without packing as ready", async () => {
    setup(makeOrder(), completedWo(allCompleted().filter((t) => t.deptId !== "packing")));
    const { queue } = await caller(["production_manager"]).qc.deskQueue();
    expect(queue[0].isStageReady).toBe(false);
    expect(queue[0].qcStatus).toBe("not_ready");
    expect(queue[0].inspectionBlockers.join(" ")).toContain("مهمة التغليف مفقودة");
  });

  it("rejects a modern approved order whose work order only has the four legacy stage ids", async () => {
    setup(makeOrder({ commercialStatus: "approved", materialState: "released" }), completedWo(legacyTasks()));
    await expect(inspect()).rejects.toThrow("مرحلة cutting المطلوبة مفقودة");
    await expect(
      caller(["production_manager"]).qc.recordFinalInspection({
        workOrderId: 101,
        result: "fail",
        defects: [{ responsibleTeam: "packing", defectType: "خدش", defectDescription: "خدش" }],
      })
    ).rejects.toThrow("مرحلة cutting المطلوبة مفقودة");
    expect(state.writes).toEqual([]);
    expect(state.qcInspections).toHaveLength(0);
  });

  it("accepts a modern order that carries all five stages", async () => {
    setup(makeOrder(), completedWo(allCompleted()));
    await expect(inspect()).resolves.toMatchObject({ qcStatus: "passed" });
  });

  it("still accepts a legitimate legacy order (commercialStatus NULL) with the four legacy stages", async () => {
    setup(makeOrder({ commercialStatus: null, materialState: "not_started" }), completedWo(legacyTasks()));
    await expect(inspect()).resolves.toMatchObject({ qcStatus: "passed" });
    expect(state.writes).toEqual(["insert:qc_inspections"]);
  });

  it("deskQueue does not list a modern order with four legacy stages as ready, but keeps the legacy order ready", async () => {
    state.doorOrders = [
      makeOrder({ id: 501 }),
      makeOrder({ id: 502, commercialStatus: null, materialState: "not_started" }),
    ];
    state.workOrders = [
      { ...completedWo(legacyTasks()), id: 1, orderId: 501, woNumber: "MODERN-LEGACY-IDS" },
      { ...completedWo(legacyTasks()), id: 2, orderId: 502, woNumber: "LEGACY" },
    ];
    const { queue } = await caller(["production_manager"]).qc.deskQueue();
    const byId = new Map(queue.map((w) => [w.id, w]));
    expect(byId.get(1)).toMatchObject({ isStageReady: false, qcStatus: "not_ready" });
    expect(byId.get(1)?.inspectionBlockers.join(" ")).toContain("cutting");
    expect(byId.get(2)).toMatchObject({ isStageReady: true, qcStatus: "pending", inspectionBlockers: [] });
  });
});
