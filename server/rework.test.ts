/**
 * Tests for Rework Management Domain (rework.ts, rework.router.ts, and qc.router.ts integration).
 * Covers:
 * - Recording QC Fail creating 1 or multiple linked rework tickets.
 * - Validation that order_door_id must belong to the same commercial order.
 * - Team authorization: only assigned team (or PM/admin) can start/complete repair.
 * - Ticket repair lifecycle: assigned -> in_progress -> completed.
 * - Requirement of resolution notes on completion.
 * - Prevention of directly closing/verifying ticket without a passing QC inspection.
 * - Re-inspection blocker: QC Pass is rejected if any ticket is assigned or in_progress.
 * - QC Pass atomically marks completed tickets as verified with verificationQcInspectionId.
 * - Historical QC failure without tickets requires explicit manager notes.
 * - Cancellation rules (PM/admin only, requires reason, cannot cancel verified).
 * - Listing by work order, team, and pending re-inspection.
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import type { StaffIdentity, StaffRole } from "./staff-sessions.js";

type MockReworkTicket = {
  id: number;
  ticketNumber: string;
  orderId: number;
  workOrderId: number;
  qcInspectionId: number;
  orderDoorId: number | null;
  responsibleTeam: "laminating" | "cutting" | "auto_line" | "frame_architrave" | "packing";
  defectType: string;
  defectDescription: string;
  status: "assigned" | "in_progress" | "completed" | "verified" | "cancelled";
  assignedByStaffUserId: number;
  assignedAt: number;
  startedAt: number | null;
  completedAt: number | null;
  resolutionNotes: string | null;
  verifiedAt: number | null;
  verifiedByStaffUserId: number | null;
  verificationQcInspectionId: number | null;
  createdAt: number;
  updatedAt: number;
};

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
  status: string;
  commercialStatus: string | null;
  materialState: string;
};

type MockOrderDoor = {
  id: number;
  orderId: number;
  doorNumber: number;
  doorCode: string;
  model: string;
  width: number;
  height: number;
};

const mockStore = {
  workOrders: [] as MockWorkOrder[],
  doorOrders: [] as MockDoorOrder[],
  qcInspections: [] as MockQCInspection[],
  reworkTickets: [] as MockReworkTicket[],
  orderDoors: [] as MockOrderDoor[],
};

const { validateStaffSession } = vi.hoisted(() => ({
  validateStaffSession: vi.fn(),
}));

vi.mock("./staff-sessions.js", async () => {
  const actual = await vi.importActual<typeof import("./staff-sessions.js")>("./staff-sessions.js");
  return { ...actual, validateStaffSession };
});

function boundValues(condition: unknown): any[] {
  const found: any[] = [];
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
    if ("value" in record && (typeof record.value === "number" || typeof record.value === "string")) {
      found.push(record.value);
    }
    for (const key of Object.keys(record)) {
      if (key !== "value") walk(record[key]);
    }
  };
  walk(condition);
  return found;
}

vi.mock("./factory-settings.js", () => import("./test-support/strict-factory-settings.js"));
vi.mock("./db.js", async () => {
  const schema = await import("../drizzle/schema.js");

  function createTx() {
    return {
      select: (fields?: any) => ({
        from: (table: any) => ({
          where: (cond: any) => {
            const queryObj: any = {
              for: (_mode: string) => queryObj,
              limit: async (lim: number) => {
                const res = filterRows(table, cond);
                return res.slice(0, lim);
              },
              orderBy: (_o: any) => queryObj,
              then: (resolve: any) => resolve(filterRows(table, cond)),
            };
            return queryObj;
          },
          orderBy: (_o: any) => ({
            limit: async (lim: number) => {
              const res = filterRows(table, null);
              return res.slice(0, lim);
            },
          }),
        }),
      }),
      query: {
        workOrders: {
          findMany: async ({ where, limit }: any = {}) => {
            let res = [...mockStore.workOrders];
            const ids = boundNumbers(where);
            if (ids.length > 0) res = res.filter((w) => w.id === ids[0]);
            if (limit) res = res.slice(0, limit);
            return res.map((r) => JSON.parse(JSON.stringify(r)));
          },
        },
        orderDoors: {
          findMany: async ({ where, limit }: any = {}) => {
            let res = [...mockStore.orderDoors];
            const ids = boundNumbers(where);
            if (ids.length > 0) res = res.filter((d) => d.id === ids[0]);
            if (limit) res = res.slice(0, limit);
            return res.map((r) => JSON.parse(JSON.stringify(r)));
          },
        },
        qcInspections: {
          findMany: async ({ where, limit }: any = {}) => {
            let res = [...mockStore.qcInspections];
            const ids = boundNumbers(where);
            if (ids.length > 0) res = res.filter((q) => q.id === ids[0] || q.sourceId === ids[0]);
            res.sort((a, b) => b.id - a.id);
            if (limit) res = res.slice(0, limit);
            return res.map((r) => JSON.parse(JSON.stringify(r)));
          },
        },
        reworkTickets: {
          findMany: async ({ where, limit }: any = {}) => {
            let res = [...mockStore.reworkTickets];
            const ids = boundNumbers(where);
            if (ids.length > 0) res = res.filter((t) => t.id === ids[0] || t.workOrderId === ids[0]);
            res.sort((a, b) => b.id - a.id);
            if (limit) res = res.slice(0, limit);
            return res.map((r) => JSON.parse(JSON.stringify(r)));
          },
        },
      },
      insert: (table: any) => ({
        values: async (row: any) => {
          if (table === schema.qcInspections || table?._?.name === "qc_inspections") {
            const newId = mockStore.qcInspections.length + 1;
            const rec: MockQCInspection = {
              id: newId,
              orderNumber: String(row.orderNumber ?? ""),
              orderSource: row.orderSource ?? "door_order",
              sourceId: row.sourceId ?? null,
              distributorName: String(row.distributorName ?? ""),
              totalDoors: Number(row.totalDoors ?? 1),
              qcType: row.qcType ?? "final",
              result: row.result ?? "pending",
              inspector: String(row.inspector ?? ""),
              checkItems: row.checkItems ?? null,
              issues: Array.isArray(row.issues) ? row.issues : [],
              photos: Number(row.photos ?? 0),
              notes: row.notes ?? null,
              inspectedAt: Number(row.inspectedAt ?? Date.now()),
              createdAt: Number(row.createdAt ?? Date.now()),
              updatedAt: Number(row.updatedAt ?? Date.now()),
            };
            mockStore.qcInspections.push(rec);
            return [{ insertId: newId }];
          }
          if (table === schema.reworkTickets || table?._?.name === "rework_tickets") {
            const newId = mockStore.reworkTickets.length + 1;
            const rec: MockReworkTicket = {
              id: newId,
              ticketNumber: String(row.ticketNumber ?? `RWK-${newId}`),
              orderId: Number(row.orderId),
              workOrderId: Number(row.workOrderId),
              qcInspectionId: Number(row.qcInspectionId),
              orderDoorId: row.orderDoorId ? Number(row.orderDoorId) : null,
              responsibleTeam: row.responsibleTeam,
              defectType: String(row.defectType),
              defectDescription: String(row.defectDescription),
              status: row.status ?? "assigned",
              assignedByStaffUserId: Number(row.assignedByStaffUserId),
              assignedAt: Number(row.assignedAt ?? Date.now()),
              startedAt: row.startedAt ?? null,
              completedAt: row.completedAt ?? null,
              resolutionNotes: row.resolutionNotes ?? null,
              verifiedAt: row.verifiedAt ?? null,
              verifiedByStaffUserId: row.verifiedByStaffUserId ?? null,
              verificationQcInspectionId: row.verificationQcInspectionId ?? null,
              createdAt: Number(row.createdAt ?? Date.now()),
              updatedAt: Number(row.updatedAt ?? Date.now()),
            };
            mockStore.reworkTickets.push(rec);
            return [{ insertId: newId }];
          }
          return [{ insertId: 1 }];
        },
      }),
      update: (table: any) => ({
        set: (values: any) => ({
          where: async (cond: any) => {
            const ids = boundValues(cond);
            if (table === schema.reworkTickets || table?._?.name === "rework_tickets") {
              const target = mockStore.reworkTickets.find((t) => t.id === ids[0]);
              if (target) {
                Object.assign(target, values);
              }
            } else if (table === schema.qcInspections || table?._?.name === "qc_inspections") {
              const target = mockStore.qcInspections.find((q) => q.id === ids[0]);
              if (target) {
                Object.assign(target, values);
              }
            }
            return [{ affectedRows: 1 }];
          },
        }),
      }),
    };
  }

  function filterRows(table: any, cond: any) {
    const vals = boundValues(cond);
    const numIds = vals.filter((v): v is number => typeof v === "number");
    const strVals = vals.filter((v): v is string => typeof v === "string");

    if (table === schema.workOrders || table?._?.name === "work_orders") {
      if (numIds.length > 0) return mockStore.workOrders.filter((w) => w.id === numIds[0]);
      return [...mockStore.workOrders];
    }
    if (table === schema.doorOrders) {
      return mockStore.doorOrders.filter((o) => o.id === numIds[0]);
    }
    if (table === schema.orderDoors || table?._?.name === "order_doors") {
      if (numIds.length > 0) return mockStore.orderDoors.filter((d) => d.id === numIds[0]);
      return [...mockStore.orderDoors];
    }
    if (table === schema.qcInspections || table?._?.name === "qc_inspections") {
      let rows = [...mockStore.qcInspections];
      if (numIds.length > 0) rows = rows.filter((q) => q.id === numIds[0] || q.sourceId === numIds[0]);
      rows.sort((a, b) => b.id - a.id);
      return rows;
    }
    if (table === schema.reworkTickets || table?._?.name === "rework_tickets") {
      let rows = [...mockStore.reworkTickets];
      if (numIds.length > 0) {
        rows = rows.filter((t) => t.id === numIds[0] || t.workOrderId === numIds[0]);
      }
      for (const str of strVals) {
        if (["assigned", "in_progress", "completed", "verified", "cancelled"].includes(str)) {
          rows = rows.filter((t) => t.status === str);
        } else if (["laminating", "cutting", "auto_line", "frame_architrave", "packing"].includes(str)) {
          rows = rows.filter((t) => t.responsibleTeam === str);
        }
      }
      rows.sort((a, b) => b.id - a.id);
      return rows;
    }
    return [];
  }

  const tx = createTx();
  return {
    schema,
    pool: {},
    db: {
      ...tx,
      transaction: async (cb: any) => cb(tx),
    },
  };
});

import { appRouter } from "./routers.js";

function makeStaff(roles: StaffRole[], userId = 10, name = "فهد المشرف"): StaffIdentity {
  return {
    userId,
    sessionId: 1,
    name,
    loginName: `user-${userId}`,
    roles,
    expiresAt: Date.now() + 60_000,
  };
}

const sessions = new Map<string, StaffIdentity>();

function caller(identity: StaffIdentity | null) {
  const token = identity ? `staff-${identity.userId}-${identity.roles.join(".")}` : undefined;
  if (identity && token) {
    sessions.set(token, identity);
    validateStaffSession.mockImplementation(async (tok: string | undefined) => (tok ? sessions.get(tok) ?? null : null));
  } else {
    validateStaffSession.mockImplementation(async () => null);
  }
  return appRouter.createCaller({
    staffToken: token,
  } as any);
}

describe("Rework Management & QC Integration", () => {
  beforeEach(() => {
    mockStore.workOrders = [];
    // Approved commercial order with released materials, as the production gate requires.
    mockStore.doorOrders = [
      { id: 50, status: "in_production", commercialStatus: "approved", materialState: "released" },
    ];
    mockStore.qcInspections = [];
    mockStore.reworkTickets = [];
    mockStore.orderDoors = [];
    sessions.clear();
    validateStaffSession.mockReset();

    // Standard baseline work order
    mockStore.workOrders.push({
      id: 101,
      orderId: 50,
      woNumber: "WO-2026-0101",
      poNumber: "PO-50",
      distributorName: "شركة البصائر للتجارة",
      priority: "normal",
      status: "completed",
      progressPercent: 100,
      totalDoors: 3,
      startDate: "2026-11-01",
      dueDate: "2026-11-05",
      doors: [],
      deptTasks: [
        { deptId: "laminating", status: "completed", quantity: 3, completedQty: 3 },
        { deptId: "cutting", status: "completed", quantity: 3, completedQty: 3 },
        { deptId: "auto_line", status: "completed", quantity: 3, completedQty: 3 },
        { deptId: "frame_architrave", status: "completed", quantity: 3, completedQty: 3 },
        { deptId: "packing", status: "completed", quantity: 3, completedQty: 3 },
      ],
      createdAt: Date.now() - 3600_000,
      updatedAt: Date.now(),
    });

    // 3 Individual doors for order 50
    mockStore.orderDoors.push(
      { id: 1, orderId: 50, doorNumber: 1, doorCode: "ORD-0050-D01", model: "Flush", width: 900, height: 2100 },
      { id: 2, orderId: 50, doorNumber: 2, doorCode: "ORD-0050-D02", model: "Flush", width: 900, height: 2100 },
      { id: 3, orderId: 50, doorNumber: 3, doorCode: "ORD-0050-D03", model: "Flush", width: 900, height: 2100 }
    );
  });

  it("creates multiple rework tickets linked to a failed QC inspection", async () => {
    const pm = caller(makeStaff(["production_manager"], 10));

    const res = await pm.qc.recordFinalInspection({
      workOrderId: 101,
      result: "fail",
      issues: ["فقاعات في القشرة", "انحراف مقاس الإطار"],
      defects: [
        {
          responsibleTeam: "laminating",
          defectType: "قشرة تالفة",
          defectDescription: "وجود فقاعات هواء في قشرة الباب رقم 1",
          orderDoorId: 1,
        },
        {
          responsibleTeam: "frame_architrave",
          defectType: "مقاس غير مطابق",
          defectDescription: "عرض الحلق غير متطابق بمقدار 4 مم",
          orderDoorId: 2,
        },
      ],
    });

    expect(res.result).toBe("fail");
    expect(res.qcStatus).toBe("failed");
    expect(res.createdTicketsCount).toBe(2);

    expect(mockStore.qcInspections).toHaveLength(1);
    const qcId = mockStore.qcInspections[0].id;

    expect(mockStore.reworkTickets).toHaveLength(2);

    const t1 = mockStore.reworkTickets[0];
    expect(t1.orderId).toBe(50);
    expect(t1.workOrderId).toBe(101);
    expect(t1.qcInspectionId).toBe(qcId);
    expect(t1.orderDoorId).toBe(1);
    expect(t1.responsibleTeam).toBe("laminating");
    expect(t1.status).toBe("assigned");
    expect(t1.assignedByStaffUserId).toBe(10);
    expect(t1.ticketNumber).toContain("RWK");

    const t2 = mockStore.reworkTickets[1];
    expect(t2.orderId).toBe(50);
    expect(t2.workOrderId).toBe(101);
    expect(t2.qcInspectionId).toBe(qcId);
    expect(t2.orderDoorId).toBe(2);
    expect(t2.responsibleTeam).toBe("frame_architrave");
    expect(t2.status).toBe("assigned");
  });

  it("rejects defect creation if door does not belong to the work order's commercial order", async () => {
    // Add a door belonging to order 99
    mockStore.orderDoors.push({
      id: 999,
      orderId: 99,
      doorNumber: 1,
      doorCode: "ORD-0099-D01",
      model: "Flush",
      width: 900,
      height: 2100,
    });

    const pm = caller(makeStaff(["production_manager"], 10));

    await expect(
      pm.qc.recordFinalInspection({
        workOrderId: 101,
        result: "fail",
        defects: [
          {
            responsibleTeam: "laminating",
            defectType: "عيب",
            defectDescription: "وصف",
            orderDoorId: 999, // Wrong order!
          },
        ],
      })
    ).rejects.toThrow("لا ينتمي لنفس الطلب التجاري");
  });

  it("enforces team role permissions when starting repair", async () => {
    // Create an assigned ticket for laminating
    mockStore.reworkTickets.push({
      id: 10,
      ticketNumber: "RWK-101-01",
      orderId: 50,
      workOrderId: 101,
      qcInspectionId: 1,
      orderDoorId: 1,
      responsibleTeam: "laminating",
      defectType: "قشرة تالفة",
      defectDescription: "وصف العيب",
      status: "assigned",
      assignedByStaffUserId: 10,
      assignedAt: Date.now(),
      startedAt: null,
      completedAt: null,
      resolutionNotes: null,
      verifiedAt: null,
      verifiedByStaffUserId: null,
      verificationQcInspectionId: null,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });

    // Cutting worker tries to start laminating ticket -> Forbidden!
    const cuttingWorker = caller(makeStaff(["cutting"], 21, "عامل القص"));
    await expect(
      cuttingWorker.rework.startRepair({ ticketId: 10 })
    ).rejects.toThrow("ليست لديك صلاحية بدء مهام فريق laminating");

    // Laminating worker starts repair -> Allowed!
    const laminatingWorker = caller(makeStaff(["laminating"], 22, "عامل الكبس"));
    const updated = await laminatingWorker.rework.startRepair({ ticketId: 10 });
    expect(updated.status).toBe("in_progress");
    expect(updated.startedAt).toBeDefined();

    // Trying to start again -> Conflict
    await expect(
      laminatingWorker.rework.startRepair({ ticketId: 10 })
    ).rejects.toThrow("وليست مُسندة");
  });

  it("enforces notes and status when completing repair", async () => {
    mockStore.reworkTickets.push({
      id: 10,
      ticketNumber: "RWK-101-01",
      orderId: 50,
      workOrderId: 101,
      qcInspectionId: 1,
      orderDoorId: 1,
      responsibleTeam: "laminating",
      defectType: "قشرة تالفة",
      defectDescription: "وصف العيب",
      status: "in_progress",
      assignedByStaffUserId: 10,
      assignedAt: Date.now() - 3600_000,
      startedAt: Date.now() - 1800_000,
      completedAt: null,
      resolutionNotes: null,
      verifiedAt: null,
      verifiedByStaffUserId: null,
      verificationQcInspectionId: null,
      createdAt: Date.now() - 3600_000,
      updatedAt: Date.now() - 1800_000,
    });

    const laminatingWorker = caller(makeStaff(["laminating"], 22));

    // Empty notes -> Bad request
    await expect(
      laminatingWorker.rework.completeRepair({ ticketId: 10, resolutionNotes: "   " })
    ).rejects.toThrow("ملاحظات الإصلاح وتفاصيل العمل المنجز مطلوبة");

    // Valid completion -> Completed
    const res = await laminatingWorker.rework.completeRepair({
      ticketId: 10,
      resolutionNotes: "تمت إزالة القشرة المعيبة وإعادة الكبس الحراري وفحص الاستواء",
    });

    expect(res.status).toBe("completed");
    expect(res.completedAt).toBeDefined();
    expect(res.resolutionNotes).toContain("تمت إزالة القشرة");
  });

  it("blocks QC Pass if any rework tickets are assigned or in_progress", async () => {
    // Ticket still in progress
    mockStore.reworkTickets.push({
      id: 10,
      ticketNumber: "RWK-101-01",
      orderId: 50,
      workOrderId: 101,
      qcInspectionId: 1,
      orderDoorId: 1,
      responsibleTeam: "laminating",
      defectType: "عيب",
      defectDescription: "وصف",
      status: "in_progress",
      assignedByStaffUserId: 10,
      assignedAt: Date.now(),
      startedAt: Date.now(),
      completedAt: null,
      resolutionNotes: null,
      verifiedAt: null,
      verifiedByStaffUserId: null,
      verificationQcInspectionId: null,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });

    const pm = caller(makeStaff(["production_manager"], 10));

    // Trying to pass QC while rework ticket is in_progress -> Precondition Failed!
    await expect(
      pm.qc.recordFinalInspection({
        workOrderId: 101,
        result: "pass",
      })
    ).rejects.toThrow("توجد 1 تذكرة إعادة عمل لم تكتمل بعد");
  });

  it("verifies completed rework tickets upon a new successful QC Pass", async () => {
    // Completed ticket waiting for re-inspection
    mockStore.reworkTickets.push({
      id: 10,
      ticketNumber: "RWK-101-01",
      orderId: 50,
      workOrderId: 101,
      qcInspectionId: 1,
      orderDoorId: 1,
      responsibleTeam: "laminating",
      defectType: "قشرة تالفة",
      defectDescription: "وصف العيب",
      status: "completed",
      assignedByStaffUserId: 10,
      assignedAt: Date.now() - 3600_000,
      startedAt: Date.now() - 2000_000,
      completedAt: Date.now() - 500_000,
      resolutionNotes: "تم الإصلاح بنجاح",
      verifiedAt: null,
      verifiedByStaffUserId: null,
      verificationQcInspectionId: null,
      createdAt: Date.now() - 3600_000,
      updatedAt: Date.now() - 500_000,
    });

    const pm = caller(makeStaff(["production_manager"], 10));

    const res = await pm.qc.recordFinalInspection({
      workOrderId: 101,
      result: "pass",
      notes: "تمت إعادة الفحص واجتياز الجودة بنجاح تام",
    });

    expect(res.result).toBe("pass");
    expect(res.qcStatus).toBe("passed");
    expect(res.verifiedTicketsCount).toBe(1);

    const ticket = mockStore.reworkTickets.find((t) => t.id === 10)!;
    expect(ticket.status).toBe("verified");
    expect(ticket.verifiedAt).toBeDefined();
    expect(ticket.verifiedByStaffUserId).toBe(10);
    expect(ticket.verificationQcInspectionId).toBe(res.id);
  });

  it("requires manager notes when passing an order that previously failed without rework tickets", async () => {
    // Historical fail without rework tickets
    mockStore.qcInspections.push({
      id: 5,
      orderNumber: "WO-2026-0101",
      orderSource: "door_order",
      sourceId: 101,
      distributorName: "شركة البصائر",
      totalDoors: 3,
      qcType: "final",
      result: "fail",
      inspector: "مفتش سابق",
      checkItems: null,
      issues: ["عيب تاريخي"],
      photos: 0,
      notes: "ملاحظة قديمة",
      inspectedAt: Date.now() - 100_000,
      createdAt: Date.now() - 100_000,
      updatedAt: Date.now() - 100_000,
    });

    const pm = caller(makeStaff(["production_manager"], 10));

    // Trying to pass without notes -> Rejected!
    await expect(
      pm.qc.recordFinalInspection({
        workOrderId: 101,
        result: "pass",
      })
    ).rejects.toThrow("يوجد فحص جودة فاشل سابق لهذا الطلب بدون تذاكر إصلاح مسجلة");

    // Passing with documented notes -> Allowed
    const passRes = await pm.qc.recordFinalInspection({
      workOrderId: 101,
      result: "pass",
      notes: "تمت مراجعة العيب التاريخي والتأكد من استيفاء المعايير",
    });
    expect(passRes.qcStatus).toBe("passed");
  });

  it("enforces cancellation permissions and rules", async () => {
    mockStore.reworkTickets.push({
      id: 10,
      ticketNumber: "RWK-101-01",
      orderId: 50,
      workOrderId: 101,
      qcInspectionId: 1,
      orderDoorId: 1,
      responsibleTeam: "cutting",
      defectType: "عيب بسيط",
      defectDescription: "وصف",
      status: "assigned",
      assignedByStaffUserId: 10,
      assignedAt: Date.now(),
      startedAt: null,
      completedAt: null,
      resolutionNotes: null,
      verifiedAt: null,
      verifiedByStaffUserId: null,
      verificationQcInspectionId: null,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });

    const cuttingWorker = caller(makeStaff(["cutting"], 21));
    // Cutting worker tries to cancel -> Forbidden
    await expect(
      cuttingWorker.rework.cancelTicket({ ticketId: 10, reason: "إلغاء من العامل" })
    ).rejects.toThrow();

    // Pure Admin (without production_manager) tries to cancel -> Forbidden (QC is delegated to PM)
    const pureAdmin = caller(makeStaff(["admin"], 99));
    await expect(
      pureAdmin.rework.cancelTicket({ ticketId: 10, reason: "إلغاء إداري من مسؤول النظام" })
    ).rejects.toThrow();

    const pm = caller(makeStaff(["production_manager"], 10));

    // Empty or short reason -> Bad request
    await expect(
      pm.rework.cancelTicket({ ticketId: 10, reason: "   " })
    ).rejects.toThrow();

    await expect(
      pm.rework.cancelTicket({ ticketId: 10, reason: "ملغى" })
    ).rejects.toThrow("ألا يقل عن 5 أحرف");

    // PM cancels with valid technical reason
    const cancelled = await pm.rework.cancelTicket({
      ticketId: 10,
      reason: "تم استبدال المقاس بموافقة العميل دون الحاجة لإعادة العمل",
    });
    expect(cancelled.status).toBe("cancelled");
    expect(cancelled.resolutionNotes).toContain("ملغاة بواسطة مدير الإنتاج");
  });

  it("rejects QC Pass when an unresolved cancelled rework ticket exists, even with long notes", async () => {
    mockStore.reworkTickets = [
      {
        id: 20,
        ticketNumber: "RWK-101-20",
        orderId: 50,
        workOrderId: 101,
        qcInspectionId: 1,
        orderDoorId: 1,
        responsibleTeam: "cutting",
        defectType: "عيب مقاس",
        defectDescription: "زيادة 2 مم في العرض",
        status: "assigned",
        assignedByStaffUserId: 10,
        assignedAt: Date.now(),
        startedAt: null,
        completedAt: null,
        resolutionNotes: null,
        verifiedAt: null,
        verifiedByStaffUserId: null,
        verificationQcInspectionId: null,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
    ];

    const pm = caller(makeStaff(["production_manager"], 10));

    // Cancel ticket #20 with valid reason
    await pm.rework.cancelTicket({
      ticketId: 20,
      reason: "تم إلغاء التذكرة بقرار إداري لتجاوز الفحص",
    });

    // Attempting to pass QC even with very detailed, long notes -> Strictly REJECTED!
    await expect(
      pm.qc.recordFinalInspection({
        workOrderId: 101,
        result: "pass",
        notes: "تمت مراجعة العيب الفني بالتفصيل ومطابقته بدقة مع متطلبات العميل والمهندس المشرف واعتماد التنازل الرسمي المفصل",
      })
    ).rejects.toThrow("توجد 1 تذكرة إعادة عمل ملغاة غير محسومة");
  });

  it("rejects QC Pass when one ticket is completed and another ticket is cancelled", async () => {
    mockStore.reworkTickets = [
      {
        id: 21,
        ticketNumber: "RWK-101-21",
        orderId: 50,
        workOrderId: 101,
        qcInspectionId: 1,
        orderDoorId: 1,
        responsibleTeam: "laminating",
        defectType: "قشرة تالفة",
        defectDescription: "وصف العيب",
        status: "completed",
        assignedByStaffUserId: 10,
        assignedAt: Date.now() - 3600_000,
        startedAt: Date.now() - 2000_000,
        completedAt: Date.now() - 500_000,
        resolutionNotes: "تم إصلاح القشرة بالكامل بنجاح",
        verifiedAt: null,
        verifiedByStaffUserId: null,
        verificationQcInspectionId: null,
        createdAt: Date.now() - 3600_000,
        updatedAt: Date.now() - 500_000,
      },
      {
        id: 22,
        ticketNumber: "RWK-101-22",
        orderId: 50,
        workOrderId: 101,
        qcInspectionId: 1,
        orderDoorId: 2,
        responsibleTeam: "cutting",
        defectType: "عيب قص",
        defectDescription: "زيادة في الطول",
        status: "assigned",
        assignedByStaffUserId: 10,
        assignedAt: Date.now(),
        startedAt: null,
        completedAt: null,
        resolutionNotes: null,
        verifiedAt: null,
        verifiedByStaffUserId: null,
        verificationQcInspectionId: null,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
    ];

    const pm = caller(makeStaff(["production_manager"], 10));

    // Cancel ticket #22
    await pm.rework.cancelTicket({
      ticketId: 22,
      reason: "تم إلغاء التذكرة بانتظار التسوية",
    });

    // One is completed, but another is cancelled -> Strictly REJECTED!
    await expect(
      pm.qc.recordFinalInspection({
        workOrderId: 101,
        result: "pass",
        notes: "تم استكمال الإصلاح للدرفة الأولى وتجاوز الثانية بملاحظات مطولة",
      })
    ).rejects.toThrow("توجد 1 تذكرة إعادة عمل ملغاة غير محسومة");
  });

  it("allows QC Pass and verification when all tickets are completed and all quality conditions are met", async () => {
    mockStore.reworkTickets = [
      {
        id: 23,
        ticketNumber: "RWK-101-23",
        orderId: 50,
        workOrderId: 101,
        qcInspectionId: 1,
        orderDoorId: 1,
        responsibleTeam: "laminating",
        defectType: "قشرة تالفة",
        defectDescription: "وصف",
        status: "completed",
        assignedByStaffUserId: 10,
        assignedAt: Date.now() - 3600_000,
        startedAt: Date.now() - 2000_000,
        completedAt: Date.now() - 500_000,
        resolutionNotes: "تم الإصلاح",
        verifiedAt: null,
        verifiedByStaffUserId: null,
        verificationQcInspectionId: null,
        createdAt: Date.now() - 3600_000,
        updatedAt: Date.now() - 500_000,
      },
      {
        id: 24,
        ticketNumber: "RWK-101-24",
        orderId: 50,
        workOrderId: 101,
        qcInspectionId: 1,
        orderDoorId: 2,
        responsibleTeam: "cutting",
        defectType: "عيب قص",
        defectDescription: "وصف",
        status: "completed",
        assignedByStaffUserId: 10,
        assignedAt: Date.now() - 3600_000,
        startedAt: Date.now() - 2000_000,
        completedAt: Date.now() - 500_000,
        resolutionNotes: "تم الإصلاح",
        verifiedAt: null,
        verifiedByStaffUserId: null,
        verificationQcInspectionId: null,
        createdAt: Date.now() - 3600_000,
        updatedAt: Date.now() - 500_000,
      },
    ];

    const pm = caller(makeStaff(["production_manager"], 10));

    // All tickets are completed -> Pass allowed and tickets verified!
    const passRes = await pm.qc.recordFinalInspection({
      workOrderId: 101,
      result: "pass",
      notes: "تمت إعادة فحص جميع الدرف بعد اكتمال الإصلاحات واجتياز الجودة",
    });

    expect(passRes.result).toBe("pass");
    expect(passRes.qcStatus).toBe("passed");
    expect(passRes.verifiedTicketsCount).toBe(2);

    expect(mockStore.reworkTickets.every((t) => t.status === "verified")).toBe(true);
  });

  it("prevents recording QC Fail without defects to ensure rework tickets are always created", async () => {
    const pm = caller(makeStaff(["production_manager"], 10));

    // Direct API attempt to record fail without defects -> Rejected!
    await expect(
      pm.qc.recordFinalInspection({
        workOrderId: 101,
        result: "fail",
        issues: ["عيب ظاهري"],
        notes: "مرفوض بالجملة",
      })
    ).rejects.toThrow("عند عدم اجتياز فحص الجودة، يلزم توثيق عيب واحد على الأقل وتحديد الفريق المسؤول");

    // Recording fail with valid defects -> Creates rework tickets atomically
    const failRes = await pm.qc.recordFinalInspection({
      workOrderId: 101,
      result: "fail",
      defects: [
        {
          responsibleTeam: "auto_line",
          defectType: "تفريز الكالون",
          defectDescription: "إزاحة 3 مم في مكان الكالون",
          orderDoorId: 1,
        },
      ],
    });
    expect(failRes.result).toBe("fail");
    expect(failRes.createdTicketsCount).toBe(1);
    expect(mockStore.reworkTickets.some((t) => t.defectType === "تفريز الكالون")).toBe(true);
  });

  it("lists tickets by work order, team, and summary", async () => {
    mockStore.reworkTickets.push(
      {
        id: 1,
        ticketNumber: "RWK-101-01",
        orderId: 50,
        workOrderId: 101,
        qcInspectionId: 1,
        orderDoorId: 1,
        responsibleTeam: "laminating",
        defectType: "عيب كبس",
        defectDescription: "وصف",
        status: "completed",
        assignedByStaffUserId: 10,
        assignedAt: Date.now(),
        startedAt: Date.now(),
        completedAt: Date.now(),
        resolutionNotes: "تم",
        verifiedAt: null,
        verifiedByStaffUserId: null,
        verificationQcInspectionId: null,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
      {
        id: 2,
        ticketNumber: "RWK-101-02",
        orderId: 50,
        workOrderId: 101,
        qcInspectionId: 1,
        orderDoorId: 2,
        responsibleTeam: "cutting",
        defectType: "عيب قص",
        defectDescription: "وصف",
        status: "assigned",
        assignedByStaffUserId: 10,
        assignedAt: Date.now(),
        startedAt: null,
        completedAt: null,
        resolutionNotes: null,
        verifiedAt: null,
        verifiedByStaffUserId: null,
        verificationQcInspectionId: null,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      }
    );

    const pm = caller(makeStaff(["production_manager"], 10));

    // Summary
    const summary = await pm.rework.getSummary({ workOrderId: 101 });
    expect(summary.totalTickets).toBe(2);
    expect(summary.completed).toBe(1);
    expect(summary.assigned).toBe(1);
    expect(summary.unresolvedCount).toBe(2);
    expect(summary.isCleanForQcPass).toBe(false);

    // List by Work Order
    const listWo = await pm.rework.listByWorkOrder({ workOrderId: 101 });
    expect(listWo).toHaveLength(2);

    // List pending reinspection
    const pending = await pm.rework.listPendingReinspection();
    expect(pending).toHaveLength(1);
    expect(pending[0].id).toBe(1);

    // Team query permissions
    const cuttingWorker = caller(makeStaff(["cutting"], 21));
    const cuttingTickets = await cuttingWorker.rework.listByTeam({ team: "cutting" });
    expect(cuttingTickets).toHaveLength(1);

    // Cutting worker cannot query laminating team tickets
    await expect(
      cuttingWorker.rework.listByTeam({ team: "laminating" })
    ).rejects.toThrow("ليست لديك صلاحية استعراض تذاكر فريق laminating");
  });
});
