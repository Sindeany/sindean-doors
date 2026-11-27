/**
 * Material alerts shown to admin, production manager and the warehouse. Derived from the order's
 * current state on every read; nothing is stored. Alerts never block approval or production.
 */
export const BOM_RULES_NOT_BOUND_ALERT = "قواعد المواد غير مربوطة";
export const MATERIAL_SHORTAGE_ALERT = "نقص مواد";
export const AWAITING_RESERVATION_ALERT = "بانتظار حجز المواد";

export function materialAlerts(order: {
  commercialStatus: string | null;
  materialState: string | null;
  approvedBomRuleSetId: number | null;
  hasSnapshot: boolean;
  /** approvalAdvanceGate: in warn the reservation runs at once, so an empty reservation is a shortage. */
  advanceGate: "block" | "warn";
}): string[] {
  if (order.commercialStatus !== "approved" || order.materialState === "released") return [];
  if (!order.hasSnapshot) {
    return order.approvedBomRuleSetId == null ? [BOM_RULES_NOT_BOUND_ALERT] : [];
  }
  if (order.materialState === "partially_reserved") return [MATERIAL_SHORTAGE_ALERT];
  if (order.materialState === "pending_materials") {
    return [order.advanceGate === "warn" ? MATERIAL_SHORTAGE_ALERT : AWAITING_RESERVATION_ALERT];
  }
  return [];
}
