import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
import * as schema from "../drizzle/schema.js";
import { db } from "./db.js";
import { getFactorySettings } from "./factory-settings.js";

/**
 * Sales-person visibility (phase 2, salesPersonVisibility). With "own", a staff user whose roles
 * include sales_person but neither sales_coordinator nor admin sees only the orders they created.
 * Orders without a creator (created before phase 2) are not shown to such a user. Enforced on the
 * server for every list, detail and command a sales person can reach.
 */
export const ORDER_NOT_VISIBLE_MESSAGE = "هذا الطلب ليس من طلباتك؛ يرى المندوب الطلبات التي أنشأها فقط";

export function isSalesPersonOnly(roles: readonly string[]): boolean {
  return roles.includes("sales_person") && !roles.includes("sales_coordinator") && !roles.includes("admin");
}

export type OrderVisibilityScope = { restricted: boolean; userId: number };

/** Reads the setting at decision time. */
export async function orderVisibilityScope(staff: { userId: number; roles: readonly string[] }): Promise<OrderVisibilityScope> {
  if (!isSalesPersonOnly(staff.roles)) return { restricted: false, userId: staff.userId };
  const settings = await getFactorySettings();
  return { restricted: settings.salesPersonVisibility === "own", userId: staff.userId };
}

export function orderVisibleTo(scope: OrderVisibilityScope, order: { createdByStaffUserId?: number | null }): boolean {
  if (!scope.restricted) return true;
  return order.createdByStaffUserId != null && order.createdByStaffUserId === scope.userId;
}

/** Throws FORBIDDEN when the order exists and is not visible to the caller. Creator never changes. */
export async function assertOrderVisible(
  staff: { userId: number; roles: readonly string[] },
  orderId: number
): Promise<void> {
  const scope = await orderVisibilityScope(staff);
  if (!scope.restricted) return;
  const [order] = await db
    .select({ createdByStaffUserId: schema.doorOrders.createdByStaffUserId })
    .from(schema.doorOrders)
    .where(eq(schema.doorOrders.id, orderId))
    .limit(1);
  if (!order) return; // the procedure reports NOT_FOUND itself
  if (!orderVisibleTo(scope, order)) {
    throw new TRPCError({ code: "FORBIDDEN", message: ORDER_NOT_VISIBLE_MESSAGE });
  }
}
