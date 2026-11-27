import { and, desc, eq, isNotNull, ne } from "drizzle-orm";
import type { MySql2Database } from "drizzle-orm/mysql2";
import * as schema from "../drizzle/schema.js";
import { formatHalalasAsSar } from "../shared/money-format.js";
import { commercialStatusLabelAr, materialStateLabelAr, qcResultLabelAr } from "../shared/status-labels.js";
import {
  assertCanonicalUuid,
  parseExactMinor,
  sumConfirmedPayments,
  minorToString,
  readPaymentTotals,
} from "./advance-payment.js";
import type { StaffIdentity } from "./staff-sessions.js";
import type { MaterialGateMode } from "./production-gate.js";

export class CommercialReleaseError extends Error {
  readonly code: "NOT_FOUND" | "CONFLICT" | "BAD_REQUEST" | "FORBIDDEN" | "PRECONDITION_FAILED";

  constructor(
    code: "NOT_FOUND" | "CONFLICT" | "BAD_REQUEST" | "FORBIDDEN" | "PRECONDITION_FAILED",
    message: string
  ) {
    super(message);
    this.name = "CommercialReleaseError";
    this.code = code;
  }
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

export function conflictFromCommercialDatabaseError(error: unknown): CommercialReleaseError | null {
  for (const part of databaseErrorParts(error)) {
    if (
      part.errno === 1062 ||
      part.code === "ER_DUP_ENTRY" ||
      part.message.includes("Duplicate entry")
    ) {
      return new CommercialReleaseError(
        "CONFLICT",
        "تم إصدار إذن صرف تجاري لهذا الطلب مسبقاً أو تعارض في مفتاح عدم التكرار"
      );
    }
    if (
      part.errno === 1205 ||
      part.errno === 1213 ||
      part.code === "ER_LOCK_WAIT_TIMEOUT" ||
      part.code === "ER_LOCK_DEADLOCK" ||
      part.message.includes("Lock wait timeout") ||
      part.message.includes("Deadlock found")
    ) {
      return new CommercialReleaseError("CONFLICT", "تعارض في قفل السجلات؛ يرجى إعادة المحاولة");
    }
  }
  return null;
}

/**
 * Door-count integrity between the contract (door_orders.totalDoors), the
 * registered per-door identities (order_doors) and the active work orders.
 * Every active work order must carry a positive integer totalDoors before the
 * sum is trusted. Returns Arabic reasons (empty = the three counts agree) and
 * the sum of the valid work-order door counts.
 */
export function doorCountIntegrity(input: {
  contractTotalDoors: number | null | undefined;
  registeredDoors: number;
  activeWorkOrders: Array<{ woNumber: string; totalDoors: unknown }>;
}): { reasons: string[]; activeWorkOrderDoors: number } {
  const reasons: string[] = [];
  let activeWorkOrderDoors = 0;
  let workOrdersValid = true;
  for (const wo of input.activeWorkOrders) {
    const n = wo.totalDoors;
    if (typeof n === "number" && Number.isInteger(n) && n > 0) {
      activeWorkOrderDoors += n;
    } else {
      workOrdersValid = false;
      reasons.push(`عدد الأبواب في أمر التشغيل ${wo.woNumber} غير صالح (يجب أن يكون عدداً صحيحاً موجباً)`);
    }
  }

  const contract = input.contractTotalDoors;
  if (contract == null || !Number.isInteger(contract) || contract <= 0) {
    reasons.push("عدد الأبواب التعاقدي للطلب غير محدد أو غير صالح");
    return { reasons, activeWorkOrderDoors };
  }
  if (input.registeredDoors !== contract) {
    reasons.push(
      `عدد الأبواب المسجلة (${input.registeredDoors}) لا يطابق العدد التعاقدي (${contract})`
    );
  }
  if (workOrdersValid && activeWorkOrderDoors !== contract) {
    reasons.push(
      `إجمالي الأبواب في أوامر التشغيل النشطة (${activeWorkOrderDoors}) لا يطابق العدد التعاقدي (${contract})`
    );
  }
  return { reasons, activeWorkOrderDoors };
}

function materialNotReleasedReason(materialState: string | null | undefined): string {
  return `لم يتم صرف المواد للطلب بعد (حالة المواد: ${materialStateLabelAr(materialState)})`;
}

export type CommercialReleaseEligibility = {
  orderId: number;
  canonicalNumber: string | null;
  customerName: string;
  customerPhone: string;
  commercialStatus: string | null;
  materialState: string | null;
  doors: {
    contractTotalDoors: number | null;
    registeredDoors: number;
    activeWorkOrderDoors: number;
    isConsistent: boolean;
  };
  alreadyReleased: boolean;
  releasedAt: number | null;
  releasedByStaffUserId: number | null;
  canIssue: boolean;
  /**
   * Phase 2: every condition except full payment is met, so an admin may release early with a
   * written reason when releaseBeforeFullPayment = admin_with_reason. QC is never waived.
   */
  canIssueBeforeFullPayment: boolean;
  /** Set once released: true when the admin released before full confirmed payment. */
  releasedBeforeFullPayment: boolean;
  overrideReason: string | null;
  ineligibilityReasons: string[];
  /** Non-blocking notes (e.g. materials not yet released while productionMaterialGate = warn). */
  warnings: string[];
  financials: {
    acceptedTotalMinor: string | null;
    /** Admin-confirmed payments only. */
    totalPaidMinor: string;
    /** Recorded, waiting for admin confirmation; never counts as paid. */
    unconfirmedMinor: string;
    remainingMinor: string;
    fullyPaid: boolean;
  };
  production: {
    totalWorkOrders: number;
    activeWorkOrders: number;
    completedWorkOrders: number;
    isComplete: boolean;
    workOrders: Array<{
      id: number;
      woNumber: string;
      status: string;
      isComplete: boolean;
    }>;
  };
  qc: {
    totalWorkOrders: number;
    passedWorkOrders: number;
    failedWorkOrders: number;
    pendingWorkOrders: number;
    isAllPassed: boolean;
    inspections: Array<{
      workOrderId: number;
      woNumber: string;
      latestResult: "pass" | "fail" | "pending";
      inspectionId: number | null;
      inspectedAt: number | null;
    }>;
  };
};

export async function readCommercialReleaseEligibility(
  reader: any,
  orderId: number,
  materialGate: MaterialGateMode = "block"
): Promise<CommercialReleaseEligibility> {
  const [order] = await reader
    .select({
      id: schema.doorOrders.id,
      canonicalNumber: schema.doorOrders.canonicalNumber,
      customerName: schema.doorOrders.customerName,
      customerPhone: schema.doorOrders.customerPhone,
      commercialStatus: schema.doorOrders.commercialStatus,
      materialState: schema.doorOrders.materialState,
      totalDoors: schema.doorOrders.totalDoors,
      acceptedTotalMinor: schema.doorOrders.acceptedTotalMinor,
    })
    .from(schema.doorOrders)
    .where(eq(schema.doorOrders.id, orderId))
    .limit(1);

  if (!order) {
    throw new CommercialReleaseError("NOT_FOUND", "الطلب التجاري غير موجود");
  }

  const [existingRelease] = await reader
    .select()
    .from(schema.commercialReleases)
    .where(eq(schema.commercialReleases.doorOrderId, orderId))
    .limit(1);

  const alreadyReleased = !!existingRelease;
  const ineligibilityReasons: string[] = [];
  const warnings: string[] = [];

  if (alreadyReleased) {
    ineligibilityReasons.push("تم إصدار إذن الصرف التجاري لهذا الطلب مسبقاً");
  }

  if (!order.canonicalNumber || order.commercialStatus !== "approved") {
    ineligibilityReasons.push(
      `الطلب ليس في حالة اعتماد تجاري نهائي (الحالة الحالية: ${commercialStatusLabelAr(order.commercialStatus)})`
    );
  }

  if (order.materialState !== "released") {
    if (materialGate === "block") ineligibilityReasons.push(materialNotReleasedReason(order.materialState));
    else if (materialGate === "warn") warnings.push(materialNotReleasedReason(order.materialState));
  }

  const accepted = parseExactMinor(order.acceptedTotalMinor);
  if (accepted == null || accepted <= 0n) {
    ineligibilityReasons.push("لم يتم تحديد إجمالي تعاقدي مقبول موجب للطلب");
  }

  const paymentTotals = await readPaymentTotals(reader, orderId);
  const totalPaid = paymentTotals?.confirmedMinor ?? 0n;
  const acceptedStr = accepted != null ? minorToString(accepted) : null;
  const paidStr = minorToString(totalPaid);
  const fullyPaid = accepted != null && totalPaid >= accepted;
  const remaining = accepted != null && totalPaid < accepted ? accepted - totalPaid : 0n;
  const remainingStr = minorToString(remaining);

  const paymentReason =
    accepted != null && !fullyPaid
      ? `لم يكتمل سداد كامل المبلغ المستحق (المتبقي: ${formatHalalasAsSar(remaining)})`
      : null;
  if (paymentReason) ineligibilityReasons.push(paymentReason);

  const wos = await reader
    .select({
      id: schema.workOrders.id,
      woNumber: schema.workOrders.woNumber,
      status: schema.workOrders.status,
      totalDoors: schema.workOrders.totalDoors,
    })
    .from(schema.workOrders)
    .where(eq(schema.workOrders.orderId, orderId));

  const activeWos = wos.filter((w: any) => w.status !== "cancelled");
  const completedWos = activeWos.filter((w: any) => w.status === "completed");
  const isProductionComplete = activeWos.length > 0 && completedWos.length === activeWos.length;

  const registeredDoorRows =
    (await reader
      .select({ id: schema.orderDoors.id })
      .from(schema.orderDoors)
      .where(eq(schema.orderDoors.orderId, orderId))) || [];
  const registeredDoors = Array.isArray(registeredDoorRows) ? registeredDoorRows.length : 0;
  const { reasons: doorReasons, activeWorkOrderDoors } = doorCountIntegrity({
    contractTotalDoors: order.totalDoors,
    registeredDoors,
    activeWorkOrders: activeWos,
  });
  ineligibilityReasons.push(...doorReasons);

  if (activeWos.length === 0) {
    ineligibilityReasons.push("لا توجد أوامر تشغيل مؤهلة (غير ملغاة) مرتبطة بهذا الطلب");
  } else if (!isProductionComplete) {
    const uncompleted = activeWos.filter((w: any) => w.status !== "completed");
    ineligibilityReasons.push(
      `يوجد أوامر تشغيل لم تكتمل بعد: ${uncompleted.map((w: any) => w.woNumber).join(", ")}`
    );
  }

  const inspectionsSummary: Array<{
    workOrderId: number;
    woNumber: string;
    latestResult: "pass" | "fail" | "pending";
    inspectionId: number | null;
    inspectedAt: number | null;
  }> = [];

  for (const wo of activeWos) {
    const [latestQc] = await reader
      .select({
        id: schema.qcInspections.id,
        result: schema.qcInspections.result,
        inspectedAt: schema.qcInspections.inspectedAt,
      })
      .from(schema.qcInspections)
      .where(
        and(
          eq(schema.qcInspections.qcType, "final"),
          eq(schema.qcInspections.orderSource, "door_order"),
          eq(schema.qcInspections.sourceId, wo.id)
        )
      )
      .orderBy(desc(schema.qcInspections.id))
      .limit(1);

    if (!latestQc) {
      inspectionsSummary.push({
        workOrderId: wo.id,
        woNumber: wo.woNumber,
        latestResult: "pending",
        inspectionId: null,
        inspectedAt: null,
      });
      ineligibilityReasons.push(`أمر التشغيل ${wo.woNumber} بانتظار الفحص النهائي للجودة`);
    } else {
      inspectionsSummary.push({
        workOrderId: wo.id,
        woNumber: wo.woNumber,
        latestResult: latestQc.result as "pass" | "fail" | "pending",
        inspectionId: latestQc.id,
        inspectedAt: latestQc.inspectedAt,
      });
      if (latestQc.result !== "pass") {
        ineligibilityReasons.push(
          `أمر التشغيل ${wo.woNumber} لم يجتز الفحص النهائي للجودة (النتيجة: ${qcResultLabelAr(latestQc.result)})`
        );
      }
    }
  }

  const passedCount = inspectionsSummary.filter((i) => i.latestResult === "pass").length;
  const failedCount = inspectionsSummary.filter((i) => i.latestResult === "fail").length;
  const pendingCount = inspectionsSummary.filter((i) => i.latestResult === "pending").length;
  const isQcAllPassed = activeWos.length > 0 && passedCount === activeWos.length;

  const canIssue = ineligibilityReasons.length === 0 && !alreadyReleased;
  const canIssueBeforeFullPayment =
    !alreadyReleased &&
    paymentReason != null &&
    ineligibilityReasons.length === 1 &&
    ineligibilityReasons[0] === paymentReason;

  return {
    orderId,
    canonicalNumber: order.canonicalNumber,
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    commercialStatus: order.commercialStatus,
    materialState: order.materialState ?? null,
    doors: {
      contractTotalDoors: order.totalDoors ?? null,
      registeredDoors,
      activeWorkOrderDoors,
      isConsistent: doorReasons.length === 0,
    },
    alreadyReleased,
    releasedAt: existingRelease?.releasedAt ?? null,
    releasedByStaffUserId: existingRelease?.releasedByStaffUserId ?? null,
    canIssue,
    canIssueBeforeFullPayment,
    releasedBeforeFullPayment: Boolean(existingRelease?.releasedBeforeFullPayment),
    overrideReason: existingRelease?.overrideReason ?? null,
    ineligibilityReasons,
    warnings,
    financials: {
      acceptedTotalMinor: acceptedStr,
      totalPaidMinor: paidStr,
      unconfirmedMinor: minorToString(paymentTotals?.unconfirmedMinor ?? 0n),
      remainingMinor: remainingStr,
      fullyPaid,
    },
    production: {
      totalWorkOrders: wos.length,
      activeWorkOrders: activeWos.length,
      completedWorkOrders: completedWos.length,
      isComplete: isProductionComplete,
      workOrders: wos.map((w: any) => ({
        id: w.id,
        woNumber: w.woNumber,
        status: w.status,
        isComplete: w.status === "completed",
      })),
    },
    qc: {
      totalWorkOrders: activeWos.length,
      passedWorkOrders: passedCount,
      failedWorkOrders: failedCount,
      pendingWorkOrders: pendingCount,
      isAllPassed: isQcAllPassed,
      inspections: inspectionsSummary,
    },
  };
}

export async function issueCommercialRelease(
  dbInstance: MySql2Database<typeof schema>,
  staffActor: StaffIdentity,
  input: { orderId: number; idempotencyKey: string; notes?: string },
  materialGate: MaterialGateMode = "block",
  /** Phase 2: admin release before full confirmed payment, with the written reason. */
  override?: { reason: string }
): Promise<{
  id: number;
  doorOrderId: number;
  releasedByStaffUserId: number;
  releasedAt: number;
  idempotencyKey: string;
  acceptedTotalMinor: string;
  paidTotalMinor: string;
  notes: string | null;
  isRetry: boolean;
  releasedBeforeFullPayment?: boolean;
}> {
  // 1. Role verification: sales_coordinator for the normal release; admin alone for the early one.
  if (override) {
    if (!staffActor.roles.includes("admin")) {
      throw new CommercialReleaseError("FORBIDDEN", "الإفراج قبل السداد الكامل من صلاحية الإدارة وحدها");
    }
    if (typeof override.reason !== "string" || override.reason.trim().length < 10) {
      throw new CommercialReleaseError("BAD_REQUEST", "سبب الإفراج قبل السداد مطلوب (10 أحرف على الأقل)");
    }
  } else if (!staffActor.roles.includes("sales_coordinator")) {
    throw new CommercialReleaseError("FORBIDDEN", "إصدار إذن الصرف التجاري مخصص لمنسق المبيعات حصراً");
  }
  const overrideReason = override ? override.reason.trim() : null;

  // 2. Validate canonical UUIDv4 idempotency key
  assertCanonicalUuid(input.idempotencyKey);

  try {
    return await dbInstance.transaction(async (tx) => {
      // 4. Lock door_orders row first with FOR UPDATE
      const [order] = await tx
        .select({
          id: schema.doorOrders.id,
          canonicalNumber: schema.doorOrders.canonicalNumber,
          commercialStatus: schema.doorOrders.commercialStatus,
          materialState: schema.doorOrders.materialState,
          totalDoors: schema.doorOrders.totalDoors,
          acceptedTotalMinor: schema.doorOrders.acceptedTotalMinor,
        })
        .from(schema.doorOrders)
        .where(eq(schema.doorOrders.id, input.orderId))
        .for("update")
        .limit(1);

      if (!order) {
        throw new CommercialReleaseError("NOT_FOUND", "الطلب التجاري غير موجود");
      }

      // Check existing release for this order or key
      const [existingForOrder] = await tx
        .select()
        .from(schema.commercialReleases)
        .where(eq(schema.commercialReleases.doorOrderId, input.orderId))
        .for("update")
        .limit(1);

      const [existingForKey] = await tx
        .select()
        .from(schema.commercialReleases)
        .where(eq(schema.commercialReleases.idempotencyKey, input.idempotencyKey))
        .for("update")
        .limit(1);

      if (existingForOrder) {
        if (existingForOrder.idempotencyKey === input.idempotencyKey) {
          // Idempotent retry: return existing
          return {
            id: existingForOrder.id,
            doorOrderId: existingForOrder.doorOrderId,
            releasedByStaffUserId: existingForOrder.releasedByStaffUserId,
            releasedAt: existingForOrder.releasedAt,
            idempotencyKey: existingForOrder.idempotencyKey,
            acceptedTotalMinor: minorToString(existingForOrder.acceptedTotalMinor),
            paidTotalMinor: minorToString(existingForOrder.paidTotalMinor),
            notes: existingForOrder.notes,
            isRetry: true,
          };
        }
        throw new CommercialReleaseError("CONFLICT", "تم إصدار إذن صرف تجاري لهذا الطلب مسبقاً بمفتاح مختلف");
      }

      if (existingForKey) {
        throw new CommercialReleaseError("CONFLICT", "مفتاح عدم التكرار مستخدم مسبقاً لطلب تجاري آخر");
      }

      // 5. Order validation: approved, canonical number, accepted total > 0
      if (!order.canonicalNumber || order.commercialStatus !== "approved") {
        throw new CommercialReleaseError(
          "CONFLICT",
          "لا يمكن إصدار إذن الصرف التجاري إلا لطلب معتمد تجارياً برقم موحد"
        );
      }
      if (order.materialState !== "released" && materialGate === "block") {
        throw new CommercialReleaseError(
          "CONFLICT",
          `لا يمكن إصدار إذن الصرف التجاري قبل صرف المواد للطلب. ${materialNotReleasedReason(order.materialState)}`
        );
      }
      if (order.acceptedTotalMinor == null) {
        throw new CommercialReleaseError("CONFLICT", "لم يتم تحديد إجمالي تعاقدي مقبول للطلب");
      }
      const accepted = parseExactMinor(order.acceptedTotalMinor);
      if (accepted == null || accepted <= 0n) {
        throw new CommercialReleaseError("CONFLICT", "الإجمالي التعاقدي المقبول للطلب غير صالح أو يساوي صفراً");
      }

      // 7. Lock work orders and verify completion
      const wos = await tx
        .select({
          id: schema.workOrders.id,
          woNumber: schema.workOrders.woNumber,
          status: schema.workOrders.status,
          totalDoors: schema.workOrders.totalDoors,
        })
        .from(schema.workOrders)
        .where(eq(schema.workOrders.orderId, input.orderId))
        .for("update");

      const activeWos = wos.filter((w) => w.status !== "cancelled");
      if (activeWos.length === 0) {
        throw new CommercialReleaseError(
          "CONFLICT",
          "لا يمكن إصدار إذن الصرف: لا توجد أوامر تشغيل مؤهلة (غير ملغاة) للطلب"
        );
      }
      const uncompleted = activeWos.filter((w) => w.status !== "completed");
      if (uncompleted.length > 0) {
        throw new CommercialReleaseError(
          "CONFLICT",
          `لا يمكن إصدار إذن الصرف: يوجد أوامر تشغيل غير مكتملة التصنيع (${uncompleted.map((w) => w.woNumber).join(", ")})`
        );
      }

      // 7b. Door-count integrity: contract == registered order_doors == active work-order doors.
      // door_orders is already locked above, so locking order_doors here keeps the global
      // door_orders -> ... -> order_doors ordering used by order-doors.ts and delivery.ts.
      const registeredDoorRows = await tx
        .select({ id: schema.orderDoors.id })
        .from(schema.orderDoors)
        .where(eq(schema.orderDoors.orderId, input.orderId))
        .for("update");
      const { reasons: doorReasons } = doorCountIntegrity({
        contractTotalDoors: order.totalDoors,
        registeredDoors: registeredDoorRows.length,
        activeWorkOrders: activeWos,
      });
      if (doorReasons.length > 0) {
        throw new CommercialReleaseError(
          "CONFLICT",
          `لا يمكن إصدار إذن الصرف: ${doorReasons.join("؛ ")}`
        );
      }

      // 8. Verify latest final QC inspection for each qualifying work order
      const qualifyingQcIds: number[] = [];
      for (const wo of activeWos) {
        const [latestQc] = await tx
          .select({
            id: schema.qcInspections.id,
            result: schema.qcInspections.result,
          })
          .from(schema.qcInspections)
          .where(
            and(
              eq(schema.qcInspections.qcType, "final"),
              eq(schema.qcInspections.orderSource, "door_order"),
              eq(schema.qcInspections.sourceId, wo.id)
            )
          )
          .orderBy(desc(schema.qcInspections.id))
          .limit(1);

        if (!latestQc) {
          throw new CommercialReleaseError(
            "CONFLICT",
            `أمر التشغيل ${wo.woNumber} لم يخضع للفحص النهائي للجودة`
          );
        }
        if (latestQc.result !== "pass") {
          throw new CommercialReleaseError(
            "CONFLICT",
            `أمر التشغيل ${wo.woNumber} لم يجتز الفحص النهائي للجودة بنجاح (النتيجة: ${qcResultLabelAr(latestQc.result)})`
          );
        }
        qualifyingQcIds.push(latestQc.id);
      }

      // 9. Payment verification: full 100% payment
      const totalPaid = await sumConfirmedPayments(tx, input.orderId);
      if (totalPaid == null) {
        throw new CommercialReleaseError("CONFLICT", "تعذر التحقق من مجموع الدفعات المؤكدة للطلب");
      }
      const releasedBeforeFullPayment = totalPaid < accepted;
      if (releasedBeforeFullPayment && !override) {
        const remaining = accepted - totalPaid;
        throw new CommercialReleaseError(
          "CONFLICT",
          `لم يكتمل سداد كامل المبلغ المستحق (المتبقي: ${formatHalalasAsSar(remaining)})`
        );
      }

      // 10. Insert commercial release
      const now = Date.now();
      const [insertResult] = await tx.insert(schema.commercialReleases).values({
        doorOrderId: input.orderId,
        releasedByStaffUserId: staffActor.userId,
        releasedAt: now,
        idempotencyKey: input.idempotencyKey,
        notes: input.notes?.trim() || null,
        acceptedTotalMinor: accepted,
        paidTotalMinor: totalPaid,
        releasedBeforeFullPayment,
        overrideReason: releasedBeforeFullPayment ? overrideReason : null,
        createdAt: now,
      });

      const releaseId = Number((insertResult as any).insertId) || 0;

      // 11. Insert audit event in same transaction
      await tx.insert(schema.auditEvents).values({
        eventType: "order.commercial_release.issued",
        entityType: "door_order",
        entityId: input.orderId,
        canonicalNumber: order.canonicalNumber,
        actorStaffUserId: staffActor.userId,
        occurredAt: now,
        beforeJson: null,
        afterJson: {
          commercialReleaseId: releaseId,
          idempotencyKey: input.idempotencyKey,
          acceptedTotalMinor: accepted.toString(),
          paidTotalMinor: totalPaid.toString(),
          materialState: order.materialState,
          ...(releasedBeforeFullPayment
            ? {
                releasedBeforeFullPayment: true,
                remainingMinor: (accepted - totalPaid).toString(),
                reason: overrideReason,
              }
            : {}),
          qcInspectionIds: qualifyingQcIds,
          workOrderIds: activeWos.map((w) => w.id),
        },
      });

      return {
        id: releaseId,
        doorOrderId: input.orderId,
        releasedByStaffUserId: staffActor.userId,
        releasedAt: now,
        idempotencyKey: input.idempotencyKey,
        acceptedTotalMinor: minorToString(accepted),
        paidTotalMinor: minorToString(totalPaid),
        notes: input.notes?.trim() || null,
        isRetry: false,
        releasedBeforeFullPayment,
      };
    });
  } catch (error) {
    if (error instanceof CommercialReleaseError) throw error;
    const dbConflict = conflictFromCommercialDatabaseError(error);
    if (dbConflict) throw dbConflict;
    throw error;
  }
}

export async function readCommercialReleaseQueue(
  reader: any,
  input?: {
    search?: string;
    filter?: "all" | "eligible" | "released" | "ineligible";
  },
  materialGate: MaterialGateMode = "block"
) {
  const searchQuery = input?.search?.trim() || "";
  const filter = input?.filter ?? "all";

  const orders = await reader
    .select({
      id: schema.doorOrders.id,
      canonicalNumber: schema.doorOrders.canonicalNumber,
      customerName: schema.doorOrders.customerName,
      customerPhone: schema.doorOrders.customerPhone,
      productName: schema.doorOrders.productName,
      totalDoors: schema.doorOrders.totalDoors,
      commercialStatus: schema.doorOrders.commercialStatus,
      acceptedTotalMinor: schema.doorOrders.acceptedTotalMinor,
      createdAt: schema.doorOrders.createdAt,
    })
    .from(schema.doorOrders)
    .where(
      and(
        isNotNull(schema.doorOrders.canonicalNumber),
        ne(schema.doorOrders.commercialStatus, "cancelled"),
        ne(schema.doorOrders.commercialStatus, "rejected")
      )
    )
    .orderBy(desc(schema.doorOrders.createdAt));

  const results = [];
  for (const o of orders) {
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const matchCanonical = o.canonicalNumber?.toLowerCase().includes(q);
      const matchCustomer = o.customerName?.toLowerCase().includes(q);
      const matchPhone = o.customerPhone?.toLowerCase().includes(q);
      if (!matchCanonical && !matchCustomer && !matchPhone) continue;
    }

    const elig = await readCommercialReleaseEligibility(reader, o.id, materialGate);

    if (filter === "eligible" && (!elig.canIssue || elig.alreadyReleased)) continue;
    if (filter === "released" && !elig.alreadyReleased) continue;
    if (filter === "ineligible" && (elig.canIssue || elig.alreadyReleased)) continue;

    results.push({
      id: o.id,
      canonicalNumber: o.canonicalNumber,
      customerName: o.customerName,
      customerPhone: o.customerPhone,
      productName: o.productName,
      totalDoors: o.totalDoors ?? 1,
      commercialStatus: o.commercialStatus,
      acceptedTotalMinor: elig.financials.acceptedTotalMinor,
      totalPaidMinor: elig.financials.totalPaidMinor,
      remainingMinor: elig.financials.remainingMinor,
      fullyPaid: elig.financials.fullyPaid,
      alreadyReleased: elig.alreadyReleased,
      releasedAt: elig.releasedAt,
      releasedByStaffUserId: elig.releasedByStaffUserId,
      canIssue: elig.canIssue,
      ineligibilityReasons: elig.ineligibilityReasons,
      warnings: elig.warnings,
      production: elig.production,
      qc: elig.qc,
      createdAt: Number(o.createdAt),
    });
  }

  return results;
}
