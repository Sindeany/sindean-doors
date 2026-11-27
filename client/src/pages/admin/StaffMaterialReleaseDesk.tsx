// ============================================================
// StaffMaterialReleaseDesk - مكتب صرف المواد لمسؤول المستودع
// فحص المواد المحجوزة وتأكيد إصدار أوامر صرف المواد للإنتاج
// ============================================================
import { useState, useMemo } from "react";
import { Link } from "wouter";
import { trpc } from "@/lib/trpc";
import {
  canPerformMaterialRelease,
  generateMaterialReleaseIdempotencyKey,
  materialReleaseDeskAccess,
  materialLineStockView,
  materialStateMeta,
  commercialStatusMeta,
} from "@/lib/materialRelease";
import { STAFF_IDENTITY_OPEN_EVENT } from "@/lib/staffIdentity";
import { staffRoleLabelAr } from "@/lib/staffRoles";
import StaffLayout from "@/components/admin/StaffLayout";
import MaterialWarningBadge from "@/components/admin/MaterialWarningBadge";
import PageHeader from "@/components/shell/PageHeader";
import OrderSpecificationPanel, { specificationSourceFor } from "@/components/admin/OrderSpecificationPanel";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import {
  Warehouse,
  PackageCheck,
  Search,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Layers,
  ShieldAlert,
  FileText,
  Boxes,
  Lock,
} from "lucide-react";

type QueueFilter = "all" | "ready_for_release" | "pending_reservation" | "partially_reserved" | "released";

export default function StaffMaterialReleaseDesk() {
  const utils = trpc.useUtils();

  // 1. Staff session & access gate
  const meQuery = trpc.staffAuth.me.useQuery(undefined, {
    retry: false,
    refetchOnWindowFocus: false,
  });

  const access = materialReleaseDeskAccess(
    meQuery.data,
    meQuery.isLoading ? "pending" : meQuery.isSuccess ? "success" : "error"
  );
  const canPerformRelease = canPerformMaterialRelease(meQuery.data?.roles);
  const isProductionManager = Boolean(meQuery.data?.roles?.includes("production_manager"));

  // 2. Queue state & search
  const [filterStatus, setFilterStatus] = useState<QueueFilter>("all");
  const [searchInput, setSearchInput] = useState("");
  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(null);
  const [confirmReleaseModal, setConfirmReleaseModal] = useState(false);

  // 3. Queue query
  const queueQuery = trpc.materialRelease.queue.useQuery(
    {
      status: filterStatus,
      search: searchInput.trim() || undefined,
    },
    {
      enabled: access === "allowed",
      refetchInterval: 15000,
    }
  );

  // Auto-select first order if none selected
  const orders = queueQuery.data?.orders ?? [];
  const activeOrderId = selectedOrderId ?? (orders.length > 0 ? orders[0].id : null);

  // 4. Desk details query for active order
  const detailsQuery = trpc.materialRelease.deskDetails.useQuery(
    { orderId: activeOrderId! },
    {
      enabled: access === "allowed" && activeOrderId != null,
      refetchInterval: 10000,
    }
  );

  // 5. Mutations
  const reserveMutation = trpc.reservation.reserve.useMutation({
    onSuccess: () => {
      toast.success("تم تخصيص وحجز المواد من المخزون بنجاح");
      utils.materialRelease.queue.invalidate();
      utils.materialRelease.deskDetails.invalidate();
    },
    onError: (err) => {
      toast.error(err.message || "تعذر حجز المواد في المخزون");
    },
  });

  const createSnapshotMutation = trpc.bomRules.createOrderSnapshot.useMutation({
    onSuccess: (data) => {
      toast.success(
        data.created
          ? `تم إنشاء لقطة المواد بنجاح (رقم #${data.snapshotId}) وتجميد بنود المواد للطلب`
          : "تم استرجاع لقطة المواد الحالية للطلب"
      );
      utils.materialRelease.deskDetails.invalidate();
      utils.materialRelease.queue.invalidate();
    },
    onError: (err) => {
      toast.error(err.message || "تعذر إنشاء لقطة المواد");
    },
  });

  const prepareMutation = trpc.materialRelease.prepare.useMutation({
    onSuccess: (data) => {
      if (data.issues.length > 0) toast.warning(data.issues.join("، "));
      else toast.success("تم تجهيز المواد: اللقطة والحجز محدثان");
      utils.materialRelease.queue.invalidate();
      utils.materialRelease.deskDetails.invalidate();
    },
    onError: (err) => toast.error(err.message || "تعذر تجهيز المواد"),
  });

  const releaseMutation = trpc.materialRelease.release.useMutation({
    onSuccess: (data) => {
      toast.success(
        `تم إصدار أمر صرف المواد بنجاح (رقم ${data.materialIssueId}) وخصم الكميات من المخزون الفعلي`
      );
      setConfirmReleaseModal(false);
      utils.materialRelease.queue.invalidate();
      utils.materialRelease.deskDetails.invalidate();
      utils.inventory.list.invalidate();
    },
    onError: (err) => {
      toast.error(err.message || "فشلت عملية صرف المواد");
      setConfirmReleaseModal(false);
    },
  });

  const handleExecuteRelease = () => {
    if (!activeOrderId) return;
    if (!canPerformRelease) {
      toast.error("صلاحية صرف المواد محصورة بمسؤول المستودع فقط");
      return;
    }
    const idempotencyKey = generateMaterialReleaseIdempotencyKey(activeOrderId);
    releaseMutation.mutate({
      orderId: activeOrderId,
      idempotencyKey,
    });
  };

  const details = detailsQuery.data;

  return (
    <StaffLayout>
      <PageHeader
        title="مكتب صرف المواد لمسؤول المستودع"
        description="فحص حجز الـ BOM المعتمد وإصدار أوامر صرف المواد للإنتاج"
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              queueQuery.refetch();
              if (activeOrderId) detailsQuery.refetch();
            }}
            disabled={queueQuery.isFetching || detailsQuery.isFetching}
            className="gap-1.5"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${
                queueQuery.isFetching || detailsQuery.isFetching ? "animate-spin" : ""
              }`}
            />
            <span className="hidden sm:inline">تحديث</span>
          </Button>
        }
      />
      <div>
        {/* Access Checks */}
        {access === "loading" && (
          <div className="flex items-center justify-center py-24 text-slate-400 gap-2">
            <RefreshCw className="w-5 h-5 animate-spin text-emerald-600" />
            <span className="text-sm">جارٍ التحقق من صلاحيات الموظف...</span>
          </div>
        )}

        {access === "needs_staff_identity" && (
          <div className="max-w-xl mx-auto my-12 rounded-xl border border-amber-200 bg-amber-50 p-6 space-y-4">
            <div className="flex items-center gap-3 text-amber-800">
              <ShieldAlert className="w-6 h-6 shrink-0" />
              <h2 className="text-base font-bold">يلزم تسجيل هوية الموظف</h2>
            </div>
            <p className="text-sm text-amber-900/80 leading-relaxed">
              هذه الصفحة مخصصة لمسؤول المستودع وتتطلب تسجيل الدخول عبر بطاقة هوية الموظف.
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

        {access === "forbidden" && (
          <div className="max-w-xl mx-auto my-12 rounded-xl border border-rose-200 bg-rose-50 p-6 space-y-4">
            <div className="flex items-center gap-3 text-rose-800">
              <ShieldAlert className="w-6 h-6 shrink-0" />
              <h2 className="text-base font-bold">غير مصرّح بالدخول</h2>
            </div>
            <p className="text-sm text-rose-900/80 leading-relaxed">
              هذه الصفحة تتطلب صلاحية <strong>{staffRoleLabelAr("stock_manager")}</strong> أو {staffRoleLabelAr("admin")}. حسابك الحالي لا يمتلك الصلاحية الكافية.
            </p>
            <Link href="/admin/inventory">
              <Button variant="outline" className="border-rose-300 text-rose-800 hover:bg-rose-100">
                العودة إلى إدارة المخزون
              </Button>
            </Link>
          </div>
        )}

        {access === "allowed" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* ── Left Column: Orders Queue ──────────────────────── */}
            <div className="lg:col-span-5 space-y-4">
              {/* Filter Tabs & Search */}
              <div className="bg-white rounded-xl p-4 border border-slate-200 shadow-sm space-y-3">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
                  <Input
                    placeholder="بحث برقم الطلب الموحد، العميل، أو الجوال..."
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    className="pr-9 text-xs"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {(
                    [
                      { id: "all", label: "الكل" },
                      { id: "ready_for_release", label: "جاهزة للصرف" },
                      { id: "pending_reservation", label: "بانتظار الحجز" },
                      { id: "partially_reserved", label: "نقص مواد" },
                      { id: "released", label: "تم صرفها" },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setFilterStatus(tab.id)}
                      className={`text-xs px-2.5 py-1 rounded-lg font-medium transition-colors ${
                        filterStatus === tab.id
                          ? "bg-emerald-700 text-white shadow-xs"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Order List Cards */}
              <div className="space-y-2.5 max-h-[calc(100vh-250px)] overflow-y-auto pr-0.5">
                {queueQuery.isLoading && (
                  <div className="py-12 text-center text-slate-400 text-xs">
                    جارٍ تحميل قائمة الطلبات...
                  </div>
                )}

                {!queueQuery.isLoading && orders.length === 0 && (
                  <div className="bg-white rounded-xl border border-dashed border-slate-300 p-8 text-center space-y-2">
                    <Boxes className="w-8 h-8 text-slate-300 mx-auto" />
                    <p className="text-xs text-slate-500 font-medium">لا توجد طلبات تطابق الفلتر الحالي</p>
                  </div>
                )}

                {orders.map((ord) => {
                  const isSelected = ord.id === activeOrderId;
                  const stateMeta = materialStateMeta(ord.materialState);
                  const commMeta = commercialStatusMeta(ord.commercialStatus);

                  return (
                    <div
                      key={ord.id}
                      onClick={() => setSelectedOrderId(ord.id)}
                      className={`p-3.5 rounded-xl border text-right cursor-pointer transition-all ${
                        isSelected
                          ? "bg-emerald-50/70 border-emerald-500 shadow-xs ring-1 ring-emerald-500"
                          : "bg-white border-slate-200 hover:border-slate-300 hover:shadow-xs"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <span className="font-mono text-xs font-bold text-slate-900 bg-slate-100 px-2 py-0.5 rounded">
                          {ord.canonicalNumber}
                        </span>
                        <Badge
                          variant="outline"
                          className={`text-[10px] px-2 py-0 border ${stateMeta.border} ${stateMeta.bg} ${stateMeta.color}`}
                        >
                          {stateMeta.labelAr}
                        </Badge>
                      </div>

                      <div className="text-xs font-semibold text-slate-800 truncate mb-1">
                        {ord.customerName}
                      </div>

                      {ord.alerts.length > 0 && (
                        <div className="mb-1 flex flex-wrap gap-1">
                          {ord.alerts.map((alert) => (
                            <span key={alert} className="rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-rose-800">
                              {alert}
                            </span>
                          ))}
                        </div>
                      )}

                      {ord.productionStartedBeforeRelease && (
                        <div className="mb-1">
                          <MaterialWarningBadge label="الإنتاج بدأ — المواد لم تُصرف بعد" />
                        </div>
                      )}

                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span>{ord.productName || "باب WPC"} ({ord.totalDoors} باب)</span>
                        <span className={`px-1.5 py-0.2 rounded text-[10px] font-medium ${commMeta.bg} ${commMeta.color}`}>
                          {commMeta.labelAr}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* ── Right Column: Selected Order Sheet ─────────────── */}
            <div className="lg:col-span-7 space-y-4">
              {!activeOrderId && (
                <div className="bg-white rounded-xl border border-slate-200 p-12 text-center text-slate-400 space-y-2">
                  <Warehouse className="w-10 h-10 mx-auto text-slate-300" />
                  <p className="text-sm font-medium">اختر طلباً من القائمة لعرض تفاصيل أمر صرف المواد</p>
                </div>
              )}

              {activeOrderId && detailsQuery.isLoading && (
                <div className="bg-white rounded-xl border border-slate-200 p-12 text-center text-slate-400 space-y-3">
                  <RefreshCw className="w-6 h-6 animate-spin mx-auto text-emerald-600" />
                  <p className="text-xs">جارٍ قراءة بيانات الـ BOM والمخزون للطلب...</p>
                </div>
              )}

              {activeOrderId && details && (
                <div className="bg-white rounded-xl border border-slate-200 shadow-sm divide-y divide-slate-100">
                  {/* Order Overview Header */}
                  <div className="p-5 space-y-4">
                    <div className="flex items-start justify-between gap-3 flex-wrap">
                      <div>
                        <div className="flex items-center gap-2 mb-1">
                          <span className="font-mono text-sm font-extrabold text-slate-900 bg-slate-100 px-2.5 py-0.5 rounded-md">
                            {details.order.canonicalNumber}
                          </span>
                          <span
                            className={`text-xs px-2.5 py-0.5 rounded-full font-medium border ${
                              materialStateMeta(details.order.materialState).border
                            } ${materialStateMeta(details.order.materialState).bg} ${
                              materialStateMeta(details.order.materialState).color
                            }`}
                          >
                            {materialStateMeta(details.order.materialState).labelAr}
                          </span>
                        </div>
                        <h2 className="text-base font-bold text-slate-900">
                          {details.order.customerName}
                        </h2>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {details.order.productName} — عدد {details.order.totalDoors} أبواب | هاتف:{" "}
                          <span dir="ltr">{details.order.customerPhone || "—"}</span>
                        </p>
                      </div>

                      {/* Advance Payment Badge */}
                      <div className="text-left">
                        <div className="text-[11px] text-slate-400 mb-0.5">الدفعة المقدمة</div>
                        {details.advance.satisfied ? (
                          <Badge className="bg-emerald-600 text-white gap-1 text-xs">
                            <CheckCircle2 className="w-3 h-3" /> مسددة بالكامل
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="border-amber-300 text-amber-800 bg-amber-50 gap-1 text-xs">
                            <Clock className="w-3 h-3" /> غير مكتملة
                          </Badge>
                        )}
                      </div>
                    </div>

                    {/* Notification / Blocking Reason Alert */}
                    {details.blockingReason && (
                      <div
                        className={`p-3 rounded-lg text-xs flex items-start gap-2.5 border ${
                          details.release.released
                            ? "bg-purple-50 text-purple-900 border-purple-200"
                            : "bg-amber-50 text-amber-900 border-amber-200"
                        }`}
                      >
                        {details.release.released ? (
                          <PackageCheck className="w-4 h-4 text-purple-600 shrink-0 mt-0.5" />
                        ) : (
                          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                        )}
                        <div>
                          <div className="font-semibold">{details.blockingReason}</div>
                          <div className="text-[11px] opacity-90 mt-0.5">
                            {materialStateMeta(details.order.materialState).description}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Released Receipt Banner */}
                    {details.release.released && (
                      <div className="p-4 rounded-xl bg-purple-50/70 border border-purple-200 text-purple-950 space-y-2">
                        <div className="flex items-center gap-2 font-bold text-sm text-purple-900">
                          <CheckCircle2 className="w-4 h-4 text-purple-700" />
                          <span>بيانات أمر الصرف المعتمد</span>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs pt-1 text-purple-900/80">
                          <div>
                            <span className="block text-[10px] text-purple-600">رقم أمر الصرف</span>
                            <span className="font-mono font-bold">#{details.release.materialIssueId}</span>
                          </div>
                          <div>
                            <span className="block text-[10px] text-purple-600">معرف الصرف</span>
                            <span className="font-mono font-bold">#{details.release.materialReleaseId}</span>
                          </div>
                          <div>
                            <span className="block text-[10px] text-purple-600">الموظف المعتمد</span>
                            <span className="font-medium">{details.release.releasedByName || "أمين المستودع"}</span>
                          </div>
                          <div>
                            <span className="block text-[10px] text-purple-600">تاريخ الصرف</span>
                            <span className="font-medium">
                              {details.release.releasedAt
                                ? new Date(details.release.releasedAt).toLocaleDateString("ar-SA")
                                : "—"}
                            </span>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* المواصفات المعتمدة التي تُجهَّز لها المواد + تنبيهات تغطية BOM */}
                  <div className="px-5 pt-5">
                    <OrderSpecificationPanel
                      productName={details.order.productName}
                      totalDoors={details.order.totalDoors}
                      selections={details.order.selections}
                      dimensions={details.order.dimensions}
                      notes={details.order.notes}
                      source={specificationSourceFor(details.order.commercialStatus, details.order.materialState)}
                      coverageGaps={details.coverageGaps}
                    />
                  </div>

                  {/* BOM Material Lines Table */}
                  <div className="p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Layers className="w-4 h-4 text-emerald-700" />
                        <h3 className="text-sm font-bold text-slate-900">
                          كشف متطلبات المواد المعتمدة
                        </h3>
                      </div>
                      {details.snapshot && (
                        <span className="text-[11px] text-slate-500">
                          قائمة المواد المعتمدة — الإصدار {details.snapshot.ruleSetVersion}
                        </span>
                      )}
                    </div>

                    {(!details.snapshot || details.snapshot.lines.length === 0) && (
                      <div className="p-8 text-center text-xs text-slate-500 border border-dashed rounded-lg space-y-3 bg-slate-50/50">
                        <p className="font-medium text-slate-600">لا توجد لقطة متطلبات BOM مسجلة لهذا الطلب</p>
                        {isProductionManager && details.order.commercialStatus === "approved" && details.order.materialState === "pending_materials" && (
                          <div>
                            <Button
                              type="button"
                              size="sm"
                              data-testid="create-bom-snapshot-btn"
                              onClick={() => createSnapshotMutation.mutate({ orderId: details.order.id })}
                              disabled={createSnapshotMutation.isPending}
                              className="gap-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-xs"
                            >
                              {createSnapshotMutation.isPending ? (
                                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Layers className="w-3.5 h-3.5" />
                              )}
                              <span>إنشاء لقطة متطلبات المواد</span>
                            </Button>
                          </div>
                        )}
                        {!isProductionManager && details.order.commercialStatus === "approved" && details.order.materialState === "pending_materials" && (
                          <p className="text-[11px] text-amber-700 bg-amber-50 py-1 px-2.5 rounded-lg border border-amber-200 inline-block font-medium">
                            إنشاء لقطة متطلبات المواد للطلب يتطلب تسجيل دخول {staffRoleLabelAr("production_manager")}.
                          </p>
                        )}
                      </div>
                    )}

                    {details.snapshot && details.snapshot.lines.length > 0 && (
                      <div className="overflow-x-auto border border-slate-200 rounded-lg">
                        <table className="w-full text-right text-xs">
                          <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                            <tr>
                              <th className="py-2.5 px-3">#</th>
                              <th className="py-2.5 px-3">المادة</th>
                              <th className="py-2.5 px-3">الكود</th>
                              <th className="py-2.5 px-3 text-center">المطلوب</th>
                              <th className="py-2.5 px-3 text-center">المحجوز</th>
                              <th className="py-2.5 px-3 text-center">المتاح بالمخزون</th>
                              <th className="py-2.5 px-3 text-center">الحالة</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {details.snapshot.lines.map((line) => {
                              const stock = materialLineStockView(line);
                              return (
                              <tr
                                key={line.snapshotLineId}
                                className={`hover:bg-slate-50/80 ${
                                  stock.kind === "short" ? "bg-amber-50/40" : ""
                                }`}
                              >
                                <td className="py-2.5 px-3 font-mono text-slate-400">{line.lineNumber}</td>
                                <td className="py-2.5 px-3 font-medium text-slate-900">{line.itemName}</td>
                                <td className="py-2.5 px-3 font-mono text-slate-500">{line.itemCode}</td>
                                <td className="py-2.5 px-3 text-center font-bold">
                                  {line.requiredQty} {line.unit}
                                </td>
                                <td className="py-2.5 px-3 text-center">
                                  <span
                                    className={`px-1.5 py-0.5 rounded font-mono ${
                                      line.isReserved
                                        ? "bg-emerald-50 text-emerald-800 font-bold"
                                        : "bg-amber-50 text-amber-800"
                                    }`}
                                  >
                                    {line.reservedQty} {line.unit}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3 text-center font-mono text-slate-600">
                                  {line.availableQty} {line.unit}
                                </td>
                                <td className="py-2.5 px-3 text-center">
                                  {stock.kind === "reserved" ? (
                                    <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 font-semibold">
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                      {stock.label}
                                    </span>
                                  ) : stock.kind === "short" ? (
                                    <span className="inline-flex items-center gap-1 text-[11px] text-amber-700 font-semibold">
                                      <AlertTriangle className="w-3.5 h-3.5" />
                                      {stock.label}
                                    </span>
                                  ) : (
                                    <span className="text-[11px] text-slate-500">{stock.label}</span>
                                  )}
                                </td>
                              </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {/* Action Footer */}
                  <div className="p-5 bg-slate-50/50 flex items-center justify-between gap-3 flex-wrap">
                    <div className="text-xs text-slate-500">
                      {!canPerformRelease && (
                        <span className="text-amber-800 font-medium">
                          ملاحظة: تأكيد الصرف يتطلب دور {staffRoleLabelAr("stock_manager")}.
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      {/* Reserve Button (if canReserve) */}
                      {details.canReserve && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => reserveMutation.mutate({ orderId: details.order.id })}
                          disabled={reserveMutation.isPending}
                          className="gap-1.5 border-blue-300 text-blue-700 hover:bg-blue-50"
                        >
                          {reserveMutation.isPending ? (
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Boxes className="w-3.5 h-3.5" />
                          )}
                          <span>تحديث حجز المواد بالمخزون</span>
                        </Button>
                      )}

                      {details.order.commercialStatus === "approved" &&
                        details.order.materialState !== "released" &&
                        (isProductionManager || canPerformRelease || meQuery.data?.roles.includes("admin")) && (
                          <Button
                            size="sm"
                            variant="outline"
                            data-testid="prepare-materials-btn"
                            onClick={() => prepareMutation.mutate({ orderId: details.order.id })}
                            disabled={prepareMutation.isPending}
                            className="gap-1.5 text-xs"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${prepareMutation.isPending ? "animate-spin" : ""}`} />
                            <span>إعادة محاولة تجهيز المواد</span>
                          </Button>
                        )}

                      {/* Release Button (if canRelease) */}
                      {details.canRelease && (
                        <Button
                          size="sm"
                          onClick={() => setConfirmReleaseModal(true)}
                          disabled={!canPerformRelease || releaseMutation.isPending}
                          className="gap-1.5 bg-emerald-700 hover:bg-emerald-800 text-white font-bold px-4 shadow-sm"
                        >
                          <PackageCheck className="w-4 h-4" />
                          <span>تم تسليم المواد للفرق</span>
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* ── Confirmation Modal ──────────────────────────────────── */}
      {confirmReleaseModal && details && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-5 shadow-2xl border border-slate-200 text-right animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-start gap-3">
              <div className="p-3 bg-emerald-100 text-emerald-800 rounded-xl shrink-0">
                <PackageCheck className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  تم تسليم المواد للفرق
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  أمر التشغيل للطلب الموحد: <span className="font-mono font-bold text-slate-800">{details.order.canonicalNumber}</span>
                </p>
              </div>
            </div>

            <div className="bg-slate-50 rounded-xl p-3.5 border border-slate-200 text-xs space-y-2 text-slate-700 leading-relaxed">
              <p>
                أنت على وشك إصدار <strong>أمر صرف مواد رسمي</strong> ونقل المسؤولية الفعلية من المستودع إلى خطوط الإنتاج.
              </p>
              <ul className="list-disc list-inside space-y-1 text-slate-600 pr-1">
                <li>سيتم خصم كميات {details.snapshot?.lines.length ?? 0} مواد فعلياً من المخزون.</li>
                <li>سيتم تسجيل حركات إخراج مع رصيد ما قبل وما بعد في دفتر الأستاذ.</li>
                <li>تنتقل حالة المواد للطلب إلى «تم صرف المواد للإنتاج».</li>
              </ul>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setConfirmReleaseModal(false)}
                disabled={releaseMutation.isPending}
              >
                إلغاء
              </Button>
              <Button
                size="sm"
                className="bg-emerald-700 hover:bg-emerald-800 text-white font-bold gap-1.5"
                onClick={handleExecuteRelease}
                disabled={releaseMutation.isPending}
              >
                {releaseMutation.isPending ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>جارٍ معالجة الصرف والخصم...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>نعم، اصرف المواد الآن</span>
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
