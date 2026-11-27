export { catalogValueLabel, frameColorCatalogIds } from "@shared/catalog-labels";
import { catalogValueLabel, frameColorCatalogIds } from "@shared/catalog-labels";

/** Replaces catalog value ids inside a display sentence. Unknown words stay as written. */
export function labelCatalogTokens(rawCatalog: unknown, text: string): string {
  return text.replace(/[A-Za-z][A-Za-z0-9_]*/g, (token) => catalogValueLabel(rawCatalog, token));
}

/**
 * Arabic name for a stored value that may carry a trailing note, such as
 * "beige (نفس لون الباب)", or several values joined by "،". The note stays as written.
 * Values the catalog does not know stay as written.
 */
export function catalogValueLabelKeepingNote(rawCatalog: unknown, stored: string | null | undefined): string {
  if (stored == null || stored === "") return stored ?? "";
  const noteStart = stored.indexOf("(");
  const head = noteStart === -1 ? stored : stored.slice(0, noteStart);
  const note = noteStart === -1 ? "" : stored.slice(noteStart);
  const labeled = head
    .split("،")
    .map((part) => {
      const key = part.trim();
      if (key === "") return part;
      const label = catalogValueLabel(rawCatalog, key);
      return part.replace(key, () => label);
    })
    .join("،");
  return `${labeled}${note}`;
}

/** Choices of the frame_color group, or null when the catalog has no such group. */
export function frameColorChoices(rawCatalog: unknown): Array<{ id: string; label: string }> | null {
  const ids = frameColorCatalogIds(rawCatalog);
  if (!ids) return null;
  return ids.map((id) => ({ id, label: catalogValueLabel(rawCatalog, id) }));
}
