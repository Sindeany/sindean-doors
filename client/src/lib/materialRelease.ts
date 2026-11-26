/**
 * Helpers for Material Release Desk (مكتب صرف المواد لمسؤول المستودع).
 */

export const MATERIAL_RELEASE_DESK_PATH = "/admin/inventory/material-release";
export const MATERIAL_RELEASE_ROLE = "stock_manager";

export type MaterialReleaseDeskAccess = "loading" | "needs_staff_identity" | "forbidden" | "allowed";

/**
 * Both stock_manager and admin can view the desk, but only stock_manager can execute the release.
 */
export function canUseMaterialReleaseDesk(roles: readonly string[] | null | undefined): boolean {
  if (!roles) return false;
  return roles.some((role) => role === MATERIAL_RELEASE_ROLE || role === "admin" || role === "production_manager");
}

export function canPerformMaterialRelease(roles: readonly string[] | null | undefined): boolean {
  if (!roles) return false;
  return roles.includes(MATERIAL_RELEASE_ROLE);
}

export function materialReleaseDeskAccess(
  me: { roles: readonly string[] } | null | undefined,
  meStatus: "pending" | "success" | "error"
): MaterialReleaseDeskAccess {
  if (meStatus === "pending") return "loading";
  if (meStatus !== "success" || !me) return "needs_staff_identity";
  if (!canUseMaterialReleaseDesk(me.roles)) return "forbidden";
  return "allowed";
}

const IDEMPOTENCY_KEY_REGEX = /^[A-Za-z0-9][A-Za-z0-9_-]{7,63}$/;

/**
 * Generates a collision-resistant, valid idempotency key conforming to
 * ^[A-Za-z0-9][A-Za-z0-9_-]{7,63}$
 */
export function generateMaterialReleaseIdempotencyKey(orderId: number): string {
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 8);
  const key = `mr-ord${orderId}-${ts}-${rand}`;
  if (!IDEMPOTENCY_KEY_REGEX.test(key)) {
    throw new Error("Generated idempotency key failed format constraint");
  }
  return key;
}

export type MaterialLineStockKind = "reserved" | "unreserved" | "short";

/**
 * Display-only distinction for a BOM line.
 * "غير محجوز بعد" when on-hand stock covers the requirement but nothing is reserved yet.
 * "نقص" when on-hand stock is below the requirement.
 * Uses the quantities the desk already received; it does not change reservation.
 */
export function materialLineStockView(line: {
  isReserved: boolean;
  requiredQty: number | string;
  availableQty: number | string;
}): { kind: MaterialLineStockKind; label: string } {
  if (line.isReserved) return { kind: "reserved", label: "محجوز" };
  const required = Number(line.requiredQty);
  const available = Number(line.availableQty);
  if (Number.isFinite(required) && Number.isFinite(available) && available >= required) {
    return { kind: "unreserved", label: "غير محجوز بعد" };
  }
  const missing =
    Number.isFinite(required) && Number.isFinite(available) ? Math.max(0, required - available) : 0;
  return { kind: "short", label: missing > 0 ? `نقص (${missing})` : "نقص" };
}

export function materialStateMeta(state: string): {
  labelAr: string;
  color: string;
  bg: string;
  border: string;
  description: string;
} {
  switch (state) {
    case "fully_reserved":
      return {
        labelAr: "محجوز بالكامل (جاهز للصرف)",
        color: "text-emerald-700",
        bg: "bg-emerald-50",
        border: "border-emerald-200",
        description: "جميع بنود لقطة BOM المعتمدة محجوزة من المخزون، والطلب جاهز لإصدار أمر الصرف. الحجز لا يشمل مكوناً لم تُنتجه قواعد BOM؛ راجع تنبيهات التغطية إن وُجدت.",
      };
    case "partially_reserved":
      return {
        labelAr: "حجز جزئي (يوجد نقص)",
        color: "text-amber-800",
        bg: "bg-amber-50",
        border: "border-amber-200",
        description: "تم حجز جزء من المواد، ويوجد نقص في بعض البنود يلزم استكماله بالمستودع.",
      };
    case "pending_materials":
      return {
        labelAr: "بانتظار الحجز",
        color: "text-blue-700",
        bg: "bg-blue-50",
        border: "border-blue-200",
        description: "الطلب معتمد ويحتاج إلى بدء فحص المخزون وحجز المواد المطلوبة.",
      };
    case "released":
      return {
        labelAr: "تم صرف المواد للإنتاج",
        color: "text-purple-700",
        bg: "bg-purple-50",
        border: "border-purple-200",
        description: "تم إصدار أمر صرف المواد للمصنع وخُصمت الكميات فعلياً من المخزون.",
      };
    case "not_started":
    default:
      return {
        labelAr: "لم تبدأ",
        color: "text-gray-600",
        bg: "bg-gray-100",
        border: "border-gray-200",
        description: "لم تبدأ إجراءات المواد لهذا الطلب.",
      };
  }
}

export function commercialStatusMeta(status: string): {
  labelAr: string;
  color: string;
  bg: string;
} {
  switch (status) {
    case "approved":
      return { labelAr: "معتمد", color: "text-emerald-700", bg: "bg-emerald-50" };
    case "admin_review":
      return { labelAr: "مراجعة الإدارة", color: "text-blue-700", bg: "bg-blue-50" };
    case "coordinator_review":
      return { labelAr: "مراجعة المنسق", color: "text-sky-700", bg: "bg-sky-50" };
    case "rejected":
      return { labelAr: "مرفوض", color: "text-red-700", bg: "bg-red-50" };
    case "cancelled":
      return { labelAr: "ملغى", color: "text-gray-500", bg: "bg-gray-100" };
    case "draft":
    default:
      return { labelAr: "مسودة", color: "text-amber-700", bg: "bg-amber-50" };
  }
}
