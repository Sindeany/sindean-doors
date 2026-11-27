import { deriveApprovedSpec, type SpecContext } from "./work-order-spec.js";
import { and, eq, ne } from "drizzle-orm";
import type { MySql2Database } from "drizzle-orm/mysql2";
import * as schema from "../drizzle/schema.js";
import { BomDomainError, evaluateOrderBomReadiness } from "./bom-rules.js";
import { orderHasReservationHistory } from "./reservation.js";
import {
  ACCEPTED_TOTAL_SET_EVENT,
  minorToString,
  paymentCapTotal,
  readApprovalMoney,
  type ApprovalMoneyView,
} from "./advance-payment.js";

/**
 * Commercial transitions lock the existing order first.
 * Approval then locks the applicable BOM lineage and published rule set before
 * inventory rows, and only then writes the order and its audit row.
 * This module must never allocate a canonical number.
 */
export const COMMERCIAL_LOCK_ORDER = [
  "door_orders.id",
  "bom_lineages.scope_key",
  "bom_rule_sets.id",
  "inventory_items.id",
  "audit_events.insert",
] as const;

export const COMMERCIAL_STATUSES = [
  "draft",
  "coordinator_review",
  "admin_review",
  "approved",
  "rejected",
  "cancelled",
] as const;

export const MATERIAL_STATES = [
  "not_started",
  "pending_materials",
  "partially_reserved",
  "fully_reserved",
  "released",
] as const;

export type CommercialStatus = (typeof COMMERCIAL_STATUSES)[number];
export type MaterialState = (typeof MATERIAL_STATES)[number];

export const COMMERCIAL_COMMANDS = [
  "submit_for_coordinator_review",
  "submit_for_admin_review",
  "approve",
  "reject",
  "cancel",
] as const;

export type CommercialCommand = (typeof COMMERCIAL_COMMANDS)[number];

/**
 * Settings that shape a commercial command, read by the caller from factory_settings at decision
 * time. The defaults are the pre-phase-2 rules, so a caller that passes nothing fails closed.
 */
export type CommercialPolicy = {
  /** productionMaterialGate. block: approval needs applicable published BOM rules. */
  materialGate: "block" | "warn" | "off";
  /** approvalAdvanceGate. block: approval needs the confirmed advance. */
  advanceGate: "block" | "warn";
};

/**
 * Default for callers that pass no policy (scripts, rehearsals): exactly the behaviour before
 * phase 2 — BOM rules required at approval, and approval itself did not look at the advance
 * (only reservation did). The routers always pass the policy read from factory_settings.
 */
export const STRICT_COMMERCIAL_POLICY: CommercialPolicy = { materialGate: "block", advanceGate: "warn" };

/** Minimum length of the written reason a rejection or a cancellation requires. */
export const COMMAND_REASON_MIN_LENGTH = 5;
export const REJECT_REASON_REQUIRED = "سبب الرفض مطلوب (5 أحرف على الأقل)";
export const CANCEL_REASON_REQUIRED = "سبب الإلغاء مطلوب (5 أحرف على الأقل)";

function normalizedReason(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length >= COMMAND_REASON_MIN_LENGTH ? trimmed.slice(0, 2000) : null;
}

/** Audit key recorded on approval when the order was approved without a BOM rule-set binding. */
export const BOM_BINDING_ISSUE_KEY = "bomBindingIssue";

const BLOCKED_CANCEL_MATERIAL_STATES = [
  "partially_reserved",
  "fully_reserved",
  "released",
] as const satisfies readonly MaterialState[];

type OrderTx = Pick<
  MySql2Database<typeof schema>,
  "insert" | "select" | "update" | "delete"
>;

type Transition = {
  from: CommercialStatus;
  to: CommercialStatus;
  eventType: string;
};

const TRANSITIONS: Record<CommercialCommand, Transition> = {
  submit_for_coordinator_review: {
    from: "draft",
    to: "coordinator_review",
    eventType: "order.commercial.submitted_for_coordinator_review",
  },
  submit_for_admin_review: {
    from: "coordinator_review",
    to: "admin_review",
    eventType: "order.commercial.submitted_for_admin_review",
  },
  approve: {
    from: "admin_review",
    to: "approved",
    eventType: "order.commercial.approved",
  },
  // Phase 2: a rejection returns the order to the coordinator as a draft, with the written reason.
  // The "rejected" status remains only on rows rejected before phase 2.
  reject: {
    from: "admin_review",
    to: "draft",
    eventType: "order.commercial.rejected",
  },
  cancel: {
    from: "approved",
    to: "cancelled",
    eventType: "order.commercial.cancelled",
  },
};

export class CommercialOrderError extends Error {
  readonly code: "NOT_FOUND" | "CONFLICT" | "BAD_REQUEST" | "FORBIDDEN";

  constructor(code: "NOT_FOUND" | "CONFLICT" | "BAD_REQUEST" | "FORBIDDEN", message: string) {
    super(message);
    this.name = "CommercialOrderError";
    this.code = code;
  }
}

/** Maps lock, deadlock, and immutability failures to CONFLICT. Other errors pass through. */
export function commercialConflictFromDatabaseError(error: unknown): CommercialOrderError | null {
  const queue: unknown[] = [error];
  const seen = new Set<unknown>();
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || typeof current !== "object" || seen.has(current)) continue;
    seen.add(current);
    const record = current as {
      errno?: unknown;
      code?: unknown;
      sqlState?: unknown;
      message?: unknown;
      cause?: unknown;
    };
    const errno = typeof record.errno === "number" ? record.errno : null;
    const code = typeof record.code === "string" ? record.code : "";
    const sqlState = typeof record.sqlState === "string" ? record.sqlState : "";
    const message = typeof record.message === "string" ? record.message : "";
    if (message.includes("Approved BOM rule set is immutable")) {
      return new CommercialOrderError("CONFLICT", "نسخة قواعد المواد المعتمدة ثابتة");
    }
    if (
      errno === 1062 ||
      errno === 1205 ||
      errno === 1213 ||
      errno === 1451 ||
      errno === 1452 ||
      errno === 1644 ||
      errno === 3819 ||
      sqlState === "45000" ||
      code === "ER_DUP_ENTRY" ||
      code === "ER_LOCK_WAIT_TIMEOUT" ||
      code === "ER_LOCK_DEADLOCK" ||
      code === "ER_SIGNAL_EXCEPTION" ||
      code === "ER_NO_REFERENCED_ROW_2" ||
      code === "ER_ROW_IS_REFERENCED_2" ||
      code === "ER_CHECK_CONSTRAINT_VIOLATED" ||
      message.includes("Deadlock found") ||
      message.includes("Lock wait timeout")
    ) {
      return new CommercialOrderError("CONFLICT", "تعارض في تحديث الطلب");
    }
    if ("cause" in record) queue.push(record.cause);
  }
  return null;
}

export type CommercialSnapshot = {
  commercialStatus: CommercialStatus;
  materialState: MaterialState;
};

export type CommercialCommandResult = {
  applied: boolean;
  orderId: number;
  canonicalNumber: string | null;
  commercialStatus: CommercialStatus;
  materialState: MaterialState;
};

function isCommercialStatus(value: string | null): value is CommercialStatus {
  return COMMERCIAL_STATUSES.some((status) => status === value);
}

function isMaterialState(value: string | null): value is MaterialState {
  return MATERIAL_STATES.some((state) => state === value);
}

function nextMaterialState(
  command: CommercialCommand,
  current: MaterialState
): MaterialState {
  if (command === "approve") return "pending_materials";
  if (command === "cancel" && current === "pending_materials") return "not_started";
  return current;
}

/**
 * Applies one commercial command inside the caller's transaction.
 * The caller must hold this transaction open across the lock, update, and audit insert.
 * `actorStaffUserId` is the authenticated staff user, never a client field.
 */
export async function applyCommercialCommand(
  tx: OrderTx,
  command: CommercialCommand,
  orderId: number,
  actorStaffUserId: number,
  now = Date.now(),
  policy: CommercialPolicy = STRICT_COMMERCIAL_POLICY,
  options: { reason?: string | null } = {}
): Promise<CommercialCommandResult> {
  if (!Number.isInteger(actorStaffUserId) || actorStaffUserId <= 0) {
    throw new CommercialOrderError("CONFLICT", "هوية الموظف غير صالحة");
  }
  const transition = TRANSITIONS[command];
  // Rejection and cancellation always carry a written reason.
  const reason = normalizedReason(options.reason);
  if (command === "reject" && reason == null) {
    throw new CommercialOrderError("BAD_REQUEST", REJECT_REASON_REQUIRED);
  }
  if (command === "cancel" && reason == null) {
    throw new CommercialOrderError("BAD_REQUEST", CANCEL_REASON_REQUIRED);
  }
  const [order] = await tx
    .select({
      id: schema.doorOrders.id,
      canonicalNumber: schema.doorOrders.canonicalNumber,
      commercialStatus: schema.doorOrders.commercialStatus,
      materialState: schema.doorOrders.materialState,
      priorityAt: schema.doorOrders.priorityAt,
      reservationAdvancePolicyId: schema.doorOrders.reservationAdvancePolicyId,
      productId: schema.doorOrders.productId,
      productName: schema.doorOrders.productName,
      totalDoors: schema.doorOrders.totalDoors,
      selections: schema.doorOrders.selections,
      dimensions: schema.doorOrders.dimensions,
      approvedBomRuleSetId: schema.doorOrders.approvedBomRuleSetId,
      acceptedTotalMinor: schema.doorOrders.acceptedTotalMinor,
      contractTotalMinor: schema.doorOrders.contractTotalMinor,
    })
    .from(schema.doorOrders)
    .where(eq(schema.doorOrders.id, orderId))
    .for("update")
    .limit(1);

  if (!order) {
    throw new CommercialOrderError("NOT_FOUND", "الطلب غير موجود");
  }
  if (!isCommercialStatus(order.commercialStatus)) {
    throw new CommercialOrderError(
      "CONFLICT",
      "هذا الطلب ليس على دورة الاعتماد التجارية"
    );
  }
  if (!isMaterialState(order.materialState)) {
    throw new CommercialOrderError("CONFLICT", "حالة المواد غير معروفة");
  }
  if (order.commercialStatus === transition.to && command !== "reject") {
    const [prior] = await tx
      .select({ id: schema.auditEvents.id })
      .from(schema.auditEvents)
      .where(
        and(
          eq(schema.auditEvents.entityType, "door_order"),
          eq(schema.auditEvents.entityId, order.id),
          eq(schema.auditEvents.eventType, transition.eventType)
        )
      )
      .for("update")
      .limit(1);
    if (!prior) {
      throw new CommercialOrderError(
        "CONFLICT",
        "حالة الطلب التجارية بلا سجل تدقيق مطابق"
      );
    }
    return {
      applied: false,
      orderId: order.id,
      canonicalNumber: order.canonicalNumber,
      commercialStatus: order.commercialStatus,
      materialState: order.materialState,
    };
  }
  if (order.commercialStatus !== transition.from) {
    throw new CommercialOrderError(
      "CONFLICT",
      command === "reject" ? "لا يُرفض إلا طلب في المراجعة الإدارية" : "انتقال الحالة التجارية غير مسموح"
    );
  }
  if (command === "approve" && order.materialState !== "not_started") {
    throw new CommercialOrderError(
      "CONFLICT",
      "لا يمكن اعتماد الطلب إلا إذا كانت المواد لم تبدأ"
    );
  }
  if (command === "cancel") {
    if (
      BLOCKED_CANCEL_MATERIAL_STATES.some((state) => state === order.materialState) ||
      order.reservationAdvancePolicyId != null ||
      (await orderHasReservationHistory(tx, order.id))
    ) {
      throw new CommercialOrderError(
        "CONFLICT",
        "لا يمكن إلغاء الطلب بعد بدء حجز المواد"
      );
    }
  }

  // Work orders are never cancelled automatically: an order with active work orders can be
  // neither cancelled nor rejected until staff cancel those work orders first.
  // door_orders is already locked, so this read follows the global door_orders -> work_orders order.
  if (command === "cancel" || command === "reject") {
    const activeWorkOrders = await tx
      .select({ id: schema.workOrders.id, woNumber: schema.workOrders.woNumber })
      .from(schema.workOrders)
      .where(and(eq(schema.workOrders.orderId, order.id), ne(schema.workOrders.status, "cancelled")))
      .for("update");
    if (activeWorkOrders.length > 0) {
      throw new CommercialOrderError(
        "CONFLICT",
        command === "cancel"
          ? "لا يمكن إلغاء الطلب مع وجود أوامر تشغيل نشطة؛ ألغِ أوامر التشغيل أولاً"
          : "لا يمكن رفض الطلب مع وجود أوامر تشغيل نشطة؛ ألغِ أوامر التشغيل أولاً"
      );
    }
  }

  let approvedBomRuleSetId: number | undefined;
  let bomBindingIssue: string | undefined;
  let money: ApprovalMoneyView | undefined;
  /** Contract total copied into the accepted total at approval (then frozen by the trigger). */
  let acceptedFromContract: bigint | undefined;
  if (command === "approve") {
    // Advance payment: block refuses approval until the confirmed advance reaches the policy;
    // warn only reports it. No current policy means no requirement.
    money = await readApprovalMoney(tx, order);
    if (policy.advanceGate === "block" && !money.advanceSatisfied) {
      throw new CommercialOrderError(
        "CONFLICT",
        `لا يمكن الاعتماد قبل تأكيد الدفعة المقدمة المطلوبة: ${money.advanceShortfallReason ?? ""}`.trim()
      );
    }
    if (order.acceptedTotalMinor == null && order.contractTotalMinor != null) {
      const contract = paymentCapTotal({ acceptedTotalMinor: null, contractTotalMinor: order.contractTotalMinor });
      if (contract == null) {
        throw new CommercialOrderError("CONFLICT", "الإجمالي التعاقدي المسجل للطلب غير صالح");
      }
      acceptedFromContract = contract;
    }
    // Manufacturing-mandatory specification: the exact rule work-order creation applies later.
    // An order that could never produce a work order (no width, leaf height or door color, or
    // conflicting/fractional values) is refused here instead of being approved and blocked later.
    const manufacturing = manufacturingApprovalProblems(order);
    if (manufacturing.length > 0) {
      throw new CommercialOrderError(
        "CONFLICT",
        `لا يمكن اعتماد طلب ناقص المواصفات التصنيعية: ${manufacturing.join("؛ ")}`
      );
    }
    try {
      const readiness = await evaluateOrderBomReadiness(tx, {
        productId: order.productId,
        totalDoors: order.totalDoors,
        selections: order.selections,
        dimensions: order.dimensions,
      });
      approvedBomRuleSetId = readiness.ruleSetId;
    } catch (error) {
      if (error instanceof BomDomainError) {
        // block: the pre-phase-2 refusal. warn/off: approve without a binding and surface
        // "قواعد المواد غير مربوطة" to admin and production; binding can be retried later.
        if (policy.materialGate === "block") {
          throw new CommercialOrderError("CONFLICT", error.message);
        }
        bomBindingIssue = error.message;
      } else {
        throw error;
      }
    }
  }

  const before: CommercialSnapshot = {
    commercialStatus: order.commercialStatus,
    materialState: order.materialState,
  };
  const after: CommercialSnapshot & {
    approvedBomRuleSetId?: number;
    bomBindingIssue?: string;
    advanceSatisfied?: boolean;
    confirmedPaidMinor?: string | null;
    requiredAdvanceMinor?: string | null;
  } = {
    commercialStatus: transition.to,
    materialState: nextMaterialState(command, order.materialState),
    ...(approvedBomRuleSetId !== undefined ? { approvedBomRuleSetId } : {}),
    ...(bomBindingIssue !== undefined ? { [BOM_BINDING_ISSUE_KEY]: bomBindingIssue } : {}),
    ...(money && !money.advanceSatisfied
      ? {
          advanceSatisfied: false,
          confirmedPaidMinor: money.confirmedMinor,
          requiredAdvanceMinor: money.requiredAdvanceMinor,
        }
      : {}),
    ...(reason != null ? { reason } : {}),
  };

  await tx
    .update(schema.doorOrders)
    .set({
      commercialStatus: after.commercialStatus,
      materialState: after.materialState,
      ...(approvedBomRuleSetId !== undefined ? { approvedBomRuleSetId } : {}),
      ...(command === "approve" ? { priorityAt: order.priorityAt ?? now } : {}),
      ...(acceptedFromContract !== undefined ? { acceptedTotalMinor: acceptedFromContract } : {}),
      ...(command === "reject"
        ? { rejectionReason: reason, rejectedAt: now, rejectedByStaffUserId: actorStaffUserId }
        : {}),
      ...(command === "cancel" ? { cancelReason: reason } : {}),
      updatedAt: now,
    })
    .where(eq(schema.doorOrders.id, order.id));

  await tx.insert(schema.auditEvents).values({
    eventType: transition.eventType,
    entityType: "door_order",
    entityId: order.id,
    canonicalNumber: order.canonicalNumber,
    actorStaffUserId,
    occurredAt: now,
    beforeJson: before,
    afterJson: after,
  });

  if (acceptedFromContract !== undefined) {
    // Same event the coordinator's setAcceptedTotal writes, so every existing proof check holds.
    await tx.insert(schema.auditEvents).values({
      eventType: ACCEPTED_TOTAL_SET_EVENT,
      entityType: "door_order",
      entityId: order.id,
      canonicalNumber: order.canonicalNumber,
      actorStaffUserId,
      occurredAt: now,
      beforeJson: { acceptedTotalMinor: null },
      afterJson: {
        acceptedTotalMinor: minorToString(acceptedFromContract),
        source: "contract_total_at_approval",
      },
    });
  }

  return {
    applied: true,
    orderId: order.id,
    canonicalNumber: order.canonicalNumber,
    commercialStatus: after.commercialStatus,
    materialState: after.materialState,
  };
}

const LEGACY_DOOR_STATUSES = [
  "new",
  "reviewing",
  "confirmed",
  "in_production",
  "ready",
  "delivered",
  "cancelled",
] as const;

export type LegacyDoorStatus = (typeof LEGACY_DOOR_STATUSES)[number];

/**
 * Legacy labels that would bypass the commercial machine.
 * confirmed starts the old invoice path. cancelled skips safe cancellation.
 */
const LEGACY_STATUS_BLOCKED_ON_LIFECYCLE = new Set<LegacyDoorStatus>([
  "confirmed",
  "cancelled",
]);

export type LegacyStatusResult = {
  found: boolean;
  invoiceAllowed: boolean;
};

/**
 * Updates only the legacy status label.
 * Lifecycle-managed rows cannot be confirmed or cancelled here.
 * Historical rows with a null commercial status keep the previous behavior,
 * including the confirmed invoice side effect.
 */
export async function applyLegacyDoorStatus(
  tx: OrderTx,
  orderId: number,
  status: LegacyDoorStatus,
  now = Date.now()
): Promise<LegacyStatusResult> {
  const [order] = await tx
    .select({
      id: schema.doorOrders.id,
      commercialStatus: schema.doorOrders.commercialStatus,
    })
    .from(schema.doorOrders)
    .where(eq(schema.doorOrders.id, orderId))
    .for("update")
    .limit(1);
  if (!order) return { found: false, invoiceAllowed: false };
  if (
    order.commercialStatus != null &&
    LEGACY_STATUS_BLOCKED_ON_LIFECYCLE.has(status)
  ) {
    throw new CommercialOrderError(
      "CONFLICT",
      status === "confirmed"
        ? "لا يمكن تأكيد طلب تجاري خارج دورة الاعتماد"
        : "لا يمكن إلغاء الطلب من مسار الحالة القديم"
    );
  }
  await tx
    .update(schema.doorOrders)
    .set({ status, updatedAt: now })
    .where(eq(schema.doorOrders.id, order.id));
  return {
    found: true,
    invoiceAllowed: order.commercialStatus == null && status === "confirmed",
  };
}

async function historyExists(
  tx: OrderTx,
  table:
    | typeof schema.auditEvents
    | typeof schema.taxInvoices
    | typeof schema.workOrders
    | typeof schema.qcInspections
    | typeof schema.distributorPayments
    | typeof schema.packingOrders
    | typeof schema.complaints
    | typeof schema.materialReleases,
  where: ReturnType<typeof and>
): Promise<boolean> {
  const [row] = await tx
    .select({ id: table.id })
    .from(table)
    .where(where)
    .limit(1);
  return Boolean(row);
}

/**
 * Hard-delete an order.
 * A lifecycle-managed row can be deleted only while it is an untouched draft.
 * A null commercial status is legacy data and keeps the previous delete behavior.
 */
export async function deleteDoorOrderIfEligible(
  tx: OrderTx,
  orderId: number
): Promise<{ deleted: boolean }> {
  const [order] = await tx
    .select({
      id: schema.doorOrders.id,
      canonicalNumber: schema.doorOrders.canonicalNumber,
      commercialStatus: schema.doorOrders.commercialStatus,
      materialState: schema.doorOrders.materialState,
    })
    .from(schema.doorOrders)
    .where(eq(schema.doorOrders.id, orderId))
    .for("update")
    .limit(1);
  if (!order) return { deleted: false };
  if (order.commercialStatus != null) {
    if (order.commercialStatus !== "draft" || order.materialState !== "not_started") {
      throw new CommercialOrderError(
        "CONFLICT",
        "لا يمكن حذف طلب دخل دورة الاعتماد التجارية"
      );
    }
    const blocked = [
      await historyExists(
        tx,
        schema.auditEvents,
        and(
          eq(schema.auditEvents.entityType, "door_order"),
          eq(schema.auditEvents.entityId, order.id)
        )
      ),
      await historyExists(
        tx,
        schema.taxInvoices,
        and(
          eq(schema.taxInvoices.sourceType, "door_order"),
          eq(schema.taxInvoices.sourceId, order.id)
        )
      ),
      await historyExists(
        tx,
        schema.workOrders,
        and(eq(schema.workOrders.orderId, order.id))
      ),
      await historyExists(
        tx,
        schema.materialReleases,
        eq(schema.materialReleases.doorOrderId, order.id)
      ),
      await historyExists(
        tx,
        schema.qcInspections,
        and(
          eq(schema.qcInspections.orderSource, "door_order"),
          eq(schema.qcInspections.sourceId, order.id)
        )
      ),
    ];
    if (order.canonicalNumber) {
      blocked.push(
        await historyExists(
          tx,
          schema.distributorPayments,
          and(eq(schema.distributorPayments.orderNumber, order.canonicalNumber))
        ),
        await historyExists(
          tx,
          schema.packingOrders,
          and(eq(schema.packingOrders.orderNumber, order.canonicalNumber))
        ),
        await historyExists(
          tx,
          schema.complaints,
          and(eq(schema.complaints.orderNumber, order.canonicalNumber))
        )
      );
    }
    if (blocked.some(Boolean)) {
      throw new CommercialOrderError(
        "CONFLICT",
        "لا يمكن حذف مسودة لها سجل أعمال"
      );
    }
  }
  await tx.delete(schema.doorOrders).where(eq(schema.doorOrders.id, order.id));
  return { deleted: true };
}

/**
 * Problems that make an order impossible to manufacture. Shared by approval (hard refusal) and the
 * review desks (display). The default context is approval: the same rule a new order must pass
 * before it can be approved. Work-order creation, and the display of an order that is already
 * approved, use the work_order context, which only waives a missing frame_color.
 */
export function manufacturingApprovalProblems(
  order: {
    productName: unknown;
    totalDoors: unknown;
    dimensions: unknown;
    selections: unknown;
  },
  context: SpecContext = "approval"
): string[] {
  const problems: string[] = [];
  if (
    typeof order.totalDoors !== "number" ||
    !Number.isInteger(order.totalDoors) ||
    order.totalDoors <= 0
  ) {
    problems.push("عدد الأبواب غير محدد كعدد صحيح موجب");
  }
  const spec = deriveApprovedSpec(
    {
      productName: order.productName,
      dimensions: order.dimensions,
      selections: order.selections,
    },
    context
  );
  if (!spec.ok) problems.push(...spec.problems);
  return problems;
}

/** Display context. Draft and review stay on the approval gate. Approved orders and later use the work-order gate. */
export function manufacturingSpecContext(commercialStatus: string | null | undefined): SpecContext {
  if (commercialStatus === "approved" || commercialStatus === "cancelled") return "work_order";
  return "approval";
}

export const LEGACY_FRAME_COLOR_NOTE =
  "لون الإطار غير محدد في هذا الطلب (اعتُمد قبل إضافة الحقل) — يحدده مدير الإنتاج عند إصدار أمر التشغيل";

function selectionRecord(value: unknown): Record<string, unknown> | null {
  let candidate = value;
  if (typeof candidate === "string") {
    try {
      candidate = JSON.parse(candidate);
    } catch {
      return null;
    }
  }
  if (candidate === null || typeof candidate !== "object" || Array.isArray(candidate)) return null;
  return candidate as Record<string, unknown>;
}

/**
 * Display-only. An approved order with no frame_color was accepted before that field existed.
 * It is not a manufacturing block: work-order creation still asks production to choose the color.
 */
export function legacyFrameColorNotes(
  order: { selections: unknown },
  context: SpecContext
): string[] {
  if (context !== "work_order") return [];
  const selections = selectionRecord(order.selections);
  if (!selections) return [];
  const raw = Object.prototype.hasOwnProperty.call(selections, "frame_color") ? selections.frame_color : undefined;
  const missing = raw == null || (typeof raw === "string" && raw.trim() === "");
  if (!missing) return [];
  return [LEGACY_FRAME_COLOR_NOTE];
}
