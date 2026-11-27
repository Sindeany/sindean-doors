// ============================================================
// StaffCommercialReleaseDesk - مكتب إذن الصرف التجاري لمنسق المبيعات
// مراجعة اكتمال التصنيع والجودة وسداد 100% وإصدار إذن الصرف
// ============================================================
import { useState, useMemo } from "react";
import { Link } from "wouter";
import { trpc } from "@/lib/trpc";
import {
  canPerformCommercialRelease,
  commercialReleaseDeskAccess,
  formatHalalasToSar,
  generateCommercialReleaseIdempotencyKey,
  commercialStatusMeta,
} from "@/lib/commercialRelease";
import { STAFF_IDENTITY_OPEN_EVENT } from "@/lib/staffIdentity";
import { staffRoleLabelAr } from "@/lib/staffRoles";
import StaffLayout from "@/components/admin/StaffLayout";
import PageHeader from "@/components/shell/PageHeader";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import {
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Clock,
  ShieldAlert,
  FileCheck2,
  FileText,
  DollarSign,
  Wrench,
  Search,
  Check,
  XCircle,
  HelpCircle,
  Lock,
  BadgeCheck,
} from "lucide-react";

type QueueFilter = "all" | "eligible" | "released" | "ineligible";

export default function StaffCommercialReleaseDesk() {
  const utils = trpc.useUtils();

  // 1. Staff session & role validation
  const meQuery = trpc.staffAuth.me.useQuery(undefined, {
    retry: false,
    refetchOnWindowFocus: false,
  });

  const access = commercialReleaseDeskAccess(
    meQuery.data,
    meQuery.isLoading ? "pending" : meQuery.isSuccess ? "success" : "error"
  );
  const canPerformRelease = canPerformCommercialRelease(meQuery.data?.roles);

  // 2. Queue state & search
  const [filterStatus, setFilterStatus] = useState<QueueFilter>("all");
  const [searchInput, setSearchInput] = useState("");
  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(null);
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [releaseNotes, setReleaseNotes] = useState("");

  // Steady idempotency keys per order to support safe retries
  const [idempotencyKeys, setIdempotencyKeys] = useState<Record<number, string>>({});

  function getKeyForOrder(orderId: number): string {
    if (idempotencyKeys[orderId]) return idempotencyKeys[orderId];
    const newKey = generateCommercialReleaseIdempotencyKey();
    setIdempotencyKeys((prev) => ({ ...prev, [orderId]: newKey }));
    return newKey;
  }

  // 3. Queue query
  const queueQuery = trpc.commercialRelease.queue.useQuery(
    {
      filter: filterStatus,
      search: searchInput.trim() || undefined,
    },
    {
      enabled: access === "allowed",
      refetchInterval: 15000,
    }
  );

  const orders = queueQuery.data?.orders ?? [];
  const activeOrderId = selectedOrderId ?? (orders.length > 0 ? orders[0].id : null);

  // 4. Detail queries for selected order
  const eligQuery = trpc.commercialRelease.eligibility.useQuery(
    { orderId: activeOrderId! },
    {
      enabled: access === "allowed" && activeOrderId != null,
      refetchInterval: 10000,
    }
  );

  const releaseRecordQuery = trpc.commercialRelease.getByOrderId.useQuery(
    { orderId: activeOrderId! },
    {
      enabled: access === "allowed" && activeOrderId != null,
      refetchInterval: 10000,
    }
  );

  // Phase 2: admin release before full confirmed payment (setting releaseBeforeFullPayment).
  const isAdmin = Boolean(meQuery.data?.roles?.includes("admin"));
  const settingsQuery = trpc.factorySettings.current.useQuery(undefined, {
    enabled: access === "allowed",
    refetchOnWindowFocus: false,
  });
  const earlyReleaseAllowed = settingsQuery.data?.releaseBeforeFullPayment === "admin_with_reason";
  const [earlyReason, setEarlyReason] = useState("");
  const earlyMutation = trpc.commercialRelease.issueBeforeFullPayment.useMutation({
    onSuccess: (data) => {
      toast.success(`تم الإفراج قبل السداد الكامل وحُفظ السبب (إذن #${data.id})`);
      setEarlyReason("");
      utils.commercialRelease.queue.invalidate();
      utils.commercialRelease.eligibility.invalidate();
      utils.commercialRelease.getByOrderId.invalidate();
    },
    onError: (err) => toast.error(err.message || "تعذر الإفراج قبل السداد"),
  });

  // 5. Issue mutation
  const issueMutation = trpc.commercialRelease.issue.useMutation({
    onSuccess: (data) => {
      toast.success(
        data.isRetry
          ? "تم التحقق من إذن الصرف التجاري المحفوظ مسبقاً بنجاح"
          : `تم إصدار وحفظ إذن الصرف التجاري بنجاح برقم (#${data.id})`
      );
      setConfirmModalOpen(false);
      setReleaseNotes("");
      utils.commercialRelease.queue.invalidate();
      utils.commercialRelease.eligibility.invalidate();
      utils.commercialRelease.getByOrderId.invalidate();
    },
    onError: (err) => {
      toast.error(err.message || "تعذر إصدار إذن الصرف التجاري");
    },
  });

  const handleIssueRelease = () => {
    if (!activeOrderId) return;
    const key = getKeyForOrder(activeOrderId);
    issueMutation.mutate({
      orderId: activeOrderId,
      idempotencyKey: key,
      notes: releaseNotes.trim() || undefined,
    });
  };

  const elig = eligQuery.data;
  const release = releaseRecordQuery.data;
  const activeOrder = orders.find((o) => o.id === activeOrderId);

  return (
    <StaffLayout>
      <PageHeader
        title="مكتب إذن الصرف التجاري"
        description="إصدار إذن الصرف لمنسق المبيعات بعد اكتمال التصنيع، اجتياز الجودة، وسداد كامل المبلغ"
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              queueQuery.refetch();
              if (activeOrderId) {
                eligQuery.refetch();
                releaseRecordQuery.refetch();
              }
            }}
            disabled={queueQuery.isFetching || eligQuery.isFetching}
            className="gap-1.5"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${
                queueQuery.isFetching || eligQuery.isFetching ? "animate-spin" : ""
              }`}
            />
            <span className="hidden sm:inline">تحديث</span>
          </Button>
        }
      />
      <div>
        {/* Access Gates */}
        {access === "loading" && (
          <div className="flex items-center justify-center py-24 text-slate-400 gap-2">
            <RefreshCw className="w-5 h-5 animate-spin text-indigo-600" />
            <span className="text-sm">جارٍ التحقق من صلاحيات الموظف...</span>
          </div>
        )}

        {access === "needs_staff_identity" && (
          <div className="max-w-xl mx-auto my-12 rounded-xl border border-amber-200 bg-amber-50 p-6 space-y-4">
            <div className="flex items-center gap-3 text-amber-800">
              <ShieldAlert className="w-6 h-6 shrink-0" />
              <h2 className="text-base font-bold">تسجيل دخول موظف مطلوب</h2>
            </div>
            <p className="text-sm text-amber-900/80 leading-relaxed">
              هذه الصفحة تتطلب هوية موظف مسجل في النظام برتبة <strong>{staffRoleLabelAr("sales_coordinator")}</strong> أو {staffRoleLabelAr("admin")}. جلسات العملاء لا تفتح هذا المكتب.
            </p>
            <Button
              className="bg-amber-800 hover:bg-amber-900 text-white"
              onClick={() => window.dispatchEvent(new Event(STAFF_IDENTITY_OPEN_EVENT))}
            >
              فتح لوحة هوية الموظف
            </Button>
          </div>
        )}

        {access === "forbidden" && (
          <div className="max-w-xl mx-auto my-12 rounded-xl border border-rose-200 bg-rose-50 p-6 space-y-4">
            <div className="flex items-center gap-3 text-rose-800">
              <ShieldAlert className="w-6 h-6 shrink-0" />
              <h2 className="text-base font-bold">غير مصرّح بالدخول</h2>
            </div>
            <p className="text-sm text-rose-900/80 leading-relaxed">
              هذه الصفحة مخصصة لمنسقي المبيعات أو الإدارة. حسابك الحالي لا يمتلك الصلاحية الكافية.
            </p>
            <Link href="/admin/orders">
              <Button variant="outline" className="border-rose-300 text-rose-800 hover:bg-rose-100">
                العودة إلى إدارة الطلبات
              </Button>
            </Link>
          </div>
        )}

        {access === "allowed" && (
          <div className="space-y-6">
            {/* Sales Coordinator Privilege Banner if admin without coordinator role */}
            {!canPerformRelease && (
              <div className="rounded-xl border border-blue-200 bg-blue-50/80 p-4 flex items-start gap-3">
                <HelpCircle className="w-5 h-5 text-blue-700 shrink-0 mt-0.5" />
                <div className="text-xs text-blue-900 space-y-1">
                  <p className="font-bold">وضع المراجعة والمطابقة (صلاحية الإدارة)</p>
                  <p>
                    أنت مسجل ك{staffRoleLabelAr("admin")} دون رتبة <strong>{staffRoleLabelAr("sales_coordinator")}</strong>. وفقاً لسياسة المصنع، يتيح لك النظام معاينة ومراجعة شروط الأهلية بالكامل، بينما ينحصر زر إصدار الإذن التجاري في {staffRoleLabelAr("sales_coordinator")}.
                  </p>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* ── Left Column: Orders Queue ────────────────────── */}
              <div className="lg:col-span-5 space-y-4">
                {/* Search & Filter Header */}
                <div className="bg-white rounded-xl p-4 border border-slate-200 shadow-sm space-y-3">
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
                    <Input
                      placeholder="بحث برقم الطلب، العميل، أو الجوال..."
                      value={searchInput}
                      onChange={(e) => setSearchInput(e.target.value)}
                      className="pr-9 text-xs"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {(
                      [
                        { id: "all", label: "الكل" },
                        { id: "eligible", label: "جاهزة للصرف" },
                        { id: "released", label: "تم الصرف" },
                        { id: "ineligible", label: "غير مكتملة" },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        onClick={() => setFilterStatus(tab.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                          filterStatus === tab.id
                            ? "bg-indigo-700 text-white shadow-sm"
                            : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Orders List */}
                <div className="space-y-2.5 max-h-[calc(100vh-280px)] overflow-y-auto pr-0.5">
                  {queueQuery.isLoading ? (
                    <div className="p-8 text-center text-slate-400 text-xs">
                      <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-indigo-600" />
                      جارٍ تحميل قائمة الطلبات...
                    </div>
                  ) : orders.length === 0 ? (
                    <div className="p-8 text-center bg-white rounded-xl border border-dashed border-slate-300 text-slate-500 text-xs">
                      لا توجد طلبات تطابق معايير البحث المحددة.
                    </div>
                  ) : (
                    orders.map((order) => {
                      const isSelected = order.id === activeOrderId;
                      const commStatus = commercialStatusMeta(order.commercialStatus);

                      return (
                        <div
                          key={order.id}
                          onClick={() => setSelectedOrderId(order.id)}
                          className={`p-3.5 rounded-xl border transition-all cursor-pointer text-right ${
                            isSelected
                              ? "bg-indigo-50/60 border-indigo-400 shadow-sm ring-1 ring-indigo-300"
                              : "bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/50"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1.5">
                            <span className="font-bold text-slate-900 text-xs font-mono">
                              {order.canonicalNumber || `طلب #${order.id}`}
                            </span>
                            <Badge
                              variant="outline"
                              className={`text-[10px] px-2 py-0.5 ${commStatus.bg} ${commStatus.color} ${commStatus.border}`}
                            >
                              {commStatus.labelAr}
                            </Badge>
                          </div>

                          <div className="text-xs font-medium text-slate-800 truncate mb-2">
                            {order.customerName}
                          </div>

                          <div className="flex items-center justify-between text-[11px] text-slate-500 border-t border-slate-100 pt-2">
                            <span>المستحق: {formatHalalasToSar(order.acceptedTotalMinor)}</span>
                            {order.alreadyReleased ? (
                              <span className="text-emerald-700 font-bold flex items-center gap-1">
                                <BadgeCheck className="w-3.5 h-3.5" />
                                تم الصرف
                              </span>
                            ) : order.canIssue ? (
                              <span className="text-indigo-700 font-bold flex items-center gap-1">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                جاهز للصرف
                              </span>
                            ) : (
                              <span className="text-amber-700 font-medium flex items-center gap-1">
                                <Clock className="w-3.5 h-3.5" />
                                بانتظار الشروط
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* ── Right Column: Order Release Details ───────────── */}
              <div className="lg:col-span-7 space-y-4">
                {!activeOrderId ? (
                  <div className="bg-white rounded-xl border border-slate-200 p-12 text-center text-slate-400">
                    <FileCheck2 className="w-12 h-12 mx-auto text-slate-300 mb-3" />
                    <p className="text-sm font-medium">يرجى اختيار طلب من القائمة لمعاينة تفاصيل الصرف التجاري</p>
                  </div>
                ) : eligQuery.isLoading ? (
                  <div className="bg-white rounded-xl border border-slate-200 p-12 text-center text-slate-400 text-xs">
                    <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-indigo-600" />
                    جارٍ فحص وتحليل أهلية الصرف التجاري من الخادم...
                  </div>
                ) : !elig ? (
                  <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-rose-600 text-xs">
                    تعذر جلب تفاصيل أهلية الطلب.
                  </div>
                ) : (
                  <div className="space-y-4">
                    {/* Header Info Card */}
                    <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
                      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                        <div>
                          <div className="flex items-center gap-2">
                            <h2 className="text-lg font-bold text-slate-900 font-mono">
                              {elig.canonicalNumber || `طلب #${elig.orderId}`}
                            </h2>
                            <Badge
                              variant="outline"
                              className={`text-xs ${
                                commercialStatusMeta(elig.commercialStatus).bg
                              } ${commercialStatusMeta(elig.commercialStatus).color} ${
                                commercialStatusMeta(elig.commercialStatus).border
                              }`}
                            >
                              {commercialStatusMeta(elig.commercialStatus).labelAr}
                            </Badge>
                          </div>
                          <p className="text-xs text-slate-500 mt-0.5">
                            العميل: <strong className="text-slate-700">{elig.customerName}</strong> ({elig.customerPhone})
                          </p>
                        </div>

                        <div>
                          {elig.alreadyReleased ? (
                            <Badge className="bg-emerald-600 text-white px-3 py-1 text-xs gap-1.5 shadow-sm">
                              <BadgeCheck className="w-4 h-4" />
                              <span>إذن الصرف التجاري: صادر</span>
                            </Badge>
                          ) : elig.canIssue ? (
                            <Badge className="bg-indigo-600 text-white px-3 py-1 text-xs gap-1.5 shadow-sm">
                              <CheckCircle2 className="w-4 h-4" />
                              <span>مؤهل ومستوفٍ لكافة الشروط</span>
                            </Badge>
                          ) : (
                            <Badge className="bg-amber-600 text-white px-3 py-1 text-xs gap-1.5 shadow-sm">
                              <Clock className="w-4 h-4" />
                              <span>غير مستوفٍ لشروط الصرف</span>
                            </Badge>
                          )}
                        </div>
                      </div>

                      {/* 3 Core Verification Cards */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3">
                        {/* Financial Card */}
                        <div className="rounded-lg border border-slate-100 bg-slate-50 p-3 space-y-1">
                          <div className="flex items-center justify-between text-xs text-slate-500">
                            <span>السداد والمدفوعات</span>
                            {elig.financials.fullyPaid ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <XCircle className="w-3.5 h-3.5 text-amber-600" />
                            )}
                          </div>
                          <div className="text-sm font-bold text-slate-900">
                            {formatHalalasToSar(elig.financials.totalPaidMinor)}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            من إجمالي: {formatHalalasToSar(elig.financials.acceptedTotalMinor)}
                          </div>
                          <div className="text-[10px] text-slate-500">مؤكد من الإدارة فقط</div>
                          {elig.financials.unconfirmedMinor && elig.financials.unconfirmedMinor !== "0" && (
                            <div className="text-[10px] text-amber-700 font-bold">
                              غير مؤكد: {formatHalalasToSar(elig.financials.unconfirmedMinor)}
                            </div>
                          )}
                          <div className="text-[10px]">
                            {elig.financials.fullyPaid ? (
                              <span className="text-emerald-700 font-bold">مسدد بالكامل (100%)</span>
                            ) : (
                              <span className="text-amber-700 font-semibold">
                                متبقي: {formatHalalasToSar(elig.financials.remainingMinor)}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Production Card */}
                        <div className="rounded-lg border border-slate-100 bg-slate-50 p-3 space-y-1">
                          <div className="flex items-center justify-between text-xs text-slate-500">
                            <span>اكتمال التصنيع</span>
                            {elig.production.isComplete ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <XCircle className="w-3.5 h-3.5 text-amber-600" />
                            )}
                          </div>
                          <div className="text-sm font-bold text-slate-900">
                            {elig.production.completedWorkOrders} / {elig.production.activeWorkOrders} أمر تشغيل
                          </div>
                          <div className="text-[10px] text-slate-500">
                            إجمالي الأوامر: {elig.production.totalWorkOrders}
                          </div>
                          <div className="text-[10px]">
                            {elig.production.isComplete ? (
                              <span className="text-emerald-700 font-bold">جميع الأوامر مكتملة</span>
                            ) : (
                              <span className="text-amber-700 font-semibold">الإنتاج جارٍ</span>
                            )}
                          </div>
                        </div>

                        {/* QC Card */}
                        <div className="rounded-lg border border-slate-100 bg-slate-50 p-3 space-y-1">
                          <div className="flex items-center justify-between text-xs text-slate-500">
                            <span>فحص الجودة النهائي</span>
                            {elig.qc.isAllPassed ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <XCircle className="w-3.5 h-3.5 text-amber-600" />
                            )}
                          </div>
                          <div className="text-sm font-bold text-slate-900">
                            {elig.qc.passedWorkOrders} / {elig.qc.totalWorkOrders} ناجح
                          </div>
                          <div className="text-[10px] text-slate-500">
                            مرفوض: {elig.qc.failedWorkOrders} | معلق: {elig.qc.pendingWorkOrders}
                          </div>
                          <div className="text-[10px]">
                            {elig.qc.isAllPassed ? (
                              <span className="text-emerald-700 font-bold">جميع الأوامر اجتازت</span>
                            ) : (
                              <span className="text-amber-700 font-semibold">بانتظار الفحص النهائي</span>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Detailed Cards for Work Orders and QC */}
                    <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-3">
                      <h3 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                        <Wrench className="w-4 h-4 text-slate-600" />
                        <span>تفاصيل أوامر التشغيل وفحوصات الجودة المرتبطة</span>
                      </h3>

                      {elig.qc.inspections.length === 0 ? (
                        <div className="p-4 rounded-lg bg-slate-50 text-slate-500 text-xs text-center">
                          لا توجد أوامر تشغيل مرتبطة بهذا الطلب التجاري.
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {elig.qc.inspections.map((insp) => (
                            <div
                              key={insp.workOrderId}
                              className="p-3 rounded-lg border border-slate-200 bg-slate-50/50 flex items-center justify-between gap-3 text-xs"
                            >
                              <div>
                                <span className="font-mono font-bold text-slate-800">{insp.woNumber}</span>
                                <span className="text-slate-400 mx-1.5">|</span>
                                <span className="text-slate-600">
                                  {elig.production.workOrders.find((w) => w.id === insp.workOrderId)?.isComplete
                                    ? "مكتمل التصنيع"
                                    : "جارٍ التصنيع"}
                                </span>
                              </div>

                              <div>
                                {insp.latestResult === "pass" ? (
                                  <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 text-[10px] gap-1">
                                    <Check className="w-3 h-3" />
                                    اجتاز الفحص النهائي
                                  </Badge>
                                ) : insp.latestResult === "fail" ? (
                                  <Badge className="bg-rose-100 text-rose-800 border-rose-200 text-[10px] gap-1">
                                    <XCircle className="w-3 h-3" />
                                    مرفوض في الجودة (يحتاج إصلاح)
                                  </Badge>
                                ) : (
                                  <Badge className="bg-amber-100 text-amber-800 border-amber-200 text-[10px] gap-1">
                                    <Clock className="w-3 h-3" />
                                    بانتظار الفحص النهائي
                                  </Badge>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {(elig.warnings?.length ?? 0) > 0 && !elig.alreadyReleased && (
                      <div className="rounded-xl border border-yellow-300 bg-yellow-50 p-3 space-y-1" data-testid="release-warnings">
                        {elig.warnings.map((warning, idx) => (
                          <div key={idx} className="text-xs font-bold text-yellow-900">
                            تنبيه: {warning}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Ineligibility Reasons Banner (if any) */}
                    {elig.ineligibilityReasons.length > 0 && !elig.alreadyReleased && (
                      <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 space-y-2">
                        <div className="flex items-center gap-2 text-amber-900 text-xs font-bold">
                          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                          <span>أسباب عدم الأهلية لإصدار إذن الصرف التجاري:</span>
                        </div>
                        <ul className="list-disc list-inside space-y-1 text-xs text-amber-900/90 pr-2">
                          {elig.ineligibilityReasons.map((reason, idx) => (
                            <li key={idx} className="leading-relaxed">
                              {reason}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* Already Released Details Card */}
                    {elig.alreadyReleased && release && (
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-5 space-y-3">
                        <div className="flex items-center gap-2 text-emerald-900 font-bold text-sm">
                          <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
                          <span>تم إصدار إذن الصرف التجاري وحفظه بنجاح</span>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pt-1">
                          <div>
                            <span className="text-emerald-700/80 block">رقم الإذن:</span>
                            <strong className="text-slate-900 font-mono">#{release.id}</strong>
                          </div>
                          <div>
                            <span className="text-emerald-700/80 block">تاريخ الإصدار:</span>
                            <strong className="text-slate-900">
                              {new Date(release.releasedAt).toLocaleDateString("ar-SA", {
                                year: "numeric",
                                month: "short",
                                day: "numeric",
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </strong>
                          </div>
                          <div>
                            <span className="text-emerald-700/80 block">المبلغ المعتمد:</span>
                            <strong className="text-slate-900 font-mono">
                              {formatHalalasToSar(release.acceptedTotalMinor)}
                            </strong>
                          </div>
                          <div>
                            <span className="text-emerald-700/80 block">المبلغ المسدد:</span>
                            <strong className="text-slate-900 font-mono">
                              {formatHalalasToSar(release.paidTotalMinor)}
                            </strong>
                          </div>
                        </div>

                        {release.notes && (
                          <div className="pt-2 text-xs text-slate-700 border-t border-emerald-200/60">
                            <span className="text-emerald-800 font-semibold">ملاحظات:</span> {release.notes}
                          </div>
                        )}
                        {release.releasedBeforeFullPayment && (
                          <div className="rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900 space-y-1" data-testid="released-before-payment">
                            <div className="font-bold">
                              أُفرج قبل السداد — المتبقي على العميل: {formatHalalasToSar(elig.financials.remainingMinor)}
                            </div>
                            {release.overrideReason && <div>سبب الإدارة: {release.overrideReason}</div>}
                          </div>
                        )}
                      </div>
                    )}

                    {!elig.alreadyReleased && elig.canIssueBeforeFullPayment && isAdmin && earlyReleaseAllowed && (
                      <div className="bg-amber-50 rounded-xl border border-amber-300 p-5 space-y-3" data-testid="early-release-panel">
                        <h4 className="text-sm font-bold text-amber-900">إفراج قبل السداد الكامل (الإدارة)</h4>
                        <p className="text-xs text-amber-900/80">
                          كل الشروط مكتملة عدا السداد. المتبقي: {formatHalalasToSar(elig.financials.remainingMinor)}. اكتب سبباً واضحاً
                          (10 أحرف على الأقل)؛ يُحفظ في التدقيق ويظهر على الطلب.
                        </p>
                        <textarea
                          value={earlyReason}
                          onChange={(event) => setEarlyReason(event.target.value)}
                          rows={2}
                          maxLength={1000}
                          className="w-full rounded-md border border-amber-300 bg-white p-2 text-xs"
                          placeholder="مثال: عميل حكومي باعتماد مالي موقّع، والسداد خلال 30 يوماً"
                        />
                        <Button
                          disabled={earlyReason.trim().length < 10 || earlyMutation.isPending}
                          onClick={() =>
                            activeOrderId &&
                            earlyMutation.mutate({
                              orderId: activeOrderId,
                              idempotencyKey: getKeyForOrder(activeOrderId),
                              reason: earlyReason.trim(),
                            })
                          }
                          className="bg-amber-700 hover:bg-amber-800 text-white text-xs font-bold"
                        >
                          إفراج قبل السداد بسبب مكتوب
                        </Button>
                      </div>
                    )}

                    {/* Action Card: Issue Release Button */}
                    {!elig.alreadyReleased && (
                      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-3">
                        <div className="flex items-center justify-between gap-4">
                          <div>
                            <h4 className="text-sm font-bold text-slate-900">إجراء إصدار إذن الصرف التجاري</h4>
                            <p className="text-xs text-slate-500 mt-0.5">
                              {elig.canIssue
                                ? "جميع الشروط مكتملة. يمكنك الآن إصدار إذن الصرف الرسمي."
                                : "لا يمكن إصدار الإذن حتى اكتمال كافة الشروط الفنية والمالية أعلاه."}
                            </p>
                          </div>

                          <Button
                            onClick={() => setConfirmModalOpen(true)}
                            disabled={!elig.canIssue || !canPerformRelease || issueMutation.isPending}
                            className={`gap-2 text-xs font-bold px-5 py-2.5 ${
                              elig.canIssue && canPerformRelease
                                ? "bg-indigo-700 hover:bg-indigo-800 text-white shadow"
                                : "bg-slate-200 text-slate-400 cursor-not-allowed"
                            }`}
                          >
                            <FileCheck2 className="w-4 h-4" />
                            <span>إصدار إذن الصرف التجاري</span>
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ── Confirmation Modal ───────────────────────────────── */}
      {confirmModalOpen && elig && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl border border-slate-200 space-y-5 text-right">
            <div className="flex items-center gap-3 text-indigo-700 border-b border-slate-100 pb-3">
              <div className="p-2.5 bg-indigo-50 rounded-xl">
                <FileCheck2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-bold text-base text-slate-900">تأكيد إصدار إذن الصرف التجاري</h3>
                <p className="text-xs text-slate-500 font-mono">{elig.canonicalNumber}</p>
              </div>
            </div>

            <div className="space-y-3 text-xs bg-slate-50 p-4 rounded-xl border border-slate-200/80">
              <div className="flex justify-between">
                <span className="text-slate-500">العميل:</span>
                <span className="font-bold text-slate-800">{elig.customerName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">إجمالي المبلغ المسدد:</span>
                <span className="font-bold text-emerald-700 font-mono">
                  {formatHalalasToSar(elig.financials.totalPaidMinor)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">أوامر التشغيل المنجزة:</span>
                <span className="font-bold text-slate-800">
                  {elig.production.completedWorkOrders} من {elig.production.activeWorkOrders}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">فحص الجودة النهائي:</span>
                <span className="font-bold text-emerald-700">مجتاز بنسبة 100%</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">ملاحظات إضافية على الإذن (اختياري):</label>
              <Textarea
                value={releaseNotes}
                onChange={(e) => setReleaseNotes(e.target.value)}
                placeholder="أدخل أي ملاحظات تسليم أو توجيهات للمستودع..."
                rows={2}
                className="text-xs"
              />
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setConfirmModalOpen(false)}
                disabled={issueMutation.isPending}
                className="text-xs"
              >
                إلغاء
              </Button>
              <Button
                size="sm"
                onClick={handleIssueRelease}
                disabled={issueMutation.isPending}
                className="bg-indigo-700 hover:bg-indigo-800 text-white gap-2 text-xs font-bold"
              >
                {issueMutation.isPending ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>جاري الحفظ الذري...</span>
                  </>
                ) : (
                  <>
                    <Check className="w-4 h-4" />
                    <span>تأكيد وحفظ الإذن</span>
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      )}
    </StaffLayout>
  );
}
