import { TRPCError } from "@trpc/server";
import { z } from "zod/v4";
import {
  AdvancePaymentError,
  CANONICAL_UUID_PATTERN,
  IDEMPOTENCY_KEY_INVALID,
  coercePositiveMinor,
  confirmOrderPayment,
  publishAdvancePolicy,
  readPendingConfirmations,
  setOrderContractTotal,
  readAdvanceEligibility,
  readPaymentDesk,
  readPaymentWorklist,
  recordConfirmedPayment,
  setOrderAcceptedTotal,
} from "./advance-payment.js";
import { db, schema } from "./db.js";
import { eq } from "drizzle-orm";
import { requireAnyStaffRole, requireStaffRole, router } from "./trpc.js";

const orderId = z.number().int().positive();

const positiveMinor = z.unknown().transform((value, ctx) => {
  try {
    return coercePositiveMinor(value);
  } catch (error) {
    ctx.addIssue({
      code: "custom",
      message: error instanceof Error ? error.message : "المبلغ غير صالح",
    });
    return z.NEVER;
  }
});

function rethrow(error: unknown): never {
  if (error instanceof AdvancePaymentError) {
    throw new TRPCError({ code: error.code, message: error.message });
  }
  throw error;
}

export const advanceRouter = router({
  currentPolicy: requireAnyStaffRole(["admin", "sales_coordinator", "stock_manager", "production_manager"])
    .query(async () => {
      const [policy] = await db
        .select({
          id: schema.advancePolicies.id,
          requiredAdvanceBps: schema.advancePolicies.requiredAdvanceBps,
          publishedAt: schema.advancePolicies.publishedAt,
          publishedByStaffUserId: schema.advancePolicies.publishedByStaffUserId,
        })
        .from(schema.advancePolicies)
        .where(eq(schema.advancePolicies.isCurrent, 1))
        .limit(1);
      return policy ?? null;
    }),

  publishPolicy: requireStaffRole("admin")
    .input(z.object({ requiredAdvanceBps: z.number().int().min(0).max(10000) }).strict())
    .mutation(async ({ input, ctx }) => {
      try {
        return await publishAdvancePolicy(ctx.staff.userId, input.requiredAdvanceBps);
      } catch (error) {
        rethrow(error);
      }
    }),

  setAcceptedTotal: requireStaffRole("sales_coordinator")
    .input(z.object({ orderId, acceptedTotalMinor: positiveMinor }).strict())
    .mutation(async ({ input, ctx }) => {
      try {
        return await setOrderAcceptedTotal(
          ctx.staff.userId,
          input.orderId,
          input.acceptedTotalMinor
        );
      } catch (error) {
        rethrow(error);
      }
    }),

  recordPayment: requireStaffRole("sales_coordinator")
    .input(
      z
        .object({
          orderId,
          amountMinor: positiveMinor,
          reference: z.string().max(128).nullable().optional(),
          idempotencyKey: z
            .string()
            .regex(CANONICAL_UUID_PATTERN, IDEMPOTENCY_KEY_INVALID),
        })
        .strict()
    )
    .mutation(async ({ input, ctx }) => {
      try {
        return await recordConfirmedPayment(
          ctx.staff.userId,
          input.orderId,
          input.amountMinor,
          input.reference,
          input.idempotencyKey
        );
      } catch (error) {
        rethrow(error);
      }
    }),

  /**
   * Read-only staff payment desk snapshot. The result is informational: the
   * mutations above re-check every condition under the order row lock.
   */
  paymentDesk: requireStaffRole("sales_coordinator")
    .input(z.object({ canonicalNumber: z.string().min(1).max(64) }).strict())
    .query(async ({ input }) => {
      try {
        return await db.transaction((tx) => readPaymentDesk(tx, input.canonicalNumber));
      } catch (error) {
        rethrow(error);
      }
    }),

  /**
   * Orders that need the sales coordinator at the payment desk (accepted total to fix, open
   * balance to collect, or financial data to verify). Read-only; mutations re-check under lock.
   */
  paymentWorklist: requireStaffRole("sales_coordinator")
    .input(z.object({ search: z.string().trim().max(64).optional() }).strict().optional())
    .query(async ({ input }) => {
      try {
        return await readPaymentWorklist(db, { search: input?.search });
      } catch (error) {
        rethrow(error);
      }
    }),

  eligibility: requireAnyStaffRole(["admin", "sales_coordinator"])
    .input(z.object({ orderId }).strict())
    .query(async ({ input }) => {
      try {
        return await readAdvanceEligibility(db, input.orderId);
      } catch (error) {
        rethrow(error);
      }
    }),
  /** Contract total before approval (editable, audited, never below recorded payments). */
  setContractTotal: requireAnyStaffRole(["sales_coordinator", "admin"])
    .input(z.object({ orderId, contractTotalMinor: positiveMinor }).strict())
    .mutation(async ({ input, ctx }) => {
      try {
        return await setOrderContractTotal(ctx.staff.userId, input.orderId, input.contractTotalMinor);
      } catch (error) {
        rethrow(error);
      }
    }),

  /** Admin payment desk: recorded payments waiting for confirmation. */
  pendingConfirmations: requireStaffRole("admin").query(async () => {
    try {
      return { rows: await readPendingConfirmations(db) };
    } catch (error) {
      rethrow(error);
    }
  }),

  /** Admin confirms one recorded payment. Idempotent per payment. */
  confirmPayment: requireStaffRole("admin")
    .input(
      z
        .object({
          paymentId: z.number().int().positive(),
          note: z.string().trim().max(500).optional(),
        })
        .strict()
    )
    .mutation(async ({ input, ctx }) => {
      try {
        return await confirmOrderPayment(ctx.staff.userId, input.paymentId, input.note);
      } catch (error) {
        rethrow(error);
      }
    }),
});
