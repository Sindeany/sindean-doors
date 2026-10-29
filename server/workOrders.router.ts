import { TRPCError } from "@trpc/server";
import { z } from "zod/v4";
import { db, schema } from "./db.js";
import { eq, desc } from "drizzle-orm";
import { router, adminProcedure } from "./trpc.js";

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
    .mutation(async ({ input }) => {
      // Same door_orders row lock as commercial cancel/reject and legacy status updates.
      // The locked read is the only eligibility decision, and the insert shares that transaction.
      const now = Date.now();
      try {
        await db.transaction(async (tx) => {
          const [order] = await tx
            .select({
              id: schema.doorOrders.id,
              status: schema.doorOrders.status,
              commercialStatus: schema.doorOrders.commercialStatus,
            })
            .from(schema.doorOrders)
            .where(eq(schema.doorOrders.id, input.orderId))
            .for("update")
            .limit(1);
          const refusal = workOrderLinkRefusal(order ?? null);
          if (refusal) throw refusalError(refusal);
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
        });
      } catch (error) {
        if (error instanceof TRPCError) throw error;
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
