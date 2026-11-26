/**
 * Staff payment desk helpers.
 *
 * Money is exact: SAR text is converted to halala text with string and BigInt
 * arithmetic only. Nothing here multiplies, divides, or rounds a JS number.
 * Balance checks here are display aids. The server is the financial authority.
 */

export const PAYMENT_DESK_PATH = "/admin/orders/payments";
export const PAYMENT_DESK_ROLE = "sales_coordinator";

/** Signed MySQL BIGINT upper bound, the same ceiling the server enforces. */
export const MAX_MINOR_UNITS = 9223372036854775807n;
export const PAYMENT_REFERENCE_MAX_LENGTH = 128;

// ── Access ───────────────────────────────────────────────────────────────────

export type PaymentDeskAccess = "loading" | "needs_staff_identity" | "forbidden" | "allowed";

/** Only sales_coordinator. admin and sales_person alone are not enough. */
export function canUsePaymentDesk(roles: readonly string[] | null | undefined): boolean {
  if (!roles) return false;
  return roles.some((role) => role === PAYMENT_DESK_ROLE);
}

export function paymentDeskAccess(
  me: { roles: readonly string[] } | null | undefined,
  meStatus: "pending" | "success" | "error"
): PaymentDeskAccess {
  if (meStatus === "pending") return "loading";
  if (meStatus !== "success" || !me) return "needs_staff_identity";
  if (!canUsePaymentDesk(me.roles)) return "forbidden";
  return "allowed";
}

/**
 * The desk reads the staff session only. A legacy admin cookie or a customer
 * session can neither grant nor replace it.
 */
export function paymentDeskPageAccess(input: {
  staff: { roles: readonly string[] } | null | undefined;
  staffStatus: "pending" | "success" | "error";
  legacyAdminSession: boolean;
  customerSession: boolean;
}): PaymentDeskAccess {
  void input.legacyAdminSession;
  void input.customerSession;
  return paymentDeskAccess(input.staff, input.staffStatus);
}

// ── Canonical number lookup ──────────────────────────────────────────────────

const CANONICAL_PATTERN = /^[A-Z0-9]+(?:-[A-Z0-9]+){1,4}$/;

export function normalizeCanonicalInput(
  raw: string
): { ok: true; value: string } | { ok: false; message: string } {
  const value = raw.trim().toUpperCase();
  if (!value) return { ok: false, message: "أدخل الرقم المرجعي للطلب" };
  if (value.length > 32 || !CANONICAL_PATTERN.test(value)) {
    return { ok: false, message: "الرقم المرجعي غير صالح، مثال: SD-2026-000123" };
  }
  return { ok: true, value };
}

// ── SAR <-> halala ───────────────────────────────────────────────────────────

export type SarErrorCode =
  | "empty"
  | "negative"
  | "malformed"
  | "too_many_decimals"
  | "zero"
  | "overflow";

export const SAR_ERROR_MESSAGES: Record<SarErrorCode, string> = {
  empty: "أدخل المبلغ بالريال",
  negative: "المبلغ لا يمكن أن يكون سالباً",
  malformed: "صيغة المبلغ غير صحيحة. مثال: 1500 أو 1500.50",
  too_many_decimals: "لا يُقبل أكثر من خانتين عشريتين (هللة واحدة هي أصغر وحدة)",
  zero: "المبلغ يجب أن يكون أكبر من صفر",
  overflow: "المبلغ يتجاوز الحد المسموح به",
};

const EASTERN_ARABIC_ZERO = 0x0660;
const EXTENDED_ARABIC_ZERO = 0x06f0;

/** Staff may type Arabic-Indic digits. They map to the same exact digits. */
function toLatinDigits(text: string): string {
  let out = "";
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code >= EASTERN_ARABIC_ZERO && code <= EASTERN_ARABIC_ZERO + 9) {
      out += String(code - EASTERN_ARABIC_ZERO);
    } else if (code >= EXTENDED_ARABIC_ZERO && code <= EXTENDED_ARABIC_ZERO + 9) {
      out += String(code - EXTENDED_ARABIC_ZERO);
    } else if (char === "\u066B") {
      out += ".";
    } else {
      out += char;
    }
  }
  return out;
}

const GROUPED_WHOLE = /^(?:0|[1-9]\d{0,2}(?:,\d{3})+|[1-9]\d*)$/;

/**
 * SAR text to halala text. Accepts a whole amount, one decimal, or two decimals,
 * optional thousands commas, and Arabic-Indic digits. Rejects a second decimal
 * separator, more than two decimal places, negatives, and any other character.
 * "1250" -> "125000", "1250.5" -> "125050". Only strings and BigInt.
 */
export function parseSarToMinor(
  input: string
): { ok: true; minor: string } | { ok: false; code: SarErrorCode } {
  const text = toLatinDigits(input.trim());
  if (!text) return { ok: false, code: "empty" };
  if (text.startsWith("-")) return { ok: false, code: "negative" };
  if ((text.match(/\./g) ?? []).length > 1) return { ok: false, code: "malformed" };

  const dot = text.indexOf(".");
  const wholePart = dot === -1 ? text : text.slice(0, dot);
  const fractionPart = dot === -1 ? "" : text.slice(dot + 1);
  if (dot !== -1 && fractionPart.length === 0) return { ok: false, code: "malformed" };
  if (fractionPart !== "" && !/^\d+$/.test(fractionPart)) return { ok: false, code: "malformed" };
  if (fractionPart.length > 2) return { ok: false, code: "too_many_decimals" };
  if (!GROUPED_WHOLE.test(wholePart)) return { ok: false, code: "malformed" };

  const wholeDigits = wholePart.replace(/,/g, "");
  const fractionDigits = `${fractionPart}00`.slice(0, 2);
  const minor = BigInt(`${wholeDigits}${fractionDigits}`);
  if (minor === 0n) return { ok: false, code: "zero" };
  if (minor > MAX_MINOR_UNITS) return { ok: false, code: "overflow" };
  return { ok: true, minor: minor.toString(10) };
}

/** Halala text to SAR text with two decimals and grouped thousands. */
/**
 * Halalas as the exact text parseSarToMinor accepts ("1250.00"), with no grouping separators and no
 * floating point. Used to prefill the accepted-total field from the order's recorded price.
 */
export function minorToSarInput(minor: string | null | undefined): string {
  if (minor == null || !/^\d+$/.test(minor)) return "";
  const digits = BigInt(minor).toString(10).padStart(3, "0");
  return `${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

export function formatMinorAsSar(minor: string | null | undefined): string {
  if (minor == null || !/^\d+$/.test(minor)) return "—";
  const digits = BigInt(minor).toString(10).padStart(3, "0");
  const whole = digits.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${whole}.${digits.slice(-2)}`;
}

/** Display aid only. Exact comparison of two halala texts. */
export function minorExceeds(amountMinor: string, limitMinor: string | null): boolean {
  if (limitMinor == null || !/^\d+$/.test(amountMinor) || !/^\d+$/.test(limitMinor)) return false;
  return BigInt(amountMinor) > BigInt(limitMinor);
}

// ── Forms ────────────────────────────────────────────────────────────────────

export type PaymentFormInput = { amount: string; reference: string };
export type PaymentFormErrors = { amount?: string; reference?: string };

export function validatePaymentForm(
  input: PaymentFormInput
):
  | { ok: true; payload: { amountMinor: string; reference: string | null } }
  | { ok: false; errors: PaymentFormErrors } {
  const errors: PaymentFormErrors = {};
  const amount = parseSarToMinor(input.amount);
  if (!amount.ok) errors.amount = SAR_ERROR_MESSAGES[amount.code];
  const reference = input.reference.trim();
  if (reference.length > PAYMENT_REFERENCE_MAX_LENGTH) {
    errors.reference = `المرجع أطول من ${PAYMENT_REFERENCE_MAX_LENGTH} حرفاً`;
  }
  if (errors.amount || errors.reference || !amount.ok) return { ok: false, errors };
  return {
    ok: true,
    payload: { amountMinor: amount.minor, reference: reference ? reference : null },
  };
}

export function validateAcceptedTotalForm(
  amount: string
): { ok: true; amountMinor: string } | { ok: false; error: string } {
  const parsed = parseSarToMinor(amount);
  if (!parsed.ok) return { ok: false, error: SAR_ERROR_MESSAGES[parsed.code] };
  return { ok: true, amountMinor: parsed.minor };
}

// ── Submission guards ────────────────────────────────────────────────────────

export type PaymentSubmitBlock =
  | "pending"
  | "unresolved"
  | "uncertain"
  | "unverified"
  | "not_allowed"
  | null;

/**
 * A new payment is blocked while a request is in flight, while an earlier
 * intent for this order is still unresolved, after an uncertain outcome, when
 * the financial snapshot is unverified, and when the server said recording is
 * not currently allowed. Recovery of an existing intent does not use this gate.
 */
export function paymentSubmitBlock(input: {
  pending: boolean;
  uncertain: boolean;
  canRecordPayment: boolean;
  unverified?: boolean;
  unresolvedIntent?: boolean;
}): PaymentSubmitBlock {
  if (input.pending) return "pending";
  if (input.unresolvedIntent) return "unresolved";
  if (input.uncertain) return "uncertain";
  if (input.unverified) return "unverified";
  if (!input.canRecordPayment) return "not_allowed";
  return null;
}

export type AcceptedTotalSubmitBlock = "pending" | "not_confirmed" | "not_allowed" | null;

export function acceptedTotalSubmitBlock(input: {
  pending: boolean;
  acknowledged: boolean;
  canSetAcceptedTotal: boolean;
}): AcceptedTotalSubmitBlock {
  if (input.pending) return "pending";
  if (!input.canSetAcceptedTotal) return "not_allowed";
  if (!input.acknowledged) return "not_confirmed";
  return null;
}

/**
 * A tRPC error that carries a server error code means the server evaluated
 * the request and refused it: nothing was written. Anything else (network
 * loss, timeout, unreadable response, internal error) leaves the outcome
 * unknown, so staff must re-read the payment history before trying again.
 */
export function classifyPaymentFailure(error: unknown): "rejected" | "uncertain" {
  const code = (error as { data?: { code?: unknown } } | null)?.data?.code;
  if (typeof code !== "string") return "uncertain";
  const definite = new Set([
    "BAD_REQUEST",
    "UNAUTHORIZED",
    "FORBIDDEN",
    "NOT_FOUND",
    "CONFLICT",
    "PRECONDITION_FAILED",
  ]);
  return definite.has(code) ? "rejected" : "uncertain";
}

export const UNCERTAIN_PAYMENT_MESSAGE =
  "تعذر التأكد من نتيجة تسجيل الدفعة. قد تكون سُجلت. حدّث سجل الدفعات وراجعه قبل محاولة التسجيل مرة أخرى.";

export const REFRESH_FAILED_AFTER_PAYMENT_WARNING =
  "تم تسجيل الدفعة، لكن تعذر تحديث سجل المدفوعات. احتفظ برقم العملية وحدّث السجل قبل تسجيل دفعة أخرى.";

export const REFRESH_FAILED_GENERAL_WARNING =
  "تعذر تحديث بيانات الطلب وسجل المدفوعات من الخادم.";

export const STALE_FINANCIALS_WARNING =
  "تنبيه: الأرصدة المعروضة غير مؤكدة بسبب تعذر تحديث السجل من الخادم.";

// ── Payment Idempotency Intent ───────────────────────────────────────────────

/** Canonical lowercase UUIDv4: version nibble 4 and RFC 4122 variant bits. */
export const CANONICAL_UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function isValidIdempotencyKey(key: unknown): key is string {
  return typeof key === "string" && CANONICAL_UUID_PATTERN.test(key);
}

export function generatePaymentIdempotencyKey(): string {
  return crypto.randomUUID();
}

/**
 * A payment intent that may already have been transmitted.
 * Once stored, its key, amount, reference, order, and actor are immutable.
 * Only a matching server receipt may remove it.
 */
export type TransmittedPaymentIntent = {
  idempotencyKey: string;
  orderId: number;
  canonicalNumber: string;
  actorStaffUserId: number;
  amountMinor: string;
  normalizedReference: string | null;
  state: "transmitted";
  createdAt: number;
};

export type IntentStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export type LoadPaymentIntentResult =
  | { status: "empty" }
  | { status: "ready"; intent: TransmittedPaymentIntent }
  | { status: "foreign_actor" }
  | { status: "unreadable" }
  | { status: "unavailable" };

export const STORAGE_BLOCKED_MESSAGE =
  "تعذر حفظ نية الدفع محلياً بأمان، لذلك لم يُرسل الطلب. تسجيل الدفعة متوقف حتى تتوفر مساحة تخزين مؤقتة في هذا التبويب تسمح بالاسترداد.";

export const MANUAL_RECONCILIATION_MESSAGE =
  "تعذر استرداد نية الدفع المحفوظة بأمان. لا تُرسل دفعة جديدة من هذا التبويب. يلزم تسوية يدوية قبل أي تسجيل.";

export const FOREIGN_INTENT_MESSAGE =
  "توجد نية دفع غير محسومة لموظف آخر على هذا الطلب. لا يمكن عرضها أو استبدالها أو مسحها من هذه الجلسة.";

export const UNRESOLVED_INTENT_MESSAGE =
  "توجد نية دفع أُرسلت سابقاً ولم يُؤكد مصيرها. لا يمكن إنشاء دفعة جديدة لهذا الطلب حتى تُسترد النية نفسها.";

const INTENT_PAYLOAD_MISMATCH_MARK = "مفتاح عدم التكرار";

export function paymentIntentStorageKey(canonicalNumber: string): string {
  return `sindian_payment_intent:${canonicalNumber.trim().toUpperCase()}`;
}

/** sessionStorage for this tab. Throws are treated as unavailable. Never reads cookies or tokens. */
export function sessionIntentStorage(): IntentStorage | null {
  try {
    if (typeof window === "undefined") return null;
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function canonicalOf(value: string): string {
  return value.trim().toUpperCase();
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

function parseStoredIntent(raw: string, canonicalNumber: string): TransmittedPaymentIntent | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const row = parsed as Record<string, unknown>;
  const allowed = new Set([
    "idempotencyKey",
    "orderId",
    "canonicalNumber",
    "actorStaffUserId",
    "amountMinor",
    "normalizedReference",
    "state",
    "createdAt",
  ]);
  if (Object.keys(row).some((key) => !allowed.has(key))) return null;
  if (row.state !== "transmitted") return null;
  if (!isValidIdempotencyKey(row.idempotencyKey)) return null;
  if (typeof row.canonicalNumber !== "string" || row.canonicalNumber !== canonicalNumber) return null;
  if (!isPositiveInt(row.orderId) || !isPositiveInt(row.actorStaffUserId)) return null;
  if (typeof row.amountMinor !== "string" || !/^[1-9]\d*$/.test(row.amountMinor)) return null;
  if (!(row.normalizedReference === null || typeof row.normalizedReference === "string")) return null;
  if (typeof row.createdAt !== "number" || !Number.isFinite(row.createdAt)) return null;
  return {
    idempotencyKey: row.idempotencyKey,
    orderId: row.orderId,
    canonicalNumber: row.canonicalNumber,
    actorStaffUserId: row.actorStaffUserId,
    amountMinor: row.amountMinor,
    normalizedReference: row.normalizedReference,
    state: "transmitted",
    createdAt: row.createdAt,
  };
}

function isQuotaError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const name = (error as { name?: unknown }).name;
  const code = (error as { code?: unknown }).code;
  return name === "QuotaExceededError" || name === "NS_ERROR_DOM_QUOTA_REACHED" || code === 22 || code === 1014;
}

/**
 * Read the intent for one order.
 * A corrupt or unreadable value fails closed: it is not treated as empty and it is not deleted.
 * Another employee's intent is acknowledged without exposing its amount, reference, or key.
 */
export function loadPaymentIntent(
  canonicalNumber: string,
  actorStaffUserId: number,
  storage: IntentStorage | null | undefined
): LoadPaymentIntentResult {
  if (!storage) return { status: "unavailable" };
  const canonical = canonicalOf(canonicalNumber);
  let raw: string | null;
  try {
    raw = storage.getItem(paymentIntentStorageKey(canonical));
  } catch {
    return { status: "unreadable" };
  }
  if (raw == null) return { status: "empty" };
  const intent = parseStoredIntent(raw, canonical);
  if (!intent) return { status: "unreadable" };
  if (!isPositiveInt(actorStaffUserId) || intent.actorStaffUserId !== actorStaffUserId) {
    return { status: "foreign_actor" };
  }
  return { status: "ready", intent };
}

export type PersistIntentResult =
  | { ok: true; intent: TransmittedPaymentIntent }
  | {
      ok: false;
      reason:
        | "unavailable"
        | "quota"
        | "write_failed"
        | "verify_failed"
        | "unreadable"
        | "foreign_actor"
        | "unresolved_intent";
    };

/**
 * Persist a new transmitted intent only when the slot is empty.
 * An existing unresolved intent is never overwritten, even when the form changed.
 * The write is accepted only after a read-back matches every immutable field.
 */
export function persistTransmittedIntent(
  intent: TransmittedPaymentIntent,
  storage: IntentStorage | null | undefined
): PersistIntentResult {
  if (!storage) return { ok: false, reason: "unavailable" };
  const existing = loadPaymentIntent(intent.canonicalNumber, intent.actorStaffUserId, storage);
  if (existing.status === "unreadable") return { ok: false, reason: "unreadable" };
  if (existing.status === "unavailable") return { ok: false, reason: "unavailable" };
  if (existing.status === "foreign_actor") return { ok: false, reason: "foreign_actor" };
  if (existing.status === "ready") {
    return intentsEqual(existing.intent, intent)
      ? { ok: true, intent: existing.intent }
      : { ok: false, reason: "unresolved_intent" };
  }
  try {
    storage.setItem(paymentIntentStorageKey(intent.canonicalNumber), JSON.stringify(intent));
  } catch (error) {
    return { ok: false, reason: isQuotaError(error) ? "quota" : "write_failed" };
  }
  const readBack = loadPaymentIntent(intent.canonicalNumber, intent.actorStaffUserId, storage);
  if (readBack.status !== "ready" || !intentsEqual(readBack.intent, intent)) {
    return { ok: false, reason: "verify_failed" };
  }
  return { ok: true, intent: readBack.intent };
}

export function intentsEqual(left: TransmittedPaymentIntent, right: TransmittedPaymentIntent): boolean {
  return (
    left.idempotencyKey === right.idempotencyKey &&
    left.orderId === right.orderId &&
    left.canonicalNumber === right.canonicalNumber &&
    left.actorStaffUserId === right.actorStaffUserId &&
    left.amountMinor === right.amountMinor &&
    left.normalizedReference === right.normalizedReference &&
    left.state === right.state &&
    left.createdAt === right.createdAt
  );
}

/**
 * Remove an intent only for its originating actor, and only after the caller
 * has a matching server receipt. A foreign or unreadable record is left in place.
 */
export function clearTransmittedIntent(
  canonicalNumber: string,
  actorStaffUserId: number,
  storage: IntentStorage | null | undefined
): { cleared: boolean } {
  const existing = loadPaymentIntent(canonicalNumber, actorStaffUserId, storage);
  if (existing.status !== "ready" || !storage) return { cleared: false };
  try {
    storage.removeItem(paymentIntentStorageKey(canonicalOf(canonicalNumber)));
  } catch {
    return { cleared: false };
  }
  const after = loadPaymentIntent(canonicalNumber, actorStaffUserId, storage);
  return { cleared: after.status === "empty" };
}

export type PaymentTransmissionRequest = {
  orderId: number;
  amountMinor: string;
  reference: string | null;
  idempotencyKey: string;
};

/**
 * Create and durably store one new intent, then hand the exact payload to mutate.
 * Storage failure, a foreign intent, or an unresolved intent never calls mutate.
 */
export function dispatchNewPayment(
  input: {
    actorStaffUserId: number;
    orderId: number;
    canonicalNumber: string;
    amountMinor: string;
    reference: string | null;
    storage: IntentStorage | null | undefined;
    now: number;
    createKey: () => string;
  },
  mutate: (request: PaymentTransmissionRequest) => void
): { sent: true; intent: TransmittedPaymentIntent } | { sent: false; reason: Extract<PersistIntentResult, { ok: false }>["reason"] | "invalid_actor" | "invalid_key" } {
  if (!isPositiveInt(input.actorStaffUserId) || !isPositiveInt(input.orderId)) {
    return { sent: false, reason: "invalid_actor" };
  }
  const existing = loadPaymentIntent(input.canonicalNumber, input.actorStaffUserId, input.storage);
  if (existing.status === "ready") return { sent: false, reason: "unresolved_intent" };
  if (existing.status === "foreign_actor") return { sent: false, reason: "foreign_actor" };
  if (existing.status === "unreadable") return { sent: false, reason: "unreadable" };
  if (existing.status === "unavailable") return { sent: false, reason: "unavailable" };
  const idempotencyKey = input.createKey();
  if (!isValidIdempotencyKey(idempotencyKey)) return { sent: false, reason: "invalid_key" };
  const intent: TransmittedPaymentIntent = {
    idempotencyKey,
    orderId: input.orderId,
    canonicalNumber: canonicalOf(input.canonicalNumber),
    actorStaffUserId: input.actorStaffUserId,
    amountMinor: input.amountMinor,
    normalizedReference: input.reference,
    state: "transmitted",
    createdAt: input.now,
  };
  const saved = persistTransmittedIntent(intent, input.storage);
  if (!saved.ok) return { sent: false, reason: saved.reason };
  mutate({
    orderId: saved.intent.orderId,
    amountMinor: saved.intent.amountMinor,
    reference: saved.intent.normalizedReference,
    idempotencyKey: saved.intent.idempotencyKey,
  });
  return { sent: true, intent: saved.intent };
}

/**
 * Replay the saved intent exactly. Never generates a key and never reads the form.
 * Eligibility to create a new payment is irrelevant here.
 */
export function dispatchRecovery(
  input: {
    canonicalNumber: string;
    actorStaffUserId: number;
    storage: IntentStorage | null | undefined;
  },
  mutate: (request: PaymentTransmissionRequest) => void
): { sent: true; intent: TransmittedPaymentIntent } | { sent: false; reason: LoadPaymentIntentResult["status"] } {
  const existing = loadPaymentIntent(input.canonicalNumber, input.actorStaffUserId, input.storage);
  if (existing.status !== "ready") return { sent: false, reason: existing.status };
  mutate({
    orderId: existing.intent.orderId,
    amountMinor: existing.intent.amountMinor,
    reference: existing.intent.normalizedReference,
    idempotencyKey: existing.intent.idempotencyKey,
  });
  return { sent: true, intent: existing.intent };
}

export function receiptMatchesIntent(
  intent: TransmittedPaymentIntent,
  receipt: { paymentId: number; orderId: number; canonicalNumber: string; amountMinor: string }
): boolean {
  return (
    Number.isInteger(receipt.paymentId) &&
    receipt.paymentId > 0 &&
    receipt.orderId === intent.orderId &&
    receipt.canonicalNumber === intent.canonicalNumber &&
    receipt.amountMinor === intent.amountMinor
  );
}

/** A definite initial refusal that can only be returned when the key was not stored. */
export function shouldClearIntentAfterInitialError(error: unknown): boolean {
  const code = (error as { data?: { code?: unknown } } | null)?.data?.code;
  if (typeof code !== "string") return false;
  if (code === "UNAUTHORIZED" || code === "FORBIDDEN") return false;
  if (code === "CONFLICT") {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.includes(INTENT_PAYLOAD_MISMATCH_MARK)) return false;
    return true;
  }
  return code === "BAD_REQUEST" || code === "NOT_FOUND" || code === "PRECONDITION_FAILED";
}

/** A rejected recovery never proves the original payment did not commit. */
export function shouldClearIntentAfterRecoveryError(_error: unknown): boolean {
  return false;
}

/**
 * Refreshing payment history updates the snapshot only.
 * It does not resolve an unresolved intent and does not clear uncertainty while one exists.
 */
export function applyHistoryRefresh(input: {
  uncertain: boolean;
  refreshFailed: boolean;
  intentUnresolved: boolean;
}): { uncertain: boolean; refreshFailed: false; resolvesIntent: false } {
  return {
    uncertain: input.intentUnresolved ? true : input.uncertain,
    refreshFailed: false,
    resolvesIntent: false,
  };
}

export type PaymentOutcome =
  | { kind: "success"; paymentId: number; amountMinor: string; canonicalNumber: string; replayed?: boolean }
  | { kind: "rejected"; message: string }
  | { kind: "uncertain" };

export type TotalOutcome =
  | { kind: "success"; amountMinor: string; applied: boolean; canonicalNumber: string }
  | { kind: "error"; message: string; uncertain: boolean };

export type OrderSessionState = {
  paymentOutcome: PaymentOutcome | null;
  uncertain: boolean;
  refreshFailed: boolean;
  totalOutcome: TotalOutcome | null;
};

export function createInitialOrderSessionState(): OrderSessionState {
  return {
    paymentOutcome: null,
    uncertain: false,
    refreshFailed: false,
    totalOutcome: null,
  };
}

export function updateOrderSessionMap(
  currentMap: Record<string, OrderSessionState>,
  canonicalNumber: string,
  patch: Partial<OrderSessionState>
): Record<string, OrderSessionState> {
  const existing = currentMap[canonicalNumber] ?? createInitialOrderSessionState();
  return {
    ...currentMap,
    [canonicalNumber]: {
      ...existing,
      ...patch,
    },
  };
}

// ── Display ──────────────────────────────────────────────────────────────────

const STATUS_LABELS: Record<string, string> = {
  draft: "مسودة",
  coordinator_review: "مراجعة المنسق",
  admin_review: "مراجعة المدير",
  approved: "معتمد",
  rejected: "مرفوض",
  cancelled: "ملغى",
};

export function commercialStatusLabelAr(status: string | null | undefined): string {
  if (status == null) return "خارج دورة الاعتماد التجارية";
  return STATUS_LABELS[status] ?? "حالة غير معروفة";
}

/** Receipt time in Riyadh, stable across the staff member's own timezone. */
export function formatReceivedAt(epochMs: number): string {
  if (!Number.isFinite(epochMs)) return "—";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Riyadh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date(epochMs));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}`;
}
