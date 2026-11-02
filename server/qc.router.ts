import { z } from "zod/v4";
import { db, schema } from "./db.js";
import { eq, desc, ne, or, and } from "drizzle-orm";
import { router, adminProcedure, requireAnyStaffRole, requireStaffRole } from "./trpc.js";
import { TRPCError } from "@trpc/server";
import {
  createReworkTicket,
  verifyCompletedTicketsForWorkOrder,
  ReworkDomainError,
  REWORK_TEAMS,
} from "./rework.js";

export type QCStatus = "not_ready" | "pending" | "passed" | "failed";

export const qcRouter = router({
  // ── طابور فحص الجودة النهائي (أوامر التشغيل المؤهلة للفحص) ───────────
  deskQueue: requireAnyStaffRole(["admin", "production_manager", "packing"])
    .input(
      z
        .object({
          status: z.enum(["all", "pending", "failed", "passed", "not_ready"]).optional().default("all"),
          search: z.string().optional(),
        })
        .optional()
    )
    .query(async ({ input }) => {
      const statusFilter = input?.status ?? "all";
      const searchQuery = input?.search?.trim().toLowerCase() ?? "";

      const workOrders = await db.query.workOrders.findMany({
        where: ne(schema.workOrders.status, "cancelled"),
        orderBy: [desc(schema.workOrders.createdAt)],
      });

      const allInspections = await db.query.qcInspections.findMany({
        where: eq(schema.qcInspections.qcType, "final"),
        orderBy: [desc(schema.qcInspections.createdAt), desc(schema.qcInspections.id)],
      });

      const queue = [];

      for (const wo of workOrders) {
        if (searchQuery) {
          const matches =
            wo.woNumber.toLowerCase().includes(searchQuery) ||
            wo.poNumber.toLowerCase().includes(searchQuery) ||
            wo.distributorName.toLowerCase().includes(searchQuery);
          if (!matches) continue;
        }

        const tasks = Array.isArray(wo.deptTasks) ? (wo.deptTasks as Array<{ deptId: string; status: string }>) : [];
        const packingTask = tasks.find((t) => t.deptId === "packing" || t.deptId === "qc");
        const isStageReady =
          wo.status === "completed" ||
          (packingTask && (packingTask.status === "in_progress" || packingTask.status === "completed")) ||
          wo.progressPercent >= 75;

        // Inspections for this specific work order
        const woInspections = allInspections.filter(
          (insp) => insp.orderNumber === wo.woNumber || insp.sourceId === wo.id
        );
        const latestInspection = woInspections[0] ?? null;

        let qcStatus: QCStatus = "not_ready";
        if (latestInspection) {
          qcStatus = latestInspection.result === "pass" ? "passed" : latestInspection.result === "fail" ? "failed" : "pending";
        } else if (isStageReady) {
          qcStatus = "pending";
        }

        if (statusFilter !== "all" && qcStatus !== statusFilter) {
          continue;
        }

        // Fetch associated commercial order if linked
        let commercialOrder: { id: number; customerName: string; customerPhone: string; productName: string } | null = null;
        if (wo.orderId) {
          const [co] = await db.query.doorOrders.findMany({
            where: eq(schema.doorOrders.id, wo.orderId),
            limit: 1,
          });
          if (co) {
            commercialOrder = {
              id: co.id,
              customerName: co.customerName,
              customerPhone: co.customerPhone,
              productName: co.productName,
            };
          }
        }

        queue.push({
          id: wo.id,
          woNumber: wo.woNumber,
          poNumber: wo.poNumber,
          orderId: wo.orderId,
          distributorName: wo.distributorName,
          distributorPhone: wo.distributorPhone,
          totalDoors: wo.totalDoors,
          priority: wo.priority,
          workOrderStatus: wo.status,
          progressPercent: wo.progressPercent,
          startDate: wo.startDate,
          dueDate: wo.dueDate,
          doors: Array.isArray(wo.doors) ? wo.doors : [],
          tasks,
          isStageReady,
          qcStatus,
          inspectionCount: woInspections.length,
          latestInspection: latestInspection
            ? {
                id: latestInspection.id,
                result: latestInspection.result,
                inspector: latestInspection.inspector,
                inspectedAt: latestInspection.inspectedAt,
                notes: latestInspection.notes,
                issues: Array.isArray(latestInspection.issues) ? latestInspection.issues : [],
              }
            : null,
          commercialOrder,
        });
      }

      return { queue };
    }),

  // ── سجل الفحوصات لأمر تشغيل محدد ─────────────────────────────────────
  orderInspections: requireAnyStaffRole(["admin", "production_manager", "packing"])
    .input(z.object({ workOrderId: z.number().int().positive() }).strict())
    .query(async ({ input }) => {
      const [wo] = await db.query.workOrders.findMany({
        where: eq(schema.workOrders.id, input.workOrderId),
        limit: 1,
      });
      if (!wo) {
        throw new TRPCError({ code: "NOT_FOUND", message: "أمر التشغيل غير موجود" });
      }

      const rows = await db.query.qcInspections.findMany({
        where: or(
          eq(schema.qcInspections.sourceId, wo.id),
          eq(schema.qcInspections.orderNumber, wo.woNumber)
        ),
        orderBy: [desc(schema.qcInspections.createdAt), desc(schema.qcInspections.id)],
      });

      return {
        workOrderId: wo.id,
        woNumber: wo.woNumber,
        inspections: rows.map((r) => ({
          id: r.id,
          orderNumber: r.orderNumber,
          qcType: r.qcType,
          result: r.result,
          inspector: r.inspector,
          checkItems: r.checkItems,
          issues: Array.isArray(r.issues) ? r.issues : [],
          notes: r.notes,
          inspectedAt: r.inspectedAt,
          createdAt: r.createdAt,
        })),
      };
    }),

  // ── تسجيل فحص جودة نهائي (اعتماد أو رفض) ──────────────────────────────
  recordFinalInspection: requireStaffRole("production_manager")
    .input(
      z
        .object({
          workOrderId: z.number().int().positive(),
          result: z.enum(["pass", "fail"]),
          checkItems: z.record(z.string(), z.boolean().nullable()).optional(),
          issues: z.array(z.string()).default([]),
          notes: z.string().optional(),
          photos: z.number().int().min(0).default(0),
          defects: z
            .array(
              z
                .object({
                  responsibleTeam: z.enum([
                    "laminating",
                    "cutting",
                    "auto_line",
                    "frame_architrave",
                    "packing",
                  ]),
                  defectType: z.string().min(1, "نوع العيب مطلوب"),
                  defectDescription: z.string().min(1, "وصف العيب مطلوب"),
                  orderDoorId: z.number().int().positive().optional(),
                })
                .strict()
            )
            .default([]),
        })
        .strict()
    )
    .mutation(async ({ input, ctx }) => {
      const runTx = typeof db.transaction === "function" ? db.transaction.bind(db) : async (cb: any) => cb(db);
      return await runTx(async (tx: any) => {
        let wo: any;
        if (typeof (tx as any).select === "function") {
          const rows = await tx
            .select()
            .from(schema.workOrders)
            .where(eq(schema.workOrders.id, input.workOrderId))
            .for("update")
            .limit(1);
          wo = rows[0];
        } else if ((tx as any).query?.workOrders) {
          const rows = await (tx as any).query.workOrders.findMany({
            where: eq(schema.workOrders.id, input.workOrderId),
            limit: 1,
          });
          wo = rows[0];
        } else {
          const rows = await db.query.workOrders.findMany({
            where: eq(schema.workOrders.id, input.workOrderId),
            limit: 1,
          });
          wo = rows[0];
        }

        if (!wo) {
          throw new TRPCError({ code: "NOT_FOUND", message: "أمر التشغيل غير موجود" });
        }
        if (wo.status === "cancelled") {
          throw new TRPCError({ code: "CONFLICT", message: "أمر التشغيل ملغى ولا يمكن فحصه" });
        }

        const tasks = Array.isArray(wo.deptTasks) ? (wo.deptTasks as Array<{ deptId: string; status: string }>) : [];
        const packingTask = tasks.find((t) => t.deptId === "packing" || t.deptId === "qc");
        const isStageReady =
          wo.status === "completed" ||
          (packingTask && (packingTask.status === "in_progress" || packingTask.status === "completed")) ||
          wo.progressPercent >= 75;

        if (!isStageReady) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: "أمر التشغيل لم يصل إلى مرحلة الفحص النهائي بعد (يلزم وصوله إلى خط التغليف والفحص)",
          });
        }

        // Validate defect doors if any
        for (const defect of input.defects) {
          if (defect.orderDoorId != null) {
            let doorRow: any;
            if (typeof (tx as any).select === "function") {
              const rows = await tx
                .select()
                .from(schema.orderDoors)
                .where(eq(schema.orderDoors.id, defect.orderDoorId))
                .limit(1);
              doorRow = rows[0];
            } else if ((tx as any).query?.orderDoors) {
              const rows = await (tx as any).query.orderDoors.findMany({
                where: eq(schema.orderDoors.id, defect.orderDoorId),
                limit: 1,
              });
              doorRow = rows[0];
            } else if (db.query?.orderDoors) {
              const rows = await db.query.orderDoors.findMany({
                where: eq(schema.orderDoors.id, defect.orderDoorId),
                limit: 1,
              });
              doorRow = rows[0];
            }

            if (!doorRow) {
              throw new TRPCError({
                code: "BAD_REQUEST",
                message: `الباب برقم ${defect.orderDoorId} غير موجود`,
              });
            }

            if (doorRow.orderId !== wo.orderId) {
              throw new TRPCError({
                code: "BAD_REQUEST",
                message: `الباب برقم ${defect.orderDoorId} لا ينتمي لنفس الطلب التجاري رقم ${wo.orderId}`,
              });
            }
          }
        }

        // Query existing rework tickets for this work order
        let existingTickets: any[] = [];
        if (typeof (tx as any).select === "function") {
          existingTickets = await tx
            .select()
            .from(schema.reworkTickets)
            .where(eq(schema.reworkTickets.workOrderId, wo.id));
        } else if ((tx as any).query?.reworkTickets) {
          existingTickets = await (tx as any).query.reworkTickets.findMany({
            where: eq(schema.reworkTickets.workOrderId, wo.id),
          });
        } else if (db.query?.reworkTickets) {
          existingTickets = await db.query.reworkTickets.findMany({
            where: eq(schema.reworkTickets.workOrderId, wo.id),
          });
        }

        // Validation for FAIL result:
        // Enforces specifying at least one structured defect to create rework ticket(s) atomically
        if (input.result === "fail") {
          if (!input.defects || input.defects.length === 0) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "عند عدم اجتياز فحص الجودة (Fail)، يلزم توثيق عيب واحد على الأقل وتحديد الفريق المسؤول لإنشاء تذكرة إعادة العمل (Rework Ticket)",
            });
          }
        }

        // Validation for PASS result
        if (input.result === "pass") {
          const uncompleted = existingTickets.filter(
            (t) => t.status === "assigned" || t.status === "in_progress"
          );
          if (uncompleted.length > 0) {
            throw new TRPCError({
              code: "PRECONDITION_FAILED",
              message: `لا يمكن اعتماد نجاح الفحص النهائي: توجد ${uncompleted.length} تذكرة إعادة عمل لم تكتمل بعد (قيد التعيين أو قيد التنفيذ)`,
            });
          }

          const cancelledTickets = existingTickets.filter((t) => t.status === "cancelled");
          if (cancelledTickets.length > 0) {
            throw new TRPCError({
              code: "PRECONDITION_FAILED",
              message: `لا يمكن اعتماد نجاح الفحص النهائي: توجد ${cancelledTickets.length} تذكرة إعادة عمل ملغاة غير محسومة؛ لا يُسمح بتجاوز العيوب الملغاة حتى اعتماد مسار تسوية فنية رسمي وموثق بنيوياً`,
            });
          }

          // Check historical fail without tickets
          let previousQc: any;
          if (typeof (tx as any).select === "function") {
            const rows = await tx
              .select()
              .from(schema.qcInspections)
              .where(
                and(
                  eq(schema.qcInspections.sourceId, wo.id),
                  eq(schema.qcInspections.qcType, "final")
                )
              )
              .orderBy(desc(schema.qcInspections.id))
              .limit(1);
            previousQc = rows[0];
          } else if ((tx as any).query?.qcInspections) {
            const rows = await (tx as any).query.qcInspections.findMany({
              where: and(
                eq(schema.qcInspections.sourceId, wo.id),
                eq(schema.qcInspections.qcType, "final")
              ),
              orderBy: [desc(schema.qcInspections.id)],
              limit: 1,
            });
            previousQc = rows[0];
          } else if (db.query?.qcInspections) {
            const rows = await db.query.qcInspections.findMany({
              where: and(
                eq(schema.qcInspections.sourceId, wo.id),
                eq(schema.qcInspections.qcType, "final")
              ),
              orderBy: [desc(schema.qcInspections.id)],
              limit: 1,
            });
            previousQc = rows[0];
          }

          if (previousQc && previousQc.result === "fail" && existingTickets.length === 0) {
            if (!input.notes || !input.notes.trim()) {
              throw new TRPCError({
                code: "BAD_REQUEST",
                message:
                  "يوجد فحص جودة فاشل سابق لهذا الطلب بدون تذاكر إصلاح مسجلة؛ يلزم تدوين ملاحظات مراجعة الفحص السابق وأسباب الاعتماد",
              });
            }
          }
        }

        const now = Date.now();
        const inspectorName = ctx.staff?.name || "مدير الإنتاج";

        // Collect defect descriptions into issues if not already present
        const combinedIssues = [...input.issues];
        for (const d of input.defects) {
          const label = `[${d.responsibleTeam}] ${d.defectType}: ${d.defectDescription}`;
          if (!combinedIssues.includes(label)) {
            combinedIssues.push(label);
          }
        }

        const insertTarget = (tx as any).insert ? tx : db;
        const [res] = await insertTarget.insert(schema.qcInspections).values({
          orderNumber: wo.woNumber,
          orderSource: "door_order",
          sourceId: wo.id,
          distributorName: wo.distributorName,
          totalDoors: wo.totalDoors,
          qcType: "final",
          result: input.result,
          inspector: inspectorName,
          checkItems: input.checkItems ?? null,
          issues: combinedIssues,
          photos: input.photos,
          notes: input.notes?.trim() || null,
          inspectedAt: now,
          createdAt: now,
          updatedAt: now,
        });

        const newQcId = (res as any)?.insertId;

        // If fail and defects provided, create rework tickets atomically
        let createdTicketsCount = 0;
        if (input.result === "fail" && input.defects.length > 0) {
          for (let idx = 0; idx < input.defects.length; idx++) {
            const defect = input.defects[idx];
            await createReworkTicket(
              tx,
              {
                orderId: wo.orderId,
                workOrderId: wo.id,
                qcInspectionId: newQcId,
                orderDoorId: defect.orderDoorId,
                responsibleTeam: defect.responsibleTeam,
                defectType: defect.defectType,
                defectDescription: defect.defectDescription,
                assignedByStaffUserId: ctx.staff?.userId ?? 0,
              },
              existingTickets.length + idx + 1
            );
          }
          createdTicketsCount = input.defects.length;
        }

        // If pass, verify any completed rework tickets
        let verifiedTicketsCount = 0;
        if (input.result === "pass") {
          const verifyRes = await verifyCompletedTicketsForWorkOrder(tx, {
            workOrderId: wo.id,
            verificationQcInspectionId: newQcId,
            verifiedByStaffUserId: ctx.staff?.userId ?? 0,
          });
          verifiedTicketsCount = verifyRes.verifiedCount;
        }

        return {
          id: newQcId,
          result: input.result,
          qcStatus: input.result === "pass" ? "passed" : "failed",
          inspector: inspectorName,
          inspectedAt: now,
          createdTicketsCount,
          verifiedTicketsCount,
        };
      });
    }),

  // ── جلب كل الفحوصات (متاح للإدارة وفريق الجودة) ──────────────────────
  list: requireAnyStaffRole(["admin", "production_manager", "packing"]).query(async () => {
    return db.query.qcInspections.findMany({
      orderBy: [desc(schema.qcInspections.createdAt)],
    });
  }),

  // ── تحديث نتيجة فحص قديم (لأغراض استثنائية من مدير الإنتاج) ───────────
  updateResult: requireStaffRole("production_manager")
    .input(
      z.object({
        id: z.number(),
        result: z.enum(["pass", "fail"]),
        notes: z.string().optional(),
      })
    )
    .mutation(async ({ input }) => {
      const [existing] = await db.query.qcInspections.findMany({
        where: eq(schema.qcInspections.id, input.id),
        limit: 1,
      });
      if (!existing) {
        throw new TRPCError({ code: "NOT_FOUND", message: "سجل الفحص غير موجود" });
      }
      if (existing.qcType === "final") {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "لا يمكن تعديل نتيجة فحص جودة نهائي محفوظ؛ يجب تسجيل فحص جودة جديد لحفظ سجل التدقيق",
        });
      }
      await db
        .update(schema.qcInspections)
        .set({
          result: input.result,
          notes: input.notes,
          updatedAt: Date.now(),
        })
        .where(eq(schema.qcInspections.id, input.id));
      return { success: true };
    }),

  // ── إنشاء فحص يدوي للمواد الداخلة أو الشراء (Incoming / PO Matching) ────
  create: requireAnyStaffRole(["admin", "production_manager"])
    .input(
      z.object({
        orderNumber: z.string().min(1),
        orderSource: z.enum(["door_order", "distributor_order", "manual"]).default("manual"),
        sourceId: z.number().optional(),
        distributorName: z.string().min(1),
        totalDoors: z.number().int().min(1).default(1),
        qcType: z.enum(["incoming", "final", "po_matching"]),
        inspector: z.string().default(""),
        checkItems: z.record(z.string(), z.union([z.boolean(), z.null()])).optional(),
        issues: z.array(z.string()).default([]),
        photos: z.number().int().min(0).default(0),
        notes: z.string().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      if (input.qcType === "final") {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "لا يمكن إنشاء فحص نهائي عبر هذا الإجراء؛ استخدم recordFinalInspection لقفل أمر التشغيل والتحقق من الجاهزية",
        });
      }
      const now = Date.now();
      let result: "pass" | "fail" | "pending" = "pending";
      if (input.checkItems) {
        const vals = Object.values(input.checkItems);
        const answered = vals.filter((v) => v !== null);
        if (answered.length === vals.length && vals.length > 0) {
          result = vals.every((v) => v === true) ? "pass" : "fail";
        }
      }
      if (input.issues && input.issues.length > 0) result = "fail";

      const inspectorName = input.inspector || ctx.staff?.name || "المفتش";

      const [res] = await db.insert(schema.qcInspections).values({
        orderNumber: input.orderNumber,
        orderSource: input.orderSource,
        sourceId: input.sourceId ?? null,
        distributorName: input.distributorName,
        totalDoors: input.totalDoors,
        qcType: input.qcType,
        result,
        inspector: inspectorName,
        checkItems: input.checkItems ?? null,
        issues: input.issues,
        photos: input.photos,
        notes: input.notes ?? null,
        inspectedAt: now,
        createdAt: now,
        updatedAt: now,
      });

      return { id: (res as any).insertId, result };
    }),

  // ── بذر بيانات تجريبية (موقوف في بيئة العمل الحقيقية) ─────────────────
  seed: adminProcedure.mutation(async () => {
    return { seeded: 0, message: "البذر متوقف للحفاظ على بيانات الفحص الحقيقية" };
  }),
});
