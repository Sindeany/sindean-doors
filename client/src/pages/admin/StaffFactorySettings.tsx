/**
 * إعدادات المصنع — admin staff session only. The page shows and saves the typed settings row;
 * the server re-reads the row at every decision, so nothing here is trusted for enforcement.
 */
import { useEffect, useState } from "react";
import { Link } from "wouter";
import { toast } from "sonner";
import StaffLayout from "@/components/admin/StaffLayout";
import StaffRoleGate from "@/components/admin/StaffRoleGate";
import PageHeader from "@/components/shell/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { trpc } from "@/lib/trpc";
import {
  FACTORY_SETTING_DEFINITIONS,
  type FactorySettingKey,
  type FactorySettings,
} from "@shared/factory-settings";
import { Percent, Save } from "lucide-react";

function formatBps(bps: number): string {
  return `${(bps / 100).toLocaleString("ar-SA", { maximumFractionDigits: 2 })}٪`;
}

function SettingsForm() {
  const utils = trpc.useUtils();
  const settingsQuery = trpc.factorySettings.get.useQuery(undefined, { refetchOnWindowFocus: false });
  const policyQuery = trpc.advance.currentPolicy.useQuery(undefined, { refetchOnWindowFocus: false });
  const [draft, setDraft] = useState<FactorySettings | null>(null);
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (settingsQuery.data && draft === null) {
      const { updatedAt: _u, updatedByStaffUserId: _b, ...values } = settingsQuery.data;
      setDraft(values);
    }
  }, [settingsQuery.data, draft]);

  const save = trpc.factorySettings.save.useMutation({
    onSuccess: (result) => {
      toast.success(result.applied ? "تم حفظ إعدادات المصنع" : "لا توجد تغييرات للحفظ");
      setReason("");
      setDraft(null);
      utils.factorySettings.invalidate();
    },
    onError: (error) => toast.error(error.message),
  });

  if (settingsQuery.isLoading || !draft || !settingsQuery.data) {
    return <div className="py-16 text-center text-sm text-slate-400">جارٍ تحميل الإعدادات...</div>;
  }

  const stored = settingsQuery.data;
  const dirty = FACTORY_SETTING_DEFINITIONS.some((def) => draft[def.key] !== stored[def.key]);

  return (
    <div className="space-y-4 max-w-3xl">
      {FACTORY_SETTING_DEFINITIONS.map((definition) => (
        <section
          key={definition.key}
          className="bg-white rounded-xl border border-slate-200 p-4 space-y-3"
          data-testid={`setting-${definition.key}`}
        >
          <h2 className="text-sm font-bold text-slate-900">{definition.titleAr}</h2>
          <div className="grid gap-2">
            {definition.options.map((option) => {
              const selected = draft[definition.key] === option.value;
              return (
                <label
                  key={option.value}
                  className={`flex items-start gap-3 rounded-lg border p-3 cursor-pointer text-sm ${
                    selected ? "border-blue-500 bg-blue-50" : "border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  <input
                    type="radio"
                    name={definition.key}
                    className="mt-1"
                    checked={selected}
                    onChange={() =>
                      setDraft((current) =>
                        current ? { ...current, [definition.key as FactorySettingKey]: option.value } as FactorySettings : current
                      )
                    }
                  />
                  <span>
                    <span className="font-bold text-slate-900">{option.labelAr}</span>
                    <span className="block text-xs text-slate-600 mt-0.5">{option.meaningAr}</span>
                  </span>
                </label>
              );
            })}
          </div>
        </section>
      ))}

      <section className="bg-white rounded-xl border border-slate-200 p-4 space-y-2" data-testid="advance-policy-summary">
        <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
          <Percent className="w-4 h-4" />
          سياسة الدفعة المقدمة الحالية
        </h2>
        <p className="text-sm text-slate-700">
          {policyQuery.data
            ? `النسبة المطلوبة: ${formatBps(policyQuery.data.requiredAdvanceBps)} — منشورة في ${new Date(
                policyQuery.data.publishedAt
              ).toLocaleDateString("ar-SA")}`
            : "لا توجد سياسة منشورة بعد."}
        </p>
        <Link href="/admin/orders/advance-policy" className="text-sm text-blue-700 underline">
          نشر نسبة جديدة
        </Link>
      </section>

      <section className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
        <label className="block text-sm font-bold text-slate-900" htmlFor="settings-reason">
          سبب التغيير (اختياري، يُحفظ في التدقيق)
        </label>
        <Input
          id="settings-reason"
          value={reason}
          maxLength={500}
          onChange={(event) => setReason(event.target.value)}
          placeholder="مثال: تجربة التسلسل المرن في خط الإنتاج الأول"
        />
        <div className="flex items-center gap-3">
          <Button
            disabled={!dirty || save.isPending}
            onClick={() =>
              save.mutate({ ...draft, expectedUpdatedAt: stored.updatedAt, reason: reason.trim() || undefined })
            }
            className="gap-1.5"
          >
            <Save className="w-4 h-4" />
            حفظ الإعدادات
          </Button>
          {stored.updatedAt && (
            <span className="text-xs text-slate-500">
              آخر تعديل: {new Date(stored.updatedAt).toLocaleString("ar-SA")}
            </span>
          )}
        </div>
      </section>
    </div>
  );
}

export default function StaffFactorySettings() {
  return (
    <StaffLayout>
      <PageHeader
        title="إعدادات المصنع"
        description="سلوك مسار العمل الذي تملكه الإدارة. كل تغيير يُسجَّل في التدقيق ويُطبَّق من الخادم فوراً."
      />
      <StaffRoleGate roles={["admin"]}>{() => <SettingsForm />}</StaffRoleGate>
    </StaffLayout>
  );
}
