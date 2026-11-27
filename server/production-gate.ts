import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
import type { MySql2Database } from "drizzle-orm/mysql2";
import { materialStateLabelAr } from "../shared/status-labels.js";
import { schema } from "./db.js";

/**
 * Unified production execution gate (P0 phase 2).
 *
 * Every production write (start task, complete task, final QC) must pass through
 * `lockProductionContext` inside its transaction. The gate:
 *   1. Reads work_orders.orderId WITHOUT a lock, only to learn which order to lock.
 *   2. Locks door_orders FOR UPDATE, then work_orders FOR UPDATE (always in that order,
 *      matching commercial-release.ts, delivery.ts and order-doors.ts).
 *   3. Re-verifies that the locked work order still points at the locked order.
 *   4. Evaluates the pure policy in `evaluateProductionExecution`.
 *
 * Policy:
 *   - cancelled / on_hold work orders never execute.
 *   - cancelled or rejected orders never execute, including legacy rows whose
 *     commercialStatus is NULL but whose legacy status is "cancelled".
 *   - commercial orders (commercialStatus != NULL) need commercialStatus === "approved"
 *     AND materialState === "released".
 *   - legacy orders (commercialStatus === NULL) may continue existing, non-cancelled,
 *     non-held work orders. This gate does not create work orders.
 */

export type ProductionGateTx = Pick<MySql2Database<typeof schema>, "select">;

export type ProductionOrderFacts = {
  status: string | null;
  commercialStatus: string | null;
  materialState: string | null;
};

export type ProductionWorkOrderFacts = {
  status: string;
};

export type ProductionExecutionBlock = {
  code: "CONFLICT" | "PRECONDITION_FAILED";
  message: string;
};

export type ProductionExecutionDecision =
  | {
      ok: true;
      mode: "commercial" | "legacy";
      /** True when a commercial order executes while its materials are not yet released (warn/off). */
      materialsPending: boolean;
    }
  | ({ ok: false } & ProductionExecutionBlock);

/**
 * productionMaterialGate from factory settings. block is the pre-phase-2 rule and the default for
 * every caller that does not pass the setting, so a forgotten argument fails closed.
 */
export type MaterialGateMode = "block" | "warn" | "off";

export const MATERIALS_NOT_RELEASED_BADGE = "المواد لم تُصرف بعد";
export const TASK_STARTED_BEFORE_MATERIAL_RELEASE_EVENT = "work_order.task.started_before_material_release";
export const TASK_COMPLETED_BEFORE_MATERIAL_RELEASE_EVENT = "work_order.task.completed_before_material_release";

export const PRODUCTION_BLOCK_MESSAGES = {
  workOrderCancelled: "أمر التشغيل ملغى",
  workOrderOnHold: "أمر التشغيل موقوف ولا يمكن تنفيذه",
  orderMissing: "الطلب التجاري المرتبط بأمر التشغيل غير موجود",
  orderCancelled: "الطلب المرتبط بأمر التشغيل ملغى",
  orderRejected: "الطلب المرتبط بأمر التشغيل مرفوض",
  orderNotApproved: "الطلب التجاري المرتبط لم يُعتمد بعد",
  materialsNotReleased: "لم يتم صرف المواد للطلب بعد",
  linkChanged: "تغير ارتباط أمر التشغيل بالطلب أثناء المعالجة، أعد المحاولة",
} as const;

function materialsNotReleasedMessage(materialState: string | null): string {
  return `${PRODUCTION_BLOCK_MESSAGES.materialsNotReleased} (حالة المواد: ${materialStateLabelAr(materialState)})`;
}

/** Pure policy. No I/O; shared by the write gate and the read-only queues. */
export function evaluateProductionExecution(
  workOrder: ProductionWorkOrderFacts,
  order: ProductionOrderFacts | null,
  materialGate: MaterialGateMode = "block"
): ProductionExecutionDecision {
  if (workOrder.status === "cancelled") {
    return { ok: false, code: "CONFLICT", message: PRODUCTION_BLOCK_MESSAGES.workOrderCancelled };
  }
  if (workOrder.status === "on_hold") {
    return { ok: false, code: "CONFLICT", message: PRODUCTION_BLOCK_MESSAGES.workOrderOnHold };
  }
  if (!order) {
    return { ok: false, code: "CONFLICT", message: PRODUCTION_BLOCK_MESSAGES.orderMissing };
  }
  if (order.status === "cancelled" || order.commercialStatus === "cancelled") {
    return { ok: false, code: "CONFLICT", message: PRODUCTION_BLOCK_MESSAGES.orderCancelled };
  }
  if (order.commercialStatus === "rejected") {
    return { ok: false, code: "CONFLICT", message: PRODUCTION_BLOCK_MESSAGES.orderRejected };
  }
  if (order.commercialStatus === null) {
    return { ok: true, mode: "legacy", materialsPending: false };
  }
  // Admin approval before manufacturing is one of the two hard gates. No setting waives it.
  if (order.commercialStatus !== "approved") {
    return { ok: false, code: "PRECONDITION_FAILED", message: PRODUCTION_BLOCK_MESSAGES.orderNotApproved };
  }
  if (order.materialState !== "released") {
    if (materialGate === "block") {
      return {
        ok: false,
        code: "PRECONDITION_FAILED",
        message: materialsNotReleasedMessage(order.materialState),
      };
    }
    return { ok: true, mode: "commercial", materialsPending: true };
  }
  return { ok: true, mode: "commercial", materialsPending: false };
}

export type LockedWorkOrder = typeof schema.workOrders.$inferSelect;
export type LockedOrderFacts = ProductionOrderFacts & { id: number; canonicalNumber?: string | null };

export type ProductionContext = {
  workOrder: LockedWorkOrder;
  order: LockedOrderFacts;
  mode: "commercial" | "legacy";
  materialsPending: boolean;
};

/**
 * Locks door_orders then work_orders and returns the verified context, or throws
 * a TRPCError. Must run inside a transaction. Performs no writes.
 */
export async function lockProductionContext(
  tx: ProductionGateTx,
  workOrderId: number,
  materialGate: MaterialGateMode = "block"
): Promise<ProductionContext> {
  // 1. Unlocked peek: only to discover which order to lock first.
  const [peek] = await tx
    .select({ orderId: schema.workOrders.orderId })
    .from(schema.workOrders)
    .where(eq(schema.workOrders.id, workOrderId))
    .limit(1);
  if (!peek) {
    throw new TRPCError({ code: "NOT_FOUND", message: "أمر التشغيل غير موجود" });
  }

  // 2. Lock order matters: door_orders BEFORE work_orders.
  const [order] = await tx
    .select({
      id: schema.doorOrders.id,
      canonicalNumber: schema.doorOrders.canonicalNumber,
      status: schema.doorOrders.status,
      commercialStatus: schema.doorOrders.commercialStatus,
      materialState: schema.doorOrders.materialState,
    })
    .from(schema.doorOrders)
    .where(eq(schema.doorOrders.id, peek.orderId))
    .for("update")
    .limit(1);

  const [workOrder] = await tx
    .select()
    .from(schema.workOrders)
    .where(eq(schema.workOrders.id, workOrderId))
    .for("update")
    .limit(1);
  if (!workOrder) {
    throw new TRPCError({ code: "NOT_FOUND", message: "أمر التشغيل غير موجود" });
  }

  // 3. The unlocked peek may be stale: re-verify the link under both locks.
  if (workOrder.orderId !== peek.orderId) {
    throw new TRPCError({ code: "CONFLICT", message: PRODUCTION_BLOCK_MESSAGES.linkChanged });
  }

  // 4. Policy.
  const decision = evaluateProductionExecution(workOrder, order ?? null, materialGate);
  if (!decision.ok) {
    throw new TRPCError({ code: decision.code, message: decision.message });
  }
  return {
    workOrder,
    order: order as LockedOrderFacts,
    mode: decision.mode,
    materialsPending: decision.materialsPending,
  };
}

export type MutationContext = {
  workOrder: LockedWorkOrder;
  order: LockedOrderFacts & { canonicalNumber: string | null };
  /** The commercial release row when `commercialRelease` was requested, otherwise null. */
  commercialRelease: { id: number } | null;
};

/**
 * Lock helper for work-order administration (cancel) that must not apply the execution policy.
 * The order is fixed inside this helper and cannot be changed by the caller:
 *   work_orders (peek, no lock) -> door_orders FOR UPDATE
 *   -> commercial_releases FOR UPDATE (when requested) -> work_orders FOR UPDATE -> link re-check.
 * It never locks work_orders before commercial_releases, matching issueCommercialRelease.
 */
export async function lockWorkOrderForMutation(
  tx: ProductionGateTx,
  workOrderId: number,
  options: { commercialRelease: boolean }
): Promise<MutationContext> {
  const [peek] = await tx
    .select({ orderId: schema.workOrders.orderId })
    .from(schema.workOrders)
    .where(eq(schema.workOrders.id, workOrderId))
    .limit(1);
  if (!peek) {
    throw new TRPCError({ code: "NOT_FOUND", message: "أمر التشغيل غير موجود" });
  }

  const [order] = await tx
    .select({
      id: schema.doorOrders.id,
      canonicalNumber: schema.doorOrders.canonicalNumber,
      status: schema.doorOrders.status,
      commercialStatus: schema.doorOrders.commercialStatus,
      materialState: schema.doorOrders.materialState,
    })
    .from(schema.doorOrders)
    .where(eq(schema.doorOrders.id, peek.orderId))
    .for("update")
    .limit(1);
  if (!order) {
    throw new TRPCError({ code: "CONFLICT", message: PRODUCTION_BLOCK_MESSAGES.orderMissing });
  }

  let commercialRelease: { id: number } | null = null;
  if (options.commercialRelease) {
    const [release] = await tx
      .select({ id: schema.commercialReleases.id })
      .from(schema.commercialReleases)
      .where(eq(schema.commercialReleases.doorOrderId, order.id))
      .for("update")
      .limit(1);
    commercialRelease = release ?? null;
  }

  const [workOrder] = await tx
    .select()
    .from(schema.workOrders)
    .where(eq(schema.workOrders.id, workOrderId))
    .for("update")
    .limit(1);
  if (!workOrder) {
    throw new TRPCError({ code: "NOT_FOUND", message: "أمر التشغيل غير موجود" });
  }
  if (workOrder.orderId !== peek.orderId) {
    throw new TRPCError({ code: "CONFLICT", message: PRODUCTION_BLOCK_MESSAGES.linkChanged });
  }
  return { workOrder, order, commercialRelease };
}

// ── Task quantities ────────────────────────────────────────────────────

export type QuantityTask = {
  deptId?: unknown;
  quantity?: unknown;
  unit?: unknown;
  completedQty?: unknown;
};

const DOOR_COUNT_UNITS = new Set(["باب", "طقم"]);

/**
 * Production stages. Mirrors mapDeptToTeam in workOrders.router.ts (kept as a local copy
 * because that module imports this one; production-gate.test.ts asserts the two agree).
 * Work orders created by the wizard always carry the five modern teams; work orders
 * created before the five-team model carry four legacy ids and no cutting stage.
 */
export const STAGE_OF_DEPT: Readonly<Record<string, string>> = {
  laminating: "laminating",
  cutting: "cutting",
  auto_line: "auto_line",
  frame_architrave: "frame_architrave",
  packing: "packing",
  door_line: "laminating",
  frame_line: "frame_architrave",
  accessories: "auto_line",
  qc: "packing",
};

const LEGACY_DEPT_IDS: ReadonlySet<string> = new Set(["door_line", "frame_line", "accessories", "qc"]);
const MODERN_REQUIRED_STAGES = ["laminating", "cutting", "auto_line", "frame_architrave", "packing"] as const;
const LEGACY_REQUIRED_STAGES = ["laminating", "auto_line", "frame_architrave", "packing"] as const;

export type RequiredQuantity =
  | { ok: true; required: number }
  | { ok: false; reason: string };

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

/**
 * Required quantity for a task.
 *  - Door-count tasks (unit "باب" / "طقم" or no unit) are anchored to workOrder.totalDoors:
 *    a present task.quantity must be a positive integer EQUAL to totalDoors. A lower or
 *    higher value is refused, never trusted, because the wizard lets the quantity be
 *    edited and `workOrders.create` does not validate deptTasks (phase 3 dependency).
 *    Absent quantity falls back to totalDoors.
 *  - A known production stage carrying any other unit is refused.
 *  - An unknown department with a foreign unit has no door-count anchor, so it needs its
 *    own positive integer quantity.
 */
export function requiredTaskQuantity(
  task: QuantityTask,
  workOrder: { totalDoors: unknown }
): RequiredQuantity {
  const present = task.quantity !== undefined && task.quantity !== null;
  const unitIsDoorCount =
    task.unit === undefined ||
    task.unit === null ||
    task.unit === "" ||
    (typeof task.unit === "string" && DOOR_COUNT_UNITS.has(task.unit));

  if (!unitIsDoorCount) {
    if (typeof task.deptId === "string" && task.deptId in STAGE_OF_DEPT) {
      return { ok: false, reason: "وحدة قياس المهمة غير معتمدة لهذه المرحلة (يلزم باب أو طقم)" };
    }
    return isPositiveInteger(task.quantity)
      ? { ok: true, required: task.quantity }
      : { ok: false, reason: "كمية المهمة المطلوبة غير صالحة (يجب أن تكون عدداً صحيحاً موجباً)" };
  }

  if (!isPositiveInteger(workOrder.totalDoors)) {
    return { ok: false, reason: "عدد الأبواب في أمر التشغيل غير صالح" };
  }
  if (!present) return { ok: true, required: workOrder.totalDoors };
  if (!isPositiveInteger(task.quantity)) {
    return { ok: false, reason: "كمية المهمة المطلوبة غير صالحة (يجب أن تكون عدداً صحيحاً موجباً)" };
  }
  if (task.quantity !== workOrder.totalDoors) {
    return {
      ok: false,
      reason: `كمية المهمة (${task.quantity}) لا تطابق عدد أبواب أمر التشغيل (${workOrder.totalDoors}) ويلزم تصحيح بيانات أمر التشغيل`,
    };
  }
  return { ok: true, required: task.quantity };
}

/**
 * Structural checks on the task list: no duplicated task id, no two tasks for the same
 * stage, and every stage the production cycle requires is present. The four-stage shape
 * (no cutting) is accepted only when `allowLegacyShape` is true, i.e. the order is a
 * legacy one (commercialStatus NULL) AND the work order is made only of the legacy ids
 * (door_line, frame_line, accessories, qc). Every other case needs all five stages.
 */
export function taskStructureBlockers(
  tasks: ReadonlyArray<{ deptId: unknown }>,
  options: { allowLegacyShape: boolean }
): string[] {
  const blockers: string[] = [];
  const seenIds = new Set<string>();
  const idsByStage = new Map<string, Set<string>>();
  for (const task of tasks) {
    const id = typeof task.deptId === "string" ? task.deptId : "";
    if (seenIds.has(id)) blockers.push(`المهمة ${id || "(بدون معرف)"} مكررة في أمر التشغيل`);
    seenIds.add(id);
    const stage = STAGE_OF_DEPT[id];
    if (stage) idsByStage.set(stage, (idsByStage.get(stage) ?? new Set<string>()).add(id));
  }
  // e.g. "packing" together with "qc", or "laminating" together with "door_line".
  for (const [stage, ids] of idsByStage) {
    if (ids.size > 1) blockers.push(`مرحلة ${stage} معرّفة بأكثر من مهمة (${[...ids].join("، ")})`);
  }
  const legacyOnly =
    options.allowLegacyShape &&
    tasks.length > 0 &&
    tasks.every((t) => typeof t.deptId === "string" && LEGACY_DEPT_IDS.has(t.deptId));
  const required = legacyOnly ? LEGACY_REQUIRED_STAGES : MODERN_REQUIRED_STAGES;
  for (const stage of required) {
    if (!idsByStage.has(stage)) {
      blockers.push(
        stage === "packing"
          ? "مهمة التغليف مفقودة من أمر التشغيل"
          : `مرحلة ${stage} المطلوبة مفقودة من أمر التشغيل`
      );
    }
  }
  return blockers;
}

// ── Final inspection readiness ─────────────────────────────────────────

export type ReadinessTask = QuantityTask & { deptId: string; status: string };

/**
 * Final-QC readiness reasons (empty = ready). Pure and shared by deskQueue and
 * recordFinalInspection. Requires the work order to be `completed`, the required stages
 * (including packing/qc) to exist exactly once, and every task to be `completed` with
 * completedQty EXACTLY equal to its required quantity. Reaching packing in_progress or
 * 75% progress is NOT readiness.
 */
export function finalInspectionBlockers(
  workOrder: { status: string; totalDoors: unknown; deptTasks: unknown },
  order: ProductionOrderFacts | null,
  materialGate: MaterialGateMode = "block"
): string[] {
  const decision = evaluateProductionExecution(workOrder, order, materialGate);
  if (!decision.ok) return [decision.message];

  const blockers: string[] = [];
  if (workOrder.status !== "completed") {
    blockers.push("حالة أمر التشغيل ليست مكتملة");
  }
  const tasks = Array.isArray(workOrder.deptTasks) ? (workOrder.deptTasks as ReadinessTask[]) : [];
  if (tasks.length === 0) {
    blockers.push("لا توجد مهام إنتاج مسجلة في أمر التشغيل");
    return blockers;
  }
  // Guards against deleted or duplicated tasks: a work order cannot reach QC by
  // having its packing (or any required stage) removed from deptTasks.
  blockers.push(...taskStructureBlockers(tasks, { allowLegacyShape: order?.commercialStatus === null }));
  for (const task of tasks) {
    if (task.status !== "completed") {
      blockers.push(`المهمة ${task.deptId} لم تكتمل بعد`);
      continue;
    }
    const required = requiredTaskQuantity(task, workOrder);
    if (!required.ok) {
      blockers.push(`المهمة ${task.deptId}: ${required.reason}`);
      continue;
    }
    const done = task.completedQty;
    if (typeof done !== "number" || !Number.isInteger(done) || done !== required.required) {
      blockers.push(
        `المهمة ${task.deptId}: الكمية المنجزة (${typeof done === "number" ? done : "غير مسجلة"}) لا تطابق المطلوب (${required.required})`
      );
    }
  }
  return blockers;
}
