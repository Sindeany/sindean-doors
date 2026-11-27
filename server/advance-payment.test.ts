/**
 * Advance payment eligibility.
 * Procedures run against an in-memory locked order, policy, and payment log.
 * InnoDB concurrency is rehearsed separately and is not part of pnpm test.
 */
import { readFileSync, readdirSync } from "fs";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetTestFactorySettings, setTestFactorySettings } from "./test-support/strict-factory-settings.js";
import * as schema from "../drizzle/schema.js";
import type { StaffIdentity, StaffRole } from "./staff-sessions.js";
import {
  ACCEPTED_TOTAL_SET_EVENT,
  ADVANCE_POLICY_PUBLISHED_EVENT,
  ACCEPTED_TOTAL_BELOW_PAYMENTS,
  CONFIRMED_PAYMENT_EXCEEDS_BALANCE,
  CONFIRMED_PAYMENT_REQUIRES_ACCEPTED_TOTAL,
  CONFIRMED_PAYMENT_REQUIRES_APPROVAL,
  PAYMENT_REQUIRES_OPEN_ORDER,
  PAYMENT_REQUIRES_TOTAL,
  CONFIRMED_PAYMENT_SUM_UNVERIFIED,
  MAX_SIGNED_BIGINT,
  ACCEPTED_TOTAL_ALREADY_SET,
  ACCEPTED_TOTAL_RESERVATION_STARTED,
  PAYMENT_DESK_FULLY_PAID,
  PAYMENT_DESK_HISTORY_LIMIT,
  PAYMENT_DESK_PAID_EXCEEDS_TOTAL,
  PAYMENT_RECORDED_EVENT,
  CANONICAL_UUID_PATTERN,
  IDEMPOTENCY_KEY_INVALID,
  IDEMPOTENCY_PAYLOAD_MISMATCH,
  IDEMPOTENCY_WINNER_UNVERIFIED,
  AdvancePaymentError,
  remainingAdvanceMinor,
  requiredAdvanceMinor,
} from "./advance-payment.js";

type OrderRow = {
  id: number;
  canonicalNumber: string | null;
  commercialStatus: string | null;
  materialState: string;
  acceptedTotalMinor: bigint | null;
  approvedBomRuleSetId: number | null;
  paymentStatus: string;
  status: string;
  updatedAt: number;
  customerName: string;
  productName?: string;
  totalDoors?: number;
  selections?: Record<string, string>;
  dimensions?: Record<string, number>;
  contractTotalMinor?: bigint | null;
};

type PolicyRow = {
  id: number;
  requiredAdvanceBps: number;
  publishedByStaffUserId: number;
  publishedAt: number;
  supersededAt: number | null;
  isCurrent: number | null;
};

type PaymentRow = {
  id: number;
  doorOrderId: number;
  amountMinor: bigint;
  reference: string | null;
  idempotencyKey?: string | null;
  recordedByStaffUserId: number;
  receivedAt: number;
  createdAt: number;
};

type AuditRow = Record<string, unknown> & { id: number };

const state = vi.hoisted(() => ({
  orders: new Map<number, OrderRow>(),
  policies: [] as PolicyRow[],
  payments: [] as PaymentRow[],
  audits: [] as AuditRow[],
  orderSets: [] as Array<Record<string, unknown>>,
  policySets: [] as Array<Record<string, unknown>>,
  nextPolicyId: 1,
  nextPaymentId: 1,
  nextAuditId: 1,
  failAudit: false,
  lockOk: true,
  lockAcquires: 0,
  lockReleases: 0,
  touched: [] as string[],
  onOrderLock: null as null | (() => void),
  idempotencyLookupMisses: 0,
  unrelatedDuplicateIndex: null as string | null,
  forceIdempotencyDuplicate: false,
  forceDeadlock: false,
  unconfirmedPaymentIds: [] as number[],
  confirmations: [] as Array<Record<string, unknown>>,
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

/** Column names referenced by a drizzle condition (e.g. ["id"] or ["door_order_id"]). */
function clauseColumns(clause: unknown): string[] {
  const names: string[] = [];
  const visit = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    const record = node as { name?: unknown; columnType?: unknown; queryChunks?: unknown[] };
    if (typeof record.name === "string" && typeof record.columnType === "string") {
      names.push(record.name);
      return;
    }
    if (Array.isArray(record.queryChunks)) record.queryChunks.forEach(visit);
  };
  visit(clause);
  return names;
}

function numericValues(values: unknown[]): number[] {
  return values.filter((value): value is number => typeof value === "number");
}

function takeSnapshot() {
  return {
    orders: new Map([...state.orders].map(([id, row]) => [id, { ...row }])),
    policies: state.policies.map((row) => ({ ...row })),
    payments: state.payments.map((row) => ({ ...row })),
    audits: state.audits.map((row) => ({ ...row })),
    nextPolicyId: state.nextPolicyId,
    nextPaymentId: state.nextPaymentId,
    nextAuditId: state.nextAuditId,
  };
}

function restore(snap: ReturnType<typeof takeSnapshot>) {
  state.orders = snap.orders;
  state.policies = snap.policies;
  state.payments = snap.payments;
  state.audits = snap.audits;
  state.nextPolicyId = snap.nextPolicyId;
  state.nextPaymentId = snap.nextPaymentId;
  state.nextAuditId = snap.nextAuditId;
}

function readRows(table: unknown, clause: unknown): Array<Record<string, unknown>> {
  const values = clauseValues(clause);
  if (table === schema.doorOrders) {
    const canonical = values.find((value) => typeof value === "string");
    const row =
      typeof canonical === "string"
        ? [...state.orders.values()].find((order) => order.canonicalNumber === canonical)
        : state.orders.get(numericValues(values)[0]);
    return row
      ? [
          {
            ...row,
            productId: "interior-door",
            totalDoors: row.totalDoors ?? 1,
            selections: row.selections ?? {},
            dimensions: row.dimensions ?? {},
            approvedBomRuleSetId: row.approvedBomRuleSetId ?? null,
          },
        ]
      : [];
  }
  if (table === schema.bomLineages) {
    const scope = values.find((value) => typeof value === "string");
    if (scope != null && scope !== "factory") return [];
    return [
      { id: 1, lineageCode: "factory-door", scopeKind: "factory", productId: null, scopeKey: "factory" },
    ];
  }
  if (table === schema.bomRuleSets) {
    const status = values.find((value) => value === "published" || value === "draft");
    if (status === "draft") return [];
    const ids = numericValues(values);
    if (status == null && ids.length > 0 && !ids.includes(1)) return [];
    return [{ id: 1, lineageId: 1, version: 1, status: "published", name: "Door materials" }];
  }
  if (table === schema.bomRules) {
    return [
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
  }
  if (table === schema.inventoryItems) {
    return [{ id: 1, unit: "piece", currentQty: 10, reservedQty: 0 }];
  }
  if (table === schema.advancePolicies) {
    return state.policies.filter((row) => row.isCurrent === 1);
  }
  if (table === schema.orderPaymentConfirmations) {
    // Payments in this store count as admin-confirmed (as the phase 2 migration backfills),
    // except the ids a test lists in state.unconfirmedPaymentIds.
    const [orderId, paymentId] = numericValues(values);
    return state.payments
      .filter(
        (row) =>
          (orderId == null || row.doorOrderId === orderId) &&
          (paymentId == null || row.id === paymentId) &&
          !state.unconfirmedPaymentIds.includes(row.id)
      )
      .map((row) => ({ id: row.id, paymentId: row.id }));
  }
  if (table === schema.orderPayments) {
    const key = values.find((value) => typeof value === "string" && CANONICAL_UUID_PATTERN.test(value));
    if (key && state.idempotencyLookupMisses > 0) {
      state.idempotencyLookupMisses -= 1;
      return [];
    }
    if (key != null) {
      return state.payments.filter((row) => row.idempotencyKey === key);
    }
    if (clauseColumns(clause)[0] === "id") {
      const paymentId = numericValues(values)[0];
      return state.payments.filter((row) => row.id === paymentId);
    }
    const orderId = numericValues(values)[0];
    return state.payments.filter((row) => row.doorOrderId === orderId);
  }
  if (table === schema.auditEvents) {
    const eventType = values.find((value) => typeof value === "string" && value.includes("."));
    const entityId = numericValues(values)[0];
    return state.audits.filter((row) => {
      if (entityId != null && row.entityId !== entityId) return false;
      if (eventType != null && row.eventType !== eventType) return false;
      return true;
    });
  }
  if (table === schema.adminSessions) {
    const token = values.find((value) => value === "legacy-admin");
    if (!token) return [];
    return [
      {
        id: 1,
        token: "legacy-admin",
        expiresAt: Date.now() + 60_000,
        createdAt: Date.now(),
      },
    ];
  }
  if (table === schema.inventoryItems || table === schema.inventoryTransactions) {
    throw new Error("advance flow touched inventory");
  }
  throw new Error("unexpected select");
}

function queryFrom(table: unknown) {
  if (table === schema.inventoryItems || table === schema.inventoryTransactions) {
    state.touched.push("inventory");
  }
  state.touched.push(`select:${table === schema.doorOrders ? "door_orders" : "other"}`);
  // Unfiltered reads (admin pending-confirmation list) return every row of the table.
  const all = () => {
    if (table === schema.orderPayments) return state.payments.map((row) => ({ ...row }));
    if (table === schema.orderPaymentConfirmations) {
      return state.payments
        .filter((row) => !state.unconfirmedPaymentIds.includes(row.id))
        .map((row) => ({ paymentId: row.id }));
    }
    throw new Error("unexpected unfiltered select");
  };
  const unfiltered = {
    orderBy() {
      return unfiltered;
    },
    then(onFulfilled: (value: unknown) => unknown, onRejected?: (reason: unknown) => unknown) {
      return Promise.resolve().then(all).then(onFulfilled, onRejected);
    },
  };
  return {
    ...unfiltered,
    where(clause: unknown) {
      const run = async () => readRows(table, clause);
      const chain = {
        for(mode: string) {
          if (mode !== "update") throw new Error(`expected FOR UPDATE, got ${mode}`);
          if (table === schema.doorOrders) state.onOrderLock?.();
          return chain;
        },
        orderBy() {
          return chain;
        },
        limit: async (n: number) => (await run()).slice(0, n),
        then(onFulfilled: (value: unknown) => unknown, onRejected?: (reason: unknown) => unknown) {
          return run().then(onFulfilled, onRejected);
        },
      };
      return chain;
    },
  };
}

function txApi() {
  return {
    select() {
      return { from: queryFrom };
    },
    update(table: unknown) {
      return {
        set(values: Record<string, unknown>) {
          return { where: async (clause: unknown) => applyUpdate(table, values, clause) };
        },
      };
    },
    insert(table: unknown) {
      return { values: async (row: Record<string, unknown>) => applyInsert(table, row) };
    },
    delete() {
      return { where: async () => undefined };
    },
    transaction,
  };
}

async function transaction(fn: (tx: ReturnType<typeof txApi>) => Promise<unknown>) {
  const snap = takeSnapshot();
  try {
    return await fn(txApi());
  } catch (error) {
    restore(snap);
    throw error;
  }
}

function applyUpdate(table: unknown, values: Record<string, unknown>, clause: unknown) {
  const id = numericValues(clauseValues(clause))[0];
  if (table === schema.doorOrders) {
    state.orderSets.push(values);
    const row = state.orders.get(id);
    if (!row) throw new Error("missing locked order");
    if ("canonicalNumber" in values) throw new Error("canonical number was updated");
    if ("acceptedTotalMinor" in values) row.acceptedTotalMinor = values.acceptedTotalMinor as bigint | null;
    if ("contractTotalMinor" in values) row.contractTotalMinor = values.contractTotalMinor as bigint | null;
    if ("commercialStatus" in values) row.commercialStatus = String(values.commercialStatus);
    if ("materialState" in values) row.materialState = String(values.materialState);
    if ("paymentStatus" in values) row.paymentStatus = String(values.paymentStatus);
    if ("status" in values) row.status = String(values.status);
    if ("approvedBomRuleSetId" in values) {
      row.approvedBomRuleSetId =
        values.approvedBomRuleSetId == null ? null : Number(values.approvedBomRuleSetId);
    }
    if ("updatedAt" in values) row.updatedAt = Number(values.updatedAt);
    return;
  }
  if (table === schema.advancePolicies) {
    state.policySets.push(values);
    if ("requiredAdvanceBps" in values) {
      throw new Error("published advance basis points were updated");
    }
    const row = state.policies.find((policy) => policy.id === id);
    if (!row) throw new Error("missing policy");
    if ("isCurrent" in values) row.isCurrent = values.isCurrent as number | null;
    if ("supersededAt" in values) row.supersededAt = values.supersededAt as number | null;
    return;
  }
  if (table === schema.orderPayments) throw new Error("confirmed payment was updated");
  if (table === schema.inventoryItems || table === schema.inventoryTransactions) {
    throw new Error("advance flow touched inventory");
  }
  throw new Error("unexpected update");
}

function applyInsert(table: unknown, row: Record<string, unknown>) {
  if (table === schema.auditEvents) {
    if (state.failAudit) throw new Error("forced audit failure");
    const id = state.nextAuditId++;
    state.audits.push({ id, ...row });
    return { insertId: id };
  }
  if (table === schema.advancePolicies) {
    const id = state.nextPolicyId++;
    state.policies.push({
      id,
      requiredAdvanceBps: Number(row.requiredAdvanceBps),
      publishedByStaffUserId: Number(row.publishedByStaffUserId),
      publishedAt: Number(row.publishedAt),
      supersededAt: (row.supersededAt as number | null) ?? null,
      isCurrent: (row.isCurrent as number | null) ?? null,
    });
    return { insertId: id };
  }
  if (table === schema.orderPayments) {
    if (state.forceDeadlock) {
      const driver = new Error("Deadlock found when trying to get lock; try restarting transaction");
      (driver as Error & { errno: number; code: string; sqlState: string }).errno = 1213;
      (driver as Error & { errno: number; code: string; sqlState: string }).code = "ER_LOCK_DEADLOCK";
      (driver as Error & { errno: number; code: string; sqlState: string }).sqlState = "40001";
      const wrapped = new Error("Failed query: insert");
      wrapped.cause = driver;
      throw wrapped;
    }
    if (state.forceIdempotencyDuplicate) {
      const err: any = new Error(
        "Duplicate entry 'forced' for key 'order_payments_idempotency_key_uq'"
      );
      err.code = "ER_DUP_ENTRY";
      err.errno = 1062;
      throw err;
    }
    if (state.unrelatedDuplicateIndex) {
      const err: any = new Error(`Duplicate entry 'other' for key '${state.unrelatedDuplicateIndex}'`);
      err.code = "ER_DUP_ENTRY";
      err.errno = 1062;
      throw err;
    }
    if (row.idempotencyKey != null) {
      const dup = state.payments.find((p) => p.idempotencyKey === row.idempotencyKey);
      if (dup) {
        const err: any = new Error("Duplicate entry 'dup' for key 'order_payments_idempotency_key_uq'");
        err.code = "ER_DUP_ENTRY";
        err.errno = 1062;
        throw err;
      }
    }
    const id = state.nextPaymentId++;
    state.payments.push({
      id,
      doorOrderId: Number(row.doorOrderId),
      amountMinor: row.amountMinor as bigint,
      reference: (row.reference as string | null) ?? null,
      idempotencyKey: (row.idempotencyKey as string | null) ?? null,
      recordedByStaffUserId: Number(row.recordedByStaffUserId),
      receivedAt: Number(row.receivedAt),
      createdAt: Number(row.createdAt),
    });
    return { insertId: id };
  }
  if (table === schema.orderPaymentConfirmations) {
    state.confirmations.push({ ...row });
    state.unconfirmedPaymentIds = state.unconfirmedPaymentIds.filter((id) => id !== Number(row.paymentId));
    return { insertId: state.confirmations.length };
  }
  if (table === schema.inventoryItems || table === schema.inventoryTransactions) {
    throw new Error("advance flow touched inventory");
  }
  throw new Error("unexpected insert");
}

vi.mock("./staff-sessions.js", async () => {
  const actual = await vi.importActual<typeof import("./staff-sessions.js")>("./staff-sessions.js");
  return { ...actual, validateStaffSession };
});

vi.mock("drizzle-orm/mysql2", async () => {
  const actual = await vi.importActual<typeof import("drizzle-orm/mysql2")>("drizzle-orm/mysql2");
  return {
    ...actual,
    drizzle: () => ({ transaction }),
  };
});

vi.mock("./factory-settings.js", () => import("./test-support/strict-factory-settings.js"));
vi.mock("./db.js", async () => {
  const realSchema = await import("../drizzle/schema.js");
  return {
    schema: realSchema,
    db: txApi(),
    pool: {
      async getConnection() {
        return {
          async query(text: string) {
            if (text.includes("GET_LOCK")) {
              state.lockAcquires += 1;
              return [[{ locked: state.lockOk ? 1 : 0 }]];
            }
            if (text.includes("RELEASE_LOCK")) {
              state.lockReleases += 1;
              return [[{ released: 1 }]];
            }
            throw new Error(`unexpected connection query: ${text}`);
          },
          release() {},
          destroy() {},
        };
      },
    },
  };
});

import { appRouter } from "./routers.js";

function staff(roles: StaffRole[], userId = 42): StaffIdentity {
  return {
    userId,
    sessionId: 900,
    name: "موظف اختبار",
    loginName: "advance-test",
    roles,
    expiresAt: Date.now() + 60_000,
  };
}

const sessions = new Map<string, StaffIdentity>();

function caller(identity: StaffIdentity | null, extra: Record<string, unknown> = {}) {
  const token = identity ? `staff-${identity.userId}-${identity.roles.join(".")}` : undefined;
  if (identity && token) sessions.set(token, identity);
  validateStaffSession.mockImplementation(async (presented: string | undefined) => {
    if (!presented) return null;
    return sessions.get(presented) ?? null;
  });
  const c = appRouter.createCaller({ staffToken: token, ...extra });
  return new Proxy(c, {
    get(target, prop, receiver) {
      if (prop === "advance") {
        const adv = Reflect.get(target, prop, receiver);
        return new Proxy(adv, {
          get(advTarget, advProp, advReceiver) {
            if (advProp === "recordPayment") {
              return (input: any) => {
                const payload = {
                  idempotencyKey: input?.idempotencyKey ?? crypto.randomUUID(),
                  ...input,
                };
                return advTarget.recordPayment(payload);
              };
            }
            if (advProp === "rawRecordPayment") {
              return advTarget.recordPayment;
            }
            return Reflect.get(advTarget, advProp, advReceiver);
          },
        });
      }
      return Reflect.get(target, prop, receiver);
    },
  });
}

function seed(partial: Partial<OrderRow> = {}) {
  const id = partial.id ?? 7;
  state.orders.set(id, {
    id,
    canonicalNumber: partial.canonicalNumber === undefined ? "SD-2026-000007" : partial.canonicalNumber,
    commercialStatus: partial.commercialStatus === undefined ? "draft" : partial.commercialStatus,
    materialState: partial.materialState ?? "not_started",
    acceptedTotalMinor: partial.acceptedTotalMinor ?? null,
    approvedBomRuleSetId: partial.approvedBomRuleSetId ?? null,
    contractTotalMinor: partial.contractTotalMinor ?? null,
    paymentStatus: partial.paymentStatus ?? "unpaid",
    status: partial.status ?? "new",
    updatedAt: partial.updatedAt ?? 1,
    customerName: "عميل سري",
    // Manufacturable by default: approval requires width, door leaf height and door color.
    productName: partial.productName ?? "باب WPC",
    totalDoors: partial.totalDoors ?? 1,
    selections: partial.selections ?? { color_choice: "beige", frame_color: "same_as_door" },
    dimensions: partial.dimensions ?? { width: 90, door_leaf_height: 210 },
  });
}

function readyForPayment(partial: Partial<OrderRow> = {}) {
  seed({
    commercialStatus: "approved",
    materialState: "pending_materials",
    approvedBomRuleSetId: 1,
    ...partial,
  });
}

beforeEach(() => {
  state.orders = new Map();
  state.policies = [];
  state.payments = [];
  state.unconfirmedPaymentIds = [];
  state.confirmations = [];
  state.audits = [];
  state.orderSets = [];
  state.policySets = [];
  state.nextPolicyId = 1;
  state.nextPaymentId = 1;
  state.nextAuditId = 1;
  state.failAudit = false;
  state.lockOk = true;
  state.lockAcquires = 0;
  state.lockReleases = 0;
  state.touched = [];
  state.onOrderLock = null;
  state.idempotencyLookupMisses = 0;
  state.unrelatedDuplicateIndex = null;
  state.forceIdempotencyDuplicate = false;
  state.forceDeadlock = false;
  sessions.clear();
  validateStaffSession.mockReset();
});

describe("advance basis point arithmetic", () => {
  it("rounds exact percentages without a remainder", () => {
    expect(requiredAdvanceMinor(10000n, 5000)).toBe(5000n);
    expect(requiredAdvanceMinor(10000n, 0)).toBe(0n);
    expect(requiredAdvanceMinor(10000n, 10000)).toBe(10000n);
  });

  it("rounds a remainder up to the next minor unit", () => {
    expect(requiredAdvanceMinor(10001n, 5000)).toBe(5001n);
    expect(requiredAdvanceMinor(1n, 1)).toBe(1n);
  });

  it("does not use floating-point rounding", () => {
    const accepted = 10000000000000001n;
    const exact = requiredAdvanceMinor(accepted, 1);
    expect(exact).toBe(1000000000001n);
    const floaty = Math.ceil(Number(accepted) / 10000);
    expect(floaty).not.toBe(Number(exact));
  });

  it("rejects overflow instead of wrapping", () => {
    expect(() => requiredAdvanceMinor(MAX_SIGNED_BIGINT + 1n, 1)).toThrow(AdvancePaymentError);
    expect(remainingAdvanceMinor(5n, 8n)).toBe(0n);
    expect(remainingAdvanceMinor(5n, 5n)).toBe(0n);
    expect(remainingAdvanceMinor(5n, 4n)).toBe(1n);
  });
});

describe("advance policy publication", () => {
  it("lets admin publish and records the session actor", async () => {
    const result = await caller(staff(["admin"], 77)).advance.publishPolicy({
      requiredAdvanceBps: 3000,
    });
    expect(result).toMatchObject({ policyId: 1, requiredAdvanceBps: 3000, previousPolicyId: null });
    expect(state.policies).toEqual([
      expect.objectContaining({
        id: 1,
        requiredAdvanceBps: 3000,
        publishedByStaffUserId: 77,
        isCurrent: 1,
        supersededAt: null,
      }),
    ]);
    expect(state.audits[0]).toMatchObject({
      eventType: ADVANCE_POLICY_PUBLISHED_EVENT,
      entityType: "advance_policy",
      entityId: 1,
      actorStaffUserId: 77,
      canonicalNumber: null,
      beforeJson: null,
      afterJson: { policyId: 1, requiredAdvanceBps: 3000, previousPolicyId: null },
    });
    expect(JSON.stringify(state.audits[0])).not.toContain("عميل");
    expect(state.lockAcquires).toBe(1);
    expect(state.lockReleases).toBe(1);
  });

  it("accepts 0 and 10000 basis points and rejects values outside that range", async () => {
    const admin = caller(staff(["admin"]));
    await expect(admin.advance.publishPolicy({ requiredAdvanceBps: 0 })).resolves.toMatchObject({
      requiredAdvanceBps: 0,
    });
    await expect(admin.advance.publishPolicy({ requiredAdvanceBps: 10000 })).resolves.toMatchObject({
      requiredAdvanceBps: 10000,
    });
    await expect(admin.advance.publishPolicy({ requiredAdvanceBps: -1 })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    await expect(admin.advance.publishPolicy({ requiredAdvanceBps: 10001 })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    await expect(admin.advance.publishPolicy({ requiredAdvanceBps: 10.5 })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    expect(state.policies.map((row) => row.requiredAdvanceBps)).toEqual([0, 10000]);
  });

  it("denies non-admin roles", async () => {
    for (const role of ["sales_coordinator", "sales_person", "stock_manager", "production_manager"] as const) {
      await expect(
        caller(staff([role])).advance.publishPolicy({ requiredAdvanceBps: 3000 })
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    expect(state.policies).toHaveLength(0);
    expect(state.audits).toHaveLength(0);
  });

  it("rejects a client-supplied actor, current flag, or version", async () => {
    await expect(
      caller(staff(["admin"], 77)).advance.publishPolicy({
        requiredAdvanceBps: 3000,
        publishedBy: 9,
        actorId: 9,
        isCurrent: 1,
        version: 4,
      } as never)
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(state.policies).toHaveLength(0);
  });

  it("keeps exactly one current policy and does not edit the old term", async () => {
    const admin = caller(staff(["admin"], 77));
    await admin.advance.publishPolicy({ requiredAdvanceBps: 3000 });
    await admin.advance.publishPolicy({ requiredAdvanceBps: 5000 });
    expect(state.policies.filter((row) => row.isCurrent === 1)).toHaveLength(1);
    expect(state.policies[0]).toMatchObject({
      requiredAdvanceBps: 3000,
      isCurrent: null,
      publishedByStaffUserId: 77,
    });
    expect(state.policies[0]?.supersededAt).toEqual(expect.any(Number));
    expect(state.policies[1]).toMatchObject({ requiredAdvanceBps: 5000, isCurrent: 1 });
    expect(state.policySets).toEqual([
      expect.objectContaining({ isCurrent: null }),
    ]);
    expect(state.policySets.every((set) => !("requiredAdvanceBps" in set))).toBe(true);
    expect(state.audits.map((row) => row.eventType)).toEqual([
      ADVANCE_POLICY_PUBLISHED_EVENT,
      ADVANCE_POLICY_PUBLISHED_EVENT,
    ]);
    expect(state.audits[1]?.afterJson).toMatchObject({
      requiredAdvanceBps: 5000,
      previousPolicyId: 1,
    });
  });

  it("rolls the policy back when the audit insert fails", async () => {
    state.failAudit = true;
    await expect(
      caller(staff(["admin"])).advance.publishPolicy({ requiredAdvanceBps: 3000 })
    ).rejects.toThrow("forced audit failure");
    expect(state.policies).toHaveLength(0);
    expect(state.audits).toHaveLength(0);
    expect(state.lockReleases).toBe(1);
  });

  it("returns a clean conflict when the publish lock is not acquired", async () => {
    state.lockOk = false;
    await expect(
      caller(staff(["admin"])).advance.publishPolicy({ requiredAdvanceBps: 3000 })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(state.policies).toHaveLength(0);
  });
});

describe("accepted total", () => {
  it("lets a sales coordinator set one positive minor total", async () => {
    seed();
    const result = await caller(staff(["sales_coordinator"], 42)).advance.setAcceptedTotal({
      orderId: 7,
      acceptedTotalMinor: 125000,
    });
    expect(result).toMatchObject({
      applied: true,
      orderId: 7,
      canonicalNumber: "SD-2026-000007",
      acceptedTotalMinor: "125000",
    });
    const order = state.orders.get(7)!;
    expect(order.acceptedTotalMinor).toBe(125000n);
    expect(order.commercialStatus).toBe("draft");
    expect(order.materialState).toBe("not_started");
    expect(order.canonicalNumber).toBe("SD-2026-000007");
    expect(order.paymentStatus).toBe("unpaid");
    expect(state.orderSets).toEqual([
      { acceptedTotalMinor: 125000n, updatedAt: expect.any(Number) },
    ]);
    expect(state.audits[0]).toMatchObject({
      eventType: ACCEPTED_TOTAL_SET_EVENT,
      entityType: "door_order",
      entityId: 7,
      canonicalNumber: "SD-2026-000007",
      actorStaffUserId: 42,
      beforeJson: { acceptedTotalMinor: null },
      afterJson: { acceptedTotalMinor: "125000" },
    });
    expect(typeof (state.audits[0]?.afterJson as { acceptedTotalMinor: unknown }).acceptedTotalMinor).toBe(
      "string"
    );
    expect(JSON.stringify(state.audits[0])).not.toContain("عميل سري");
  });

  it("lets admin act only when the sales coordinator role is also present", async () => {
    seed();
    await expect(
      caller(staff(["admin"])).advance.setAcceptedTotal({ orderId: 7, acceptedTotalMinor: 1000 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      caller(staff(["sales_person"])).advance.setAcceptedTotal({ orderId: 7, acceptedTotalMinor: 1000 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      caller(staff(["admin", "sales_coordinator"], 43)).advance.setAcceptedTotal({
        orderId: 7,
        acceptedTotalMinor: 1000,
      })
    ).resolves.toMatchObject({ applied: true, acceptedTotalMinor: "1000" });
    expect(state.audits[0]?.actorStaffUserId).toBe(43);
  });

  it("rejects zero, negative, and fractional amounts", async () => {
    seed();
    const coordinator = caller(staff(["sales_coordinator"]));
    await expect(
      coordinator.advance.setAcceptedTotal({ orderId: 7, acceptedTotalMinor: 0 })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      coordinator.advance.setAcceptedTotal({ orderId: 7, acceptedTotalMinor: -5 })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      coordinator.advance.setAcceptedTotal({ orderId: 7, acceptedTotalMinor: 10.5 })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      coordinator.advance.setAcceptedTotal({ orderId: 7, acceptedTotalMinor: "10.50" })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(state.orders.get(7)?.acceptedTotalMinor).toBeNull();
    expect(state.audits).toHaveLength(0);
  });

  it("rejects orders that are not on an open commercial lifecycle", async () => {
    const coordinator = caller(staff(["sales_coordinator"]));
    for (const partial of [
      { canonicalNumber: null },
      { commercialStatus: null },
      { commercialStatus: "rejected" },
      { commercialStatus: "cancelled" },
    ] as const) {
      state.orders.clear();
      state.audits = [];
      seed(partial);
      await expect(
        coordinator.advance.setAcceptedTotal({ orderId: 7, acceptedTotalMinor: 1000 })
      ).rejects.toMatchObject({ code: "CONFLICT" });
    }
    expect(state.audits).toHaveLength(0);
  });

  it("allows the total only before material commitment", async () => {
    const coordinator = caller(staff(["sales_coordinator"]));
    for (const materialState of ["not_started", "pending_materials"] as const) {
      state.orders.clear();
      state.audits = [];
      seed({ materialState, commercialStatus: materialState === "pending_materials" ? "approved" : "draft" });
      await expect(
        coordinator.advance.setAcceptedTotal({ orderId: 7, acceptedTotalMinor: 2000 })
      ).resolves.toMatchObject({ applied: true });
      expect(state.orders.get(7)?.materialState).toBe(materialState);
    }
    for (const materialState of ["partially_reserved", "fully_reserved", "released"] as const) {
      state.orders.clear();
      state.audits = [];
      seed({ materialState, commercialStatus: "approved" });
      await expect(
        coordinator.advance.setAcceptedTotal({ orderId: 7, acceptedTotalMinor: 2000 })
      ).rejects.toMatchObject({ code: "CONFLICT" });
      expect(state.orders.get(7)?.acceptedTotalMinor).toBeNull();
    }
  });

  it("is idempotent for the same audited value and conflicts on a different value", async () => {
    seed();
    const coordinator = caller(staff(["sales_coordinator"], 42));
    await coordinator.advance.setAcceptedTotal({ orderId: 7, acceptedTotalMinor: "125000" });
    await expect(
      coordinator.advance.setAcceptedTotal({ orderId: 7, acceptedTotalMinor: 125000n })
    ).resolves.toMatchObject({ applied: false, acceptedTotalMinor: "125000" });
    expect(state.audits.filter((row) => row.eventType === ACCEPTED_TOTAL_SET_EVENT)).toHaveLength(1);
    await expect(
      coordinator.advance.setAcceptedTotal({ orderId: 7, acceptedTotalMinor: 125001 })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(state.orders.get(7)?.acceptedTotalMinor).toBe(125000n);
    expect(state.audits).toHaveLength(1);
  });

  it("conflicts when the same value has no matching audit", async () => {
    seed({ acceptedTotalMinor: 125000n });
    await expect(
      caller(staff(["sales_coordinator"])).advance.setAcceptedTotal({
        orderId: 7,
        acceptedTotalMinor: 125000,
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(state.audits).toHaveLength(0);
  });

  it("rolls the accepted total back when the audit insert fails", async () => {
    seed();
    state.failAudit = true;
    await expect(
      caller(staff(["sales_coordinator"])).advance.setAcceptedTotal({
        orderId: 7,
        acceptedTotalMinor: 125000,
      })
    ).rejects.toThrow("forced audit failure");
    expect(state.orders.get(7)?.acceptedTotalMinor).toBeNull();
    expect(state.audits).toHaveLength(0);
  });

  it("rejects a spoofed actor", async () => {
    seed();
    await expect(
      caller(staff(["sales_coordinator"], 42)).advance.setAcceptedTotal({
        orderId: 7,
        acceptedTotalMinor: 125000,
        actorStaffUserId: 999,
      } as never)
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(state.orders.get(7)?.acceptedTotalMinor).toBeNull();
  });

  it("still accepts a total during authorized pre-approval review", async () => {
    const coordinator = caller(staff(["sales_coordinator"], 42));
    for (const commercialStatus of ["draft", "coordinator_review", "admin_review"] as const) {
      state.orders.clear();
      state.audits = [];
      state.orderSets = [];
      seed({ commercialStatus, materialState: "not_started", approvedBomRuleSetId: null });
      await expect(
        coordinator.advance.setAcceptedTotal({ orderId: 7, acceptedTotalMinor: 2000 })
      ).resolves.toMatchObject({ applied: true, acceptedTotalMinor: "2000" });
      expect(state.orders.get(7)).toMatchObject({
        commercialStatus,
        materialState: "not_started",
        approvedBomRuleSetId: null,
        acceptedTotalMinor: 2000n,
      });
    }
  });
});

describe("confirmed payments", () => {
  it("lets a sales coordinator append a positive payment after approval and binding", async () => {
    readyForPayment({ paymentStatus: "unpaid", acceptedTotalMinor: 10000n });
    const result = await caller(staff(["sales_coordinator"], 42)).advance.recordPayment({
      orderId: 7,
      amountMinor: 4000,
      reference: "  TRX-100  ",
    });
    expect(result).toMatchObject({
      paymentId: 1,
      orderId: 7,
      canonicalNumber: "SD-2026-000007",
      amountMinor: "4000",
    });
    expect(state.payments[0]).toMatchObject({
      amountMinor: 4000n,
      reference: "TRX-100",
      recordedByStaffUserId: 42,
    });
    expect(state.orders.get(7)).toMatchObject({
      commercialStatus: "approved",
      materialState: "pending_materials",
      canonicalNumber: "SD-2026-000007",
      paymentStatus: "unpaid",
      acceptedTotalMinor: 10000n,
      approvedBomRuleSetId: 1,
      updatedAt: 1,
    });
    expect(state.orderSets).toHaveLength(0);
    expect(state.audits[0]).toMatchObject({
      eventType: PAYMENT_RECORDED_EVENT,
      entityType: "door_order",
      entityId: 7,
      actorStaffUserId: 42,
      afterJson: { paymentId: 1, amountMinor: "4000" },
    });
    expect(JSON.stringify(state.audits[0])).not.toContain("TRX-100");
    expect(JSON.stringify(state.audits[0])).not.toContain("عميل سري");
  });

  it("denies every role except sales coordinator", async () => {
    readyForPayment({ acceptedTotalMinor: 1000n });
    for (const role of ["admin", "sales_person", "stock_manager", "production_manager"] as const) {
      await expect(
        caller(staff([role])).advance.recordPayment({ orderId: 7, amountMinor: 100 })
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    await expect(
      caller(staff(["admin", "sales_coordinator"], 44)).advance.recordPayment({
        orderId: 7,
        amountMinor: 100,
      })
    ).resolves.toMatchObject({ amountMinor: "100" });
    expect(state.payments).toHaveLength(1);
    expect(state.audits[0]?.actorStaffUserId).toBe(44);
  });

  it("rejects zero, negative, and fractional payments", async () => {
    seed();
    const coordinator = caller(staff(["sales_coordinator"]));
    for (const amountMinor of [0, -1, 1.25, "1.25"]) {
      await expect(
        coordinator.advance.recordPayment({ orderId: 7, amountMinor })
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
    expect(state.payments).toHaveLength(0);
  });

  it("rejects historical, rejected, and cancelled orders", async () => {
    const coordinator = caller(staff(["sales_coordinator"]));
    for (const partial of [
      { canonicalNumber: null },
      { commercialStatus: null },
      { commercialStatus: "rejected" },
      { commercialStatus: "cancelled" },
    ] as const) {
      state.orders.clear();
      seed(partial);
      await expect(
        coordinator.advance.recordPayment({ orderId: 7, amountMinor: 100 })
      ).rejects.toMatchObject({ code: "CONFLICT" });
    }
    expect(state.payments).toHaveLength(0);
  });

  it("appends payments without an update or delete path", async () => {
    readyForPayment({ materialState: "partially_reserved", acceptedTotalMinor: 1000n });
    const coordinator = caller(staff(["sales_coordinator"]));
    await coordinator.advance.recordPayment({ orderId: 7, amountMinor: 100 });
    await coordinator.advance.recordPayment({ orderId: 7, amountMinor: "250" });
    expect(state.payments.map((row) => row.amountMinor)).toEqual([100n, 250n]);
    expect(state.audits).toHaveLength(2);
    const source = readFileSync("server/advance-payment.ts", "utf8");
    expect(source).not.toContain("delete(schema.orderPayments)");
    expect(source).not.toContain("update(schema.orderPayments)");
    expect(source).not.toContain("paymentStatus");
    expect(source).not.toContain("inventoryItems");
    expect(source).not.toContain("currentQty");
  });

  it("rolls the payment back when the audit insert fails", async () => {
    readyForPayment({ acceptedTotalMinor: 1000n });
    state.failAudit = true;
    await expect(
      caller(staff(["sales_coordinator"])).advance.recordPayment({ orderId: 7, amountMinor: 100 })
    ).rejects.toThrow("forced audit failure");
    expect(state.payments).toHaveLength(0);
    expect(state.audits).toHaveLength(0);
    expect(state.orders.get(7)?.paymentStatus).toBe("unpaid");
  });

  it("rejects a spoofed recorder", async () => {
    seed();
    await expect(
      caller(staff(["sales_coordinator"], 42)).advance.recordPayment({
        orderId: 7,
        amountMinor: 100,
        recordedByStaffUserId: 999,
        receivedAt: 1,
      } as never)
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(state.payments).toHaveLength(0);
  });
});

describe("confirmed payment approval gate", () => {
  const blockedMessage = PAYMENT_REQUIRES_OPEN_ORDER;

  async function expectBlocked(
    partial: Partial<OrderRow>,
    message: string = blockedMessage
  ) {
    state.orders.clear();
    state.payments = [];
    state.audits = [];
    state.orderSets = [];
    state.touched = [];
    seed({
      acceptedTotalMinor: 5000n,
      paymentStatus: "unpaid",
      updatedAt: 1,
      ...partial,
    });
    const prior: PaymentRow = {
      id: 3,
      doorOrderId: 7,
      amountMinor: 250n,
      reference: "OLD",
      recordedByStaffUserId: 42,
      receivedAt: 10,
      createdAt: 10,
    };
    state.payments.push(prior);
    state.nextPaymentId = 4;
    await expect(
      caller(staff(["sales_coordinator"], 42)).advance.recordPayment({
        orderId: 7,
        amountMinor: 100,
        reference: "NEW",
      })
    ).rejects.toMatchObject({ code: "CONFLICT", message });
    expect(state.payments).toEqual([prior]);
    expect(state.audits.filter((row) => row.eventType === PAYMENT_RECORDED_EVENT)).toHaveLength(0);
    expect(state.orderSets).toHaveLength(0);
    expect(state.touched).not.toContain("inventory");
    expect(state.orders.get(7)).toMatchObject({
      commercialStatus: partial.commercialStatus === undefined ? "draft" : partial.commercialStatus,
      acceptedTotalMinor: 5000n,
      approvedBomRuleSetId: partial.approvedBomRuleSetId ?? null,
      paymentStatus: "unpaid",
      updatedAt: 1,
    });
  }

  it("phase 2: records an unconfirmed payment from draft through approval, bound or not", async () => {
    for (const partial of [
      { commercialStatus: "draft", approvedBomRuleSetId: null },
      { commercialStatus: "coordinator_review", approvedBomRuleSetId: null },
      { commercialStatus: "admin_review", approvedBomRuleSetId: null },
      { commercialStatus: "approved", materialState: "pending_materials", approvedBomRuleSetId: null },
      { commercialStatus: "approved", materialState: "pending_materials", approvedBomRuleSetId: 999 },
    ] as Array<Partial<OrderRow>>) {
      state.orders.clear();
      state.payments = [];
      state.audits = [];
      state.nextPaymentId = 1;
      seed({ acceptedTotalMinor: 5000n, paymentStatus: "unpaid", updatedAt: 1, ...partial });
      await expect(
        caller(staff(["sales_coordinator"], 42)).advance.recordPayment({ orderId: 7, amountMinor: 100, reference: "NEW" })
      ).resolves.toMatchObject({ orderId: 7, replayed: false });
      expect(state.payments).toHaveLength(1);
      const audit = state.audits.find((row) => row.eventType === PAYMENT_RECORDED_EVENT);
      expect((audit?.afterJson as Record<string, unknown>).confirmed).toBe(false);
    }
  });

  it("rejects rejected and cancelled orders even when a binding is present", async () => {
    await expectBlocked(
      { commercialStatus: "rejected", approvedBomRuleSetId: 1, materialState: "not_started" },
      PAYMENT_REQUIRES_OPEN_ORDER
    );
    await expectBlocked(
      { commercialStatus: "cancelled", approvedBomRuleSetId: 1, materialState: "pending_materials" },
      PAYMENT_REQUIRES_OPEN_ORDER
    );
  });

  it("does not let a legacy null commercial status bypass the gate", async () => {
    await expectBlocked(
      { commercialStatus: null, canonicalNumber: "SD-2026-000007", approvedBomRuleSetId: 1 },
      PAYMENT_REQUIRES_OPEN_ORDER
    );
    await expectBlocked(
      { commercialStatus: null, canonicalNumber: null, approvedBomRuleSetId: null },
      PAYMENT_REQUIRES_OPEN_ORDER
    );
  });

  it("leaves an existing confirmed payment unchanged when a new one is appended", async () => {
    readyForPayment({ acceptedTotalMinor: 9000n });
    state.payments.push({
      id: 3,
      doorOrderId: 7,
      amountMinor: 250n,
      reference: "OLD",
      recordedByStaffUserId: 41,
      receivedAt: 10,
      createdAt: 10,
    });
    state.nextPaymentId = 4;
    await caller(staff(["sales_coordinator"], 42)).advance.recordPayment({
      orderId: 7,
      amountMinor: 100,
    });
    expect(state.payments[0]).toEqual({
      id: 3,
      doorOrderId: 7,
      amountMinor: 250n,
      reference: "OLD",
      recordedByStaffUserId: 41,
      receivedAt: 10,
      createdAt: 10,
    });
    expect(state.payments).toHaveLength(2);
    expect(state.orders.get(7)?.acceptedTotalMinor).toBe(9000n);
  });

  it("does not let another role or a client field bypass the gate", async () => {
    readyForPayment();
    for (const role of ["admin", "sales_person", "stock_manager", "production_manager"] as const) {
      await expect(
        caller(staff([role], 70)).advance.recordPayment({ orderId: 7, amountMinor: 100 })
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    await expect(
      caller(null).advance.recordPayment({ orderId: 7, amountMinor: 100 })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    seed({ commercialStatus: "draft", approvedBomRuleSetId: null });
    await expect(
      caller(staff(["sales_coordinator"], 42)).advance.recordPayment({
        orderId: 7,
        amountMinor: 100,
        commercialStatus: "approved",
        approvedBomRuleSetId: 1,
      } as never)
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(state.payments).toHaveLength(0);
    expect(state.audits).toHaveLength(0);
  });

  it("fails closed when cancellation is already visible on the locked order", async () => {
    readyForPayment({ acceptedTotalMinor: 8000n, materialState: "pending_materials" });
    const prior: PaymentRow = {
      id: 3,
      doorOrderId: 7,
      amountMinor: 250n,
      reference: "OLD",
      recordedByStaffUserId: 42,
      receivedAt: 10,
      createdAt: 10,
    };
    state.payments.push(prior);
    state.nextPaymentId = 4;
    state.orders.get(7)!.commercialStatus = "cancelled";
    await expect(
      caller(staff(["sales_coordinator"], 42)).advance.recordPayment({
        orderId: 7,
        amountMinor: 100,
      })
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: PAYMENT_REQUIRES_OPEN_ORDER,
    });
    expect(state.payments).toEqual([prior]);
    expect(state.audits).toHaveLength(0);
    expect(state.orderSets).toHaveLength(0);
    expect(state.orders.get(7)).toMatchObject({
      commercialStatus: "cancelled",
      acceptedTotalMinor: 8000n,
      approvedBomRuleSetId: 1,
    });
    expect(state.touched).not.toContain("inventory");
  });

  it("phase 2: still records while the locked order is back in review, without touching the order", async () => {
    readyForPayment({ acceptedTotalMinor: 8000n });
    state.orders.get(7)!.commercialStatus = "admin_review";
    state.orders.get(7)!.approvedBomRuleSetId = null;
    await expect(
      caller(staff(["sales_coordinator"], 42)).advance.recordPayment({
        orderId: 7,
        amountMinor: 100,
      })
    ).resolves.toMatchObject({ replayed: false });
    expect(state.payments).toHaveLength(1);
    expect(state.orders.get(7)?.acceptedTotalMinor).toBe(8000n);
    expect(state.orders.get(7)?.commercialStatus).toBe("admin_review");
  });

  it("locks the order row before the payment insert and shares that lock with cancellation", () => {
    const source = readFileSync("server/advance-payment.ts", "utf8");
    const payment = source.slice(
      source.indexOf("export async function recordConfirmedPayment"),
      source.indexOf("function requirePositiveAcceptedTotal")
    );
    const lockAt = payment.indexOf("await lockPaymentOrder");
    const gateAt = payment.indexOf("assertPaymentRecordingAllowed(order)");
    const totalAt = payment.indexOf("paymentCapTotal(order)");
    const paidAt = payment.indexOf("await readRecordedPaidMinor");
    const insertAt = payment.indexOf("insert(schema.orderPayments)");
    expect(lockAt).toBeGreaterThan(-1);
    expect(gateAt).toBeGreaterThan(lockAt);
    expect(totalAt).toBeGreaterThan(gateAt);
    expect(paidAt).toBeGreaterThan(totalAt);
    expect(insertAt).toBeGreaterThan(paidAt);
    const lockFn = source.slice(
      source.indexOf("async function lockPaymentOrder"),
      source.indexOf("function assertLifecycleOrder")
    );
    expect(lockFn).toContain("approvedBomRuleSetId");
    expect(lockFn).toContain('.for("update")');
    const acceptedTotal = source.slice(
      source.indexOf("export async function setOrderAcceptedTotal"),
      source.indexOf("export async function recordConfirmedPayment")
    );
    const totalLock = acceptedTotal.indexOf("await lockOrder");
    const totalPaid = acceptedTotal.indexOf("await readConfirmedPaidMinor");
    const totalUpdate = acceptedTotal.indexOf("update(schema.doorOrders)");
    expect(totalLock).toBeGreaterThan(-1);
    expect(totalPaid).toBeGreaterThan(totalLock);
    expect(totalUpdate).toBeGreaterThan(totalPaid);
    expect(acceptedTotal).not.toContain("approvedBomRuleSetId");
    const paidReader = source.slice(
      source.indexOf("async function readConfirmedPaidMinor"),
      source.indexOf("async function sumConfirmedPayments")
    );
    expect(paidReader).toContain("sumConfirmedPayments");
    expect(paidReader).not.toContain('.for("update")');
    const commercial = readFileSync("server/commercial-order-lifecycle.ts", "utf8");
    const cancel = commercial.slice(commercial.indexOf("export async function applyCommercialCommand"));
    expect(cancel.indexOf('.for("update")')).toBeGreaterThan(-1);
    expect(cancel.indexOf('.for("update")')).toBeLessThan(cancel.indexOf(".update(schema.doorOrders)"));
  });

  it("has no other API insert into confirmed order payments", () => {
    const modules = readdirSync("server").filter(
      (name) => name.endsWith(".ts") && !name.endsWith(".test.ts")
    );
    const inserters = modules.filter((name) =>
      readFileSync(join("server", name), "utf8").includes("insert(schema.orderPayments)")
    );
    expect(inserters).toEqual(["advance-payment.ts"]);
    expect(readFileSync("server/routers.ts", "utf8")).not.toContain("orderPayments");
    const distributorPayments = readFileSync("server/payments.router.ts", "utf8");
    expect(distributorPayments).not.toContain("orderPayments");
    expect(distributorPayments).toContain("distributorPayments");
  });

  it("does not let the legacy payment label create a confirmed payment", async () => {
    readyForPayment();
    await expect(
      appRouter.createCaller({ adminToken: "legacy-admin" }).orders.updatePaymentStatus({
        id: 7,
        paymentStatus: "paid",
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(state.payments).toHaveLength(0);
    expect(state.orders.get(7)?.paymentStatus).toBe("unpaid");
    expect(state.orders.get(7)?.acceptedTotalMinor).toBeNull();
    expect(state.audits).toHaveLength(0);
  });
});

describe("contractual payment balance", () => {
  function priorPayment(amount: bigint | string | number, orderId = 7): PaymentRow {
    return {
      id: 3,
      doorOrderId: orderId,
      amountMinor: amount as unknown as bigint,
      reference: "OLD",
      recordedByStaffUserId: 41,
      receivedAt: 10,
      createdAt: 10,
    };
  }

  it("rejects an approved bound order until a positive accepted total exists", async () => {
    for (const acceptedTotalMinor of [null, 0n, -5n] as const) {
      state.orders.clear();
      state.payments = [];
      state.audits = [];
      state.orderSets = [];
      readyForPayment({ acceptedTotalMinor });
      await expect(
        caller(staff(["sales_coordinator"], 42)).advance.recordPayment({
          orderId: 7,
          amountMinor: 100,
        })
      ).rejects.toMatchObject({
        code: "CONFLICT",
        message: PAYMENT_REQUIRES_TOTAL,
      });
    }
    expect(state.payments).toHaveLength(0);
    expect(state.audits).toHaveLength(0);
    expect(state.orderSets).toHaveLength(0);
    expect(state.orders.get(7)?.acceptedTotalMinor).toBe(-5n);
  });

  it("accepts several partial payments and the exact remaining balance", async () => {
    readyForPayment({ acceptedTotalMinor: 1000n });
    const coordinator = caller(staff(["sales_coordinator"], 42));
    await expect(
      coordinator.advance.recordPayment({ orderId: 7, amountMinor: 400 })
    ).resolves.toMatchObject({ amountMinor: "400" });
    await expect(
      coordinator.advance.recordPayment({ orderId: 7, amountMinor: "599" })
    ).resolves.toMatchObject({ amountMinor: "599" });
    await expect(
      coordinator.advance.recordPayment({ orderId: 7, amountMinor: 1 })
    ).resolves.toMatchObject({ amountMinor: "1" });
    expect(state.payments.map((row) => row.amountMinor)).toEqual([400n, 599n, 1n]);
    expect(state.orders.get(7)?.acceptedTotalMinor).toBe(1000n);
    expect(state.orderSets).toHaveLength(0);
    await expect(
      coordinator.advance.recordPayment({ orderId: 7, amountMinor: 1 })
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: CONFIRMED_PAYMENT_EXCEEDS_BALANCE,
    });
    expect(state.payments).toHaveLength(3);
    expect(state.audits).toHaveLength(3);
    expect(state.orders.get(7)?.acceptedTotalMinor).toBe(1000n);
  });

  it("rejects a payment above the remaining balance without changing stored money", async () => {
    readyForPayment({ acceptedTotalMinor: 1000n });
    const prior = priorPayment(700n);
    state.payments.push(prior);
    state.nextPaymentId = 4;
    await expect(
      caller(staff(["sales_coordinator"], 42)).advance.recordPayment({
        orderId: 7,
        amountMinor: 301,
      })
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: CONFIRMED_PAYMENT_EXCEEDS_BALANCE,
    });
    expect(state.payments).toEqual([prior]);
    expect(state.audits).toHaveLength(0);
    expect(state.orderSets).toHaveLength(0);
    expect(state.orders.get(7)?.acceptedTotalMinor).toBe(1000n);
    expect(state.touched).not.toContain("inventory");
  });

  it("reads the balance after the order lock, which is in-memory evidence rather than a MySQL race", async () => {
    readyForPayment({ acceptedTotalMinor: 100n });
    state.onOrderLock = () => {
      state.payments.push(priorPayment(80n));
      state.onOrderLock = null;
    };
    await expect(
      caller(staff(["sales_coordinator"], 42)).advance.recordPayment({
        orderId: 7,
        amountMinor: 30,
      })
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: CONFIRMED_PAYMENT_EXCEEDS_BALANCE,
    });
    expect(state.payments).toHaveLength(0);
    expect(state.audits).toHaveLength(0);
    expect(state.orders.get(7)?.acceptedTotalMinor).toBe(100n);
  });

  it("ignores another order's payments and accepts a driver string balance", async () => {
    readyForPayment({ acceptedTotalMinor: "500" as unknown as bigint });
    state.payments.push(priorPayment("200"));
    state.payments.push(priorPayment(900n, 8));
    state.nextPaymentId = 4;
    await expect(
      caller(staff(["sales_coordinator"], 42)).advance.recordPayment({
        orderId: 7,
        amountMinor: 300,
      })
    ).resolves.toMatchObject({ amountMinor: "300" });
    expect(state.payments.filter((row) => row.doorOrderId === 7).map((row) => row.amountMinor)).toEqual([
      "200",
      300n,
    ]);
    expect(state.orders.get(7)?.acceptedTotalMinor).toBe("500");
  });

  it("fails closed when a stored payment cannot be summed exactly", async () => {
    readyForPayment({ acceptedTotalMinor: 1000n });
    const prior = priorPayment("10.50");
    state.payments.push(prior);
    state.payments.push(priorPayment(MAX_SIGNED_BIGINT));
    state.nextPaymentId = 5;
    await expect(
      caller(staff(["sales_coordinator"], 42)).advance.recordPayment({
        orderId: 7,
        amountMinor: 1,
      })
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: CONFIRMED_PAYMENT_SUM_UNVERIFIED,
    });
    expect(state.payments).toEqual([prior, priorPayment(MAX_SIGNED_BIGINT)]);
    expect(state.audits).toHaveLength(0);
    expect(state.orders.get(7)?.acceptedTotalMinor).toBe(1000n);
  });

  it("rejects a first accepted total below historical payments and accepts an equal or higher one", async () => {
    const coordinator = caller(staff(["sales_coordinator"], 42));
    seed({ commercialStatus: "draft", materialState: "not_started" });
    state.payments.push(priorPayment(1000n));
    await expect(
      coordinator.advance.setAcceptedTotal({ orderId: 7, acceptedTotalMinor: 999 })
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: ACCEPTED_TOTAL_BELOW_PAYMENTS,
    });
    expect(state.orders.get(7)?.acceptedTotalMinor).toBeNull();
    expect(state.payments).toHaveLength(1);
    expect(state.audits).toHaveLength(0);

    await expect(
      coordinator.advance.setAcceptedTotal({ orderId: 7, acceptedTotalMinor: 1000 })
    ).resolves.toMatchObject({ applied: true, acceptedTotalMinor: "1000" });
    state.orders.clear();
    state.audits = [];
    seed({ commercialStatus: "coordinator_review", materialState: "not_started" });
    state.payments = [priorPayment(100n)];
    await expect(
      coordinator.advance.setAcceptedTotal({ orderId: 7, acceptedTotalMinor: 250 })
    ).resolves.toMatchObject({ applied: true, acceptedTotalMinor: "250" });

    state.orders.clear();
    state.audits = [];
    seed({
      commercialStatus: "approved",
      materialState: "pending_materials",
      approvedBomRuleSetId: 1,
    });
    state.payments = [priorPayment(100n)];
    await expect(
      coordinator.advance.setAcceptedTotal({ orderId: 7, acceptedTotalMinor: 100 })
    ).resolves.toMatchObject({ applied: true, acceptedTotalMinor: "100" });
  });

  it("keeps an established accepted total immutable even when historical payments are higher", async () => {
    seed({
      commercialStatus: "draft",
      materialState: "not_started",
      acceptedTotalMinor: 500n,
    });
    state.payments.push(priorPayment(800n));
    state.audits.push({
      id: 1,
      eventType: ACCEPTED_TOTAL_SET_EVENT,
      entityType: "door_order",
      entityId: 7,
      afterJson: { acceptedTotalMinor: "500" },
    });
    state.nextAuditId = 2;
    await expect(
      caller(staff(["sales_coordinator"], 42)).advance.setAcceptedTotal({
        orderId: 7,
        acceptedTotalMinor: 500,
      })
    ).resolves.toMatchObject({ applied: false, acceptedTotalMinor: "500" });
    expect(state.orders.get(7)?.acceptedTotalMinor).toBe(500n);
    expect(state.payments).toHaveLength(1);
    expect(state.audits).toHaveLength(1);
  });

  it("still settles the largest signed minor amount and rejects a sum that overflows", async () => {
    readyForPayment({ acceptedTotalMinor: MAX_SIGNED_BIGINT });
    await expect(
      caller(staff(["sales_coordinator"], 42)).advance.recordPayment({
        orderId: 7,
        amountMinor: MAX_SIGNED_BIGINT.toString(),
      })
    ).resolves.toMatchObject({ amountMinor: MAX_SIGNED_BIGINT.toString() });
    await expect(
      caller(staff(["sales_coordinator"], 42)).advance.recordPayment({
        orderId: 7,
        amountMinor: 1,
      })
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: CONFIRMED_PAYMENT_EXCEEDS_BALANCE,
    });
    expect(state.payments).toHaveLength(1);

    state.orders.clear();
    state.payments = [];
    state.audits = [];
    seed({ commercialStatus: "draft", materialState: "not_started" });
    state.payments.push(priorPayment(MAX_SIGNED_BIGINT));
    state.payments.push(priorPayment(1n));
    await expect(
      caller(staff(["sales_coordinator"], 42)).advance.setAcceptedTotal({
        orderId: 7,
        acceptedTotalMinor: 1,
      })
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: CONFIRMED_PAYMENT_SUM_UNVERIFIED,
    });
    expect(state.orders.get(7)?.acceptedTotalMinor).toBeNull();
    expect(state.payments).toHaveLength(2);
  });

  it("does not change reservation or material-release payment policy", () => {
    const reservation = readFileSync("server/reservation.ts", "utf8");
    const release = readFileSync("server/material-release.ts", "utf8");
    expect(reservation).toContain("requiredAdvanceMinor");
    expect(reservation).toContain("async function paidMinor");
    expect(release).toContain("requiredAdvanceMinor");
    expect(release).toContain("الدفعة المقدمة غير مكتملة");
    expect(reservation).not.toContain("CONFIRMED_PAYMENT_EXCEEDS_BALANCE");
    expect(release).not.toContain("recordConfirmedPayment");
    const commercial = readFileSync("server/commercial-order-lifecycle.ts", "utf8");
    // Phase 2: approval copies the contract total into the accepted total (audited) and reads
    // payments through the shared helpers only; it never writes or sums order_payments itself.
    expect(commercial).not.toContain("orderPayments");
    expect(commercial).toContain("ACCEPTED_TOTAL_SET_EVENT");
  });
});

describe("advance eligibility", () => {
  async function publishAndAccept(bps: number, accepted: number | bigint | string) {
    await caller(staff(["admin"], 77)).advance.publishPolicy({ requiredAdvanceBps: bps });
    await caller(staff(["sales_coordinator"], 42)).advance.setAcceptedTotal({
      orderId: 7,
      acceptedTotalMinor: accepted,
    });
  }

  it("calculates 50 percent, one basis point, and a zero policy", async () => {
    seed();
    await publishAndAccept(5000, 10000);
    await expect(
      caller(staff(["sales_coordinator"])).advance.eligibility({ orderId: 7 })
    ).resolves.toMatchObject({
      eligible: true,
      reason: null,
      acceptedTotalMinor: "10000",
      requiredAdvanceBps: 5000,
      requiredAdvanceMinor: "5000",
      totalPaidMinor: "0",
      remainingAdvanceMinor: "5000",
      advanceSatisfied: false,
      fullyPaid: false,
    });

    state.orders.clear();
    state.policies = [];
    state.audits = [];
    state.nextPolicyId = 1;
    seed();
    await publishAndAccept(5000, 10001);
    await expect(
      caller(staff(["admin"])).advance.eligibility({ orderId: 7 })
    ).resolves.toMatchObject({ requiredAdvanceMinor: "5001", advanceSatisfied: false });

    state.orders.clear();
    state.policies = [];
    state.audits = [];
    state.nextPolicyId = 1;
    seed();
    await publishAndAccept(1, 1);
    await expect(
      caller(staff(["sales_coordinator"])).advance.eligibility({ orderId: 7 })
    ).resolves.toMatchObject({ requiredAdvanceMinor: "1", remainingAdvanceMinor: "1" });

    state.orders.clear();
    state.policies = [];
    state.audits = [];
    state.nextPolicyId = 1;
    seed();
    await publishAndAccept(0, 9000);
    await expect(
      caller(staff(["sales_coordinator"])).advance.eligibility({ orderId: 7 })
    ).resolves.toMatchObject({
      requiredAdvanceMinor: "0",
      remainingAdvanceMinor: "0",
      advanceSatisfied: true,
      fullyPaid: false,
    });
  });

  it("sums payments exactly and never returns a negative remainder", async () => {
    seed();
    await publishAndAccept(5000, 10000);
    expect(state.orders.get(7)?.commercialStatus).toBe("draft");
    expect(state.orders.get(7)?.acceptedTotalMinor).toBe(10000n);
    const order = state.orders.get(7)!;
    order.commercialStatus = "approved";
    order.materialState = "pending_materials";
    order.approvedBomRuleSetId = 1;
    const coordinator = caller(staff(["sales_coordinator"]));
    await coordinator.advance.recordPayment({ orderId: 7, amountMinor: 2000 });
    await coordinator.advance.recordPayment({ orderId: 7, amountMinor: 2999 });
    await expect(coordinator.advance.eligibility({ orderId: 7 })).resolves.toMatchObject({
      eligible: true,
      totalPaidMinor: "4999",
      requiredAdvanceMinor: "5000",
      remainingAdvanceMinor: "1",
      advanceSatisfied: false,
      fullyPaid: false,
    });
    await coordinator.advance.recordPayment({ orderId: 7, amountMinor: 1 });
    await expect(coordinator.advance.eligibility({ orderId: 7 })).resolves.toMatchObject({
      totalPaidMinor: "5000",
      remainingAdvanceMinor: "0",
      advanceSatisfied: true,
      fullyPaid: false,
    });
    await coordinator.advance.recordPayment({ orderId: 7, amountMinor: 5000 });
    await expect(coordinator.advance.eligibility({ orderId: 7 })).resolves.toMatchObject({
      totalPaidMinor: "10000",
      remainingAdvanceMinor: "0",
      advanceSatisfied: true,
      fullyPaid: true,
    });
    await expect(
      coordinator.advance.recordPayment({ orderId: 7, amountMinor: 1 })
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: CONFIRMED_PAYMENT_EXCEEDS_BALANCE,
    });
    await expect(coordinator.advance.eligibility({ orderId: 7 })).resolves.toMatchObject({
      totalPaidMinor: "10000",
      remainingAdvanceMinor: "0",
      fullyPaid: true,
    });
  });

  it("fails closed without an accepted total or a current policy", async () => {
    seed();
    await caller(staff(["admin"])).advance.publishPolicy({ requiredAdvanceBps: 5000 });
    await expect(
      caller(staff(["sales_coordinator"])).advance.eligibility({ orderId: 7 })
    ).resolves.toMatchObject({
      eligible: false,
      reason: "missing_accepted_total",
      acceptedTotalMinor: null,
      requiredAdvanceMinor: null,
      requiredAdvanceBps: null,
      totalPaidMinor: "0",
      advanceSatisfied: false,
      fullyPaid: false,
    });

    state.policies = [];
    await caller(staff(["sales_coordinator"])).advance.setAcceptedTotal({
      orderId: 7,
      acceptedTotalMinor: 10000,
    });
    await expect(
      caller(staff(["admin"])).advance.eligibility({ orderId: 7 })
    ).resolves.toMatchObject({
      eligible: false,
      reason: "missing_advance_policy",
      acceptedTotalMinor: "10000",
      currentAdvancePolicyId: null,
      requiredAdvanceMinor: null,
      advanceSatisfied: false,
    });
    expect(
      (await caller(staff(["sales_coordinator"])).advance.eligibility({ orderId: 7 })).requiredAdvanceMinor
    ).not.toBe("0");
  });

  it("fails closed for historical orders and for an overflowing payment sum", async () => {
    seed({ canonicalNumber: null, commercialStatus: null });
    await expect(
      caller(staff(["admin"])).advance.eligibility({ orderId: 7 })
    ).resolves.toMatchObject({
      eligible: false,
      reason: "not_lifecycle_managed",
      requiredAdvanceMinor: null,
      totalPaidMinor: null,
      advanceSatisfied: false,
    });

    state.orders.clear();
    seed({ acceptedTotalMinor: 100n });
    state.policies.push({
      id: 1,
      requiredAdvanceBps: 5000,
      publishedByStaffUserId: 77,
      publishedAt: 1,
      supersededAt: null,
      isCurrent: 1,
    });
    state.payments.push(
      {
        id: 1,
        doorOrderId: 7,
        amountMinor: MAX_SIGNED_BIGINT,
        reference: null,
        recordedByStaffUserId: 42,
        receivedAt: 1,
        createdAt: 1,
      },
      {
        id: 2,
        doorOrderId: 7,
        amountMinor: 1n,
        reference: null,
        recordedByStaffUserId: 42,
        receivedAt: 1,
        createdAt: 1,
      }
    );
    await expect(
      caller(staff(["sales_coordinator"])).advance.eligibility({ orderId: 7 })
    ).resolves.toMatchObject({
      eligible: false,
      reason: "overflow",
      advanceSatisfied: false,
      requiredAdvanceMinor: null,
    });
  });

  it("does not expose eligibility to unrelated roles or anonymous callers", async () => {
    seed();
    await expect(caller(null).advance.eligibility({ orderId: 7 })).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    await expect(
      caller(staff(["sales_person"])).advance.eligibility({ orderId: 7 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      caller(staff(["stock_manager"])).advance.eligibility({ orderId: 7 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("advance payment regression", () => {
  it("still approves an order that has no advance policy and no accepted total", async () => {
    seed({ commercialStatus: "admin_review", materialState: "not_started" });
    await expect(
      caller(staff(["admin"], 55)).orders.approve({
        orderId: 7,
        acceptedTotalMinor: 999999,
        advanceSatisfied: true,
      } as never)
    ).resolves.toMatchObject({
      applied: true,
      commercialStatus: "approved",
      materialState: "pending_materials",
      canonicalNumber: "SD-2026-000007",
    });
    expect(state.orders.get(7)?.acceptedTotalMinor).toBeNull();
    expect(state.policies).toHaveLength(0);
    expect(state.payments).toHaveLength(0);
    expect(state.audits[0]?.eventType).toBe("order.commercial.approved");
  });

  it("does not treat the legacy payment label as money or as the accepted total", async () => {
    seed({ commercialStatus: null, canonicalNumber: null });
    await expect(
      appRouter.createCaller({ adminToken: "legacy-admin" }).orders.updatePaymentStatus({
        id: 7,
        paymentStatus: "paid",
        acceptedTotalMinor: 5000,
        amountMinor: 5000,
      } as never)
    ).resolves.toEqual({ success: true });
    expect(state.orders.get(7)).toMatchObject({
      paymentStatus: "paid",
      acceptedTotalMinor: null,
    });
    expect(state.payments).toHaveLength(0);
    expect(state.policies).toHaveLength(0);
  });

  it("does not let factory order creation set the accepted total; approval sets it only from the contract total", () => {
    const factory = readFileSync("server/factory-order-create.ts", "utf8");
    const commercial = readFileSync("server/commercial-order-lifecycle.ts", "utf8");
    expect(factory).not.toContain("acceptedTotalMinor");
    expect(commercial).not.toContain("orderPayments");
    expect(commercial).not.toContain("advancePolicies");
    expect(commercial).toContain("acceptedTotalMinor: acceptedFromContract");
  });

  it("rejects anonymous and legacy-admin callers on the financial mutations", async () => {
    seed();
    await expect(
      caller(null).advance.publishPolicy({ requiredAdvanceBps: 1000 })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(
      caller(null, { adminToken: "legacy-admin" }).advance.recordPayment({
        orderId: 7,
        amountMinor: 100,
      })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(
      caller(null).advance.setAcceptedTotal({ orderId: 7, acceptedTotalMinor: 100 })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(state.policies).toHaveLength(0);
    expect(state.payments).toHaveLength(0);
    expect(state.orders.get(7)?.acceptedTotalMinor).toBeNull();
  });
});

describe("staff payment desk read", () => {
  const CANONICAL = "SD-2026-000007";

  function addPayment(amountMinor: bigint, extra: Partial<PaymentRow> = {}, orderId = 7): number {
    const id = state.nextPaymentId++;
    state.payments.push({
      id,
      doorOrderId: orderId,
      amountMinor,
      reference: null,
      recordedByStaffUserId: 42,
      receivedAt: 1_700_000_000_000 + id,
      createdAt: 1_700_000_000_000 + id,
      ...extra,
    });
    return id;
  }

  function desk(canonicalNumber = CANONICAL, roles: StaffRole[] = ["sales_coordinator"]) {
    return caller(staff(roles, 42)).advance.paymentDesk({ canonicalNumber });
  }

  it("is available to sales_coordinator only, including combined roles", async () => {
    readyForPayment({ acceptedTotalMinor: 100000n });
    await expect(desk()).resolves.toMatchObject({ canonicalNumber: CANONICAL });
    await expect(desk(CANONICAL, ["admin", "sales_coordinator"])).resolves.toMatchObject({
      orderId: 7,
    });
    for (const role of ["admin", "sales_person", "stock_manager", "production_manager"] as const) {
      await expect(desk(CANONICAL, [role])).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    await expect(
      caller(null).advance.paymentDesk({ canonicalNumber: CANONICAL })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(
      caller(null, { adminToken: "legacy-admin" }).advance.paymentDesk({ canonicalNumber: CANONICAL })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("denies before touching any order data", async () => {
    readyForPayment({ acceptedTotalMinor: 100000n });
    state.touched = [];
    await expect(desk(CANONICAL, ["sales_person"])).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      caller(null).advance.paymentDesk({ canonicalNumber: CANONICAL })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(state.touched).toEqual([]);
  });

  it("looks the order up by canonical number and tolerates case and spacing", async () => {
    readyForPayment({ acceptedTotalMinor: 100000n });
    seed({ id: 8, canonicalNumber: "SD-2026-000008", commercialStatus: "draft" });
    const view = await desk("  sd-2026-000007 ");
    expect(view).toMatchObject({
      orderId: 7,
      canonicalNumber: CANONICAL,
      customerName: "عميل سري",
      commercialStatus: "approved",
    });
    const other = await desk("SD-2026-000008");
    expect(other.orderId).toBe(8);
    expect(other.commercialStatus).toBe("draft");
  });

  it("fails safely for a missing order and malformed lookups", async () => {
    readyForPayment({ acceptedTotalMinor: 100000n });
    await expect(desk("SD-2026-999999")).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "الطلب غير موجود",
    });
    for (const bad of ["", "   ", "7", "SD 2026 7", "SD-2026-1'; DROP TABLE x", "A".repeat(65)]) {
      await expect(desk(bad)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
  });

  it("cannot find a legacy order that has no canonical number", async () => {
    seed({ id: 9, canonicalNumber: null, commercialStatus: null });
    await expect(desk("SD-2026-000009")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("returns exact totals, history, and the full sum as text", async () => {
    readyForPayment({ acceptedTotalMinor: 100000n });
    const first = addPayment(25000n, { reference: "TRX-1", receivedAt: 1_700_000_100_000 });
    const second = addPayment(15000n, { reference: null, receivedAt: 1_700_000_200_000 });
    const view = await desk();
    expect(view.acceptedTotalMinor).toBe("100000");
    expect(view.totalPaidMinor).toBe("40000");
    expect(view.remainingMinor).toBe("60000");
    expect(typeof view.acceptedTotalMinor).toBe("string");
    expect(view.financialDataVerified).toBe(true);
    expect(view.canRecordPayment).toBe(true);
    expect(view.recordPaymentBlockReason).toBeNull();
    expect(view.canSetAcceptedTotal).toBe(false);
    expect(view.setAcceptedTotalBlockReason).toBe(ACCEPTED_TOTAL_ALREADY_SET);
    expect(view.paymentsTruncated).toBe(false);
    expect([...view.payments].sort((a, b) => a.id - b.id)).toEqual([
      { id: first, amountMinor: "25000", reference: "TRX-1", receivedAt: 1_700_000_100_000, confirmed: true },
      { id: second, amountMinor: "15000", reference: null, receivedAt: 1_700_000_200_000, confirmed: true },
    ]);
  });

  it("keeps values beyond the JavaScript safe-number range exact", async () => {
    readyForPayment({ acceptedTotalMinor: MAX_SIGNED_BIGINT });
    addPayment(9007199254740993n);
    addPayment(1n);
    const view = await desk();
    expect(view.acceptedTotalMinor).toBe("9223372036854775807");
    expect(view.totalPaidMinor).toBe("9007199254740994");
    expect(view.remainingMinor).toBe((MAX_SIGNED_BIGINT - 9007199254740994n).toString());
    expect(view.payments.map((payment) => payment.amountMinor)).toContain("9007199254740993");
    expect(view.canRecordPayment).toBe(true);
  });

  it("sums every confirmed payment even when the visible history is capped", async () => {
    readyForPayment({ acceptedTotalMinor: 1_000_000n });
    for (let i = 0; i < PAYMENT_DESK_HISTORY_LIMIT + 5; i += 1) addPayment(100n);
    const view = await desk();
    expect(view.payments).toHaveLength(PAYMENT_DESK_HISTORY_LIMIT);
    expect(view.paymentsTruncated).toBe(true);
    expect(view.totalPaidMinor).toBe(String(100 * (PAYMENT_DESK_HISTORY_LIMIT + 5)));
    expect(view.remainingMinor).toBe(String(1_000_000 - 100 * (PAYMENT_DESK_HISTORY_LIMIT + 5)));
  });

  it("phase 2: before approval offers the contract total, then payments against it", async () => {
    for (const status of ["draft", "coordinator_review", "admin_review"] as const) {
      seed({ commercialStatus: status });
      const view = await desk();
      expect(view.commercialStatus).toBe(status);
      expect(view.canRecordPayment).toBe(false);
      expect(view.recordPaymentBlockReason).toBe(PAYMENT_REQUIRES_TOTAL);
      expect(view.canSetContractTotal).toBe(true);
      expect(view.canSetAcceptedTotal).toBe(false);
      expect(view.acceptedTotalMinor).toBeNull();
      expect(view.remainingMinor).toBeNull();
      seed({ commercialStatus: status, contractTotalMinor: 9000n } as Partial<OrderRow>);
      const withContract = await desk();
      expect(withContract.contractTotalMinor).toBe("9000");
      expect(withContract.canRecordPayment).toBe(true);
      expect(withContract.remainingMinor).toBe("9000");
    }
  });

  it("blocks payment and total for rejected and cancelled orders but still shows history", async () => {
    for (const status of ["rejected", "cancelled"] as const) {
      state.payments = [];
      readyForPayment({ commercialStatus: status, acceptedTotalMinor: 5000n });
      addPayment(2000n);
      const view = await desk();
      expect(view.canRecordPayment).toBe(false);
      expect(view.recordPaymentBlockReason).toBe(PAYMENT_REQUIRES_OPEN_ORDER);
      expect(view.canSetAcceptedTotal).toBe(false);
      expect(view.payments).toHaveLength(1);
      expect(view.totalPaidMinor).toBe("2000");
    }
  });

  it("treats a canonical order that is not on the lifecycle as ineligible", async () => {
    seed({ commercialStatus: null });
    const view = await desk();
    expect(view.canRecordPayment).toBe(false);
    expect(view.recordPaymentBlockReason).toBe(PAYMENT_REQUIRES_OPEN_ORDER);
    expect(view.canSetAcceptedTotal).toBe(false);
    expect(view.commercialStatus).toBeNull();
  });

  it("phase 2: accepts payment for an approved order regardless of the BOM binding", async () => {
    readyForPayment({ acceptedTotalMinor: 100000n, approvedBomRuleSetId: null });
    expect((await desk()).canRecordPayment).toBe(true);
    readyForPayment({ acceptedTotalMinor: 100000n, approvedBomRuleSetId: 99 });
    expect((await desk()).canRecordPayment).toBe(true);
  });

  it("requires a positive accepted total before payment and offers initialization", async () => {
    readyForPayment();
    const view = await desk();
    expect(view.canRecordPayment).toBe(false);
    expect(view.recordPaymentBlockReason).toBe(PAYMENT_REQUIRES_TOTAL);
    expect(view.canSetAcceptedTotal).toBe(true);
    expect(view.minimumAcceptedTotalMinor).toBeNull();
  });

  it("does not offer initialization after material reservation has started", async () => {
    readyForPayment({ materialState: "fully_reserved" });
    const view = await desk();
    expect(view.canSetAcceptedTotal).toBe(false);
    expect(view.setAcceptedTotalBlockReason).toBe(ACCEPTED_TOTAL_RESERVATION_STARTED);
  });

  it("reports the historical payment floor for a first accepted total", async () => {
    readyForPayment();
    addPayment(5000n);
    addPayment(2500n);
    const view = await desk();
    expect(view.canSetAcceptedTotal).toBe(true);
    expect(view.minimumAcceptedTotalMinor).toBe("7500");
    await expect(
      caller(staff(["sales_coordinator"], 42)).advance.setAcceptedTotal({
        orderId: 7,
        acceptedTotalMinor: "7499",
      })
    ).rejects.toMatchObject({ code: "CONFLICT", message: ACCEPTED_TOTAL_BELOW_PAYMENTS });
    expect(state.orders.get(7)?.acceptedTotalMinor).toBeNull();
  });

  it("marks a fully paid order as not eligible for another payment", async () => {
    readyForPayment({ acceptedTotalMinor: 5000n });
    addPayment(5000n);
    const view = await desk();
    expect(view.remainingMinor).toBe("0");
    expect(view.canRecordPayment).toBe(false);
    expect(view.recordPaymentBlockReason).toBe(PAYMENT_DESK_FULLY_PAID);
  });

  it("treats malformed or inconsistent financial data as ineligible", async () => {
    readyForPayment({ acceptedTotalMinor: 5000n });
    addPayment(6000n);
    const over = await desk();
    expect(over.canRecordPayment).toBe(false);
    expect(over.recordPaymentBlockReason).toBe(PAYMENT_DESK_PAID_EXCEEDS_TOTAL);
    expect(over.remainingMinor).toBeNull();
    expect(over.financialDataVerified).toBe(false);

    state.payments = [];
    addPayment(0n);
    const badPayment = await desk();
    expect(badPayment.totalPaidMinor).toBeNull();
    expect(badPayment.remainingMinor).toBeNull();
    expect(badPayment.canRecordPayment).toBe(false);
    expect(badPayment.recordPaymentBlockReason).toBe(CONFIRMED_PAYMENT_SUM_UNVERIFIED);
    expect(badPayment.payments[0]?.amountMinor).toBeNull();

    state.payments = [];
    addPayment(-5n);
    readyForPayment();
    const unverifiedForTotal = await desk();
    expect(unverifiedForTotal.canSetAcceptedTotal).toBe(false);
    expect(unverifiedForTotal.setAcceptedTotalBlockReason).toBe(CONFIRMED_PAYMENT_SUM_UNVERIFIED);

    state.payments = [];
    for (const bad of [0n, -1n, MAX_SIGNED_BIGINT + 1n]) {
      readyForPayment({ acceptedTotalMinor: bad });
      const view = await desk();
      expect(view.acceptedTotalMinor).toBeNull();
      expect(view.canRecordPayment).toBe(false);
      expect(view.recordPaymentBlockReason).toBe(PAYMENT_REQUIRES_TOTAL);
      expect(view.canSetAcceptedTotal).toBe(false);
    }
  });

  it("performs no database writes", async () => {
    readyForPayment({ acceptedTotalMinor: 100000n });
    addPayment(1000n);
    const before = takeSnapshot();
    await desk();
    await desk();
    const after = takeSnapshot();
    expect(after).toEqual(before);
    expect(state.orderSets).toEqual([]);
    expect(state.policySets).toEqual([]);
    const source = readFileSync("server/advance-payment.ts", "utf8");
    const readOnly = source.slice(source.indexOf("export async function readPaymentDesk"));
    for (const forbidden of [".insert(", ".update(", ".delete(", '.for("update")', "pool."]) {
      expect(readOnly).not.toContain(forbidden);
    }
    const router = readFileSync("server/advance-payment.router.ts", "utf8");
    const deskProc = router.slice(
      router.indexOf("paymentDesk:"),
      router.indexOf("eligibility:")
    );
    expect(deskProc).toContain('requireStaffRole("sales_coordinator")');
    expect(deskProc).toContain(".query(");
    expect(deskProc).not.toContain(".mutation(");
  });

  it("orders history newest first in SQL and sums with the authoritative writer helper", () => {
    const source = readFileSync("server/advance-payment.ts", "utf8");
    const readOnly = source.slice(source.indexOf("export async function readPaymentDesk"));
    expect(readOnly).toContain("desc(schema.orderPayments.receivedAt)");
    expect(readOnly).toContain("await readPaymentTotals(reader, order.id)");
    expect(readOnly).toContain("assertPaymentRecordingAllowed(paymentOrder)");
  });

  it("adds no second confirmed-payment writer", () => {
    const router = readFileSync("server/advance-payment.router.ts", "utf8");
    // Phase 2 adds setContractTotal (orders only) and confirmPayment (confirmations only).
    expect(router.match(/\.mutation\(/g)).toHaveLength(5);
    for (const name of ["publishPolicy", "setAcceptedTotal", "recordPayment", "confirmPayment"]) {
      expect(router).toContain(`${name}: requireStaffRole(`);
    }
    expect(router).toContain("setContractTotal: requireAnyStaffRole(");
    expect(router).not.toContain("orderPayments");
    const inserters = readdirSync("server")
      .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
      .filter((name) => readFileSync(join("server", name), "utf8").includes("insert(schema.orderPayments)"));
    expect(inserters).toEqual(["advance-payment.ts"]);
  });

  it("registers an accepted total before approval and keeps it immutable afterwards", async () => {
    seed({ commercialStatus: "draft" });
    const coordinator = caller(staff(["sales_coordinator"], 42));
    const before = await desk();
    // Phase 2: the desk steers drafts to the contract total; the server path stays for old orders.
    expect(before.canSetAcceptedTotal).toBe(false);
    expect(before.canSetContractTotal).toBe(true);
    expect(before.canRecordPayment).toBe(false);

    const saved = await coordinator.advance.setAcceptedTotal({
      orderId: 7,
      acceptedTotalMinor: "150000",
    });
    expect(saved).toMatchObject({ applied: true, acceptedTotalMinor: "150000", canonicalNumber: CANONICAL });

    const after = await desk();
    expect(after.acceptedTotalMinor).toBe("150000");
    expect(after.canSetAcceptedTotal).toBe(false);
    expect(after.setAcceptedTotalBlockReason).toBe(ACCEPTED_TOTAL_ALREADY_SET);
    // Phase 2: once a total exists, a draft order can take (unconfirmed) payments.
    expect(after.canRecordPayment).toBe(true);

    await expect(
      coordinator.advance.setAcceptedTotal({ orderId: 7, acceptedTotalMinor: "150001" })
    ).rejects.toMatchObject({ code: "CONFLICT", message: "إجمالي القبول محدد مسبقاً ولا يتغير" });
    expect((await desk()).acceptedTotalMinor).toBe("150000");

    const repeat = await coordinator.advance.setAcceptedTotal({
      orderId: 7,
      acceptedTotalMinor: "150000",
    });
    expect(repeat.applied).toBe(false);
    expect(state.audits.filter((row) => row.eventType === ACCEPTED_TOTAL_SET_EVENT)).toHaveLength(1);
  });

  it("keeps the backend payment gates authoritative and the desk in step after each payment", async () => {
    readyForPayment({ acceptedTotalMinor: 100000n });
    const coordinator = caller(staff(["sales_coordinator"], 42));

    const partial = await coordinator.advance.recordPayment({
      orderId: 7,
      amountMinor: "40000",
      reference: "  TRX-9  ",
    });
    expect(partial).toMatchObject({ orderId: 7, canonicalNumber: CANONICAL, amountMinor: "40000" });
    expect(partial.paymentId).toBeGreaterThan(0);

    const view = await desk();
    expect(view.totalPaidMinor).toBe("40000");
    expect(view.remainingMinor).toBe("60000");
    expect(view.payments.map((payment) => payment.id)).toContain(partial.paymentId);
    expect(view.payments.find((payment) => payment.id === partial.paymentId)?.reference).toBe("TRX-9");

    await expect(
      coordinator.advance.recordPayment({ orderId: 7, amountMinor: "60001" })
    ).rejects.toMatchObject({ code: "CONFLICT", message: CONFIRMED_PAYMENT_EXCEEDS_BALANCE });
    expect(state.payments).toHaveLength(1);

    await coordinator.advance.recordPayment({ orderId: 7, amountMinor: "60000" });
    const settled = await desk();
    expect(settled.remainingMinor).toBe("0");
    expect(settled.canRecordPayment).toBe(false);
    expect(settled.recordPaymentBlockReason).toBe(PAYMENT_DESK_FULLY_PAID);
  });

  it("does not let a desk that reports eligibility override the writer when state changes", async () => {
    readyForPayment({ acceptedTotalMinor: 100000n });
    expect((await desk()).canRecordPayment).toBe(true);
    state.orders.get(7)!.commercialStatus = "cancelled";
    await expect(
      caller(staff(["sales_coordinator"], 42)).advance.recordPayment({ orderId: 7, amountMinor: "100" })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(state.payments).toHaveLength(0);
  });
});

describe("payment idempotency", () => {
  it("replays the identical request safely and returns replayed: true with original receipt", async () => {
    readyForPayment({ acceptedTotalMinor: 100000n });
    const coordinator = caller(staff(["sales_coordinator"], 42));
    const key = "11111111-2222-4333-8444-555555555555";

    const first = await coordinator.advance.recordPayment({
      orderId: 7,
      amountMinor: 25000,
      reference: "TRX-IDEMP-1",
      idempotencyKey: key,
    });
    expect(first).toMatchObject({
      paymentId: 1,
      orderId: 7,
      canonicalNumber: "SD-2026-000007",
      amountMinor: "25000",
      replayed: false,
    });
    expect(state.payments).toHaveLength(1);
    expect(state.audits).toHaveLength(1);
    expect(state.payments[0]?.idempotencyKey).toBe(key);

    // Replay with exact same payload:
    const replay = await coordinator.advance.recordPayment({
      orderId: 7,
      amountMinor: 25000,
      reference: "TRX-IDEMP-1",
      idempotencyKey: key,
    });
    expect(replay).toMatchObject({
      paymentId: 1,
      orderId: 7,
      canonicalNumber: "SD-2026-000007",
      amountMinor: "25000",
      replayed: true,
    });

    // Exactly one payment row and one audit event exist:
    expect(state.payments).toHaveLength(1);
    expect(state.audits).toHaveLength(1);
  });

  it("replays safely even after the order is fully settled", async () => {
    readyForPayment({ acceptedTotalMinor: 50000n });
    const coordinator = caller(staff(["sales_coordinator"], 42));
    const key = "22222222-3333-4444-8555-666666666666";

    // Full payment:
    const first = await coordinator.advance.recordPayment({
      orderId: 7,
      amountMinor: 50000,
      reference: "SETTLE-ALL",
      idempotencyKey: key,
    });
    expect(first.paymentId).toBe(1);

    // Replay when remaining balance is now 0:
    const replay = await coordinator.advance.recordPayment({
      orderId: 7,
      amountMinor: 50000,
      reference: "SETTLE-ALL",
      idempotencyKey: key,
    });
    expect(replay).toMatchObject({
      paymentId: 1,
      replayed: true,
    });
    expect(state.payments).toHaveLength(1);
  });

  it("replays safely even after the order has been cancelled", async () => {
    readyForPayment({ acceptedTotalMinor: 50000n });
    const coordinator = caller(staff(["sales_coordinator"], 42));
    const key = "33333333-4444-4555-8666-777777777777";

    const first = await coordinator.advance.recordPayment({
      orderId: 7,
      amountMinor: 20000,
      reference: "BEFORE-CANCEL",
      idempotencyKey: key,
    });
    expect(first.paymentId).toBe(1);

    // Order is cancelled later:
    state.orders.get(7)!.commercialStatus = "cancelled";

    // Replay must still return original receipt:
    const replay = await coordinator.advance.recordPayment({
      orderId: 7,
      amountMinor: 20000,
      reference: "BEFORE-CANCEL",
      idempotencyKey: key,
    });
    expect(replay).toMatchObject({
      paymentId: 1,
      replayed: true,
    });
    expect(state.payments).toHaveLength(1);
  });

  it("conflicts when the same key is reused with different amount, reference, actor, or order", async () => {
    readyForPayment({ acceptedTotalMinor: 100000n });
    seed({
      id: 8,
      canonicalNumber: "SD-2026-000008",
      commercialStatus: "approved",
      approvedBomRuleSetId: 1,
      acceptedTotalMinor: 100000n,
    });
    const coordinator = caller(staff(["sales_coordinator"], 42));
    const key = "44444444-5555-4666-8777-888888888888";

    await coordinator.advance.recordPayment({
      orderId: 7,
      amountMinor: 10000,
      reference: "REF-A",
      idempotencyKey: key,
    });

    // Mismatched amount:
    await expect(
      coordinator.advance.recordPayment({
        orderId: 7,
        amountMinor: 20000,
        reference: "REF-A",
        idempotencyKey: key,
      })
    ).rejects.toMatchObject({ code: "CONFLICT", message: IDEMPOTENCY_PAYLOAD_MISMATCH });

    // Mismatched reference:
    await expect(
      coordinator.advance.recordPayment({
        orderId: 7,
        amountMinor: 10000,
        reference: "REF-B",
        idempotencyKey: key,
      })
    ).rejects.toMatchObject({ code: "CONFLICT", message: IDEMPOTENCY_PAYLOAD_MISMATCH });

    // Mismatched actor:
    const otherCoordinator = caller(staff(["sales_coordinator"], 99));
    await expect(
      otherCoordinator.advance.recordPayment({
        orderId: 7,
        amountMinor: 10000,
        reference: "REF-A",
        idempotencyKey: key,
      })
    ).rejects.toMatchObject({ code: "CONFLICT", message: IDEMPOTENCY_PAYLOAD_MISMATCH });

    // Mismatched order:
    await expect(
      coordinator.advance.recordPayment({
        orderId: 8,
        amountMinor: 10000,
        reference: "REF-A",
        idempotencyKey: key,
      })
    ).rejects.toMatchObject({ code: "CONFLICT", message: IDEMPOTENCY_PAYLOAD_MISMATCH });

    expect(state.payments).toHaveLength(1);
  });

  it("rejects missing or malformed idempotency keys at the schema gate", async () => {
    readyForPayment({ acceptedTotalMinor: 100000n });
    const coordinator = caller(staff(["sales_coordinator"], 42));

    // Missing key:
    await expect(
      (coordinator.advance as any).rawRecordPayment({
        orderId: 7,
        amountMinor: 10000,
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    // Malformed formats:
    for (const badKey of [
      "",
      "not-a-uuid",
      "12345",
      "11111111-2222-4333-8444-55555555555G",
      "11111111-2222-4333-8444-555555555555-extra",
      "11111111-2222-4333-8444-55555555555",
      "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee".toUpperCase(),
      "11111111-2222-1333-8444-555555555555",
      "11111111-2222-3333-8444-555555555555",
      "11111111-2222-5333-8444-555555555555",
      "11111111-2222-4333-c444-555555555555",
    ]) {
      await expect(
        coordinator.advance.recordPayment({
          orderId: 7,
          amountMinor: 10000,
          idempotencyKey: badKey,
        })
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }

    expect(state.payments).toHaveLength(0);
  });

  it("allows distinct keys on the same order to succeed independently within remaining balance", async () => {
    readyForPayment({ acceptedTotalMinor: 100000n });
    const coordinator = caller(staff(["sales_coordinator"], 42));

    const p1 = await coordinator.advance.recordPayment({
      orderId: 7,
      amountMinor: 20000,
      reference: "PART-1",
      idempotencyKey: "aaaaaaaa-1111-4111-8111-111111111111",
    });
    const p2 = await coordinator.advance.recordPayment({
      orderId: 7,
      amountMinor: 30000,
      reference: "PART-2",
      idempotencyKey: "bbbbbbbb-2222-4222-8222-222222222222",
    });

    expect(p1.paymentId).toBe(1);
    expect(p2.paymentId).toBe(2);
    expect(p1.replayed).toBe(false);
    expect(p2.replayed).toBe(false);
    expect(state.payments).toHaveLength(2);
    expect(state.audits).toHaveLength(2);
  });

  it("does not replay a payment when a nested deadlock aborts the insert", async () => {
    readyForPayment({ acceptedTotalMinor: 100000n });
    const coordinator = caller(staff(["sales_coordinator"], 42));
    state.forceDeadlock = true;
    await expect(
      coordinator.advance.recordPayment({
        orderId: 7,
        amountMinor: 10000,
        reference: "DEADLOCK",
        idempotencyKey: "abababab-1111-4111-8111-111111111111",
      })
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: "تعارض في عملية الدفعة المقدمة",
    });
    expect(state.payments).toHaveLength(0);
    expect(state.audits).toHaveLength(0);
  });

  it("recovers a matching winner only after a duplicate of the idempotency unique index", async () => {
    readyForPayment({ acceptedTotalMinor: 100000n });
    const coordinator = caller(staff(["sales_coordinator"], 42));
    const key = "cccccccc-3333-4333-8333-333333333333";
    const first = await coordinator.advance.recordPayment({
      orderId: 7,
      amountMinor: 10000,
      reference: "RACE",
      idempotencyKey: key,
    });
    expect(state.audits).toHaveLength(1);
    state.idempotencyLookupMisses = 1;
    const replay = await coordinator.advance.recordPayment({
      orderId: 7,
      amountMinor: 10000,
      reference: "RACE",
      idempotencyKey: key,
    });
    expect(replay).toMatchObject({ paymentId: first.paymentId, replayed: true, amountMinor: "10000" });
    expect(state.payments).toHaveLength(1);
    expect(state.audits).toHaveLength(1);
  });

  it("does not treat an unrelated unique-index violation as an idempotent replay", async () => {
    readyForPayment({ acceptedTotalMinor: 100000n });
    const coordinator = caller(staff(["sales_coordinator"], 42));
    state.unrelatedDuplicateIndex = "door_orders.canonical_number";
    await expect(
      coordinator.advance.recordPayment({
        orderId: 7,
        amountMinor: 10000,
        reference: "OTHER",
        idempotencyKey: "dddddddd-4444-4444-8444-444444444444",
      })
    ).rejects.toMatchObject({ code: "CONFLICT", message: "تعارض في عملية الدفعة المقدمة" });
    expect(state.payments).toHaveLength(0);
    expect(state.audits).toHaveLength(0);
  });

  it("fails closed when the idempotency duplicate has no readable winner", async () => {
    readyForPayment({ acceptedTotalMinor: 100000n });
    const coordinator = caller(staff(["sales_coordinator"], 42));
    state.forceIdempotencyDuplicate = true;
    await expect(
      coordinator.advance.recordPayment({
        orderId: 7,
        amountMinor: 10000,
        idempotencyKey: "eeeeeeee-5555-4555-8555-555555555555",
      })
    ).rejects.toMatchObject({ code: "CONFLICT", message: IDEMPOTENCY_WINNER_UNVERIFIED });
    expect(state.payments).toHaveLength(0);
    expect(state.audits).toHaveLength(0);
  });

  it("fails closed when the duplicate winner payload does not match", async () => {
    readyForPayment({ acceptedTotalMinor: 100000n });
    const coordinator = caller(staff(["sales_coordinator"], 42));
    const key = "ffffffff-6666-4666-8666-666666666666";
    await coordinator.advance.recordPayment({
      orderId: 7,
      amountMinor: 10000,
      reference: "OWN",
      idempotencyKey: key,
    });
    state.idempotencyLookupMisses = 1;
    await expect(
      coordinator.advance.recordPayment({
        orderId: 7,
        amountMinor: 20000,
        reference: "OWN",
        idempotencyKey: key,
      })
    ).rejects.toMatchObject({ code: "CONFLICT", message: IDEMPOTENCY_PAYLOAD_MISMATCH });
    expect(state.payments).toHaveLength(1);
    expect(state.audits).toHaveLength(1);
  });
});

describe("phase 2: admin payment confirmation", () => {
  function recorded(amountMinor: bigint, orderId = 7) {
    const id = state.nextPaymentId++;
    state.payments.push({
      id,
      doorOrderId: orderId,
      amountMinor,
      reference: "TRX",
      recordedByStaffUserId: 42,
      receivedAt: 1_700_000_000_000 + id,
      createdAt: 1_700_000_000_000 + id,
    });
    state.unconfirmedPaymentIds.push(id);
    return id;
  }

  it("counts only confirmed payments as paid and shows the rest apart", async () => {
    readyForPayment({ acceptedTotalMinor: 10000n });
    recorded(3000n);
    const view = await caller(staff(["sales_coordinator"], 42)).advance.paymentDesk({ canonicalNumber: "SD-2026-000007" });
    expect(view.totalPaidMinor).toBe("0");
    expect(view.unconfirmedMinor).toBe("3000");
    expect(view.remainingMinor).toBe("7000");
    expect(view.payments[0]?.confirmed).toBe(false);
  });

  it("lists pending payments for the admin and confirms once, with an audit row", async () => {
    readyForPayment({ acceptedTotalMinor: 10000n });
    const paymentId = recorded(3000n);
    const admin = caller(staff(["admin"], 77));
    const pending = await admin.advance.pendingConfirmations();
    expect(pending.rows.map((row) => row.paymentId)).toEqual([paymentId]);
    const first = await admin.advance.confirmPayment({ paymentId, note: "تحويل بنكي" });
    expect(first).toMatchObject({ paymentId, orderId: 7, amountMinor: "3000", replayed: false });
    expect(state.confirmations).toHaveLength(1);
    expect(state.confirmations[0]).toMatchObject({ paymentId, doorOrderId: 7, confirmedByStaffUserId: 77, note: "تحويل بنكي" });
    const audit = state.audits.find((row) => row.eventType === "order.payment.confirmed");
    expect(audit).toMatchObject({ entityId: 7, actorStaffUserId: 77 });
    const again = await admin.advance.confirmPayment({ paymentId });
    expect(again.replayed).toBe(true);
    expect(state.confirmations).toHaveLength(1);
    expect(state.audits.filter((row) => row.eventType === "order.payment.confirmed")).toHaveLength(1);
    expect((await admin.advance.pendingConfirmations()).rows).toEqual([]);
    // order_payments itself was never updated.
    expect(state.payments[0]).toMatchObject({ id: paymentId, amountMinor: 3000n });
  });

  it.each<StaffRole>(["sales_coordinator", "sales_person", "stock_manager", "production_manager"])(
    "refuses confirmation and the pending list to %s",
    async (role) => {
      readyForPayment({ acceptedTotalMinor: 10000n });
      const paymentId = recorded(1000n);
      await expect(caller(staff([role], 50)).advance.confirmPayment({ paymentId })).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(caller(staff([role], 50)).advance.pendingConfirmations()).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(state.confirmations).toHaveLength(0);
    }
  );

  it("counts unconfirmed money against the ceiling", async () => {
    readyForPayment({ acceptedTotalMinor: 5000n });
    recorded(4000n);
    await expect(
      caller(staff(["sales_coordinator"], 42)).advance.recordPayment({ orderId: 7, amountMinor: 1001 })
    ).rejects.toMatchObject({ code: "CONFLICT", message: CONFIRMED_PAYMENT_EXCEEDS_BALANCE });
  });
});

describe("phase 2: contract total until approval", () => {
  it("sets and changes the contract total before approval with before/after audit", async () => {
    seed({ commercialStatus: "coordinator_review" });
    const coordinator = caller(staff(["sales_coordinator"], 42));
    await expect(coordinator.advance.setContractTotal({ orderId: 7, contractTotalMinor: "50000" })).resolves.toMatchObject({
      applied: true,
      contractTotalMinor: "50000",
    });
    await coordinator.advance.setContractTotal({ orderId: 7, contractTotalMinor: "60000" });
    const audits = state.audits.filter((row) => row.eventType === "order.contract_total.set");
    expect(audits.map((row) => [row.beforeJson, row.afterJson])).toEqual([
      [{ contractTotalMinor: null }, { contractTotalMinor: "50000" }],
      [{ contractTotalMinor: "50000" }, { contractTotalMinor: "60000" }],
    ]);
    expect(state.orders.get(7)?.contractTotalMinor).toBe(60000n);
  });

  it("never goes below recorded payments and locks after approval", async () => {
    seed({ commercialStatus: "draft", contractTotalMinor: 9000n });
    state.payments.push({
      id: 1,
      doorOrderId: 7,
      amountMinor: 4000n,
      reference: null,
      recordedByStaffUserId: 42,
      receivedAt: 1,
      createdAt: 1,
    });
    state.nextPaymentId = 2;
    const coordinator = caller(staff(["sales_coordinator"], 42));
    await expect(coordinator.advance.setContractTotal({ orderId: 7, contractTotalMinor: "3999" })).rejects.toMatchObject({
      code: "CONFLICT",
      message: "الإجمالي التعاقدي أقل من مجموع الدفعات المسجلة على الطلب.",
    });
    state.orders.get(7)!.commercialStatus = "approved";
    await expect(coordinator.advance.setContractTotal({ orderId: 7, contractTotalMinor: "9500" })).rejects.toMatchObject({
      code: "CONFLICT",
      message: "الإجمالي التعاقدي يُعدَّل حتى الاعتماد فقط، وبعده يُقفل.",
    });
  });

  it("refuses the contract total to roles outside sales coordination and admin", async () => {
    seed({ commercialStatus: "draft" });
    for (const role of ["sales_person", "stock_manager", "production_manager"] as const) {
      await expect(
        caller(staff([role], 51)).advance.setContractTotal({ orderId: 7, contractTotalMinor: "1000" })
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
  });
});

describe("phase 2: approvalAdvanceGate at approval", () => {
  afterEach(() => resetTestFactorySettings());

  async function withPolicy(bps: number) {
    await caller(staff(["admin"], 77)).advance.publishPolicy({ requiredAdvanceBps: bps });
  }

  it("block refuses approval until the confirmed advance reaches the policy", async () => {
    await withPolicy(3000);
    seed({ commercialStatus: "admin_review", contractTotalMinor: 10000n });
    state.payments.push({ id: 1, doorOrderId: 7, amountMinor: 3000n, reference: null, recordedByStaffUserId: 42, receivedAt: 1, createdAt: 1 });
    state.nextPaymentId = 2;
    state.unconfirmedPaymentIds = [1];
    await expect(caller(staff(["admin"], 55)).orders.approve({ orderId: 7 })).rejects.toMatchObject({
      code: "CONFLICT",
      message: expect.stringContaining("لا يمكن الاعتماد قبل تأكيد الدفعة المقدمة المطلوبة"),
    });
    expect(state.orders.get(7)?.commercialStatus).toBe("admin_review");
    state.unconfirmedPaymentIds = [];
    await expect(caller(staff(["admin"], 55)).orders.approve({ orderId: 7 })).resolves.toMatchObject({
      commercialStatus: "approved",
    });
  });

  it("warn approves, records the shortfall, and copies the contract total into the accepted total", async () => {
    setTestFactorySettings({ approvalAdvanceGate: "warn" });
    await withPolicy(3000);
    seed({ commercialStatus: "admin_review", contractTotalMinor: 10000n });
    await expect(caller(staff(["admin"], 55)).orders.approve({ orderId: 7 })).resolves.toMatchObject({
      commercialStatus: "approved",
    });
    expect(state.orders.get(7)?.acceptedTotalMinor).toBe(10000n);
    const approval = state.audits.find((row) => row.eventType === "order.commercial.approved");
    expect(approval?.afterJson).toMatchObject({ advanceSatisfied: false, requiredAdvanceMinor: "3000", confirmedPaidMinor: "0" });
    const accepted = state.audits.find((row) => row.eventType === "order.accepted_total.set");
    expect(accepted?.afterJson).toEqual({ acceptedTotalMinor: "10000", source: "contract_total_at_approval" });
  });

  it("no published policy means no advance requirement in either mode", async () => {
    seed({ commercialStatus: "admin_review", contractTotalMinor: 10000n });
    await expect(caller(staff(["admin"], 55)).orders.approve({ orderId: 7 })).resolves.toMatchObject({
      commercialStatus: "approved",
    });
  });
});
