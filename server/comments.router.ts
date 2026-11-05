/**
 * Comments Router — نظام التعليقات داخل طلبات التسعير
 * يتيح التواصل بين الإدارة والموردين للاستفسارات وتوضيح الشروط
 *
 * Security model:
 * - listByRfq: يتطلب جلسة صالحة. هوية القارئ تُستنتج في الخادم فقط من الكوكي:
 *   جلسة مدير صالحة = كل التعليقات، جلسة مورد نشط مدعو للطلب = غير الداخلية فقط.
 *   لا يُقرأ أي حقل من العميل لتحديد الهوية أو الصلاحية.
 * - addByAdmin / delete: adminProcedure
 * - addBySupplier: supplierProcedure + دعوة مفعّلة
 */
import { TRPCError } from "@trpc/server";
import { z } from "zod/v4";
import { db, schema } from "./db.js";
import { eq, and, desc, gt } from "drizzle-orm";
import { validateAdminSession } from "./admin-sessions.js";
import {
  t,
  publicProcedure,
  adminProcedure,
  supplierProcedure,
  router,
} from "./trpc.js";

type CommentsViewer =
  | { kind: "admin" }
  | { kind: "supplier"; supplierId: number };

/**
 * Returns the viewer typed as the full union. Assigning a literal to a
 * `CommentsViewer` variable would narrow it to one member, which made the
 * middleware infer a context containing only `{ kind: "admin" }`.
 */
function toViewer(viewer: CommentsViewer): CommentsViewer {
  return viewer;
}

/**
 * Resolves the reader from server-side sessions only.
 * An admin session wins; otherwise an active supplier session is required.
 */
const commentsViewerProcedure = t.procedure.use(async ({ ctx, next }) => {
  if (ctx.adminToken && (await validateAdminSession(ctx.adminToken))) {
    return next({
      ctx: { ...ctx, commentsViewer: toViewer({ kind: "admin" }) },
    });
  }

  if (ctx.supplierToken) {
    const session = await db.query.supplierSessions.findFirst({
      where: and(
        eq(schema.supplierSessions.token, ctx.supplierToken),
        gt(schema.supplierSessions.expiresAt, Date.now())
      ),
    });
    if (session) {
      const supplier = await db.query.suppliers.findFirst({
        where: eq(schema.suppliers.id, session.supplierId),
      });
      if (supplier && supplier.status === "active") {
        return next({
          ctx: {
            ...ctx,
            commentsViewer: toViewer({ kind: "supplier", supplierId: supplier.id }),
          },
        });
      }
    }
  }

  throw new TRPCError({ code: "UNAUTHORIZED", message: "يرجى تسجيل الدخول" });
});

// ── Notification helper ───────────────────────────────────────────────────────
async function notifyAdminAboutComment(
  rfqNumber: string,
  authorName: string,
  content: string
) {
  try {
    const ownerOpenId = process.env.OWNER_OPEN_ID;
    if (!ownerOpenId) return;
    const apiUrl = process.env.BUILT_IN_FORGE_API_URL;
    const apiKey = process.env.BUILT_IN_FORGE_API_KEY;
    if (!apiUrl || !apiKey) return;
    await fetch(`${apiUrl}/v1/notification/send`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        open_id: ownerOpenId,
        title: `💬 تعليق جديد على ${rfqNumber}`,
        content: `من: ${authorName}\n${content.slice(0, 200)}`,
      }),
    });
  } catch {
    /* non-blocking */
  }
}

// ── Router ────────────────────────────────────────────────────────────────────
export const commentsRouter = router({
  // ── جلب تعليقات RFQ ────────────────────────────────────────────────────────
  // أي حقول إضافية يرسلها عميل قديم (viewerType, supplierId, ...) تُتجاهل ولا تؤثر على الصلاحية.
  listByRfq: commentsViewerProcedure
    .input(z.object({ rfqId: z.number().int().positive() }))
    .query(async ({ input, ctx }) => {
      const viewer = ctx.commentsViewer;
      const isAdminViewer = viewer.kind === "admin";

      if (viewer.kind === "supplier") {
        const invitation = await db.query.rfqInvitations.findFirst({
          where: and(
            eq(schema.rfqInvitations.rfqId, input.rfqId),
            eq(schema.rfqInvitations.supplierId, viewer.supplierId)
          ),
        });
        if (!invitation) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "غير مصرح لك بعرض تعليقات هذا الطلب",
          });
        }
      }

      const comments = await db.query.rfqComments.findMany({
        where: isAdminViewer
          ? eq(schema.rfqComments.rfqId, input.rfqId)
          : and(
              eq(schema.rfqComments.rfqId, input.rfqId),
              eq(schema.rfqComments.isInternal, 0)
            ),
        orderBy: [desc(schema.rfqComments.createdAt)],
      });

      // طبقة ثانية: لا يصل أي تعليق داخلي لغير المدير حتى لو تغيّر الاستعلام.
      const filtered = isAdminViewer
        ? comments
        : comments.filter(c => c.isInternal === 0);

      // بناء شجرة الردود
      const topLevel = filtered.filter(c => !c.parentId);
      const replies = filtered.filter(c => c.parentId);

      return topLevel.map(comment => ({
        ...comment,
        replies: replies.filter(r => r.parentId === comment.id),
      }));
    }),

  // ── إضافة تعليق من الإدارة (حماية بـ adminProcedure) ───────────────────────
  addByAdmin: adminProcedure
    .input(
      z.object({
        rfqId: z.number(),
        content: z.string().min(1).max(2000),
        isInternal: z.boolean().default(false),
        parentId: z.number().optional(),
      })
    )
    .mutation(async ({ input }) => {
      const rfq = await db.query.rfqs.findFirst({
        where: eq(schema.rfqs.id, input.rfqId),
      });
      if (!rfq)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "طلب التسعير غير موجود",
        });

      const now = Date.now();
      const [result] = await db.insert(schema.rfqComments).values({
        rfqId: input.rfqId,
        authorType: "admin",
        authorId: 0,
        authorName: "الإدارة",
        content: input.content.trim(),
        isInternal: input.isInternal ? 1 : 0,
        parentId: input.parentId || null,
        createdAt: now,
        updatedAt: now,
      });

      return { id: (result as any).insertId, success: true };
    }),

  // ── إضافة تعليق من المورد ──────────────────────────────────────────────────
  addBySupplier: supplierProcedure
    .input(
      z.object({
        rfqId: z.number(),
        content: z.string().min(1).max(2000),
        parentId: z.number().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const supplierId = (ctx as any).supplier.id as number;

      // التحقق من وجود دعوة للمورد في هذا الـ RFQ
      const invitation = await db.query.rfqInvitations.findFirst({
        where: and(
          eq(schema.rfqInvitations.rfqId, input.rfqId),
          eq(schema.rfqInvitations.supplierId, supplierId)
        ),
      });
      if (!invitation) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "غير مصرح لك بالتعليق على هذا الطلب",
        });
      }

      const supplier = await db.query.suppliers.findFirst({
        where: eq(schema.suppliers.id, supplierId),
      });
      if (!supplier || supplier.status !== "active") {
        throw new TRPCError({ code: "FORBIDDEN", message: "حسابك غير مفعّل" });
      }

      const rfq = await db.query.rfqs.findFirst({
        where: eq(schema.rfqs.id, input.rfqId),
      });

      const now = Date.now();
      const [result] = await db.insert(schema.rfqComments).values({
        rfqId: input.rfqId,
        authorType: "supplier",
        authorId: supplierId,
        authorName: supplier.companyName,
        content: input.content.trim(),
        isInternal: 0,
        parentId: input.parentId || null,
        createdAt: now,
        updatedAt: now,
      });

      if (rfq) {
        notifyAdminAboutComment(
          rfq.rfqNumber,
          supplier.companyName,
          input.content
        );
      }

      return { id: (result as any).insertId, success: true };
    }),

  // ── حذف تعليق (الإدارة فقط) ────────────────────────────────────────────────
  delete: adminProcedure
    .input(z.object({ commentId: z.number() }))
    .mutation(async ({ input }) => {
      // التحقق من وجود التعليق
      const comment = await db.query.rfqComments.findFirst({
        where: eq(schema.rfqComments.id, input.commentId),
      });
      if (!comment)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "التعليق غير موجود",
        });

      // حذف الردود أولاً ثم التعليق الأصلي
      await db
        .delete(schema.rfqComments)
        .where(eq(schema.rfqComments.parentId, input.commentId));
      await db
        .delete(schema.rfqComments)
        .where(eq(schema.rfqComments.id, input.commentId));

      return { success: true };
    }),

  // ── عدد التعليقات من الموردين ──────────────────────────────────────────────
  countSupplierComments: publicProcedure
    .input(z.object({ rfqId: z.number() }))
    .query(async ({ input }) => {
      const comments = await db.query.rfqComments.findMany({
        where: and(
          eq(schema.rfqComments.rfqId, input.rfqId),
          eq(schema.rfqComments.authorType, "supplier")
        ),
      });
      return { count: comments.length };
    }),
});
