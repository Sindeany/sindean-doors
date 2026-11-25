/**
 * Pure helpers shared by the server and the staff desks for reading a commercial order's
 * specification. No defaults are invented: a missing value stays missing and is reported.
 */

/** Selection values that explicitly mean "no such component" (e.g. an order without a lock). */
const NO_COMPONENT_VALUE = /^(none|no|no[_-].*|without[_-]?.*|n\/a|بدون.*|لا يوجد|لا)$/i;

function selectedText(selections: Record<string, unknown> | null, key: string): string | null {
  if (!selections || !Object.prototype.hasOwnProperty.call(selections, key)) return null;
  const value = selections[key];
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed === "" || NO_COMPONENT_VALUE.test(trimmed)) return null;
  return trimmed;
}

/** Hardware the order explicitly selected, and the inventory category that must cover it. */
const HARDWARE_COVERAGE: ReadonlyArray<{ key: string; category: string; label: string }> = [
  { key: "lock", category: "lock", label: "القفل" },
  { key: "hinge", category: "hinge", label: "المفصلات" },
];

/**
 * Advisory completeness check between the order and its approved BOM snapshot.
 * "Fully reserved" only means every snapshot line is reserved; it says nothing about a component
 * the published rules never produced. When the order explicitly selects a lock or hinges but the
 * snapshot has no line of that inventory category, staff must see it instead of a plain
 * "all materials reserved". This does not change reservation or release rules.
 */
export function bomCoverageGaps(
  selections: Record<string, unknown> | null,
  snapshotCategories: readonly string[]
): string[] {
  const present = new Set(snapshotCategories);
  const gaps: string[] = [];
  for (const { key, category, label } of HARDWARE_COVERAGE) {
    const value = selectedText(selections, key);
    if (value !== null && !present.has(category)) {
      gaps.push(
        `الطلب يحدد ${label} «${value}» لكن لقطة BOM المعتمدة لا تتضمن أي بند من فئة ${label}؛ الحجز المكتمل لا يشمله`
      );
    }
  }
  return gaps;
}

/** Parses a JSON column that may arrive as an object or a JSON string. Malformed → null. */
export function jsonRecord(value: unknown): Record<string, unknown> | null {
  let candidate = value;
  if (typeof candidate === "string") {
    try {
      candidate = JSON.parse(candidate);
    } catch {
      return null;
    }
  }
  if (candidate === null || typeof candidate !== "object" || Array.isArray(candidate)) return null;
  return candidate as Record<string, unknown>;
}

// ── Catalog-driven labels and commercial "required" flags ──────────────

type CatalogGroup = {
  id: string;
  label: string;
  type: string;
  required: boolean;
  unit?: string;
  values: Array<{ id: string; label: string }>;
  sectionId: string;
};

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Enabled groups of the product options catalog (productOptions.get), flattened. */
export function catalogGroups(rawCatalog: unknown): CatalogGroup[] {
  if (!Array.isArray(rawCatalog)) return [];
  const groups: CatalogGroup[] = [];
  for (const section of rawCatalog) {
    if (!isPlainRecord(section) || section.enabled === false || typeof section.id !== "string") continue;
    if (!Array.isArray(section.groups)) continue;
    for (const group of section.groups) {
      if (!isPlainRecord(group) || group.enabled === false) continue;
      if (typeof group.id !== "string" || typeof group.label !== "string") continue;
      const values: Array<{ id: string; label: string }> = [];
      if (Array.isArray(group.values)) {
        for (const value of group.values) {
          if (isPlainRecord(value) && typeof value.id === "string") {
            values.push({ id: value.id, label: typeof value.label === "string" ? value.label : value.id });
          }
        }
      }
      groups.push({
        id: group.id,
        label: group.label,
        type: typeof group.type === "string" ? group.type : "text_input",
        required: group.required === true,
        unit: typeof group.unit === "string" ? group.unit : undefined,
        values,
        sectionId: section.id,
      });
    }
  }
  return groups;
}

const NON_DATA_TYPES = new Set(["section_header", "file_upload"]);

function isDimensionGroup(group: CatalogGroup): boolean {
  return group.type === "number_input" && group.sectionId === "dimensions";
}

/**
 * Catalog groups flagged required that the order does not answer. These are commercially required
 * by the catalog; the manufacturing-mandatory subset (width, leaf height, door color) is enforced
 * by the server at approval and work-order creation regardless of the catalog.
 */
export function catalogRequiredGaps(
  rawCatalog: unknown,
  selections: Record<string, unknown> | null,
  dimensions: Record<string, unknown> | null
): Array<{ id: string; label: string }> {
  const gaps: Array<{ id: string; label: string }> = [];
  for (const group of catalogGroups(rawCatalog)) {
    if (!group.required || NON_DATA_TYPES.has(group.type)) continue;
    if (isDimensionGroup(group)) {
      const value = dimensions?.[group.id];
      if (!(typeof value === "number" && Number.isFinite(value) && value > 0)) {
        gaps.push({ id: group.id, label: group.label });
      }
      continue;
    }
    const value = selections?.[group.id];
    if (!(typeof value === "string" && value.trim() !== "")) {
      gaps.push({ id: group.id, label: group.label });
    }
  }
  return gaps;
}

export type SpecificationRow = {
  key: string;
  label: string;
  /** Value exactly as stored (machine key or number). */
  stored: string;
  /** Catalog label for the stored value, when the catalog knows it. */
  display: string;
  kind: "dimension" | "selection";
  unit?: string;
};

/**
 * Every stored dimension and selection with its catalog label. Values are shown as stored; the
 * catalog label is added next to it, never substituted for it. Unknown keys are kept, not dropped.
 */
export function describeOrderSpecification(
  rawCatalog: unknown,
  selections: Record<string, unknown> | null,
  dimensions: Record<string, unknown> | null
): SpecificationRow[] {
  const byId = new Map(catalogGroups(rawCatalog).map((group) => [group.id, group]));
  const rows: SpecificationRow[] = [];
  for (const [key, raw] of Object.entries(dimensions ?? {})) {
    if (raw == null || raw === "") continue;
    const group = byId.get(key);
    const stored = String(raw);
    rows.push({ key, label: group?.label ?? key, stored, display: stored, kind: "dimension", unit: group?.unit ?? "سم" });
  }
  for (const [key, raw] of Object.entries(selections ?? {})) {
    if (raw == null || raw === "") continue;
    const group = byId.get(key);
    const stored = typeof raw === "string" ? raw : JSON.stringify(raw);
    const labels = stored
      .split(",")
      .map((part) => part.trim())
      .map((part) => group?.values.find((value) => value.id === part)?.label ?? part);
    rows.push({ key, label: group?.label ?? key, stored, display: labels.join("، "), kind: "selection" });
  }
  return rows;
}
