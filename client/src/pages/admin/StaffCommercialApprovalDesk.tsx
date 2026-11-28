/**
 * Staff Commercial Order Approval Desk.
 * Manages factory orders through the authoritative commercial lifecycle:
 *   draft -> coordinator_review -> admin_review -> approved / rejected
 * Uses staffSession with staff roles (sales_coordinator, admin).
 */
import { useState } from "react";
import { Link } from "wouter";
import { toast } from "sonner";
import StaffLayout from "@/components/admin/StaffLayout";
import PageHeader from "@/components/shell/PageHeader";
import OrderSpecificationPanel, { specificationSourceFor } from "@/components/admin/OrderSpecificationPanel";
import { approvedMaterialsHeadline, CONTRACT_TOTAL_FIXED_ON_APPROVAL_AR } from "@/lib/approvalMaterials";
import { formatMinorAsSar } from "@/lib/staffOrderPayment";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { STAFF_IDENTITY_OPEN_EVENT } from "@/lib/staffIdentity";
import { staffRoleLabelAr } from "@/lib/staffRoles";
import { arabicDoorCount } from "@/lib/arabicDoorCount";
import { trpc } from "@/lib/trpc";
import {
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Clock,
  ShieldCheck,
  ShieldAlert,
  Send,
  XCircle,
  Eye,
  CreditCard,
  Search,
  Package,
} from "lucide-react";

type CommercialFilter = "all" | "draft" | "coordinator_review" | "admin_review" | "approved" | "rejected";

const STATUS_CONFIG: Record<string, { label: string; color: string; bg: string; border: string }> = {
  draft: {
    label: "مسودة جديدة",
    color: "text-slate-700",
    bg: "bg-slate-100",
    border: "border-slate-300",
  },
  coordinator_review: {
    label: "مراجعة منسق المبيعات",
    color: "text-amber-800",
    bg: "bg-amber-50",
    border: "border-amber-300",
  },
  admin_review: {
    label: "المراجعة الإدارية",
    color: "text-blue-800",
    bg: "bg-blue-50",
    border: "border-blue-300",
  },
  approved: {
    label: "معتمد تجارياً",
    color: "text-emerald-800",
    bg: "bg-emerald-50",
    border: "border-emerald-300",
  },
  rejected: {
    label: "مرفوض",
    color: "text-rose-800",
    bg: "bg-rose-50",
    border: "border-rose-300",
  },
  cancelled: {
    label: "ملغي",
    color: "text-gray-600",
    bg: "bg-gray-100",
    border: "border-gray-300",
  },
};

export default function StaffCommercialApprovalDesk() {
  const utils = trpc.useUtils();
  const [filter, setFilter] = useState<CommercialFilter>("all");
  const [search, setSearch] = useState("");
  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(null);

  // 1. Staff Authentication & Access Check
  const meQuery = trpc.staffAuth.me.useQuery(undefined, {
    retry: false,
    refetchOnWindowFocus: false,
  });
  const staff = meQuery.data;
  const isCoordinator = Boolean(staff?.roles.includes("sales_coordinator"));
  const isAdmin = Boolean(staff?.roles.includes("admin"));
  const isSalesPerson = Boolean(staff?.roles.includes("sales_person"));
  const canAccess = isCoordinator || isAdmin || isSalesPerson;

  // Informational copy of the factory settings (the server re-checks every action).
  const settingsQuery = trpc.factorySettings.current.useQuery(undefined, {
    enabled: canAccess,
    refetchOnWindowFocus: false,
  });
  const bomRequiredForApproval = (settingsQuery.data?.productionMaterialGate ?? "block") === "block";

  // 2. Commercial Orders Queue Query
  const queueQuery = trpc.orders.commercialQueue.useQuery(
    { status: filter, search: search.trim() || undefined },
    { enabled: canAccess, refetchInterval: 15000 }
  );

  const orders = queueQuery.data ?? [];
  const activeOrderId = selectedOrderId ?? (orders.length > 0 ? orders[0].id : null);

  // 3. Active Order Details Query
  const detailsQuery = trpc.orders.commercialDetails.useQuery(
    { orderId: activeOrderId! },
    { enabled: canAccess && activeOrderId != null, refetchInterval: 10000 }
  );
  const activeOrder = detailsQuery.data;

  // 4. Lifecycle Mutations
  const submitToCoordinator = trpc.orders.submitForCoordinatorReview.useMutation({
    onSuccess: (data) => {
      toast.success(`تم إرسال الطلب ${data?.canonicalNumber ?? ""} لمراجعة منسق المبيعات`);
      utils.orders.commercialQueue.invalidate();
      utils.orders.commercialDetails.invalidate();
    },
    onError: (err) => {
      toast.error(err.message || "فشل إرسال الطلب للمراجعة");
    },
  });

  const submitToAdmin = trpc.orders.submitForAdminReview.useMutation({
    onSuccess: (data) => {
      toast.success(`تم إرسال الطلب ${data?.canonicalNumber ?? ""} للمراجعة الإدارية`);
      utils.orders.commercialQueue.invalidate();
      utils.orders.commercialDetails.invalidate();
    },
    onError: (err) => {
      toast.error(err.message || "فشل إرسال الطلب للمراجعة الإدارية");
    },
  });

  const approveOrder = trpc.orders.approve.useMutation({
    onSuccess: (data) => {
      toast.success(`تم اعتماد الطلب ${data?.canonicalNumber ?? ""} تجارياً بنجاح!`);
      const materials = data && "materials" in data ? data.materials : null;
      if (materials && (materials.alerts.length > 0 || materials.issues.length > 0)) {
        toast.warning(`تجهيز المواد: ${[...materials.alerts, ...materials.issues].join("، ")}`);
      } else if (materials && materials.reservation === "fully_reserved") {
        toast.success("تم تثبيت لقطة المواد وحجزها بالكامل تلقائياً");
      }
      utils.orders.commercialQueue.invalidate();
      utils.orders.commercialDetails.invalidate();
    },
    onError: (err) => {
      toast.error(err.message || "فشل اعتماد الطلب");
    },
  });

  // Phase 2: rejection and cancellation need a written reason; rejection returns the order to draft.
  const [reasonMode, setReasonMode] = useState<"reject" | "cancel" | null>(null);
  const [reasonText, setReasonText] = useState("");
  const cancelOrder = trpc.orders.cancel.useMutation({
    onSuccess: (data) => {
      toast.warning(`تم إلغاء الطلب ${data?.canonicalNumber ?? ""} نهائياً`);
      setReasonMode(null);
      setReasonText("");
      utils.orders.commercialQueue.invalidate();
      utils.orders.commercialDetails.invalidate();
    },
    onError: (err) => toast.error(err.message || "فشل إلغاء الطلب"),
  });

  const rejectOrder = trpc.orders.reject.useMutation({
    onSuccess: (data) => {
      toast.warning(`أُعيد الطلب ${data?.canonicalNumber ?? ""} إلى المسودة مع سبب الرفض`);
      setReasonMode(null);
      setReasonText("");
      utils.orders.commercialQueue.invalidate();
      utils.orders.commercialDetails.invalidate();
    },
    onError: (err) => {
      toast.error(err.message || "فشل رفض الطلب");
    },
  });

  const isBusy =
    submitToCoordinator.isPending ||
    submitToAdmin.isPending ||
    approveOrder.isPending ||
    rejectOrder.isPending;

  return (
    <StaffLayout>
      <PageHeader
        title="مكتب الاعتماد التجاري للطلبات"
        description="مراجعة واعتماد طلبات المصنع من مسودة إلى مراجعة المنسق ثم الإدارة والاعتماد النهائي"
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              queueQuery.refetch();
              if (activeOrderId) detailsQuery.refetch();
            }}
            disabled={queueQuery.isFetching}
            className="gap-1 text-xs"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${queueQuery.isFetching ? "animate-spin" : ""}`} />
            <span>تحديث</span>
          </Button>
        }
      />
      <div className="space-y-4">
        {/* Access Checks */}
        {meQuery.isLoading && (
          <div className="flex items-center justify-center py-24 text-slate-400 gap-2">
            <RefreshCw className="w-5 h-5 animate-spin text-blue-600" />
            <span className="text-sm">جارٍ التحقق من هوية الموظف...</span>
          </div>
        )}

        {!meQuery.isLoading && !staff && (
          <div
            className="max-w-xl mx-auto my-12 rounded-xl border border-amber-200 bg-amber-50 p-6 space-y-4"
            data-testid="approval-unauth-gate"
          >
            <div className="flex items-center gap-3 text-amber-800">
              <ShieldAlert className="w-6 h-6 shrink-0" />
              <h2 className="text-base font-bold">يلزم تسجيل هوية الموظف</h2>
            </div>
            <p className="text-sm text-amber-900/80 leading-relaxed">
              هذه الشاشة مخصصة لموظفي المبيعات والإدارة لمراجعة واعتماد الطلبات التجارية. يرجى تسجيل الدخول أولاً.
            </p>
            <Button
              type="button"
              className="bg-amber-600 hover:bg-amber-700 text-white"
              data-testid="staff-identity-trigger"
              onClick={() => window.dispatchEvent(new Event(STAFF_IDENTITY_OPEN_EVENT))}
            >
              فتح لوحة هوية الموظف
            </Button>
          </div>
        )}

        {!meQuery.isLoading && staff && !canAccess && (
          <div
            className="max-w-xl mx-auto my-12 rounded-xl border border-rose-200 bg-rose-50 p-6 space-y-4"
            data-testid="approval-forbidden-gate"
          >
            <div className="flex items-center gap-3 text-rose-800">
              <ShieldAlert className="w-6 h-6 shrink-0" />
              <h2 className="text-base font-bold">غير مصرّح بالدخول</h2>
            </div>
            <p className="text-sm text-rose-900/80 leading-relaxed">
              هذه الصفحة متاحة لمنسق المبيعات أو الإدارة فقط لمتابعة واعتماد الطلبات التجارية.
            </p>
            <Link href="/admin/orders/new">
              <Button variant="outline" className="border-rose-300 text-rose-800 hover:bg-rose-100">
                العودة لإنشاء طلب جديد
              </Button>
            </Link>
          </div>
        )}

        {!meQuery.isLoading && staff && canAccess && (
          <div className="space-y-4">
            {/* Filter Tabs & Search */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white p-3 rounded-xl border border-slate-200 shadow-xs">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
                {[
                  { id: "all", label: "كافة الطلبات" },
                  { id: "draft", label: "مسودة" },
                  { id: "coordinator_review", label: "مراجعة المنسق" },
                  { id: "admin_review", label: "المراجعة الإدارية" },
                  { id: "approved", label: "معتمد" },
                  { id: "rejected", label: "مرفوض" },
                ].map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setFilter(t.id as CommercialFilter)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                      filter === t.id
                        ? "bg-blue-600 text-white shadow-xs"
                        : "bg-slate-50 text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <div className="relative min-w-[200px]">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="بحث برقم الطلب أو العميل..."
                  className="pr-9 h-8 text-xs bg-slate-50 border-slate-200"
                />
              </div>
            </div>

            {/* Split View: Queue & Order Detail */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Queue List (5 cols) */}
              <div className="lg:col-span-5 space-y-2.5">
                <div className="text-xs font-bold text-slate-500 flex items-center justify-between px-1">
                  <span>قائمة الطلبات التجارية ({orders.length})</span>
                  {queueQuery.isFetching && <span className="text-[10px] text-blue-600">جارٍ التحديث...</span>}
                </div>

                {orders.length === 0 ? (
                  <div className="bg-white rounded-xl border border-dashed border-slate-300 p-8 text-center text-slate-400 text-xs">
                    لا توجد طلبات مطابقة في هذا الفلتر
                  </div>
                ) : (
                  orders.map((ord) => {
                    const isSelected = ord.id === activeOrderId;
                    const statusMeta = STATUS_CONFIG[ord.commercialStatus ?? "draft"] ?? STATUS_CONFIG.draft;

                    return (
                      <div
                        key={ord.id}
                        data-testid={`order-card-${ord.id}`}
                        onClick={() => setSelectedOrderId(ord.id)}
                        className={`p-3.5 rounded-xl border transition-all cursor-pointer bg-white text-start space-y-2 ${
                          isSelected
                            ? "border-blue-500 ring-2 ring-blue-100 shadow-sm"
                            : "border-slate-200 hover:border-slate-300 hover:shadow-xs"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-bold text-sm text-slate-900">
                            {ord.canonicalNumber ?? `طلب #${ord.id}`}
                          </span>
                          <span className="flex items-center gap-1">
                            {ord.priority === "urgent" && (
                              <Badge className="bg-red-600 text-white text-[10px] font-bold hover:bg-red-600">
                                مستعجل
                              </Badge>
                            )}
                            <Badge
                              variant="outline"
                              className={`text-[10px] font-bold ${statusMeta.bg} ${statusMeta.color} ${statusMeta.border}`}
                            >
                              {statusMeta.label}
                            </Badge>
                          </span>
                        </div>
                        <div className="text-xs text-slate-700 font-medium truncate">{ord.customerName}</div>
                        {ord.commercialStatus === "draft" && ord.rejectionReason && (
                          <div className="text-[11px] font-bold text-rose-700 truncate" data-testid="queue-rejection-reason">
                            مرفوض — {ord.rejectionReason}
                          </div>
                        )}
                        <div className="flex items-center justify-between text-[11px] text-slate-500">
                          <span>
                            {ord.productName}
                            {typeof ord.totalDoors === "number" ? ` (${arabicDoorCount(ord.totalDoors)})` : ""}
                          </span>
                          <span className="font-bold text-slate-900 font-mono">
                            {ord.totalPrice.toLocaleString()} ر.س
                          </span>
                        </div>
                        {(ord.materialAlerts?.length ?? 0) > 0 && (
                          <div className="text-[10px] font-bold text-rose-700">{ord.materialAlerts.join("، ")}</div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              {/* Order Detail & Actions Panel (7 cols) */}
              <div className="lg:col-span-7">
                {!activeOrder ? (
                  <div className="bg-white rounded-xl border border-slate-200 p-12 text-center text-slate-400 text-sm">
                    اختر طلباً من القائمة لعرض تفاصيله وإجراءات الاعتماد
                  </div>
                ) : (
                  <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-5 shadow-xs">
                    {/* Header */}
                    <div className="flex items-start justify-between border-b border-slate-100 pb-4" data-testid="order-detail-header">
                      <div>
                        <div className="flex items-center gap-2">
                          <h2 className="text-lg font-bold text-slate-900 font-mono">
                            {activeOrder.canonicalNumber ?? `طلب #${activeOrder.id}`}
                          </h2>
                          <Badge
                            data-testid="active-order-status"
                            data-status={activeOrder.commercialStatus ?? "draft"}
                            className={`text-xs font-bold ${
                              STATUS_CONFIG[activeOrder.commercialStatus ?? "draft"]?.bg
                            } ${STATUS_CONFIG[activeOrder.commercialStatus ?? "draft"]?.color} ${
                              STATUS_CONFIG[activeOrder.commercialStatus ?? "draft"]?.border
                            }`}
                          >
                            {STATUS_CONFIG[activeOrder.commercialStatus ?? "draft"]?.label}
                          </Badge>
                          {activeOrder.priority === "urgent" && (
                            <Badge className="bg-red-600 text-white text-xs font-bold hover:bg-red-600">
                              مستعجل
                            </Badge>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 mt-1">
                          تاريخ الإنشاء: {new Date(activeOrder.createdAt).toLocaleString("ar-SA")}
                        </p>
                      </div>
                      <div className="text-left">
                        <div className="text-xs text-slate-400">
                          {activeOrder.acceptedTotalMinor ? "الإجمالي التعاقدي" : "سعر الطلب (لم يُثبَّت بعد)"}
                        </div>
                        <div className="text-base font-bold font-mono text-emerald-700">
                          {activeOrder.acceptedTotalMinor
                            ? `${formatMinorAsSar(activeOrder.acceptedTotalMinor)} ر.س`
                            : `${activeOrder.totalPrice.toLocaleString()} ر.س`}
                        </div>
                      </div>
                    </div>

                    {/* Progress Pipeline Stepper */}
                    <div className="bg-slate-50 rounded-xl p-3 border border-slate-200">
                      <div className="text-[11px] font-bold text-slate-500 mb-2">مسار دورة الاعتماد:</div>
                      <div className="grid grid-cols-4 gap-1 text-center">
                        {[
                          { key: "draft", label: "1. مسودة" },
                          { key: "coordinator_review", label: "2. مراجعة المنسق" },
                          { key: "admin_review", label: "3. مراجعة الإدارة" },
                          { key: "approved", label: "4. معتمد" },
                        ].map((step, idx) => {
                          const statusOrder = ["draft", "coordinator_review", "admin_review", "approved"];
                          const currentIdx = statusOrder.indexOf(activeOrder.commercialStatus ?? "draft");
                          const isDone = currentIdx > idx;
                          const isCurrent = currentIdx === idx;

                          return (
                            <div
                              key={step.key}
                              className={`py-1.5 px-1 rounded-md text-[11px] font-bold transition-all ${
                                isDone
                                  ? "bg-emerald-100 text-emerald-800"
                                  : isCurrent
                                  ? "bg-blue-600 text-white shadow-xs"
                                  : "bg-slate-200/60 text-slate-400"
                              }`}
                            >
                              {step.label}
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Customer & Product Information */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                      <div className="bg-slate-50 rounded-xl p-3.5 space-y-2 border border-slate-100">
                        <div className="font-bold text-slate-700 border-b border-slate-200 pb-1">بيانات العميل:</div>
                        <div>
                          <span className="text-slate-400">الاسم: </span>
                          <span className="font-medium text-slate-900">{activeOrder.customerName}</span>
                        </div>
                        <div>
                          <span className="text-slate-400">الجوال: </span>
                          <span className="font-mono font-medium text-slate-900" dir="ltr">
                            {activeOrder.customerPhone}
                          </span>
                        </div>
                        {activeOrder.customerEmail && (
                          <div>
                            <span className="text-slate-400">البريد: </span>
                            <span className="font-mono text-slate-700">{activeOrder.customerEmail}</span>
                          </div>
                        )}
                      </div>

                      <div className="bg-slate-50 rounded-xl p-3.5 space-y-2 border border-slate-100">
                        <div className="font-bold text-slate-700 border-b border-slate-200 pb-1">
                          تفاصيل المنتج والأبواب:
                        </div>
                        <div>
                          <span className="text-slate-400">المنتج: </span>
                          <span className="font-medium text-slate-900">{activeOrder.productName}</span>
                        </div>
                        <div>
                          <span className="text-slate-400">عدد الأبواب: </span>
                          <span className="font-bold text-blue-700 font-mono">{activeOrder.totalDoors == null ? "—" : arabicDoorCount(activeOrder.totalDoors)}</span>
                        </div>
                        <div>
                          <span className="text-slate-400">سعر الأساس: </span>
                          <span className="font-mono text-slate-800">{activeOrder.basePrice.toLocaleString()} ر.س</span>
                        </div>
                      </div>
                    </div>

                    {/* المواصفات التي يعتمدها الموظف: المقاسات، اللون، الشكل، القفل، المفصلات، الملاحظات */}
                    <OrderSpecificationPanel
                      productName={activeOrder.productName}
                      totalDoors={activeOrder.totalDoors}
                      selections={activeOrder.selections}
                      dimensions={activeOrder.dimensions}
                      notes={activeOrder.notes}
                      source={specificationSourceFor(activeOrder.commercialStatus, activeOrder.materialState)}
                      manufacturingProblems={activeOrder.manufacturingProblems}
                      legacyNotes={activeOrder.legacyNotes}
                    />

                    {/* Prerequisites & BOM Readiness Checklist */}
                    <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                      <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4 text-slate-600" />
                        <span>جاهزية الاعتماد والمتطلبات الفنية</span>
                      </div>

                      <div className="space-y-2 text-xs">
                        {/* BOM Status */}
                        <div className="flex items-start gap-2.5 p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                          {activeOrder.bomReadiness?.ready ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                          ) : (
                            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                          )}
                          <div className="space-y-0.5">
                            <div className="font-bold text-slate-900">
                              قواعد المواد والمطابقة:{" "}
                              {activeOrder.bomReadiness?.ready ? (
                                <span className="text-emerald-700 font-bold">جاهزة للاعتماد</span>
                              ) : (
                                <span className="text-amber-700 font-bold">غير جاهزة</span>
                              )}
                            </div>
                            <div className="text-slate-500 text-[11px]">
                              {activeOrder.bomReadiness?.ready ? (
                                <span>
                                  قائمة المواد المعتمدة — الإصدار {activeOrder.bomReadiness.version}
                                  {" "}— عدد البنود: {activeOrder.bomReadiness.lineCount}
                                </span>
                              ) : (
                                <span className="text-amber-800 font-medium">
                                  {activeOrder.bomReadiness?.message || "لا توجد قواعد مواد منشورة لهذا المنتج"}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {(activeOrder.materialAlerts?.length ?? 0) > 0 && (
                          <div className="flex items-start gap-2.5 p-2.5 rounded-lg bg-rose-50 border border-rose-200" data-testid="material-alerts">
                            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                            <div className="font-bold text-rose-900">{activeOrder.materialAlerts.join("، ")}</div>
                          </div>
                        )}

                        {!activeOrder.bomReadiness?.ready && !bomRequiredForApproval && activeOrder.commercialStatus !== "approved" && (
                          <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2">
                            يمكن الاعتماد الآن؛ سيظهر تنبيه "قواعد المواد غير مربوطة" للإدارة ومدير الإنتاج حتى تُنشر القواعد.
                          </div>
                        )}

                        {activeOrder.earlyRelease && (
                          <div className="rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-amber-900" data-testid="order-released-before-payment">
                            <div className="font-bold">
                              أُفرج قبل السداد — المتبقي: {formatMinorAsSar(activeOrder.earlyRelease.remainingMinor)} ر.س
                            </div>
                            {activeOrder.earlyRelease.reason && (
                              <div className="text-[11px]">السبب: {activeOrder.earlyRelease.reason}</div>
                            )}
                          </div>
                        )}

                        {activeOrder.money && (
                          <div className="rounded-lg border border-slate-200 bg-white p-2.5 space-y-2" data-testid="approval-money">
                            <div className="font-bold text-slate-900">المبالغ قبل الاعتماد</div>
                            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                              <div>
                                <div className="text-[11px] text-slate-500">الإجمالي</div>
                                <div className="font-mono font-bold">{formatMinorAsSar(activeOrder.money.totalMinor)} ر.س</div>
                              </div>
                              <div>
                                <div className="text-[11px] text-slate-500">المدفوع المؤكد</div>
                                <div className="font-mono font-bold text-emerald-700">{formatMinorAsSar(activeOrder.money.confirmedMinor)} ر.س</div>
                              </div>
                              <div>
                                <div className="text-[11px] text-slate-500">غير مؤكد</div>
                                <div className="font-mono font-bold text-amber-700">{formatMinorAsSar(activeOrder.money.unconfirmedMinor)} ر.س</div>
                              </div>
                              <div>
                                <div className="text-[11px] text-slate-500">المطلوب حسب سياسة الدفعة المقدمة</div>
                                <div className="font-mono font-bold">
                                  {activeOrder.money.requiredAdvanceMinor == null
                                    ? "لا توجد سياسة"
                                    : `${formatMinorAsSar(activeOrder.money.requiredAdvanceMinor)} ر.س`}
                                </div>
                              </div>
                            </div>
                            {!activeOrder.money.advanceSatisfied && (
                              <div
                                className={`text-[11px] font-bold rounded p-1.5 ${
                                  activeOrder.approvalAdvanceGate === "block"
                                    ? "bg-rose-50 text-rose-800 border border-rose-200"
                                    : "bg-amber-50 text-amber-800 border border-amber-200"
                                }`}
                              >
                                {activeOrder.approvalAdvanceGate === "block"
                                  ? `لا يمكن الاعتماد: ${activeOrder.money.advanceShortfallReason ?? ""}`
                                  : `تنبيه: ${activeOrder.money.advanceShortfallReason ?? ""}`}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Accepted Total Status */}
                        <div className="flex items-start gap-2.5 p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                          <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                          <div>
                            <div className="font-bold text-slate-900">
                              الإجمالي المقبول:{" "}
                              <span className="font-mono text-blue-800">
                                {activeOrder.acceptedTotalMinor
                                  ? `${formatMinorAsSar(activeOrder.acceptedTotalMinor)} ر.س`
                                  : `${activeOrder.totalPrice.toLocaleString()} ر.س (سعر المسودة — لم يُثبَّت بعد)`}
                              </span>
                            </div>
                            <div className="text-slate-500 text-[11px]">
                              {activeOrder.acceptedTotalMinor
                                ? "تم تثبيت الإجمالي التعاقدي في النظام المالي"
                                : CONTRACT_TOTAL_FIXED_ON_APPROVAL_AR}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* ── Actions Bar ─────────────────────────────── */}
                    <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                      {reasonMode && (
                        <div className="w-full rounded-xl border border-rose-200 bg-rose-50 p-3 space-y-2" data-testid="reason-dialog">
                          <label className="block text-xs font-bold text-rose-900" htmlFor="command-reason">
                            {reasonMode === "reject"
                              ? "سبب الرفض (يظهر للمنسق ويُعاد الطلب مسودة)"
                              : "سبب الإلغاء النهائي"}
                          </label>
                          <textarea
                            id="command-reason"
                            value={reasonText}
                            onChange={(event) => setReasonText(event.target.value)}
                            rows={2}
                            maxLength={2000}
                            className="w-full rounded-md border border-rose-200 bg-white p-2 text-xs"
                          />
                          <div className="flex gap-2">
                            <Button
                              size="sm"
                              disabled={reasonText.trim().length < 5 || isBusy || cancelOrder.isPending}
                              onClick={() =>
                                reasonMode === "reject"
                                  ? rejectOrder.mutate({ orderId: activeOrder.id, reason: reasonText.trim() })
                                  : cancelOrder.mutate({ orderId: activeOrder.id, reason: reasonText.trim() })
                              }
                              className="bg-rose-700 hover:bg-rose-800 text-white text-xs"
                            >
                              {reasonMode === "reject" ? "تأكيد الرفض" : "تأكيد الإلغاء"}
                            </Button>
                            <Button size="sm" variant="outline" onClick={() => setReasonMode(null)} className="text-xs">
                              تراجع
                            </Button>
                          </div>
                        </div>
                      )}

                      {/* State 1: DRAFT */}
                      {activeOrder.commercialStatus === "draft" && activeOrder.rejectionReason && (
                        <div className="w-full rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs text-rose-900" data-testid="draft-rejection-reason">
                          <span className="font-bold">أعادته الإدارة بسبب:</span> {activeOrder.rejectionReason}
                        </div>
                      )}
                      {activeOrder.commercialStatus === "draft" && (
                        <div className="w-full flex items-center justify-between gap-3">
                          <div className="text-xs text-slate-500 flex items-center gap-2">
                            <span>المسودة قابلة للتعديل، ثم تُرسل لمراجعة منسق المبيعات.</span>
                            <Link
                              href={`/admin/orders/new?edit=${activeOrder.id}`}
                              className="text-blue-700 underline font-bold"
                              data-testid="action-edit-draft"
                            >
                              تعديل الطلب
                            </Link>
                          </div>
                          <Button
                            data-testid="action-submit-coordinator"
                            onClick={() => submitToCoordinator.mutate({ orderId: activeOrder.id })}
                            disabled={isBusy || (!isCoordinator && !isSalesPerson && !isAdmin)}
                            className="bg-amber-600 hover:bg-amber-700 text-white gap-1.5 text-xs font-bold"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>إرسال لمراجعة منسق المبيعات</span>
                          </Button>
                        </div>
                      )}

                      {/* State 2: COORDINATOR_REVIEW */}
                      {activeOrder.commercialStatus === "coordinator_review" && (
                        <div className="w-full flex items-center justify-between gap-3">
                          <div className="text-xs text-slate-500">
                            الطلب قيد مراجعة منسق المبيعات. المنسق المخول ينقله للمراجعة الإدارية.
                          </div>
                          <Button
                            data-testid="action-submit-admin"
                            onClick={() => submitToAdmin.mutate({ orderId: activeOrder.id })}
                            disabled={isBusy || (!isCoordinator && !isAdmin)}
                            className="bg-blue-600 hover:bg-blue-700 text-white gap-1.5 text-xs font-bold"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>إرسال للمراجعة الإدارية</span>
                          </Button>
                        </div>
                      )}

                      {/* State 3: ADMIN_REVIEW */}
                      {activeOrder.commercialStatus === "admin_review" && (
                        <div className="w-full flex items-center justify-between gap-3">
                          <div className="text-xs text-slate-500">
                            الطلب في المراجعة الإدارية. الاعتماد محصور بحساب {staffRoleLabelAr("admin")}.
                          </div>
                          <div className="flex items-center gap-2">
                            {!isAdmin && (
                              <span className="text-[11px] text-amber-700 bg-amber-50 px-2.5 py-1 rounded-lg border border-amber-200">
                                اعتماد الطلب يتطلب صلاحية {staffRoleLabelAr("admin")}
                              </span>
                            )}
                            <Button
                              variant="outline"
                              data-testid="action-reject"
                              onClick={() => {
                                setReasonMode("reject");
                                setReasonText("");
                              }}
                              disabled={isBusy || !isAdmin}
                              className="border-rose-300 text-rose-700 hover:bg-rose-50 text-xs font-bold gap-1"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>رفض الطلب</span>
                            </Button>
                            {isAdmin && (
                              <Button
                                data-testid="action-approve"
                                onClick={() => approveOrder.mutate({ orderId: activeOrder.id })}
                                disabled={
                                  isBusy ||
                                  !isAdmin ||
                                  (bomRequiredForApproval && !activeOrder.bomReadiness?.ready) ||
                                  (activeOrder.approvalAdvanceGate === "block" && activeOrder.money?.advanceSatisfied === false) ||
                                  (activeOrder.manufacturingProblems?.length ?? 0) > 0
                                }
                                title={
                                  (activeOrder.manufacturingProblems?.length ?? 0) > 0
                                    ? "لا يمكن اعتماد طلب ناقص المواصفات التصنيعية"
                                    : undefined
                                }
                                className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold gap-1.5 shadow-xs disabled:opacity-50"
                              >
                                <CheckCircle2 className="w-4 h-4" />
                                <span>اعتماد الطلب رسمياً</span>
                              </Button>
                            )}
                          </div>
                        </div>
                      )}

                      {/* State 4: APPROVED */}
                      {activeOrder.commercialStatus === "approved" && (
                        <div className="w-full bg-emerald-50 border border-emerald-200 rounded-xl p-3.5 flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2 text-emerald-800 text-xs font-bold">
                            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                            <span data-testid="approved-materials-status">
                              الطلب معتمد تجارياً. حالة المواد:{" "}
                              {approvedMaterialsHeadline({
                                materialState: activeOrder.materialState,
                                materialAlerts: activeOrder.materialAlerts,
                                bomReady: activeOrder.bomReadiness?.ready ?? null,
                              })}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <Link href="/admin/orders/payments" data-testid="go-to-payments-btn">
                              <Button size="sm" className="bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold gap-1">
                                <CreditCard className="w-3.5 h-3.5" />
                                <span>مكتب الدفعات</span>
                              </Button>
                            </Link>
                            {isAdmin && (
                              <Button
                                size="sm"
                                variant="outline"
                                data-testid="action-cancel"
                                onClick={() => {
                                  setReasonMode("cancel");
                                  setReasonText("");
                                }}
                                className="border-rose-300 text-rose-700 text-xs"
                              >
                                إلغاء الطلب
                              </Button>
                            )}
                          </div>
                        </div>
                      )}

                      {/* State 5: REJECTED */}
                      {activeOrder.commercialStatus === "rejected" && (
                        <div className="w-full bg-rose-50 border border-rose-200 rounded-xl p-3 flex items-center gap-2 text-rose-800 text-xs font-bold">
                          <XCircle className="w-4 h-4 shrink-0 text-rose-600" />
                          <span>تم رفض هذا الطلب تجارياً. لا يمكن استكمال الدورة التصنيعية له.</span>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </StaffLayout>
  );
}
