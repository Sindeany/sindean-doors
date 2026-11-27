import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import type { MySql2Database } from "drizzle-orm/mysql2";
import * as schema from "../drizzle/schema.js";
import { db, pool } from "./db.js";

/**
 * Advance-payment eligibility.
 *
 * Money is integer minor units (SAR halalas). Arithmetic uses BigInt.
 * accepted_total_minor is set once by a sales coordinator and is not derived
 * from legacy total_price. door_orders.payment_status is not payment evidence.
 *
 * Current policy: exactly one advance_policies row has is_current = 1.
 * Publication takes the connection-scoped lock `sindian_advance_policy_publish`
 * and holds it until after commit, same as staff bootstrap. Concurrent
 * publishers therefore serialize: both commit, and the later one is current.
 * UNIQUE(is_current) is the database backstop. A duplicate-key, deadlock, or
 * lock-wait timeout becomes CONFLICT rather than an internal error.
 * The lock is released on this connection after commit or rollback. If release
 * fails, the connection is destroyed so the pool cannot reuse a held lock.
 *
 * A repeated accepted-total command with the same minor value is idempotent
 * only when order.accepted_total.set already records that value. A different
 * value is CONFLICT. The accepted total may still be set before approval.
 * Confirmed payments are insert-only.
 *
 * A new confirmed payment is recorded only when the order row is locked in
 * that same transaction and already shows final commercial approval plus an
 * existing BOM rule-set id. Draft, review, rejected, cancelled, legacy, and
 * approved-but-unbound orders are refused. The same locked read must show a
 * positive accepted total, and the proposed payment plus confirmed payments
 * already stored for that order must not exceed it. Partial payments and a
 * payment of the exact remainder are allowed. The insert does not approve the
 * order, change the accepted total, or release material. Money already
 * recorded on an order that is later cancelled, and any refund or reallocation,
 * are separate recovery problems and are not reversed here.
 *
 * The first accepted total is still set before approval. If confirmed payments
 * already exist, that first total cannot be lower than their sum. An
 * established total stays immutable.
 *
 * Eligibility is derived. It does not approve, reserve, or release material.
 * Missing accepted total or missing current policy fails closed.
 *
 * Phase 2 (supersedes the approval-only rule above for recording):
 *  - A coordinator records a payment from draft through approval and after it. Rejected,
 *    cancelled and legacy orders are refused. The cap is the contract total before approval
 *    (contract_total_minor) and the accepted total after it; every recorded payment, confirmed
 *    or not, counts against the cap.
 *  - A recorded payment is UNCONFIRMED until an admin confirms it in order_payment_confirmations
 *    (one row per payment, insert-only). order_payments is never modified.
 *  - "Paid" for advance eligibility, reservation, material release, commercial release and delivery
 *    is the CONFIRMED sum only (sumConfirmedPayments). Unconfirmed money is shown apart.
 *  - The contract total is typed with the order and editable until approval, never below the
 *    payments already recorded. Approval copies it into accepted_total_minor.
 */

export const ADVANCE_POLICY_LOCK = "sindian_advance_policy_publish";
const ADVANCE_POLICY_LOCK_TIMEOUT_SECONDS = 15;

export const ADVANCE_POLICY_PUBLISHED_EVENT = "advance.policy.published";
export const ACCEPTED_TOTAL_SET_EVENT = "order.accepted_total.set";
export const PAYMENT_RECORDED_EVENT = "order.payment.recorded";
export const PAYMENT_CONFIRMED_EVENT = "order.payment.confirmed";
export const CONTRACT_TOTAL_SET_EVENT = "order.contract_total.set";
export const PAYMENT_REQUIRES_OPEN_ORDER =
  "لا يمكن تسجيل دفعة على طلب مرفوض أو ملغى أو خارج دورة الاعتماد.";
export const PAYMENT_REQUIRES_TOTAL =
  "حدد الإجمالي التعاقدي للطلب قبل تسجيل الدفعة.";
export const CONTRACT_TOTAL_LOCKED =
  "الإجمالي التعاقدي يُعدَّل حتى الاعتماد فقط، وبعده يُقفل.";
export const CONTRACT_TOTAL_BELOW_PAYMENTS =
  "الإجمالي التعاقدي أقل من مجموع الدفعات المسجلة على الطلب.";
export const CONFIRMED_PAYMENT_REQUIRES_APPROVAL =
  "لا يمكن تسجيل دفعة مؤكدة قبل الاعتماد التجاري النهائي للطلب وربط نسخة قواعد المواد.";
export const CONFIRMED_PAYMENT_REQUIRES_ACCEPTED_TOTAL =
  "لا يمكن تسجيل دفعة مؤكدة قبل تحديد إجمالي قبول تعاقدي موجب.";
export const CONFIRMED_PAYMENT_EXCEEDS_BALANCE =
  "مبلغ الدفعة يتجاوز الرصيد المتبقي من الإجمالي التعاقدي.";
export const CONFIRMED_PAYMENT_SUM_UNVERIFIED =
  "تعذر التحقق من مجموع الدفعات المؤكدة.";
export const ACCEPTED_TOTAL_BELOW_PAYMENTS =
  "إجمالي القبول أقل من مجموع الدفعات المؤكدة.";
export const IDEMPOTENCY_KEY_INVALID =
  "مفتاح عدم التكرار يجب أن يكون بصيغة UUID صالحة";
export const IDEMPOTENCY_PAYLOAD_MISMATCH =
  "مفتاح عدم التكرار مستخدم مسبقاً ببيانات مختلفة";
export const IDEMPOTENCY_WINNER_UNVERIFIED =
  "تعذر تحديد الدفعة المطابقة لمفتاح عدم التكرار؛ يلزم تسوية يدوية";
export const IDEMPOTENCY_UNIQUE_INDEX = "order_payments_idempotency_key_uq";

/** Canonical lowercase UUIDv4: version nibble 4 and RFC 4122 variant bits. */
export const CANONICAL_UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function assertCanonicalUuid(value: unknown): string {
  if (typeof value !== "string" || !CANONICAL_UUID_PATTERN.test(value)) {
    throw new AdvancePaymentError("BAD_REQUEST", IDEMPOTENCY_KEY_INVALID);
  }
  return value;
}

/** Signed MySQL BIGINT upper bound. Values above this are rejected. */
export const MAX_SIGNED_BIGINT = 9223372036854775807n;
const BPS_DIVISOR = 10000n;

const ACCEPTED_TOTAL_MATERIAL_STATES = new Set(["not_started", "pending_materials"]);
const CLOSED_COMMERCIAL_STATUSES = new Set(["rejected", "cancelled"]);
const PAYMENT_OPEN_STATUSES = new Set(["draft", "coordinator_review", "admin_review", "approved"]);
const PRE_APPROVAL_STATUSES = new Set(["draft", "coordinator_review", "admin_review"]);

export class AdvancePaymentError extends Error {
  readonly code: "NOT_FOUND" | "CONFLICT" | "BAD_REQUEST";

  constructor(code: "NOT_FOUND" | "CONFLICT" | "BAD_REQUEST", message: string) {
    super(message);
    this.name = "AdvancePaymentError";
    this.code = code;
  }
}

export type AdvanceTx = Pick<
  MySql2Database<typeof schema>,
  "insert" | "select" | "update"
>;

export type AdvanceEligibilityReason =
  | "not_lifecycle_managed"
  | "missing_accepted_total"
  | "invalid_accepted_total"
  | "missing_advance_policy"
  | "invalid_advance_policy"
  | "overflow";

export type AdvanceEligibility = {
  eligible: boolean;
  reason: AdvanceEligibilityReason | null;
  acceptedTotalMinor: string | null;
  currentAdvancePolicyId: number | null;
  requiredAdvanceBps: number | null;
  requiredAdvanceMinor: string | null;
  totalPaidMinor: string | null;
  remainingAdvanceMinor: string | null;
  advanceSatisfied: boolean;
  fullyPaid: boolean;
};

type OrderMoneyRow = {
  id: number;
  canonicalNumber: string | null;
  commercialStatus: string | null;
  materialState: string | null;
  acceptedTotalMinor: bigint | null;
  /** Whole SAR typed at order entry (door_orders.total_price). Read for the audit trail only. */
  totalPrice?: number | null;
};

type PaymentOrderRow = OrderMoneyRow & {
  approvedBomRuleSetId: number | null;
  contractTotalMinor?: bigint | null;
};

function insertIdOf(result: unknown): number {
  const header = Array.isArray(result) ? result[0] : result;
  const insertId = Number((header as { insertId?: number } | undefined)?.insertId);
  return Number.isInteger(insertId) && insertId > 0 ? insertId : 0;
}

function databaseErrorParts(error: unknown): Array<{ errno: number | null; code: string; message: string }> {
  const found: Array<{ errno: number | null; code: string; message: string }> = [];
  const queue: unknown[] = [error];
  const seen = new Set<unknown>();
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || typeof current !== "object" || seen.has(current)) continue;
    seen.add(current);
    const record = current as { errno?: unknown; code?: unknown; message?: unknown; cause?: unknown };
    found.push({
      errno: typeof record.errno === "number" ? record.errno : null,
      code: typeof record.code === "string" ? record.code : "",
      message: typeof record.message === "string" ? record.message : "",
    });
    if ("cause" in record) queue.push(record.cause);
  }
  return found;
}

/** Maps expected InnoDB races to CONFLICT. Audit and validation errors pass through. */
export function conflictFromAdvanceDatabaseError(error: unknown): AdvancePaymentError | null {
  for (const part of databaseErrorParts(error)) {
    if (
      part.errno === 1062 ||
      part.errno === 1205 ||
      part.errno === 1213 ||
      part.code === "ER_DUP_ENTRY" ||
      part.code === "ER_LOCK_WAIT_TIMEOUT" ||
      part.code === "ER_LOCK_DEADLOCK" ||
      part.message.includes("Duplicate entry") ||
      part.message.includes("Lock wait timeout") ||
      part.message.includes("Deadlock found")
    ) {
      return new AdvancePaymentError("CONFLICT", "تعارض في عملية الدفعة المقدمة");
    }
  }
  return null;
}

function rethrowAdvance(error: unknown): never {
  if (error instanceof AdvancePaymentError) throw error;
  const conflict = conflictFromAdvanceDatabaseError(error);
  if (conflict) {
    if (process.env.PAYMENT_REHEARSAL_DIAGNOSTICS === "1") conflict.cause = error;
    throw conflict;
  }
  throw error;
}

function requireActor(actorStaffUserId: number): void {
  if (!Number.isInteger(actorStaffUserId) || actorStaffUserId <= 0) {
    throw new AdvancePaymentError("CONFLICT", "هوية الموظف غير صالحة");
  }
}

export function minorToString(value: bigint): string {
  return value.toString(10);
}

/** Exact non-negative integer. Unsafe JS numbers are rejected, not rounded. */
export function parseExactMinor(value: unknown): bigint | null {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) return null;
    return BigInt(value);
  }
  if (typeof value === "string" && /^(0|[1-9][0-9]*)$/.test(value)) return BigInt(value);
  return null;
}

export function coercePositiveMinor(value: unknown): bigint {
  if (typeof value === "number" && !Number.isInteger(value)) {
    throw new AdvancePaymentError("BAD_REQUEST", "المبلغ يجب أن يكون عدداً صحيحاً بالهللة");
  }
  const parsed = parseExactMinor(value);
  if (parsed == null || parsed <= 0n || parsed > MAX_SIGNED_BIGINT) {
    throw new AdvancePaymentError("BAD_REQUEST", "المبلغ يجب أن يكون عدداً صحيحاً موجباً بالهللة");
  }
  return parsed;
}

export function assertAdvanceBps(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 10000) {
    throw new AdvancePaymentError("BAD_REQUEST", "نسبة الدفعة المقدمة يجب أن تكون بين 0 و 10000 نقطة أساس");
  }
  return value;
}

/**
 * ceil(acceptedTotalMinor * bps / 10000) for non-negative integers.
 * The division never goes through a floating-point number.
 */
export function requiredAdvanceMinor(acceptedTotalMinor: bigint, requiredAdvanceBps: number): bigint {
  if (typeof acceptedTotalMinor !== "bigint") {
    throw new AdvancePaymentError("BAD_REQUEST", "إجمالي القبول غير صالح");
  }
  const bps = assertAdvanceBps(requiredAdvanceBps);
  if (acceptedTotalMinor < 0n || acceptedTotalMinor > MAX_SIGNED_BIGINT) {
    throw new AdvancePaymentError("BAD_REQUEST", "إجمالي القبول خارج النطاق المسموح");
  }
  const required = (acceptedTotalMinor * BigInt(bps) + BPS_DIVISOR - 1n) / BPS_DIVISOR;
  if (required > MAX_SIGNED_BIGINT) {
    throw new AdvancePaymentError("BAD_REQUEST", "الدفعة المقدمة المطلوبة تتجاوز النطاق المسموح");
  }
  return required;
}

export function remainingAdvanceMinor(required: bigint, paid: bigint): bigint {
  if (paid >= required) return 0n;
  return required - paid;
}

function normalizeReference(reference: string | null | undefined): string | null {
  if (reference == null) return null;
  if (typeof reference !== "string") {
    throw new AdvancePaymentError("BAD_REQUEST", "مرجع الدفعة غير صالح");
  }
  const trimmed = reference.trim();
  if (!trimmed) return null;
  if (trimmed.length > 128) {
    throw new AdvancePaymentError("BAD_REQUEST", "مرجع الدفعة أطول من الحد المسموح");
  }
  return trimmed;
}

function closedEligibility(
  reason: AdvanceEligibilityReason,
  partial: Partial<AdvanceEligibility> = {}
): AdvanceEligibility {
  return {
    eligible: false,
    reason,
    acceptedTotalMinor: partial.acceptedTotalMinor ?? null,
    currentAdvancePolicyId: partial.currentAdvancePolicyId ?? null,
    requiredAdvanceBps: partial.requiredAdvanceBps ?? null,
    requiredAdvanceMinor: null,
    totalPaidMinor: partial.totalPaidMinor ?? null,
    remainingAdvanceMinor: null,
    advanceSatisfied: false,
    fullyPaid: partial.fullyPaid ?? false,
  };
}

async function lockOrder(tx: AdvanceTx, orderId: number): Promise<OrderMoneyRow | null> {
  const [order] = await tx
    .select({
      id: schema.doorOrders.id,
      canonicalNumber: schema.doorOrders.canonicalNumber,
      commercialStatus: schema.doorOrders.commercialStatus,
      materialState: schema.doorOrders.materialState,
      acceptedTotalMinor: schema.doorOrders.acceptedTotalMinor,
      totalPrice: schema.doorOrders.totalPrice,
    })
    .from(schema.doorOrders)
    .where(eq(schema.doorOrders.id, orderId))
    .for("update")
    .limit(1);
  return order ?? null;
}

async function lockPaymentOrder(tx: AdvanceTx, orderId: number): Promise<PaymentOrderRow | null> {
  const [order] = await tx
    .select({
      id: schema.doorOrders.id,
      canonicalNumber: schema.doorOrders.canonicalNumber,
      commercialStatus: schema.doorOrders.commercialStatus,
      materialState: schema.doorOrders.materialState,
      acceptedTotalMinor: schema.doorOrders.acceptedTotalMinor,
      approvedBomRuleSetId: schema.doorOrders.approvedBomRuleSetId,
      contractTotalMinor: schema.doorOrders.contractTotalMinor,
    })
    .from(schema.doorOrders)
    .where(eq(schema.doorOrders.id, orderId))
    .for("update")
    .limit(1);
  return order ?? null;
}

/** Phase 2 recording gate: an open lifecycle order (draft, review or approved). */
function assertPaymentRecordingAllowed(order: PaymentOrderRow): void {
  if (!order.canonicalNumber || order.commercialStatus == null || !PAYMENT_OPEN_STATUSES.has(order.commercialStatus)) {
    throw new AdvancePaymentError("CONFLICT", PAYMENT_REQUIRES_OPEN_ORDER);
  }
}

/** The ceiling for recorded money: accepted total once fixed, the contract total before that. */
export function paymentCapTotal(order: { acceptedTotalMinor: unknown; contractTotalMinor?: unknown }): bigint | null {
  for (const raw of [order.acceptedTotalMinor, order.contractTotalMinor]) {
    if (raw == null) continue;
    const parsed = parseExactMinor(raw);
    return parsed != null && parsed > 0n && parsed <= MAX_SIGNED_BIGINT ? parsed : null;
  }
  return null;
}

function assertLifecycleOrder(order: OrderMoneyRow, blockedCommercial: boolean): void {
  if (!order.canonicalNumber || order.commercialStatus == null) {
    throw new AdvancePaymentError("CONFLICT", "هذا الطلب ليس على دورة الاعتماد التجارية");
  }
  if (blockedCommercial && CLOSED_COMMERCIAL_STATUSES.has(order.commercialStatus)) {
    throw new AdvancePaymentError("CONFLICT", "لا يمكن تنفيذ هذا الإجراء على طلب مرفوض أو ملغى");
  }
}

/**
 * Reads the binding from the already-locked order row, then checks that the
 * rule set still exists. The order lock closes the race with cancellation
 * and other commercial transitions before the payment insert.
 */
async function assertConfirmedPaymentAllowed(tx: AdvanceTx, order: PaymentOrderRow): Promise<void> {
  assertLifecycleOrder(order, true);
  const ruleSetId = order.approvedBomRuleSetId;
  if (
    order.commercialStatus !== "approved" ||
    ruleSetId == null ||
    !Number.isInteger(ruleSetId) ||
    ruleSetId <= 0
  ) {
    throw new AdvancePaymentError("CONFLICT", CONFIRMED_PAYMENT_REQUIRES_APPROVAL);
  }
  const [ruleSet] = await tx
    .select({ id: schema.bomRuleSets.id })
    .from(schema.bomRuleSets)
    .where(eq(schema.bomRuleSets.id, ruleSetId))
    .limit(1);
  if (!ruleSet || ruleSet.id !== ruleSetId) {
    throw new AdvancePaymentError("CONFLICT", CONFIRMED_PAYMENT_REQUIRES_APPROVAL);
  }
}

async function acceptedTotalAuditMatches(
  tx: AdvanceTx,
  orderId: number,
  acceptedTotalMinor: bigint
): Promise<boolean> {
  const [prior] = await tx
    .select({
      id: schema.auditEvents.id,
      afterJson: schema.auditEvents.afterJson,
    })
    .from(schema.auditEvents)
    .where(
      and(
        eq(schema.auditEvents.entityType, "door_order"),
        eq(schema.auditEvents.entityId, orderId),
        eq(schema.auditEvents.eventType, ACCEPTED_TOTAL_SET_EVENT)
      )
    )
    .for("update")
    .limit(1);
  if (!prior) return false;
  const after = prior.afterJson as { acceptedTotalMinor?: unknown } | null;
  return after?.acceptedTotalMinor === minorToString(acceptedTotalMinor);
}

async function publishAdvancePolicyInTx(
  tx: AdvanceTx,
  actorStaffUserId: number,
  requiredAdvanceBps: number,
  now: number
): Promise<{ policyId: number; requiredAdvanceBps: number; previousPolicyId: number | null }> {
  const [current] = await tx
    .select({
      id: schema.advancePolicies.id,
      requiredAdvanceBps: schema.advancePolicies.requiredAdvanceBps,
    })
    .from(schema.advancePolicies)
    .where(eq(schema.advancePolicies.isCurrent, 1))
    .for("update")
    .limit(1);

  if (current) {
    await tx
      .update(schema.advancePolicies)
      .set({ isCurrent: null, supersededAt: now })
      .where(eq(schema.advancePolicies.id, current.id));
  }

  const inserted = await tx.insert(schema.advancePolicies).values({
    requiredAdvanceBps,
    publishedByStaffUserId: actorStaffUserId,
    publishedAt: now,
    supersededAt: null,
    isCurrent: 1,
  });
  const policyId = insertIdOf(inserted);
  if (policyId <= 0) throw new Error("advance policy id was not created");

  await tx.insert(schema.auditEvents).values({
    eventType: ADVANCE_POLICY_PUBLISHED_EVENT,
    entityType: "advance_policy",
    entityId: policyId,
    canonicalNumber: null,
    actorStaffUserId,
    occurredAt: now,
    beforeJson: current ? { policyId: current.id } : null,
    afterJson: {
      policyId,
      requiredAdvanceBps,
      previousPolicyId: current?.id ?? null,
    },
  });

  return { policyId, requiredAdvanceBps, previousPolicyId: current?.id ?? null };
}

export async function publishAdvancePolicy(
  actorStaffUserId: number,
  requiredAdvanceBpsInput: unknown,
  now = Date.now()
): Promise<{ policyId: number; requiredAdvanceBps: number; previousPolicyId: number | null }> {
  requireActor(actorStaffUserId);
  const requiredAdvanceBps = assertAdvanceBps(requiredAdvanceBpsInput);
  const conn = await pool.getConnection();
  let locked = false;
  try {
    const [rows] = await conn.query("SELECT GET_LOCK(?, ?) AS locked", [
      ADVANCE_POLICY_LOCK,
      ADVANCE_POLICY_LOCK_TIMEOUT_SECONDS,
    ]);
    locked = Number((rows as Array<{ locked?: number | string }>)[0]?.locked) === 1;
    if (!locked) {
      throw new AdvancePaymentError("CONFLICT", "تعارض في نشر سياسة الدفعة المقدمة");
    }
    const txDb = drizzle(conn, { schema, mode: "default" });
    try {
      return await txDb.transaction((tx) =>
        publishAdvancePolicyInTx(tx, actorStaffUserId, requiredAdvanceBps, now)
      );
    } catch (error) {
      throw rethrowAdvance(error);
    }
  } finally {
    if (!locked) {
      conn.release();
    } else {
      try {
        const [rows] = await conn.query("SELECT RELEASE_LOCK(?) AS released", [ADVANCE_POLICY_LOCK]);
        const released = (rows as Array<{ released?: unknown }>)[0]?.released;
        if (Number(released) === 1) conn.release();
        else conn.destroy();
      } catch {
        conn.destroy();
      }
    }
  }
}

export async function setOrderAcceptedTotal(
  actorStaffUserId: number,
  orderId: number,
  acceptedTotalMinorInput: unknown,
  now = Date.now()
): Promise<{ applied: boolean; orderId: number; canonicalNumber: string; acceptedTotalMinor: string }> {
  requireActor(actorStaffUserId);
  if (!Number.isInteger(orderId) || orderId <= 0) {
    throw new AdvancePaymentError("BAD_REQUEST", "رقم الطلب غير صالح");
  }
  const acceptedTotalMinor = coercePositiveMinor(acceptedTotalMinorInput);
  try {
    return await db.transaction(async (tx) => {
      const order = await lockOrder(tx, orderId);
      if (!order) throw new AdvancePaymentError("NOT_FOUND", "الطلب غير موجود");
      assertLifecycleOrder(order, true);
      if (!ACCEPTED_TOTAL_MATERIAL_STATES.has(order.materialState ?? "")) {
        throw new AdvancePaymentError("CONFLICT", "لا يمكن تحديد إجمالي القبول بعد بدء حجز المواد");
      }
      if (order.acceptedTotalMinor != null) {
        const current = parseExactMinor(order.acceptedTotalMinor);
        if (current == null || current !== acceptedTotalMinor) {
          throw new AdvancePaymentError("CONFLICT", "إجمالي القبول محدد مسبقاً ولا يتغير");
        }
        const proven = await acceptedTotalAuditMatches(tx, order.id, acceptedTotalMinor);
        if (!proven) {
          throw new AdvancePaymentError("CONFLICT", "إجمالي القبول بلا سجل تدقيق مطابق");
        }
        return {
          applied: false,
          orderId: order.id,
          canonicalNumber: order.canonicalNumber as string,
          acceptedTotalMinor: minorToString(acceptedTotalMinor),
        };
      }

      const alreadyPaid = await readConfirmedPaidMinor(tx, order.id);
      if (acceptedTotalMinor < alreadyPaid) {
        throw new AdvancePaymentError("CONFLICT", ACCEPTED_TOTAL_BELOW_PAYMENTS);
      }

      const draftTotal = draftTotalMinorFromWholeSar(order.totalPrice);
      await tx
        .update(schema.doorOrders)
        .set({ acceptedTotalMinor, updatedAt: now })
        .where(eq(schema.doorOrders.id, order.id));
      await tx.insert(schema.auditEvents).values({
        eventType: ACCEPTED_TOTAL_SET_EVENT,
        entityType: "door_order",
        entityId: order.id,
        canonicalNumber: order.canonicalNumber,
        actorStaffUserId,
        occurredAt: now,
        beforeJson: { acceptedTotalMinor: null },
        // The commercial price recorded at order entry is kept next to the fixed contract total, so a
        // negotiated difference is visible in the audit instead of silently replacing the order value.
        afterJson: {
          acceptedTotalMinor: minorToString(acceptedTotalMinor),
          draftTotalMinor: draftTotal,
          differsFromDraft: draftTotal !== null && draftTotal !== minorToString(acceptedTotalMinor),
        },
      });
      return {
        applied: true,
        orderId: order.id,
        canonicalNumber: order.canonicalNumber as string,
        acceptedTotalMinor: minorToString(acceptedTotalMinor),
      };
    });
  } catch (error) {
    rethrowAdvance(error);
  }
}

export type ConfirmedPaymentReceipt = {
  paymentId: number;
  orderId: number;
  canonicalNumber: string;
  amountMinor: string;
  replayed: boolean;
};

export async function recordConfirmedPayment(
  actorStaffUserId: number,
  orderId: number,
  amountMinorInput: unknown,
  referenceInput: string | null | undefined,
  idempotencyKeyInput: unknown,
  now = Date.now()
): Promise<ConfirmedPaymentReceipt> {
  requireActor(actorStaffUserId);
  if (!Number.isInteger(orderId) || orderId <= 0) {
    throw new AdvancePaymentError("BAD_REQUEST", "رقم الطلب غير صالح");
  }
  const amountMinor = coercePositiveMinor(amountMinorInput);
  const reference = normalizeReference(referenceInput);
  const idempotencyKey = assertCanonicalUuid(idempotencyKeyInput);

  try {
    return await db.transaction(async (tx) => {
      const order = await lockPaymentOrder(tx, orderId);
      if (!order) throw new AdvancePaymentError("NOT_FOUND", "الطلب غير موجود");

      // Idempotency lookup under order row lock BEFORE checking lifecycle, rule-set, or balance:
      const [existing] = await tx
        .select({
          id: schema.orderPayments.id,
          doorOrderId: schema.orderPayments.doorOrderId,
          amountMinor: schema.orderPayments.amountMinor,
          reference: schema.orderPayments.reference,
          recordedByStaffUserId: schema.orderPayments.recordedByStaffUserId,
        })
        .from(schema.orderPayments)
        .where(eq(schema.orderPayments.idempotencyKey, idempotencyKey))
        .for("update")
        .limit(1);

      if (existing) {
        const matches =
          existing.doorOrderId === order.id &&
          parseExactMinor(existing.amountMinor) === amountMinor &&
          (existing.reference ?? null) === reference &&
          existing.recordedByStaffUserId === actorStaffUserId;

        if (matches) {
          return {
            paymentId: existing.id,
            orderId: order.id,
            canonicalNumber: order.canonicalNumber as string,
            amountMinor: minorToString(amountMinor),
            replayed: true,
          };
        }
        throw new AdvancePaymentError("CONFLICT", IDEMPOTENCY_PAYLOAD_MISMATCH);
      }

      assertPaymentRecordingAllowed(order);
      const capTotal = paymentCapTotal(order);
      if (capTotal == null) {
        throw new AdvancePaymentError("CONFLICT", PAYMENT_REQUIRES_TOTAL);
      }
      // Every recorded payment, confirmed or not, counts against the ceiling.
      const alreadyRecorded = await readRecordedPaidMinor(tx, order.id);
      if (alreadyRecorded > capTotal || amountMinor > capTotal - alreadyRecorded) {
        throw new AdvancePaymentError("CONFLICT", CONFIRMED_PAYMENT_EXCEEDS_BALANCE);
      }

      const inserted = await tx.insert(schema.orderPayments).values({
        doorOrderId: order.id,
        amountMinor,
        reference,
        idempotencyKey,
        recordedByStaffUserId: actorStaffUserId,
        receivedAt: now,
        createdAt: now,
      });
      const paymentId = insertIdOf(inserted);
      if (paymentId <= 0) throw new Error("order payment id was not created");

      await tx.insert(schema.auditEvents).values({
        eventType: PAYMENT_RECORDED_EVENT,
        entityType: "door_order",
        entityId: order.id,
        canonicalNumber: order.canonicalNumber,
        actorStaffUserId,
        occurredAt: now,
        beforeJson: null,
        afterJson: {
          paymentId,
          amountMinor: minorToString(amountMinor),
          idempotencyKey,
          confirmed: false,
          commercialStatus: order.commercialStatus,
        },
      });

      return {
        paymentId,
        orderId: order.id,
        canonicalNumber: order.canonicalNumber as string,
        amountMinor: minorToString(amountMinor),
        replayed: false,
      };
    });
  } catch (error) {
    // Replay only a duplicate of this payment's idempotency unique index.
    // Any other 1062 (another unique key, or a duplicate we cannot re-read)
    // fails closed and is never reported as a successful replay.
    if (isIdempotencyUniqueViolation(error)) {
      const [winner] = await db
        .select({
          id: schema.orderPayments.id,
          doorOrderId: schema.orderPayments.doorOrderId,
          amountMinor: schema.orderPayments.amountMinor,
          reference: schema.orderPayments.reference,
          recordedByStaffUserId: schema.orderPayments.recordedByStaffUserId,
          idempotencyKey: schema.orderPayments.idempotencyKey,
        })
        .from(schema.orderPayments)
        .where(eq(schema.orderPayments.idempotencyKey, idempotencyKey))
        .limit(1);

      const winnerAmount = winner ? parseExactMinor(winner.amountMinor) : null;
      const matches =
        winner != null &&
        winner.idempotencyKey === idempotencyKey &&
        winner.doorOrderId === orderId &&
        winnerAmount === amountMinor &&
        (winner.reference ?? null) === reference &&
        winner.recordedByStaffUserId === actorStaffUserId;

      if (!winner || !matches) {
        throw new AdvancePaymentError(
          "CONFLICT",
          winner ? IDEMPOTENCY_PAYLOAD_MISMATCH : IDEMPOTENCY_WINNER_UNVERIFIED
        );
      }

      const [order] = await db
        .select({ canonicalNumber: schema.doorOrders.canonicalNumber })
        .from(schema.doorOrders)
        .where(eq(schema.doorOrders.id, orderId))
        .limit(1);
      if (!order?.canonicalNumber) {
        throw new AdvancePaymentError("CONFLICT", IDEMPOTENCY_WINNER_UNVERIFIED);
      }

      return {
        paymentId: winner.id,
        orderId,
        canonicalNumber: order.canonicalNumber,
        amountMinor: minorToString(amountMinor),
        replayed: true,
      };
    }

    rethrowAdvance(error);
  }
}

function isIdempotencyUniqueViolation(error: unknown): boolean {
  return databaseErrorParts(error).some((part) => {
    const duplicate = part.errno === 1062 || part.code === "ER_DUP_ENTRY";
    return duplicate && part.message.includes(IDEMPOTENCY_UNIQUE_INDEX);
  });
}

function requirePositiveAcceptedTotal(value: bigint | null): bigint {
  const accepted = parseExactMinor(value);
  if (accepted == null || accepted <= 0n || accepted > MAX_SIGNED_BIGINT) {
    throw new AdvancePaymentError("CONFLICT", CONFIRMED_PAYMENT_REQUIRES_ACCEPTED_TOTAL);
  }
  return accepted;
}

async function readConfirmedPaidMinor(reader: AdvanceTx, orderId: number): Promise<bigint> {
  const paid = await sumConfirmedPayments(reader, orderId);
  if (paid == null) {
    throw new AdvancePaymentError("CONFLICT", CONFIRMED_PAYMENT_SUM_UNVERIFIED);
  }
  return paid;
}

async function readRecordedPaidMinor(reader: AdvanceTx, orderId: number): Promise<bigint> {
  const totals = await readPaymentTotals(reader, orderId);
  if (totals == null) {
    throw new AdvancePaymentError("CONFLICT", CONFIRMED_PAYMENT_SUM_UNVERIFIED);
  }
  return totals.recordedMinor;
}

export type PaymentTotals = {
  /** Confirmed by an admin. The only amount that counts as "paid". */
  confirmedMinor: bigint;
  /** Recorded by a coordinator and not yet confirmed. */
  unconfirmedMinor: bigint;
  /** confirmed + unconfirmed: the amount that counts against the order's ceiling. */
  recordedMinor: bigint;
  confirmedPaymentIds: Set<number>;
};

/**
 * Splits an order's recorded payments into confirmed and unconfirmed. Null when any stored amount
 * is not a valid positive integer (fail closed, same rule as before phase 2).
 */
export async function readPaymentTotals(reader: AdvanceTx, orderId: number): Promise<PaymentTotals | null> {
  const rows = await reader
    .select({ id: schema.orderPayments.id, amountMinor: schema.orderPayments.amountMinor })
    .from(schema.orderPayments)
    .where(eq(schema.orderPayments.doorOrderId, orderId));
  const confirmations = rows.length
    ? await reader
        .select({ paymentId: schema.orderPaymentConfirmations.paymentId })
        .from(schema.orderPaymentConfirmations)
        .where(eq(schema.orderPaymentConfirmations.doorOrderId, orderId))
    : [];
  const confirmedIds = new Set(
    (Array.isArray(confirmations) ? confirmations : []).map((row) => Number(row.paymentId))
  );
  let confirmed = 0n;
  let unconfirmed = 0n;
  for (const row of rows) {
    const amount = parseExactMinor(row.amountMinor);
    if (amount == null || amount <= 0n) return null;
    if (confirmedIds.has(Number(row.id))) confirmed += amount;
    else unconfirmed += amount;
    if (confirmed + unconfirmed > MAX_SIGNED_BIGINT) return null;
  }
  return {
    confirmedMinor: confirmed,
    unconfirmedMinor: unconfirmed,
    recordedMinor: confirmed + unconfirmed,
    confirmedPaymentIds: confirmedIds,
  };
}

/** Admin-confirmed payments only. This is "paid" everywhere a decision depends on money. */
async function sumConfirmedPayments(reader: AdvanceTx, orderId: number): Promise<bigint | null> {
  const totals = await readPaymentTotals(reader, orderId);
  return totals == null ? null : totals.confirmedMinor;
}

export async function readAdvanceEligibility(
  reader: AdvanceTx,
  orderId: number
): Promise<AdvanceEligibility> {
  if (!Number.isInteger(orderId) || orderId <= 0) {
    throw new AdvancePaymentError("BAD_REQUEST", "رقم الطلب غير صالح");
  }
  const [order] = await reader
    .select({
      id: schema.doorOrders.id,
      canonicalNumber: schema.doorOrders.canonicalNumber,
      commercialStatus: schema.doorOrders.commercialStatus,
      materialState: schema.doorOrders.materialState,
      acceptedTotalMinor: schema.doorOrders.acceptedTotalMinor,
    })
    .from(schema.doorOrders)
    .where(eq(schema.doorOrders.id, orderId))
    .limit(1);
  if (!order) throw new AdvancePaymentError("NOT_FOUND", "الطلب غير موجود");
  if (!order.canonicalNumber || order.commercialStatus == null) {
    return closedEligibility("not_lifecycle_managed");
  }

  const totalPaid = await sumConfirmedPayments(reader, order.id);
  if (totalPaid == null) return closedEligibility("overflow");
  const totalPaidMinor = minorToString(totalPaid);

  const [policy] = await reader
    .select({
      id: schema.advancePolicies.id,
      requiredAdvanceBps: schema.advancePolicies.requiredAdvanceBps,
    })
    .from(schema.advancePolicies)
    .where(eq(schema.advancePolicies.isCurrent, 1))
    .limit(1);

  if (order.acceptedTotalMinor == null) {
    return closedEligibility("missing_accepted_total", {
      currentAdvancePolicyId: policy?.id ?? null,
      totalPaidMinor,
    });
  }
  const accepted = parseExactMinor(order.acceptedTotalMinor);
  if (accepted == null || accepted <= 0n || accepted > MAX_SIGNED_BIGINT) {
    return closedEligibility("invalid_accepted_total", {
      currentAdvancePolicyId: policy?.id ?? null,
      totalPaidMinor,
    });
  }
  const acceptedTotalMinor = minorToString(accepted);
  const fullyPaid = totalPaid >= accepted;

  if (!policy) {
    return closedEligibility("missing_advance_policy", {
      acceptedTotalMinor,
      totalPaidMinor,
      fullyPaid,
    });
  }
  if (!Number.isInteger(policy.requiredAdvanceBps) || policy.requiredAdvanceBps < 0 || policy.requiredAdvanceBps > 10000) {
    return closedEligibility("invalid_advance_policy", {
      acceptedTotalMinor,
      currentAdvancePolicyId: policy.id,
      totalPaidMinor,
      fullyPaid,
    });
  }

  let required: bigint;
  try {
    required = requiredAdvanceMinor(accepted, policy.requiredAdvanceBps);
  } catch (error) {
    if (error instanceof AdvancePaymentError) {
      return closedEligibility("overflow", {
        acceptedTotalMinor,
        currentAdvancePolicyId: policy.id,
        requiredAdvanceBps: policy.requiredAdvanceBps,
        totalPaidMinor,
        fullyPaid,
      });
    }
    throw error;
  }

  const remaining = remainingAdvanceMinor(required, totalPaid);
  return {
    eligible: true,
    reason: null,
    acceptedTotalMinor,
    currentAdvancePolicyId: policy.id,
    requiredAdvanceBps: policy.requiredAdvanceBps,
    requiredAdvanceMinor: minorToString(required),
    totalPaidMinor,
    remainingAdvanceMinor: minorToString(remaining),
    advanceSatisfied: totalPaid >= required,
    fullyPaid,
  };
}

// ── Phase 2: admin confirmation, contract total, approval money view ─────────

export type PaymentConfirmationReceipt = {
  paymentId: number;
  orderId: number;
  canonicalNumber: string | null;
  amountMinor: string;
  replayed: boolean;
};

/**
 * Admin confirms one recorded payment. Lock order: door_orders, then the payment, then the
 * confirmation key. A second confirmation of the same payment is a replay (no new row, no audit).
 */
export async function confirmOrderPayment(
  actorStaffUserId: number,
  paymentId: number,
  noteInput: string | null | undefined,
  now = Date.now()
): Promise<PaymentConfirmationReceipt> {
  requireActor(actorStaffUserId);
  if (!Number.isInteger(paymentId) || paymentId <= 0) {
    throw new AdvancePaymentError("BAD_REQUEST", "رقم الدفعة غير صالح");
  }
  const note = typeof noteInput === "string" && noteInput.trim() ? noteInput.trim().slice(0, 500) : null;
  try {
    return await db.transaction(async (tx) => {
      const [peek] = await tx
        .select({ doorOrderId: schema.orderPayments.doorOrderId })
        .from(schema.orderPayments)
        .where(eq(schema.orderPayments.id, paymentId))
        .limit(1);
      if (!peek) throw new AdvancePaymentError("NOT_FOUND", "الدفعة غير موجودة");
      const order = await lockOrder(tx, peek.doorOrderId);
      if (!order) throw new AdvancePaymentError("NOT_FOUND", "الطلب غير موجود");
      const [payment] = await tx
        .select({
          id: schema.orderPayments.id,
          doorOrderId: schema.orderPayments.doorOrderId,
          amountMinor: schema.orderPayments.amountMinor,
          reference: schema.orderPayments.reference,
        })
        .from(schema.orderPayments)
        .where(eq(schema.orderPayments.id, paymentId))
        .for("update")
        .limit(1);
      if (!payment || payment.doorOrderId !== order.id) {
        throw new AdvancePaymentError("CONFLICT", "تغير ارتباط الدفعة بالطلب أثناء المعالجة");
      }
      const amount = parseExactMinor(payment.amountMinor);
      if (amount == null || amount <= 0n) {
        throw new AdvancePaymentError("CONFLICT", CONFIRMED_PAYMENT_SUM_UNVERIFIED);
      }
      const [existing] = await tx
        .select({ id: schema.orderPaymentConfirmations.id })
        .from(schema.orderPaymentConfirmations)
        .where(
          and(
            eq(schema.orderPaymentConfirmations.doorOrderId, order.id),
            eq(schema.orderPaymentConfirmations.paymentId, payment.id)
          )
        )
        .for("update")
        .limit(1);
      if (existing) {
        return {
          paymentId: payment.id,
          orderId: order.id,
          canonicalNumber: order.canonicalNumber,
          amountMinor: minorToString(amount),
          replayed: true,
        };
      }
      await tx.insert(schema.orderPaymentConfirmations).values({
        paymentId: payment.id,
        doorOrderId: order.id,
        confirmedByStaffUserId: actorStaffUserId,
        confirmedAt: now,
        note,
        createdAt: now,
      });
      await tx.insert(schema.auditEvents).values({
        eventType: PAYMENT_CONFIRMED_EVENT,
        entityType: "door_order",
        entityId: order.id,
        canonicalNumber: order.canonicalNumber,
        actorStaffUserId,
        occurredAt: now,
        beforeJson: { paymentId: payment.id, confirmed: false },
        afterJson: {
          paymentId: payment.id,
          amountMinor: minorToString(amount),
          confirmed: true,
          ...(note ? { notes: note } : {}),
        },
      });
      return {
        paymentId: payment.id,
        orderId: order.id,
        canonicalNumber: order.canonicalNumber,
        amountMinor: minorToString(amount),
        replayed: false,
      };
    });
  } catch (error) {
    rethrowAdvance(error);
  }
}

/**
 * Sets or changes the contract total of an order that is not yet approved. Never below what is
 * already recorded. Each change is audited with before/after. After approval the total is locked
 * (it lives on in accepted_total_minor, which a trigger keeps immutable).
 */
export async function setOrderContractTotalInTx(
  tx: AdvanceTx,
  actorStaffUserId: number,
  orderId: number,
  contractTotalMinorInput: unknown,
  now = Date.now()
): Promise<{ applied: boolean; orderId: number; contractTotalMinor: string }> {
  requireActor(actorStaffUserId);
  const contractTotalMinor = coercePositiveMinor(contractTotalMinorInput);
  const [order] = await tx
    .select({
      id: schema.doorOrders.id,
      canonicalNumber: schema.doorOrders.canonicalNumber,
      commercialStatus: schema.doorOrders.commercialStatus,
      acceptedTotalMinor: schema.doorOrders.acceptedTotalMinor,
      contractTotalMinor: schema.doorOrders.contractTotalMinor,
    })
    .from(schema.doorOrders)
    .where(eq(schema.doorOrders.id, orderId))
    .for("update")
    .limit(1);
  if (!order) throw new AdvancePaymentError("NOT_FOUND", "الطلب غير موجود");
  if (!order.canonicalNumber || order.commercialStatus == null) {
    throw new AdvancePaymentError("CONFLICT", "هذا الطلب ليس على دورة الاعتماد التجارية");
  }
  if (!PRE_APPROVAL_STATUSES.has(order.commercialStatus) || order.acceptedTotalMinor != null) {
    throw new AdvancePaymentError("CONFLICT", CONTRACT_TOTAL_LOCKED);
  }
  const current = order.contractTotalMinor == null ? null : parseExactMinor(order.contractTotalMinor);
  if (current === contractTotalMinor) {
    return { applied: false, orderId: order.id, contractTotalMinor: minorToString(contractTotalMinor) };
  }
  const recorded = await readRecordedPaidMinor(tx, order.id);
  if (contractTotalMinor < recorded) {
    throw new AdvancePaymentError("CONFLICT", CONTRACT_TOTAL_BELOW_PAYMENTS);
  }
  await tx
    .update(schema.doorOrders)
    .set({ contractTotalMinor, updatedAt: now })
    .where(eq(schema.doorOrders.id, order.id));
  await tx.insert(schema.auditEvents).values({
    eventType: CONTRACT_TOTAL_SET_EVENT,
    entityType: "door_order",
    entityId: order.id,
    canonicalNumber: order.canonicalNumber,
    actorStaffUserId,
    occurredAt: now,
    beforeJson: { contractTotalMinor: current == null ? null : minorToString(current) },
    afterJson: { contractTotalMinor: minorToString(contractTotalMinor) },
  });
  return { applied: true, orderId: order.id, contractTotalMinor: minorToString(contractTotalMinor) };
}

export async function setOrderContractTotal(
  actorStaffUserId: number,
  orderId: number,
  contractTotalMinorInput: unknown,
  now = Date.now()
): Promise<{ applied: boolean; orderId: number; contractTotalMinor: string }> {
  try {
    return await db.transaction((tx) =>
      setOrderContractTotalInTx(tx, actorStaffUserId, orderId, contractTotalMinorInput, now)
    );
  } catch (error) {
    rethrowAdvance(error);
  }
}

export type ApprovalMoneyView = {
  /** accepted total once fixed, otherwise the contract total. Null when neither is set. */
  totalMinor: string | null;
  totalSource: "accepted" | "contract" | null;
  confirmedMinor: string | null;
  unconfirmedMinor: string | null;
  requiredAdvanceBps: number | null;
  requiredAdvanceMinor: string | null;
  /** True when no advance is required (no policy) or the confirmed amount reaches it. */
  advanceSatisfied: boolean;
  /** Arabic line explaining why the advance is not satisfied; null when it is. */
  advanceShortfallReason: string | null;
};

/**
 * Money facts the admin sees before approving, and the same facts approval enforces when
 * approvalAdvanceGate = block. No current policy means no advance requirement.
 */
export async function readApprovalMoney(
  reader: AdvanceTx,
  order: { id: number; acceptedTotalMinor: unknown; contractTotalMinor?: unknown }
): Promise<ApprovalMoneyView> {
  const accepted = order.acceptedTotalMinor == null ? null : parseExactMinor(order.acceptedTotalMinor);
  const total = paymentCapTotal(order);
  const totalSource: ApprovalMoneyView["totalSource"] =
    total == null ? null : accepted != null ? "accepted" : "contract";
  const totals = await readPaymentTotals(reader, order.id);
  const [policy] = await reader
    .select({ id: schema.advancePolicies.id, requiredAdvanceBps: schema.advancePolicies.requiredAdvanceBps })
    .from(schema.advancePolicies)
    .where(eq(schema.advancePolicies.isCurrent, 1))
    .limit(1);
  const base = {
    totalMinor: total == null ? null : minorToString(total),
    totalSource,
    confirmedMinor: totals ? minorToString(totals.confirmedMinor) : null,
    unconfirmedMinor: totals ? minorToString(totals.unconfirmedMinor) : null,
    requiredAdvanceBps: policy?.requiredAdvanceBps ?? null,
  };
  if (totals == null) {
    return { ...base, requiredAdvanceMinor: null, advanceSatisfied: false, advanceShortfallReason: CONFIRMED_PAYMENT_SUM_UNVERIFIED };
  }
  if (!policy || policy.requiredAdvanceBps === 0) {
    return { ...base, requiredAdvanceMinor: policy ? "0" : null, advanceSatisfied: true, advanceShortfallReason: null };
  }
  if (total == null) {
    return {
      ...base,
      requiredAdvanceMinor: null,
      advanceSatisfied: false,
      advanceShortfallReason: "لم يُحدد الإجمالي التعاقدي، فلا يمكن حساب الدفعة المقدمة المطلوبة",
    };
  }
  const required = requiredAdvanceMinor(total, policy.requiredAdvanceBps);
  const satisfied = totals.confirmedMinor >= required;
  return {
    ...base,
    requiredAdvanceMinor: minorToString(required),
    advanceSatisfied: satisfied,
    advanceShortfallReason: satisfied
      ? null
      : `الدفعة المقدمة المؤكدة (${formatMinorPlain(totals.confirmedMinor)}) أقل من المطلوب (${formatMinorPlain(required)})`,
  };
}

function formatMinorPlain(value: bigint): string {
  const whole = value / 100n;
  const fraction = (value % 100n).toString().padStart(2, "0");
  return `${whole.toString()}.${fraction} ر.س`;
}

export type PendingConfirmationRow = {
  paymentId: number;
  orderId: number;
  canonicalNumber: string | null;
  customerName: string;
  commercialStatus: string | null;
  amountMinor: string | null;
  reference: string | null;
  recordedByStaffUserId: number;
  receivedAt: number;
};

/** Admin payment desk: every recorded payment that has no confirmation yet, oldest first. */
export async function readPendingConfirmations(reader: AdvanceTx): Promise<PendingConfirmationRow[]> {
  const payments = await reader
    .select({
      id: schema.orderPayments.id,
      doorOrderId: schema.orderPayments.doorOrderId,
      amountMinor: schema.orderPayments.amountMinor,
      reference: schema.orderPayments.reference,
      recordedByStaffUserId: schema.orderPayments.recordedByStaffUserId,
      receivedAt: schema.orderPayments.receivedAt,
    })
    .from(schema.orderPayments)
    .orderBy(schema.orderPayments.receivedAt, schema.orderPayments.id);
  if (payments.length === 0) return [];
  const confirmed = await reader
    .select({ paymentId: schema.orderPaymentConfirmations.paymentId })
    .from(schema.orderPaymentConfirmations);
  const confirmedIds = new Set(confirmed.map((row) => Number(row.paymentId)));
  const pending = payments.filter((payment) => !confirmedIds.has(payment.id));
  if (pending.length === 0) return [];
  const orderIds = [...new Set(pending.map((payment) => payment.doorOrderId))];
  const orders = await reader
    .select({
      id: schema.doorOrders.id,
      canonicalNumber: schema.doorOrders.canonicalNumber,
      customerName: schema.doorOrders.customerName,
      commercialStatus: schema.doorOrders.commercialStatus,
    })
    .from(schema.doorOrders)
    .where(inArray(schema.doorOrders.id, orderIds));
  const orderById = new Map(orders.map((order) => [order.id, order]));
  return pending.map((payment) => {
    const order = orderById.get(payment.doorOrderId);
    const amount = parseExactMinor(payment.amountMinor);
    return {
      paymentId: payment.id,
      orderId: payment.doorOrderId,
      canonicalNumber: order?.canonicalNumber ?? null,
      customerName: order?.customerName ?? "",
      commercialStatus: order?.commercialStatus ?? null,
      amountMinor: amount != null && amount > 0n ? minorToString(amount) : null,
      reference: payment.reference ?? null,
      recordedByStaffUserId: payment.recordedByStaffUserId,
      receivedAt: Number(payment.receivedAt),
    };
  });
}

// ── Staff payment desk (read only) ───────────────────────────────────────────

export const PAYMENT_DESK_HISTORY_LIMIT = 100;
export const PAYMENT_DESK_PAID_EXCEEDS_TOTAL =
  "مجموع الدفعات المؤكدة يتجاوز الإجمالي التعاقدي؛ يلزم تدقيق السجل قبل أي إجراء.";
export const PAYMENT_DESK_FULLY_PAID = "تم سداد الإجمالي التعاقدي بالكامل.";
export const ACCEPTED_TOTAL_ALREADY_SET = "إجمالي القبول محدد مسبقاً ولا يتغير";
export const ACCEPTED_TOTAL_RESERVATION_STARTED = "لا يمكن تحديد إجمالي القبول بعد بدء حجز المواد";

const CANONICAL_LOOKUP_PATTERN = /^[A-Z0-9]+(?:-[A-Z0-9]+){1,4}$/;

export type PaymentDeskPayment = {
  id: number;
  /** Exact halalas as text, or null when the stored value is not a valid positive integer. */
  amountMinor: string | null;
  reference: string | null;
  receivedAt: number;
  /** True once an admin confirmed this payment. */
  confirmed: boolean;
};

export type PaymentDeskView = {
  orderId: number;
  canonicalNumber: string;
  customerName: string;
  commercialStatus: string | null;
  materialState: string;
  /** Null when no accepted total exists or the stored value is not a valid positive integer. */
  acceptedTotalMinor: string | null;
  /** Admin-confirmed sum. Null when the payment sum cannot be verified. */
  totalPaidMinor: string | null;
  /** Recorded but not yet confirmed by an admin. */
  unconfirmedMinor: string | null;
  /** Contract total typed with the order (editable until approval). */
  contractTotalMinor: string | null;
  canSetContractTotal: boolean;
  setContractTotalBlockReason: string | null;
  /** Null unless the accepted total and the payment sum are both verified and consistent. */
  remainingMinor: string | null;
  /** True only when accepted total, payment sum, and their relation are all verified. */
  financialDataVerified: boolean;
  /** Newest first. Capped; totals above always cover every stored payment. */
  payments: PaymentDeskPayment[];
  paymentsTruncated: boolean;
  canRecordPayment: boolean;
  recordPaymentBlockReason: string | null;
  canSetAcceptedTotal: boolean;
  setAcceptedTotalBlockReason: string | null;
  /** Lowest value the backend will accept for a first accepted total. Null when nothing is paid. */
  minimumAcceptedTotalMinor: string | null;
  /**
   * The commercial price already recorded on the order when it was created (door_orders.total_price,
   * whole SAR), in halalas. A suggestion for the accepted total, never the accepted total itself:
   * fixing the contract total stays a conscious, audited action of the sales coordinator.
   */
  draftTotalMinor: string | null;
  productName: string;
  totalDoors: number | null;
  selections: unknown;
  dimensions: unknown;
  notes: string | null;
};

function normalizeCanonicalLookup(value: unknown): string {
  if (typeof value !== "string") {
    throw new AdvancePaymentError("BAD_REQUEST", "رقم الطلب المرجعي غير صالح");
  }
  const normalized = value.trim().toUpperCase();
  if (!normalized || normalized.length > 32 || !CANONICAL_LOOKUP_PATTERN.test(normalized)) {
    throw new AdvancePaymentError("BAD_REQUEST", "رقم الطلب المرجعي غير صالح");
  }
  return normalized;
}

/**
 * Informational snapshot for the staff payment desk. It performs no writes and
 * takes no row lock. Every mutation re-checks its own conditions under lock.
 * Money stays exact: bigint in memory, decimal text in the result.
 */
export async function readPaymentDesk(
  reader: AdvanceTx,
  canonicalNumberInput: unknown
): Promise<PaymentDeskView> {
  const canonicalNumber = normalizeCanonicalLookup(canonicalNumberInput);
  const [order] = await reader
    .select({
      id: schema.doorOrders.id,
      canonicalNumber: schema.doorOrders.canonicalNumber,
      customerName: schema.doorOrders.customerName,
      commercialStatus: schema.doorOrders.commercialStatus,
      materialState: schema.doorOrders.materialState,
      acceptedTotalMinor: schema.doorOrders.acceptedTotalMinor,
      approvedBomRuleSetId: schema.doorOrders.approvedBomRuleSetId,
      contractTotalMinor: schema.doorOrders.contractTotalMinor,
      totalPrice: schema.doorOrders.totalPrice,
      productName: schema.doorOrders.productName,
      totalDoors: schema.doorOrders.totalDoors,
      selections: schema.doorOrders.selections,
      dimensions: schema.doorOrders.dimensions,
      notes: schema.doorOrders.notes,
    })
    .from(schema.doorOrders)
    .where(eq(schema.doorOrders.canonicalNumber, canonicalNumber))
    .limit(1);
  if (!order || !order.canonicalNumber) {
    throw new AdvancePaymentError("NOT_FOUND", "الطلب غير موجود");
  }

  // Full sums first: they are the authority for balances and never depend on the capped history.
  const totals = await readPaymentTotals(reader, order.id);
  const totalPaid = totals == null ? null : totals.confirmedMinor;
  const recorded = totals == null ? null : totals.recordedMinor;
  const historyRows = await reader
    .select({
      id: schema.orderPayments.id,
      amountMinor: schema.orderPayments.amountMinor,
      reference: schema.orderPayments.reference,
      receivedAt: schema.orderPayments.receivedAt,
    })
    .from(schema.orderPayments)
    .where(eq(schema.orderPayments.doorOrderId, order.id))
    .orderBy(desc(schema.orderPayments.receivedAt), desc(schema.orderPayments.id))
    .limit(PAYMENT_DESK_HISTORY_LIMIT + 1);
  const payments: PaymentDeskPayment[] = historyRows
    .slice(0, PAYMENT_DESK_HISTORY_LIMIT)
    .map((row) => {
      const amount = parseExactMinor(row.amountMinor);
      return {
        id: row.id,
        amountMinor:
          amount != null && amount > 0n && amount <= MAX_SIGNED_BIGINT ? minorToString(amount) : null,
        reference: row.reference ?? null,
        receivedAt: Number(row.receivedAt),
        confirmed: totals?.confirmedPaymentIds.has(row.id) ?? false,
      };
    });

  const acceptedRaw = order.acceptedTotalMinor;
  const acceptedParsed = acceptedRaw == null ? null : parseExactMinor(acceptedRaw);
  const accepted =
    acceptedParsed != null && acceptedParsed > 0n && acceptedParsed <= MAX_SIGNED_BIGINT
      ? acceptedParsed
      : null;

  const paymentOrder: PaymentOrderRow = {
    id: order.id,
    canonicalNumber: order.canonicalNumber,
    commercialStatus: order.commercialStatus,
    materialState: order.materialState,
    acceptedTotalMinor: order.acceptedTotalMinor,
    approvedBomRuleSetId: order.approvedBomRuleSetId,
    contractTotalMinor: order.contractTotalMinor,
  };
  const capTotal = paymentCapTotal(paymentOrder);

  // Payment gate: the same assertions recordConfirmedPayment runs under lock.
  let recordPaymentBlockReason: string | null = null;
  try {
    assertPaymentRecordingAllowed(paymentOrder);
  } catch (error) {
    if (!(error instanceof AdvancePaymentError)) throw error;
    recordPaymentBlockReason = error.message;
  }
  if (recordPaymentBlockReason == null && capTotal == null) {
    recordPaymentBlockReason = PAYMENT_REQUIRES_TOTAL;
  }
  if (recordPaymentBlockReason == null && recorded == null) {
    recordPaymentBlockReason = CONFIRMED_PAYMENT_SUM_UNVERIFIED;
  }
  if (recordPaymentBlockReason == null && capTotal != null && recorded != null) {
    if (recorded > capTotal) recordPaymentBlockReason = PAYMENT_DESK_PAID_EXCEEDS_TOTAL;
    else if (recorded === capTotal) recordPaymentBlockReason = PAYMENT_DESK_FULLY_PAID;
  }

  // Contract-total gate: mirrors setOrderContractTotalInTx.
  let setContractTotalBlockReason: string | null = null;
  if (!order.commercialStatus || !PRE_APPROVAL_STATUSES.has(order.commercialStatus) || acceptedRaw != null) {
    setContractTotalBlockReason = CONTRACT_TOTAL_LOCKED;
  } else if (recorded == null) {
    setContractTotalBlockReason = CONFIRMED_PAYMENT_SUM_UNVERIFIED;
  }

  // Accepted-total gate: mirrors setOrderAcceptedTotal for a first registration.
  let setAcceptedTotalBlockReason: string | null = null;
  try {
    assertLifecycleOrder(paymentOrder, true);
  } catch (error) {
    if (!(error instanceof AdvancePaymentError)) throw error;
    setAcceptedTotalBlockReason = error.message;
  }
  if (setAcceptedTotalBlockReason == null && acceptedRaw != null) {
    setAcceptedTotalBlockReason = ACCEPTED_TOTAL_ALREADY_SET;
  }
  // Phase 2: before approval the coordinator edits the contract total instead; approval fixes it.
  if (setAcceptedTotalBlockReason == null && order.commercialStatus && PRE_APPROVAL_STATUSES.has(order.commercialStatus)) {
    setAcceptedTotalBlockReason = "قبل الاعتماد يُعدَّل الإجمالي التعاقدي، ويُثبَّت تلقائياً عند الاعتماد";
  }
  if (
    setAcceptedTotalBlockReason == null &&
    !ACCEPTED_TOTAL_MATERIAL_STATES.has(order.materialState ?? "")
  ) {
    setAcceptedTotalBlockReason = ACCEPTED_TOTAL_RESERVATION_STARTED;
  }
  if (setAcceptedTotalBlockReason == null && totalPaid == null) {
    setAcceptedTotalBlockReason = CONFIRMED_PAYMENT_SUM_UNVERIFIED;
  }

  const financialDataVerified = capTotal != null && recorded != null && recorded <= capTotal;

  return {
    orderId: order.id,
    canonicalNumber: order.canonicalNumber,
    customerName: order.customerName,
    commercialStatus: order.commercialStatus,
    materialState: order.materialState,
    acceptedTotalMinor: accepted != null ? minorToString(accepted) : null,
    totalPaidMinor: totalPaid != null ? minorToString(totalPaid) : null,
    unconfirmedMinor: totals != null ? minorToString(totals.unconfirmedMinor) : null,
    contractTotalMinor:
      order.contractTotalMinor != null && parseExactMinor(order.contractTotalMinor) != null
        ? minorToString(parseExactMinor(order.contractTotalMinor) as bigint)
        : null,
    canSetContractTotal: setContractTotalBlockReason == null,
    setContractTotalBlockReason,
    remainingMinor:
      financialDataVerified && capTotal != null && recorded != null ? minorToString(capTotal - recorded) : null,
    financialDataVerified,
    payments,
    paymentsTruncated: historyRows.length > PAYMENT_DESK_HISTORY_LIMIT,
    canRecordPayment: recordPaymentBlockReason == null,
    recordPaymentBlockReason,
    canSetAcceptedTotal: setAcceptedTotalBlockReason == null,
    setAcceptedTotalBlockReason,
    minimumAcceptedTotalMinor:
      setAcceptedTotalBlockReason == null && totalPaid != null && totalPaid > 0n
        ? minorToString(totalPaid)
        : null,
    draftTotalMinor: draftTotalMinorFromWholeSar(order.totalPrice),
    productName: order.productName ?? "",
    totalDoors: typeof order.totalDoors === "number" ? order.totalDoors : null,
    selections: order.selections ?? null,
    dimensions: order.dimensions ?? null,
    notes: order.notes ?? null,
  };
}

/**
 * door_orders.total_price is an INT of whole SAR typed at order entry. Converted exactly to halalas
 * with BigInt (no floating point). Zero, negative or non-integer values are not a usable suggestion.
 */
export function draftTotalMinorFromWholeSar(totalPrice: unknown): string | null {
  if (typeof totalPrice !== "number" || !Number.isSafeInteger(totalPrice) || totalPrice <= 0) return null;
  const minor = BigInt(totalPrice) * 100n;
  return minor <= MAX_SIGNED_BIGINT ? minorToString(minor) : null;
}

export type PaymentWorklistAction = "set_accepted_total" | "record_payment" | "verify_financials";

export type PaymentWorklistRow = {
  orderId: number;
  canonicalNumber: string;
  customerName: string;
  commercialStatus: string | null;
  materialState: string;
  acceptedTotalMinor: string | null;
  totalPaidMinor: string | null;
  remainingMinor: string | null;
  draftTotalMinor: string | null;
  action: PaymentWorklistAction;
  updatedAt: number;
};

export const PAYMENT_WORKLIST_LIMIT = 200;

/** Pure classification of one order for the payment worklist. Null: nothing to do at the desk. */
export function paymentWorklistAction(input: {
  commercialStatus: string | null;
  materialState: string | null;
  acceptedTotalMinor: unknown;
  /** Phase 2: the contract total typed before approval. */
  contractTotalMinor?: unknown;
  /** Every recorded payment (confirmed or not): what counts against the ceiling. */
  paid: bigint | null;
}): PaymentWorklistAction | null {
  const rawTotal = input.acceptedTotalMinor ?? input.contractTotalMinor ?? null;
  const parsed = rawTotal == null ? null : parseExactMinor(rawTotal);
  const total = parsed != null && parsed > 0n && parsed <= MAX_SIGNED_BIGINT ? parsed : null;
  if (input.paid === null || (rawTotal != null && total === null) || (total != null && input.paid > total)) {
    return "verify_financials";
  }
  if (total === null) {
    return ACCEPTED_TOTAL_MATERIAL_STATES.has(input.materialState ?? "") ? "set_accepted_total" : null;
  }
  if (PAYMENT_OPEN_STATUSES.has(input.commercialStatus ?? "") && input.paid < total) return "record_payment";
  return null;
}

/**
 * Orders waiting for the sales coordinator at the payment desk, so the desk is not a blind
 * order-number search: an accepted total still to be fixed, an approved order with an open
 * balance, or financial data that does not verify. Fully paid, rejected, cancelled and legacy
 * (non-commercial) orders are excluded. Informational only: every mutation re-checks its own
 * conditions under the order lock.
 */
export async function readPaymentWorklist(
  reader: AdvanceTx,
  input: { search?: string } = {}
): Promise<{ rows: PaymentWorklistRow[]; truncated: boolean }> {
  const orders = await reader
    .select({
      id: schema.doorOrders.id,
      canonicalNumber: schema.doorOrders.canonicalNumber,
      customerName: schema.doorOrders.customerName,
      customerPhone: schema.doorOrders.customerPhone,
      commercialStatus: schema.doorOrders.commercialStatus,
      materialState: schema.doorOrders.materialState,
      acceptedTotalMinor: schema.doorOrders.acceptedTotalMinor,
      contractTotalMinor: schema.doorOrders.contractTotalMinor,
      totalPrice: schema.doorOrders.totalPrice,
      updatedAt: schema.doorOrders.updatedAt,
    })
    .from(schema.doorOrders)
    .where(
      and(
        isNotNull(schema.doorOrders.canonicalNumber),
        inArray(schema.doorOrders.commercialStatus, ["draft", "coordinator_review", "admin_review", "approved"])
      )
    )
    .orderBy(desc(schema.doorOrders.updatedAt), desc(schema.doorOrders.id));

  const needle = (input.search ?? "").trim().toLowerCase();
  const candidates = orders.filter((order) => {
    if (!needle) return true;
    return [order.canonicalNumber, order.customerName, order.customerPhone].some(
      (field) => typeof field === "string" && field.toLowerCase().includes(needle)
    );
  });

  // Same rule as sumConfirmedPayments: one unreadable amount makes that order's sum unverified.
  const paidByOrder = new Map<number, bigint | null>();
  const ids = candidates.map((order) => order.id);
  if (ids.length > 0) {
    const payments = await reader
      .select({ doorOrderId: schema.orderPayments.doorOrderId, amountMinor: schema.orderPayments.amountMinor })
      .from(schema.orderPayments)
      .where(inArray(schema.orderPayments.doorOrderId, ids));
    for (const payment of payments) {
      const previous = paidByOrder.has(payment.doorOrderId) ? paidByOrder.get(payment.doorOrderId)! : 0n;
      if (previous === null) continue;
      const amount = parseExactMinor(payment.amountMinor);
      const next = amount == null || amount <= 0n ? null : previous + amount;
      paidByOrder.set(payment.doorOrderId, next != null && next <= MAX_SIGNED_BIGINT ? next : null);
    }
  }

  const rows: PaymentWorklistRow[] = [];
  for (const order of candidates) {
    if (!order.canonicalNumber) continue;
    const paid = paidByOrder.has(order.id) ? paidByOrder.get(order.id)! : 0n;
    const action = paymentWorklistAction({
      commercialStatus: order.commercialStatus,
      materialState: order.materialState,
      acceptedTotalMinor: order.acceptedTotalMinor,
      contractTotalMinor: order.contractTotalMinor,
      paid,
    });
    if (action === null) continue;
    const acceptedRaw = order.acceptedTotalMinor ?? order.contractTotalMinor ?? null;
    const acceptedParsed = acceptedRaw == null ? null : parseExactMinor(acceptedRaw);
    const accepted =
      acceptedParsed != null && acceptedParsed > 0n && acceptedParsed <= MAX_SIGNED_BIGINT ? acceptedParsed : null;
    rows.push({
      orderId: order.id,
      canonicalNumber: order.canonicalNumber,
      customerName: order.customerName,
      commercialStatus: order.commercialStatus,
      materialState: order.materialState,
      acceptedTotalMinor: accepted != null ? minorToString(accepted) : null,
      totalPaidMinor: paid != null ? minorToString(paid) : null,
      remainingMinor: accepted != null && paid != null && paid <= accepted ? minorToString(accepted - paid) : null,
      draftTotalMinor: draftTotalMinorFromWholeSar(order.totalPrice),
      action,
      updatedAt: Number(order.updatedAt),
    });
  }
  return { rows: rows.slice(0, PAYMENT_WORKLIST_LIMIT), truncated: rows.length > PAYMENT_WORKLIST_LIMIT };
}

export { sumConfirmedPayments };
