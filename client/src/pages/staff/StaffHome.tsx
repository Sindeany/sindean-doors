import { useEffect } from "react";
import { useLocation } from "wouter";
import { firstStaffDeskPath } from "@/lib/staffDeskNav";
import { trpc } from "@/lib/trpc";

export default function StaffHome() {
  const [, navigate] = useLocation();
  const me = trpc.staffAuth.me.useQuery(undefined, {
    retry: false,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    if (me.isLoading) return;
    if (!me.isSuccess || !me.data) {
      navigate("/staff/login");
      return;
    }
    const destination = firstStaffDeskPath(me.data.roles);
    if (destination) navigate(destination);
  }, [me.isLoading, me.isSuccess, me.data, navigate]);

  if (me.isSuccess && me.data && !firstStaffDeskPath(me.data.roles)) {
    return (
      <div className="min-h-screen bg-stone-950 flex items-center justify-center p-6" dir="rtl">
        <p className="text-sm text-stone-300 text-center max-w-sm leading-6">
          لا يوجد مكتب متاح لهذا الدور.
        </p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-stone-950 flex items-center justify-center text-stone-400 text-sm">
      جاري التحويل...
    </div>
  );
}
