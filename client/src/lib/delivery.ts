/**
 * Delivery domain helpers for client-side Delivery Desk (واجهة التسليم الفعلي للأبواب).
 * Enforces production_manager exclusive delivery execution role per factory domain spec.
 */

export const DELIVERY_DESK_PATH = "/admin/orders/delivery";
export const DELIVERY_EXECUTION_ROLE = "production_manager";

export type DeliveryDeskAccess =
  | "loading"
  | "needs_staff_identity"
  | "forbidden"
  | "allowed";

export type DeliveryState =
  | "not_ready"
  | "ready_for_delivery"
  | "partially_delivered"
  | "completed";

export type RecipientType =
  | "customer"
  | "representative"
  | "driver"
  | "contractor";

export type ProofOfDeliveryType =
  | "signature"
  | "signed_receipt"
  | "photo"
  | "otp";

/**
 * Both production_manager and admin can view the delivery desk,
 * but ONLY production_manager can execute the delivery mutation.
 * Admin does NOT have execution privileges unless explicitly carrying production_manager role.
 */
export function canUseDeliveryDesk(
  roles: readonly string[] | null | undefined
): boolean {
  if (!roles) return false;
  return roles.some((role) => role === DELIVERY_EXECUTION_ROLE || role === "admin");
}

export function canPerformDelivery(
  roles: readonly string[] | null | undefined
): boolean {
  if (!roles) return false;
  return roles.includes(DELIVERY_EXECUTION_ROLE);
}

export function deliveryDeskAccess(
  me: { roles: readonly string[] } | null | undefined,
  meStatus: "pending" | "success" | "error"
): DeliveryDeskAccess {
  if (meStatus === "pending") return "loading";
  if (meStatus !== "success" || !me) return "needs_staff_identity";
  if (!canUseDeliveryDesk(me.roles)) return "forbidden";
  return "allowed";
}

/**
 * Generates an RFC 4122 canonical UUIDv4 string for delivery idempotency keys.
 */
export function generateDeliveryIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export interface DeliveryStateMeta {
  labelAr: string;
  badgeClass: string;
  dotClass: string;
}

export const DELIVERY_STATE_META: Record<DeliveryState, DeliveryStateMeta> = {
  ready_for_delivery: {
    labelAr: "جاهز للتسليم",
    badgeClass: "bg-emerald-500/10 text-emerald-700 border-emerald-300 dark:border-emerald-700 dark:text-emerald-300",
    dotClass: "bg-emerald-500",
  },
  partially_delivered: {
    labelAr: "مسلّم جزئياً",
    badgeClass: "bg-amber-500/10 text-amber-700 border-amber-300 dark:border-amber-700 dark:text-amber-300",
    dotClass: "bg-amber-500",
  },
  completed: {
    labelAr: "مكتمل التسليم",
    badgeClass: "bg-blue-500/10 text-blue-700 border-blue-300 dark:border-blue-700 dark:text-blue-300",
    dotClass: "bg-blue-500",
  },
  not_ready: {
    labelAr: "غير جاهز للتسليم",
    badgeClass: "bg-rose-500/10 text-rose-700 border-rose-300 dark:border-rose-700 dark:text-rose-300",
    dotClass: "bg-rose-500",
  },
};

export function deliveryStateMeta(state: DeliveryState | string): DeliveryStateMeta {
  return (
    DELIVERY_STATE_META[state as DeliveryState] ?? {
      labelAr: state,
      badgeClass: "bg-muted text-muted-foreground border-border",
      dotClass: "bg-muted-foreground",
    }
  );
}

export const RECIPIENT_TYPES: Array<{ id: RecipientType; labelAr: string; desc: string }> = [
  { id: "customer", labelAr: "العميل مباشرة", desc: "استلام شخصي من العميل المسجل بالطلب" },
  { id: "representative", labelAr: "مفوّض / ممثل", desc: "مندوب أو شخص مفوض بموجب خطاب أو تفويض" },
  { id: "driver", labelAr: "سائق ناقل", desc: "سائق شاحنة نقل أو شركة شحن" },
  { id: "contractor", labelAr: "مقاول / مهندس الموقع", desc: "المقاول المنفذ أو المشرف الميداني" },
];

export const PROOF_TYPES: Array<{ id: ProofOfDeliveryType; labelAr: string; desc: string }> = [
  { id: "signature", labelAr: "توقيع المستلم", desc: "توقيع حي على بيان الاستلام الميداني" },
  { id: "signed_receipt", labelAr: "سند استلام موقّع", desc: "سند استلام ورقي مرقم أو وثيقة استلام موقعة" },
  { id: "photo", labelAr: "صورة توثيقية للأبواب", desc: "التقاط صور للأبواب أثناء التحميل أو التسليم" },
  { id: "otp", labelAr: "رمز تحقق بالجوال", desc: "رمز تأكيد نصي مستلم من جوال العميل" },
];

export function recipientTypeLabelAr(id: string | null | undefined): string {
  return RECIPIENT_TYPES.find((item) => item.id === id)?.labelAr ?? (id || "—");
}

export function proofTypeLabelAr(id: string | null | undefined): string {
  return PROOF_TYPES.find((item) => item.id === id)?.labelAr ?? (id || "—");
}
