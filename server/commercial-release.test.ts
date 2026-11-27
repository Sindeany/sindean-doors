/**
 * Unit & Integration tests for Commercial Release Engine (0012)
 * Tests:
 * - Successful release after all conditions met (approved, completed, QC passed, 100% paid).
 * - Partial payment rejection.
 * - Missing or failed QC rejection.
 * - Old pass superseded by new fail rejection.
 * - Rework pass after fail acceptance.
 * - Uncompleted work order rejection.
 * - Role enforcement: sales_coordinator strictly required; admin without coordinator rejected.
 * - Idempotency & duplicate prevention.
 * - Block creating new work orders after commercial release.
 * - Block updating result of saved final QC inspections.
 */
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { resetTestFactorySettings, setTestFactorySettings } from "./test-support/strict-factory-settings.js";
import type { StaffIdentity, StaffRole } from "./staff-sessions.js";

// ── In-Memory Mock Store ─────────────────────────────────────────
type MockDoorOrder = {
  id: number;
  canonicalNumber: string | null;
  customerName: string;
  customerPhone: string;
  commercialStatus: string | null;
  acceptedTotalMinor: bigint | null;
  status: string;
  materialState: string | null;
  totalDoors: number | null;
};

type MockOrderDoor = { id: number; orderId: number; doorNumber: number };

type MockWorkOrder = {
  id: number;
  orderId: number;
  woNumber: string;
  poNumber: string;
  distributorName: string;
  distributorPhone?: string;
  status: string;
  totalDoors: number;
  totalValue?: number;
  startDate?: string;
  dueDate?: string;
  issuedAt?: number;
  priority?: string;
  orderType?: string;
  deptTasks?: any;
  doors?: any;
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
  notes: string | null;
  inspectedAt: number;
  createdAt: number;
  updatedAt: number;
};

type MockPayment = {
  id: number;
  doorOrderId: number;
  amountMinor: bigint;
  idempotencyKey?: string | null;
  reference?: string | null;
  recordedByStaffUserId: number;
  receivedAt: number;
  createdAt: number;
};

type MockCommercialRelease = {
  id: number;
  doorOrderId: number;
  releasedByStaffUserId: number;
  releasedAt: number;
  idempotencyKey: string;
  notes: string | null;
  acceptedTotalMinor: bigint;
  paidTotalMinor: bigint;
  releasedBeforeFullPayment?: boolean;
  overrideReason?: string | null;
  createdAt: number;
};

type MockAuditEvent = {
  id: number;
  eventType: string;
  entityType: string;
  entityId: number;
  canonicalNumber: string | null;
  actorStaffUserId: number | null;
  occurredAt: number;
  beforeJson: any;
  afterJson: any;
};

const store = {
  doorOrders: [] as MockDoorOrder[],
  workOrders: [] as MockWorkOrder[],
  orderDoors: [] as MockOrderDoor[],
  qcInspections: [] as MockQCInspection[],
  orderPayments: [] as MockPayment[],
  unconfirmedPaymentIds: [] as number[],
  commercialReleases: [] as MockCommercialRelease[],
  auditEvents: [] as MockAuditEvent[],
};

const { validateStaffSession, validateAdminSession } = vi.hoisted(() => ({
  validateStaffSession: vi.fn(),
  validateAdminSession: vi.fn(async (t: string | undefined) => t === "valid-admin-token"),
}));

vi.mock("./staff-sessions.js", async () => {
  const actual = await vi.importActual<typeof import("./staff-sessions.js")>("./staff-sessions.js");
  return { ...actual, validateStaffSession };
});

vi.mock("./admin-sessions.js", () => ({
  validateAdminSession,
}));

function boundValues(node: unknown): any[] {
  const values: any[] = [];
  const seen = new Set<unknown>();
  const walk = (n: unknown) => {
    if (n === null || typeof n !== "object") return;
    if (seen.has(n)) return;
    seen.add(n);
    if (Array.isArray(n)) {
      for (const item of n) walk(item);
      return;
    }
    const rec = n as Record<string, unknown>;
    if ("value" in rec && (typeof rec.value === "number" || typeof rec.value === "string")) {
      values.push(rec.value);
    }
    for (const v of Object.values(rec)) walk(v);
  };
  walk(node);
  return values.filter((v) => typeof v === "number" || (typeof v === "string" && v.length > 2));
}

vi.mock("./factory-settings.js", () => import("./test-support/strict-factory-settings.js"));
vi.mock("./db.js", async () => {
  const schema = await import("../drizzle/schema.js");
  const { getTableName } = await import("drizzle-orm");

  function createTx() {
    return {
      select(fields?: unknown) {
        return {
          from(table: unknown) {
            const tableName = getTableName(table as any);
            return {
              where(cond: unknown) {
                const values = boundValues(cond);
                return {
                  for(mode: string) {
                    return {
                      limit: async (lim = 1) => {
                        return executeSelect(tableName, values, lim);
                      },
                      async then(resolve: any) {
                        return resolve(executeSelect(tableName, values, 9999));
                      },
                    };
                  },
                  orderBy(...orderBys: any[]) {
                    return {
                      limit: async (lim = 1) => {
                        return executeSelect(tableName, values, lim, true);
                      },
                    };
                  },
                  limit: async (lim = 1) => {
                    return executeSelect(tableName, values, lim);
                  },
                  async then(resolve: any) {
                    return resolve(executeSelect(tableName, values, 9999));
                  },
                };
              },
            };
          },
        };
      },
      insert(table: unknown) {
        const tableName = getTableName(table as any);
        return {
          values: async (vals: any) => {
            if (tableName === "commercial_releases") {
              const newId = store.commercialReleases.length + 1;
              const rec: MockCommercialRelease = {
                id: newId,
                doorOrderId: vals.doorOrderId,
                releasedByStaffUserId: vals.releasedByStaffUserId,
                releasedAt: vals.releasedAt,
                idempotencyKey: vals.idempotencyKey,
                notes: vals.notes ?? null,
                acceptedTotalMinor: vals.acceptedTotalMinor,
                paidTotalMinor: vals.paidTotalMinor,
                releasedBeforeFullPayment: Boolean(vals.releasedBeforeFullPayment),
                overrideReason: vals.overrideReason ?? null,
                createdAt: vals.createdAt,
              };
              // Mirrors commercial_releases_paid_ck.
              if (!(rec.paidTotalMinor >= rec.acceptedTotalMinor || (rec.releasedBeforeFullPayment && rec.overrideReason))) {
                const err: any = new Error("Check constraint 'commercial_releases_paid_ck' is violated.");
                err.errno = 3819;
                throw err;
              }
              store.commercialReleases.push(rec);
              return [{ insertId: newId }];
            }
            if (tableName === "audit_events") {
              const newId = store.auditEvents.length + 1;
              store.auditEvents.push({ id: newId, ...vals });
              return [{ insertId: newId }];
            }
            if (tableName === "work_orders") {
              const newId = store.workOrders.length + 1;
              store.workOrders.push({ id: newId, ...vals });
              return [{ insertId: newId }];
            }
            if (tableName === "qc_inspections") {
              const newId = store.qcInspections.length + 1;
              store.qcInspections.push({ id: newId, ...vals });
              return [{ insertId: newId }];
            }
            return [{ insertId: 1 }];
          },
        };
      },
      update(table: unknown) {
        const tableName = getTableName(table as any);
        return {
          set(vals: any) {
            return {
              where: async (cond: unknown) => {
                const values = boundValues(cond);
                if (tableName === "qc_inspections" && values[0]) {
                  const target = store.qcInspections.find((q) => q.id === values[0]);
                  if (target) Object.assign(target, vals);
                }
                return [{ affectedRows: 1 }];
              },
            };
          },
        };
      },
      query: {
        workOrders: {
          findMany: async ({ where }: any = {}) => {
            const vals = boundValues(where);
            if (vals[0]) return store.workOrders.filter((w) => w.id === vals[0]);
            return [...store.workOrders];
          },
        },
        qcInspections: {
          findMany: async ({ where }: any = {}) => {
            const vals = boundValues(where);
            if (vals[0]) return store.qcInspections.filter((q) => q.id === vals[0]);
            return [...store.qcInspections];
          },
        },
      },
    };
  }

  function executeSelect(tableName: string, values: any[], limit: number, descOrder = false) {
    if (tableName === "door_orders") {
      let rows = [...store.doorOrders];
      const id = values.find((v) => typeof v === "number");
      if (id != null) rows = rows.filter((d) => d.id === id);
      return rows.slice(0, limit);
    }
    if (tableName === "commercial_releases") {
      let rows = [...store.commercialReleases];
      const id = values.find((v) => typeof v === "number");
      const key = values.find((v) => typeof v === "string" && v.includes("-"));
      if (id != null && key != null) {
        rows = rows.filter((r) => r.doorOrderId === id || r.idempotencyKey === key);
      } else if (id != null) {
        rows = rows.filter((r) => r.doorOrderId === id);
      } else if (key != null) {
        rows = rows.filter((r) => r.idempotencyKey === key);
      }
      return rows.slice(0, limit);
    }
    if (tableName === "work_orders") {
      let rows = [...store.workOrders];
      const id = values.find((v) => typeof v === "number");
      if (id != null) rows = rows.filter((w) => w.orderId === id || w.id === id);
      return rows.slice(0, limit);
    }
    if (tableName === "order_doors") {
      let rows = [...store.orderDoors];
      const id = values.find((v) => typeof v === "number");
      if (id != null) rows = rows.filter((d) => d.orderId === id);
      return rows.slice(0, limit);
    }
    if (tableName === "qc_inspections") {
      let rows = [...store.qcInspections];
      const id = values.find((v) => typeof v === "number");
      if (id != null) {
        rows = rows.filter((q) => q.sourceId === id || q.id === id);
      }
      if (descOrder) {
        rows.sort((a, b) => b.id - a.id);
      }
      return rows.slice(0, limit);
    }
    if (tableName === "order_payments") {
      let rows = [...store.orderPayments];
      const id = values.find((v) => typeof v === "number");
      if (id != null) rows = rows.filter((p) => p.doorOrderId === id);
      return rows.slice(0, limit);
    }
    if (tableName === "order_payment_confirmations") {
      // Payments in this store are confirmed (as the phase 2 migration backfills), unless listed.
      const id = values.find((v) => typeof v === "number");
      return store.orderPayments
        .filter((p) => (id == null || p.doorOrderId === id) && !store.unconfirmedPaymentIds.includes(p.id))
        .map((p) => ({ paymentId: p.id }))
        .slice(0, limit);
    }
    return [];
  }

  const mockDb = {
    ...createTx(),
    async transaction(callback: any) {
      const tx = createTx();
      return await callback(tx);
    },
  };

  return {
    schema,
    pool: {},
    db: mockDb,
  };
});

import { appRouter } from "./routers.js";

function makeStaff(roles: StaffRole[], userId = 20, name = "منسق المبيعات"): StaffIdentity {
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
  if (identity && token) {
    sessions.set(token, identity);
    validateStaffSession.mockImplementation(async (t: string | undefined) => (t ? sessions.get(t) ?? null : null));
  } else {
    validateStaffSession.mockResolvedValue(null);
  }
  return appRouter.createCaller({
    staffToken: token,
    adminToken: identity?.roles.includes("admin") ? "valid-admin-token" : undefined,
    origin: "http://localhost:3000",
  } as any);
}

const VALID_UUID = "3fa85f64-5717-4562-b3fc-2c963f66afa6";
const VALID_UUID_2 = "7a8b9c0d-1234-4567-89ab-cdef01234567";

describe("Commercial Release Engine (0012)", () => {
  beforeEach(() => {
    store.doorOrders = [];
    store.workOrders = [];
    store.orderDoors = [];
    store.qcInspections = [];
    store.orderPayments = [];
    store.unconfirmedPaymentIds = [];
    store.commercialReleases = [];
    store.auditEvents = [];
    sessions.clear();
    vi.clearAllMocks();
  });

  function setupReadyOrder(orderId = 1) {
    store.doorOrders.push({
      id: orderId,
      canonicalNumber: "ORD-2026-0001",
      customerName: "شركة البناء الحديث",
      customerPhone: "0501234567",
      commercialStatus: "approved",
      acceptedTotalMinor: 5000000n, // 50,000 SAR
      status: "in_production",
      materialState: "released",
      totalDoors: 10,
    });

    for (let i = 1; i <= 10; i++) {
      store.orderDoors.push({ id: orderId * 1000 + i, orderId, doorNumber: i });
    }

    store.workOrders.push({
      id: 101,
      orderId,
      woNumber: "WO-2026-0101",
      poNumber: "PO-101",
      distributorName: "شركة البناء الحديث",
      status: "completed",
      totalDoors: 10,
    });

    store.qcInspections.push({
      id: 1,
      orderNumber: "WO-2026-0101",
      orderSource: "door_order",
      sourceId: 101,
      distributorName: "شركة البناء الحديث",
      totalDoors: 10,
      qcType: "final",
      result: "pass",
      inspector: "م. سالم",
      notes: null,
      inspectedAt: Date.now() - 1000,
      createdAt: Date.now() - 1000,
      updatedAt: Date.now() - 1000,
    });

    store.orderPayments.push({
      id: 1,
      doorOrderId: orderId,
      amountMinor: 5000000n, // 50,000 SAR paid (100%)
      recordedByStaffUserId: 5,
      receivedAt: Date.now() - 2000,
      createdAt: Date.now() - 2000,
    });
  }

  it("issues commercial release when all conditions are satisfied", async () => {
    setupReadyOrder(1);
    const coordinator = caller(makeStaff(["sales_coordinator"]));

    const result = await coordinator.commercialRelease.issue({
      orderId: 1,
      idempotencyKey: VALID_UUID,
      notes: "تم التدقيق والمطابقة بالكامل",
    });

    expect(result.id).toBe(1);
    expect(result.doorOrderId).toBe(1);
    expect(result.acceptedTotalMinor).toBe("5000000");
    expect(result.paidTotalMinor).toBe("5000000");
    expect(result.isRetry).toBe(false);
    expect(result.notes).toBe("تم التدقيق والمطابقة بالكامل");

    // Check release saved in store
    expect(store.commercialReleases).toHaveLength(1);
    expect(store.commercialReleases[0].doorOrderId).toBe(1);
    expect(store.commercialReleases[0].idempotencyKey).toBe(VALID_UUID);

    // Check audit event recorded with QC IDs
    expect(store.auditEvents).toHaveLength(1);
    expect(store.auditEvents[0].eventType).toBe("order.commercial_release.issued");
    expect(store.auditEvents[0].entityId).toBe(1);
    expect(store.auditEvents[0].afterJson.qcInspectionIds).toEqual([1]);
    expect(store.auditEvents[0].afterJson.workOrderIds).toEqual([101]);
  });

  it("safe retry: returns existing release when called with same orderId and idempotencyKey", async () => {
    setupReadyOrder(1);
    const coordinator = caller(makeStaff(["sales_coordinator"]));

    const first = await coordinator.commercialRelease.issue({
      orderId: 1,
      idempotencyKey: VALID_UUID,
    });
    expect(first.isRetry).toBe(false);

    const retry = await coordinator.commercialRelease.issue({
      orderId: 1,
      idempotencyKey: VALID_UUID,
    });
    expect(retry.isRetry).toBe(true);
    expect(retry.id).toBe(first.id);
    expect(store.commercialReleases).toHaveLength(1); // No duplicate row
  });

  it("rejects issuing another release with different key for an order already released", async () => {
    setupReadyOrder(1);
    const coordinator = caller(makeStaff(["sales_coordinator"]));

    await coordinator.commercialRelease.issue({
      orderId: 1,
      idempotencyKey: VALID_UUID,
    });

    await expect(
      coordinator.commercialRelease.issue({
        orderId: 1,
        idempotencyKey: VALID_UUID_2,
      })
    ).rejects.toThrow("تم إصدار إذن صرف تجاري لهذا الطلب مسبقاً بمفتاح مختلف");
  });

  it("rejects reusing the same idempotency key for another order", async () => {
    setupReadyOrder(1);
    setupReadyOrder(2);
    const coordinator = caller(makeStaff(["sales_coordinator"]));

    await coordinator.commercialRelease.issue({
      orderId: 1,
      idempotencyKey: VALID_UUID,
    });

    await expect(
      coordinator.commercialRelease.issue({
        orderId: 2,
        idempotencyKey: VALID_UUID,
      })
    ).rejects.toThrow("مفتاح عدم التكرار مستخدم مسبقاً لطلب تجاري آخر");
  });

  it("rejects commercial release when payment is partial (not 100%)", async () => {
    setupReadyOrder(1);
    // Replace payments with only 25,000 SAR (50%)
    store.orderPayments = [
      {
        id: 1,
        doorOrderId: 1,
        amountMinor: 2500000n,
        recordedByStaffUserId: 5,
        receivedAt: Date.now(),
        createdAt: Date.now(),
      },
    ];

    const coordinator = caller(makeStaff(["sales_coordinator"]));
    await expect(
      coordinator.commercialRelease.issue({
        orderId: 1,
        idempotencyKey: VALID_UUID,
      })
    ).rejects.toThrow("لم يكتمل سداد كامل المبلغ المستحق (المتبقي: 25,000.00 ر.س)");
  });

  it("rejects commercial release when work order has no final QC inspection", async () => {
    setupReadyOrder(1);
    store.qcInspections = []; // No QC

    const coordinator = caller(makeStaff(["sales_coordinator"]));
    await expect(
      coordinator.commercialRelease.issue({
        orderId: 1,
        idempotencyKey: VALID_UUID,
      })
    ).rejects.toThrow("أمر التشغيل WO-2026-0101 لم يخضع للفحص النهائي للجودة");
  });

  it("rejects commercial release when latest QC inspection is fail", async () => {
    setupReadyOrder(1);
    store.qcInspections = [
      {
        id: 1,
        orderNumber: "WO-2026-0101",
        orderSource: "door_order",
        sourceId: 101,
        distributorName: "شركة البناء الحديث",
        totalDoors: 10,
        qcType: "final",
        result: "fail",
        inspector: "م. سالم",
        notes: "خدوش في القشرة",
        inspectedAt: Date.now(),
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
    ];

    const coordinator = caller(makeStaff(["sales_coordinator"]));
    await expect(
      coordinator.commercialRelease.issue({
        orderId: 1,
        idempotencyKey: VALID_UUID,
      })
    ).rejects.toThrow("لم يجتز الفحص النهائي للجودة بنجاح");
  });

  it("rejects commercial release when an old pass was superseded by a new fail", async () => {
    setupReadyOrder(1);
    // Add old pass (id 1) and newer fail (id 2)
    store.qcInspections = [
      {
        id: 1,
        orderNumber: "WO-2026-0101",
        orderSource: "door_order",
        sourceId: 101,
        distributorName: "شركة البناء الحديث",
        totalDoors: 10,
        qcType: "final",
        result: "pass",
        inspector: "م. فهد",
        notes: null,
        inspectedAt: Date.now() - 5000,
        createdAt: Date.now() - 5000,
        updatedAt: Date.now() - 5000,
      },
      {
        id: 2,
        orderNumber: "WO-2026-0101",
        orderSource: "door_order",
        sourceId: 101,
        distributorName: "شركة البناء الحديث",
        totalDoors: 10,
        qcType: "final",
        result: "fail",
        inspector: "م. سالم",
        notes: "تم اكتشاف عيب لاحق",
        inspectedAt: Date.now() - 1000,
        createdAt: Date.now() - 1000,
        updatedAt: Date.now() - 1000,
      },
    ];

    const coordinator = caller(makeStaff(["sales_coordinator"]));
    await expect(
      coordinator.commercialRelease.issue({
        orderId: 1,
        idempotencyKey: VALID_UUID,
      })
    ).rejects.toThrow("لم يجتز الفحص النهائي للجودة بنجاح");
  });

  it("accepts commercial release after fail was superseded by new pass (rework passed)", async () => {
    setupReadyOrder(1);
    // Add initial fail (id 1), followed by rework pass (id 2)
    store.qcInspections = [
      {
        id: 1,
        orderNumber: "WO-2026-0101",
        orderSource: "door_order",
        sourceId: 101,
        distributorName: "شركة البناء الحديث",
        totalDoors: 10,
        qcType: "final",
        result: "fail",
        inspector: "م. سالم",
        notes: "إعادة عمل",
        inspectedAt: Date.now() - 5000,
        createdAt: Date.now() - 5000,
        updatedAt: Date.now() - 5000,
      },
      {
        id: 2,
        orderNumber: "WO-2026-0101",
        orderSource: "door_order",
        sourceId: 101,
        distributorName: "شركة البناء الحديث",
        totalDoors: 10,
        qcType: "final",
        result: "pass",
        inspector: "م. سالم",
        notes: "تم اجتياز الفحص بعد الإصلاح",
        inspectedAt: Date.now() - 1000,
        createdAt: Date.now() - 1000,
        updatedAt: Date.now() - 1000,
      },
    ];

    const coordinator = caller(makeStaff(["sales_coordinator"]));
    const res = await coordinator.commercialRelease.issue({
      orderId: 1,
      idempotencyKey: VALID_UUID,
    });
    expect(res.id).toBe(1);
    expect(res.isRetry).toBe(false);
    expect(store.auditEvents[0].afterJson.qcInspectionIds).toEqual([2]);
  });

  it("rejects commercial release when an active work order is uncompleted", async () => {
    setupReadyOrder(1);
    // Set work order to in_progress
    store.workOrders[0].status = "in_progress";

    const coordinator = caller(makeStaff(["sales_coordinator"]));
    await expect(
      coordinator.commercialRelease.issue({
        orderId: 1,
        idempotencyKey: VALID_UUID,
      })
    ).rejects.toThrow("يوجد أوامر تشغيل غير مكتملة التصنيع (WO-2026-0101)");
  });

  it("ignores cancelled work orders if remaining work orders are completed and passed QC", async () => {
    setupReadyOrder(1);
    // Add a second work order that was cancelled
    store.workOrders.push({
      id: 102,
      orderId: 1,
      woNumber: "WO-2026-0102",
      poNumber: "PO-102",
      distributorName: "شركة البناء الحديث",
      status: "cancelled",
      totalDoors: 2,
    });

    const coordinator = caller(makeStaff(["sales_coordinator"]));
    const res = await coordinator.commercialRelease.issue({
      orderId: 1,
      idempotencyKey: VALID_UUID,
    });
    expect(res.id).toBe(1);
  });

  it("rejects commercial release if all work orders are cancelled", async () => {
    setupReadyOrder(1);
    store.workOrders[0].status = "cancelled";

    const coordinator = caller(makeStaff(["sales_coordinator"]));
    await expect(
      coordinator.commercialRelease.issue({
        orderId: 1,
        idempotencyKey: VALID_UUID,
      })
    ).rejects.toThrow("لا توجد أوامر تشغيل مؤهلة (غير ملغاة) للطلب");
  });

  // ── P0 Phase 1: material release + door-count integrity ─────────
  function expectNoReleaseWrites() {
    expect(store.commercialReleases).toHaveLength(0);
    expect(store.auditEvents).toHaveLength(0);
  }

  it("rejects commercial release when materials are not released, with no writes", async () => {
    for (const materialState of ["not_started", "pending_materials", "partially_reserved", "fully_reserved", null]) {
      store.doorOrders = [];
      store.workOrders = [];
      store.orderDoors = [];
      store.qcInspections = [];
      store.orderPayments = [];
      setupReadyOrder(1);
      store.doorOrders[0].materialState = materialState;

      const coordinator = caller(makeStaff(["sales_coordinator"]));
      await expect(
        coordinator.commercialRelease.issue({ orderId: 1, idempotencyKey: VALID_UUID })
      ).rejects.toThrow("قبل صرف المواد");
      expectNoReleaseWrites();
    }
  });

  it("rejects commercial release when registered doors differ from the contract count", async () => {
    setupReadyOrder(1);
    store.orderDoors = store.orderDoors.slice(0, 7); // 7 registered, contract = 10

    const coordinator = caller(makeStaff(["sales_coordinator"]));
    await expect(
      coordinator.commercialRelease.issue({ orderId: 1, idempotencyKey: VALID_UUID })
    ).rejects.toThrow("عدد الأبواب المسجلة (7) لا يطابق العدد التعاقدي (10)");
    expectNoReleaseWrites();
  });

  it("rejects commercial release when more doors are registered than the contract", async () => {
    setupReadyOrder(1);
    store.orderDoors.push({ id: 1999, orderId: 1, doorNumber: 11 });

    const coordinator = caller(makeStaff(["sales_coordinator"]));
    await expect(
      coordinator.commercialRelease.issue({ orderId: 1, idempotencyKey: VALID_UUID })
    ).rejects.toThrow("عدد الأبواب المسجلة (11) لا يطابق العدد التعاقدي (10)");
    expectNoReleaseWrites();
  });

  it("rejects commercial release when active work-order doors differ from the contract", async () => {
    setupReadyOrder(1);
    store.workOrders[0].totalDoors = 8; // contract 10, registered 10, work orders 8

    const coordinator = caller(makeStaff(["sales_coordinator"]));
    await expect(
      coordinator.commercialRelease.issue({ orderId: 1, idempotencyKey: VALID_UUID })
    ).rejects.toThrow("أوامر التشغيل النشطة (8) لا يطابق العدد التعاقدي (10)");
    expectNoReleaseWrites();
  });

  it("accepts a contract split across several active work orders that sums to the contract count", async () => {
    setupReadyOrder(1);
    store.workOrders[0].totalDoors = 6;
    store.workOrders.push({
      id: 102,
      orderId: 1,
      woNumber: "WO-2026-0102",
      poNumber: "PO-102",
      distributorName: "شركة البناء الحديث",
      status: "completed",
      totalDoors: 4,
    });
    store.qcInspections.push({
      ...store.qcInspections[0],
      id: 2,
      orderNumber: "WO-2026-0102",
      sourceId: 102,
      totalDoors: 4,
    });

    const coordinator = caller(makeStaff(["sales_coordinator"]));
    const res = await coordinator.commercialRelease.issue({ orderId: 1, idempotencyKey: VALID_UUID });
    expect(res.id).toBe(1);
    expect(store.commercialReleases).toHaveLength(1);
  });

  it("rejects commercial release when the contract door count is missing", async () => {
    setupReadyOrder(1);
    store.doorOrders[0].totalDoors = null;

    const coordinator = caller(makeStaff(["sales_coordinator"]));
    await expect(
      coordinator.commercialRelease.issue({ orderId: 1, idempotencyKey: VALID_UUID })
    ).rejects.toThrow("عدد الأبواب التعاقدي للطلب غير محدد أو غير صالح");
    expectNoReleaseWrites();
  });

  it("rejects commercial release when an active work order has an invalid totalDoors", async () => {
    for (const bad of [0, -2, 2.5, null, Number.NaN]) {
      store.doorOrders = [];
      store.workOrders = [];
      store.orderDoors = [];
      store.qcInspections = [];
      store.orderPayments = [];
      setupReadyOrder(1);
      store.workOrders[0].totalDoors = bad as unknown as number;

      const coordinator = caller(makeStaff(["sales_coordinator"]));
      await expect(
        coordinator.commercialRelease.issue({ orderId: 1, idempotencyKey: VALID_UUID })
      ).rejects.toThrow("عدد الأبواب في أمر التشغيل WO-2026-0101 غير صالح");
      expectNoReleaseWrites();
    }
  });

  it("an invalid total on a split work order is not masked by a sum that equals the contract", async () => {
    setupReadyOrder(1);
    store.workOrders[0].totalDoors = 12; // valid
    store.workOrders.push({
      id: 102,
      orderId: 1,
      woNumber: "WO-2026-0102",
      poNumber: "PO-102",
      distributorName: "شركة البناء الحديث",
      status: "completed",
      totalDoors: -2, // 12 + (-2) = 10 would wrongly match the contract
    });
    store.qcInspections.push({ ...store.qcInspections[0], id: 2, orderNumber: "WO-2026-0102", sourceId: 102 });

    const coordinator = caller(makeStaff(["sales_coordinator"]));
    await expect(
      coordinator.commercialRelease.issue({ orderId: 1, idempotencyKey: VALID_UUID })
    ).rejects.toThrow("عدد الأبواب في أمر التشغيل WO-2026-0102 غير صالح");
    expectNoReleaseWrites();
  });

  it("ignores totalDoors of cancelled work orders when validating", async () => {
    setupReadyOrder(1);
    store.workOrders.push({
      id: 102,
      orderId: 1,
      woNumber: "WO-2026-0102",
      poNumber: "PO-102",
      distributorName: "شركة البناء الحديث",
      status: "cancelled",
      totalDoors: 0,
    });
    const coordinator = caller(makeStaff(["sales_coordinator"]));
    const res = await coordinator.commercialRelease.issue({ orderId: 1, idempotencyKey: VALID_UUID });
    expect(res.id).toBe(1);
  });

  it("eligibility query reports an invalid work-order door count", async () => {
    setupReadyOrder(1);
    store.workOrders[0].totalDoors = 0;
    const coordinator = caller(makeStaff(["sales_coordinator"]));
    const elig = await coordinator.commercialRelease.eligibility({ orderId: 1 });
    expect(elig.canIssue).toBe(false);
    expect(elig.doors.isConsistent).toBe(false);
    expect(elig.ineligibilityReasons).toContain(
      "عدد الأبواب في أمر التشغيل WO-2026-0101 غير صالح (يجب أن يكون عدداً صحيحاً موجباً)"
    );
  });

  it("eligibility query explains material and door-count ineligibility", async () => {
    setupReadyOrder(1);
    store.doorOrders[0].materialState = "fully_reserved";
    store.orderDoors = store.orderDoors.slice(0, 3);
    store.workOrders[0].totalDoors = 9;

    const coordinator = caller(makeStaff(["sales_coordinator"]));
    const elig = await coordinator.commercialRelease.eligibility({ orderId: 1 });

    expect(elig.canIssue).toBe(false);
    expect(elig.materialState).toBe("fully_reserved");
    expect(elig.doors).toEqual({
      contractTotalDoors: 10,
      registeredDoors: 3,
      activeWorkOrderDoors: 9,
      isConsistent: false,
    });
    expect(elig.ineligibilityReasons).toEqual(
      expect.arrayContaining([
        expect.stringContaining("لم يتم صرف المواد"),
        "عدد الأبواب المسجلة (3) لا يطابق العدد التعاقدي (10)",
        "إجمالي الأبواب في أوامر التشغيل النشطة (9) لا يطابق العدد التعاقدي (10)",
      ])
    );
    expectNoReleaseWrites();
  });

  it("eligibility query reports consistent doors for a ready order", async () => {
    setupReadyOrder(1);
    const coordinator = caller(makeStaff(["sales_coordinator"]));
    const elig = await coordinator.commercialRelease.eligibility({ orderId: 1 });
    expect(elig.materialState).toBe("released");
    expect(elig.doors).toEqual({
      contractTotalDoors: 10,
      registeredDoors: 10,
      activeWorkOrderDoors: 10,
      isConsistent: true,
    });
  });

  it("rejects admin caller if they do not hold sales_coordinator role", async () => {
    setupReadyOrder(1);
    // Admin without sales_coordinator
    const adminOnly = caller(makeStaff(["admin"]));

    await expect(
      adminOnly.commercialRelease.issue({
        orderId: 1,
        idempotencyKey: VALID_UUID,
      })
    ).rejects.toThrow("ليست لديك صلاحية هذا الإجراء");
  });

  it("allows user holding both admin and sales_coordinator roles", async () => {
    setupReadyOrder(1);
    const adminAndCoord = caller(makeStaff(["admin", "sales_coordinator"]));

    const res = await adminAndCoord.commercialRelease.issue({
      orderId: 1,
      idempotencyKey: VALID_UUID,
    });
    expect(res.id).toBe(1);
  });

  it("eligibility query returns detailed status and reasons when order is not ready", async () => {
    setupReadyOrder(1);
    // Make payment partial
    store.orderPayments[0].amountMinor = 2000000n; // 20,000 SAR

    const coordinator = caller(makeStaff(["sales_coordinator"]));
    const elig = await coordinator.commercialRelease.eligibility({ orderId: 1 });

    expect(elig.canIssue).toBe(false);
    expect(elig.alreadyReleased).toBe(false);
    expect(elig.financials.fullyPaid).toBe(false);
    expect(elig.financials.remainingMinor).toBe("3000000");
    expect(elig.ineligibilityReasons).toContain(
      "لم يكتمل سداد كامل المبلغ المستحق (المتبقي: 30,000.00 ر.س)"
    );
  });

  it("eligibility query returns canIssue = true when order is ready", async () => {
    setupReadyOrder(1);
    const coordinator = caller(makeStaff(["sales_coordinator"]));
    const elig = await coordinator.commercialRelease.eligibility({ orderId: 1 });

    expect(elig.canIssue).toBe(true);
    expect(elig.alreadyReleased).toBe(false);
    expect(elig.ineligibilityReasons).toHaveLength(0);
    expect(elig.financials.fullyPaid).toBe(true);
    expect(elig.production.isComplete).toBe(true);
    expect(elig.qc.isAllPassed).toBe(true);
  });

  it("blocks creating new work orders after commercial release is issued", async () => {
    setupReadyOrder(1);
    const coordinator = caller(makeStaff(["sales_coordinator"]));

    await coordinator.commercialRelease.issue({
      orderId: 1,
      idempotencyKey: VALID_UUID,
    });

    const admin = caller(makeStaff(["admin"]));
    await expect(
      admin.workOrders.create({
        orderId: 1,
        startDate: "2026-11-01",
        dueDate: "2026-11-15",
        priority: "normal",
        supervisorName: "مشرف",
      })
    ).rejects.toThrow("لا يمكن إنشاء أمر تشغيل جديد لطلب صدر له إذن صرف تجاري");
  });

  it("blocks modifying saved final QC inspection via qc.updateResult", async () => {
    setupReadyOrder(1);
    const manager = caller(makeStaff(["production_manager"]));

    await expect(
      manager.qc.updateResult({
        id: 1, // Final QC inspection
        result: "fail",
        notes: "محاولة تغيير",
      })
    ).rejects.toThrow("لا يمكن تعديل نتيجة فحص جودة نهائي محفوظ؛ يجب تسجيل فحص جودة جديد");
  });

  it("blocks creating final QC inspection directly via qc.create", async () => {
    const manager = caller(makeStaff(["production_manager"]));

    await expect(
      manager.qc.create({
        orderNumber: "WO-2026-0101",
        distributorName: "شركة البناء الحديث",
        totalDoors: 1,
        qcType: "final", // Attempting final QC via create
      })
    ).rejects.toThrow("لا يمكن إنشاء فحص نهائي عبر هذا الإجراء؛ استخدم recordFinalInspection");
  });

  describe("productionMaterialGate on commercial release", () => {
    afterEach(() => resetTestFactorySettings());

  it("warn: releases an order whose materials are not issued, records the state, and shows a warning", async () => {
    setTestFactorySettings({ productionMaterialGate: "warn" });
    store.auditEvents = [];
    setupReadyOrder(1);
    store.doorOrders[0].materialState = "fully_reserved";
    const coordinator = caller(makeStaff(["sales_coordinator"]));
    const eligibility = await coordinator.commercialRelease.eligibility({ orderId: 1 });
    expect(eligibility.canIssue).toBe(true);
    expect(eligibility.warnings.join(" ")).toContain("لم يتم صرف المواد");
    const result = await coordinator.commercialRelease.issue({ orderId: 1, idempotencyKey: VALID_UUID });
    expect(result.isRetry).toBe(false);
    const audit = store.auditEvents.find((event) => event.eventType === "order.commercial_release.issued");
    expect(audit?.afterJson.materialState).toBe("fully_reserved");
  });

  it("off: no warning and no block", async () => {
    setTestFactorySettings({ productionMaterialGate: "off" });
    setupReadyOrder(1);
    store.doorOrders[0].materialState = "pending_materials";
    const eligibility = await caller(makeStaff(["sales_coordinator"])).commercialRelease.eligibility({ orderId: 1 });
    expect(eligibility.canIssue).toBe(true);
    expect(eligibility.warnings).toEqual([]);
  });

  it("warn never waives final QC", async () => {
    setTestFactorySettings({ productionMaterialGate: "warn" });
    setupReadyOrder(1);
    store.doorOrders[0].materialState = "pending_materials";
    store.qcInspections = [];
    await expect(
      caller(makeStaff(["sales_coordinator"])).commercialRelease.issue({ orderId: 1, idempotencyKey: VALID_UUID })
    ).rejects.toThrow("لم يخضع للفحص النهائي للجودة");
  });
});

  describe("release before full payment (phase 2)", () => {
    afterEach(() => resetTestFactorySettings());
    const REASON = "عميل حكومي بخطاب اعتماد مالي موقّع";

    function partiallyPaid() {
      setupReadyOrder(1);
      store.orderPayments[0].amountMinor = 2000000n; // 20,000 of 50,000 SAR
    }

    it("lets an admin release early with a written reason, audited, flagged, and visible as remaining", async () => {
      setTestFactorySettings({ releaseBeforeFullPayment: "admin_with_reason" });
      partiallyPaid();
      const admin = caller(makeStaff(["admin"]));
      const elig = await admin.commercialRelease.eligibility({ orderId: 1 });
      expect(elig.canIssue).toBe(false);
      expect(elig.canIssueBeforeFullPayment).toBe(true);
      const result = await admin.commercialRelease.issueBeforeFullPayment({
        orderId: 1,
        idempotencyKey: VALID_UUID,
        reason: REASON,
      });
      expect(result.releasedBeforeFullPayment).toBe(true);
      expect(store.commercialReleases[0]).toMatchObject({ releasedBeforeFullPayment: true, overrideReason: REASON });
      const audit = store.auditEvents.find((event) => event.eventType === "order.commercial_release.issued");
      expect(audit?.afterJson).toMatchObject({
        releasedBeforeFullPayment: true,
        reason: REASON,
        remainingMinor: "3000000",
      });
      const after = await admin.commercialRelease.getByOrderId({ orderId: 1 });
      expect(after).toMatchObject({ releasedBeforeFullPayment: true, overrideReason: REASON });
    });

    it("refuses when the setting is forbidden, for a coordinator, and for a short reason", async () => {
      partiallyPaid();
      setTestFactorySettings({ releaseBeforeFullPayment: "forbidden" });
      await expect(
        caller(makeStaff(["admin"])).commercialRelease.issueBeforeFullPayment({ orderId: 1, idempotencyKey: VALID_UUID, reason: REASON })
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      setTestFactorySettings({ releaseBeforeFullPayment: "admin_with_reason" });
      await expect(
        caller(makeStaff(["sales_coordinator"])).commercialRelease.issueBeforeFullPayment({
          orderId: 1,
          idempotencyKey: VALID_UUID,
          reason: REASON,
        })
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        caller(makeStaff(["admin"])).commercialRelease.issueBeforeFullPayment({ orderId: 1, idempotencyKey: VALID_UUID, reason: "قصير" })
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(store.commercialReleases).toHaveLength(0);
    });

    it("never waives final QC, and the order is released only once", async () => {
      setTestFactorySettings({ releaseBeforeFullPayment: "admin_with_reason" });
      partiallyPaid();
      store.qcInspections[0].result = "fail";
      const admin = caller(makeStaff(["admin"]));
      expect((await admin.commercialRelease.eligibility({ orderId: 1 })).canIssueBeforeFullPayment).toBe(false);
      await expect(
        admin.commercialRelease.issueBeforeFullPayment({ orderId: 1, idempotencyKey: VALID_UUID, reason: REASON })
      ).rejects.toThrow("لم يجتز الفحص النهائي للجودة");
      store.qcInspections[0].result = "pass";
      await admin.commercialRelease.issueBeforeFullPayment({ orderId: 1, idempotencyKey: VALID_UUID, reason: REASON });
      await expect(
        admin.commercialRelease.issueBeforeFullPayment({ orderId: 1, idempotencyKey: VALID_UUID_2, reason: REASON })
      ).rejects.toMatchObject({ code: "CONFLICT" });
      expect(store.commercialReleases).toHaveLength(1);
    });

    it("keeps the coordinator's normal release refusing an unpaid order", async () => {
      setTestFactorySettings({ releaseBeforeFullPayment: "admin_with_reason" });
      partiallyPaid();
      await expect(
        caller(makeStaff(["sales_coordinator"])).commercialRelease.issue({ orderId: 1, idempotencyKey: VALID_UUID })
      ).rejects.toThrow("لم يكتمل سداد كامل المبلغ المستحق");
    });
  });
});
