/**
 * Which staff desks appear in the staff shell.
 *
 * Each `allow` calls the gate the desk already uses. Desk pages keep their
 * own checks. Conflicts below are recorded, not resolved:
 * - Factory-order entry and the payment desk do not treat `admin` as enough,
 *   while the other sales desks do.
 * - Material release's function also allows `production_manager`. The desk's
 *   forbidden copy names only stock_manager and admin.
 * - Commercial approval's code allows `sales_person`. Its forbidden copy names
 *   coordinator and admin only.
 * - QC's code allows `packing`. Its forbidden copy names production_manager
 *   and admin only.
 */
import { canUseCommercialReleaseDesk } from "@/lib/commercialRelease";
import { canUseDeliveryDesk } from "@/lib/delivery";
import { canUseMaterialReleaseDesk } from "@/lib/materialRelease";
import { canAccessShopFloor } from "@/lib/shopFloor";
import { canCreateFactoryOrder } from "@/lib/staffFactoryOrder";
import { canUsePaymentDesk } from "@/lib/staffOrderPayment";

export type StaffDeskGroupId = "sales" | "warehouse" | "production" | "management";

export type StaffDeskDefinition = {
  id: string;
  group: StaffDeskGroupId;
  labelAr: string;
  path: string;
  aliases?: readonly string[];
  allow: (roles: readonly string[] | null | undefined) => boolean;
  /** The link is visible, but the page still uses AdminLayout. */
  requiresAdminSession?: boolean;
};

export const STAFF_DESK_GROUP_LABELS: Record<StaffDeskGroupId, string> = {
  sales: "المبيعات",
  warehouse: "المستودع",
  production: "الإنتاج",
  management: "الإدارة",
};

export const ADMIN_SESSION_NAV_NOTE = "تتطلب دخول الإدارة";

/** StaffCommercialApprovalDesk: sales_coordinator || admin || sales_person. */
export function canOpenCommercialApprovalDesk(
  roles: readonly string[] | null | undefined
): boolean {
  if (!roles) return false;
  return (
    roles.includes("sales_coordinator") ||
    roles.includes("admin") ||
    roles.includes("sales_person")
  );
}

/** StaffAdvancePolicyDesk: admin only. */
export function canOpenAdvancePolicyDesk(
  roles: readonly string[] | null | undefined
): boolean {
  if (!roles) return false;
  return roles.includes("admin");
}

/** AdminQCInspection: production_manager || admin || packing. */
export function canOpenQcDesk(roles: readonly string[] | null | undefined): boolean {
  if (!roles) return false;
  return (
    roles.includes("production_manager") ||
    roles.includes("admin") ||
    roles.includes("packing")
  );
}

/** Shown for production_manager and admin. The page itself still requires admin login. */
export function canSeeWorkOrdersNav(roles: readonly string[] | null | undefined): boolean {
  if (!roles) return false;
  return roles.includes("production_manager") || roles.includes("admin");
}

/**
 * Inventory and stocktaking pages: stock_manager or admin staff session (the legacy admin
 * session also opens them through AdminLayout). Server: inventory.list/create/update/delete
 * accept the same roles; movements and stocktake approval stay stock_manager only.
 */
export function canUseStockDesk(roles: readonly string[] | null | undefined): boolean {
  if (!roles) return false;
  return roles.includes("stock_manager") || roles.includes("admin");
}

/** Factory settings page: admin staff session only. */
export function canOpenFactorySettings(roles: readonly string[] | null | undefined): boolean {
  if (!roles) return false;
  return roles.includes("admin");
}

export const STAFF_DESKS: readonly StaffDeskDefinition[] = [
  {
    id: "factory-order",
    group: "sales",
    labelAr: "طلب مصنع جديد",
    path: "/admin/orders/new",
    allow: canCreateFactoryOrder,
  },
  {
    id: "commercial-approval",
    group: "sales",
    labelAr: "الاعتماد التجاري",
    path: "/admin/orders/approval",
    aliases: ["/admin/orders/commercial-approval"],
    allow: canOpenCommercialApprovalDesk,
  },
  {
    id: "payments",
    group: "sales",
    labelAr: "مكتب الدفعات",
    path: "/admin/orders/payments",
    allow: canUsePaymentDesk,
  },
  {
    id: "advance-policy",
    group: "sales",
    labelAr: "سياسة الدفعة المقدمة",
    path: "/admin/orders/advance-policy",
    aliases: ["/admin/advance-policy"],
    allow: canOpenAdvancePolicyDesk,
  },
  {
    id: "commercial-release",
    group: "sales",
    labelAr: "إذن الصرف التجاري",
    path: "/admin/orders/commercial-release",
    allow: canUseCommercialReleaseDesk,
  },
  {
    id: "material-release",
    group: "warehouse",
    labelAr: "صرف المواد",
    path: "/admin/inventory/material-release",
    allow: canUseMaterialReleaseDesk,
  },
  {
    id: "inventory",
    group: "warehouse",
    labelAr: "إدارة المخزون",
    path: "/admin/inventory",
    allow: canUseStockDesk,
  },
  {
    id: "stocktaking",
    group: "warehouse",
    labelAr: "الجرد الدوري",
    path: "/admin/stocktaking",
    allow: canUseStockDesk,
  },
  {
    id: "shop-floor",
    group: "production",
    labelAr: "أرضية المصنع",
    path: "/admin/production/floor",
    allow: canAccessShopFloor,
  },
  {
    id: "qc",
    group: "production",
    labelAr: "فحص الجودة",
    path: "/admin/qc",
    allow: canOpenQcDesk,
  },
  {
    id: "delivery",
    group: "production",
    labelAr: "التسليم",
    path: "/admin/orders/delivery",
    aliases: ["/admin/delivery"],
    allow: canUseDeliveryDesk,
  },
  {
    id: "work-orders",
    group: "production",
    labelAr: "أوامر التشغيل",
    path: "/admin/work-orders",
    allow: canSeeWorkOrdersNav,
    requiresAdminSession: true,
  },
  {
    id: "payment-confirmations",
    group: "management",
    labelAr: "تأكيد الدفعات",
    path: "/admin/orders/payment-confirmations",
    allow: canOpenFactorySettings,
  },
  {
    id: "bom-rules",
    group: "management",
    labelAr: "قواعد المواد",
    path: "/admin/bom-rules",
    aliases: ["/admin/bom"],
    allow: canOpenFactorySettings,
  },
  {
    id: "factory-settings",
    group: "management",
    labelAr: "إعدادات المصنع",
    path: "/admin/settings/factory",
    allow: canOpenFactorySettings,
  },
];

export function visibleStaffDesks(
  roles: readonly string[] | null | undefined
): StaffDeskDefinition[] {
  return STAFF_DESKS.filter((desk) => desk.allow(roles));
}

export function visibleStaffDeskIds(roles: readonly string[] | null | undefined): string[] {
  return visibleStaffDesks(roles).map((desk) => desk.id);
}

/** First workflow desk this role may open. Skips pages that still need the admin session. */
export function firstStaffDeskPath(roles: readonly string[] | null | undefined): string | null {
  const desk = STAFF_DESKS.find((item) => !item.requiresAdminSession && item.allow(roles));
  return desk?.path ?? null;
}

const INTERNAL_PREFIXES = ["/admin/", "/staff/"] as const;

/**
 * Accepts an in-app path that starts with /admin/ or /staff/.
 * Rejects external, protocol-relative, and script URLs.
 */
export function safeStaffNextPath(candidate: string | null | undefined): string | null {
  if (typeof candidate !== "string") return null;
  const value = candidate.trim();
  if (!value.startsWith("/")) return null;
  if (value.startsWith("//")) return null;
  if (value.includes("\\") || value.includes(":") || value.includes("//")) return null;
  if (/[\u0000-\u001F\s]/.test(value)) return null;
  if (value.split("/").some((part) => part === "." || part === "..")) return null;
  if (!INTERNAL_PREFIXES.some((prefix) => value.startsWith(prefix))) return null;
  if (
    value === "/staff" ||
    value.startsWith("/staff?") ||
    value.startsWith("/staff#") ||
    value === "/staff/login" ||
    value.startsWith("/staff/login?") ||
    value.startsWith("/staff/login#")
  ) {
    return null;
  }
  return value;
}

export function staffLandingPath(
  roles: readonly string[] | null | undefined,
  next: string | null | undefined
): string | null {
  return safeStaffNextPath(next) ?? firstStaffDeskPath(roles);
}
