/**
 * Prefill session for /admin/work-orders?prefillOrder=<id>.
 * Order ids stay on the approved workOrderLink guards.
 * Dimensions follow the commercial-order catalog: width, door leaf height,
 * and structural opening height are different fields and stay in centimeters.
 */
import { isStoredPhysicalDimension } from "@shared/factory-config";
import {
  CONFIRMED_FRAME_TYPES,
  type ManufactureConfirmationGroup,
} from "@shared/manufacture-confirmations";
import {
  assertSubmittableOrderId,
  isLinkableCommercialOrder,
  parseOrderIdInput,
  selectedOrderId,
} from "@/components/admin/workOrderLink";

export type WorkOrderWizardPrefill = {
  source: "commercial";
  orderLocked: true;
  orderId: number;
  poNumber: string;
  distributorName: string;
  distributorPhone: string;
  notes: string;
  priority?: "normal" | "urgent" | "vip";
  copiedProductName?: string;
  openingHeightCm?: number;
  confirmedDimensions: boolean;
  specificationGaps: string[];
  doors: Array<{
    model: string;
    width: number;
    height: number;
    doorColor: string;
    frameColor: string;
    lockType: string;
    hingeType: string;
    quantity: number;
    specialReqs: string;
  }>;
};

export type CommercialOrderPrefillSource = {
  id: unknown;
  status?: unknown;
  commercialStatus?: unknown;
  customerName?: string | null;
  customerPhone?: string | null;
  notes?: string | null;
  priority?: string | null;
  productName?: string | null;
  totalDoors?: number | null;
  dimensions?: unknown;
  selections?: unknown;
  sizes?: unknown;
  options?: unknown;
};

export type WizardSession =
  | { mode: "closed"; generation: number }
  | { mode: "manual"; generation: number }
  | { mode: "prefill"; orderId: number; generation: number };

export type WizardMutationOrigin = {
  generation: number;
  orderId: number;
};

export type WizardUiEffect =
  | { type: "success"; woNumber: string }
  | { type: "failure"; message: string }
  | { type: "close" }
  | { type: "clear-url" };

// One shared list for the server validation and this wizard.
export { CONFIRMED_FRAME_TYPES };

export type PrefillResolution =
  | { kind: "idle" }
  | { kind: "loading"; orderId: number }
  | { kind: "failed"; orderId: number }
  | {
      kind: "not-linkable";
      orderId: number;
      reason: "cancelled" | "rejected" | "unverified";
    }
  | { kind: "open"; orderId: number; prefill: WorkOrderWizardPrefill };

type JsonRecord =
  | { ok: true; value: Record<string, unknown> | null }
  | { ok: false; reason: "malformed" };

type OrderFields = {
  orderId: number | null;
  poNumber: string;
  distributorName: string;
  distributorPhone: string;
  notes: string;
  priority: "normal" | "urgent" | "vip";
  orderType: "standard" | "custom";
  doors: unknown[];
  deptTasks: unknown[];
};

export type ManufacturingDoorCheck = {
  width: number;
  height: number;
  doorColor: string;
  frameColor: string;
  lockType: string;
  hingeType: string;
  model: string;
  code: string;
  quantity: number;
  direction?: string;
  frameType?: string;
  edgeType?: string;
};

export function prefillOrderIdFromSearch(search: string): number | null {
  return parseOrderIdInput(new URLSearchParams(search).get("prefillOrder") ?? "");
}

export function wizardSessionAfterSearch(
  current: WizardSession,
  requestedId: number | null
): WizardSession {
  if (requestedId === null) {
    if (current.mode === "prefill") {
      return { mode: "closed", generation: current.generation + 1 };
    }
    return current;
  }
  if (current.mode === "prefill" && current.orderId === requestedId) return current;
  return { mode: "prefill", orderId: requestedId, generation: current.generation + 1 };
}

export function wizardSessionAfterClose(current: WizardSession): WizardSession {
  return { mode: "closed", generation: current.generation + 1 };
}

export function wizardSessionOpenManual(
  current: WizardSession,
  requestedId: number | null
): WizardSession {
  if (requestedId !== null) return current;
  return { mode: "manual", generation: current.generation + 1 };
}

export function readLivePrefillOrderId(): number | null {
  if (typeof window === "undefined") return null;
  const query = window.location.search.startsWith("?")
    ? window.location.search.slice(1)
    : window.location.search;
  return prefillOrderIdFromSearch(query);
}

export function wizardMutationDisposition(
  active: WizardSession,
  origin: WizardMutationOrigin
): "apply" | "ignore" {
  if (active.mode === "closed") return "ignore";
  if (active.generation !== origin.generation) return "ignore";
  if (active.mode === "prefill" && active.orderId !== origin.orderId) return "ignore";
  return "apply";
}

export function wizardMayStartMutation(input: {
  recorded: WizardSession;
  liveRequestedId: number | null;
  origin: WizardMutationOrigin;
}): boolean {
  const synced = wizardSessionAfterSearch(input.recorded, input.liveRequestedId);
  return wizardMutationDisposition(synced, input.origin) === "apply";
}

export function wizardDismissDecision(input: {
  recorded: WizardSession;
  liveRequestedId: number | null;
  origin: WizardMutationOrigin;
}): { disposition: "apply" | "ignore"; session: WizardSession; clearUrl: boolean } {
  const synced = wizardSessionAfterSearch(input.recorded, input.liveRequestedId);
  if (wizardMutationDisposition(synced, input.origin) !== "apply") {
    return { disposition: "ignore", session: input.recorded, clearUrl: false };
  }
  return {
    disposition: "apply",
    session: wizardSessionAfterClose(synced),
    clearUrl: synced.mode === "prefill",
  };
}

export function wizardMutationUiEffects(input: {
  recorded: WizardSession;
  liveRequestedId: number | null;
  origin: WizardMutationOrigin;
  outcome: "success" | "failure";
  woNumber?: string;
  message?: string;
}): { disposition: "apply" | "ignore"; effects: WizardUiEffect[]; session: WizardSession } {
  const synced = wizardSessionAfterSearch(input.recorded, input.liveRequestedId);
  if (wizardMutationDisposition(synced, input.origin) !== "apply") {
    return { disposition: "ignore", effects: [], session: input.recorded };
  }
  if (input.outcome === "failure") {
    return {
      disposition: "apply",
      effects: [{ type: "failure", message: input.message ?? "" }],
      session: synced,
    };
  }
  const effects: WizardUiEffect[] = [
    { type: "success", woNumber: input.woNumber ?? "" },
    { type: "close" },
  ];
  if (synced.mode === "prefill") effects.push({ type: "clear-url" });
  return {
    disposition: "apply",
    effects,
    session: wizardSessionAfterClose(synced),
  };
}

export function prefillWizardData(
  load: PrefillResolution,
  session: WizardSession
): WorkOrderWizardPrefill | undefined {
  if (session.mode !== "prefill") return undefined;
  if (load.kind !== "open" || load.orderId !== session.orderId) return undefined;
  return load.prefill;
}

export function wizardIsOpen(
  session: WizardSession,
  prefill: WorkOrderWizardPrefill | undefined
): boolean {
  if (session.mode === "manual") return true;
  return session.mode === "prefill" && prefill !== undefined;
}

export function prefillStatusMessage(load: PrefillResolution): string | null {
  if (load.kind === "loading") {
    return `جارٍ تحميل الطلب التجاري #${load.orderId}. لن يُستخدم طلب سابق.`;
  }
  if (load.kind === "failed") {
    return `تعذر تحميل الطلب التجاري #${load.orderId}. لم يُفتح نموذج بمواصفات افتراضية ولم يُستخدم طلب آخر.`;
  }
  if (load.kind === "not-linkable" && load.reason === "cancelled") {
    return `الطلب #${load.orderId} ملغى ولا يمكن إصدار أمر تشغيل له.`;
  }
  if (load.kind === "not-linkable" && load.reason === "rejected") {
    return `الطلب #${load.orderId} مرفوض ولا يمكن إصدار أمر تشغيل له.`;
  }
  if (load.kind === "not-linkable") {
    return `تعذر التحقق من أهلية الطلب #${load.orderId}. لم يُفتح النموذج ولم يُستخدم طلب آخر.`;
  }
  return null;
}

export function resolvePrefillLoad(input: {
  requestedId: number | null;
  order: CommercialOrderPrefillSource | null | undefined;
  isError: boolean;
}): PrefillResolution {
  if (input.requestedId === null) return { kind: "idle" };
  if (input.isError) return { kind: "failed", orderId: input.requestedId };
  if (input.order == null || selectedOrderId(input.order.id) !== input.requestedId) {
    return { kind: "loading", orderId: input.requestedId };
  }
  const eligibility = linkDecision(input.order);
  if (eligibility !== "ok") {
    return {
      kind: "not-linkable",
      orderId: input.requestedId,
      reason: eligibility,
    };
  }
  return {
    kind: "open",
    orderId: input.requestedId,
    prefill: buildCommercialPrefill(input.order, input.requestedId),
  };
}

export function formAfterOrderSelection<T extends OrderFields>(
  form: T,
  nextOrderId: number | null,
  lockedOrderId: number | null
): T {
  if (lockedOrderId !== null) {
    if (form.orderId === lockedOrderId) return form;
    return { ...form, orderId: lockedOrderId };
  }
  if (form.orderId === nextOrderId) return form;
  if (form.orderId === null) return { ...form, orderId: nextOrderId };
  return {
    ...form,
    orderId: nextOrderId,
    poNumber: "",
    distributorName: "",
    distributorPhone: "",
    notes: "",
    priority: "normal",
    orderType: "standard",
    doors: [] as T["doors"],
    deptTasks: [] as T["deptTasks"],
  };
}

export function submissionOrderId(
  formOrderId: unknown,
  lockedOrderId: number | null
): number {
  const orderId = assertSubmittableOrderId(formOrderId);
  if (lockedOrderId !== null && orderId !== lockedOrderId) {
    throw new Error("لا يمكن إصدار أمر التشغيل لطلب مختلف عن الطلب المفتوح في النموذج");
  }
  return orderId;
}

export function commercialManufacturingBlock(input: {
  commercial: boolean;
  confirmedDimensions: boolean;
  dimensionsEdited: boolean;
  doors: ManufacturingDoorCheck[];
}): string | null {
  if (!input.commercial) return null;
  if (!input.confirmedDimensions && !input.dimensionsEdited) {
    return "أدخل عرض الباب وطول الدرفة. المقاسات الناقصة أو التالفة لم تُستبدل بقيم افتراضية.";
  }
  if (input.doors.length === 0) {
    return "أضف باباً واحداً على الأقل بعد مراجعة بيانات الطلب.";
  }
  for (let index = 0; index < input.doors.length; index += 1) {
    const door = input.doors[index];
    if (!isStoredPhysicalDimension(door.width) || !isStoredPhysicalDimension(door.height)) {
      return "عرض الباب وطول الدرفة يجب أن يكونا مقاسين موجبين من الطلب أو من إدخال صريح.";
    }
    if (!door.model.trim() || !door.code.trim()) {
      return "تأكد من إدخال الكود والموديل لجميع الأبواب";
    }
    // Door color comes from the approved order (mandatory there). Lock and hinge are copied from the
    // order as they are: an order may legitimately have none, so they are not demanded here.
    if (!door.doorColor.trim()) {
      return "لون الباب غير موجود في الطلب المعتمد. لا يُستبدل بلون افتراضي؛ صحّح الطلب التجاري أولاً.";
    }
    if (!door.frameColor.trim()) {
      return "اختر لون الإطار صراحة. لا يُفترض أبيض أو أي لون آخر.";
    }
    if (!Number.isInteger(door.quantity) || door.quantity <= 0) {
      return "أدخل كمية الأبواب. الكمية الناقصة لم تُستبدل بواحد.";
    }
    const manufactureMessage = unconfirmedManufactureMessage(index, door);
    if (manufactureMessage) return manufactureMessage;
  }
  return null;
}

export function unconfirmedCommercialManufacture(): {
  direction: "";
  frameType: "";
  edgeType: "";
} {
  return { direction: "", frameType: "", edgeType: "" };
}

export function isConfirmedFrameType(value: string | null | undefined): value is string {
  return typeof value === "string" && (CONFIRMED_FRAME_TYPES as readonly string[]).includes(value);
}

export function doorAfterConfigurationEdit<T extends {
  model?: string;
  width?: number;
  height?: number;
  direction: string;
  frameType: string;
  edgeType: string;
}>(door: T, patch: Partial<T>, commercial: boolean): T {
  const next = { ...door, ...patch };
  if (!commercial) return next;
  const modelChanged = Object.prototype.hasOwnProperty.call(patch, "model") && patch.model !== door.model;
  const widthChanged = Object.prototype.hasOwnProperty.call(patch, "width") && patch.width !== door.width;
  const heightChanged = Object.prototype.hasOwnProperty.call(patch, "height") && patch.height !== door.height;
  if (!modelChanged && !widthChanged && !heightChanged) return next;
  return { ...next, direction: "", frameType: "", edgeType: "" };
}

export function doorsWithConfirmedManufacture<T extends {
  direction?: string;
  frameType?: string;
  edgeType?: string;
}>(doors: T[]): T[] | null {
  for (const door of doors) {
    if (unconfirmedManufactureMessage(0, door)) return null;
  }
  return doors.map(door => ({ ...door }));
}

/**
 * Groups the staff-confirmed manufacture fields (direction, frame type, edge type, frame color)
 * by identical values. Only these fields are sent to the server: width, height, quantity,
 * door color, lock and hinge are derived there from the approved commercial order.
 */
export function confirmationGroupsFromDoors(
  doors: ReadonlyArray<{
    quantity: number;
    direction?: string;
    frameType?: string;
    edgeType?: string;
    frameColor: string;
  }>
):
  | { ok: true; groups: ManufactureConfirmationGroup[]; total: number }
  | { ok: false; message: string } {
  const groups = new Map<string, ManufactureConfirmationGroup>();
  let total = 0;
  for (let index = 0; index < doors.length; index += 1) {
    const door = doors[index];
    const message = unconfirmedManufactureMessage(index, door);
    if (message) return { ok: false, message };
    const frameColor = door.frameColor.trim();
    if (frameColor === "") {
      return { ok: false, message: `لون إطار الباب ${index + 1} غير مؤكد ويحتاج اختياراً صريحاً.` };
    }
    if (!Number.isInteger(door.quantity) || door.quantity <= 0) {
      return { ok: false, message: `كمية الباب ${index + 1} يجب أن تكون عدداً صحيحاً موجباً.` };
    }
    const direction = door.direction as ManufactureConfirmationGroup["direction"];
    const frameType = door.frameType as ManufactureConfirmationGroup["frameType"];
    const edgeType = door.edgeType as ManufactureConfirmationGroup["edgeType"];
    const key = JSON.stringify([direction, frameType, edgeType, frameColor]);
    const existing = groups.get(key);
    if (existing) existing.quantity += door.quantity;
    else groups.set(key, { quantity: door.quantity, direction, frameType, edgeType, frameColor });
    total += door.quantity;
  }
  if (groups.size === 0) {
    return { ok: false, message: "أضف باباً واحداً على الأقل وأكّد اتجاه الفتح ونوع الإطار ونوع الحافة ولون الإطار." };
  }
  return { ok: true, groups: [...groups.values()], total };
}

function unconfirmedManufactureMessage(index: number, door: {
  direction?: string;
  frameType?: string;
  edgeType?: string;
}): string | null {
  const label = `الباب ${index + 1}`;
  if (door.direction !== "right" && door.direction !== "left") {
    return `اتجاه ${label} غير مؤكد. الطلب التجاري لا يحتوي اتجاه الفتح ويحتاج اختياراً صريحاً.`;
  }
  if (!isConfirmedFrameType(door.frameType)) {
    return `نوع إطار ${label} غير مؤكد. الطلب التجاري لا يحتوي نوع الإطار ويحتاج اختياراً صريحاً.`;
  }
  if (door.edgeType !== "ABS" && door.edgeType !== "film") {
    return `نوع حافة ${label} غير مؤكد. الطلب التجاري لا يحتوي نوع الحافة ويحتاج اختياراً صريحاً.`;
  }
  return null;
}

function linkDecision(
  order: CommercialOrderPrefillSource
): "ok" | "cancelled" | "rejected" | "unverified" {
  if (typeof order.status !== "string" || order.status.length === 0) return "unverified";
  const commercialStatus =
    typeof order.commercialStatus === "string" ? order.commercialStatus : null;
  if (order.status === "cancelled" || commercialStatus === "cancelled") return "cancelled";
  if (commercialStatus === "rejected") return "rejected";
  if (!isLinkableCommercialOrder({ status: order.status, commercialStatus })) {
    return "unverified";
  }
  return "ok";
}

function parseJsonRecord(value: unknown): JsonRecord {
  if (value == null) return { ok: true, value: null };
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return { ok: true, value: null };
    try {
      return parseJsonRecord(JSON.parse(trimmed));
    } catch {
      return { ok: false, reason: "malformed" };
    }
  }
  if (typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, reason: "malformed" };
  }
  return { ok: true, value: value as Record<string, unknown> };
}

function resolveRecord(primary: unknown, mirror: unknown, label: string, gaps: string[]): Record<string, unknown> | null {
  const parsedPrimary = parseJsonRecord(primary);
  const parsedMirror = parseJsonRecord(mirror);
  if (!parsedPrimary.ok || !parsedMirror.ok) {
    gaps.push(`تعذر قراءة ${label}. البيانات التالفة لم تُحوَّل إلى مواصفات تصنيع.`);
    return null;
  }
  if (
    parsedPrimary.value &&
    parsedMirror.value &&
    JSON.stringify(parsedPrimary.value) !== JSON.stringify(parsedMirror.value)
  ) {
    gaps.push(`${label} متعارض بين الحقل المخزن ونسخته، ولم يُختار أحدهما بصمت.`);
    return null;
  }
  return parsedPrimary.value ?? parsedMirror.value;
}

function readPhysical(
  record: Record<string, unknown> | null,
  key: string
): "absent" | "invalid" | number {
  if (record == null || !Object.prototype.hasOwnProperty.call(record, key)) return "absent";
  const value = record[key];
  if (value == null || value === "") return "absent";
  if (!isStoredPhysicalDimension(value)) return "invalid";
  return value;
}

function firstPhysical(
  record: Record<string, unknown> | null,
  keys: string[]
): "absent" | "invalid" | number {
  let sawInvalid = false;
  for (const key of keys) {
    const read = readPhysical(record, key);
    if (typeof read === "number") return read;
    if (read === "invalid") {
      sawInvalid = true;
      break;
    }
  }
  return sawInvalid ? "invalid" : "absent";
}

type StoredText =
  | { kind: "absent" }
  | { kind: "invalid" }
  | { kind: "text"; value: string };

function storedText(record: Record<string, unknown> | null, key: string): StoredText {
  if (record == null || !Object.prototype.hasOwnProperty.call(record, key)) return { kind: "absent" };
  const value = record[key];
  if (value == null || value === "") return { kind: "absent" };
  if (typeof value !== "string") return { kind: "invalid" };
  const trimmed = value.trim();
  if (trimmed === "") return { kind: "absent" };
  return { kind: "text", value: trimmed };
}

function firstStored(record: Record<string, unknown> | null, keys: readonly string[]): StoredText {
  let sawInvalid = false;
  for (const key of keys) {
    const read = storedText(record, key);
    if (read.kind === "text") return read;
    if (read.kind === "invalid") sawInvalid = true;
  }
  return sawInvalid ? { kind: "invalid" } : { kind: "absent" };
}

const FRAME_COLOR_MISSING =
  "لون الإطار غير موجود في الطلب التجاري ويحتاج اختياراً قبل الإصدار.";
const MANUFACTURE_CONFIRMATIONS_MISSING =
  "اتجاه الفتح ونوع الإطار ونوع الحافة غير موجودة في الطلب التجاري وتحتاج اختياراً صريحاً قبل الإصدار.";

function absentOrInvalidNote(label: string, state: StoredText, absent: string): string | null {
  if (state.kind === "absent") return absent;
  if (state.kind === "invalid") return `${label} في الطلب ليس نصاً مخزناً صالحاً، ولم يُستبدل بقيمة افتراضية.`;
  return null;
}

function frameColorNote(frame: StoredText, doorColor: StoredText): string {
  if (frame.kind === "absent") return FRAME_COLOR_MISSING;
  if (frame.kind === "invalid") {
    return "لون الإطار في الطلب ليس نصاً مخزناً صالحاً، ولم يُستبدل بقيمة افتراضية.";
  }
  if (frame.value === "same_as_door") {
    return doorColor.kind === "text"
      ? `لون الإطار من الطلب: نفس لون الباب (${doorColor.value})`
      : "لون الإطار من الطلب: نفس لون الباب";
  }
  return `لون الإطار من الطلب: ${frame.value}`;
}

function manufactureConfirmationNotes(selections: Record<string, unknown> | null): string[] {
  const fields: Array<{ label: string; state: StoredText }> = [
    { label: "اتجاه الفتح", state: firstStored(selections, ["direction", "opening_direction", "door_direction"]) },
    { label: "نوع الإطار", state: firstStored(selections, ["frame_type", "frameType"]) },
    { label: "نوع الحافة", state: firstStored(selections, ["edge_type", "edgeType"]) },
  ];
  if (fields.every(field => field.state.kind === "absent")) return [MANUFACTURE_CONFIRMATIONS_MISSING];
  return fields.flatMap(field => {
    if (field.state.kind === "text") return [`${field.label} من الطلب: ${field.state.value}`];
    const missing = absentOrInvalidNote(
      field.label,
      field.state,
      `${field.label} غير موجود في الطلب التجاري ويحتاج اختياراً صريحاً قبل الإصدار.`,
    );
    return missing ? [missing] : [];
  });
}

function plainText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function priorityOf(value: unknown): "normal" | "urgent" | "vip" | undefined {
  if (value === "normal" || value === "urgent" || value === "vip") return value;
  return undefined;
}

function buildCommercialPrefill(
  order: CommercialOrderPrefillSource,
  orderId: number
): WorkOrderWizardPrefill {
  const gaps: string[] = [];
  const dimensions = resolveRecord(order.dimensions, order.sizes, "مقاسات الطلب", gaps);
  const selections = resolveRecord(order.selections, order.options, "خيارات الطلب", gaps);
  const dimensionsUsable = !gaps.some(gap => gap.startsWith("تعذر قراءة مقاسات") || gap.startsWith("مقاسات الطلب متعارض"));
  const selectionsUsable = !gaps.some(gap => gap.startsWith("تعذر قراءة خيارات") || gap.startsWith("خيارات الطلب متعارض"));

  const width = dimensionsUsable
    ? firstPhysical(dimensions, ["width", "door_leaf_width"])
    : "invalid";
  const leafHeight = dimensionsUsable
    ? firstPhysical(dimensions, ["door_leaf_height", "height"])
    : "invalid";
  const openingHeight = dimensionsUsable ? readPhysical(dimensions, "opening_height") : "invalid";

  if (dimensionsUsable && width === "absent") {
    gaps.push("عرض الباب غير موجود في الطلب، ولم يُؤخذ من طول الدرفة أو من طول الفتحة.");
  } else if (dimensionsUsable && width === "invalid") {
    gaps.push("عرض الباب في الطلب ليس مقاساً مخزناً صالحاً، ولم يُستبدل بقيمة افتراضية.");
  }

  if (dimensionsUsable && leafHeight === "absent") {
    gaps.push("طول الدرفة غير موجود. طول الفتحة الإنشائية لا يُستخدم بديلاً عنه.");
  } else if (dimensionsUsable && leafHeight === "invalid") {
    gaps.push("طول الدرفة في الطلب ليس مقاساً مخزناً صالحاً، ولم يُستبدل بقيمة افتراضية.");
  }

  if (dimensionsUsable && openingHeight === "invalid") {
    gaps.push("طول الفتحة الإنشائية في الطلب ليس مقاساً مخزناً صالحاً، ولم يُنسخ إلى ارتفاع الباب.");
  }

  const doorColorState = selectionsUsable ? storedText(selections, "color_choice") : { kind: "absent" as const };
  const lockState = selectionsUsable ? storedText(selections, "lock") : { kind: "absent" as const };
  const hingeState = selectionsUsable ? storedText(selections, "hinge") : { kind: "absent" as const };
  const doorColor = doorColorState.kind === "text" ? doorColorState.value : null;
  const lockType = lockState.kind === "text" ? lockState.value : null;
  const hingeType = hingeState.kind === "text" ? hingeState.value : null;
  if (selectionsUsable) {
    const doorColorNote = absentOrInvalidNote("لون الباب", doorColorState, "لون الباب غير موجود كنص في الطلب.");
    if (doorColorNote) gaps.push(doorColorNote);
    const lockNote = absentOrInvalidNote("القفل", lockState, "القفل غير موجود كنص في الطلب.");
    if (lockNote) gaps.push(lockNote);
    const hingeNote = absentOrInvalidNote("المفصلات", hingeState, "المفصلات غير موجودة كنص في الطلب.");
    if (hingeNote) gaps.push(hingeNote);
    gaps.push(frameColorNote(storedText(selections, "frame_color"), doorColorState));
    gaps.push(...manufactureConfirmationNotes(selections));
  }

  const quantity =
    typeof order.totalDoors === "number" &&
    Number.isInteger(order.totalDoors) &&
    order.totalDoors > 0
      ? order.totalDoors
      : null;
  if (quantity === null) {
    gaps.push("كمية الأبواب غير موجودة كعدد صحيح موجب، ولم تُستبدل بواحد.");
  }

  const sizesKnown = typeof width === "number" && typeof leafHeight === "number";
  const confirmedDimensions =
    sizesKnown && openingHeight !== "invalid" && dimensionsUsable;

  const productName = plainText(order.productName);
  const priority = priorityOf(order.priority);
  const prefill: WorkOrderWizardPrefill = {
    source: "commercial",
    orderLocked: true,
    orderId,
    poNumber: "",
    distributorName: plainText(order.customerName),
    distributorPhone: plainText(order.customerPhone),
    notes: plainText(order.notes),
    ...(priority ? { priority } : {}),
    ...(productName ? { copiedProductName: productName } : {}),
    ...(typeof openingHeight === "number" ? { openingHeightCm: openingHeight } : {}),
    confirmedDimensions,
    specificationGaps: gaps,
    doors: [],
  };

  if (sizesKnown && typeof width === "number" && typeof leafHeight === "number") {
    prefill.doors = [
      {
        model: productName,
        width,
        height: leafHeight,
        doorColor: doorColor ?? "",
        frameColor: "",
        lockType: lockType ?? "",
        hingeType: hingeType ?? "",
        quantity: quantity ?? 0,
        specialReqs: "",
      },
    ];
  }

  return prefill;
}
