import { TRPCError } from "@trpc/server";
import { z } from "zod/v4";
import { db, schema } from "./db.js";
import { eq, desc, ne, inArray } from "drizzle-orm";
import { router, adminProcedure, requireAnyStaffRole } from "./trpc.js";
import { ensureOrderDoors, OrderDoorDomainError } from "./order-doors.js";
import {
  evaluateProductionExecution,
  lockProductionContext,
  requiredTaskQuantity,
} from "./production-gate.js";

/**
 * Cancelled legacy orders are already hidden from the admin order list and from
 * convert-to-work-order. Commercial cancelled and rejected are terminal.
 * deleteDoorOrderIfEligible already expects a work order on an untouched draft,
 * so this check does not add an approval requirement.
 */
export type WorkOrderLinkRefusal = "missing" | "cancelled" | "rejected";

const WORK_ORDER_LINK_MESSAGES: Record<
  WorkOrderLinkRefusal,
  { code: "NOT_FOUND" | "CONFLICT"; message: string }
> = {
  missing: { code: "NOT_FOUND", message: "الطلب التجاري غير موجود" },
  cancelled: { code: "CONFLICT", message: "لا يمكن ربط أمر تشغيل بطلب ملغى" },
  rejected: {
    code: "CONFLICT",
    message: "لا يمكن ربط أمر تشغيل بطلب تجاري مرفوض",
  },
};

export function workOrderLinkRefusal(order: {
  status: string;
  commercialStatus: string | null;
} | null): WorkOrderLinkRefusal | null {
  if (!order) return "missing";
  if (order.status === "cancelled" || order.commercialStatus === "cancelled") {
    return "cancelled";
  }
  if (order.commercialStatus === "rejected") return "rejected";
  return null;
}

export function isUnlinkedOrderInsertError(error: unknown): boolean {
  const queue: unknown[] = [error];
  const seen = new Set<unknown>();
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || typeof current !== "object" || seen.has(current)) continue;
    seen.add(current);
    const record = current as { errno?: unknown; code?: unknown; cause?: unknown };
    if (record.errno === 1452 || record.code === "ER_NO_REFERENCED_ROW_2") return true;
    if ("cause" in record) queue.push(record.cause);
  }
  return false;
}

function refusalError(refusal: WorkOrderLinkRefusal): TRPCError {
  const failure = WORK_ORDER_LINK_MESSAGES[refusal];
  return new TRPCError({ code: failure.code, message: failure.message });
}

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
        reason: "لا يمكن بدء أو إتمام خط السي إن سي قبل اكتمال مرحلة القص",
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
        reason: "لا يمكن بدء أو إتمام التغليف قبل اكتمال مساري السي إن سي والحلق والبرور",
      };
    }
    if (!autoMissingOrDone) {
      return {
        ok: false,
        reason: "لا يمكن بدء أو إتمام التغليف قبل اكتمال مسار السي إن سي (Auto Line)",
      };
    }
    if (!frameMissingOrDone) {
      return {
        ok: false,
        reason: "لا يمكن بدء أو إتمام التغليف قبل اكتمال مسار الحلق والبرور",
      };
    }
  }

  return { ok: true };
}

export const DEMO_WORK_ORDER_SEED_DISABLED =
  "بذر أوامر التشغيل متوقف. لا يوجد طلب تجريبي يمكن التحقق منه دون استخدام طلبات العملاء";

const woStatusEnum = z.enum([
  "draft",
  "issued",
  "in_progress",
  "completed",
  "on_hold",
  "cancelled",
]);
const woPriorityEnum = z.enum(["normal", "urgent", "vip"]);

export const workOrdersRouter = router({
  // ── جلب كل أوامر التشغيل ──────────────────────────────────
  list: adminProcedure.query(async () => {
    return db.query.workOrders.findMany({
      orderBy: [desc(schema.workOrders.createdAt)],
    });
  }),

  // ── إنشاء أمر تشغيل جديد ────────────────────────────────
  create: adminProcedure
    .input(
      z.object({
        orderId: z.number().int().positive(),
        woNumber: z.string().min(1),
        poNumber: z.string().min(1),
        distributorName: z.string().min(1),
        distributorPhone: z.string().default(""),
        issuedAt: z.number(),
        startDate: z.string(),
        dueDate: z.string(),
        status: woStatusEnum,
        priority: woPriorityEnum,
        orderType: z.enum(["standard", "custom"]),
        totalDoors: z.number().int().min(1),
        totalValue: z.number().min(0),
        doors: z.any(),
        deptTasks: z.any(),
        supervisorName: z.string().default(""),
        notes: z.string().optional(),
        progressPercent: z.number().int().min(0).max(100).default(0),
      })
    )
    .mutation(async ({ input, ctx }) => {
      // Same door_orders row lock as commercial cancel/reject and legacy status updates.
      // The locked read is the only eligibility decision, and the insert shares that transaction.
      const now = Date.now();
      try {
        await db.transaction(async (tx) => {
          const [order] = await tx
            .select({
              id: schema.doorOrders.id,
              canonicalNumber: schema.doorOrders.canonicalNumber,
              status: schema.doorOrders.status,
              totalDoors: schema.doorOrders.totalDoors,
              commercialStatus: schema.doorOrders.commercialStatus,
            })
            .from(schema.doorOrders)
            .where(eq(schema.doorOrders.id, input.orderId))
            .for("update")
            .limit(1);
          const refusal = workOrderLinkRefusal(order ?? null);
          if (refusal) throw refusalError(refusal);
          const [existingRelease] = await tx
            .select({ id: schema.commercialReleases.id })
            .from(schema.commercialReleases)
            .where(eq(schema.commercialReleases.doorOrderId, input.orderId))
            .for("update")
            .limit(1);
          if (existingRelease) {
            throw new TRPCError({
              code: "CONFLICT",
              message: "لا يمكن إنشاء أمر تشغيل جديد لطلب صدر له إذن صرف تجاري",
            });
          }
          await tx.insert(schema.workOrders).values({
            orderId: input.orderId,
            woNumber: input.woNumber,
            poNumber: input.poNumber,
            distributorName: input.distributorName,
            distributorPhone: input.distributorPhone,
            issuedAt: input.issuedAt,
            startDate: input.startDate,
            dueDate: input.dueDate,
            status: input.status,
            priority: input.priority,
            orderType: input.orderType,
            totalDoors: input.totalDoors,
            totalValue: input.totalValue,
            doors: input.doors,
            deptTasks: input.deptTasks,
            supervisorName: input.supervisorName,
            notes: input.notes ?? null,
            progressPercent: input.progressPercent,
            createdAt: now,
            updatedAt: now,
          });

          if (Array.isArray(input.doors) && input.doors.length > 0) {
            await ensureOrderDoors(tx, input.orderId, input.doors, {
              actorStaffUserId: (ctx as { staff?: { userId?: number } })?.staff?.userId,
              canonicalNumber: order?.canonicalNumber || undefined,
              now,
              lockedOrder: order
                ? {
                    id: order.id,
                    canonicalNumber: order.canonicalNumber,
                    commercialStatus: order.commercialStatus,
                    status: order.status,
                    totalDoors: input.totalDoors,
                  }
                : undefined,
            });
          }
        });
      } catch (error) {
        if (error instanceof TRPCError) throw error;
        if (error instanceof OrderDoorDomainError) {
          throw new TRPCError({ code: error.code, message: error.message });
        }
        if (isUnlinkedOrderInsertError(error)) throw refusalError("missing");
        throw error;
      }
      return { success: true };
    }),

  // ── تحديث تقدم الأقسام ───────────────────────────────────
  updateProgress: adminProcedure
    .input(
      z.object({
        id: z.number(),
        deptTasks: z.any(),
        progressPercent: z.number().int().min(0).max(100),
        status: woStatusEnum,
      })
    )
    .mutation(async ({ input }) => {
      await db
        .update(schema.workOrders)
        .set({
          deptTasks: input.deptTasks,
          progressPercent: input.progressPercent,
          status: input.status,
          updatedAt: Date.now(),
        })
        .where(eq(schema.workOrders.id, input.id));
      return { success: true };
    }),

  // ── تحديث الحالة فقط ─────────────────────────────────────
  updateStatus: adminProcedure
    .input(z.object({ id: z.number(), status: woStatusEnum }))
    .mutation(async ({ input }) => {
      await db
        .update(schema.workOrders)
        .set({ status: input.status, updatedAt: Date.now() })
        .where(eq(schema.workOrders.id, input.id));
      return { success: true };
    }),

  // ── إلغاء أمر التشغيل مع تسجيل السبب والقائم بالإلغاء ووقتها ────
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
              },
            })
          : [];
      const parentById = new Map(parentOrders.map((o) => [o.id, o]));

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
        const decision = evaluateProductionExecution(wo, parent);
        const executionBlocked = !decision.ok;
        const executionBlockedReason = decision.ok ? null : decision.message;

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
            totalDoors: wo.totalDoors,
            progressPercent: wo.progressPercent,
            startDate: wo.startDate,
            dueDate: wo.dueDate,
            doors: Array.isArray(wo.doors) ? wo.doors : [],
            allDeptTasks,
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

      return await db.transaction(async (tx) => {
        // door_orders FOR UPDATE, then work_orders FOR UPDATE, then policy checks.
        const { workOrder: wo } = await lockProductionContext(tx, input.workOrderId);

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

        // فرض تسلسل الإنتاج الفيزيائي على الخادم
        const predecessor = evaluatePredecessors(targetTask.deptId, tasks);
        if (!predecessor.ok) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: predecessor.reason,
          });
        }

        targetTask.status = "in_progress";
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

        return { success: true, status: "in_progress", progressPercent };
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
          notes: z.string().optional(),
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

      return await db.transaction(async (tx) => {
        // door_orders FOR UPDATE, then work_orders FOR UPDATE, then policy checks.
        const { workOrder: wo } = await lockProductionContext(tx, input.workOrderId);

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

        // فرض تسلسل الإنتاج الفيزيائي على الخادم
        const predecessor = evaluatePredecessors(targetTask.deptId, tasks);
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

        targetTask.status = "completed";
        targetTask.completedQty = completedQty;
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

        return { success: true, status: "completed", progressPercent, allCompleted };
      });
    }),


  cancel: adminProcedure
    .input(
      z.object({
        id: z.number(),
        cancelReason: z.string().min(1, "سبب الإلغاء مطلوب"),
        cancelledBy: z.string().min(1, "اسم القائم بالإلغاء مطلوب"),
      })
    )
    .mutation(async ({ input }) => {
      await db
        .update(schema.workOrders)
        .set({
          status: "cancelled",
          cancelReason: input.cancelReason,
          cancelledBy: input.cancelledBy,
          cancelledAt: Date.now(),
          updatedAt: Date.now(),
        })
        .where(eq(schema.workOrders.id, input.id));
      return { success: true };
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
