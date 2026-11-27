import { getFactorySettings } from "./factory-settings.js";
import { TRPCError } from "@trpc/server";
import { z } from "zod/v4";
import { db } from "./db.js";
import {
  DeliveryDomainError,
  conflictFromDeliveryDatabaseError,
  readDeliveryQueue,
  readOrderDeliveryStatus,
  recordDelivery,
} from "./delivery.js";
import { requireAnyStaffRole, requireStaffRole, router } from "./trpc.js";

const orderId = z.number().int().positive();

function rethrow(error: unknown): never {
  if (error instanceof DeliveryDomainError) {
    throw new TRPCError({ code: error.code, message: error.message });
  }
  const mapped = conflictFromDeliveryDatabaseError(error);
  if (mapped) {
    throw new TRPCError({ code: mapped.code, message: mapped.message });
  }
  throw error;
}

export const deliveryRouter = router({
  queue: requireAnyStaffRole(["admin", "production_manager"])
    .input(
      z
        .object({
          search: z.string().optional(),
          filter: z.enum(["all", "ready", "partial", "completed", "not_ready"]).optional(),
        })
        .optional()
    )
    .query(async ({ input }) => {
      try {
        const settings = await getFactorySettings();
        const orders = await readDeliveryQueue(db, input, settings.productionMaterialGate);
        return { orders };
      } catch (error) {
        rethrow(error);
      }
    }),

  getStatus: requireAnyStaffRole(["admin", "production_manager"])
    .input(z.object({ orderId }).strict())
    .query(async ({ input }) => {
      try {
        const settings = await getFactorySettings();
        return await readOrderDeliveryStatus(db, input.orderId, settings.productionMaterialGate);
      } catch (error) {
        rethrow(error);
      }
    }),

  record: requireStaffRole("production_manager")
    .input(
      z
        .object({
          orderId,
          doorIds: z.array(z.number().int().positive()).min(1, "يجب تحديد باب واحد على الأقل"),
          recipientName: z.string().min(1, "اسم المستلم مطلوب"),
          recipientPhone: z.string().min(1, "رقم هاتف المستلم مطلوب"),
          recipientType: z
            .enum(["customer", "representative", "driver", "contractor"])
            .optional()
            .default("customer"),
          proofOfDeliveryType: z
            .enum(["signature", "signed_receipt", "photo", "otp"])
            .optional()
            .default("signature"),
          proofOfDeliveryRef: z.string().optional().nullable(),
          deliveredAt: z.number().int().positive().optional(),
          notes: z.string().optional().nullable(),
          idempotencyKey: z.string().min(16).max(64),
        })
        .strict()
    )
    .mutation(async ({ input, ctx }) => {
      try {
        const settings = await getFactorySettings();
        return await db.transaction(async (tx) => {
          return await recordDelivery(
            tx,
            {
              orderId: input.orderId,
              doorIds: input.doorIds,
              recipientName: input.recipientName,
              recipientPhone: input.recipientPhone,
              recipientType: input.recipientType,
              proofOfDeliveryType: input.proofOfDeliveryType,
              proofOfDeliveryRef: input.proofOfDeliveryRef,
              deliveredAt: input.deliveredAt,
              notes: input.notes,
              idempotencyKey: input.idempotencyKey,
            },
            { userId: ctx.staff.userId },
            settings.productionMaterialGate
          );
        });
      } catch (error) {
        rethrow(error);
      }
    }),
});
