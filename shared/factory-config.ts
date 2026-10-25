/**
 * Shared factory-order configuration contract.
 * Selection and dimension keys use the same machine-key rule the BOM engine uses.
 * Display labels stay separate and are never rewritten into these keys.
 * Physical dimensions may be fractional. This module does not round them.
 */

export const MAX_ORDER_DIMENSION = 1_000_000_000;

const SAFE_CONFIG_KEY = /^(?!__)[A-Za-z][A-Za-z0-9_]{0,63}$/;

/** Own-property names that are ambiguous even when they match the character rule. */
const RESERVED_CONFIG_KEYS = new Set(["prototype", "constructor"]);

export function isSafeConfigKey(key: string): boolean {
  return SAFE_CONFIG_KEY.test(key) && !RESERVED_CONFIG_KEYS.has(key);
}

/** A persisted physical measurement: finite, positive, and inside the BOM ceiling. */
export function isStoredPhysicalDimension(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value > 0 &&
    value <= MAX_ORDER_DIMENSION
  );
}

export type FactoryConfigIssue = {
  field: string;
  message: string;
};

function keyMessage(field: string): string {
  return `مفتاح التكوين غير صالح: ${field}. استخدم معرف الكتالوج كما هو: حرف إنجليزي ثم أحرف أو أرقام أو _ فقط، بدون مسافات أو رموز، وبدون __proto__ أو prototype أو constructor.`;
}

function dimensionMessage(field: string): string {
  return `البعد ${field} يجب أن يكون عدداً موجباً منتهياً حتى ${MAX_ORDER_DIMENSION} بلا تقريب أو قص.`;
}

/**
 * Structural checks for a new canonical order.
 * Does not read published BOM rules and does not change the submitted values.
 */
export function factoryConfigIssues(input: {
  selections: Record<string, unknown>;
  subSelections: Record<string, unknown>;
  dimensions?: Record<string, unknown> | null;
}): FactoryConfigIssue[] {
  const issues: FactoryConfigIssue[] = [];

  for (const [key, value] of Object.entries(input.selections)) {
    if (!isSafeConfigKey(key)) {
      issues.push({ field: `selections.${key}`, message: keyMessage(`selections.${key}`) });
    }
    if (typeof value !== "string") {
      issues.push({
        field: `selections.${key}`,
        message: `قيمة الاختيار selections.${key} يجب أن تبقى نصاً كما أُدخلت.`,
      });
    }
  }

  for (const [groupId, group] of Object.entries(input.subSelections)) {
    if (!isSafeConfigKey(groupId)) {
      issues.push({
        field: `subSelections.${groupId}`,
        message: keyMessage(`subSelections.${groupId}`),
      });
    }
    if (!group || typeof group !== "object" || Array.isArray(group)) continue;
    for (const subId of Object.keys(group)) {
      if (!isSafeConfigKey(subId)) {
        issues.push({
          field: `subSelections.${groupId}.${subId}`,
          message: keyMessage(`subSelections.${groupId}.${subId}`),
        });
      }
    }
  }

  if (input.dimensions != null) {
    for (const [key, value] of Object.entries(input.dimensions)) {
      if (!isSafeConfigKey(key)) {
        issues.push({ field: `dimensions.${key}`, message: keyMessage(`dimensions.${key}`) });
      }
      if (!isStoredPhysicalDimension(value)) {
        issues.push({ field: `dimensions.${key}`, message: dimensionMessage(`dimensions.${key}`) });
      }
    }
  }

  return issues;
}
