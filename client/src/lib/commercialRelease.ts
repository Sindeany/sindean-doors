/**
 * Helpers for Commercial Release Desk (مكتب إذن الصرف التجاري لمنسق المبيعات).
 */
import { formatHalalasAsSar } from "@shared/money-format";

export const COMMERCIAL_RELEASE_DESK_PATH = "/admin/orders/commercial-release";
export const COMMERCIAL_RELEASE_ROLE = "sales_coordinator";

export type CommercialReleaseDeskAccess = "loading" | "needs_staff_identity" | "forbidden" | "allowed";

/**
 * Both sales_coordinator and admin can view the desk, but ONLY sales_coordinator can execute the release.
 * Admin does not have automatic execution privileges unless they explicitly carry the sales_coordinator role.
 */
export function canUseCommercialReleaseDesk(roles: readonly string[] | null | undefined): boolean {
  if (!roles) return false;
  return roles.some((role) => role === COMMERCIAL_RELEASE_ROLE || role === "admin");
}

export function canPerformCommercialRelease(roles: readonly string[] | null | undefined): boolean {
  if (!roles) return false;
  return roles.includes(COMMERCIAL_RELEASE_ROLE);
}

export function commercialReleaseDeskAccess(
  me: { roles: readonly string[] } | null | undefined,
  meStatus: "pending" | "success" | "error"
): CommercialReleaseDeskAccess {
  if (meStatus === "pending") return "loading";
  if (meStatus !== "success" || !me) return "needs_staff_identity";
  if (!canUseCommercialReleaseDesk(me.roles)) return "forbidden";
  return "allowed";
}

/**
 * Generates an RFC 4122 canonical UUIDv4 string for commercial release idempotency keys.
 */
export function generateCommercialReleaseIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/**
 * Formats minor halalas to SAR with Latin digits and two decimal places.
 * E.g. "5000000" -> "50,000.00 ر.س"
 */
export function formatHalalasToSar(minor: string | bigint | number | null | undefined): string {
  return formatHalalasAsSar(minor);
}

export function commercialStatusMeta(status: string | null | undefined): {
  labelAr: string;
  color: string;
  bg: string;
  border: string;
} {
  switch (status) {
    case "approved":
      return {
        labelAr: "معتمد تجارياً",
        color: "text-emerald-700",
        bg: "bg-emerald-50",
        border: "border-emerald-200",
      };
    case "coordinator_review":
      return {
        labelAr: "مراجعة المنسق",
        color: "text-blue-700",
        bg: "bg-blue-50",
        border: "border-blue-200",
      };
    case "admin_review":
      return {
        labelAr: "مراجعة الإدارة",
        color: "text-indigo-700",
        bg: "bg-indigo-50",
        border: "border-indigo-200",
      };
    case "rejected":
      return {
        labelAr: "مرفوض",
        color: "text-red-700",
        bg: "bg-red-50",
        border: "border-red-200",
      };
    case "cancelled":
      return {
        labelAr: "ملغى",
        color: "text-gray-600",
        bg: "bg-gray-100",
        border: "border-gray-200",
      };
    default:
      return {
        labelAr: "مسودة",
        color: "text-amber-700",
        bg: "bg-amber-50",
        border: "border-amber-200",
      };
  }
}
