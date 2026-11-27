/**
 * Commercial order lifecycle.
 * Procedures run against an in-memory locked order and audit log.
 * InnoDB concurrency is rehearsed separately and is not part of pnpm test.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetTestFactorySettings, setTestFactorySettings } from "./test-support/strict-factory-settings.js";
import * as schema from "../drizzle/schema.js";
import type { StaffIdentity, StaffRole } from "./staff-sessions.js";

type OrderRow = {
  id: number;
  canonicalNumber: string | null;
  commercialStatus: string | null;
  materialState: string;
  status: string;
  priorityAt: number | null;
  reservationAdvancePolicyId: number | null;
  productId: string;
  productName?: string;
  totalDoors: number;
  selections: Record<string, string>;
  dimensions: Record<string, unknown> | null;
  approvedBomRuleSetId: number | null;
  acceptedTotalMinor: bigint | null;
};

type BomRuleRow = {
  id: number;
  ruleSetId: number;
  inventoryItemId: number;
  sortOrder: number;
  enabled: boolean;
  kind: string;
  quantity: number;
  dimensionKey: string | null;
  secondaryDimensionKey: string | null;
  selectionKey: string | null;
  selectionValue: string | null;
  appliesPer: string | null;
  wasteNumerator: number;
  wasteDenominator: number;
  expectedUnit: string;
};

const state = vi.hoisted(() => ({
  orders: new Map<number, OrderRow>(),
  audits: [] as Array<Record<string, unknown>>,
  failAudit: false,
  touched: [] as string[],
  invoiceOrderIds: [] as number[],
  childOrderIds: [] as number[],
  childCanonicalNumbers: [] as string[],
  reservationOrderIds: [] as number[],
  workOrders: [] as Array<{ id: number; orderId: number; woNumber: string; status: string }>,
  payments: [] as Array<{ id: number; doorOrderId: number; amountMinor: bigint }>,
  lineages: [
    {
      id: 1,
      lineageCode: "factory-door",
      scopeKind: "factory",
      productId: null,
      scopeKey: "factory",
    },
  ] as Array<Record<string, unknown>>,
  ruleSets: [
    { id: 1, lineageId: 1, version: 1, status: "published", name: "Door materials" },
  ] as Array<Record<string, unknown>>,
  rules: [
    {
      id: 1,
      ruleSetId: 1,
      inventoryItemId: 1,
      sortOrder: 1,
      enabled: true,
      kind: "fixed_per_order",
      quantity: 1,
      dimensionKey: null,
      secondaryDimensionKey: null,
      selectionKey: null,
      selectionValue: null,
      appliesPer: null,
      wasteNumerator: 0,
      wasteDenominator: 1,
      expectedUnit: "piece",
    },
  ] as BomRuleRow[],
  items: [{ id: 1, unit: "piece", currentQty: 80 }] as Array<Record<string, unknown>>,
}));

const { validateStaffSession } = vi.hoisted(() => ({
  validateStaffSession: vi.fn(),
}));

function clauseValues(clause: unknown): unknown[] {
  const values: unknown[] = [];
  const visit = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    if ("value" in node && "encoder" in node) {
      values.push((node as { value: unknown }).value);
      return;
    }
    const chunks = (node as { queryChunks?: unknown[] }).queryChunks;
    if (Array.isArray(chunks)) chunks.forEach(visit);
  };
  visit(clause);
  return values;
}

function columnPairs(clause: unknown): Array<{ column: string; value: unknown }> {
  const pairs: Array<{ column: string; value: unknown }> = [];
  const visit = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    const record = node as { queryChunks?: unknown[] };
    if (!Array.isArray(record.queryChunks)) return;
    let column = "";
    let value: unknown;
    let hasValue = false;
    for (const chunk of record.queryChunks) {
      if (
        chunk &&
        typeof chunk === "object" &&
        "name" in chunk &&
        "table" in chunk &&
        typeof (chunk as { name?: unknown }).name === "string"
      ) {
        column = (chunk as { name: string }).name;
      }
      if (chunk && typeof chunk === "object" && "encoder" in chunk && "value" in chunk) {
        value = (chunk as { value: unknown }).value;
        hasValue = true;
      }
    }
    if (column && hasValue) pairs.push({ column, value });
    record.queryChunks.forEach(visit);
  };
  visit(clause);
  return pairs;
}

function nextRowId(rows: Array<Record<string, unknown>>): number {
  return rows.reduce((max, row) => Math.max(max, Number(row.id) || 0), 0) + 1;
}

function orderTx() {
  return {
    select() {
      return {
        from(table: unknown) {
          const tableName =
            table === schema.doorOrders
              ? "door_orders"
              : table === schema.auditEvents
                ? "audit_events"
                : table === schema.reservationLines
                  ? "reservation_lines"
                  : table === schema.bomLineages
                    ? "bom_lineages"
                    : table === schema.bomRuleSets
                      ? "bom_rule_sets"
                      : table === schema.bomRules
                        ? "bom_rules"
                        : table === schema.inventoryItems
                          ? "inventory_items"
                          : table === schema.orderPayments
                            ? "order_payments"
                            : table === schema.orderPaymentConfirmations
                              ? "order_payment_confirmations"
                              : table === schema.advancePolicies
                                ? "advance_policies"
                                : "other";
          state.touched.push(`select:${tableName}`);
          return {
            where(clause: unknown) {
              const values = clauseValues(clause);
              const read = async () => {
                if (table === schema.doorOrders) {
                  const id = values.find((value) => typeof value === "number");
                  const row = typeof id === "number" ? state.orders.get(id) : undefined;
                  return row ? [row] : [];
                }
                if (table === schema.bomLineages) {
                  const scope = values.find((value) => typeof value === "string");
                  const id = values.find((value) => typeof value === "number");
                  return state.lineages.filter(
                    (row) =>
                      (scope == null || row.scopeKey === scope) &&
                      (typeof id !== "number" || row.id === id)
                  );
                }
                if (table === schema.bomRuleSets) {
                  const pairs = columnPairs(clause);
                  return state.ruleSets
                    .filter((row) =>
                      pairs.every((pair) => {
                        if (pair.column === "id") return row.id === pair.value;
                        if (pair.column === "lineage_id") return row.lineageId === pair.value;
                        if (pair.column === "rule_set_status") return row.status === pair.value;
                        return true;
                      })
                    )
                    .sort((left, right) => Number(right.version) - Number(left.version));
                }
                if (table === schema.bomRules) {
                  const ruleSetId = values.find((value) => typeof value === "number");
                  return state.rules
                    .filter((row) => row.ruleSetId === ruleSetId)
                    .sort((left, right) => left.sortOrder - right.sortOrder);
                }
                if (table === schema.inventoryItems) {
                  const itemId = values.find((value) => typeof value === "number");
                  return state.items.filter((row) => row.id === itemId);
                }
                if (table === schema.reservationLines) {
                  const orderId = values.find((value) => typeof value === "number");
                  return typeof orderId === "number" && state.reservationOrderIds.includes(orderId)
                    ? [{ id: 1 }]
                    : [];
                }
                if (table === schema.auditEvents) {
                  const entityId = values.find((value) => typeof value === "number");
                  const eventType = values.find(
                    (value) => typeof value === "string" && value.startsWith("order.commercial.")
                  );
                  const matched = state.audits.filter((row) => {
                    if (row.entityType !== "door_order" || row.entityId !== entityId) return false;
                    return eventType == null || row.eventType === eventType;
                  });
                  return matched.slice(0, 1).map((row) => ({ id: 1, ...row }));
                }
                if (table === schema.workOrders) {
                  // The query asks for the order's work orders that are not cancelled.
                  const orderId = values.find((value) => typeof value === "number");
                  return state.workOrders
                    .filter((row) => row.orderId === orderId && row.status !== "cancelled")
                    .map((row) => ({ id: row.id, woNumber: row.woNumber }));
                }
                const numericId = values.find((value) => typeof value === "number");
                const canonical = values.find((value) => typeof value === "string" && value.startsWith("SD-"));
                const blocked =
                  (typeof numericId === "number" && state.childOrderIds.includes(numericId)) ||
                  (typeof canonical === "string" && state.childCanonicalNumbers.includes(canonical));
                return blocked ? [{ id: 1 }] : [];
              };
              const node = {
                for(mode: string) {
                  if (mode !== "update") throw new Error(`expected FOR UPDATE, got ${mode}`);
                  return node;
                },
                orderBy() {
                  return node;
                },
                limit: read,
                then(ok: (rows: unknown[]) => unknown, bad?: (error: unknown) => unknown) {
                  return read().then(ok, bad);
                },
              };
              return node;
            },
          };
        },
      };
    },
    update(table: unknown) {
      return {
        set(values: Record<string, unknown>) {
          return {
            async where(clause: unknown) {
              if (table === schema.bomRuleSets) {
                const id = clauseValues(clause).find((value) => typeof value === "number");
                const row = state.ruleSets.find((entry) => entry.id === id);
                if (!row) throw new Error("missing rule set");
                Object.assign(row, values);
                return;
              }
              if (table !== schema.doorOrders) {
                throw new Error("lifecycle updated an unexpected table");
              }
              const id = clauseValues(clause).find((value) => typeof value === "number");
              const row = typeof id === "number" ? state.orders.get(id) : undefined;
              if (!row) throw new Error("missing locked order");
              if ("canonicalNumber" in values || "canonical_number" in values) {
                throw new Error("canonical number was included in the update");
              }
              if (values.commercialStatus !== undefined) {
                row.commercialStatus = String(values.commercialStatus);
              }
              if (values.materialState !== undefined) {
                row.materialState = String(values.materialState);
              }
              if (values.status !== undefined) row.status = String(values.status);
              if ("priorityAt" in values) {
                row.priorityAt = values.priorityAt == null ? null : Number(values.priorityAt);
              }
              if ("approvedBomRuleSetId" in values) {
                row.approvedBomRuleSetId =
                  values.approvedBomRuleSetId == null ? null : Number(values.approvedBomRuleSetId);
              }
              for (const key of ["rejectionReason", "rejectedAt", "rejectedByStaffUserId", "cancelReason"]) {
                if (key in values) (row as Record<string, unknown>)[key] = values[key];
              }
            },
          };
        },
      };
    },
    insert(table: unknown) {
      return {
        async values(row: Record<string, unknown>) {
          if (table === schema.auditEvents) {
            if (state.failAudit) throw new Error("forced audit failure");
            state.audits.push(row);
            return [{ insertId: state.audits.length }];
          }
          if (table === schema.bomRuleSets) {
            const id = nextRowId(state.ruleSets);
            state.ruleSets.push({ ...row, id });
            return [{ insertId: id }];
          }
          if (table === schema.bomRules) {
            const id = nextRowId(state.rules as unknown as Array<Record<string, unknown>>);
            state.rules.push({ ...(row as unknown as BomRuleRow), id });
            return [{ insertId: id }];
          }
          throw new Error("lifecycle inserted an unexpected table");
        },
      };
    },
    delete(table: unknown) {
      return {
        async where(clause: unknown) {
          if (table === schema.bomRules) {
            const ruleSetId = clauseValues(clause).find((value) => typeof value === "number");
            state.rules = state.rules.filter((row) => row.ruleSetId !== ruleSetId);
            return;
          }
          if (table !== schema.doorOrders) throw new Error("unexpected delete");
          const id = clauseValues(clause).find((value) => typeof value === "number");
          if (typeof id === "number") state.orders.delete(id);
        },
      };
    },
  };
}

vi.mock("./staff-sessions.js", async () => {
  const actual = await vi.importActual<typeof import("./staff-sessions.js")>(
    "./staff-sessions.js"
  );
  return { ...actual, validateStaffSession };
});

vi.mock("./factory-settings.js", () => import("./test-support/strict-factory-settings.js"));
vi.mock("./db.js", async () => {
  const realSchema = await import("../drizzle/schema.js");
  return {
    schema: realSchema,
    pool: {},
    db: {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [
              {
                id: 1,
                token: "legacy-admin",
                expiresAt: Date.now() + 60_000,
                createdAt: Date.now(),
              },
            ],
          }),
        }),
      }),
      transaction: async (fn: (tx: ReturnType<typeof orderTx>) => Promise<unknown>) => {
        const orders = new Map(
          [...state.orders].map(([id, row]) => [id, { ...row }])
        );
        const audits = state.audits.map((row) => ({ ...row }));
        try {
          return await fn(orderTx());
        } catch (error) {
          state.orders = orders;
          state.audits = audits;
          throw error;
        }
      },
    },
  };
});

vi.mock("./canonical-order-number.js", async () => {
  const actual = await vi.importActual<typeof import("./canonical-order-number.js")>(
    "./canonical-order-number.js"
  );
  return {
    ...actual,
    allocateCanonicalOrderNumber: vi.fn(async () => {
      throw new Error("lifecycle reallocated a canonical number");
    }),
  };
});

vi.mock("./zatca.service.js", () => ({
  createInvoiceFromOrder: vi.fn(async (orderId: number) => {
    state.invoiceOrderIds.push(orderId);
    return { invoiceId: 1, invoiceNumber: "TEST", skipped: true };
  }),
}));

import { appRouter } from "./routers.js";

function staff(roles: StaffRole[], userId = 55): StaffIdentity {
  return {
    userId,
    sessionId: 900,
    name: "موظف اختبار",
    loginName: "lifecycle-test",
    roles,
    expiresAt: Date.now() + 60_000,
  };
}

function seed(partial: Partial<OrderRow> = {}) {
  const id = partial.id ?? 7;
  state.orders.set(id, {
    id,
    canonicalNumber: partial.canonicalNumber ?? "SD-2026-000007",
    commercialStatus: partial.commercialStatus === undefined ? "draft" : partial.commercialStatus,
    materialState: partial.materialState ?? "not_started",
    status: partial.status ?? "new",
    priorityAt: partial.priorityAt ?? null,
    reservationAdvancePolicyId: partial.reservationAdvancePolicyId ?? null,
    productId: partial.productId ?? "interior-door",
    // A manufacturable WPC door by default (width 90, leaf 210, beige): approval now requires the
    // manufacturing-mandatory specification that work-order creation needs.
    productName: partial.productName ?? "باب WPC",
    totalDoors: partial.totalDoors ?? 1,
    selections: partial.selections ?? { color_choice: "beige", frame_color: "same_as_door" },
    dimensions:
      partial.dimensions === undefined ? { width: 90, door_leaf_height: 210 } : partial.dimensions,
    approvedBomRuleSetId: partial.approvedBomRuleSetId ?? null,
    acceptedTotalMinor: partial.acceptedTotalMinor ?? null,
  });
}

const sessions = new Map<string, StaffIdentity>();

function caller(identity: StaffIdentity | null, extra: Record<string, unknown> = {}) {
  const token = identity ? `staff-${identity.userId}-${identity.roles.join(".")}` : undefined;
  if (identity && token) sessions.set(token, identity);
  validateStaffSession.mockImplementation(async (presented: string | undefined) => {
    if (!presented) return null;
    return sessions.get(presented) ?? null;
  });
  return appRouter.createCaller({
    staffToken: token,
    ...extra,
  });
}

beforeEach(() => {
  state.orders = new Map();
  state.audits = [];
  state.failAudit = false;
  state.touched = [];
  state.invoiceOrderIds = [];
  state.childOrderIds = [];
  state.childCanonicalNumbers = [];
  state.reservationOrderIds = [];
  state.workOrders = [];
  state.payments = [];
  state.lineages = [
    { id: 1, lineageCode: "factory-door", scopeKind: "factory", productId: null, scopeKey: "factory" },
  ];
  state.ruleSets = [{ id: 1, lineageId: 1, version: 1, status: "published", name: "Door materials" }];
  state.rules = [
    {
      id: 1,
      ruleSetId: 1,
      inventoryItemId: 1,
      sortOrder: 1,
      enabled: true,
      kind: "fixed_per_order",
      quantity: 1,
      dimensionKey: null,
      secondaryDimensionKey: null,
      selectionKey: null,
      selectionValue: null,
      appliesPer: null,
      wasteNumerator: 0,
      wasteDenominator: 1,
      expectedUnit: "piece",
    },
  ];
  state.items = [{ id: 1, unit: "piece", currentQty: 80 }];
  validateStaffSession.mockReset();
  sessions.clear();
});

describe("commercial lifecycle authorization", () => {
  it("rejects anonymous and legacy-admin sessions", async () => {
    seed();
    await expect(
      caller(null).orders.submitForCoordinatorReview({ orderId: 7 })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(
      caller(null, { adminToken: "legacy-admin" }).orders.approve({ orderId: 7 })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(state.audits).toHaveLength(0);
  });

  it("allows sales roles to submit for coordinator review and denies other roles", async () => {
    seed();
    await expect(
      caller(staff(["sales_person"])).orders.submitForCoordinatorReview({ orderId: 7 })
    ).resolves.toMatchObject({ applied: true, commercialStatus: "coordinator_review" });
    state.orders.get(7)!.commercialStatus = "draft";
    state.audits.length = 0;
    await expect(
      caller(staff(["sales_coordinator"])).orders.submitForCoordinatorReview({ orderId: 7 })
    ).resolves.toMatchObject({ commercialStatus: "coordinator_review" });
    state.orders.get(7)!.commercialStatus = "draft";
    await expect(
      caller(staff(["admin"])).orders.submitForCoordinatorReview({ orderId: 7 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      caller(staff(["stock_manager"])).orders.submitForCoordinatorReview({ orderId: 7 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("allows only a sales coordinator to submit for admin review", async () => {
    seed({ commercialStatus: "coordinator_review" });
    await expect(
      caller(staff(["sales_person"])).orders.submitForAdminReview({ orderId: 7 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      caller(staff(["sales_coordinator"])).orders.submitForAdminReview({ orderId: 7 })
    ).resolves.toMatchObject({ commercialStatus: "admin_review" });
  });

  it("allows only admin to approve or reject", async () => {
    seed({ commercialStatus: "admin_review" });
    await expect(
      caller(staff(["sales_coordinator"])).orders.approve({ orderId: 7 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      caller(staff(["admin"], 55)).orders.approve({
        orderId: 7,
        actorUserId: 999,
        role: "sales_person",
        approvedBy: "عميل",
      } as never)
    ).resolves.toMatchObject({
      applied: true,
      commercialStatus: "approved",
      materialState: "pending_materials",
      canonicalNumber: "SD-2026-000007",
    });
    expect(state.audits[0]).toMatchObject({
      eventType: "order.commercial.approved",
      entityType: "door_order",
      entityId: 7,
      canonicalNumber: "SD-2026-000007",
      actorStaffUserId: 55,
      beforeJson: { commercialStatus: "admin_review", materialState: "not_started" },
      afterJson: { commercialStatus: "approved", materialState: "pending_materials" },
    });
    // The forged actor/role/approver must not reach the audit. Inspect everything except the
    // clock: occurredAt is Date.now() and may legitimately contain the digits "999".
    const { occurredAt: _clock, ...auditWithoutClock } = state.audits[0] as Record<string, unknown>;
    expect(JSON.stringify(auditWithoutClock)).not.toContain("999");
    expect(JSON.stringify(auditWithoutClock)).not.toContain("sales_person");
    expect(JSON.stringify(auditWithoutClock)).not.toContain("عميل");
    // The approval transaction reads door_orders once. The material preparation that runs after
    // the commit starts with a fresh door_orders read; only the approval's footprint is checked here.
    const secondOrderRead = state.touched.indexOf("select:door_orders", state.touched.indexOf("select:door_orders") + 1);
    const approvalTouched = secondOrderRead === -1 ? state.touched : state.touched.slice(0, secondOrderRead);
    expect(
      approvalTouched.every((entry) =>
        [
          "select:door_orders",
          "select:bom_lineages",
          "select:bom_rule_sets",
          "select:bom_rules",
          "select:inventory_items",
          // Phase 2: approval reads the money it shows and enforces (payments, confirmations, policy).
          "select:order_payments",
          "select:order_payment_confirmations",
          "select:advance_policies",
        ].includes(entry)
      )
    ).toBe(true);
    expect(approvalTouched).toContain("select:bom_rule_sets");
  });
});

describe("commercial state machine", () => {
  it("rejects invalid transitions and historical NULL status", async () => {
    const admin = caller(staff(["admin"]));
    seed();
    await expect(admin.orders.approve({ orderId: 7 })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    seed({ commercialStatus: "coordinator_review" });
    await expect(admin.orders.approve({ orderId: 7 })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    seed({ commercialStatus: "approved", materialState: "pending_materials" });
    await expect(admin.orders.reject({ orderId: 7, reason: "سبب اختبار الرفض" })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    seed({ commercialStatus: "rejected" });
    await expect(admin.orders.approve({ orderId: 7 })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    seed({ commercialStatus: "cancelled", materialState: "not_started" });
    await expect(admin.orders.approve({ orderId: 7 })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    seed({ commercialStatus: null });
    await expect(admin.orders.approve({ orderId: 7 })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(state.audits).toHaveLength(0);
    expect(state.orders.get(7)?.commercialStatus).toBeNull();
  });

  it("phase 2: rejects from admin review back to draft without changing material state", async () => {
    seed({ commercialStatus: "admin_review" });
    await expect(
      caller(staff(["admin"])).orders.reject({ orderId: 7, reason: "سبب اختبار الرفض" })
    ).resolves.toMatchObject({
      commercialStatus: "draft",
      materialState: "not_started",
      canonicalNumber: "SD-2026-000007",
    });
  });

  it("cancels only before material reservation", async () => {
    const admin = caller(staff(["admin"]));
    seed({ commercialStatus: "approved", materialState: "pending_materials" });
    await expect(admin.orders.cancel({ orderId: 7, reason: "سبب اختبار الإلغاء" })).resolves.toMatchObject({
      commercialStatus: "cancelled",
      materialState: "not_started",
    });
    seed({ commercialStatus: "approved", materialState: "not_started" });
    state.audits.length = 0;
    await expect(admin.orders.cancel({ orderId: 7, reason: "سبب اختبار الإلغاء" })).resolves.toMatchObject({
      commercialStatus: "cancelled",
      materialState: "not_started",
    });
    for (const materialState of ["partially_reserved", "fully_reserved", "released"]) {
      seed({ commercialStatus: "approved", materialState });
      state.audits.length = 0;
      await expect(admin.orders.cancel({ orderId: 7, reason: "سبب اختبار الإلغاء" })).rejects.toMatchObject({
        code: "CONFLICT",
      });
      expect(state.orders.get(7)?.commercialStatus).toBe("approved");
      expect(state.orders.get(7)?.materialState).toBe(materialState);
      expect(state.audits).toHaveLength(0);
    }
  });

  it("keeps the canonical number through the commercial path and does not allocate another", async () => {
    const sales = caller(staff(["sales_person", "sales_coordinator"]));
    const admin = caller(staff(["admin"]));
    seed();
    await sales.orders.submitForCoordinatorReview({ orderId: 7 });
    await sales.orders.submitForAdminReview({ orderId: 7 });
    await admin.orders.approve({ orderId: 7 });
    expect(state.orders.get(7)?.canonicalNumber).toBe("SD-2026-000007");
    expect(state.audits.map((row) => row.canonicalNumber)).toEqual([
      "SD-2026-000007",
      "SD-2026-000007",
      "SD-2026-000007",
    ]);
  });

  it("does not write a second audit when the same command is repeated", async () => {
    seed({ commercialStatus: "admin_review" });
    const admin = caller(staff(["admin"]));
    await expect(admin.orders.approve({ orderId: 7 })).resolves.toMatchObject({ applied: true });
    await expect(admin.orders.approve({ orderId: 7 })).resolves.toMatchObject({
      applied: false,
      commercialStatus: "approved",
      materialState: "pending_materials",
    });
    expect(state.audits).toHaveLength(1);
  });

  it("rolls the order back when the audit insert fails", async () => {
    seed({ commercialStatus: "admin_review" });
    state.failAudit = true;
    await expect(caller(staff(["admin"])).orders.approve({ orderId: 7 })).rejects.toThrow(
      "forced audit failure"
    );
    expect(state.orders.get(7)).toMatchObject({
      commercialStatus: "admin_review",
      materialState: "not_started",
      canonicalNumber: "SD-2026-000007",
    });
    expect(state.audits).toHaveLength(0);
  });
});

function legacyAdmin() {
  return appRouter.createCaller({ adminToken: "legacy-admin" });
}

describe("approval material invariant and audit idempotency", () => {
  it("approves only from not_started and keeps later material state on retry", async () => {
    const admin = caller(staff(["admin"], 55));
    seed({ commercialStatus: "admin_review", materialState: "not_started" });
    await expect(admin.orders.approve({ orderId: 7 })).resolves.toMatchObject({
      applied: true,
      materialState: "pending_materials",
    });
    state.orders.get(7)!.materialState = "fully_reserved";
    await expect(admin.orders.approve({ orderId: 7, actorUserId: 999 } as never)).resolves.toMatchObject({
      applied: false,
      commercialStatus: "approved",
      materialState: "fully_reserved",
    });
    expect(state.audits).toHaveLength(1);
    expect(state.audits[0]?.actorStaffUserId).toBe(55);
  });

  it("rejects approval when admin review has unexpected material state", async () => {
    const admin = caller(staff(["admin"]));
    for (const materialState of [
      "pending_materials",
      "partially_reserved",
      "fully_reserved",
      "released",
    ]) {
      seed({ commercialStatus: "admin_review", materialState });
      state.audits = [];
      await expect(admin.orders.approve({ orderId: 7 })).rejects.toMatchObject({
        code: "CONFLICT",
      });
      expect(state.orders.get(7)?.commercialStatus).toBe("admin_review");
      expect(state.orders.get(7)?.materialState).toBe(materialState);
      expect(state.audits).toHaveLength(0);
    }
  });

  it("stamps priorityAt once and preserves an existing value", async () => {
    const admin = caller(staff(["admin"], 55));
    seed({ commercialStatus: "admin_review", priorityAt: null });
    const before = Date.now();
    await admin.orders.approve({ orderId: 7 });
    const after = Date.now();
    const stamped = state.orders.get(7)?.priorityAt;
    expect(stamped).toBeGreaterThanOrEqual(before);
    expect(stamped).toBeLessThanOrEqual(after);
    await admin.orders.approve({ orderId: 7 });
    expect(state.orders.get(7)?.priorityAt).toBe(stamped);
    expect(state.audits).toHaveLength(1);

    seed({ id: 8, commercialStatus: "admin_review", priorityAt: 1_700_000_000_000 });
    await admin.orders.approve({ orderId: 8 });
    expect(state.orders.get(8)?.priorityAt).toBe(1_700_000_000_000);
  });

  it("does not stamp priorityAt on rejection", async () => {
    seed({ commercialStatus: "admin_review", priorityAt: null });
    await caller(staff(["admin"])).orders.reject({ orderId: 7, reason: "سبب اختبار الرفض" });
    expect(state.orders.get(7)?.priorityAt).toBeNull();
    expect(state.orders.get(7)?.commercialStatus).toBe("draft");
  });

  it("rejects cancellation after reservation history", async () => {
    seed({
      commercialStatus: "approved",
      materialState: "pending_materials",
      priorityAt: 50,
    });
    state.reservationOrderIds = [7];
    await expect(caller(staff(["admin"])).orders.cancel({ orderId: 7, reason: "سبب اختبار الإلغاء" })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(state.orders.get(7)?.commercialStatus).toBe("approved");
    expect(state.orders.get(7)?.priorityAt).toBe(50);
    expect(state.audits).toHaveLength(0);
  });

  it("refuses to cancel or reject an order that has an active work order, and never cancels it for them", async () => {
    const admin = caller(staff(["admin"]));
    state.workOrders = [{ id: 1, orderId: 7, woNumber: "SD-2026-0001-WO1", status: "issued" }];

    seed({ commercialStatus: "approved", materialState: "not_started" });
    await expect(admin.orders.cancel({ orderId: 7, reason: "سبب اختبار الإلغاء" })).rejects.toMatchObject({
      code: "CONFLICT",
      message: expect.stringContaining("أوامر تشغيل نشطة"),
    });
    expect(state.orders.get(7)?.commercialStatus).toBe("approved");
    expect(state.audits).toHaveLength(0);

    seed({ commercialStatus: "admin_review", materialState: "not_started" });
    await expect(admin.orders.reject({ orderId: 7, reason: "سبب اختبار الرفض" })).rejects.toMatchObject({
      code: "CONFLICT",
      message: expect.stringContaining("أوامر تشغيل نشطة"),
    });
    expect(state.orders.get(7)?.commercialStatus).toBe("admin_review");
    expect(state.audits).toHaveLength(0);

    // The work order itself is never touched.
    expect(state.workOrders[0].status).toBe("issued");
  });

  it("allows cancel and reject when the order has no work orders or only cancelled ones", async () => {
    const admin = caller(staff(["admin"]));
    state.workOrders = [{ id: 1, orderId: 7, woNumber: "SD-2026-0001-WO1", status: "cancelled" }];
    seed({ commercialStatus: "approved", materialState: "not_started" });
    await expect(admin.orders.cancel({ orderId: 7, reason: "سبب اختبار الإلغاء" })).resolves.toMatchObject({
      commercialStatus: "cancelled",
    });
    state.workOrders = [];
    seed({ commercialStatus: "admin_review", materialState: "not_started" });
    state.audits.length = 0;
    await expect(admin.orders.reject({ orderId: 7, reason: "سبب اختبار الرفض" })).resolves.toMatchObject({
      commercialStatus: "draft",
    });
  });

  it("fails closed when the target status has no matching audit", async () => {
    seed({ commercialStatus: "approved", materialState: "pending_materials" });
    await expect(caller(staff(["admin"], 80)).orders.approve({ orderId: 7 })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(state.audits).toHaveLength(0);
    expect(state.orders.get(7)?.materialState).toBe("pending_materials");
    state.audits.push({
      eventType: "order.commercial.approved",
      entityType: "door_order",
      entityId: 7,
      actorStaffUserId: 12,
    });
    await expect(caller(staff(["admin"], 80)).orders.approve({ orderId: 7 })).resolves.toMatchObject({
      applied: false,
    });
    expect(state.audits).toHaveLength(1);
  });
});

describe("legacy status and hard delete", () => {
  it("blocks confirmed and cancelled on a lifecycle order and does not create an invoice", async () => {
    seed({ commercialStatus: "draft" });
    const admin = legacyAdmin();
    await expect(admin.orders.updateStatus({ id: 7, status: "confirmed" })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    await expect(admin.orders.updateStatus({ id: 7, status: "cancelled" })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(state.orders.get(7)?.status).toBe("new");
    expect(state.invoiceOrderIds).toHaveLength(0);
    await expect(admin.orders.updateStatus({ id: 7, status: "reviewing" })).resolves.toEqual({
      success: true,
    });
    expect(state.orders.get(7)?.status).toBe("reviewing");
    expect(state.orders.get(7)?.commercialStatus).toBe("draft");
  });

  it("still confirms a historical row and allows the old invoice path", async () => {
    seed({ commercialStatus: null });
    await expect(
      legacyAdmin().orders.updateStatus({ id: 7, status: "confirmed" })
    ).resolves.toEqual({ success: true });
    expect(state.orders.get(7)?.status).toBe("confirmed");
    expect(state.invoiceOrderIds).toEqual([7]);
  });

  it("hard-deletes only an untouched lifecycle draft", async () => {
    const admin = legacyAdmin();
    seed();
    await expect(admin.orders.delete({ id: 7 })).resolves.toEqual({ success: true });
    expect(state.orders.has(7)).toBe(false);

    for (const commercialStatus of [
      "coordinator_review",
      "admin_review",
      "approved",
      "rejected",
      "cancelled",
    ]) {
      seed({ commercialStatus });
      await expect(admin.orders.delete({ id: 7 })).rejects.toMatchObject({ code: "CONFLICT" });
      expect(state.orders.has(7)).toBe(true);
    }

    seed({ commercialStatus: "approved", materialState: "released" });
    await expect(admin.orders.delete({ id: 7 })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(state.orders.get(7)?.materialState).toBe("released");

    seed();
    state.childOrderIds = [7];
    await expect(admin.orders.delete({ id: 7 })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(state.orders.get(7)?.canonicalNumber).toBe("SD-2026-000007");

    seed({ commercialStatus: null });
    await expect(admin.orders.delete({ id: 7 })).resolves.toEqual({ success: true });
    expect(state.orders.has(7)).toBe(false);
  });
});

describe("commercial approval BOM readiness", () => {
  const admin = () => caller(staff(["admin"], 55));

  async function publishSuccessor(
    sourceRuleSetId: number,
    rules: Array<{
      kind: "linear_dimension" | "fixed_per_order";
      inventoryItemId: number;
      quantity: number;
      dimensionKey?: string;
      wasteNumerator?: number;
      wasteDenominator?: number;
    }>
  ) {
    const next = await admin().bomRules.createNextVersion({ ruleSetId: sourceRuleSetId });
    await admin().bomRules.setRules({ ruleSetId: next.ruleSetId, rules });
    await admin().bomRules.publish({ ruleSetId: next.ruleSetId });
    return next;
  }

  it("blocks approval when the published linear rule cannot count a fractional width", async () => {
    await publishSuccessor(1, [
      { kind: "linear_dimension", inventoryItemId: 1, quantity: 2, dimensionKey: "width" },
    ]);
    seed({
      commercialStatus: "admin_review",
      dimensions: { width: 90.5 },
      acceptedTotalMinor: 5000n,
    });
    state.payments.push({ id: 1, doorOrderId: 7, amountMinor: 1000n });
    await expect(admin().orders.approve({ orderId: 7 })).rejects.toMatchObject({
      code: "CONFLICT",
      message: expect.stringContaining("90.5"),
    });
    expect(state.orders.get(7)).toMatchObject({
      commercialStatus: "admin_review",
      materialState: "not_started",
      approvedBomRuleSetId: null,
      acceptedTotalMinor: 5000n,
      dimensions: { width: 90.5 },
    });
    expect(state.payments).toEqual([{ id: 1, doorOrderId: 7, amountMinor: 1000n }]);
    expect(state.audits.some((row) => row.eventType === "order.commercial.approved")).toBe(false);
    expect(state.items[0]?.currentQty).toBe(80);
    await expect(admin().orders.reject({ orderId: 7, reason: "سبب اختبار الرفض" })).resolves.toMatchObject({
      commercialStatus: "draft",
    });
    expect(state.payments).toHaveLength(1);
    expect(state.orders.get(7)?.dimensions).toEqual({ width: 90.5 });
  });

  it("approves an integer width against the linear rule and binds that published version", async () => {
    const linear = await publishSuccessor(1, [
      { kind: "linear_dimension", inventoryItemId: 1, quantity: 2, dimensionKey: "width" },
    ]);
    seed({ commercialStatus: "admin_review", dimensions: { width: 90, door_leaf_height: 210 } });
    await expect(admin().orders.approve({ orderId: 7 })).resolves.toMatchObject({
      applied: true,
      commercialStatus: "approved",
      materialState: "pending_materials",
    });
    expect(state.orders.get(7)?.approvedBomRuleSetId).toBe(linear.ruleSetId);
    expect(state.audits.at(-1)).toMatchObject({
      eventType: "order.commercial.approved",
      afterJson: expect.objectContaining({ approvedBomRuleSetId: linear.ruleSetId }),
    });
    expect(state.ruleSets.find((row) => row.id === 1)?.status).toBe("published");
  });

  it("refuses a fractional width even when the published rules do not read that dimension", async () => {
    // Before the recovery fix this order was approved and only failed later at work-order creation.
    seed({ commercialStatus: "admin_review", dimensions: { width: 90.5, height: 210.25 } });
    await expect(admin().orders.approve({ orderId: 7 })).rejects.toMatchObject({
      code: "CONFLICT",
      message: expect.stringContaining("كسري"),
    });
    expect(state.orders.get(7)?.commercialStatus).toBe("admin_review");
    expect(state.orders.get(7)?.approvedBomRuleSetId).toBeNull();
    expect(state.orders.get(7)?.dimensions).toEqual({ width: 90.5, height: 210.25 });
  });

  it("refuses to approve an order missing width, leaf height or door color, and approves it once complete", async () => {
    for (const [dimensions, selections, expected] of [
      [{ door_leaf_height: 210 }, { color_choice: "beige" }, "عرض الباب"],
      [{ width: 90 }, { color_choice: "beige" }, "طول الدرفة"],
      [{ width: 90, opening_height: 215 }, { color_choice: "beige" }, "طول الدرفة"],
      [{ width: 90, door_leaf_height: 210 }, {}, "color_choice"],
      [{ width: 90, door_leaf_height: 210 }, { color_choice: "  " }, "color_choice"],
    ] as const) {
      seed({ commercialStatus: "admin_review", dimensions: { ...dimensions }, selections: { ...selections } });
      await expect(admin().orders.approve({ orderId: 7 })).rejects.toMatchObject({
        code: "CONFLICT",
        message: expect.stringContaining(expected),
      });
      expect(state.orders.get(7)?.commercialStatus).toBe("admin_review");
      expect(state.audits.some((row) => row.eventType === "order.commercial.approved")).toBe(false);
    }
    seed({
      commercialStatus: "admin_review",
      dimensions: { width: 90, door_leaf_height: 210 },
      selections: { color_choice: "beige", frame_color: "same_as_door" },
    });
    await expect(admin().orders.approve({ orderId: 7 })).resolves.toMatchObject({
      commercialStatus: "approved",
    });
    expect(state.orders.get(7)?.selections).toEqual({ color_choice: "beige", frame_color: "same_as_door" });
  });

  it("blocks approval when a required dimension is missing or the waste does not divide", async () => {
    const linear = await publishSuccessor(1, [
      { kind: "linear_dimension", inventoryItemId: 1, quantity: 1, dimensionKey: "width" },
    ]);
    seed({ commercialStatus: "admin_review", dimensions: {} });
    await expect(admin().orders.approve({ orderId: 7 })).rejects.toMatchObject({
      code: "CONFLICT",
      message: expect.stringContaining("width"),
    });
    expect(state.orders.get(7)?.commercialStatus).toBe("admin_review");

    await publishSuccessor(linear.ruleSetId, [
      {
        kind: "fixed_per_order",
        inventoryItemId: 1,
        quantity: 1,
        wasteNumerator: 1,
        wasteDenominator: 2,
      },
    ]);
    seed({ commercialStatus: "admin_review", dimensions: { width: 90 } });
    await expect(admin().orders.approve({ orderId: 7 })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(state.orders.get(7)?.approvedBomRuleSetId).toBeNull();
    expect(state.audits.some((row) => row.eventType === "order.commercial.approved")).toBe(false);
  });

  it("does not let sales approve, and a preview does not approve or snapshot", async () => {
    await publishSuccessor(1, [
      { kind: "linear_dimension", inventoryItemId: 1, quantity: 1, dimensionKey: "width" },
    ]);
    seed({ commercialStatus: "draft", dimensions: { width: 90.5 } });
    await expect(
      caller(staff(["sales_person"], 41)).orders.approve({ orderId: 7 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const auditsBefore = state.audits.length;
    await expect(
      caller(staff(["sales_person"], 41)).bomRules.previewOrderReadiness({ orderId: 7 })
    ).resolves.toMatchObject({
      ready: false,
      message: expect.stringContaining("90.5"),
    });
    expect(state.orders.get(7)?.commercialStatus).toBe("draft");
    expect(state.orders.get(7)?.approvedBomRuleSetId).toBeNull();
    expect(state.audits).toHaveLength(auditsBefore);
  });
});

describe("approval when BOM rules cannot be bound (productionMaterialGate)", () => {
  const admin = () => caller(staff(["admin"], 55));
  afterEach(() => resetTestFactorySettings());

  async function publishUnreadableRule() {
    const next = await admin().bomRules.createNextVersion({ ruleSetId: 1 });
    await admin().bomRules.setRules({
      ruleSetId: next.ruleSetId,
      rules: [{ kind: "linear_dimension", inventoryItemId: 1, quantity: 2, dimensionKey: "wall_thickness" }],
    });
    await admin().bomRules.publish({ ruleSetId: next.ruleSetId });
  }

  it("block keeps refusing approval", async () => {
    await publishUnreadableRule();
    seed({ commercialStatus: "admin_review" });
    await expect(admin().orders.approve({ orderId: 7 })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(state.orders.get(7)?.commercialStatus).toBe("admin_review");
  });

  it("warn approves without a binding, records why, and reports the alert", async () => {
    setTestFactorySettings({ productionMaterialGate: "warn" });
    await publishUnreadableRule();
    seed({ commercialStatus: "admin_review" });
    const result = await admin().orders.approve({ orderId: 7 });
    expect(result).toMatchObject({ applied: true, commercialStatus: "approved", materialState: "pending_materials" });
    expect(state.orders.get(7)?.approvedBomRuleSetId).toBeNull();
    const approval = state.audits.find((row) => row.eventType === "order.commercial.approved");
    expect((approval?.afterJson as Record<string, unknown>).bomBindingIssue).toEqual(expect.stringContaining("wall_thickness"));
    expect(result && "materials" in result ? result.materials?.alerts : null).toEqual(["قواعد المواد غير مربوطة"]);
  });

  it("off behaves like warn for approval", async () => {
    setTestFactorySettings({ productionMaterialGate: "off" });
    await publishUnreadableRule();
    seed({ commercialStatus: "admin_review" });
    await expect(admin().orders.approve({ orderId: 7 })).resolves.toMatchObject({ commercialStatus: "approved" });
  });

  it("binds later through the retry once the order can be evaluated, and never rebinds", async () => {
    setTestFactorySettings({ productionMaterialGate: "warn" });
    await publishUnreadableRule();
    seed({ commercialStatus: "admin_review" });
    await admin().orders.approve({ orderId: 7 });
    // The order gains the missing dimension is not possible after approval; publish readable rules instead.
    const next = await admin().bomRules.createNextVersion({ ruleSetId: 2 });
    await admin().bomRules.setRules({
      ruleSetId: next.ruleSetId,
      rules: [{ kind: "fixed_per_door", inventoryItemId: 1, quantity: 1 }],
    });
    await admin().bomRules.publish({ ruleSetId: next.ruleSetId });
    const first = await caller(staff(["production_manager"], 56)).materialRelease.prepare({ orderId: 7 });
    expect(first.binding).toBe("bound");
    expect(state.orders.get(7)?.approvedBomRuleSetId).toBe(next.ruleSetId);
    expect(state.audits.filter((row) => row.eventType === "order.bom_rule_set.bound")).toHaveLength(1);
    const second = await caller(staff(["production_manager"], 56)).materialRelease.prepare({ orderId: 7 });
    expect(second.binding).toBe("already_bound");
    expect(state.audits.filter((row) => row.eventType === "order.bom_rule_set.bound")).toHaveLength(1);
  });

  it("never late-binds an order approved before bindings existed", async () => {
    setTestFactorySettings({ productionMaterialGate: "warn" });
    seed({ commercialStatus: "approved", materialState: "pending_materials" });
    state.audits.push({
      id: 999,
      eventType: "order.commercial.approved",
      entityType: "door_order",
      entityId: 7,
      canonicalNumber: "SD-2026-000007",
      actorStaffUserId: 55,
      occurredAt: 1,
      beforeJson: null,
      afterJson: { commercialStatus: "approved", materialState: "pending_materials" },
    } as never);
    const result = await caller(staff(["production_manager"], 56)).materialRelease.prepare({ orderId: 7 });
    expect(result.binding).toBe("not_bound");
    expect(state.orders.get(7)?.approvedBomRuleSetId).toBeNull();
  });
});

describe("phase 2: rejection back to draft and cancellation with a written reason", () => {
  const admin = () => caller(staff(["admin"], 55));

  it("requires a reason to reject, then returns the order to draft with the reason stored and audited", async () => {
    seed({ commercialStatus: "admin_review" });
    await expect(admin().orders.reject({ orderId: 7 })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(admin().orders.reject({ orderId: 7, reason: " لا " })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(state.orders.get(7)?.commercialStatus).toBe("admin_review");
    await expect(admin().orders.reject({ orderId: 7, reason: "المقاس لا يطابق المخطط" })).resolves.toMatchObject({
      applied: true,
      commercialStatus: "draft",
    });
    const row = state.orders.get(7) as Record<string, unknown>;
    expect(row.rejectionReason).toBe("المقاس لا يطابق المخطط");
    expect(row.rejectedByStaffUserId).toBe(55);
    expect(state.audits.at(-1)).toMatchObject({
      eventType: "order.commercial.rejected",
      beforeJson: { commercialStatus: "admin_review" },
      afterJson: { commercialStatus: "draft", reason: "المقاس لا يطابق المخطط" },
    });
  });

  it("does not reject a draft a second time and lets the coordinator resubmit", async () => {
    seed({ commercialStatus: "admin_review" });
    await admin().orders.reject({ orderId: 7, reason: "المقاس لا يطابق المخطط" });
    await expect(admin().orders.reject({ orderId: 7, reason: "مرة ثانية للاختبار" })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    await expect(
      caller(staff(["sales_coordinator"], 42)).orders.submitForCoordinatorReview({ orderId: 7 })
    ).resolves.toMatchObject({ commercialStatus: "coordinator_review" });
  });

  it("requires a reason to cancel and stores it", async () => {
    seed({ commercialStatus: "approved", materialState: "pending_materials" });
    await expect(admin().orders.cancel({ orderId: 7 })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(admin().orders.cancel({ orderId: 7, reason: "العميل ألغى التعاقد" })).resolves.toMatchObject({
      commercialStatus: "cancelled",
    });
    expect((state.orders.get(7) as Record<string, unknown>).cancelReason).toBe("العميل ألغى التعاقد");
  });

  it.each<StaffRole>(["sales_coordinator", "sales_person", "stock_manager", "production_manager"])(
    "refuses rejection and cancellation to %s",
    async (role) => {
      seed({ commercialStatus: "admin_review" });
      await expect(
        caller(staff([role], 60)).orders.reject({ orderId: 7, reason: "سبب طويل بما يكفي" })
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        caller(staff([role], 60)).orders.cancel({ orderId: 7, reason: "سبب طويل بما يكفي" })
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
  );
});
