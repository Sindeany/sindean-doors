import { TRPCError } from "@trpc/server";
import { z } from "zod/v4";
import { db } from "./db.js";
import {
  MaterialReleaseError,
  materialReleaseStatus,
  readMaterialReleaseDeskDetails,
  readMaterialReleaseQueue,
  releaseMaterials,
} from "./material-release.js";
import { requireAnyStaffRole, requireStaffRole, router } from "./trpc.js";
import { getFactorySettings } from "./factory-settings.js";
import { materialAlertsForOrders, runMaterialAutoflow } from "./material-autoflow.js";

const orderId = z.number().int().positive();
const idempotencyKey = z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{7,63}$/);

function rethrow(error: unknown): never {
  if (error instanceof MaterialReleaseError) {
    throw new TRPCError({ code: error.code, message: error.message });
  }
  throw error;
}

export const materialReleaseRouter = router({
  /**
   * Manual fallback for the automatic preparation after approval: bind rules when approval ran
   * without them, freeze the snapshot, reserve stock. Idempotent; never issues stock.
   */
  prepare: requireAnyStaffRole(["admin", "production_manager", "stock_manager"])
    .input(z.object({ orderId }).strict())
    .mutation(({ input, ctx }) => runMaterialAutoflow(input.orderId, ctx.staff.userId)),

  release: requireStaffRole("stock_manager")
    .input(z.object({ orderId, idempotencyKey }).strict())
    .mutation(async ({ input, ctx }) => {
      try {
        const settings = await getFactorySettings();
        return await releaseMaterials(ctx.staff, input.orderId, input.idempotencyKey, Date.now(), {
          advanceGate: settings.approvalAdvanceGate,
        });
      } catch (error) {
        rethrow(error);
      }
    }),

  status: requireAnyStaffRole(["admin", "stock_manager", "production_manager", "sales_coordinator"])
    .input(z.object({ orderId }).strict())
    .query(async ({ input }) => {
      try {
        return await materialReleaseStatus(input.orderId);
      } catch (error) {
        rethrow(error);
      }
    }),

  queue: requireAnyStaffRole(["stock_manager", "admin", "production_manager"])
    .input(
      z
        .object({
          status: z
            .enum(["all", "ready_for_release", "pending_reservation", "partially_reserved", "released"])
            .optional(),
          search: z.string().optional(),
        })
        .optional()
    )
    .query(async ({ input }) => {
      try {
        const orders = await readMaterialReleaseQueue(db, input);
        const settings = await getFactorySettings();
        const alerts = await materialAlertsForOrders(orders, settings.approvalAdvanceGate);
        return { orders: orders.map((order) => ({ ...order, alerts: alerts.get(order.id) ?? [] })) };
      } catch (error) {
        rethrow(error);
      }
    }),

  deskDetails: requireAnyStaffRole(["admin", "stock_manager", "production_manager", "sales_coordinator"])
    .input(
      z
        .object({
          orderId: z.number().int().positive().optional(),
          canonicalNumber: z.string().trim().optional(),
        })
        .refine(
          (data) => data.orderId != null || (data.canonicalNumber != null && data.canonicalNumber.length > 0),
          { message: "يرجى تحديد رقم الطلب أو الرقم المرجعي" }
        )
    )
    .query(async ({ input }) => {
      try {
        const settings = await getFactorySettings();
        return await readMaterialReleaseDeskDetails(db, input, settings.approvalAdvanceGate);
      } catch (error) {
        rethrow(error);
      }
    }),
});
