import { TRPCError } from "@trpc/server";
import { z } from "zod/v4";
import { db } from "./db.js";
import {
  OrderDoorDomainError,
  ensureOrderDoors,
  listOrderDoors,
  inspectHistoricalOrderDoors,
  type DoorSpecificationInput,
} from "./order-doors.js";
import { requireAnyStaffRole, router, staffProcedure } from "./trpc.js";

const orderId = z.number().int().positive();

function rethrow(error: unknown): never {
  if (error instanceof OrderDoorDomainError) {
    throw new TRPCError({ code: error.code, message: error.message });
  }
  throw error;
}

const doorSpecSchema = z.object({
  model: z.string().optional(),
  width: z.number().positive(),
  height: z.number().positive(),
  direction: z.enum(["right", "left", "universal", "none"]).optional(),
  doorColor: z.string().optional().nullable(),
  frameColor: z.string().optional().nullable(),
  frameType: z.string().optional().nullable(),
  edgeType: z.string().optional().nullable(),
  lockType: z.string().optional().nullable(),
  hingeType: z.string().optional().nullable(),
  location: z.string().optional().nullable(),
  quantity: z.number().int().positive().optional(),
  specialReqs: z.string().optional().nullable(),
});

export const orderDoorsRouter = router({
  listByOrderId: staffProcedure
    .input(z.object({ orderId }).strict())
    .query(async ({ input }) => {
      try {
        const doors = await listOrderDoors(db, input.orderId);
        return { doors };
      } catch (error) {
        rethrow(error);
      }
    }),

  inspectHistorical: requireAnyStaffRole(["admin", "sales_coordinator", "production_manager"])
    .input(z.object({ orderId }).strict())
    .query(async ({ input }) => {
      try {
        return await inspectHistoricalOrderDoors(db, input.orderId);
      } catch (error) {
        rethrow(error);
      }
    }),

  register: requireAnyStaffRole(["admin", "sales_coordinator", "production_manager"])
    .input(
      z
        .object({
          orderId,
          doors: z.array(doorSpecSchema).min(1),
        })
        .strict()
    )
    .mutation(async ({ input, ctx }) => {
      try {
        return await db.transaction(async (tx) => {
          return await ensureOrderDoors(tx, input.orderId, input.doors as DoorSpecificationInput[], {
            actorStaffUserId: ctx.staff.userId,
          });
        });
      } catch (error) {
        rethrow(error);
      }
    }),
});
