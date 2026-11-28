import { useEffect, useState } from "react";
import { useLocation, useSearch } from "wouter";
import {
  FileCheck2,
  FilePlus,
  LogOut,
  Menu,
  PackageCheck,
  Percent,
  ShieldCheck,
  Truck,
  Factory,
  Wrench,
  CreditCard,
  ClipboardCheck,
  SlidersHorizontal,
  BadgeCheck,
  Layers,
  Warehouse,
  ScanLine,
} from "lucide-react";
import AppShell from "@/components/shell/AppShell";
import { ShellNavGroup, ShellNavLink, ShellSidebar } from "@/components/shell/ShellSidebar";
import { staffIdentityFromServer } from "@/lib/staffIdentity";
import {
  ADMIN_SESSION_NAV_NOTE,
  STAFF_DESK_GROUP_LABELS,
  visibleStaffDesks,
  type StaffDeskDefinition,
  type StaffDeskGroupId,
} from "@/lib/staffDeskNav";
import { staffRoleLabelAr } from "@/lib/staffRoles";
import { trpc } from "@/lib/trpc";
import { useLanguage } from "@/contexts/LanguageContext";

const GROUP_ORDER: StaffDeskGroupId[] = ["sales", "warehouse", "production", "management"];

const DESK_ICONS: Record<string, React.ReactNode> = {
  "factory-order": <FilePlus className="w-5 h-5" />,
  "commercial-approval": <ClipboardCheck className="w-5 h-5" />,
  payments: <CreditCard className="w-5 h-5" />,
  "advance-policy": <Percent className="w-5 h-5" />,
  "commercial-release": <FileCheck2 className="w-5 h-5" />,
  "material-release": <PackageCheck className="w-5 h-5" />,
  inventory: <Warehouse className="w-5 h-5" />,
  stocktaking: <ScanLine className="w-5 h-5" />,
  "shop-floor": <Factory className="w-5 h-5" />,
  qc: <ShieldCheck className="w-5 h-5" />,
  delivery: <Truck className="w-5 h-5" />,
  "work-orders": <Wrench className="w-5 h-5" />,
  "factory-settings": <SlidersHorizontal className="w-5 h-5" />,
  "payment-confirmations": <BadgeCheck className="w-5 h-5" />,
  "bom-rules": <Layers className="w-5 h-5" />,
};

function deskIsActive(desk: StaffDeskDefinition, location: string): boolean {
  const paths = [desk.path, ...(desk.aliases ?? [])];
  return paths.some((path) => location === path || location.startsWith(`${path}/`));
}

export default function StaffLayout({ children }: { children: React.ReactNode }) {
  const { dir } = useLanguage();
  const [location, navigate] = useLocation();
  const search = useSearch();
  const utils = trpc.useUtils();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const isRtl = dir === "rtl";

  const me = trpc.staffAuth.me.useQuery(undefined, {
    retry: false,
    refetchOnWindowFocus: false,
  });
  const identity = me.isSuccess ? staffIdentityFromServer(me.data) : null;

  const logout = trpc.staffAuth.logout.useMutation({
    onSettled: () => {
      utils.staffAuth.me.reset();
      navigate("/staff/login");
    },
  });

  useEffect(() => {
    if (me.isLoading || me.isSuccess) return;
    const nextPath = search ? `${location}?${search}` : location;
    navigate(`/staff/login?next=${encodeURIComponent(nextPath)}`);
  }, [me.isLoading, me.isSuccess, location, search, navigate]);

  if (!identity) return null;

  const desks = visibleStaffDesks(identity.roles);
  const activeId = desks
    .filter((desk) => deskIsActive(desk, location))
    .sort((a, b) => b.path.length - a.path.length)[0]?.id;
  const grouped = GROUP_ORDER.map((group) => ({
    group,
    items: desks.filter((desk) => desk.group === group),
  })).filter((group) => group.items.length > 0);
  const roleLine =
    identity.roles.length > 0
      ? identity.roles.map((role) => staffRoleLabelAr(role)).join("، ")
      : "لا توجد أدوار";

  const SidebarContent = () => (
    <ShellSidebar
      dir={dir}
      collapsed={collapsed}
      isRtl={isRtl}
      collapseLabel="طي القائمة"
      onToggleCollapsed={() => setCollapsed((value) => !value)}
      logo={
        <div className="flex items-center gap-3 px-5 py-5 border-b border-white/10">
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 font-bold text-sm"
            style={{ background: "oklch(0.68 0.10 60)", color: "oklch(0.15 0.03 160)" }}
          >
            س
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <div className="font-bold text-white text-sm" style={{ fontFamily: "DM Serif Display, serif" }}>
                سنديان
              </div>
              <div className="text-xs" style={{ color: "oklch(0.68 0.10 60)" }}>
                مكاتب الموظفين
              </div>
            </div>
          )}
        </div>
      }
    >
      {grouped.map((group, index) => (
        <div key={group.group} className="space-y-1">
          <ShellNavGroup
            label={STAFF_DESK_GROUP_LABELS[group.group]}
            collapsed={collapsed}
            first={index === 0}
          />
          {group.items.map((desk) => (
            <ShellNavLink
              key={desk.id}
              href={desk.path}
              label={desk.labelAr}
              icon={DESK_ICONS[desk.id]}
              active={desk.id === activeId}
              collapsed={collapsed}
              note={desk.requiresAdminSession ? ADMIN_SESSION_NAV_NOTE : undefined}
              onClick={() => setMobileOpen(false)}
            />
          ))}
        </div>
      ))}
      </ShellSidebar>
  );

  return (
    <AppShell
      dir={dir}
      collapsed={collapsed}
      mobileOpen={mobileOpen}
      onMobileClose={() => setMobileOpen(false)}
      renderSidebar={() => <SidebarContent />}
      header={
        <header
          className="flex items-center justify-between gap-3 px-4 sm:px-6 py-4 border-b flex-shrink-0"
          style={{ background: "white", borderColor: "#E5E7EB" }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-lg hover:bg-gray-100 transition-colors"
              aria-label="فتح القائمة"
            >
              <Menu className="w-5 h-5 text-gray-600" />
            </button>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-gray-900 truncate">{identity.name}</div>
              <div className="text-xs text-gray-500 truncate" title={roleLine}>
                {roleLine}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => logout.mutate()}
            disabled={logout.isPending}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-red-500 hover:bg-red-50 transition-colors border border-red-200 disabled:opacity-60"
          >
            <LogOut className="w-3.5 h-3.5" />
            {logout.isPending ? "جارٍ الخروج" : "خروج"}
          </button>
        </header>
      }
    >
      <div className="mx-auto w-full max-w-7xl">{children}</div>
    </AppShell>
  );
}
