import { TRPCError } from "@trpc/server";
import { and, eq } from "drizzle-orm";
import type { MySql2Database } from "drizzle-orm/mysql2";
import * as schema from "../drizzle/schema.js";
import { lockWorkOrderForMutation } from "./production-gate.js";

export const WORK_ORDER_CANCELLED_EVENT = "work_order.cancelled";

type CancelTx = Pick<MySql2Database<typeof schema>, "select" | "update" | "insert">;

export type CancelWorkOrderResult = {
  applied: boolean;
  id: number;
  woNumber: string;
  status: "cancelled";
};

/**
 * Cancels a work order inside the caller's transaction.
 * Lock order: door_orders -> commercial_releases -> work_orders (see lockWorkOrderForMutation).
 * Refused after material release, a commercial release or any delivery, and also once production
 * started (work order or task in progress/completed, completed quantity, final QC inspection).
 * No material is reversed.
 * Repeating the call on a cancelled work order is a no-op (applied:false) and writes nothing.
 * `actor` comes from the authenticated staff session, never from the client.
 */
export async function cancelWorkOrder(
  tx: CancelTx,
  input: { workOrderId: number; reason: string },
  actor: { userId: number; name: string },
  now = Date.now()
): Promise<CancelWorkOrderResult> {
  if (!Number.isInteger(actor.userId) || actor.userId <= 0) {
    throw new TRPCError({ code: "CONFLICT", message: "هوية الموظف غير صالحة" });
  }
  const reason = input.reason.trim();
  if (reason === "") {
    throw new TRPCError({ code: "BAD_REQUEST", message: "سبب الإلغاء مطلوب" });
  }

  const { workOrder, order, commercialRelease } = await lockWorkOrderForMutation(tx, input.workOrderId, {
    commercialRelease: true,
  });

  if (workOrder.status === "cancelled") {
    return { applied: false, id: workOrder.id, woNumber: workOrder.woNumber, status: "cancelled" };
  }

  if (commercialRelease) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "لا يمكن إلغاء أمر التشغيل بعد إصدار إذن الصرف التجاري للطلب",
    });
  }
  if (order.materialState === "released") {
    throw new TRPCError({
      code: "CONFLICT",
      message: "لا يمكن إلغاء أمر التشغيل بعد صرف المواد للطلب",
    });
  }

  // Read-only checks. Every writer of these tables locks door_orders first, so this read is
  // consistent with the lock already held and adds no new lock ordering.
  const [materialRelease] = await tx
    .select({ id: schema.materialReleases.id })
    .from(schema.materialReleases)
    .where(eq(schema.materialReleases.doorOrderId, order.id))
    .limit(1);
  if (materialRelease) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "لا يمكن إلغاء أمر التشغيل لطلب سُجّل له صرف مواد",
    });
  }
  const [delivery] = await tx
    .select({ id: schema.deliveries.id })
    .from(schema.deliveries)
    .where(eq(schema.deliveries.doorOrderId, order.id))
    .limit(1);
  if (delivery) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "لا يمكن إلغاء أمر التشغيل لطلب سُجّل له تسليم",
    });
  }

  // Production that actually happened can never be cancelled, even when no material release was
  // formally recorded (historical orders with commercialStatus NULL never have one).
  const tasks = Array.isArray(workOrder.deptTasks)
    ? (workOrder.deptTasks as Array<{ status?: unknown; completedQty?: unknown }>)
    : [];
  const productionStarted =
    workOrder.status === "in_progress" ||
    workOrder.status === "completed" ||
    (typeof workOrder.progressPercent === "number" && workOrder.progressPercent > 0) ||
    tasks.some(
      (task) =>
        task.status === "in_progress" ||
        task.status === "completed" ||
        (typeof task.completedQty === "number" && task.completedQty > 0)
    );
  if (productionStarted) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "لا يمكن إلغاء أمر تشغيل بدأ إنتاجه أو سُجّل له إنجاز فعلي",
    });
  }
  const [finalInspection] = await tx
    .select({ id: schema.qcInspections.id })
    .from(schema.qcInspections)
    .where(
      and(
        eq(schema.qcInspections.sourceId, workOrder.id),
        eq(schema.qcInspections.orderSource, "door_order"),
        eq(schema.qcInspections.qcType, "final")
      )
    )
    .limit(1);
  if (finalInspection) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "لا يمكن إلغاء أمر تشغيل سُجّل له فحص جودة نهائي",
    });
  }

  const cancelledBy = actor.name.trim().slice(0, 255) || `staff:${actor.userId}`;
  await tx
    .update(schema.workOrders)
    .set({
      status: "cancelled",
      cancelReason: reason,
      cancelledBy,
      cancelledAt: now,
      updatedAt: now,
    })
    .where(eq(schema.workOrders.id, workOrder.id));

  await tx.insert(schema.auditEvents).values({
    eventType: WORK_ORDER_CANCELLED_EVENT,
    entityType: "work_order",
    entityId: workOrder.id,
    canonicalNumber: order.canonicalNumber,
    actorStaffUserId: actor.userId,
    occurredAt: now,
    beforeJson: { status: workOrder.status, orderId: workOrder.orderId, woNumber: workOrder.woNumber },
    afterJson: { status: "cancelled", reason, cancelledBy },
  });

  return { applied: true, id: workOrder.id, woNumber: workOrder.woNumber, status: "cancelled" };
}
