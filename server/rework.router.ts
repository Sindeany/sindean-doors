import { z } from "zod/v4";
import { TRPCError } from "@trpc/server";
import { eq, and, desc } from "drizzle-orm";
import { db, schema } from "./db.js";
import { router, requireAnyStaffRole } from "./trpc.js";
import {
  createReworkTicket,
  startTicketRepair,
  completeTicketRepair,
  cancelTicketRepair,
  getWorkOrderReworkSummary,
  mayPerformReworkAction,
  REWORK_TEAMS,
  REWORK_STATUSES,
  ReworkDomainError,
} from "./rework.js";

const responsibleTeamZod = z.enum([
  "laminating",
  "cutting",
  "auto_line",
  "frame_architrave",
  "packing",
]);

const reworkStatusZod = z.enum([
  "assigned",
  "in_progress",
  "completed",
  "verified",
  "cancelled",
]);

const teamSelectorZod = z.enum([
  "all",
  "laminating",
  "cutting",
  "auto_line",
  "frame_architrave",
  "packing",
]);

async function enrichTickets(rawTickets: any[]) {
  if (!Array.isArray(rawTickets) || rawTickets.length === 0) return [];

  const woIds = Array.from(new Set(rawTickets.map((t) => t.workOrderId).filter((id): id is number => typeof id === "number")));
  const doorIds = Array.from(
    new Set(rawTickets.map((t) => t.orderDoorId).filter((id): id is number => typeof id === "number"))
  );

  const woMap = new Map<number, any>();
  for (const id of woIds) {
    let wo: any;
    if (typeof db.select === "function") {
      const rows = await db.select().from(schema.workOrders).where(eq(schema.workOrders.id, id)).limit(1);
      wo = rows[0];
    } else if (db.query?.workOrders) {
      const rows = await db.query.workOrders.findMany({ where: eq(schema.workOrders.id, id), limit: 1 });
      wo = rows[0];
    }
    if (wo) woMap.set(id, wo);
  }

  const doorMap = new Map<number, any>();
  for (const id of doorIds) {
    let door: any;
    if (typeof db.select === "function") {
      const rows = await db.select().from(schema.orderDoors).where(eq(schema.orderDoors.id, id)).limit(1);
      door = rows[0];
    } else if (db.query?.orderDoors) {
      const rows = await db.query.orderDoors.findMany({ where: eq(schema.orderDoors.id, id), limit: 1 });
      door = rows[0];
    }
    if (door) doorMap.set(id, door);
  }

  return rawTickets.map((t) => {
    const wo = woMap.get(t.workOrderId);
    const door = t.orderDoorId ? doorMap.get(t.orderDoorId) : null;
    return {
      ...t,
      woNumber: wo?.woNumber ?? `WO-${t.workOrderId}`,
      distributorName: wo?.distributorName ?? "",
      doorNumber: door?.doorNumber ?? null,
      doorCode: door?.doorCode ?? null,
      doorModel: door?.model ?? null,
      doorDimensions: door ? `${door.width} × ${door.height} مم` : null,
    };
  });
}

function handleDomainError(err: unknown): never {
  if (err instanceof ReworkDomainError) {
    throw new TRPCError({
      code: err.code,
      message: err.message,
    });
  }
  if (err instanceof TRPCError) {
    throw err;
  }
  const message = err instanceof Error ? err.message : "خطأ غير متوقع في نظام إعادة العمل";
  throw new TRPCError({
    code: "INTERNAL_SERVER_ERROR",
    message,
  });
}

export const reworkRouter = router({
  // ── إنشاء تذكرة إعادة عمل مستقلة (مدير الإنتاج أو الإدارة) ────────────
  createTicket: requireAnyStaffRole(["admin", "production_manager"])
    .input(
      z
        .object({
          orderId: z.number().int().positive(),
          workOrderId: z.number().int().positive(),
          qcInspectionId: z.number().int().positive(),
          orderDoorId: z.number().int().positive().optional(),
          responsibleTeam: responsibleTeamZod,
          defectType: z.string().min(1, "نوع العيب مطلوب"),
          defectDescription: z.string().min(1, "وصف العيب مطلوب"),
        })
        .strict()
    )
    .mutation(async ({ input, ctx }) => {
      try {
        const runTx =
          typeof db.transaction === "function"
            ? db.transaction.bind(db)
            : async (cb: any) => cb(db);

        return await runTx(async (tx: any) => {
          return await createReworkTicket(tx, {
            ...input,
            assignedByStaffUserId: ctx.staff.userId,
          });
        });
      } catch (err) {
        handleDomainError(err);
      }
    }),

  // ── بدء الإصلاح بواسطة الفريق المخول ───────────────────────────────
  startRepair: requireAnyStaffRole([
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
          ticketId: z.number().int().positive(),
        })
        .strict()
    )
    .mutation(async ({ input, ctx }) => {
      try {
        const runTx =
          typeof db.transaction === "function"
            ? db.transaction.bind(db)
            : async (cb: any) => cb(db);

        return await runTx(async (tx: any) => {
          return await startTicketRepair(tx, {
            ticketId: input.ticketId,
            staffUser: { id: ctx.staff.userId, roles: ctx.staff.roles },
          });
        });
      } catch (err) {
        handleDomainError(err);
      }
    }),

  // ── تسجيل اكتمال الإصلاح وملاحظاته ─────────────────────────────────
  completeRepair: requireAnyStaffRole([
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
          ticketId: z.number().int().positive(),
          resolutionNotes: z.string().min(1, "ملاحظات الإصلاح مطلوبة"),
        })
        .strict()
    )
    .mutation(async ({ input, ctx }) => {
      try {
        const runTx =
          typeof db.transaction === "function"
            ? db.transaction.bind(db)
            : async (cb: any) => cb(db);

        return await runTx(async (tx: any) => {
          return await completeTicketRepair(tx, {
            ticketId: input.ticketId,
            resolutionNotes: input.resolutionNotes,
            staffUser: { id: ctx.staff.userId, roles: ctx.staff.roles },
          });
        });
      } catch (err) {
        handleDomainError(err);
      }
    }),

  // ── إلغاء التذكرة بسبب واضح (مدير الإنتاج فقط وفق وثائق المصنع) ────
  cancelTicket: requireAnyStaffRole(["production_manager"])
    .input(
      z
        .object({
          ticketId: z.number().int().positive(),
          reason: z.string().trim().min(5, "سبب إلغاء تذكرة إعادة العمل مطلوب ويجب ألا يقل عن 5 أحرف لتوضيح المبرر الفني"),
        })
        .strict()
    )
    .mutation(async ({ input, ctx }) => {
      try {
        const runTx =
          typeof db.transaction === "function"
            ? db.transaction.bind(db)
            : async (cb: any) => cb(db);

        return await runTx(async (tx: any) => {
          return await cancelTicketRepair(tx, {
            ticketId: input.ticketId,
            reason: input.reason,
            staffUser: { id: ctx.staff.userId, roles: ctx.staff.roles },
          });
        });
      } catch (err) {
        handleDomainError(err);
      }
    }),

  // ── عرض التذاكر حسب أمر التشغيل ───────────────────────────────────
  listByWorkOrder: requireAnyStaffRole([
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
        })
        .strict()
    )
    .query(async ({ input }) => {
      let rawTickets: any[] = [];
      if (typeof db.select === "function") {
        rawTickets = await db
          .select()
          .from(schema.reworkTickets)
          .where(eq(schema.reworkTickets.workOrderId, input.workOrderId))
          .orderBy(desc(schema.reworkTickets.id));
      } else {
        rawTickets = await db.query.reworkTickets.findMany({
          where: eq(schema.reworkTickets.workOrderId, input.workOrderId),
          orderBy: [desc(schema.reworkTickets.id)],
        });
      }
      return await enrichTickets(rawTickets);
    }),

  // ── عرض التذاكر حسب الفريق ─────────────────────────────────────────
  listByTeam: requireAnyStaffRole([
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
          team: teamSelectorZod.default("all"),
          status: reworkStatusZod.optional(),
        })
        .strict()
    )
    .query(async ({ input, ctx }) => {
      if (input.team === "all") {
        if (!ctx.staff.roles.includes("admin") && !ctx.staff.roles.includes("production_manager")) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "استعراض تذاكر كافة الفرق متاح فقط لمدير الإنتاج أو الإدارة",
          });
        }
      } else if (!mayPerformReworkAction(ctx.staff.roles, input.team)) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: `ليست لديك صلاحية استعراض تذاكر فريق ${input.team}`,
        });
      }

      let rawTickets: any[] = [];
      if (typeof db.select === "function") {
        const conditions = [];
        if (input.team !== "all") {
          conditions.push(eq(schema.reworkTickets.responsibleTeam, input.team));
        }
        if (input.status) {
          conditions.push(eq(schema.reworkTickets.status, input.status));
        }
        rawTickets = await db
          .select()
          .from(schema.reworkTickets)
          .where(conditions.length > 0 ? and(...conditions) : undefined)
          .orderBy(desc(schema.reworkTickets.id));
      } else {
        if (input.team === "all") {
          rawTickets = await db.query.reworkTickets.findMany({
            where: input.status ? eq(schema.reworkTickets.status, input.status) : undefined,
            orderBy: [desc(schema.reworkTickets.id)],
          });
        } else {
          rawTickets = await db.query.reworkTickets.findMany({
            where: input.status
              ? and(
                  eq(schema.reworkTickets.responsibleTeam, input.team),
                  eq(schema.reworkTickets.status, input.status)
                )
              : eq(schema.reworkTickets.responsibleTeam, input.team),
            orderBy: [desc(schema.reworkTickets.id)],
          });
        }
      }
      return await enrichTickets(rawTickets);
    }),

  // ── عرض التذاكر المنتظرة لإعادة الفحص (completed) ─────────────────
  listPendingReinspection: requireAnyStaffRole(["admin", "production_manager"]).query(
    async () => {
      let rawTickets: any[] = [];
      if (typeof db.select === "function") {
        rawTickets = await db
          .select()
          .from(schema.reworkTickets)
          .where(eq(schema.reworkTickets.status, "completed"))
          .orderBy(desc(schema.reworkTickets.id));
      } else {
        rawTickets = await db.query.reworkTickets.findMany({
          where: eq(schema.reworkTickets.status, "completed"),
          orderBy: [desc(schema.reworkTickets.id)],
        });
      }
      return await enrichTickets(rawTickets);
    }
  ),

  // ── ملخص تذاكر أمر التشغيل ────────────────────────────────────────
  getSummary: requireAnyStaffRole([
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
        })
        .strict()
    )
    .query(async ({ input }) => {
      return await getWorkOrderReworkSummary(db, input.workOrderId);
    }),
});
