/** Pure helpers for the BOM rules page (labels and exact waste conversion). */
export type RuleKind = "fixed_per_order" | "fixed_per_door" | "linear_dimension" | "area_dimensions" | "when_selection";

export const BOM_RULE_KIND_LABELS: Record<RuleKind, string> = {
  fixed_per_order: "كمية ثابتة لكل طلب",
  fixed_per_door: "كمية ثابتة لكل باب",
  linear_dimension: "طولي حسب بُعد",
  area_dimensions: "مساحة (بُعدان)",
  when_selection: "عند اختيار معيّن",
};

/** Waste as a percentage with up to two decimals, stored as numerator / 10000. */
export function wastePercentToFraction(text: string): { numerator: number; denominator: number } | null {
  const trimmed = text.trim() || "0";
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(trimmed)) return null;
  const [whole, fraction = ""] = trimmed.split(".");
  const numerator = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return { numerator, denominator: 10000 };
}

