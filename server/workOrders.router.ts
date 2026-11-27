import { TRPCError } from "@trpc/server";
import { z } from "zod/v4";
import { db, schema } from "./db.js";
import { eq, desc, ne, inArray } from "drizzle-orm";
import { router, adminProcedure, requireAnyStaffRole } from "./trpc.js";
import { OrderDoorDomainError } from "./order-doors.js";
import {
  evaluateProductionExecution,
  lockProductionContext,
  MATERIALS_NOT_RELEASED_BADGE,
  requiredTaskQuantity,
  TASK_COMPLETED_BEFORE_MATERIAL_RELEASE_EVENT,
  TASK_STARTED_BEFORE_MATERIAL_RELEASE_EVENT,
  type ProductionContext,
} from "./production-gate.js";
import {
  createWorkOrder,
  isDuplicateKeyError,
  isUnlinkedOrderInsertError,
  readCreationPreview,
  refusalError,
} from "./work-order-create.js";
import { cancelWorkOrder } from "./work-order-cancel.js";
import { frameArchitraveMeasures, isIsoDate } from "./work-order-spec.js";
import { getFactorySettings } from "./factory-settings.js";
import { evaluateTeamSequence, type SequenceAction } from "../shared/team-sequence.js";
import type { TeamSequence } from "../shared/factory-settings.js";
import {
  CONFIRMED_DIRECTIONS,
  CONFIRMED_EDGE_TYPES,
  CONFIRMED_FRAME_TYPES,
  MAX_FRAME_COLOR_LENGTH,
} from "../shared/manufacture-confirmations.js";

// The link-eligibility helpers moved next to the creation logic; the old import path keeps working.
export {
  isUnlinkedOrderInsertError,
  workOrderLinkRefusal,
  type WorkOrderLinkRefusal,
} from "./work-order-create.js";

/** Work-order administration is for individual staff sessions only (never the legacy admin cookie). */
const WORK_ORDER_ADMIN_ROLES = ["admin", "production_manager"] as const;

export type TaskJson = {
  deptId: string;
  quantity?: number;
  unit?: string;
  specs?: string;
  assignedTo?: string;
  startDate?: string;
  dueDate?: string;
  status: "draft" | "issued" | "in_progress" | "completed" | "on_hold" | "cancelled";
  completedQty?: number;
  notes?: string;
  /** Epoch millis recorded when the team completes the task. Absent on older tasks. */
  completedAt?: number;
  /** Epoch millis recorded when the team starts the task. Absent on older tasks. */
  startedAt?: number;
  /** True when the task was started or completed while the order's materials were not yet released. */
  startedBeforeMaterialRelease?: boolean;
};

export function mapDeptToTeam(deptId: string): string {
  switch (deptId) {
    case "laminating":
      return "laminating";
    case "cutting":
      return "cutting";
    case "auto_line":
      return "auto_line";
    case "frame_architrave":
    case "frame_line":
      return "frame_architrave";
    case "packing":
    case "qc":
      return "packing";
    case "door_line":
      return "laminating";
    case "accessories":
      return "auto_line";
    default:
      return deptId;
  }
}

export function mayPerformTeamAction(staffRoles: readonly string[], targetDeptId: string): boolean {
  if (staffRoles.includes("admin") || staffRoles.includes("production_manager")) {
    return true;
  }
  if (staffRoles.includes(targetDeptId)) {
    return true;
  }
  const mapped = mapDeptToTeam(targetDeptId);
  if (staffRoles.includes(mapped)) {
    return true;
  }
  if (
    targetDeptId === "door_line" &&
    (staffRoles.includes("laminating") || staffRoles.includes("cutting") || staffRoles.includes("auto_line"))
  ) {
    return true;
  }
  if (targetDeptId === "accessories" && (staffRoles.includes("auto_line") || staffRoles.includes("frame_architrave"))) {
    return true;
  }
  if (targetDeptId === "qc" && (staffRoles.includes("packing") || staffRoles.includes("production_manager"))) {
    return true;
  }
  return false;
}

export function evaluatePredecessors(
  targetDeptId: string,
  tasks: Array<{ deptId: string; status: string }>
): { ok: boolean; reason?: string } {
  const mappedTeam = mapDeptToTeam(targetDeptId);

  const getStatus = (teamId: string) =>
    tasks.find((t) => t.deptId === teamId || mapDeptToTeam(t.deptId) === teamId)?.status;

  if (mappedTeam === "cutting") {
    const lamStatus = getStatus("laminating");
    if (lamStatus && lamStatus !== "completed") {
      return {
        ok: false,
        reason: "لا يمكن بدء أو إتمام مرحلة القص قبل اكتمال مرحلة التلبيس",
      };
    }
  }

  if (mappedTeam === "auto_line") {
    const cutStatus = getStatus("cutting");
    if (cutStatus && cutStatus !== "completed") {
      return {
        ok: false,
        reason: "لا يمكن بدء أو إتمام الخط الآلي قبل اكتمال مرحلة القص",
      };
    }
  }

  if (mappedTeam === "frame_architrave") {
    return { ok: true };
  }

  if (mappedTeam === "packing") {
    const autoStatus = getStatus("auto_line");
    const frameStatus = getStatus("frame_architrave");

    const autoMissingOrDone = !autoStatus || autoStatus === "completed";
    const frameMissingOrDone = !frameStatus || frameStatus === "completed";

    if (!autoMissingOrDone && !frameMissingOrDone) {
      return {
        ok: false,
        reason: "لا يمكن بدء أو إتمام التغليف قبل اكتمال مساري الخط الآلي والحلق والبرواز",
      };
    }
    if (!autoMissingOrDone) {
      return {
        ok: false,
        reason: "لا يمكن بدء أو إتمام التغليف قبل اكتمال مسار الخط الآلي",
      };
    }
    if (!frameMissingOrDone) {
      return {
        ok: false,
        reason: "لا يمكن بدء أو إتمام التغليف قبل اكتمال مسار الحلق والبرواز",
      };
    }
  }

  return { ok: true };
}

/**
 * Sequence check for one team action under the configured mode. strict keeps the exact
 * pre-phase-2 rule and messages (evaluatePredecessors); flexible and free use the shared rule.
 */
export function evaluateSequenceForAction(
  targetDeptId: string,
  tasks: Array<{ deptId: string; status: string }>,
  action: SequenceAction,
  mode: TeamSequence
): { ok: boolean; reason?: string } {
  if (mode === "strict") return evaluatePredecessors(targetDeptId, tasks);
  const decision = evaluateTeamSequence(targetDeptId, tasks, action, mode);
  return decision.ok ? { ok: true } : { ok: false, reason: decision.reason };
}

/**
 * Audit row for a team action taken while the order's materials are not yet released
 * (productionMaterialGate = warn). Written in the same transaction as the task update.
 */
async function auditTaskBeforeMaterialRelease(
  tx: { insert: typeof db.insert },
  context: ProductionContext,
  deptId: string,
  action: "start" | "complete",
  actorStaffUserId: number,
  now: number
): Promise<void> {
  await tx.insert(schema.auditEvents).values({
    eventType:
      action === "start" ? TASK_STARTED_BEFORE_MATERIAL_RELEASE_EVENT : TASK_COMPLETED_BEFORE_MATERIAL_RELEASE_EVENT,
    entityType: "work_order",
    entityId: context.workOrder.id,
    canonicalNumber: context.order.canonicalNumber ?? null,
    actorStaffUserId,
    occurredAt: now,
    beforeJson: { materialState: context.order.materialState },
    afterJson: {
      woNumber: context.workOrder.woNumber,
      deptId,
      startedBeforeMaterialRelease: true,
      materialState: context.order.materialState,
    },
  });
}

export const DEMO_WORK_ORDER_SEED_DISABLED =
  "بذر أوامر التشغيل متوقف. لا يوجد طلب تجريبي يمكن التحقق منه دون استخدام طلبات العملاء";

function readOpeningType(selections: unknown): string | null {
  let value = selections;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  for (const key of ["opening_type", "openingType", "door_opening"]) {
    const raw = record[key];
    if (typeof raw === "string" && raw.trim()) return raw.trim();
  }
  return null;
}

const woPriorityEnum = z.enum(["normal", "urgent", "vip"]);
const isoDate = z.string().refine(isIsoDate, "التاريخ يجب أن يكون بصيغة YYYY-MM-DD صحيحة");

export const workOrdersRouter = router({
  // ── جلب كل أوامر التشغيل (جلسة موظف admin أو production_manager) ─────
  list: requireAnyStaffRole(WORK_ORDER_ADMIN_ROLES).query(async () => {
    return db.query.workOrders.findMany({
      orderBy: [desc(schema.workOrders.createdAt)],
    });
  }),

  // ── إنشاء أمر تشغيل جديد ────────────────────────────────
  // معاينة للقراءة فقط (بلا أقفال) لمعالج الإنشاء: المتبقي، المواصفات المشتقة، وهل التأكيدات مطلوبة.
  // القرار النهائي دائماً داخل create تحت الأقفال.
  creationPreview: requireAnyStaffRole(WORK_ORDER_ADMIN_ROLES)
    .input(z.object({ orderId: z.number().int().positive() }).strict())
    .query(async ({ input }) => readCreationPreview(db, input.orderId)),

  // الخادم يملك: الحالة، التقدم، المهام، الكميات، المواصفات، القيمة، الرقم. العميل يرسل
  // الطلب والتواريخ والأولوية والمشرف والملاحظات وتأكيدات التصنيع فقط (.strict()).
  // لا يوجد مساران لتعديل التقدم أو الحالة: التقدم والإكمال من إجراءات أرضية المصنع فقط.
  create: requireAnyStaffRole(WORK_ORDER_ADMIN_ROLES)
    .input(
      z
        .object({
          orderId: z.number().int().positive(),
          quantity: z.number().int().positive().optional(),
          startDate: isoDate,
          dueDate: isoDate,
          priority: woPriorityEnum,
          supervisorName: z.string().trim().max(255).default(""),
          notes: z.string().trim().max(2000).optional(),
          manufactureConfirmations: z
            .array(
              z
                .object({
                  quantity: z.number().int().positive(),
                  direction: z.enum(CONFIRMED_DIRECTIONS),
                  frameType: z.enum(CONFIRMED_FRAME_TYPES),
                  edgeType: z.enum(CONFIRMED_EDGE_TYPES),
                  frameColor: z.string().trim().min(1).max(MAX_FRAME_COLOR_LENGTH),
                })
                .strict()
            )
            .min(1)
            .max(200)
            .optional(),
        })
        .strict()
        .refine((value) => value.dueDate >= value.startDate, {
          message: "تاريخ التسليم يجب ألا يسبق تاريخ البدء",
          path: ["dueDate"],
        })
    )
    .mutation(async ({ input, ctx }) => {
      try {
        const created = await db.transaction((tx) =>
          createWorkOrder(tx, input, { userId: ctx.staff.userId })
        );
        return {
          success: true,
          id: created.id,
          woNumber: created.woNumber,
          totalDoors: created.totalDoors,
          orderDoors: created.orderDoors,
        };
      } catch (error) {
        if (error instanceof TRPCError) throw error;
        if (error instanceof OrderDoorDomainError) {
          throw new TRPCError({ code: error.code, message: error.message });
        }
        if (isDuplicateKeyError(error)) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "تعارض في رقم أمر التشغيل أو هوية باب مسجلة؛ أعد المحاولة",
          });
        }
        if (isUnlinkedOrderInsertError(error)) throw refusalError("missing");
        throw error;
      }
    }),

  // ── طابور أرضية المصنع (الفرق الخمسة) ─────────────────────────
  floorQueue: requireAnyStaffRole([
    "admin",
    "production_manager",
    "laminating",
    "cutting",
    "auto_line",
    "frame_architrave",
    "packing",
  ])
    .input(
      z
        .object({
          teamId: z
            .enum([
              "all",
              "laminating",
              "cutting",
              "auto_line",
              "frame_architrave",
              "packing",
            ])
            .optional()
            .default("all"),
          status: z.enum(["all", "issued", "in_progress", "completed"]).optional().default("all"),
          search: z.string().optional(),
        })
        .optional()
    )
    .query(async ({ input, ctx }) => {
      const settings = await getFactorySettings();
      const rows = await db.query.workOrders.findMany({
        where: ne(schema.workOrders.status, "cancelled"),
        orderBy: [desc(schema.workOrders.createdAt)],
      });

      // Read-only snapshot of the parent orders. The authoritative decision is re-made
      // under row locks by lockProductionContext in startTask/completeTask.
      const parentIds = [...new Set(rows.map((wo) => wo.orderId))];
      const parentOrders =
        parentIds.length > 0
          ? await db.query.doorOrders.findMany({
              where: inArray(schema.doorOrders.id, parentIds),
              columns: {
                id: true,
                status: true,
                commercialStatus: true,
                materialState: true,
                canonicalNumber: true,
                totalDoors: true,
                productName: true,
                dimensions: true,
                selections: true,
              },
            })
          : [];
      const parentById = new Map(parentOrders.map((o) => [o.id, o]));
      const registeredDoorRows =
        parentIds.length > 0
          ? await db.query.orderDoors.findMany({
              where: inArray(schema.orderDoors.orderId, parentIds),
              columns: {
                orderId: true,
                doorNumber: true,
                doorCode: true,
                width: true,
                height: true,
                doorColor: true,
                direction: true,
                frameType: true,
              },
            })
          : [];
      const doorsByOrder = new Map<number, typeof registeredDoorRows>();
      for (const door of registeredDoorRows) {
        const list = doorsByOrder.get(door.orderId) ?? [];
        list.push(door);
        doorsByOrder.set(door.orderId, list);
      }

      const userRoles = ctx.staff.roles;
      const requestedTeam = input?.teamId ?? "all";
      const statusFilter = input?.status ?? "all";
      const searchQuery = input?.search?.trim().toLowerCase() ?? "";

      const ordersResult = [];

      for (const wo of rows) {
        if (searchQuery) {
          const matches =
            wo.woNumber.toLowerCase().includes(searchQuery) ||
            wo.poNumber.toLowerCase().includes(searchQuery) ||
            wo.distributorName.toLowerCase().includes(searchQuery);
          if (!matches) continue;
        }

        const tasksRaw = Array.isArray(wo.deptTasks) ? (wo.deptTasks as TaskJson[]) : [];
        if (tasksRaw.length === 0) continue;

        const parent = parentById.get(wo.orderId) ?? null;
        // Cancelled work orders are filtered by the query. Work orders whose parent order
        // is cancelled or rejected are terminal and are not listed as work to do.
        if (
          parent &&
          (parent.status === "cancelled" ||
            parent.commercialStatus === "cancelled" ||
            parent.commercialStatus === "rejected")
        ) {
          continue;
        }
        const decision = evaluateProductionExecution(wo, parent, settings.productionMaterialGate);
        const executionBlocked = !decision.ok;
        const executionBlockedReason = decision.ok ? null : decision.message;
        // Yellow badge only in warn mode; off shows nothing, block already blocks.
        const materialWarning =
          decision.ok && decision.materialsPending && settings.productionMaterialGate === "warn"
            ? MATERIALS_NOT_RELEASED_BADGE
            : null;

        const allDeptTasks = tasksRaw.map((t) => ({ deptId: t.deptId, status: t.status }));
        const matchedTasks = [];

        for (const t of tasksRaw) {
          const mappedTeam = mapDeptToTeam(t.deptId);
          if (requestedTeam !== "all" && mappedTeam !== requestedTeam && t.deptId !== requestedTeam) {
            continue;
          }
          if (statusFilter !== "all" && t.status !== statusFilter) {
            continue;
          }

          const canAct = !executionBlocked && mayPerformTeamAction(userRoles, t.deptId);
          const startCheck = evaluateSequenceForAction(t.deptId, allDeptTasks, "start", settings.teamSequence);
          const completeCheck = evaluateSequenceForAction(t.deptId, allDeptTasks, "complete", settings.teamSequence);
          matchedTasks.push({
            deptId: t.deptId,
            teamId: mappedTeam,
            status: t.status,
            quantity: t.quantity ?? wo.totalDoors,
            completedQty: t.completedQty ?? 0,
            unit: t.unit ?? "باب",
            specs: t.specs ?? "",
            assignedTo: t.assignedTo ?? "",
            startDate: t.startDate ?? wo.startDate,
            dueDate: t.dueDate ?? wo.dueDate,
            notes: t.notes ?? "",
            completedAt: typeof t.completedAt === "number" ? t.completedAt : null,
            startedAt: typeof t.startedAt === "number" ? t.startedAt : null,
            startedBeforeMaterialRelease: t.startedBeforeMaterialRelease === true,
            startBlockedReason: startCheck.ok ? null : (startCheck.reason ?? null),
            completeBlockedReason: completeCheck.ok ? null : (completeCheck.reason ?? null),
            canAct,
          });
        }

        if (matchedTasks.length > 0) {
          ordersResult.push({
            id: wo.id,
            orderId: wo.orderId,
            woNumber: wo.woNumber,
            poNumber: wo.poNumber,
            distributorName: wo.distributorName,
            distributorPhone: wo.distributorPhone,
            priority: wo.priority,
            status: wo.status,
            executionBlocked,
            executionBlockedReason,
            materialWarning,
            totalDoors: wo.totalDoors,
            progressPercent: wo.progressPercent,
            startDate: wo.startDate,
            dueDate: wo.dueDate,
            doors: Array.isArray(wo.doors) ? wo.doors : [],
            canonicalNumber: parent?.canonicalNumber ?? null,
            frameMeasures: frameArchitraveMeasures(
              {
                productName: parent?.productName,
                dimensions: parent?.dimensions,
                selections: parent?.selections,
                totalDoors: parent?.totalDoors ?? wo.totalDoors,
              },
              { frameTypes: (doorsByOrder.get(wo.orderId) ?? []).map((door) => door.frameType) }
            ),
            registeredDoors: (doorsByOrder.get(wo.orderId) ?? []).map((door) => ({
              doorNumber: door.doorNumber,
              doorId: door.doorCode,
              width: door.width,
              height: door.height,
              color: door.doorColor,
              direction: door.direction === "none" ? null : door.direction,
              openingType: readOpeningType(parent?.selections),
            })),
            allDeptTasks,
            teamSequence: settings.teamSequence,
            tasks: matchedTasks,
            createdAt: Number(wo.createdAt),
          });
        }
      }

      return { orders: ordersResult };
    }),

  // ── بدء مهمة فريق في أرضية المصنع ───────────────────────────
  startTask: requireAnyStaffRole([
    "admin",
    "production_manager",
    "laminating",
    "cutting",
    "auto_line",
    "frame_architrave",
    "packing",
  ])
    .input(
      z
        .object({
          workOrderId: z.number().int().positive(),
          deptId: z.string().min(1),
        })
        .strict()
    )
    .mutation(async ({ input, ctx }) => {
      if (!mayPerformTeamAction(ctx.staff.roles, input.deptId)) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "ليست لديك صلاحية بدء مهام هذا الفريق",
        });
      }

      const settings = await getFactorySettings();
      return await db.transaction(async (tx) => {
        // door_orders FOR UPDATE, then work_orders FOR UPDATE, then policy checks.
        const context = await lockProductionContext(tx, input.workOrderId, settings.productionMaterialGate);
        const { workOrder: wo } = context;

        const tasks = Array.isArray(wo.deptTasks) ? ([...wo.deptTasks] as TaskJson[]) : [];
        const taskIndex = tasks.findIndex((t) => t.deptId === input.deptId);
        if (taskIndex === -1) {
          throw new TRPCError({ code: "NOT_FOUND", message: "المهمة غير موجودة في أمر التشغيل" });
        }

        const targetTask = { ...tasks[taskIndex] };

        // التحقق من حالات المهام المسموحة
        if (targetTask.status === "completed") {
          throw new TRPCError({
            code: "CONFLICT",
            message: "المهمة مكتملة بالفعل ولا يمكن بدء العمل عليها مجدداً",
          });
        }
        if (targetTask.status === "cancelled") {
          throw new TRPCError({ code: "CONFLICT", message: "المهمة ملغاة" });
        }

        // فرض تسلسل الإنتاج على الخادم حسب إعداد تسلسل الفرق
        const predecessor = evaluateSequenceForAction(targetTask.deptId, tasks, "start", settings.teamSequence);
        if (!predecessor.ok) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: predecessor.reason,
          });
        }

        const startedAt = Date.now();
        targetTask.status = "in_progress";
        if (typeof targetTask.startedAt !== "number") targetTask.startedAt = startedAt;
        const beforeRelease = context.materialsPending && settings.productionMaterialGate === "warn";
        if (beforeRelease) targetTask.startedBeforeMaterialRelease = true;
        tasks[taskIndex] = targetTask;

        const completedCount = tasks.filter((t) => t.status === "completed").length;
        const inProgressCount = tasks.filter((t) => t.status === "in_progress").length;
        const progressPercent = Math.min(
          100,
          Math.round(((completedCount + inProgressCount * 0.3) / tasks.length) * 100)
        );

        const nextWoStatus = wo.status === "issued" || wo.status === "draft" ? "in_progress" : wo.status;

        await tx
          .update(schema.workOrders)
          .set({
            deptTasks: tasks,
            progressPercent,
            status: nextWoStatus,
            updatedAt: Date.now(),
          })
          .where(eq(schema.workOrders.id, input.workOrderId));

        if (beforeRelease) {
          await auditTaskBeforeMaterialRelease(tx, context, targetTask.deptId, "start", ctx.staff.userId, startedAt);
        }

        return {
          success: true,
          status: "in_progress",
          progressPercent,
          materialWarning: beforeRelease ? MATERIALS_NOT_RELEASED_BADGE : null,
        };
      });
    }),

  // ── إتمام مهمة فريق في أرضية المصنع ─────────────────────────
  completeTask: requireAnyStaffRole([
    "admin",
    "production_manager",
    "laminating",
    "cutting",
    "auto_line",
    "frame_architrave",
    "packing",
  ])
    .input(
      z
        .object({
          workOrderId: z.number().int().positive(),
          deptId: z.string().min(1),
          completedQty: z.number().int().min(0).optional(),
          notes: z.string().max(2000).optional(),
        })
        .strict()
    )
    .mutation(async ({ input, ctx }) => {
      if (!mayPerformTeamAction(ctx.staff.roles, input.deptId)) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "ليست لديك صلاحية إتمام مهام هذا الفريق",
        });
      }

      const settings = await getFactorySettings();
      return await db.transaction(async (tx) => {
        // door_orders FOR UPDATE, then work_orders FOR UPDATE, then policy checks.
        const context = await lockProductionContext(tx, input.workOrderId, settings.productionMaterialGate);
        const { workOrder: wo } = context;

        const tasks = Array.isArray(wo.deptTasks) ? ([...wo.deptTasks] as TaskJson[]) : [];
        const taskIndex = tasks.findIndex((t) => t.deptId === input.deptId);
        if (taskIndex === -1) {
          throw new TRPCError({ code: "NOT_FOUND", message: "المهمة غير موجودة في أمر التشغيل" });
        }

        const targetTask = { ...tasks[taskIndex] };

        // التحقق من حالات المهام المسموحة
        if (targetTask.status === "completed") {
          throw new TRPCError({ code: "CONFLICT", message: "المهمة مكتملة بالفعل" });
        }
        if (targetTask.status === "cancelled") {
          throw new TRPCError({ code: "CONFLICT", message: "المهمة ملغاة" });
        }

        // فرض تسلسل الإنتاج على الخادم حسب إعداد تسلسل الفرق
        const predecessor = evaluateSequenceForAction(targetTask.deptId, tasks, "complete", settings.teamSequence);
        if (!predecessor.ok) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: predecessor.reason,
          });
        }

        // الكمية المطلوبة مرتبطة بعدد أبواب أمر التشغيل لمهام (باب/طقم)، والمنجز يجب أن يساويها تماماً.
        const required = requiredTaskQuantity(targetTask, wo);
        if (!required.ok) {
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: required.reason });
        }
        const completedQty = input.completedQty ?? required.required;
        if (completedQty <= 0) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "لا يمكن إتمام مهمة بكمية منجزة صفر أو أقل",
          });
        }
        if (completedQty !== required.required) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message:
              completedQty < required.required
                ? `الكمية المنجزة (${completedQty}) أقل من الكمية المطلوبة (${required.required})`
                : `الكمية المنجزة (${completedQty}) أكبر من الكمية المطلوبة (${required.required})`,
          });
        }

        const completedAt = Date.now();
        const beforeRelease = context.materialsPending && settings.productionMaterialGate === "warn";
        targetTask.status = "completed";
        targetTask.completedQty = completedQty;
        targetTask.completedAt = completedAt;
        if (beforeRelease) targetTask.startedBeforeMaterialRelease = true;
        if (input.notes && input.notes.trim()) {
          targetTask.notes = targetTask.notes
            ? `${targetTask.notes} | ${input.notes.trim()}`
            : input.notes.trim();
        }
        tasks[taskIndex] = targetTask;

        const completedCount = tasks.filter((t) => t.status === "completed").length;
        const allCompleted = completedCount === tasks.length;
        const progressPercent = allCompleted ? 100 : Math.round((completedCount / tasks.length) * 100);
        const nextWoStatus = allCompleted ? "completed" : "in_progress";

        await tx
          .update(schema.workOrders)
          .set({
            deptTasks: tasks,
            progressPercent,
            status: nextWoStatus,
            updatedAt: Date.now(),
          })
          .where(eq(schema.workOrders.id, input.workOrderId));

        if (beforeRelease) {
          await auditTaskBeforeMaterialRelease(tx, context, targetTask.deptId, "complete", ctx.staff.userId, completedAt);
        }

        return {
          success: true,
          status: "completed",
          progressPercent,
          allCompleted,
          materialWarning: beforeRelease ? MATERIALS_NOT_RELEASED_BADGE : null,
        };
      });
    }),


  // ── إلغاء أمر التشغيل: سبب إلزامي، فاعل من الجلسة، معاملة وتدقيق ───────
  // يُمنع بعد صرف المواد أو الإصدار التجاري أو التسليم. لا إعادة مواد تلقائية.
  cancel: requireAnyStaffRole(WORK_ORDER_ADMIN_ROLES)
    .input(
      z
        .object({
          id: z.number().int().positive(),
          cancelReason: z.string().trim().min(1, "سبب الإلغاء مطلوب").max(2000),
        })
        .strict()
    )
    .mutation(async ({ input, ctx }) => {
      const result = await db.transaction((tx) =>
        cancelWorkOrder(
          tx,
          { workOrderId: input.id, reason: input.cancelReason },
          { userId: ctx.staff.userId, name: ctx.staff.name }
        )
      );
      return { success: true, applied: result.applied };
    }),

  // Demonstration rows are refused. There is no verifiable demo-order marker,
  // so this procedure must not read or write customer orders.
  seed: adminProcedure
    .input(
      z
        .object({
          testOrderId: z.number().int().positive(),
        })
        .strict()
        .optional()
    )
    .mutation(() => {
      if (process.env.NODE_ENV === "production") {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "بذر أوامر التشغيل غير متاح في بيئة الإنتاج",
        });
      }
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: DEMO_WORK_ORDER_SEED_DISABLED,
      });
    }),
});
