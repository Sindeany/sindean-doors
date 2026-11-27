/**
 * Shared access gate for staff pages added in phase 2. The server enforces the same roles;
 * this only decides what the page shows while identity loads or when the role is missing.
 */
import { RefreshCw, ShieldAlert } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { staffRoleLabelAr } from "@/lib/staffRoles";

export type StaffGateIdentity = {
  userId: number;
  name: string;
  roles: string[];
};

export default function StaffRoleGate({
  roles,
  children,
}: {
  roles: readonly string[];
  children: (staff: StaffGateIdentity) => React.ReactNode;
}) {
  const me = trpc.staffAuth.me.useQuery(undefined, { retry: false, refetchOnWindowFocus: false });
  if (me.isLoading) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-400 gap-2">
        <RefreshCw className="w-5 h-5 animate-spin" />
        <span className="text-sm">جارٍ التحقق من هوية الموظف...</span>
      </div>
    );
  }
  const staff = me.data;
  if (!staff) {
    return (
      <div className="max-w-xl mx-auto my-12 rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
        يلزم تسجيل دخول الموظف لفتح هذه الصفحة.
      </div>
    );
  }
  if (!staff.roles.some((role) => roles.includes(role))) {
    return (
      <div className="max-w-xl mx-auto my-12 rounded-xl border border-rose-200 bg-rose-50 p-6 space-y-2">
        <div className="flex items-center gap-2 text-rose-800 font-bold">
          <ShieldAlert className="w-5 h-5" />
          <span>غير مصرّح بالدخول</span>
        </div>
        <p className="text-sm text-rose-900/80">
          هذه الصفحة متاحة لـ: {roles.map((role) => staffRoleLabelAr(role)).join("، ")}.
        </p>
      </div>
    );
  }
  return <>{children({ userId: staff.userId, name: staff.name, roles: staff.roles })}</>;
}
