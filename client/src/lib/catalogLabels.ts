import { catalogGroups } from "@shared/order-specification";

/**
 * Arabic label for a stored catalog value id.
 * Uses the same catalog walk as describeOrderSpecification: enabled groups, then value id → label.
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

/** Replaces catalog value ids inside a display sentence. Unknown words stay as written. */
export function labelCatalogTokens(rawCatalog: unknown, text: string): string {
  return text.replace(/[A-Za-z][A-Za-z0-9_]*/g, (token) => catalogValueLabel(rawCatalog, token));
}
