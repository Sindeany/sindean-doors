import { BOM_RULES_NOT_BOUND_ALERT, MATERIAL_SHORTAGE_ALERT } from "@shared/material-alerts";
import { materialStateLabelAr } from "@shared/status-labels";

/** Shown before approval, in place of the old "payments desk fixes the total" line. */
export const CONTRACT_TOTAL_FIXED_ON_APPROVAL_AR = "يُثبَّت الإجمالي التعاقدي تلقائياً عند الاعتماد";

export const MATERIALS_FULLY_RESERVED_AR = "محجوز بالكامل";
export const MATERIALS_PARTIAL_SHORTAGE_AR = "حجز جزئي (نقص)";

/**
 * Actual material outcome after commercial approval.
 * Fully reserved and a partial shortage win over the unbound-rules alert.
 * Any other approved state keeps the server alert, then the state name.
 */
export function approvedMaterialsHeadline(order: {
  materialState?: string | null;
  materialAlerts?: readonly string[] | null;
  bomReady?: boolean | null;
}): string {
  const alerts = order.materialAlerts ?? [];
  if (order.materialState === "fully_reserved") return MATERIALS_FULLY_RESERVED_AR;
  if (order.materialState === "partially_reserved" || alerts.includes(MATERIAL_SHORTAGE_ALERT)) {
    return MATERIALS_PARTIAL_SHORTAGE_AR;
  }
  if (alerts.includes(BOM_RULES_NOT_BOUND_ALERT) || order.bomReady === false) {
    return BOM_RULES_NOT_BOUND_ALERT;
  }
  if (alerts.length > 0) return alerts.join("، ");
  return materialStateLabelAr(order.materialState);
}
