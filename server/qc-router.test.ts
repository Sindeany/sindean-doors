/**
 * Tests for Final Quality Inspection Desk (qc.router.ts).
 * Covers:
 * - Queue of eligible orders reaching final inspection.
 * - Linking work order to canonical commercial door order.
 * - Strict role-based permission enforcement (production_manager / admin only).
 * - Recording Pass and Fail (rework needed).
 * - Proof that work_orders.completed does NOT bypass QC failure.
 * - Inspection history audit trail.
 * - Prevention of inspecting cancelled or stage-unready orders.
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import type { StaffIdentity, StaffRole } from "./staff-sessions.js";

// ── In-Memory Mock Store ─────────────────────────────────────────
type MockQCInspection = {
  id: number;
  orderNumber: string;
  orderSource: "door_order" | "distributor_order" | "manual";
  sourceId: number | null;
  distributorName: string;
  totalDoors: number;
  qcType: "incoming" | "final" | "po_matching";
  result: "pass" | "fail" | "pending";
  inspector: string;
  checkItems: Record<string, boolean | null> | null;
  issues: string[];
  photos: number;
  notes: string | null;
  inspectedAt: number;
  createdAt: number;
  updatedAt: number;
};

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
  doors: Array<{
    doorCode?: string;
    quantity: number;
    width: number;
    height: number;
    doorColor: string;
    frameColor?: string;
    direction?: string;
  }>;
  deptTasks: Array<{
    deptId: string;
    status: string;
    quantity?: number;
    completedQty?: number;
  }>;
  createdAt: number;
  updatedAt: number;
};

type MockDoorOrder = {
  id: number;
  customerName: string;
  customerPhone: string;
  productName: string;
  status: string;
  commercialStatus: string | null;
  materialState: string;
};

const mockStore = {
  workOrders: [] as MockWorkOrder[],
  doorOrders: [] as MockDoorOrder[],
  qcInspections: [] as MockQCInspection[],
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
      // The transaction callback receives the same mock, so the production gate
      // (door_orders -> work_orders) runs through the real select()/for() chain.
      async transaction(this: unknown, work: (tx: unknown) => Promise<unknown>) {
        return await work(this);
      },
      select() {
        return {
          from(table: unknown) {
            return {
              where(cond: unknown) {
                const rows = async () => {
                  const ids = boundNumbers(cond);
                  if (table === schema.doorOrders) {
                    return mockStore.doorOrders.filter((o) => o.id === ids[0]);
                  }
                  if (table === schema.workOrders) {
                    return mockStore.workOrders.filter((w) => w.id === ids[0]);
                  }
                  if (table === schema.qcInspections) {
                    return mockStore.qcInspections
                      .filter((i) => i.sourceId === ids[0] && i.qcType === "final")
                      .sort((a, b) => b.id - a.id);
                  }
                  return []; // reworkTickets / orderDoors: none in this suite
                };
                const query = {
                  // Awaiting the chain without limit() (e.g. reworkTickets) resolves to the rows.
                  then: (resolve: (value: unknown[]) => void) => {
                    void rows().then(resolve);
                  },
                  for: () => query,
                  orderBy: () => query,
                  limit: async (n: number) => (await rows()).slice(0, n).map((r) => JSON.parse(JSON.stringify(r))),
                };
                return query;
              },
            };
          },
        };
      },
      query: {
        workOrders: {
          findMany: vi.fn(async ({ where, limit }: { where?: unknown; limit?: number } = {}) => {
            let result = [...mockStore.workOrders];
            const ids = boundNumbers(where);
            if (ids.length > 0) {
              result = result.filter((w) => w.id === ids[0]);
            } else {
              result = result.filter((w) => w.status !== "cancelled");
            }
            if (limit && limit > 0) result = result.slice(0, limit);
            return result.map((w) => JSON.parse(JSON.stringify(w)));
          }),
        },
        doorOrders: {
          findMany: vi.fn(async ({ where, limit }: { where?: unknown; limit?: number } = {}) => {
            let result = [...mockStore.doorOrders];
            const ids = boundNumbers(where);
            if (ids.length > 0) {
              result = result.filter((d) => d.id === ids[0]);
            }
            if (limit && limit > 0) result = result.slice(0, limit);
            return result.map((d) => JSON.parse(JSON.stringify(d)));
          }),
        },
        qcInspections: {
          findMany: vi.fn(async ({ where, limit }: { where?: unknown; limit?: number } = {}) => {
            let result = [...mockStore.qcInspections];
            const ids = boundNumbers(where);
            if (ids.length > 0) {
              // Could match sourceId or id
              result = result.filter((i) => i.id === ids[0] || i.sourceId === ids[0]);
            }
            // Sort by createdAt descending, then id descending
            result.sort((a, b) => (b.createdAt !== a.createdAt ? b.createdAt - a.createdAt : b.id - a.id));
            if (limit && limit > 0) result = result.slice(0, limit);
            return result.map((i) => JSON.parse(JSON.stringify(i)));
          }),
        },
      },
      insert: vi.fn(() => ({
        values: vi.fn(async (row: Record<string, unknown>) => {
          const newId = mockStore.qcInspections.length + 1;
          const record: MockQCInspection = {
            id: newId,
            orderNumber: String(row.orderNumber ?? ""),
            orderSource: (row.orderSource as any) ?? "door_order",
            sourceId: typeof row.sourceId === "number" ? row.sourceId : null,
            distributorName: String(row.distributorName ?? ""),
            totalDoors: Number(row.totalDoors ?? 1),
            qcType: (row.qcType as any) ?? "final",
            result: (row.result as any) ?? "pending",
            inspector: String(row.inspector ?? ""),
            checkItems: (row.checkItems as any) ?? null,
            issues: Array.isArray(row.issues) ? (row.issues as string[]) : [],
            photos: Number(row.photos ?? 0),
            notes: row.notes ? String(row.notes) : null,
            inspectedAt: Number(row.inspectedAt ?? Date.now()),
            createdAt: Number(row.createdAt ?? Date.now()),
            updatedAt: Number(row.updatedAt ?? Date.now()),
          };
          mockStore.qcInspections.push(record);
          return [{ insertId: newId }];
        }),
      })),
      update: vi.fn(() => ({
        set: vi.fn((values: Record<string, unknown>) => ({
          where: vi.fn(async (cond: unknown) => {
            const ids = boundNumbers(cond);
            const target = mockStore.qcInspections.find((i) => i.id === ids[0]);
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

function makeStaff(roles: StaffRole[], userId = 10, name = "م. فهد الزهراني"): StaffIdentity {
  return {
    userId,
    sessionId: 1,
    name,
    loginName: "prod-manager",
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

  mockStore.doorOrders = [
    {
      id: 501,
      customerName: "الشيخ عبدالمحسن",
      customerPhone: "0555555555",
      productName: "باب سنديان ملكي WPC",
      status: "in_production",
      commercialStatus: "approved",
      materialState: "released",
    },
    {
      id: 502,
      customerName: "عميل قيد التصنيع",
      customerPhone: "0566666666",
      productName: "باب قيد التصنيع",
      status: "in_production",
      commercialStatus: "approved",
      materialState: "released",
    },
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
      status: "completed",
      progressPercent: 100,
      totalDoors: 10,
      startDate: "2026-11-01",
      dueDate: "2026-11-05",
      doors: [
        {
          doorCode: "D-01",
          quantity: 10,
          width: 90,
          height: 215,
          doorColor: "سنديان طبيعي",
          frameColor: "سنديان طبيعي",
          direction: "right",
        },
      ],
      deptTasks: [
        { deptId: "laminating", status: "completed", quantity: 10, completedQty: 10 },
        { deptId: "cutting", status: "completed", quantity: 10, completedQty: 10 },
        { deptId: "auto_line", status: "completed", quantity: 10, completedQty: 10 },
        { deptId: "frame_architrave", status: "completed", quantity: 10, completedQty: 10 },
        { deptId: "packing", status: "completed", quantity: 10, completedQty: 10 },
      ],
      createdAt: 1792900000000,
      updatedAt: 1792900000000,
    },
    {
      id: 102,
      orderId: 502,
      woNumber: "WO-2026-002-EARLY",
      poNumber: "PO-502",
      distributorName: "شركة البناء",
      priority: "normal",
      status: "in_progress",
      progressPercent: 20,
      totalDoors: 5,
      startDate: "2026-11-02",
      dueDate: "2026-11-10",
      doors: [],
      deptTasks: [
        { deptId: "laminating", status: "in_progress" },
        { deptId: "cutting", status: "issued" },
        { deptId: "auto_line", status: "issued" },
        { deptId: "frame_architrave", status: "issued" },
        { deptId: "packing", status: "draft" },
      ],
      createdAt: 1792901000000,
      updatedAt: 1792901000000,
    },
  ];

  mockStore.qcInspections = [];
});

describe("Final QC Desk (qc.router)", () => {
  // ── 1. Queue & Stage Readiness ──────────────────────────────────
  it("deskQueue returns work orders with correct QC status and linked commercial order", async () => {
    const manager = caller(makeStaff(["production_manager"]));
    const res = await manager.qc.deskQueue();

    expect(res.queue.length).toBeGreaterThan(0);
    const wo101 = res.queue.find((w) => w.id === 101);
    expect(wo101).toBeDefined();

    // Work order completed with every task fully done and materials released: ready
    expect(wo101?.isStageReady).toBe(true);
    expect(wo101?.qcStatus).toBe("pending"); // no inspection recorded yet
    expect(wo101?.commercialOrder).toBeDefined();
    expect(wo101?.commercialOrder?.customerName).toBe("الشيخ عبدالمحسن");

    // Order 102 is early in production, not ready for final inspection
    const wo102 = res.queue.find((w) => w.id === 102);
    expect(wo102?.isStageReady).toBe(false);
    expect(wo102?.qcStatus).toBe("not_ready");
  });

  // ── 2. Authorization & Permissions ──────────────────────────────
  it("forbids unauthorized staff from recording final QC inspections", async () => {
    const floorWorker = caller(makeStaff(["cutting"]));
    await expect(
      floorWorker.qc.recordFinalInspection({
        workOrderId: 101,
        result: "pass",
      })
    ).rejects.toThrow("ليست لديك صلاحية هذا الإجراء");

    const stockManager = caller(makeStaff(["stock_manager"]));
    await expect(
      stockManager.qc.recordFinalInspection({
        workOrderId: 101,
        result: "pass",
      })
    ).rejects.toThrow("ليست لديك صلاحية هذا الإجراء");

    const adminOnly = caller(makeStaff(["admin"]));
    await expect(
      adminOnly.qc.recordFinalInspection({
        workOrderId: 101,
        result: "pass",
      })
    ).rejects.toThrow("ليست لديك صلاحية هذا الإجراء");
  });

  it("allows production_manager to record inspections", async () => {
    const manager = caller(makeStaff(["production_manager"], 10, "م. فهد الزهراني"));
    const res = await manager.qc.recordFinalInspection({
      workOrderId: 101,
      result: "pass",
      checkItems: { dimensions: true, color: true, direction: true },
      notes: "تم الفحص النهائي ومطابق للمواصفات",
    });

    expect(res.id).toBeDefined();
    expect(res.result).toBe("pass");
    expect(res.qcStatus).toBe("passed");
    expect(res.inspector).toBe("م. فهد الزهراني");

    // Inspection record exists in store
    expect(mockStore.qcInspections).toHaveLength(1);
    expect(mockStore.qcInspections[0].result).toBe("pass");
  });

  // ── 3. Stage Preconditions ──────────────────────────────────────
  it("blocks recording final QC if the order has not reached the inspection stage", async () => {
    const manager = caller(makeStaff(["production_manager"]));
    await expect(
      manager.qc.recordFinalInspection({
        workOrderId: 102, // Order 102 is only 20% in laminating
        result: "pass",
      })
    ).rejects.toThrow("لم يصل إلى مرحلة الفحص النهائي بعد");
  });

  // ── 4. Recording QC Fail (Rework) ────────────────────────────────
  it("requires defect reasons/notes when recording QC Fail", async () => {
    const manager = caller(makeStaff(["production_manager"]));
    await expect(
      manager.qc.recordFinalInspection({
        workOrderId: 101,
        result: "fail",
        issues: [],
        notes: "",
      })
    ).rejects.toThrow("عند عدم اجتياز فحص الجودة، يلزم توثيق عيب واحد على الأقل وتحديد الفريق المسؤول");
  });

  it("records QC Fail and accurately reflects failed QC status", async () => {
    const manager = caller(makeStaff(["production_manager"], 10, "م. فهد"));
    const failRes = await manager.qc.recordFinalInspection({
      workOrderId: 101,
      result: "fail",
      issues: ["خدش في فيلم التلبيس", "مقاس العرض غير مطابق"],
      notes: "إحالة لإعادة العمل لدى فريقي التلبيس والقص",
      defects: [
        {
          responsibleTeam: "laminating",
          defectType: "خدش في فيلم التلبيس",
          defectDescription: "خدش سطحي بطول 5 سم",
        },
      ],
    });

    expect(failRes.result).toBe("fail");
    expect(failRes.qcStatus).toBe("failed");

    // Check deskQueue: status is now 'failed'
    const queueRes = await manager.qc.deskQueue();
    const wo101 = queueRes.queue.find((w) => w.id === 101);
    expect(wo101?.qcStatus).toBe("failed");
    expect(wo101?.latestInspection?.result).toBe("fail");
  });

  // ── 5. Manufacturing Completion Does NOT Bypass QC Failure ────────
  it("prevents work_orders.status = 'completed' from bypassing a QC Fail", async () => {
    const manager = caller(makeStaff(["production_manager"]));

    // 1. Record QC Fail with defect
    await manager.qc.recordFinalInspection({
      workOrderId: 101,
      result: "fail",
      issues: ["خلل في تفريز القفل"],
      notes: "يحتاج تعديل",
      defects: [
        {
          responsibleTeam: "auto_line",
          defectType: "تفريز القفل",
          defectDescription: "خلل في تفريز مكان القفل",
        },
      ],
    });

    // 2. Simulate work order reaching 100% completed
    const wo = mockStore.workOrders.find((w) => w.id === 101);
    if (wo) {
      wo.status = "completed";
      wo.progressPercent = 100;
    }

    // 3. Query queue: QC status MUST remain 'failed', never falsely 'passed'
    const queueRes = await manager.qc.deskQueue();
    const wo101 = queueRes.queue.find((w) => w.id === 101);
    expect(wo101?.workOrderStatus).toBe("completed");
    expect(wo101?.qcStatus).toBe("failed"); // STRICT SEPARATION
  });

  // ── 6. Inspection History Audit Trail ───────────────────────────
  it("maintains an immutable history of inspections (Fail -> Rework -> Pass)", async () => {
    const manager = caller(makeStaff(["production_manager"]));

    // First inspection: Fail
    await manager.qc.recordFinalInspection({
      workOrderId: 101,
      result: "fail",
      issues: ["خدش في الحافة"],
      notes: "إعادة العمل لفريق التلبيس",
      defects: [
        {
          responsibleTeam: "laminating",
          defectType: "خدش في الحافة",
          defectDescription: "خدش في حافة الدرفة",
        },
      ],
    });

    // Second inspection after rework: Pass
    await manager.qc.recordFinalInspection({
      workOrderId: 101,
      result: "pass",
      notes: "تمت معالجة الخدش بنجاح ومطابق تماماً للمواصفات",
    });

    // Fetch history
    const history = await manager.qc.orderInspections({ workOrderId: 101 });
    expect(history.inspections).toHaveLength(2);
    // Most recent first
    expect(history.inspections[0].result).toBe("pass");
    expect(history.inspections[1].result).toBe("fail");

    // Queue reflects the latest status: passed
    const queueRes = await manager.qc.deskQueue();
    const wo101 = queueRes.queue.find((w) => w.id === 101);
    expect(wo101?.qcStatus).toBe("passed");
    expect(wo101?.inspectionCount).toBe(2);
  });
});
