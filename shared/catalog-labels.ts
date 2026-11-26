import { catalogGroups } from "./order-specification.js";

/**
 * Arabic label for a stored catalog value id.
 * Walks enabled catalog groups the same way describeOrderSpecification does.
 * A key the catalog does not know is returned unchanged.
 */
export function catalogValueLabel(rawCatalog: unknown, stored: string | null | undefined): string {
  if (stored == null || stored === "") return stored ?? "";
  const groups = catalogGroups(rawCatalog);
  const parts = stored.split(",");
  let replaced = false;
  const labels = parts.map((part) => {
    const key = part.trim();
    if (key === "") return part;
    for (const group of groups) {
      const match = group.values.find((value) => value.id === key);
      if (match) {
        replaced = true;
        return match.label;
      }
    }
    return key;
  });
  if (!replaced && !stored.includes(",")) return stored;
  return labels.join("، ");
}

/** Value ids of the frame_color group, or null when that group is not in the catalog. */
export function frameColorCatalogIds(rawCatalog: unknown): string[] | null {
  const group = catalogGroups(rawCatalog).find((item) => item.id === "frame_color");
  if (!group) return null;
  return group.values.map((value) => value.id);
}
