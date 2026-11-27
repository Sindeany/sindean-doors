import { TRPCError } from "@trpc/server";
import { z } from "zod/v4";
import { db, schema } from "./db.js";
import { eq, desc, like, ne, isNotNull } from "drizzle-orm";
import {
  router,
  publicProcedure,
  adminProcedure,
  requireAnyStaffRole,
} from "./trpc.js";
import { isDeadlockError, previewOrderBomReadiness } from "./bom-rules.js";
import { runRepeatableTransaction } from "./repeatable-transaction.js";
import {
  applyCommercialCommand,
  applyLegacyDoorStatus,
  CommercialOrderError,
  commercialConflictFromDatabaseError,
  deleteDoorOrderIfEligible,
  type CommercialCommand,
  legacyFrameColorNotes,
  manufacturingApprovalProblems,
  manufacturingSpecContext,
} from "./commercial-order-lifecycle.js";
import { suppliersRouter } from "./suppliers.router.js";
import { rfqRouter } from "./rfq.router.js";
import { commentsRouter } from "./comments.router.js";
import {
  productOptionsRouter,
  distributorOrdersRouter,
} from "./productOptions.router.js";
import { paymentsRouter } from "./payments.router.js";
import { zatcaRouter } from "./zatca.router.js";
import { createInvoiceFromOrder } from "./zatca.service.js";
import { adminAuthRouter } from "./admin.router.js";
import { staffAuthRouter } from "./staff.router.js";
import { staffManagementRouter } from "./staff-management.router.js";
import { usersRouter } from "./users.router.js";
import { inventoryRouter } from "./inventory.router.js";
import { distributorsAdminRouter } from "./distributors-admin.router.js";
import { distributorsRouter } from "./distributors.router.js";
import { complaintsRouter } from "./complaints.router.js";
import { qcRouter } from "./qc.router.js";
import { packingRouter } from "./packing.router.js";
import { workOrdersRouter } from "./workOrders.router.js";
import { decisionLogRouter } from "./decisionLog.router.js";
import { postOrderReviewRouter } from "./postOrderReview.router.js";
import { dailySummaryRouter } from "./dailySummary.router.js";
import { accountingRouter } from "./accounting.router.js";
import { purchasesRouter } from "./purchases.router.js";
import { productsRouter } from "./products.router.js";
import { productionRouter } from "./production.router.js";
import { analyticsRouter } from "./analytics.router.js";
import { customerPortalRouter } from "./customer-portal.router.js";
import { sendOrderConfirmation } from "./email.js";
import { auditRouter } from "./audit.router.js";
import { bomRouter } from "./bom.router.js";
import { bomRulesRouter } from "./bom-rules.router.js";
import { advanceRouter } from "./advance-payment.router.js";
import { reservationRouter } from "./reservation.router.js";
import { materialReleaseRouter } from "./material-release.router.js";
import { commercialReleaseRouter } from "./commercial-release.router.js";
import { orderDoorsRouter } from "./order-doors.router.js";
import { deliveryRouter } from "./delivery.router.js";
import { reworkRouter } from "./rework.router.js";
import { factorySettingsRouter } from "./factory-settings.router.js";
import { CanonicalSequenceExhaustedError } from "./canonical-order-number.js";
import { insertCanonicalFactoryOrder } from "./factory-order-create.js";
import { factoryConfigIssues } from "../shared/factory-config.js";
import { getFactorySettings } from "./factory-settings.js";
import {
  AdvancePaymentError,
  CANONICAL_UUID_PATTERN,
  coercePositiveMinor,
  readApprovalMoney,
  recordConfirmedPayment,
} from "./advance-payment.js";
import { materialAlertsForOrders, runMaterialAutoflow, type MaterialAutoflowResult } from "./material-autoflow.js";
import type { CommercialPolicy } from "./commercial-order-lifecycle.js";
import { updateDraftFactoryOrder } from "./order-draft-edit.js";
import { assertOrderVisible, orderVisibilityScope, orderVisibleTo } from "./order-visibility.js";

// ── Owner Notification Helper ────────────────────────────────────────────────
async function notifyOwner(title: string, content: string): Promise<void> {
  const apiUrl = process.env.BUILT_IN_FORGE_API_URL;
  const apiKey = process.env.BUILT_IN_FORGE_API_KEY;
  const ownerOpenId = process.env.OWNER_OPEN_ID;
  if (!apiUrl || !apiKey || !ownerOpenId) return;
  try {
    await fetch(`${apiUrl}/v1/notification/send`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ open_id: ownerOpenId, title, content }),
    });
  } catch {
    // Notification failure should not block order creation
  }
}

// ── tRPC init ────────────────────────────────────────────────────────────────
// الـ instance المشترك مُعرَّف في trpc.ts

// ── Orders Router ────────────────────────────────────────────────────────────
const LEGACY_MANAGED_ORDER = "لا يمكن تعديل طلب على دورة الاعتماد التجارية";

type LegacyOrderTx = {
  select: typeof db.select;
  update: typeof db.update;
};

/** Locks the order, then refuses every row already on the commercial machine. */
async function lockLegacyOnlyOrder(tx: LegacyOrderTx, orderId: number) {
  const [order] = await tx
    .select({
      id: schema.doorOrders.id,
      commercialStatus: schema.doorOrders.commercialStatus,
      notes: schema.doorOrders.notes,
    })
    .from(schema.doorOrders)
    .where(eq(schema.doorOrders.id, orderId))
    .for("update")
    .limit(1);
  if (!order) {
    throw new TRPCError({ code: "NOT_FOUND", message: "الطلب غير موجود" });
  }
  if (order.commercialStatus != null) {
    throw new TRPCError({ code: "CONFLICT", message: LEGACY_MANAGED_ORDER });
  }
  return order;
}

function getStatusForStage(stage: string): "confirmed" | "manufacturing" | "shipped" | "delivered" {
  switch (stage) {
    case "po_review":
    case "catalog_match":
    case "job_order_file":
    case "sample_approval":
    case "production_planning":
      return "confirmed";
    case "material_procurement":
    case "incoming_qc":
    case "work_order":
    case "final_qc":
    case "po_matching":
      return "manufacturing";
    case "packing":
    case "delivery_docs":
      return "shipped";
    case "delivery":
    case "accounting_close":
    case "post_order_review":
      return "delivered";
    default:
      return "confirmed";
  }
}

const commercialCommandInput = z.object({
  orderId: z.number().int().positive(),
  /** Required (5+ characters) for reject and cancel; ignored by the other commands. */
  reason: z.string().max(2000).optional(),
});

/** The fields of the factory order form. Shared by creation and draft editing. */
const factoryOrderFields = {
  customerName: z.string().min(1),
  customerPhone: z.string().min(1),
  customerEmail: z.string().email().optional().or(z.literal("")),
  productId: z.string(),
  productName: z.string(),
  totalDoors: z.number().int().positive().default(1),
  selections: z.record(z.string(), z.string()),
  subSelections: z.record(z.string(), z.unknown()),
  dimensions: z.record(z.string(), z.unknown()).optional(),
  basePrice: z.number().default(0),
  totalPrice: z.number().default(0),
  notes: z.string().optional(),
  priority: z.enum(["normal", "urgent"]).optional(),
  /** Contract total in halalas (same rules as setAcceptedTotal). Editable until approval. */
  contractTotalMinor: z.union([z.string(), z.number()]).optional(),
};

function commercialCommandProcedure(
  roles: readonly ["sales_person" | "sales_coordinator" | "admin", ...("sales_person" | "sales_coordinator" | "admin")[]],
  command: CommercialCommand
) {
  return requireAnyStaffRole(roles)
    .input(commercialCommandInput)
    .mutation(async ({ input, ctx }) => {
      await assertOrderVisible(ctx.staff, input.orderId);
      const settings = await getFactorySettings();
      const policy: CommercialPolicy = {
        materialGate: settings.productionMaterialGate,
        advanceGate: settings.approvalAdvanceGate,
      };
      const mapError = (error: unknown): never => {
        if (error instanceof CommercialOrderError) {
          throw new TRPCError({ code: error.code, message: error.message });
        }
        const conflict = commercialConflictFromDatabaseError(error);
        if (conflict) {
          throw new TRPCError({ code: conflict.code, message: conflict.message });
        }
        throw error;
      };
      if (command === "approve") {
        let approved;
        try {
          approved = await runRepeatableTransaction(
            (tx) =>
              applyCommercialCommand(tx, command, input.orderId, ctx.staff.userId, Date.now(), policy, {
                reason: input.reason,
              }),
            isDeadlockError
          );
        } catch (error) {
          mapError(error);
        }
        // Right after the approval commit: snapshot + reservation, idempotent, never undoing the approval.
        let materials: MaterialAutoflowResult | null = null;
        if (approved) {
          try {
            materials = await runMaterialAutoflow(input.orderId, ctx.staff.userId);
          } catch (error) {
            materials = {
              orderId: input.orderId,
              binding: "skipped",
              snapshot: "skipped",
              reservation: "failed",
              materialState: approved.materialState,
              issues: [error instanceof Error ? error.message : "تعذر تجهيز المواد تلقائياً"],
              alerts: [],
            };
          }
        }
        return approved ? { ...approved, materials } : approved;
      }
      try {
        try {
          return await db.transaction((tx) =>
            applyCommercialCommand(tx, command, input.orderId, ctx.staff.userId, Date.now(), policy, { reason: input.reason })
          );
        } catch (error) {
          if (!isDeadlockError(error)) throw error;
        }
        return await db.transaction((tx) =>
          applyCommercialCommand(tx, command, input.orderId, ctx.staff.userId, Date.now(), policy, { reason: input.reason })
        );
      } catch (error) {
        mapError(error);
      }
    });
}

const ordersRouter = router({
  // Canonical factory orders are created by an individual sales staff session.
  // The public door wizard does not call this procedure.
  create: requireAnyStaffRole(["sales_person", "sales_coordinator"])
    .input(
      z.object({
        ...factoryOrderFields,
        /** Optional advance received with the order (coordinator only). Recorded unconfirmed. */
        initialPayment: z
          .object({
            amountMinor: z.union([z.string(), z.number()]),
            reference: z.string().max(128).nullable().optional(),
            idempotencyKey: z.string().regex(CANONICAL_UUID_PATTERN),
          })
          .strict()
          .optional(),
      })
      .superRefine((value, ctx) => {
        for (const issue of factoryConfigIssues({
          selections: value.selections,
          subSelections: value.subSelections,
          dimensions: value.dimensions,
        })) {
          ctx.addIssue({ code: "custom", message: issue.message, path: [issue.field] });
        }
      })
    )
    .mutation(async ({ input, ctx }) => {
      const priority = input.priority ?? "normal";
      const mayMarkUrgent =
        ctx.staff.roles.includes("sales_coordinator") || ctx.staff.roles.includes("admin");
      if (priority === "urgent" && !mayMarkUrgent) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "لا يمكن للمندوب تعليم الطلب كمستعجل",
        });
      }
      const now = Date.now();
      let contractTotalMinor: bigint | null = null;
      if (input.contractTotalMinor !== undefined && input.contractTotalMinor !== "") {
        try {
          contractTotalMinor = coercePositiveMinor(input.contractTotalMinor);
        } catch (error) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: error instanceof Error ? error.message : "الإجمالي التعاقدي غير صالح",
          });
        }
      }
      if (input.initialPayment && !ctx.staff.roles.includes("sales_coordinator")) {
        throw new TRPCError({ code: "FORBIDDEN", message: "تسجيل الدفعة المقدمة من صلاحية منسق المبيعات" });
      }
      if (input.initialPayment && contractTotalMinor == null) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "حدد الإجمالي التعاقدي قبل تسجيل الدفعة المقدمة" });
      }
      let created: { id: number; canonicalNumber: string };
      try {
        created = await db.transaction((tx) =>
          insertCanonicalFactoryOrder(
            tx,
            {
              customerName: input.customerName,
              customerPhone: input.customerPhone,
              customerEmail: input.customerEmail || null,
              productId: input.productId,
              productName: input.productName,
              totalDoors: input.totalDoors ?? 1,
              selections: input.selections,
              subSelections: input.subSelections,
              dimensions: input.dimensions ?? null,
              basePrice: input.basePrice,
              totalPrice: input.totalPrice,
              notes: input.notes || null,
              priority,
              contractTotalMinor,
            },
            ctx.staff.userId,
            now
          )
        );
      } catch (error) {
        if (error instanceof CanonicalSequenceExhaustedError) {
          throw new TRPCError({
            code: "CONFLICT",
            message: `أرقام طلبات المصنع لسنة ${error.year} استُنفدت`,
          });
        }
        throw error;
      }
      const orderId = created.id;

      // Non-blocking post-commit side effects
      const dimText = input.dimensions
        ? Object.entries(input.dimensions)
            .map(([k, v]) => `${k.replace(/_/g, " ")}: ${v} سم`)
            .join(" | ")
        : "غير محدد";

      // Notify owner
      notifyOwner(
        `🚪 طلب جديد #${orderId} — ${input.productName}`,
        `العميل: ${input.customerName}\nالجوال: ${input.customerPhone}${input.customerEmail ? `\nالبريد: ${input.customerEmail}` : ""}\nالمنتج: ${input.productName}\nالسعر: ${input.totalPrice.toLocaleString()} ر.س\nالمقاسات: ${dimText}${input.notes ? `\nملاحظات: ${input.notes}` : ""}`
      );

      // Send email confirmation to customer (only if email provided)
      if (input.customerEmail) {
        sendOrderConfirmation({
          orderId,
          customerName: input.customerName,
          customerEmail: input.customerEmail,
          productName: input.productName,
          selections: input.selections,
          dimensions: input.dimensions,
          totalPrice: input.totalPrice,
          notes: input.notes,
        });
      }

      // Advance received with the order: recorded right after the order commit (own transaction,
      // idempotent by key). The order stands even if this step is refused; the reason is returned.
      let initialPayment: { paymentId: number; amountMinor: string } | null = null;
      let initialPaymentError: string | null = null;
      if (input.initialPayment) {
        try {
          const receipt = await recordConfirmedPayment(
            ctx.staff.userId,
            orderId,
            input.initialPayment.amountMinor,
            input.initialPayment.reference ?? null,
            input.initialPayment.idempotencyKey
          );
          initialPayment = { paymentId: receipt.paymentId, amountMinor: receipt.amountMinor };
        } catch (error) {
          initialPaymentError =
            error instanceof AdvancePaymentError ? error.message : "تعذر تسجيل الدفعة المقدمة؛ سجّلها من مكتب الدفعات";
        }
      }

      return {
        id: orderId,
        canonicalNumber: created.canonicalNumber,
        success: true,
        initialPayment,
        initialPaymentError,
      };
    }),

  /**
   * Edit a draft with the same fields as the creation form (phase 2). One write path:
   * updateDraftFactoryOrder. A sales person edits only their own orders.
   */
  updateDraft: requireAnyStaffRole(["sales_person", "sales_coordinator", "admin"])
    .input(
      z
        .object({ orderId: z.number().int().positive(), ...factoryOrderFields })
        .superRefine((value, ctx) => {
          for (const issue of factoryConfigIssues({
            selections: value.selections,
            subSelections: value.subSelections,
            dimensions: value.dimensions,
          })) {
            ctx.addIssue({ code: "custom", message: issue.message, path: [issue.field] });
          }
        })
    )
    .mutation(async ({ input, ctx }) => {
      await assertOrderVisible(ctx.staff, input.orderId);
      try {
        return await db.transaction((tx) =>
          updateDraftFactoryOrder(
            tx,
            input.orderId,
            {
              customerName: input.customerName,
              customerPhone: input.customerPhone,
              customerEmail: input.customerEmail || null,
              productId: input.productId,
              productName: input.productName,
              totalDoors: input.totalDoors ?? 1,
              selections: input.selections,
              subSelections: input.subSelections,
              dimensions: input.dimensions ?? null,
              basePrice: input.basePrice,
              totalPrice: input.totalPrice,
              notes: input.notes || null,
              priority: input.priority ?? "normal",
              contractTotalMinor: input.contractTotalMinor,
            },
            { userId: ctx.staff.userId, roles: ctx.staff.roles }
          )
        );
      } catch (error) {
        if (error instanceof CommercialOrderError) {
          throw new TRPCError({ code: error.code, message: error.message });
        }
        throw error;
      }
    }),

  submitForCoordinatorReview: commercialCommandProcedure(
    ["sales_person", "sales_coordinator"],
    "submit_for_coordinator_review"
  ),
  submitForAdminReview: commercialCommandProcedure(
    ["sales_coordinator"],
    "submit_for_admin_review"
  ),
  approve: commercialCommandProcedure(["admin"], "approve"),
  reject: commercialCommandProcedure(["admin"], "reject"),
  cancel: commercialCommandProcedure(["admin"], "cancel"),

  // ── طابور ومراجعة الطلبات التجارية ───────────────────────────
  commercialQueue: requireAnyStaffRole(["admin", "sales_coordinator", "sales_person"])
    .input(
      z
        .object({
          status: z
            .enum(["all", "draft", "coordinator_review", "admin_review", "approved", "rejected", "cancelled"])
            .optional()
            .default("all"),
          search: z.string().optional(),
        })
        .optional()
    )
    .query(async ({ input, ctx }) => {
      const statusFilter = input?.status ?? "all";
      const searchQuery = input?.search?.trim().toLowerCase() ?? "";
      const scope = await orderVisibilityScope(ctx.staff);

      const rows = await db
        .select()
        .from(schema.doorOrders)
        .where(isNotNull(schema.doorOrders.commercialStatus))
        .orderBy(desc(schema.doorOrders.createdAt), desc(schema.doorOrders.id));
      const settings = await getFactorySettings();
      const alertsByOrder = await materialAlertsForOrders(rows, settings.approvalAdvanceGate);

      return rows
        .filter((row) => {
          if (!orderVisibleTo(scope, row)) return false;
          if (statusFilter !== "all" && row.commercialStatus !== statusFilter) return false;
          if (searchQuery) {
            const matches =
              (row.canonicalNumber && row.canonicalNumber.toLowerCase().includes(searchQuery)) ||
              (row.customerName && row.customerName.toLowerCase().includes(searchQuery)) ||
              (row.customerPhone && row.customerPhone.toLowerCase().includes(searchQuery));
            if (!matches) return false;
          }
          return true;
        })
        .map((row) => {
          const specContext = manufacturingSpecContext(row.commercialStatus);
          return {
            id: row.id,
            canonicalNumber: row.canonicalNumber,
            customerName: row.customerName,
            customerPhone: row.customerPhone,
            customerEmail: row.customerEmail,
            productId: row.productId,
            productName: row.productName,
            totalDoors: row.totalDoors,
            basePrice: row.basePrice,
            totalPrice: row.totalPrice,
            commercialStatus: row.commercialStatus,
            materialState: row.materialState,
            acceptedTotalMinor: row.acceptedTotalMinor ? row.acceptedTotalMinor.toString() : null,
            contractTotalMinor: row.contractTotalMinor != null ? row.contractTotalMinor.toString() : null,
            approvedBomRuleSetId: row.approvedBomRuleSetId,
            dimensions: typeof row.dimensions === "string" ? JSON.parse(row.dimensions || "{}") : row.dimensions,
            selections: typeof row.selections === "string" ? JSON.parse(row.selections || "{}") : row.selections,
            notes: row.notes ?? null,
            priority: row.priority,
            manufacturingProblems: manufacturingApprovalProblems(row, specContext),
            legacyNotes: legacyFrameColorNotes(row, specContext),
            materialAlerts: alertsByOrder.get(row.id) ?? [],
            rejectionReason: row.rejectionReason ?? null,
            rejectedAt: row.rejectedAt ?? null,
            createdByStaffUserId: row.createdByStaffUserId ?? null,
            cancelReason: row.cancelReason ?? null,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
          };
        });
    }),

  commercialDetails: requireAnyStaffRole(["admin", "sales_coordinator", "sales_person"])
    .input(z.object({ orderId: z.number().int().positive() }).strict())
    .query(async ({ input, ctx }) => {
      const [order] = await db
        .select()
        .from(schema.doorOrders)
        .where(eq(schema.doorOrders.id, input.orderId))
        .limit(1);

      if (!order) {
        throw new TRPCError({ code: "NOT_FOUND", message: "الطلب غير موجود" });
      }
      if (!orderVisibleTo(await orderVisibilityScope(ctx.staff), order)) {
        throw new TRPCError({ code: "FORBIDDEN", message: "هذا الطلب ليس من طلباتك؛ يرى المندوب الطلبات التي أنشأها فقط" });
      }

      let bomReadiness:
        | { ready: true; bound: boolean; ruleSetId: number; version: number; lineageCode: string; lineCount: number }
        | { ready: false; bound: boolean; message: string };
      try {
        bomReadiness = await db.transaction((tx) => previewOrderBomReadiness(tx, order.id));
      } catch (error) {
        bomReadiness = {
          ready: false,
          bound: false,
          message: error instanceof Error ? error.message : "تعذر تقييم جاهزية قواعد المواد",
        };
      }

      const specContext = manufacturingSpecContext(order.commercialStatus);
      const detailSettings = await getFactorySettings();
      const detailAlerts = await materialAlertsForOrders([order], detailSettings.approvalAdvanceGate);
      let money: Awaited<ReturnType<typeof readApprovalMoney>> | null = null;
      let earlyRelease: { releasedAt: number; reason: string | null; remainingMinor: string | null } | null = null;
      try {
        money = await db.transaction((tx) => readApprovalMoney(tx, order));
        const [release] = await db.transaction((tx) =>
          tx
            .select({
              releasedAt: schema.commercialReleases.releasedAt,
              releasedBeforeFullPayment: schema.commercialReleases.releasedBeforeFullPayment,
              overrideReason: schema.commercialReleases.overrideReason,
            })
            .from(schema.commercialReleases)
            .where(eq(schema.commercialReleases.doorOrderId, order.id))
            .limit(1)
        );
        if (release?.releasedBeforeFullPayment) {
          const total = money.totalMinor == null ? null : BigInt(money.totalMinor);
          const confirmed = money.confirmedMinor == null ? null : BigInt(money.confirmedMinor);
          earlyRelease = {
            releasedAt: Number(release.releasedAt),
            reason: release.overrideReason ?? null,
            remainingMinor:
              total != null && confirmed != null ? (total > confirmed ? total - confirmed : 0n).toString() : null,
          };
        }
      } catch {
        money = money ?? null;
      }
      return {
        id: order.id,
        canonicalNumber: order.canonicalNumber,
        customerName: order.customerName,
        customerPhone: order.customerPhone,
        customerEmail: order.customerEmail,
        productId: order.productId,
        productName: order.productName,
        totalDoors: order.totalDoors,
        basePrice: order.basePrice,
        totalPrice: order.totalPrice,
        commercialStatus: order.commercialStatus,
        materialState: order.materialState,
        acceptedTotalMinor: order.acceptedTotalMinor ? order.acceptedTotalMinor.toString() : null,
        approvedBomRuleSetId: order.approvedBomRuleSetId,
        dimensions: typeof order.dimensions === "string" ? JSON.parse(order.dimensions || "{}") : order.dimensions,
        selections: typeof order.selections === "string" ? JSON.parse(order.selections || "{}") : order.selections,
        notes: order.notes ?? null,
        priority: order.priority,
        manufacturingProblems: manufacturingApprovalProblems(order, specContext),
        legacyNotes: legacyFrameColorNotes(order, specContext),
        bomReadiness,
        materialAlerts: detailAlerts.get(order.id) ?? [],
        contractTotalMinor: order.contractTotalMinor != null ? order.contractTotalMinor.toString() : null,
        money,
        earlyRelease,
        rejectionReason: order.rejectionReason ?? null,
        rejectedAt: order.rejectedAt ?? null,
        cancelReason: order.cancelReason ?? null,
        subSelections:
          typeof order.subSelections === "string" ? JSON.parse(order.subSelections || "{}") : order.subSelections,
        approvalAdvanceGate: detailSettings.approvalAdvanceGate,
        createdAt: order.createdAt,
        updatedAt: order.updatedAt,
      };
    }),

  // Get all orders (admin only)
  list: adminProcedure
    .input(
      z
        .object({
          status: z
            .enum([
              "new",
              "reviewing",
              "confirmed",
              "in_production",
              "ready",
              "delivered",
              "cancelled",
            ])
            .nullable()
            .optional(),
        })
        .optional()
    )
    .query(async ({ input }) => {
      const orders = await db.query.doorOrders.findMany({
        orderBy: [desc(schema.doorOrders.createdAt)],
        where: input?.status
          ? eq(schema.doorOrders.status, input.status)
          : ne(schema.doorOrders.status, "cancelled"),
      });
      return orders.map((order) => ({
        ...order,
        sizes: typeof (order as any).dimensions === "string"
          ? JSON.parse((order as any).dimensions || "{}")
          : (order as any).dimensions,
        options: typeof (order as any).selections === "string"
          ? JSON.parse((order as any).selections || "{}")
          : (order as any).selections,
      }));
    }),

  // Dashboard statistics (admin only)
  stats: adminProcedure.query(async () => {
    const allOrders = await db.query.doorOrders.findMany({
      orderBy: [desc(schema.doorOrders.createdAt)],
    });

    // Status counts
    const statusCounts: Record<string, number> = {};
    for (const o of allOrders)
      statusCounts[o.status] = (statusCounts[o.status] ?? 0) + 1;

    // Monthly aggregation — last 7 months
    const ARABIC_MONTHS = [
      "يناير",
      "فبراير",
      "مارس",
      "أبريل",
      "مايو",
      "يونيو",
      "يوليو",
      "أغسطس",
      "سبتمبر",
      "أكتوبر",
      "نوفمبر",
      "ديسمبر",
    ];
    const EN_MONTHS = [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
    ];
    const now = new Date();
    const monthlyMap: Record<
      string,
      { revenue: number; orders: number; month: string; monthEn: string }
    > = {};
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      monthlyMap[key] = {
        revenue: 0,
        orders: 0,
        month: ARABIC_MONTHS[d.getMonth()],
        monthEn: EN_MONTHS[d.getMonth()],
      };
    }
    for (const o of allOrders) {
      const d = new Date(o.createdAt);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      if (monthlyMap[key]) {
        monthlyMap[key].revenue += o.totalPrice;
        monthlyMap[key].orders += 1;
      }
    }

    const totalRevenue = allOrders.reduce((s, o) => s + o.totalPrice, 0);
    const totalOrders = allOrders.length;
    const currentKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const cm = monthlyMap[currentKey];

    return {
      totalRevenue,
      totalOrders,
      avgOrderValue:
        totalOrders > 0 ? Math.round(totalRevenue / totalOrders) : 0,
      thisMonthRevenue: cm?.revenue ?? 0,
      thisMonthOrders: cm?.orders ?? 0,
      statusCounts,
      monthly: Object.values(monthlyMap),
      recentOrders: allOrders.slice(0, 20),
    };
  }),

  // Get single order (admin only)
  getById: adminProcedure
    .input(z.object({ id: z.number() }))
    .query(async ({ input }) => {
      const order = await db.query.doorOrders.findFirst({
        where: eq(schema.doorOrders.id, input.id),
      });
      if (!order) throw new TRPCError({ code: "NOT_FOUND" });
      return {
        ...order,
        sizes: typeof (order as any).dimensions === "string"
          ? JSON.parse((order as any).dimensions || "{}")
          : (order as any).dimensions,
        options: typeof (order as any).selections === "string"
          ? JSON.parse((order as any).selections || "{}")
          : (order as any).selections,
      };
    }),

  // Update order status (admin only)
  updateStatus: adminProcedure
    .input(
      z.object({
        id: z.number(),
        status: z.enum([
          "new",
          "reviewing",
          "confirmed",
          "in_production",
          "ready",
          "delivered",
          "cancelled",
        ]),
      })
    )
    .mutation(async ({ input }) => {
      let result;
      try {
        result = await db.transaction((tx) =>
          applyLegacyDoorStatus(tx, input.id, input.status)
        );
      } catch (error) {
        if (error instanceof CommercialOrderError) {
          throw new TRPCError({ code: error.code, message: error.message });
        }
        throw error;
      }
      if (result.invoiceAllowed) {
        createInvoiceFromOrder(input.id).catch(() => {
          /* الخطأ يُحفظ في سجل الفاتورة */
        });
      }
      return { success: true };
    }),

  // Delete order (admin only)
  delete: adminProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input }) => {
      try {
        await db.transaction((tx) => deleteDoorOrderIfEligible(tx, input.id));
      } catch (error) {
        if (error instanceof CommercialOrderError) {
          throw new TRPCError({ code: error.code, message: error.message });
        }
        throw error;
      }
      return { success: true };
    }),

  // Dashboard KPIs — aggregates from all admin tables
  kpis: adminProcedure.query(async () => {
    const [
      distributorRows,
      complaintRows,
      workOrderRows,
      qcRows,
      packingRows,
      reviewRows,
      doorOrderRows,
      inventoryRows,
    ] = await Promise.all([
      db.query.distributors.findMany({ columns: { status: true } }),
      db.query.complaints.findMany({ columns: { status: true } }),
      db.query.workOrders.findMany({ columns: { status: true } }),
      db.query.qcInspections.findMany({ columns: { result: true } }),
      db.query.packingOrders.findMany({ columns: { packingStatus: true } }),
      db.query.postOrderReviews.findMany({
        columns: { status: true, clientRating: true },
      }),
      db.query.doorOrders.findMany({ columns: { status: true } }),
      db.query.inventoryItems.findMany({ columns: { currentQty: true, minQty: true } }),
    ]);

    const activeDistributors = distributorRows.filter(
      d => d.status === "active"
    ).length;
    const pendingDistributors = distributorRows.filter(
      d => d.status === "pending"
    ).length;
    const openComplaints = complaintRows.filter(
      c => c.status === "open" || c.status === "under_review"
    ).length;
    const inProductionWorkOrders = workOrderRows.filter(
      w => w.status === "in_progress"
    ).length;
    const qcTotal = qcRows.length;
    const qcPass = qcRows.filter(q => q.result === "pass").length;
    const qcPassRate = qcTotal > 0 ? Math.round((qcPass / qcTotal) * 100) : 0;
    const pendingQc = qcRows.filter(q => q.result === "pending").length;
    const pendingPacking = packingRows.filter(
      p => p.packingStatus === "pending"
    ).length;
    const pendingReviews = reviewRows.filter(
      r => r.status === "pending_review"
    ).length;
    const avgReviewRating =
      reviewRows.length > 0
        ? Math.round(
            (reviewRows.reduce((sum, r) => sum + r.clientRating, 0) /
              reviewRows.length) *
              10
          ) / 10
        : 0;

    const activeOrdersCount = doorOrderRows.filter(
      o => o.status !== "delivered" && o.status !== "cancelled"
    ).length;
    const inventoryTotalItems = inventoryRows.length;
    const inventoryLowStockAlerts = inventoryRows.filter(
      item => item.currentQty <= item.minQty
    ).length;

    return {
      activeDistributors,
      pendingDistributors,
      openComplaints,
      inProductionWorkOrders,
      qcPassRate,
      qcTotal,
      pendingQc,
      pendingPacking,
      pendingReviews,
      avgReviewRating,
      activeOrdersCount,
      inventoryTotalItems,
      inventoryLowStockAlerts,
    };
  }),

  // Update workflow stage (admin only).
  // Migration debt: this still writes legacy workflow fields only.
  // It does not change commercial_status, material_state, or canonical_number.
  updateWorkflowStage: adminProcedure
    .input(
      z.object({
        id: z.number(),
        workflowStage: z.string().max(50),
        workflowStagesData: z
          .record(
            z.string(),
            z.object({
              status: z.enum([
                "pending",
                "in_progress",
                "done",
                "blocked",
                "skipped",
              ]),
              completedAt: z.string().optional(),
              notes: z.string().optional(),
              assignee: z.string().optional(),
            })
          )
          .optional(),
        priority: z.enum(["normal", "urgent", "vip"]).optional(),
        expectedDelivery: z.number().optional(),
        totalDoors: z.number().int().optional(),
      })
    )
    .mutation(async ({ input }) => {
      await db.transaction(async (tx) => {
        const order = await lockLegacyOnlyOrder(tx, input.id);
        const now = Date.now();
        await tx
          .update(schema.doorOrders)
          .set({
            workflowStage: input.workflowStage,
            ...(input.workflowStagesData !== undefined && {
              workflowStagesData: input.workflowStagesData,
            }),
            ...(input.priority !== undefined && { priority: input.priority }),
            ...(input.expectedDelivery !== undefined && {
              expectedDelivery: input.expectedDelivery,
            }),
            ...(input.totalDoors !== undefined && {
              totalDoors: input.totalDoors,
            }),
            updatedAt: now,
          })
          .where(eq(schema.doorOrders.id, order.id));

        if (!order.notes?.startsWith("DIST_ORDER_ID:")) return;
        const distOrderId = parseInt(order.notes.split(" - ")[0].replace("DIST_ORDER_ID:", ""), 10);
        if (!Number.isInteger(distOrderId)) return;
        const linkedOrders = await tx
          .select({ workflowStage: schema.doorOrders.workflowStage })
          .from(schema.doorOrders)
          .where(like(schema.doorOrders.notes, `DIST_ORDER_ID:${distOrderId}%`));
        if (linkedOrders.length === 0) return;
        const itemStatuses = linkedOrders.map((row) =>
          getStatusForStage(row.workflowStage || "po_review")
        );
        let parentStatus: "confirmed" | "manufacturing" | "shipped" | "delivered" = "confirmed";
        if (itemStatuses.every((status) => status === "delivered")) parentStatus = "delivered";
        else if (itemStatuses.every((status) => status === "shipped" || status === "delivered")) {
          parentStatus = "shipped";
        } else if (itemStatuses.some((status) => status === "manufacturing" || status === "shipped" || status === "delivered")) {
          parentStatus = "manufacturing";
        }
        await tx
          .update(schema.distributorOrders)
          .set({ status: parentStatus, updatedAt: now })
          .where(eq(schema.distributorOrders.id, distOrderId));
      });
      return { success: true };
    }),

  // Update payment status (admin only).
  // Migration debt: this still writes the legacy payment label only.
  // It does not gate or perform commercial approval.
  updatePaymentStatus: adminProcedure
    .input(
      z.object({
        id: z.number(),
        paymentStatus: z.enum(["unpaid", "partial", "paid"]),
      })
    )
    .mutation(async ({ input }) => {
      await db.transaction(async (tx) => {
        const order = await lockLegacyOnlyOrder(tx, input.id);
        await tx
          .update(schema.doorOrders)
          .set({ paymentStatus: input.paymentStatus, updatedAt: Date.now() })
          .where(eq(schema.doorOrders.id, order.id));
      });
      return { success: true };
    }),

  // ── Analytics — رسوم بيانية محسّنة ──────────────────────────────────────
  analytics: adminProcedure.query(async () => {
    const allOrders = await db.query.doorOrders.findMany({
      orderBy: [desc(schema.doorOrders.createdAt)],
    });

    const now = Date.now();
    const MS_PER_DAY = 86_400_000;

    // ── Top products (last 90 days) ─────────────────────────────────────
    const cutoff90 = now - 90 * MS_PER_DAY;
    const recent90 = allOrders.filter(o => o.createdAt >= cutoff90);
    const productMap: Record<string, { orders: number; revenue: number }> = {};
    for (const o of recent90) {
      const key = o.productName ?? "غير محدد";
      if (!productMap[key]) productMap[key] = { orders: 0, revenue: 0 };
      productMap[key].orders += 1;
      productMap[key].revenue += o.totalPrice;
    }
    const topProducts = Object.entries(productMap)
      .map(([name, v]) => ({ name, ...v }))
      .sort((a, b) => b.orders - a.orders)
      .slice(0, 8);

    // ── Daily trend — last 30 days ───────────────────────────────────────
    const daily: { date: string; orders: number; revenue: number }[] = [];
    for (let i = 29; i >= 0; i--) {
      const dayStart = new Date(now - i * MS_PER_DAY);
      dayStart.setHours(0, 0, 0, 0);
      const dayEnd = dayStart.getTime() + MS_PER_DAY;
      const dayOrders = allOrders.filter(
        o => o.createdAt >= dayStart.getTime() && o.createdAt < dayEnd
      );
      daily.push({
        date: dayStart.toLocaleDateString("ar-SA", {
          month: "short",
          day: "numeric",
        }),
        orders: dayOrders.length,
        revenue: dayOrders.reduce((s, o) => s + o.totalPrice, 0),
      });
    }

    // ── Avg order value by month (last 6 months) ─────────────────────────
    const avgByMonth: { month: string; avg: number; orders: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now);
      d.setMonth(d.getMonth() - i, 1);
      d.setHours(0, 0, 0, 0);
      const nextMonth = new Date(d);
      nextMonth.setMonth(nextMonth.getMonth() + 1);
      const bucket = allOrders.filter(
        o => o.createdAt >= d.getTime() && o.createdAt < nextMonth.getTime()
      );
      const avg =
        bucket.length > 0
          ? Math.round(
              bucket.reduce((s, o) => s + o.totalPrice, 0) / bucket.length
            )
          : 0;
      avgByMonth.push({
        month: d.toLocaleDateString("ar-SA", {
          month: "short",
          year: "numeric",
        }),
        avg,
        orders: bucket.length,
      });
    }

    // ── Selection frequency (top-10 most chosen option values) ───────────
    const selFreq: Record<string, number> = {};
    for (const o of recent90) {
      const sels = o.selections as Record<string, string> | null;
      if (!sels) continue;
      for (const val of Object.values(sels)) {
        if (!val || val === "false") continue;
        selFreq[val] = (selFreq[val] ?? 0) + 1;
      }
    }
    const topSelections = Object.entries(selFreq)
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    // ── Status funnel ─────────────────────────────────────────────────────
    const FUNNEL_LABELS: Record<string, string> = {
      new: "جديد",
      reviewing: "قيد المراجعة",
      confirmed: "مؤكد",
      in_production: "قيد التصنيع",
      ready: "جاهز",
      delivered: "تم التسليم",
      cancelled: "ملغي",
    };
    const statusCounts: Record<string, number> = {};
    for (const o of allOrders) {
      statusCounts[o.status] = (statusCounts[o.status] ?? 0) + 1;
    }
    const funnel = Object.entries(FUNNEL_LABELS).map(([status, label]) => ({
      status,
      label,
      count: statusCounts[status] ?? 0,
    }));

    // ── Summary KPIs ──────────────────────────────────────────────────────
    const totalRevenue = allOrders.reduce((s, o) => s + o.totalPrice, 0);
    const totalOrders = allOrders.length;
    const avgOrderValue =
      totalOrders > 0 ? Math.round(totalRevenue / totalOrders) : 0;

    // Orders this week vs last week
    const weekAgo = now - 7 * MS_PER_DAY;
    const twoWeeksAgo = now - 14 * MS_PER_DAY;
    const thisWeek = allOrders.filter(o => o.createdAt >= weekAgo).length;
    const lastWeek = allOrders.filter(
      o => o.createdAt >= twoWeeksAgo && o.createdAt < weekAgo
    ).length;
    const weeklyGrowth =
      lastWeek > 0 ? Math.round(((thisWeek - lastWeek) / lastWeek) * 100) : 0;

    return {
      topProducts,
      daily,
      avgByMonth,
      topSelections,
      funnel,
      totalRevenue,
      totalOrders,
      avgOrderValue,
      thisWeek,
      weeklyGrowth,
    };
  }),
});

// ── App Router ───────────────────────────────────────────────────────────────
export const appRouter = router({
  bom: bomRouter,
  bomRules: bomRulesRouter,
  advance: advanceRouter,
  reservation: reservationRouter,
  materialRelease: materialReleaseRouter,
  commercialRelease: commercialReleaseRouter,
  orderDoors: orderDoorsRouter,
  delivery: deliveryRouter,
  rework: reworkRouter,
  factorySettings: factorySettingsRouter,
  orders: ordersRouter,
  suppliers: suppliersRouter,
  rfq: rfqRouter,
  comments: commentsRouter,
  productOptions: productOptionsRouter,
  distributorOrders: distributorOrdersRouter,
  payments: paymentsRouter,
  zatca: zatcaRouter,
  adminAuth: adminAuthRouter,
  staffAuth: staffAuthRouter,
  staffManagement: staffManagementRouter,
  users: usersRouter,
  inventory: inventoryRouter,
  distributorsAdmin: distributorsAdminRouter,
  distributors: distributorsRouter,
  complaints: complaintsRouter,
  qc: qcRouter,
  packing: packingRouter,
  workOrders: workOrdersRouter,
  decisionLog: decisionLogRouter,
  audit: auditRouter,
  postOrderReview: postOrderReviewRouter,
  dailySummary: dailySummaryRouter,
  accounting: accountingRouter,
  purchases: purchasesRouter,
  products: productsRouter,
  production: productionRouter,
  analytics: analyticsRouter,
  customerPortal: customerPortalRouter,
});

export type AppRouter = typeof appRouter;
