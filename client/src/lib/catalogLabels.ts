export { catalogValueLabel, frameColorCatalogIds } from "@shared/catalog-labels";
import { catalogValueLabel, frameColorCatalogIds } from "@shared/catalog-labels";

/** Replaces catalog value ids inside a display sentence. Unknown words stay as written. */
export function labelCatalogTokens(rawCatalog: unknown, text: string): string {
  return text.replace(/[A-Za-z][A-Za-z0-9_]*/g, (token) => catalogValueLabel(rawCatalog, token));
}

/** Choices of the frame_color group, or null when the catalog has no such group. */
export function frameColorChoices(rawCatalog: unknown): Array<{ id: string; label: string }> | null {
  const ids = frameColorCatalogIds(rawCatalog);
  if (!ids) return null;
  return ids.map((id) => ({ id, label: catalogValueLabel(rawCatalog, id) }));
}
