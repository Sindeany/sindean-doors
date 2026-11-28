/**
 * Shell for the stock pages (inventory, stocktaking).
 *
 * A staff session with stock_manager or admin opens the page in the staff shell.
 * Otherwise the legacy admin session keeps AdminLayout as before.
 * With neither session, the staff login opens and returns here.
 */
import { useEffect } from "react";
import { useLocation, useSearch } from "wouter";
import { ShieldAlert } from "lucide-react";
import AdminLayout from "@/components/admin/AdminLayout";
import StaffLayout from "@/components/admin/StaffLayout";
import { useAdminAuth } from "@/contexts/AdminAuthContext";
import { stockDeskShell } from "@/lib/stockDeskShell";
import { trpc } from "@/lib/trpc";

export default function StockDeskLayout({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  const [location, navigate] = useLocation();
  const search = useSearch();
  const { isAdminLoggedIn, isCheckingAuth } = useAdminAuth();
  const staffMe = trpc.staffAuth.me.useQuery(undefined, {
    retry: false,
    refetchOnWindowFocus: false,
  });

  const shell = stockDeskShell({
    staffLoading: staffMe.isLoading,
    staffRoles: staffMe.isSuccess ? staffMe.data.roles : null,
    adminChecking: isCheckingAuth,
    adminLoggedIn: isAdminLoggedIn,
  });

  useEffect(() => {
    if (shell !== "login") return;
    const nextPath = search ? `${location}?${search}` : location;
    navigate(`/staff/login?next=${encodeURIComponent(nextPath)}`);
  }, [shell, location, search, navigate]);

  if (shell === "loading" || shell === "login") return null;

  if (shell === "admin") {
    return (
      <AdminLayout title={title} subtitle={subtitle}>
        {children}
      </AdminLayout>
    );
  }

  if (shell === "forbidden") {
    return (
      <StaffLayout>
        <div className="max-w-xl mx-auto my-12 rounded-xl border border-amber-200 bg-amber-50 p-6 space-y-3" dir="rtl">
          <div className="flex items-center gap-3 text-amber-800">
            <ShieldAlert className="w-6 h-6 shrink-0" />
            <h2 className="text-base font-bold">ليست لديك صلاحية هذه الصفحة</h2>
          </div>
          <p className="text-sm text-amber-900/80 leading-relaxed">
            صفحات المخزون متاحة لمسؤول المخزون والإدارة فقط.
          </p>
        </div>
      </StaffLayout>
    );
  }

  return <StaffLayout>{children}</StaffLayout>;
}
