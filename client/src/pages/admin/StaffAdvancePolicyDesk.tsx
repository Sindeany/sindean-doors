/**
 * Staff Advance Payment Policy Desk.
 * Allows authorized administrators to view and publish advance payment policies (in BPS).
 * The published policy determines the minimum payment required before materials can be reserved.
 */
import { useState, FormEvent } from "react";
import { Link } from "wouter";
import { toast } from "sonner";
import StaffIdentityControl from "@/components/admin/StaffIdentityControl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { STAFF_IDENTITY_OPEN_EVENT } from "@/lib/staffIdentity";
import { staffRoleLabelAr } from "@/lib/staffRoles";
import { trpc } from "@/lib/trpc";
import {
  CreditCard,
  ShieldCheck,
  ShieldAlert,
  Percent,
  RefreshCw,
  ArrowRight,
  AlertTriangle,
  CheckCircle2,
  Calendar,
  Layers,
  FileText,
} from "lucide-react";

export default function StaffAdvancePolicyDesk() {
  const utils = trpc.useUtils();
  const [percentInput, setPercentInput] = useState<string>("30");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // 1. Staff Authentication & Access Check
  const meQuery = trpc.staffAuth.me.useQuery(undefined, {
    retry: false,
    refetchOnWindowFocus: false,
  });
  const staff = meQuery.data;
  const isAdmin = Boolean(staff?.roles.includes("admin"));

  // 2. Query Current Policy
  const currentPolicyQuery = trpc.advance.currentPolicy.useQuery(undefined, {
    enabled: Boolean(staff),
    refetchInterval: 15000,
  });
  const currentPolicy = currentPolicyQuery.data;

  // 3. Publish Policy Mutation
  const publishMutation = trpc.advance.publishPolicy.useMutation({
    onSuccess: (data) => {
      toast.success(
        `تم نشر سياسة الدفعة المقدمة بنجاح (رقم #${data.policyId}) بنسبة ${(data.requiredAdvanceBps / 100).toFixed(0)}%`
      );
      utils.advance.currentPolicy.invalidate();
    },
    onError: (err) => {
      toast.error(err.message || "فشل نشر سياسة الدفعة المقدمة");
    },
  });

  const parsedPercent = parseFloat(percentInput);
  const isValidPercent = !isNaN(parsedPercent) && parsedPercent >= 0 && parsedPercent <= 100;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!isAdmin || publishMutation.isPending) return;

    if (!isValidPercent) {
      setErrorMsg("يرجى إدخال نسبة صحيحة بين 0% و 100%");
      return;
    }

    setErrorMsg(null);
    const bps = Math.round(parsedPercent * 100);
    publishMutation.mutate({ requiredAdvanceBps: bps });
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dir-rtl" dir="rtl">
      {/* ── Top Header ────────────────────────────────────────── */}
      <header className="border-b border-slate-200 bg-white sticky top-0 z-30 shadow-xs">
        <div className="max-w-4xl mx-auto px-4 py-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link href="/admin/orders/payments">
              <Button variant="ghost" size="sm" className="gap-1.5 text-slate-600 hover:text-slate-900">
                <ArrowRight className="w-4 h-4" />
                <span>مكتب الدفعات</span>
              </Button>
            </Link>
            <div className="h-5 w-px bg-slate-200" />
            <div className="flex items-center gap-2">
              <div className="p-1.5 bg-blue-50 text-blue-700 rounded-lg">
                <Percent className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-sm font-bold text-slate-900 leading-tight">
                  إدارة سياسات الدفعة المقدمة
                </h1>
                <p className="text-[11px] text-slate-500">
                  تحديد ونشر نسبة الدفعة المقدمة الملزمة قبل بدء حجز مواد المصنع
                </p>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Button
              variant="outline"
              size="sm"
              onClick={() => currentPolicyQuery.refetch()}
              disabled={currentPolicyQuery.isFetching}
              className="gap-1 text-xs"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${currentPolicyQuery.isFetching ? "animate-spin" : ""}`} />
              <span>تحديث</span>
            </Button>
            <StaffIdentityControl />
          </div>
        </div>
      </header>

      {/* ── Main Content ──────────────────────────────────────── */}
      <main className="max-w-4xl mx-auto px-4 py-8 space-y-6">
        {/* Loading */}
        {meQuery.isLoading && (
          <div className="flex items-center justify-center py-24 text-slate-400 gap-2">
            <RefreshCw className="w-5 h-5 animate-spin text-blue-600" />
            <span className="text-sm">جارٍ التحقق من هوية الموظف...</span>
          </div>
        )}

        {/* Unauth Gate */}
        {!meQuery.isLoading && !staff && (
          <div
            className="max-w-xl mx-auto my-12 rounded-xl border border-amber-200 bg-amber-50 p-6 space-y-4"
            data-testid="advance-policy-unauth-gate"
          >
            <div className="flex items-center gap-3 text-amber-800">
              <ShieldAlert className="w-6 h-6 shrink-0" />
              <h2 className="text-base font-bold">يلزم تسجيل هوية الموظف</h2>
            </div>
            <p className="text-sm text-amber-900/80 leading-relaxed">
              هذه الصفحة مخصصة ل{staffRoleLabelAr("admin")} لنشر سياسات الدفعات المقدمة. يرجى تسجيل الدخول أولاً.
            </p>
            <Button
              type="button"
              className="bg-amber-600 hover:bg-amber-700 text-white"
              onClick={() => window.dispatchEvent(new Event(STAFF_IDENTITY_OPEN_EVENT))}
            >
              فتح لوحة هوية الموظف
            </Button>
          </div>
        )}

        {/* Forbidden Gate */}
        {!meQuery.isLoading && staff && !isAdmin && (
          <div
            className="max-w-xl mx-auto my-12 rounded-xl border border-rose-200 bg-rose-50 p-6 space-y-4"
            data-testid="advance-policy-forbidden-gate"
          >
            <div className="flex items-center gap-3 text-rose-800">
              <ShieldAlert className="w-6 h-6 shrink-0" />
              <h2 className="text-base font-bold">صلاحية الإدارة مطلوبة</h2>
            </div>
            <p className="text-sm text-rose-900/80 leading-relaxed">
              نشر سياسات الدفعات المقدمة محصور حصراً بدور {staffRoleLabelAr("admin")}. دورك الحالي لا يتيح نشر السياسات.
            </p>
            <Link href="/admin/orders/payments">
              <Button variant="outline" className="border-rose-300 text-rose-800 hover:bg-rose-100">
                العودة إلى مكتب الدفعات
              </Button>
            </Link>
          </div>
        )}

        {/* Admin Dashboard */}
        {!meQuery.isLoading && staff && isAdmin && (
          <div className="space-y-6">
            {/* Current Policy Status Card */}
            <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-blue-600" />
                  <h2 className="text-base font-bold text-slate-900">السياسة النشطة المعتمدة حالياً</h2>
                </div>
                {currentPolicy ? (
                  <Badge variant="outline" className="bg-emerald-50 text-emerald-800 border-emerald-300 font-bold text-xs" data-testid="policy-active-badge">
                    نشطة وسارية
                  </Badge>
                ) : (
                  <Badge variant="outline" className="bg-amber-50 text-amber-800 border-amber-300 font-bold text-xs" data-testid="policy-none-badge">
                    لا توجد سياسة نشطة
                  </Badge>
                )}
              </div>

              {currentPolicy ? (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4" data-testid="current-policy-details">
                  <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 space-y-1">
                    <div className="text-xs text-slate-400">نسبة الدفعة المطلوبة</div>
                    <div className="text-2xl font-bold font-mono text-emerald-700" data-testid="current-policy-pct">
                      {(currentPolicy.requiredAdvanceBps / 100).toFixed(0)}%
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono">
                      {currentPolicy.requiredAdvanceBps} نقطة أساس
                    </div>
                  </div>

                  <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 space-y-1">
                    <div className="text-xs text-slate-400">رقم تعريف السياسة</div>
                    <div className="text-2xl font-bold font-mono text-slate-800" data-testid="current-policy-id">
                      #{currentPolicy.id}
                    </div>
                    <div className="text-[11px] text-slate-500">معرّف مرجعي بالنظام المالي</div>
                  </div>

                  <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 space-y-1">
                    <div className="text-xs text-slate-400">تاريخ ووقت النشر</div>
                    <div className="text-sm font-bold text-slate-800 pt-1">
                      {new Date(currentPolicy.publishedAt).toLocaleString("ar-SA")}
                    </div>
                    <div className="text-[11px] text-slate-500">تم تسجيل التدقيق رسمياً</div>
                  </div>
                </div>
              ) : (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-xs text-amber-900 space-y-2">
                  <div className="flex items-center gap-2 font-bold text-amber-800">
                    <AlertTriangle className="w-4 h-4 text-amber-600" />
                    <span>تنبيه: حجز المواد معطل لجميع الطلبات لعدم وجود سياسة نشطة</span>
                  </div>
                  <p className="leading-relaxed">
                    محرك حجز المواد في المستودع يشترط وجود سياسة دفعة مقدمة معتمدة. يرجى تحديد النسبة المطلوبة بالأسفل ونشرها لتفعيل دورة تخصيص المواد.
                  </p>
                </div>
              )}
            </div>

            {/* Publish Policy Form */}
            <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-xs space-y-5">
              <div className="border-b border-slate-100 pb-3">
                <h3 className="text-base font-bold text-slate-900">نشر سياسة دفعة مقدمة جديدة</h3>
                <p className="text-xs text-slate-500 mt-1">
                  تحديث النسبة سيلزم كافة الطلبات الجديدة والطلبات غير المحجوزة بعد بهذه النسبة.
                </p>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4" data-testid="publish-policy-form">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5" htmlFor="policy-percent-input">
                    نسبة الدفعة المقدمة المطلوبة من الإجمالي التعاقدي (%)
                  </label>
                  <div className="flex items-center gap-3">
                    <div className="relative w-48">
                      <Input
                        id="policy-percent-input"
                        data-testid="policy-percent-input"
                        type="number"
                        min="0"
                        max="100"
                        step="1"
                        value={percentInput}
                        onChange={(e) => {
                          setPercentInput(e.target.value);
                          setErrorMsg(null);
                        }}
                        className="font-mono text-base font-bold pr-3 pl-8 text-start"
                        dir="ltr"
                      />
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-sm pointer-events-none">
                        %
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {["10", "20", "25", "30", "50"].map((quickVal) => (
                        <Button
                          key={quickVal}
                          type="button"
                          variant="outline"
                          size="sm"
                          data-testid={`quick-pct-${quickVal}`}
                          onClick={() => {
                            setPercentInput(quickVal);
                            setErrorMsg(null);
                          }}
                          className={`text-xs font-bold font-mono ${
                            percentInput === quickVal ? "bg-blue-50 text-blue-700 border-blue-300" : ""
                          }`}
                        >
                          {quickVal}%
                        </Button>
                      ))}
                    </div>
                  </div>

                  {errorMsg && (
                    <p className="text-xs text-rose-600 mt-1 font-medium" role="alert">
                      {errorMsg}
                    </p>
                  )}
                </div>

                {/* Calculation Impact Preview */}
                {isValidPercent && (
                  <div className="bg-slate-50 rounded-xl p-4 border border-slate-100 text-xs space-y-2">
                    <div className="font-bold text-slate-700 flex items-center gap-1.5">
                      <CreditCard className="w-4 h-4 text-blue-600" />
                      <span>معاينة احتساب الدفعة المقدمة للطلب رقم 24 (1,332 ر.س):</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-slate-600 pt-1">
                      <div>
                        المبلغ المطلوب سداده:{" "}
                        <span className="font-mono font-bold text-slate-900">
                          {((1332 * parsedPercent) / 100).toLocaleString("ar-SA", {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}{" "}
                          ر.س
                        </span>
                      </div>
                      <div>
                        المدفوع حالياً (500 ر.س):{" "}
                        {500 >= (1332 * parsedPercent) / 100 ? (
                          <span className="text-emerald-700 font-bold flex-inline items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5 inline ml-1" />
                            مستوفٍ للشروط وجاهز للحجز فوراً
                          </span>
                        ) : (
                          <span className="text-rose-700 font-bold">
                            غير كافٍ (ينقصه{" "}
                            {(((1332 * parsedPercent) / 100) - 500).toFixed(2)} ر.س)
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                <div className="pt-2">
                  <Button
                    type="submit"
                    data-testid="publish-policy-submit-btn"
                    disabled={publishMutation.isPending || !isValidPercent}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs gap-1.5 shadow-xs"
                  >
                    {publishMutation.isPending ? (
                      <RefreshCw className="w-4 h-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4" />
                    )}
                    <span>نشر سياسة الدفعة المقدمة بنسبة {isValidPercent ? `${parsedPercent}%` : "..."}</span>
                  </Button>
                </div>
              </form>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
