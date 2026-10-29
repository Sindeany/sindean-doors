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
  malformed: "صيغة المبلغ غير صحيحة. اكتب المبلغ بخانتين عشريتين، مثال: 1500.00",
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

/**
 * Strict two-decimal SAR text to halala text.
 * "10.50" -> "1050". Rejects empty, negative, malformed, zero, more than two
 * decimals, and values above the signed 64-bit ceiling. Only strings and BigInt.
 */
export function parseSarToMinor(
  input: string
): { ok: true; minor: string } | { ok: false; code: SarErrorCode } {
  const text = toLatinDigits(input.trim());
  if (!text) return { ok: false, code: "empty" };
  if (text.startsWith("-")) return { ok: false, code: "negative" };
  if (/^\d+\.\d{3,}$/.test(text)) return { ok: false, code: "too_many_decimals" };
  const match = /^(0|[1-9]\d*)\.(\d{2})$/.exec(text);
  if (!match) return { ok: false, code: "malformed" };
  const minor = BigInt(`${match[1]}${match[2]}`);
  if (minor === 0n) return { ok: false, code: "zero" };
  if (minor > MAX_MINOR_UNITS) return { ok: false, code: "overflow" };
  return { ok: true, minor: minor.toString(10) };
}

/** Halala text to SAR text with two decimals and grouped thousands. */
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
  | "uncertain"
  | "unverified"
  | "not_allowed"
  | null;

/**
 * Submission is blocked while a request is in flight, after an uncertain
 * outcome until the history has been refreshed, when the current financial
 * state is unverified (such as after a failed post-payment refresh), and
 * whenever the server said recording is not currently allowed.
 */
export function paymentSubmitBlock(input: {
  pending: boolean;
  uncertain: boolean;
  canRecordPayment: boolean;
  unverified?: boolean;
}): PaymentSubmitBlock {
  if (input.pending) return "pending";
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

export type PaymentOutcome =
  | { kind: "success"; paymentId: number; amountMinor: string; canonicalNumber: string }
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
