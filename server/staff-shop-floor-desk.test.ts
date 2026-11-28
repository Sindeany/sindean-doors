/**
 * Tests for Shop Floor Desk, 5 Factory Production Teams alignment,
 * server-enforced operational sequence, and autoDistribute.
 */
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { resetTestFactorySettings, setTestFactorySettings } from "./test-support/strict-factory-settings.js";
import {
  FACTORY_TEAMS,
  mapDeptToTeam,
  computeDependencyReadiness,
  shopFloorDisabledReason,
  shopFloorReadinessDisplay,
  canAccessShopFloor,
  shopFloorAccess,
  canActOnTeam,
  autoDistribute,
  completeTaskInput,
  formatTaskCompletedAt,
  type FactoryTeamId,
} from "../client/src/lib/shopFloor.js";
import { evaluatePredecessors } from "./workOrders.router.js";
import type { StaffIdentity, StaffRole } from "./staff-sessions.js";

// ── In-Memory Mock Store for Work Orders ─────────────────────────
type MockWorkOrder = {
  id: number;
  orderId: number;
  woNumber: string;
  poNumber: string;
  distributorName: string;
  distributorPhone?: string;
  priority: string;
  status: string;
  progressPercent: number;
  totalDoors: number;
  startDate: string;
  dueDate: string;
  deptTasks: Array<{
    deptId: string;
    quantity?: number;
    unit?: string;
    specs?: string;
    assignedTo?: string;
    startDate?: string;
    dueDate?: string;
    status: string;
    completedQty?: number;
    notes?: string;
    completedAt?: number;
  }>;
  createdAt: number;
  updatedAt: number;
};

type MockDoorOrder = {
  id: number;
  status: string;
  commercialStatus: string | null;
  materialState: string;
};

type MockRegisteredDoor = {
  id: number;
  orderId: number;
  doorNumber: number;
  doorCode: string;
  width: number;
  height: number;
  doorColor: string | null;
  direction: string | null;
};

const mockStore = {
  workOrders: [] as MockWorkOrder[],
  doorOrders: [] as MockDoorOrder[],
  orderDoors: [] as MockRegisteredDoor[],
  audits: [] as Array<Record<string, unknown>>,
};

const { validateStaffSession } = vi.hoisted(() => ({
  validateStaffSession: vi.fn(),
}));

vi.mock("./staff-sessions.js", async () => {
  const actual = await vi.importActual<typeof import("./staff-sessions.js")>("./staff-sessions.js");
  return { ...actual, validateStaffSession };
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

vi.mock("./factory-settings.js", () => import("./test-support/strict-factory-settings.js"));
vi.mock("./db.js", async () => {
  const schema = await import("../drizzle/schema.js");
  return {
    schema,
    pool: {},
    db: {
      async transaction(work: (tx: unknown) => Promise<unknown>) {
        const tx = {
          select() {
            return {
              from(table: unknown) {
                return {
                  where(cond: unknown) {
                    const rows = async () => {
                      const ids = boundNumbers(cond);
                      const source: Array<{ id: number }> =
                        table === schema.doorOrders ? mockStore.doorOrders : mockStore.workOrders;
                      return source
                        .filter((r) => r.id === ids[0])
                        .map((r) => JSON.parse(JSON.stringify(r)));
                    };
                    return {
                      limit: rows,
                      for() {
                        return { limit: rows };
                      },
                    };
                  },
                };
              },
            };
          },
          update() {
            return {
              set(values: Record<string, unknown>) {
                return {
                  async where(cond: unknown) {
                    const ids = boundNumbers(cond);
                    const targetId = ids.length > 0 ? ids[0] : mockStore.workOrders[0]?.id;
                    const target = mockStore.workOrders.find((w) => w.id === targetId);
                    if (target) {
                      Object.assign(target, values);
                    }
                    return [{ affectedRows: 1 }];
                  },
                };
              },
            };
          },
          insert() {
            return {
              async values(values: Record<string, unknown>) {
                mockStore.audits.push(values);
              },
            };
          },
        };
        return await work(tx);
      },
      query: {
        doorOrders: {
          findMany: vi.fn(async ({ where }: { where?: unknown } = {}) => {
            const ids = boundNumbers(where);
            return mockStore.doorOrders
              .filter((o) => ids.includes(o.id))
              .map((o) => JSON.parse(JSON.stringify(o)));
          }),
        },
        orderDoors: {
          findMany: vi.fn(async ({ where }: { where?: unknown } = {}) => {
            const ids = boundNumbers(where);
            return mockStore.orderDoors
              .filter((door) => ids.length === 0 || ids.includes(door.orderId))
              .map((door) => JSON.parse(JSON.stringify(door)));
          }),
        },
        workOrders: {
          findMany: vi.fn(async ({ where, limit }: { where?: unknown; limit?: number } = {}) => {
            let result = [...mockStore.workOrders];
            const ids = boundNumbers(where);
            if (ids.length > 0) {
              const targetId = ids[0];
              result = result.filter((w) => w.id === targetId);
            } else {
              result = result.filter((w) => w.status !== "cancelled");
            }
            if (limit && limit > 0) {
              result = result.slice(0, limit);
            }
            return result.map((w) => JSON.parse(JSON.stringify(w)));
          }),
        },
      },
      update: vi.fn(() => ({
        set: vi.fn((values: Record<string, unknown>) => ({
          where: vi.fn(async (cond: unknown) => {
            const ids = boundNumbers(cond);
            const targetId = ids.length > 0 ? ids[0] : mockStore.workOrders[0]?.id;
            const target = mockStore.workOrders.find((w) => w.id === targetId);
            if (target) {
              Object.assign(target, values);
            }
            return [{ affectedRows: 1 }];
          }),
        })),
      })),
    },
  };
});

import { appRouter } from "./routers.js";

function makeStaff(roles: StaffRole[], userId = 10, name = "عامل الإنتاج"): StaffIdentity {
  return {
    userId,
    sessionId: 1,
    name,
    loginName: "factory-worker",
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
  mockStore.orderDoors = [];
  mockStore.audits = [];
  mockStore.doorOrders = [
    // 501: modern commercial order, approved with released materials.
    { id: 501, status: "in_production", commercialStatus: "approved", materialState: "released" },
    // 502: legacy order (commercialStatus NULL), not cancelled.
    { id: 502, status: "in_production", commercialStatus: null, materialState: "not_started" },
  ];
  mockStore.workOrders = [
    {
      id: 101,
      orderId: 501,
      woNumber: "WO-2026-001",
      poNumber: "PO-501",
      distributorName: "مؤسسة الأبواب الراقية",
      distributorPhone: "0500000001",
      priority: "high",
      status: "issued",
      progressPercent: 0,
      totalDoors: 10,
      startDate: "2026-11-01",
      dueDate: "2026-11-05",
      deptTasks: [
        {
          deptId: "laminating",
          quantity: 10,
          unit: "باب",
          specs: "سنديان طبيعي غامق",
          status: "issued",
          completedQty: 0,
          notes: "فيلم كوري ممتاز",
        },
        {
          deptId: "cutting",
          quantity: 10,
          unit: "باب",
          specs: "215x90 صافي",
          status: "issued",
          completedQty: 0,
          notes: "",
        },
        {
          deptId: "auto_line",
          quantity: 10,
          unit: "باب",
          specs: "قفل مغناطيسي + شريط ABS 2mm",
          status: "issued",
          completedQty: 0,
          notes: "",
        },
        {
          deptId: "frame_architrave",
          quantity: 10,
          unit: "طقم",
          specs: "حلق WPC مقاس 15 سم + برواز 7 سم",
          status: "issued",
          completedQty: 0,
          notes: "",
        },
        {
          deptId: "packing",
          quantity: 10,
          unit: "طقم",
          specs: "كرتون مقوى + فقاعات + فحص مدير الإنتاج",
          status: "issued",
          completedQty: 0,
          notes: "",
        },
      ],
      createdAt: 1792900000000,
      updatedAt: 1792900000000,
    },
    {
      id: 102,
      orderId: 502,
      woNumber: "WO-2026-002-LEGACY",
      poNumber: "PO-502",
      distributorName: "شركة البناء الحديث",
      distributorPhone: "0500000002",
      priority: "medium",
      status: "issued",
      progressPercent: 0,
      totalDoors: 5,
      startDate: "2026-11-02",
      dueDate: "2026-11-08",
      deptTasks: [
        {
          deptId: "door_line",
          quantity: 5,
          unit: "باب",
          specs: "درفة جاهزة",
          status: "issued",
          completedQty: 0,
        },
        {
          deptId: "frame_line",
          quantity: 5,
          unit: "طقم",
          specs: "إطارات خشبية",
          status: "issued",
          completedQty: 0,
        },
        {
          deptId: "accessories",
          quantity: 5,
          unit: "طقم",
          specs: "مفصلات ومقابض",
          status: "issued",
          completedQty: 0,
        },
        {
          deptId: "qc",
          quantity: 5,
          unit: "طقم",
          specs: "فحص جودة وتغليف",
          status: "issued",
          completedQty: 0,
        },
      ],
      createdAt: 1792901000000,
      updatedAt: 1792901000000,
    },
  ];
});

// ============================================================
// 1. autoDistribute: 5 Independent Approved Factory Teams
// ============================================================
describe("Work Order Auto Distribute (5 Approved Teams)", () => {
  it("creates exactly 5 tasks for the 5 approved teams", () => {
    const tasks = autoDistribute(
      [
        {
          quantity: 12,
          doorColor: "أبيض ناصع",
          frameColor: "أبيض ناصع",
          edgeType: "film",
          lockType: "مغناطيسي",
          hingeType: "مخفية",
          frameType: "WPC 15cm",
        },
      ],
      "2026-11-10",
      "2026-11-20"
    );

    expect(tasks).toHaveLength(5);
    const deptIds = tasks.map((t) => t.deptId);
    expect(deptIds).toEqual([
      "laminating",
      "cutting",
      "auto_line",
      "frame_architrave",
      "packing",
    ]);

    // Check quantities
    expect(tasks[0].quantity).toBe(12);
    expect(tasks[0].unit).toBe("باب");
    expect(tasks[1].quantity).toBe(12);
    expect(tasks[2].quantity).toBe(12);
    expect(tasks[3].quantity).toBe(12);
    expect(tasks[3].unit).toBe("طقم");
    expect(tasks[4].quantity).toBe(12);
    expect(tasks[4].unit).toBe("طقم");
  });

  it("reflects true operational sequence and timeline in autoDistribute", () => {
    const tasks = autoDistribute(
      [
        {
          quantity: 10,
          doorColor: "سنديان طبيعي",
          frameColor: "سنديان طبيعي",
        },
      ],
      "2026-11-01",
      "2026-11-15"
    );

    const [lam, cut, auto, frame, pack] = tasks;

    // Laminating starts at day 0
    expect(lam.startDate).toBe("2026-11-01");

    // Cutting starts when laminating ends
    expect(cut.startDate).toBe(lam.dueDate);

    // Auto line starts when cutting ends
    expect(auto.startDate).toBe(cut.dueDate);

    // Frame & Architrave runs in parallel from day 0
    expect(frame.startDate).toBe("2026-11-01");

    // Packing finishes on the final due date
    expect(pack.dueDate).toBe("2026-11-15");

    expect(cut.specs).toContain("ملصق القص المؤقت");
    expect(cut.specs).not.toMatch(/\(R\d+\)/);

    // Auto line specs mention ABS
    expect(auto.specs).toContain("ABS");
  });
});

// ============================================================
// 2. Domain Mapping & Legacy Backward Compatibility
// ============================================================
describe("Shop Floor Domain Mapping (mapDeptToTeam)", () => {
  it("maps the 5 approved factory teams to themselves", () => {
    expect(mapDeptToTeam("laminating")).toBe("laminating");
    expect(mapDeptToTeam("cutting")).toBe("cutting");
    expect(mapDeptToTeam("auto_line")).toBe("auto_line");
    expect(mapDeptToTeam("frame_architrave")).toBe("frame_architrave");
    expect(mapDeptToTeam("packing")).toBe("packing");
  });

  it("transparently maps legacy departments to corresponding factory teams", () => {
    expect(mapDeptToTeam("door_line")).toBe("laminating");
    expect(mapDeptToTeam("frame_line")).toBe("frame_architrave");
    expect(mapDeptToTeam("accessories")).toBe("auto_line");
    expect(mapDeptToTeam("qc")).toBe("packing");
  });

  it("has exactly 5 official factory teams defined with valid metadata", () => {
    expect(FACTORY_TEAMS).toHaveLength(5);
    const teamIds = FACTORY_TEAMS.map((t) => t.id);
    expect(teamIds).toEqual(["laminating", "cutting", "auto_line", "frame_architrave", "packing"]);
  });
});

// ============================================================
// 3. Server Predecessor Evaluation (evaluatePredecessors)
// ============================================================
describe("Server Predecessor Evaluation (evaluatePredecessors)", () => {
  it("cutting is blocked until laminating is completed", () => {
    const uncompleted = evaluatePredecessors("cutting", [
      { deptId: "laminating", status: "in_progress" },
      { deptId: "cutting", status: "issued" },
    ]);
    expect(uncompleted.ok).toBe(false);
    expect(uncompleted.reason).toContain("قبل اكتمال مرحلة التلبيس");

    const completed = evaluatePredecessors("cutting", [
      { deptId: "laminating", status: "completed" },
      { deptId: "cutting", status: "issued" },
    ]);
    expect(completed.ok).toBe(true);
  });

  it("auto_line is blocked until cutting is completed", () => {
    const uncompleted = evaluatePredecessors("auto_line", [
      { deptId: "cutting", status: "issued" },
      { deptId: "auto_line", status: "issued" },
    ]);
    expect(uncompleted.ok).toBe(false);
    expect(uncompleted.reason).toContain("قبل اكتمال مرحلة القص");

    const completed = evaluatePredecessors("auto_line", [
      { deptId: "cutting", status: "completed" },
      { deptId: "auto_line", status: "issued" },
    ]);
    expect(completed.ok).toBe(true);
  });

  it("frame_architrave is an independent parallel path and never blocked by door leaf stages", () => {
    const res = evaluatePredecessors("frame_architrave", [
      { deptId: "laminating", status: "issued" },
      { deptId: "frame_architrave", status: "issued" },
    ]);
    expect(res.ok).toBe(true);
  });

  it("packing is blocked until both auto_line AND frame_architrave are completed", () => {
    const blockedBoth = evaluatePredecessors("packing", [
      { deptId: "auto_line", status: "in_progress" },
      { deptId: "frame_architrave", status: "in_progress" },
      { deptId: "packing", status: "issued" },
    ]);
    expect(blockedBoth.ok).toBe(false);
    expect(blockedBoth.reason).toContain("قبل اكتمال مساري الخط الآلي والحلق والبرواز");

    const blockedFrameOnly = evaluatePredecessors("packing", [
      { deptId: "auto_line", status: "completed" },
      { deptId: "frame_architrave", status: "in_progress" },
      { deptId: "packing", status: "issued" },
    ]);
    expect(blockedFrameOnly.ok).toBe(false);
    expect(blockedFrameOnly.reason).toContain("قبل اكتمال مسار الحلق والبرواز");

    const allReady = evaluatePredecessors("packing", [
      { deptId: "auto_line", status: "completed" },
      { deptId: "frame_architrave", status: "completed" },
      { deptId: "packing", status: "issued" },
    ]);
    expect(allReady.ok).toBe(true);
  });
});

// ============================================================
// 4. UI & Staff Role Access Guards
// ============================================================
describe("Shop Floor Role Access Guards", () => {
  it("allows all 5 production teams, production manager, and admin", () => {
    expect(canAccessShopFloor(["admin"])).toBe(true);
    expect(canAccessShopFloor(["production_manager"])).toBe(true);
    expect(canAccessShopFloor(["laminating"])).toBe(true);
    expect(canAccessShopFloor(["cutting"])).toBe(true);
    expect(canAccessShopFloor(["auto_line"])).toBe(true);
    expect(canAccessShopFloor(["frame_architrave"])).toBe(true);
    expect(canAccessShopFloor(["packing"])).toBe(true);
  });

  it("forbids non-production staff from opening the shop floor desk", () => {
    expect(canAccessShopFloor(["stock_manager"])).toBe(false);
    expect(canAccessShopFloor(["sales_person"])).toBe(false);
    expect(canAccessShopFloor(["accounting"])).toBe(false);
    expect(canAccessShopFloor(null)).toBe(false);
    expect(canAccessShopFloor(undefined)).toBe(false);
  });

  it("returns proper shopFloorAccess state", () => {
    expect(shopFloorAccess(null, "pending")).toBe("loading");
    expect(shopFloorAccess(null, "error")).toBe("needs_staff_identity");
    expect(shopFloorAccess(makeStaff(["stock_manager"]), "success")).toBe("forbidden");
    expect(shopFloorAccess(makeStaff(["laminating"]), "success")).toBe("allowed");
  });

  it("strictly restricts task actions to worker's specific team (canActOnTeam)", () => {
    expect(canActOnTeam(["admin"], "laminating")).toBe(true);
    expect(canActOnTeam(["production_manager"], "packing")).toBe(true);

    expect(canActOnTeam(["laminating"], "laminating")).toBe(true);
    expect(canActOnTeam(["laminating"], "door_line")).toBe(true);
    expect(canActOnTeam(["laminating"], "cutting")).toBe(false);
    expect(canActOnTeam(["laminating"], "packing")).toBe(false);

    expect(canActOnTeam(["cutting"], "cutting")).toBe(true);
    expect(canActOnTeam(["cutting"], "auto_line")).toBe(false);

    expect(canActOnTeam(["packing"], "packing")).toBe(true);
    expect(canActOnTeam(["packing"], "qc")).toBe(true);
    expect(canActOnTeam(["packing"], "frame_architrave")).toBe(false);
  });
});

// ============================================================
// 5. tRPC Router Procedures & Server Enforcement
// ============================================================
describe("WorkOrders tRPC Shop Floor Procedures", () => {
  it("rejects unauthorized staff from accessing floorQueue", async () => {
    const unauthCaller = caller(makeStaff(["stock_manager"]));
    await expect(unauthCaller.workOrders.floorQueue()).rejects.toThrow("ليست لديك صلاحية هذا الإجراء");
  });

  it("allows production team worker to fetch floorQueue with mapped teams and permission flags", async () => {
    const laminatingCaller = caller(makeStaff(["laminating"]));
    const res = await laminatingCaller.workOrders.floorQueue({ teamId: "all" });

    expect(res.orders.length).toBeGreaterThan(0);
    const wo1 = res.orders.find((o) => o.id === 101);
    expect(wo1).toBeDefined();

    const lamTask = wo1?.tasks.find((t) => t.teamId === "laminating");
    expect(lamTask).toBeDefined();
    expect(lamTask?.canAct).toBe(true);

    const cutTask = wo1?.tasks.find((t) => t.teamId === "cutting");
    expect(cutTask).toBeDefined();
    expect(cutTask?.canAct).toBe(false);
  });

  it("server enforces predecessor sequence: cutting cannot start before laminating completes", async () => {
    const supervisor = caller(makeStaff(["production_manager"]));

    // Laminating is still 'issued' on order 101
    await expect(
      supervisor.workOrders.startTask({
        workOrderId: 101,
        deptId: "cutting",
      })
    ).rejects.toThrow("قبل اكتمال مرحلة التلبيس");
  });

  it("server allows independent parallel track: frame_architrave starts without waiting for laminating", async () => {
    const frameCaller = caller(makeStaff(["frame_architrave"]));
    const result = await frameCaller.workOrders.startTask({
      workOrderId: 101,
      deptId: "frame_architrave",
    });

    expect(result.success).toBe(true);
    expect(result.status).toBe("in_progress");

    const updated = mockStore.workOrders.find((w) => w.id === 101);
    const task = updated?.deptTasks.find((t) => t.deptId === "frame_architrave");
    expect(task?.status).toBe("in_progress");
  });

  it("server enforces valid task transitions: cannot restart an already completed task", async () => {
    const supervisor = caller(makeStaff(["production_manager"]));

    // Complete laminating
    await supervisor.workOrders.completeTask({
      workOrderId: 101,
      deptId: "laminating",
      completedQty: 10,
    });

    // Attempt to start laminating again
    await expect(
      supervisor.workOrders.startTask({
        workOrderId: 101,
        deptId: "laminating",
      })
    ).rejects.toThrow("المهمة مكتملة بالفعل ولا يمكن بدء العمل عليها مجدداً");

    // Attempt to complete laminating again
    await expect(
      supervisor.workOrders.completeTask({
        workOrderId: 101,
        deptId: "laminating",
      })
    ).rejects.toThrow("المهمة مكتملة بالفعل");
  });

  it("startTask: allows worker of that team to start task and advances WO status to in_progress", async () => {
    const laminatingCaller = caller(makeStaff(["laminating"]));
    const result = await laminatingCaller.workOrders.startTask({
      workOrderId: 101,
      deptId: "laminating",
    });

    expect(result.success).toBe(true);
    expect(result.status).toBe("in_progress");

    const updated = mockStore.workOrders.find((w) => w.id === 101);
    expect(updated?.status).toBe("in_progress");
    const task = updated?.deptTasks.find((t) => t.deptId === "laminating");
    expect(task?.status).toBe("in_progress");
  });

  it("startTask: forbids worker from starting a task belonging to another team", async () => {
    const laminatingCaller = caller(makeStaff(["laminating"]));
    await expect(
      laminatingCaller.workOrders.startTask({
        workOrderId: 101,
        deptId: "cutting",
      })
    ).rejects.toThrow("ليست لديك صلاحية بدء مهام هذا الفريق");
  });

  it("completeTask: marks entire work order as completed when all tasks finish, preserving QC decoupling", async () => {
    const supervisor = caller(makeStaff(["production_manager"]));

    // Complete all 5 tasks following valid sequential order
    await supervisor.workOrders.completeTask({ workOrderId: 101, deptId: "laminating" });
    await supervisor.workOrders.completeTask({ workOrderId: 101, deptId: "cutting" });
    await supervisor.workOrders.completeTask({ workOrderId: 101, deptId: "auto_line" });
    await supervisor.workOrders.completeTask({ workOrderId: 101, deptId: "frame_architrave" });
    const finalResult = await supervisor.workOrders.completeTask({ workOrderId: 101, deptId: "packing" });

    expect(finalResult.allCompleted).toBe(true);
    expect(finalResult.progressPercent).toBe(100);

    const updated = mockStore.workOrders.find((w) => w.id === 101);
    // Work order is completed
    expect(updated?.status).toBe("completed");
    expect(updated?.progressPercent).toBe(100);

    // Note: door_orders and QC inspections remain decoupled
  });

  it("completeTask stores a trimmed team note and does not store a blank note", async () => {
    const supervisor = caller(makeStaff(["production_manager"]));
    await supervisor.workOrders.startTask({ workOrderId: 101, deptId: "laminating" });
    await supervisor.workOrders.completeTask({
      workOrderId: 101,
      deptId: "laminating",
      notes: "  تم ضبط ضغط الكبس  ",
    });
    const laminating = mockStore.workOrders
      .find((workOrder) => workOrder.id === 101)
      ?.deptTasks.find((task) => task.deptId === "laminating");
    expect(laminating?.notes).toBe("فيلم كوري ممتاز | تم ضبط ضغط الكبس");
    expect(typeof laminating?.completedAt).toBe("number");

    await supervisor.workOrders.startTask({ workOrderId: 101, deptId: "frame_architrave" });
    await supervisor.workOrders.completeTask({
      workOrderId: 101,
      deptId: "frame_architrave",
      notes: "   ",
    });
    const frame = mockStore.workOrders
      .find((workOrder) => workOrder.id === 101)
      ?.deptTasks.find((task) => task.deptId === "frame_architrave");
    expect(frame?.notes).toBe("");
    expect(typeof frame?.completedAt).toBe("number");
  });
});

describe("task completion note payload", () => {
  it("sends a trimmed note and omits the field when the note is blank", () => {
    expect(
      completeTaskInput({ workOrderId: 7, deptId: "packing", notes: "  جاهز للتغليف  " })
    ).toEqual({ workOrderId: 7, deptId: "packing", notes: "جاهز للتغليف" });
    const empty = completeTaskInput({ workOrderId: 7, deptId: "packing", notes: "   " });
    expect(empty).toEqual({ workOrderId: 7, deptId: "packing" });
    expect(empty).not.toHaveProperty("notes");
    const long = "م".repeat(2001);
    expect(completeTaskInput({ workOrderId: 7, deptId: "packing", notes: long }).notes).toHaveLength(2000);
    expect(formatTaskCompletedAt(1_700_000_000_000)).toEqual(expect.any(String));
    expect(formatTaskCompletedAt(null)).toBeNull();
  });
});

describe("shop floor blocked-task copy", () => {
  it("replaces a ready badge when materials have not been issued, and explains the disabled start", () => {
    const dependency = computeDependencyReadiness("laminating", []);
    expect(dependency.reasonAr).toContain("جاهز للبدء");
    const display = shopFloorReadinessDisplay({
      reasonAr: dependency.reasonAr,
      variant: dependency.variant,
      executionBlockedReason: "لم يتم صرف المواد للطلب بعد (حالة المواد: بانتظار صرف المواد)",
    });
    expect(display.text).toBe("بانتظار صرف المواد من المستودع");
    expect(
      shopFloorDisabledReason({
        canAct: false,
        dependencyReady: true,
        dependencyReasonAr: dependency.reasonAr,
        executionBlocked: true,
        executionBlockedReason: "لم يتم صرف المواد للطلب بعد (حالة المواد: بانتظار صرف المواد)",
      })
    ).toBe("لا يمكن تنفيذ المهمة قبل صرف المواد من المستودع");
  });

  it("explains a start button waiting on the previous stage", () => {
    const dependency = computeDependencyReadiness("cutting", [{ deptId: "laminating", status: "issued" }]);
    expect(dependency.ready).toBe(false);
    expect(
      shopFloorDisabledReason({
        canAct: true,
        dependencyReady: false,
        dependencyReasonAr: dependency.reasonAr,
        executionBlocked: false,
        executionBlockedReason: null,
      })
    ).toBe(dependency.reasonAr);
  });
});

describe("team sequence setting on the floor procedures", () => {
  afterEach(() => resetTestFactorySettings());

  function task(deptId: string) {
    return mockStore.workOrders.find((w) => w.id === 101)!.deptTasks.find((t) => t.deptId === deptId)!;
  }

  it("flexible: cutting starts once laminating has started, but cannot complete before laminating completes", async () => {
    setTestFactorySettings({ teamSequence: "flexible" });
    const supervisor = caller(makeStaff(["production_manager"]));
    await expect(supervisor.workOrders.startTask({ workOrderId: 101, deptId: "cutting" })).rejects.toThrow(
      "لم يبدأ فريق التلبيس بعد"
    );
    await supervisor.workOrders.startTask({ workOrderId: 101, deptId: "laminating" });
    await expect(supervisor.workOrders.startTask({ workOrderId: 101, deptId: "cutting" })).resolves.toMatchObject({
      success: true,
    });
    expect(typeof task("cutting").startedAt).toBe("number");
    await expect(supervisor.workOrders.completeTask({ workOrderId: 101, deptId: "cutting" })).rejects.toThrow(
      "لم يُتم فريق التلبيس عمله بعد"
    );
    await supervisor.workOrders.completeTask({ workOrderId: 101, deptId: "laminating" });
    await expect(supervisor.workOrders.completeTask({ workOrderId: 101, deptId: "cutting" })).resolves.toMatchObject({
      success: true,
    });
  });

  it("flexible: packing starts after auto line and frame have started, and names the missing team", async () => {
    setTestFactorySettings({ teamSequence: "flexible" });
    const supervisor = caller(makeStaff(["production_manager"]));
    await supervisor.workOrders.startTask({ workOrderId: 101, deptId: "frame_architrave" });
    await expect(supervisor.workOrders.startTask({ workOrderId: 101, deptId: "packing" })).rejects.toThrow(
      "لم يبدأ الخط الآلي بعد"
    );
  });

  it("free: any team starts at once, yet packing still cannot complete before both paths complete", async () => {
    setTestFactorySettings({ teamSequence: "free" });
    const supervisor = caller(makeStaff(["production_manager"]));
    await expect(supervisor.workOrders.startTask({ workOrderId: 101, deptId: "packing" })).resolves.toMatchObject({
      success: true,
    });
    await expect(supervisor.workOrders.completeTask({ workOrderId: 101, deptId: "packing" })).rejects.toThrow(
      "لم يُتم الخط الآلي والحلق والبرواز بعد"
    );
    await supervisor.workOrders.startTask({ workOrderId: 101, deptId: "auto_line" });
    await expect(supervisor.workOrders.completeTask({ workOrderId: 101, deptId: "auto_line" })).resolves.toMatchObject({
      success: true,
    });
  });

  it("free: the quantity ceiling still applies", async () => {
    setTestFactorySettings({ teamSequence: "free" });
    const supervisor = caller(makeStaff(["production_manager"]));
    await supervisor.workOrders.startTask({ workOrderId: 101, deptId: "auto_line" });
    await expect(
      supervisor.workOrders.completeTask({ workOrderId: 101, deptId: "auto_line", completedQty: 11 })
    ).rejects.toThrow("أكبر من الكمية المطلوبة");
  });

  it("floorQueue reports start and complete reasons computed with the current mode", async () => {
    setTestFactorySettings({ teamSequence: "flexible" });
    const supervisor = caller(makeStaff(["production_manager"]));
    const queue = await supervisor.workOrders.floorQueue({ teamId: "all", status: "all" });
    const order = queue.orders.find((o) => o.id === 101)!;
    expect(order.teamSequence).toBe("flexible");
    const cutting = order.tasks.find((t) => t.deptId === "cutting")!;
    expect(cutting.startBlockedReason).toContain("لم يبدأ فريق التلبيس بعد");
    const frame = order.tasks.find((t) => t.deptId === "frame_architrave")!;
    expect(frame.startBlockedReason).toBeNull();
  });
});

describe("productionMaterialGate on the floor procedures", () => {
  afterEach(() => resetTestFactorySettings());

  function unreleased() {
    mockStore.doorOrders.find((o) => o.id === 501)!.materialState = "fully_reserved";
  }

  it("block: refuses to start before materials are released (strict behaviour)", async () => {
    unreleased();
    await expect(
      caller(makeStaff(["laminating"])).workOrders.startTask({ workOrderId: 101, deptId: "laminating" })
    ).rejects.toThrow("لم يتم صرف المواد");
    expect(mockStore.audits).toHaveLength(0);
  });

  it("warn: starts and completes, flags the task and audits both actions", async () => {
    setTestFactorySettings({ productionMaterialGate: "warn" });
    unreleased();
    const worker = caller(makeStaff(["laminating"], 33));
    const started = await worker.workOrders.startTask({ workOrderId: 101, deptId: "laminating" });
    expect(started.materialWarning).toBe("المواد لم تُصرف بعد");
    const task = mockStore.workOrders.find((w) => w.id === 101)!.deptTasks.find((t) => t.deptId === "laminating")!;
    expect((task as Record<string, unknown>).startedBeforeMaterialRelease).toBe(true);
    await worker.workOrders.completeTask({ workOrderId: 101, deptId: "laminating" });
    expect(mockStore.audits.map((a) => a.eventType)).toEqual([
      "work_order.task.started_before_material_release",
      "work_order.task.completed_before_material_release",
    ]);
    expect(mockStore.audits[0]).toMatchObject({
      entityType: "work_order",
      entityId: 101,
      actorStaffUserId: 33,
      afterJson: { deptId: "laminating", startedBeforeMaterialRelease: true },
    });
    const queue = await caller(makeStaff(["production_manager"])).workOrders.floorQueue({ teamId: "all", status: "all" });
    const order = queue.orders.find((o) => o.id === 101)!;
    expect(order.materialWarning).toBe("المواد لم تُصرف بعد");
    expect(order.executionBlocked).toBe(false);
    expect(order.tasks.find((t) => t.deptId === "laminating")!.startedBeforeMaterialRelease).toBe(true);
  });

  it("off: starts with no flag, no audit and no badge", async () => {
    setTestFactorySettings({ productionMaterialGate: "off" });
    unreleased();
    const result = await caller(makeStaff(["laminating"])).workOrders.startTask({ workOrderId: 101, deptId: "laminating" });
    expect(result.materialWarning).toBeNull();
    expect(mockStore.audits).toHaveLength(0);
    const task = mockStore.workOrders.find((w) => w.id === 101)!.deptTasks.find((t) => t.deptId === "laminating")!;
    expect((task as Record<string, unknown>).startedBeforeMaterialRelease).toBeUndefined();
    const queue = await caller(makeStaff(["production_manager"])).workOrders.floorQueue({ teamId: "all", status: "all" });
    expect(queue.orders.find((o) => o.id === 101)!.materialWarning).toBeNull();
  });

  it("warn does not waive commercial approval", async () => {
    setTestFactorySettings({ productionMaterialGate: "warn" });
    const order = mockStore.doorOrders.find((o) => o.id === 501)!;
    order.commercialStatus = "admin_review";
    order.materialState = "not_started";
    await expect(
      caller(makeStaff(["laminating"])).workOrders.startTask({ workOrderId: 101, deptId: "laminating" })
    ).rejects.toThrow("لم يُعتمد بعد");
  });
});
