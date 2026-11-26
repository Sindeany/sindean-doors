/**
 * Pure rules for creating a work order from an approved commercial order (P0 phase 3).
 * No database access here: every function takes plain values and returns a verdict, so the
 * router can run them under the order lock and the tests can exercise them directly.
 *
 * Principles:
 *  - Door specifications come from the approved order, never from the client.
 *  - Nothing is rounded, converted or defaulted. Missing, conflicting or fractional data is refused.
 *  - Money is exact (bigint minor units) and fails closed when an earlier allocation is unproven.
 */
import { catalogValueLabel } from "../shared/catalog-labels.js";
import { isStoredPhysicalDimension } from "../shared/factory-config.js";
import {
  CONFIRMED_DIRECTIONS,
  CONFIRMED_EDGE_TYPES,
  CONFIRMED_FRAME_TYPES,
  MAX_FRAME_COLOR_LENGTH,
  type ManufactureConfirmationGroup,
} from "../shared/manufacture-confirmations.js";

const MAX_TEXT_LENGTH = 100;
const MAX_REPORTED_PROBLEMS = 20;
export const MAX_WORK_ORDER_NUMBER_LENGTH = 50;

export type Verdict<T> = { ok: true; value: T } | { ok: false; problems: string[] };

function hasOwn(record: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}

function asRecord(value: unknown): Record<string, unknown> | null {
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

export function capProblems(problems: string[]): string[] {
  if (problems.length <= MAX_REPORTED_PROBLEMS) return problems;
  return [
    ...problems.slice(0, MAX_REPORTED_PROBLEMS),
    `... و${problems.length - MAX_REPORTED_PROBLEMS} فروق أخرى`,
  ];
}

// ── Approved specification ─────────────────────────────────────────────

export const FRAME_COLOR_FOLLOWS_DOOR = "same_as_door";

export type FrameColorSource = "same_as_door" | "explicit";

/**
 * approval: a new order cannot be approved without frame_color.
 * work_order: an order already approved before frame_color existed may still be manufactured.
 * Every other manufacturing check is identical in both contexts.
 */
export type SpecContext = "approval" | "work_order";

export type ApprovedSpec = {
  model: string;
  width: number;
  height: number;
  doorColor: string | null;
  lockType: string | null;
  hingeType: string | null;
  /** Resolved color key. Null only for a legacy order that has no frame_color. Never same_as_door. */
  frameColor: string | null;
  frameColorSource: FrameColorSource | null;
};

function readDimension(
  dimensions: Record<string, unknown>,
  label: string,
  keys: readonly string[]
): { value: number } | { problem: string } {
  const present = keys.filter((key) => hasOwn(dimensions, key) && dimensions[key] != null);
  if (present.length === 0) {
    return { problem: `${label} غير موجود في الطلب (المفتاح ${keys.join(" أو ")})` };
  }
  const values: number[] = [];
  for (const key of present) {
    const value = dimensions[key];
    if (!isStoredPhysicalDimension(value)) {
      return { problem: `${label} في المفتاح ${key} ليس مقاساً مخزناً صالحاً (القيمة: ${String(value)})` };
    }
    values.push(value);
  }
  if (new Set(values).size > 1) {
    return { problem: `${label} متعارض بين المفاتيح ${present.join(" و")} (${values.join(" ≠ ")})` };
  }
  if (!Number.isInteger(values[0])) {
    return {
      problem: `${label} كسري (${values[0]}) ولا يمكن تسجيله في order_doors دون تقريب؛ يلزم تصحيح بيانات الطلب`,
    };
  }
  return { value: values[0] };
}

function readSelectionText(
  selections: Record<string, unknown>,
  key: string,
  label: string,
  problems: string[]
): string | null {
  if (!hasOwn(selections, key) || selections[key] == null) return null;
  const value = selections[key];
  if (typeof value !== "string") {
    problems.push(`${label} (${key}) ليس نصاً في الطلب`);
    return null;
  }
  const trimmed = value.trim();
  if (trimmed === "") return null;
  if (trimmed.length > MAX_TEXT_LENGTH) {
    problems.push(`${label} (${key}) أطول من ${MAX_TEXT_LENGTH} حرفاً`);
    return null;
  }
  return trimmed;
}

/**
 * Derives the door specification from the order. Width, door leaf height and door color are
 * required and copied exactly (no unit conversion, no rounding, no default). opening_height is
 * never used as a door height.
 *
 * frame_color is required when context is "approval" (the gate manufacturingApprovalProblems uses).
 * A newly approved order therefore always has it. context "work_order" does not add a problem when
 * frame_color is absent, so an order approved before this rule can still be manufactured. It does
 * not relax width, height, door color, or any other check. same_as_door is resolved to the door
 * color key here and is never returned as the frame color itself. The server never invents a
 * frame color when the selection is missing.
 */
export function deriveApprovedSpec(
  order: {
    productName: unknown;
    dimensions: unknown;
    selections: unknown;
  },
  context: SpecContext = "approval"
): Verdict<ApprovedSpec> {
  const problems: string[] = [];

  const model = typeof order.productName === "string" ? order.productName.trim() : "";
  if (model === "" || model.length > MAX_TEXT_LENGTH) {
    problems.push("اسم المنتج في الطلب فارغ أو أطول من 100 حرف");
  }

  const dimensions = asRecord(order.dimensions);
  let width = 0;
  let height = 0;
  if (!dimensions) {
    problems.push("مقاسات الطلب غير موجودة أو تعذر قراءتها");
  } else {
    const w = readDimension(dimensions, "عرض الباب", ["width", "door_leaf_width"]);
    if ("problem" in w) problems.push(w.problem);
    else width = w.value;
    const h = readDimension(dimensions, "طول الدرفة", ["door_leaf_height", "height"]);
    if ("problem" in h) problems.push(h.problem);
    else height = h.value;
  }

  const selections = asRecord(order.selections);
  let doorColor: string | null = null;
  let lockType: string | null = null;
  let hingeType: string | null = null;
  let frameColor: string | null = null;
  let frameColorSource: FrameColorSource | null = null;
  if (!selections) {
    problems.push("خيارات الطلب غير موجودة أو تعذر قراءتها");
  } else {
    doorColor = readSelectionText(selections, "color_choice", "لون الباب", problems);
    // Laminating applies the ordered color: a door without it cannot be manufactured, and no
    // default color may stand in for it. Lock and hinge stay optional (a door may ship without).
    if (doorColor === null && !problems.some((problem) => problem.includes("(color_choice)"))) {
      problems.push("لون الباب (color_choice) غير محدد في الطلب ولا يُستبدل بلون افتراضي");
    }
    lockType = readSelectionText(selections, "lock", "القفل", problems);
    hingeType = readSelectionText(selections, "hinge", "المفصلات", problems);
    const rawFrame = readSelectionText(selections, "frame_color", "لون الإطار", problems);
    if (rawFrame === null) {
      if (
        context === "approval" &&
        !problems.some((problem) => problem.includes("(frame_color)"))
      ) {
        problems.push("لون الإطار (frame_color) غير محدد في الطلب ولا يُستبدل بلون افتراضي");
      }
    } else if (rawFrame === FRAME_COLOR_FOLLOWS_DOOR) {
      if (doorColor) {
        frameColor = doorColor;
        frameColorSource = "same_as_door";
      }
    } else {
      frameColor = rawFrame;
      frameColorSource = "explicit";
    }
  }

  if (problems.length > 0) return { ok: false, problems };
  return {
    ok: true,
    value: { model, width, height, doorColor, lockType, hingeType, frameColor, frameColorSource },
  };
}

/**
 * Confirmation frame colors must be the resolved order color when the order stored frame_color.
 * A different value is refused and is not rewritten. A legacy order (no frame_color) keeps the
 * manager's color; same_as_door is resolved to the door color before anything is stored, and a
 * published frame_color catalog group restricts the submitted value to its keys.
 */
export function bindConfirmationFrameColors(
  groups: readonly ManufactureConfirmationGroup[],
  spec: ApprovedSpec,
  catalogFrameColorIds: readonly string[] | null
): Verdict<ManufactureConfirmationGroup[]> {
  const problems: string[] = [];
  if (spec.frameColorSource !== null && spec.frameColor) {
    groups.forEach((group, index) => {
      if (group.frameColor !== spec.frameColor) {
        problems.push(
          `مجموعة التأكيد رقم ${index + 1}: لون الإطار «${group.frameColor}» لا يطابق لون الإطار المحلول من الطلب «${spec.frameColor}» ولا يُستبدل بصمت`
        );
      }
    });
    return problems.length > 0
      ? { ok: false, problems }
      : { ok: true, value: groups.map((group) => ({ ...group })) };
  }

  const bound: ManufactureConfirmationGroup[] = [];
  groups.forEach((group, index) => {
    const submitted = group.frameColor.trim();
    if (catalogFrameColorIds && !catalogFrameColorIds.includes(submitted)) {
      problems.push(
        `مجموعة التأكيد رقم ${index + 1}: لون الإطار «${submitted}» ليس من مجموعة frame_color في كتالوج الخيارات`
      );
      return;
    }
    if (submitted === FRAME_COLOR_FOLLOWS_DOOR) {
      if (!spec.doorColor) {
        problems.push(`مجموعة التأكيد رقم ${index + 1}: لا يمكن حل «نفس لون الباب» لأن لون الباب غير محدد`);
        return;
      }
      bound.push({ ...group, frameColor: spec.doorColor });
      return;
    }
    bound.push({ ...group, frameColor: submitted });
  });
  return problems.length > 0 ? { ok: false, problems } : { ok: true, value: bound };
}

// ── Manufacture confirmations ──────────────────────────────────────────

function isOneOf<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === "string" && (list as readonly string[]).includes(value);
}

export function doorCodeFor(canonicalNumber: string, doorNumber: number): string {
  return `${canonicalNumber}-D${String(doorNumber).padStart(2, "0")}`;
}

/** Strict validation of the groups a staff member confirms. The sum must equal the contract count. */
export function parseConfirmationGroups(
  input: unknown,
  totalDoors: number
): Verdict<ManufactureConfirmationGroup[]> {
  if (!Array.isArray(input) || input.length === 0) {
    return {
      ok: false,
      problems: ["تأكيدات التصنيع (اتجاه الفتح ونوع الإطار ونوع الحافة ولون الإطار) مطلوبة عند أول تسجيل لأبواب الطلب"],
    };
  }
  const problems: string[] = [];
  const groups: ManufactureConfirmationGroup[] = [];
  let sum = 0;
  input.forEach((raw, index) => {
    const label = `مجموعة التأكيد رقم ${index + 1}`;
    const item = asRecord(raw);
    if (!item) {
      problems.push(`${label} غير صالحة`);
      return;
    }
    const { quantity, direction, frameType, edgeType, frameColor } = item;
    if (typeof quantity !== "number" || !Number.isInteger(quantity) || quantity <= 0) {
      problems.push(`${label}: الكمية يجب أن تكون عدداً صحيحاً موجباً`);
    }
    if (!isOneOf(CONFIRMED_DIRECTIONS, direction)) problems.push(`${label}: اتجاه الفتح يجب أن يكون right أو left`);
    if (!isOneOf(CONFIRMED_FRAME_TYPES, frameType)) problems.push(`${label}: نوع الإطار غير معتمد`);
    if (!isOneOf(CONFIRMED_EDGE_TYPES, edgeType)) problems.push(`${label}: نوع الحافة يجب أن يكون ABS أو film`);
    const color = typeof frameColor === "string" ? frameColor.trim() : "";
    if (color === "" || color.length > MAX_FRAME_COLOR_LENGTH) {
      problems.push(`${label}: لون الإطار مطلوب (حتى ${MAX_FRAME_COLOR_LENGTH} حرفاً)`);
    }
    if (
      typeof quantity === "number" &&
      Number.isInteger(quantity) &&
      quantity > 0 &&
      isOneOf(CONFIRMED_DIRECTIONS, direction) &&
      isOneOf(CONFIRMED_FRAME_TYPES, frameType) &&
      isOneOf(CONFIRMED_EDGE_TYPES, edgeType) &&
      color !== "" &&
      color.length <= MAX_FRAME_COLOR_LENGTH
    ) {
      sum += quantity;
      groups.push({ quantity, direction, frameType, edgeType, frameColor: color });
    }
  });
  if (problems.length === 0 && sum !== totalDoors) {
    problems.push(`مجموع كميات التأكيدات (${sum}) لا يساوي عدد أبواب العقد (${totalDoors})`);
  }
  return problems.length > 0 ? { ok: false, problems } : { ok: true, value: groups };
}

// ── Registered order_doors verification ────────────────────────────────

export type RegisteredDoorRow = {
  doorNumber: number;
  doorCode: string;
  model: string;
  width: number;
  height: number;
  direction: string;
  doorColor: string | null;
  frameColor: string | null;
  frameType: string | null;
  edgeType: string | null;
  lockType: string | null;
  hingeType: string | null;
};

function confirmationKey(direction: unknown, frameType: unknown, edgeType: unknown, frameColor: unknown): string {
  return JSON.stringify([direction, frameType, edgeType, frameColor]);
}

function describeKey(key: string): string {
  const [direction, frameType, edgeType, frameColor] = JSON.parse(key) as unknown[];
  return `${String(direction)}/${String(frameType)}/${String(edgeType)}/${String(frameColor)}`;
}

function tally(keys: string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  return counts;
}

/**
 * Verifies that the doors already registered for the order are complete and consistent with the
 * approved specification. Read-only: reports every difference and never repairs anything.
 *  - laterWorkOrder: another active work order already exists, so confirmations were recorded
 *    with the first registration and may not be sent again.
 */
export function verifyRegisteredDoors(args: {
  rows: readonly RegisteredDoorRow[];
  spec: ApprovedSpec;
  canonicalNumber: string;
  totalDoors: number;
  submittedGroups: readonly ManufactureConfirmationGroup[] | null;
  laterWorkOrder: boolean;
}): Verdict<{ confirmationGroups: ManufactureConfirmationGroup[] }> {
  const { rows, spec, canonicalNumber, totalDoors, submittedGroups, laterWorkOrder } = args;
  const problems: string[] = [];

  if (rows.length !== totalDoors) {
    problems.push(`عدد الأبواب المسجلة (${rows.length}) لا يطابق العدد التعاقدي (${totalDoors})`);
  }

  const seen = new Set<number>();
  const duplicated = new Set<number>();
  for (const row of rows) {
    if (seen.has(row.doorNumber)) duplicated.add(row.doorNumber);
    seen.add(row.doorNumber);
  }
  const missing: number[] = [];
  for (let n = 1; n <= totalDoors; n += 1) if (!seen.has(n)) missing.push(n);
  const extra = [...seen].filter((n) => !Number.isInteger(n) || n < 1 || n > totalDoors);
  if (missing.length > 0 || extra.length > 0 || duplicated.size > 0) {
    problems.push(
      `أرقام الأبواب المسجلة غير متتابعة من 1 إلى ${totalDoors}` +
        (missing.length ? ` — ناقص: ${missing.slice(0, 10).join("، ")}` : "") +
        (extra.length ? ` — زائد: ${extra.slice(0, 10).join("، ")}` : "") +
        (duplicated.size ? ` — مكرر: ${[...duplicated].slice(0, 10).join("، ")}` : "")
    );
  }

  const registeredKeys: string[] = [];
  const sorted = [...rows].sort((a, b) => a.doorNumber - b.doorNumber);
  for (const row of sorted) {
    const at = `الباب ${row.doorNumber}`;
    const expectedCode = doorCodeFor(canonicalNumber, row.doorNumber);
    if (row.doorCode !== expectedCode) problems.push(`${at}: الكود ${row.doorCode} ≠ ${expectedCode}`);
    if (row.width !== spec.width) problems.push(`${at}: العرض ${row.width} ≠ ${spec.width} في الطلب`);
    if (row.height !== spec.height) problems.push(`${at}: الطول ${row.height} ≠ ${spec.height} في الطلب`);
    if (row.model !== spec.model) problems.push(`${at}: الموديل «${row.model}» ≠ «${spec.model}»`);
    if ((row.doorColor ?? null) !== spec.doorColor) {
      problems.push(`${at}: لون الباب «${row.doorColor ?? ""}» ≠ «${spec.doorColor ?? ""}» في الطلب`);
    }
    if ((row.lockType ?? null) !== spec.lockType) {
      problems.push(`${at}: القفل «${row.lockType ?? ""}» ≠ «${spec.lockType ?? ""}» في الطلب`);
    }
    if ((row.hingeType ?? null) !== spec.hingeType) {
      problems.push(`${at}: المفصلات «${row.hingeType ?? ""}» ≠ «${spec.hingeType ?? ""}» في الطلب`);
    }
    const confirmationsValid =
      isOneOf(CONFIRMED_DIRECTIONS, row.direction) &&
      isOneOf(CONFIRMED_FRAME_TYPES, row.frameType) &&
      isOneOf(CONFIRMED_EDGE_TYPES, row.edgeType) &&
      typeof row.frameColor === "string" &&
      row.frameColor.trim() !== "";
    if (!confirmationsValid) {
      problems.push(
        `${at}: تأكيدات التصنيع غير صالحة (اتجاه ${row.direction}، إطار ${row.frameType ?? "-"}، حافة ${row.edgeType ?? "-"}، لون إطار ${row.frameColor ?? "-"})`
      );
    } else {
      registeredKeys.push(confirmationKey(row.direction, row.frameType, row.edgeType, row.frameColor));
    }
  }

  if (submittedGroups) {
    if (laterWorkOrder) {
      problems.push("تأكيدات التصنيع سُجّلت مع أول تسجيل لأبواب الطلب ولا تُرسل مع أوامر لاحقة");
    } else {
      const submittedKeys: string[] = [];
      for (const group of submittedGroups) {
        for (let i = 0; i < group.quantity; i += 1) {
          submittedKeys.push(confirmationKey(group.direction, group.frameType, group.edgeType, group.frameColor));
        }
      }
      const registered = tally(registeredKeys);
      const submitted = tally(submittedKeys);
      for (const key of new Set([...registered.keys(), ...submitted.keys()])) {
        if ((registered.get(key) ?? 0) !== (submitted.get(key) ?? 0)) {
          problems.push(
            `تأكيد ${describeKey(key)}: المسجل ${registered.get(key) ?? 0} ≠ المرسل ${submitted.get(key) ?? 0}`
          );
        }
      }
    }
  }

  if (problems.length > 0) return { ok: false, problems: capProblems(problems) };

  const groups: ManufactureConfirmationGroup[] = [];
  for (const [key, count] of tally(registeredKeys)) {
    const [direction, frameType, edgeType, frameColor] = JSON.parse(key) as [
      ManufactureConfirmationGroup["direction"],
      ManufactureConfirmationGroup["frameType"],
      ManufactureConfirmationGroup["edgeType"],
      string,
    ];
    groups.push({ quantity: count, direction, frameType, edgeType, frameColor });
  }
  return { ok: true, value: { confirmationGroups: groups } };
}

// ── Work order number ──────────────────────────────────────────────────

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Next work order number: highest existing sequence + 1 (never COUNT + 1), taken from every
 * known number of this order (rows, including cancelled, and creation audit events).
 * Numbers in another format are ignored. Unsafe sequences are refused.
 */
export function nextWorkOrderNumber(
  canonicalNumber: string,
  knownNumbers: readonly string[]
): { ok: true; sequence: number; woNumber: string } | { ok: false; reason: string } {
  const pattern = new RegExp(`^${escapeRegExp(canonicalNumber)}-WO([1-9][0-9]*)$`);
  let max = 0;
  for (const known of knownNumbers) {
    const match = pattern.exec(known);
    if (!match) continue;
    const value = Number(match[1]);
    if (!Number.isSafeInteger(value)) {
      return { ok: false, reason: `رقم أمر تشغيل قائم خارج المدى الآمن (${known})` };
    }
    if (value > max) max = value;
  }
  const sequence = max + 1;
  if (!Number.isSafeInteger(sequence)) {
    return { ok: false, reason: "تعذر توليد رقم تسلسلي آمن لأمر التشغيل" };
  }
  const woNumber = `${canonicalNumber}-WO${sequence}`;
  if (woNumber.length > MAX_WORK_ORDER_NUMBER_LENGTH) {
    return { ok: false, reason: `رقم أمر التشغيل ${woNumber} يتجاوز ${MAX_WORK_ORDER_NUMBER_LENGTH} حرفاً` };
  }
  return { ok: true, sequence, woNumber };
}

// ── Financial allocation (exact, fail closed) ──────────────────────────

export type SiblingWorkOrder = { id: number; woNumber: string; totalDoors: number };
export type CreatedAuditEvent = { entityId: number; afterJson: unknown };

/**
 * The exact value of an existing active work order comes ONLY from its own creation audit event.
 * It is never inferred from work_orders.totalValue (FLOAT), totalPrice or a proportion.
 */
export function readSiblingValueMinor(
  wo: SiblingWorkOrder,
  events: readonly CreatedAuditEvent[]
): { ok: true; value: bigint } | { ok: false; reason: string } {
  const own = events.filter((event) => event.entityId === wo.id);
  const fail = (why: string) => ({
    ok: false as const,
    reason: `لا يمكن إنشاء أمر تشغيل إضافي: تعذر ضمان التوزيع المالي (الأمر ${wo.woNumber} ${why}). لا تُعدَّل بيانات الأوامر القائمة؛ يلزم قرار تشغيلي`,
  });
  if (own.length === 0) return fail("بلا قيمة مالية دقيقة موثقة");
  if (own.length > 1) return fail("له أكثر من سجل تدقيق إنشاء");
  const after = asRecord(own[0].afterJson);
  const raw = after?.valueMinor;
  if (typeof raw !== "string" || !/^(0|[1-9][0-9]*)$/.test(raw)) {
    return fail("قيمته المالية الموثقة غير صالحة");
  }
  if (after?.quantity !== wo.totalDoors) {
    return fail("كمية سجل التدقيق لا تطابق عدد أبوابه");
  }
  return { ok: true, value: BigInt(raw) };
}

/**
 * Exact split of the accepted total (minor units). A partial order gets floor(A × q / T); the order
 * that completes the contract gets the exact remainder, so Σ never exceeds A and equals A on completion.
 */
export function allocateValueMinor(args: {
  accepted: bigint;
  totalDoors: number;
  quantity: number;
  remaining: number;
  siblingsTotal: bigint;
}): { ok: true; value: bigint } | { ok: false; reason: string } {
  const { accepted, totalDoors, quantity, remaining, siblingsTotal } = args;
  let value: bigint;
  if (quantity === remaining) {
    value = accepted - siblingsTotal;
    if (value <= 0n) {
      return { ok: false, reason: "لا يتبقى من الإجمالي التعاقدي المقبول مبلغ يمكن توزيعه على هذا الأمر" };
    }
  } else {
    value = (accepted * BigInt(quantity)) / BigInt(totalDoors);
    if (value <= 0n) {
      return { ok: false, reason: "القيمة المالية المحسوبة للأمر صفر؛ الإجمالي التعاقدي المقبول لا يكفي للتقسيم" };
    }
  }
  if (siblingsTotal + value > accepted) {
    return { ok: false, reason: "توزيع الأوامر يتجاوز الإجمالي التعاقدي المقبول" };
  }
  return { ok: true, value };
}

// ── Generated task list and door lines ─────────────────────────────────

export type GeneratedDeptTask = {
  deptId: "laminating" | "cutting" | "auto_line" | "frame_architrave" | "packing";
  quantity: number;
  unit: "باب" | "طقم";
  specs: string;
  assignedTo: string;
  startDate: string;
  dueDate: string;
  status: "issued";
  completedQty: 0;
};

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/**
 * The five production teams, each with this work order's own quantity. Timeline follows the real
 * operational flow (laminating -> cutting -> auto line, frame in parallel, packing last).
 */
export function buildDeptTasks(args: {
  quantity: number;
  startDate: string;
  dueDate: string;
  spec: ApprovedSpec;
  frameColors: readonly string[];
  frameTypes: readonly string[];
  /** Latest product-options catalog, read only. Missing labels stay as stored keys. */
  catalog?: unknown;
}): GeneratedDeptTask[] {
  const { quantity, startDate, dueDate, spec, frameColors, frameTypes, catalog } = args;
  const start = new Date(`${startDate}T00:00:00.000Z`);
  const end = new Date(`${dueDate}T00:00:00.000Z`);
  const addDays = (days: number) => new Date(start.getTime() + days * 86_400_000).toISOString().slice(0, 10);
  const totalDays = Math.max(4, Math.ceil((end.getTime() - start.getTime()) / 86_400_000));
  const lamDays = Math.max(1, Math.round(totalDays * 0.25));
  const cutDays = Math.max(1, Math.round(totalDays * 0.25));
  const autoDays = Math.max(1, Math.round(totalDays * 0.25));
  const frameDays = Math.max(1, Math.round(totalDays * 0.6));
  const lamEnd = addDays(lamDays);
  const cutEnd = addDays(lamDays + cutDays);
  const autoEnd = addDays(lamDays + cutDays + autoDays);
  const packStart = addDays(Math.min(totalDays - 1, Math.max(lamDays + cutDays + autoDays, frameDays)));
  const unknown = "غير محدد";
  const colorName = (value: string | null) => (value ? catalogValueLabel(catalog, value) : unknown);
  const framePhrase = frameColors
    .map((color) => {
      const name = catalogValueLabel(catalog, color);
      return spec.frameColorSource === "same_as_door" ? `${name} (نفس لون الباب)` : name;
    })
    .join("، ");
  const frameLabel = spec.frameColorSource === "same_as_door" ? "لون الإطار" : "ألوان الإطارات";

  const base = { status: "issued" as const, completedQty: 0 as const, quantity };
  return [
    {
      ...base,
      deptId: "laminating",
      unit: "باب",
      specs: `لون: ${colorName(spec.doorColor)} · كبس وتلبيس الفيلم على الألواح الخام`,
      assignedTo: "فريق التلبيس (الكبس)",
      startDate: addDays(0),
      dueDate: lamEnd,
    },
    {
      ...base,
      deptId: "cutting",
      unit: "باب",
      specs: "قص الدرف حسب مقاسات فتحات العميل · طباعة ملصق القص المؤقت (R23)",
      assignedTo: "فريق القص",
      startDate: lamEnd,
      dueDate: cutEnd,
    },
    {
      ...base,
      deptId: "auto_line",
      unit: "باب",
      specs: `تخريم مقاعد الكوالين والمفصلات · تركيب أشرطة الحواف ABS · كوالين: ${colorName(spec.lockType)} · مفصلات: ${colorName(spec.hingeType)}`,
      assignedTo: "فريق خط السي إن سي (Auto Line)",
      startDate: cutEnd,
      dueDate: autoEnd,
    },
    {
      ...base,
      deptId: "frame_architrave",
      unit: "طقم",
      specs: `${frameLabel}: ${framePhrase} · أنواع الإطارات: ${frameTypes.join("، ")} · مسار مستقل متوازٍ`,
      assignedTo: "فريق الحلق والبرور",
      startDate: addDays(0),
      dueDate: addDays(frameDays),
    },
    {
      ...base,
      deptId: "packing",
      unit: "طقم",
      specs: "تجميع الدرف والحلوق والبرور · فحص مدير الإنتاج النهائي · طباعة ملصق التسليم النهائي",
      assignedTo: "فريق التغليف والفحص النهائي",
      startDate: packStart,
      dueDate: end.toISOString().slice(0, 10),
    },
  ];
}

/** Why an order with several confirmation groups cannot be split into partial work orders. */
export const PARTIAL_MULTI_GROUP_MESSAGE =
  "لا يمكن تقسيم طلب تختلف فيه تأكيدات التصنيع (اتجاه الفتح أو نوع الإطار أو الحافة أو لون الإطار) إلى أوامر جزئية: الأبواب غير مربوطة بأمر تشغيل محدد، فلا يمكن تحديد مواصفات الأبواب التي سيصنعها كل أمر. أنشئ أمراً واحداً بكامل عدد الأبواب المتبقي، أو وحّد تأكيدات الأبواب أولاً";

/**
 * A partial work order (quantity below the contract) is safe only when every door of the order
 * has the same confirmations, because doors are registered per order and are not linked to a
 * specific work order. Returns the refusal message, or null when the split is allowed.
 */
export function partialSplitRefusal(args: {
  quantity: number;
  totalDoors: number;
  groups: readonly ManufactureConfirmationGroup[];
}): string | null {
  if (args.quantity === args.totalDoors) return null;
  // Groups with identical direction/frame/edge/frame color are the same specification, however
  // the quantities were split between them.
  return normalizeConfirmationGroups(args.groups).length === 1 ? null : PARTIAL_MULTI_GROUP_MESSAGE;
}

/**
 * Merges groups that share the same manufacturing specification (direction, frame type, edge
 * type, frame color), summing their quantities and keeping first-seen order.
 */
export function normalizeConfirmationGroups(
  groups: readonly ManufactureConfirmationGroup[]
): ManufactureConfirmationGroup[] {
  const merged = new Map<string, ManufactureConfirmationGroup>();
  for (const group of groups) {
    const key = JSON.stringify([group.direction, group.frameType, group.edgeType, group.frameColor]);
    const existing = merged.get(key);
    if (existing) existing.quantity += group.quantity;
    else merged.set(key, { ...group });
  }
  return [...merged.values()];
}

/**
 * Door lines stored on the work order (display and PDF).
 *  - Whole contract: one line per confirmation group.
 *  - Partial order: allowed only for a single group, so the one line carries the exact
 *    direction/frame/edge/frame color of every door it will manufacture.
 * A partial order over several groups is refused earlier (partialSplitRefusal); reaching it here
 * is a programming error, so it throws instead of silently dropping the manufacturing fields.
 */
export function buildWorkOrderDoorLines(args: {
  quantity: number;
  totalDoors: number;
  spec: ApprovedSpec;
  groups: readonly ManufactureConfirmationGroup[];
}): Array<Record<string, unknown>> {
  const { quantity, totalDoors, spec } = args;
  const groups = normalizeConfirmationGroups(args.groups);
  const common = {
    model: spec.model,
    width: spec.width,
    height: spec.height,
    doorColor: spec.doorColor ?? "",
    lockType: spec.lockType ?? "",
    hingeType: spec.hingeType ?? "",
  };
  if (quantity === totalDoors) {
    return groups.map((group) => ({ ...common, ...group }));
  }
  if (groups.length !== 1) {
    throw new Error("partial work order over several confirmation groups must be refused earlier");
  }
  return [{ ...common, ...groups[0], quantity }];
}

export const UNSPECIFIED_MEASURE = "غير محدد";

export type FrameArchitraveMeasures = {
  openingWidth: string;
  openingHeight: string;
  leafWidth: string;
  leafHeight: string;
  wallThickness: string;
  frameType: string;
  frameColor: string;
  architraveType: string;
  architraveColor: string;
  quantity: string;
};

function parsedRecord(value: unknown): Record<string, unknown> | null {
  return asRecord(value);
}

function firstStoredCm(record: Record<string, unknown> | null, keys: readonly string[]): string {
  if (!record) return UNSPECIFIED_MEASURE;
  for (const key of keys) {
    if (!hasOwn(record, key) || record[key] == null) continue;
    return isStoredPhysicalDimension(record[key]) ? `${record[key]} سم` : UNSPECIFIED_MEASURE;
  }
  return UNSPECIFIED_MEASURE;
}

function firstStoredText(record: Record<string, unknown> | null, keys: readonly string[]): string {
  if (!record) return UNSPECIFIED_MEASURE;
  for (const key of keys) {
    if (!hasOwn(record, key) || record[key] == null) continue;
    if (typeof record[key] !== "string") return UNSPECIFIED_MEASURE;
    const trimmed = record[key].trim();
    return trimmed || UNSPECIFIED_MEASURE;
  }
  return UNSPECIFIED_MEASURE;
}

/**
 * What the frame team needs on the shop floor, taken from the approved order.
 * Leaf size and frame color come from deriveApprovedSpec. Opening size and wall
 * thickness are extra stored dimensions. A missing value is the Arabic "غير محدد".
 */
export function frameArchitraveMeasures(
  order: {
    productName?: unknown;
    dimensions?: unknown;
    selections?: unknown;
    totalDoors?: unknown;
  },
  extras?: { frameTypes?: readonly (string | null | undefined)[] }
): FrameArchitraveMeasures {
  const dimensions = parsedRecord(order.dimensions);
  const selections = parsedRecord(order.selections);
  const spec = deriveApprovedSpec(
    {
      productName: order.productName ?? "",
      dimensions: order.dimensions,
      selections: order.selections,
    },
    "work_order"
  );
  const leafWidth = spec.ok ? `${spec.value.width} سم` : UNSPECIFIED_MEASURE;
  const leafHeight = spec.ok ? `${spec.value.height} سم` : UNSPECIFIED_MEASURE;
  let frameColor = UNSPECIFIED_MEASURE;
  if (spec.ok && spec.value.frameColor) {
    frameColor =
      spec.value.frameColorSource === "same_as_door"
        ? `${spec.value.frameColor} (نفس لون الباب)`
        : spec.value.frameColor;
  }
  const fromSelection = firstStoredText(selections, ["frame_type", "frameType"]);
  const fromDoors = [
    ...new Set(
      (extras?.frameTypes ?? [])
        .map((value) => (typeof value === "string" ? value.trim() : ""))
        .filter((value) => value !== "")
    ),
  ];
  const frameType = fromSelection !== UNSPECIFIED_MEASURE ? fromSelection : fromDoors.join("، ") || UNSPECIFIED_MEASURE;
  const quantity =
    typeof order.totalDoors === "number" && Number.isInteger(order.totalDoors) && order.totalDoors > 0
      ? String(order.totalDoors)
      : UNSPECIFIED_MEASURE;
  return {
    openingWidth: firstStoredCm(dimensions, ["opening_width", "openingWidth"]),
    openingHeight: firstStoredCm(dimensions, ["opening_height", "openingHeight"]),
    leafWidth,
    leafHeight,
    wallThickness: firstStoredCm(dimensions, ["wall_thickness", "wallThickness"]),
    frameType,
    frameColor,
    architraveType: firstStoredText(selections, ["architrave_type", "architrave", "architraveType", "casing"]),
    architraveColor: firstStoredText(selections, ["architrave_color", "architraveColor", "casing_color"]),
    quantity,
  };
}
