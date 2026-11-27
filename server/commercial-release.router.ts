import { TRPCError } from "@trpc/server";
import { z } from "zod/v4";
import { db } from "./db.js";
import {
  CommercialReleaseError,
  issueCommercialRelease,
  readCommercialReleaseEligibility,
  readCommercialReleaseQueue,
} from "./commercial-release.js";
import { requireAnyStaffRole, requireStaffRole, router } from "./trpc.js";
import { getFactorySettings } from "./factory-settings.js";
import { eq } from "drizzle-orm";
import * as schema from "../drizzle/schema.js";

const orderId = z.number().int().positive();
const idempotencyKey = z.string().trim().min(36).max(64);

function rethrow(error: unknown): never {
  if (error instanceof CommercialReleaseError) {
    throw new TRPCError({ code: error.code, message: error.message });
  }
  throw error;
}

export const commercialReleaseRouter = router({
  queue: requireAnyStaffRole(["admin", "sales_coordinator"])
    .input(
      z
        .object({
          search: z.string().optional(),
          filter: z.enum(["all", "eligible", "released", "ineligible"]).optional(),
        })
        .optional()
    )
    .query(async ({ input }) => {
      try {
        const settings = await getFactorySettings();
        const orders = await readCommercialReleaseQueue(db, input, settings.productionMaterialGate);
        return { orders };
      } catch (error) {
        rethrow(error);
      }
    }),

  issue: requireStaffRole("sales_coordinator")
    .input(
      z
        .object({
          orderId,
          idempotencyKey,
          notes: z.string().max(1000).optional(),
        })
        .strict()
    )
    .mutation(async ({ input, ctx }) => {
      try {
        const settings = await getFactorySettings();
        return await issueCommercialRelease(db, ctx.staff, input, settings.productionMaterialGate);
      } catch (error) {
        rethrow(error);
      }
    }),

  /**
   * Admin release before full confirmed payment (releaseBeforeFullPayment = admin_with_reason).
   * Written reason of 10+ characters, audited. QC, production, door counts and the one-release
   * rule are checked exactly as for the normal release.
   */
  issueBeforeFullPayment: requireStaffRole("admin")
    .input(
      z
        .object({
          orderId,
          idempotencyKey,
          reason: z.string().trim().min(10, "سبب الإفراج قبل السداد مطلوب (10 أحرف على الأقل)").max(1000),
          notes: z.string().max(1000).optional(),
        })
        .strict()
    )
    .mutation(async ({ input, ctx }) => {
      const settings = await getFactorySettings();
      if (settings.releaseBeforeFullPayment !== "admin_with_reason") {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "الإفراج قبل السداد الكامل ممنوع في إعدادات المصنع",
        });
      }
      try {
        return await issueCommercialRelease(
          db,
          ctx.staff,
          { orderId: input.orderId, idempotencyKey: input.idempotencyKey, notes: input.notes },
          settings.productionMaterialGate,
          { reason: input.reason }
        );
      } catch (error) {
        rethrow(error);
      }
    }),

  eligibility: requireAnyStaffRole(["admin", "sales_coordinator"])
    .input(z.object({ orderId }).strict())
    .query(async ({ input }) => {
      try {
        const settings = await getFactorySettings();
        return await readCommercialReleaseEligibility(db, input.orderId, settings.productionMaterialGate);
      } catch (error) {
        rethrow(error);
      }
    }),

  getByOrderId: requireAnyStaffRole(["admin", "sales_coordinator"])
    .input(z.object({ orderId }).strict())
    .query(async ({ input }) => {
      const [release] = await db
        .select()
        .from(schema.commercialReleases)
        .where(eq(schema.commercialReleases.doorOrderId, input.orderId))
        .limit(1);
      if (!release) return null;
      return {
        id: release.id,
        doorOrderId: release.doorOrderId,
        releasedByStaffUserId: release.releasedByStaffUserId,
        releasedAt: release.releasedAt,
        idempotencyKey: release.idempotencyKey,
        notes: release.notes,
        acceptedTotalMinor: release.acceptedTotalMinor.toString(),
        paidTotalMinor: release.paidTotalMinor.toString(),
        releasedBeforeFullPayment: Boolean(release.releasedBeforeFullPayment),
        overrideReason: release.overrideReason ?? null,
        createdAt: release.createdAt,
      };
    }),
});
