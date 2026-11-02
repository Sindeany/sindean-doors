// ============================================================
// StaffDeliveryDesk - مكتب التسليم الفعلي للأبواب (Phase 13B)
// إدارة التسليم الكلي والجزئي للأبواب الفردية وفق وثائق المصنع
// صلاحية التنفيذ محصورة بمدير الإنتاج (production_manager)
// ============================================================
import { useState, useMemo, useEffect } from "react";
import { Link } from "wouter";
import { trpc } from "@/lib/trpc";
import {
  canPerformDelivery,
  canUseDeliveryDesk,
  deliveryDeskAccess,
  deliveryStateMeta,
  generateDeliveryIdempotencyKey,
  PROOF_TYPES,
  RECIPIENT_TYPES,
  type DeliveryState,
  type ProofOfDeliveryType,
  type RecipientType,
} from "@/lib/delivery";
import { STAFF_IDENTITY_OPEN_EVENT } from "@/lib/staffIdentity";
import StaffIdentityControl from "@/components/admin/StaffIdentityControl";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import {
  ArrowRight,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Clock,
  ShieldAlert,
  FileCheck2,
  FileText,
  Search,
  Check,
  XCircle,
  HelpCircle,
  Lock,
  Truck,
  PackageCheck,
  UserCheck,
  Phone,
  Calendar,
  Layers,
  MapPin,
  CheckSquare,
  Square,
  AlertCircle,
  User,
  ShieldCheck,
} from "lucide-react";

type QueueFilter = "all" | "ready" | "partial" | "completed" | "not_ready";

export default function StaffDeliveryDesk() {
  const utils = trpc.useUtils();

  // 1. Staff session & role validation
  const meQuery = trpc.staffAuth.me.useQuery(undefined, {
    retry: false,
    refetchOnWindowFocus: false,
  });

  const access = deliveryDeskAccess(
    meQuery.data,
    meQuery.isLoading ? "pending" : meQuery.isSuccess ? "success" : "error"
  );
  const canExecuteDelivery = canPerformDelivery(meQuery.data?.roles);

  // 2. Queue state & search
  const [filterStatus, setFilterStatus] = useState<QueueFilter>("all");
  const [searchInput, setSearchInput] = useState("");
  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(null);

  // 3. Selection & Delivery Form State
  const [selectedDoorIds, setSelectedDoorIds] = useState<number[]>([]);
  const [recipientName, setRecipientName] = useState("");
  const [recipientPhone, setRecipientPhone] = useState("");
  const [recipientType, setRecipientType] = useState<RecipientType>("customer");
  const [proofType, setProofType] = useState<ProofOfDeliveryType>("signature");
  const [proofRef, setProofRef] = useState("");
  const [notes, setNotes] = useState("");

  // 4. Confirmation Modal & Idempotency Key
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [idempotencyKeys, setIdempotencyKeys] = useState<Record<number, string>>({});

  function getKeyForOrder(orderId: number): string {
    if (idempotencyKeys[orderId]) return idempotencyKeys[orderId];
    const newKey = generateDeliveryIdempotencyKey();
    setIdempotencyKeys((prev) => ({ ...prev, [orderId]: newKey }));
    return newKey;
  }

  function resetKeyForOrder(orderId: number): string {
    const newKey = generateDeliveryIdempotencyKey();
    setIdempotencyKeys((prev) => ({ ...prev, [orderId]: newKey }));
    return newKey;
  }

  // 5. Queue query
  const queueQuery = trpc.delivery.queue.useQuery(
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
  const activeOrderId = selectedOrderId ?? (orders.length > 0 ? orders[0].orderId : null);

  // 6. Selected Order Delivery Status
  const statusQuery = trpc.delivery.getStatus.useQuery(
    { orderId: activeOrderId! },
    {
      enabled: access === "allowed" && activeOrderId != null,
      refetchInterval: 10000,
    }
  );

  const status = statusQuery.data;

  // Auto pre-fill recipient with customer details when order changes
  useEffect(() => {
    if (status) {
      setRecipientName(status.customerName || "");
      setRecipientPhone(status.customerPhone || "");
      setSelectedDoorIds([]);
      setProofRef("");
      setNotes("");
    }
  }, [status?.orderId]);

  // 7. Delivery Mutation
  const recordMutation = trpc.delivery.record.useMutation({
    onSuccess: (data) => {
      toast.success(
        `تم تسجيل عملية التسليم بنجاح (${data.delivery.deliveryType === "final" ? "تسليم نهائي" : "تسليم جزئي"}) - رقم الإشعار: ${data.delivery.deliveryNumber}`
      );
      setConfirmModalOpen(false);
      setSelectedDoorIds([]);
      setProofRef("");
      setNotes("");
      if (activeOrderId != null) {
        resetKeyForOrder(activeOrderId);
      }
      utils.delivery.getStatus.invalidate({ orderId: activeOrderId! });
      utils.delivery.queue.invalidate();
    },
    onError: (err) => {
      toast.error(err.message || "حدث خطأ أثناء تسجيل التسليم");
    },
  });

  // Handle Door Toggle
  const toggleDoor = (id: number) => {
    setSelectedDoorIds((prev) =>
      prev.includes(id) ? prev.filter((d) => d !== id) : [...prev, id]
    );
  };

  const selectAllRemaining = () => {
    if (!status?.remainingDoors) return;
    setSelectedDoorIds(status.remainingDoors.map((d) => d.id));
  };

  const clearSelection = () => {
    setSelectedDoorIds([]);
  };

  const handleOpenConfirm = () => {
    if (!canExecuteDelivery) {
      toast.error("صلاحية تسجيل التسليم محصورة بمدير الإنتاج (Production Manager)");
      return;
    }
    if (!status?.canDeliver) {
      toast.error("الطلب غير جاهز للتسليم، يرجى مراجعة أسباب عدم الأهلية");
      return;
    }
    if (selectedDoorIds.length === 0) {
      toast.error("يجب اختيار باب واحد على الأقل للتسليم");
      return;
    }
    if (!recipientName.trim()) {
      toast.error("اسم المستلم مطلوب");
      return;
    }
    if (!recipientPhone.trim()) {
      toast.error("رقم هاتف المستلم مطلوب");
      return;
    }
    setConfirmModalOpen(true);
  };

  const handleConfirmSubmit = () => {
    if (!activeOrderId) return;
    const key = getKeyForOrder(activeOrderId);

    recordMutation.mutate({
      orderId: activeOrderId,
      doorIds: selectedDoorIds,
      recipientName: recipientName.trim(),
      recipientPhone: recipientPhone.trim(),
      recipientType,
      proofOfDeliveryType: proofType,
      proofOfDeliveryRef: proofRef.trim() || null,
      notes: notes.trim() || null,
      idempotencyKey: key,
    });
  };

  // Derived Delivery Type for current selection
  const isFinalDelivery =
    status != null &&
    status.remainingDoorsCount > 0 &&
    selectedDoorIds.length === status.remainingDoorsCount;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dir-rtl" dir="rtl">
      {/* ── Top Navigation Bar ──────────────────────────────────────── */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link href="/admin/orders">
              <Button variant="ghost" size="sm" className="gap-1.5 text-slate-600 hover:text-slate-900">
                <ArrowRight className="w-4 h-4" />
                <span className="hidden sm:inline">الطلبات</span>
              </Button>
            </Link>
            <div className="h-4 w-px bg-slate-200" />
            <div className="flex items-center gap-2">
              <div className="p-2 bg-indigo-600 text-white rounded-lg shadow-sm">
                <Truck className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-base sm:text-lg font-bold text-slate-900 leading-tight">
                  مكتب التسليم الفعلي للأبواب
                </h1>
                <p className="text-xs text-slate-500">
                  توثيق التسليم الكلي والجزئي بالهويات الفردية (Door IDs)
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <StaffIdentityControl />
          </div>
        </div>
      </header>

      {/* ── Main Content Area ────────────────────────────────────────── */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {access === "loading" && (
          <div className="flex flex-col items-center justify-center py-24 text-slate-500">
            <RefreshCw className="w-8 h-8 animate-spin text-indigo-600 mb-3" />
            <p className="text-sm">جارٍ التحقق من هوية الموظف والصلاحيات...</p>
          </div>
        )}

        {access === "needs_staff_identity" && (
          <div className="max-w-xl mx-auto my-12 rounded-xl border border-amber-200 bg-amber-50 p-6 space-y-4 shadow-sm">
            <div className="flex items-center gap-3 text-amber-800">
              <ShieldAlert className="w-6 h-6 shrink-0" />
              <h2 className="text-base font-bold">تسجيل دخول موظف مطلوب</h2>
            </div>
            <p className="text-sm text-amber-900/80 leading-relaxed">
              هذه الصفحة مخصصة لكوادر المصنع برتبة <strong>مدير الإنتاج (production_manager)</strong> أو الإدارة لمتابعة التسليم الفعلي.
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
          <div className="max-w-xl mx-auto my-12 rounded-xl border border-rose-200 bg-rose-50 p-6 space-y-4 shadow-sm">
            <div className="flex items-center gap-3 text-rose-800">
              <ShieldAlert className="w-6 h-6 shrink-0" />
              <h2 className="text-base font-bold">غير مصرّح بالدخول</h2>
            </div>
            <p className="text-sm text-rose-900/80 leading-relaxed">
              هذه الصفحة مخصصة لمدير الإنتاج أو الإدارة. حسابك الحالي لا يمتلك الصلاحية الكافية.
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
            {/* Informative Banner if User is Not Production Manager */}
            {!canExecuteDelivery && (
              <div className="rounded-xl border border-blue-200 bg-blue-50/90 p-4 flex items-start gap-3 shadow-xs">
                <HelpCircle className="w-5 h-5 text-blue-700 shrink-0 mt-0.5" />
                <div className="text-xs text-blue-900 space-y-1">
                  <p className="font-bold">وضع الاستعراض والمطابقة (صلاحية الإدارة)</p>
                  <p>
                    أنت مسجل بحساب لا يحمل رتبة <strong>مدير الإنتاج (production_manager)</strong>. وفق وثائق المصنع الرسمية، يتيح لك النظام معاينة جاهزية التسليم وهويات الأبواب وسجل الدفعات، بينما ينحصر زر تأكيد التسليم في مدير الإنتاج فقط.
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
                        { id: "ready", label: "جاهز للتسليم" },
                        { id: "partial", label: "مسلّم جزئياً" },
                        { id: "completed", label: "مكتمل" },
                        { id: "not_ready", label: "غير جاهز" },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        onClick={() => setFilterStatus(tab.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                          filterStatus === tab.id
                            ? "bg-indigo-700 text-white shadow-xs"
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
                      جارٍ تحميل قائمة طلبات التسليم...
                    </div>
                  ) : orders.length === 0 ? (
                    <div className="p-8 text-center bg-white rounded-xl border border-dashed border-slate-300 text-slate-500 text-xs">
                      لا توجد طلبات بإذن صرف صادر تطابق معايير البحث المحددة.
                    </div>
                  ) : (
                    orders.map((o) => {
                      const isSelected = activeOrderId === o.orderId;
                      const meta = deliveryStateMeta(o.deliveryState);

                      return (
                        <div
                          key={o.orderId}
                          onClick={() => setSelectedOrderId(o.orderId)}
                          className={`p-3.5 rounded-xl border transition-all cursor-pointer text-xs space-y-2 ${
                            isSelected
                              ? "bg-indigo-50/70 border-indigo-500 shadow-sm ring-1 ring-indigo-500"
                              : "bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/50"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-bold text-slate-900 text-sm">
                              {o.canonicalNumber || `طلب #${o.orderId}`}
                            </span>
                            <Badge variant="outline" className={`text-[11px] px-2 py-0.5 ${meta.badgeClass}`}>
                              <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass} ml-1.5 inline-block`} />
                              {meta.labelAr}
                            </Badge>
                          </div>

                          <div className="flex items-center justify-between text-slate-600">
                            <div className="truncate font-medium">{o.customerName}</div>
                            <div className="text-[11px] text-slate-400 font-mono">{o.customerPhone}</div>
                          </div>

                          <div className="flex items-center justify-between pt-1 border-t border-slate-100 text-[11px] text-slate-500">
                            <div className="flex items-center gap-1.5">
                              <PackageCheck className="w-3.5 h-3.5 text-slate-400" />
                              <span>
                                الأبواب: <strong>{o.deliveredDoorsCount}</strong> / {o.totalDoorsCount || o.totalDoors || 0}
                              </span>
                              {o.remainingDoorsCount > 0 && (
                                <span className="text-amber-600 font-medium">({o.remainingDoorsCount} متبقٍ)</span>
                              )}
                            </div>
                            <div className="flex items-center gap-1 text-slate-400">
                              <Calendar className="w-3 h-3" />
                              <span>إذن الصرف: {new Date(o.releasedAt).toLocaleDateString("ar-SA")}</span>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* ── Right Column: Order Delivery Desk ───────────── */}
              <div className="lg:col-span-7 space-y-4">
                {!activeOrderId ? (
                  <div className="bg-white rounded-xl border border-slate-200 p-12 text-center text-slate-400">
                    <Truck className="w-12 h-12 mx-auto text-slate-300 mb-3" />
                    <p className="text-sm font-medium">يرجى اختيار طلب من القائمة لمعاينة تفاصيل التسليم الفعلي</p>
                  </div>
                ) : statusQuery.isLoading ? (
                  <div className="bg-white rounded-xl border border-slate-200 p-12 text-center text-slate-400 text-xs">
                    <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-indigo-600" />
                    جارٍ قراءة حالة الأبواب والتسليم من الخادم...
                  </div>
                ) : !status ? (
                  <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-rose-600 text-xs">
                    تعذر جلب تفاصيل تسليم الطلب.
                  </div>
                ) : (
                  <div className="space-y-4">
                    {/* Header Info Card */}
                    <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                        <div>
                          <div className="flex items-center gap-2">
                            <h2 className="text-lg font-bold text-slate-900 font-mono">
                              {status.canonicalNumber || `طلب #${status.orderId}`}
                            </h2>
                            <Badge
                              variant="outline"
                              className={`text-xs ${deliveryStateMeta(status.deliveryState).badgeClass}`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${deliveryStateMeta(status.deliveryState).dotClass} ml-1.5 inline-block`}
                              />
                              {deliveryStateMeta(status.deliveryState).labelAr}
                            </Badge>
                          </div>
                          <p className="text-xs text-slate-500 mt-1">
                            العميل: <strong className="text-slate-800">{status.customerName}</strong> ({status.customerPhone})
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          {status.commercialRelease ? (
                            <Badge variant="outline" className="bg-emerald-50 text-emerald-800 border-emerald-200 text-xs gap-1 py-1">
                              <FileCheck2 className="w-3.5 h-3.5 text-emerald-600" />
                              <span>إذن صرف معتمد (#{status.commercialRelease.id})</span>
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="bg-rose-50 text-rose-800 border-rose-200 text-xs gap-1 py-1">
                              <XCircle className="w-3.5 h-3.5 text-rose-600" />
                              <span>إذن الصرف التجاري مفقود</span>
                            </Badge>
                          )}
                        </div>
                      </div>

                      {/* Counters Row */}
                      <div className="grid grid-cols-3 gap-3 text-center">
                        <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-100">
                          <div className="text-[11px] text-slate-500">إجمالي الأبواب</div>
                          <div className="text-lg font-bold text-slate-900 font-mono">{status.totalDoorsCount}</div>
                        </div>
                        <div className="bg-emerald-50/60 p-2.5 rounded-lg border border-emerald-100">
                          <div className="text-[11px] text-emerald-700">المسلّمة سابقاً</div>
                          <div className="text-lg font-bold text-emerald-800 font-mono">{status.deliveredDoorsCount}</div>
                        </div>
                        <div className="bg-amber-50/60 p-2.5 rounded-lg border border-amber-100">
                          <div className="text-[11px] text-amber-700">المتبقية للتسليم</div>
                          <div className="text-lg font-bold text-amber-800 font-mono">{status.remainingDoorsCount}</div>
                        </div>
                      </div>
                    </div>

                    {/* Ineligibility Warning Banner */}
                    {!status.canDeliver && (
                      <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 text-xs space-y-2">
                        <div className="flex items-center gap-2 font-bold text-rose-800 text-sm">
                          <AlertTriangle className="w-4 h-4 text-rose-600" />
                          <span>الطلب غير جاهز للتسليم في الوقت الحالي</span>
                        </div>
                        <ul className="list-disc list-inside space-y-1 text-rose-900/90 pr-1">
                          {status.ineligibilityReasons.map((reason, idx) => (
                            <li key={idx}>{reason}</li>
                          ))}
                          {status.totalDoorsCount === 0 && (
                            <li>تنبيه: هذا الطلب يفتقر إلى هويات أبواب فردية في جدول order_doors (طلب قديم). لا يمكن التسليم دون تسجيل الأبواب.</li>
                          )}
                        </ul>
                      </div>
                    )}

                    {/* ── Doors Selection Desk ────────────────────────── */}
                    <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                        <div className="flex items-center gap-2">
                          <Layers className="w-4 h-4 text-indigo-600" />
                          <h3 className="font-bold text-sm text-slate-900">الأبواب الفردية بالطلب (Door IDs)</h3>
                        </div>

                        {status.remainingDoors.length > 0 && status.canDeliver && (
                          <div className="flex items-center gap-2">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={selectAllRemaining}
                              className="text-xs h-7 gap-1 text-indigo-700 border-indigo-200 hover:bg-indigo-50"
                            >
                              <CheckSquare className="w-3.5 h-3.5" />
                              تحديد كافة المتبقي ({status.remainingDoorsCount})
                            </Button>
                            {selectedDoorIds.length > 0 && (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={clearSelection}
                                className="text-xs h-7 text-slate-500 hover:text-slate-800"
                              >
                                إلغاء التحديد
                              </Button>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Doors List */}
                      {status.totalDoorsCount === 0 ? (
                        <div className="p-8 text-center border border-dashed border-amber-300 bg-amber-50/50 rounded-lg text-amber-800 text-xs">
                          لا توجد هويات أبواب مسجلة لهذا الطلب بعد في جدول order_doors.
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {/* Remaining Doors (Selectable) */}
                          {status.remainingDoors.map((door) => {
                            const isSelected = selectedDoorIds.includes(door.id);
                            const dirLabel =
                              door.direction === "right" ? "يمين" : door.direction === "left" ? "يسار" : door.direction;

                            return (
                              <div
                                key={door.id}
                                onClick={() => status.canDeliver && toggleDoor(door.id)}
                                className={`p-3 rounded-lg border text-xs flex items-center justify-between gap-3 transition-colors ${
                                  !status.canDeliver
                                    ? "bg-slate-50 border-slate-200 opacity-60 cursor-not-allowed"
                                    : isSelected
                                    ? "bg-indigo-50 border-indigo-400 shadow-xs cursor-pointer"
                                    : "bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/60 cursor-pointer"
                                }`}
                              >
                                <div className="flex items-center gap-3">
                                  {status.canDeliver ? (
                                    <div className="text-indigo-600">
                                      {isSelected ? (
                                        <CheckSquare className="w-4 h-4 text-indigo-600" />
                                      ) : (
                                        <Square className="w-4 h-4 text-slate-300" />
                                      )}
                                    </div>
                                  ) : (
                                    <Lock className="w-3.5 h-3.5 text-slate-400" />
                                  )}

                                  <div>
                                    <div className="flex items-center gap-2">
                                      <span className="font-bold text-slate-900 font-mono text-sm">
                                        باب #{door.doorNumber}
                                      </span>
                                      <span className="text-[11px] text-slate-500 font-mono bg-slate-100 px-1.5 py-0.5 rounded">
                                        {door.doorCode}
                                      </span>
                                      <span className="text-[10px] text-slate-400 font-mono">
                                        (ID: {door.id})
                                      </span>
                                    </div>
                                    <div className="text-[11px] text-slate-500 flex items-center gap-3 mt-0.5">
                                      <span>المقاس: {door.width} × {door.height} سم</span>
                                      <span>الاتجاه: {dirLabel}</span>
                                      <span>الموديل: {door.model || "WPC"}</span>
                                      {door.location && <span>الموقع: {door.location}</span>}
                                    </div>
                                  </div>
                                </div>

                                <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-200 text-[10px]">
                                  جاهز للتسليم
                                </Badge>
                              </div>
                            );
                          })}

                          {/* Previously Delivered Doors (Disabled) */}
                          {status.deliveries.flatMap((del) =>
                            del.doors.map((door) => (
                              <div
                                key={`delivered-${door.orderDoorId}`}
                                className="p-3 rounded-lg border border-slate-200 bg-slate-50 text-xs flex items-center justify-between gap-3 opacity-75"
                              >
                                <div className="flex items-center gap-3">
                                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                  <div>
                                    <div className="flex items-center gap-2">
                                      <span className="font-bold text-slate-700 font-mono text-sm">
                                        باب #{door.doorNumber}
                                      </span>
                                      <span className="text-[11px] text-slate-500 font-mono bg-slate-200/70 px-1.5 py-0.5 rounded">
                                        {door.doorCode}
                                      </span>
                                      <span className="text-[10px] text-slate-400 font-mono">
                                        (ID: {door.orderDoorId})
                                      </span>
                                    </div>
                                    <div className="text-[11px] text-slate-500 mt-0.5">
                                      سُلّم ضمن دفعة: <strong className="font-mono">{del.deliveryNumber}</strong> ({new Date(del.deliveredAt).toLocaleDateString("ar-SA")})
                                    </div>
                                  </div>
                                </div>

                                <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-300 text-[10px]">
                                  تم التسليم مسبقاً
                                </Badge>
                              </div>
                            ))
                          )}
                        </div>
                      )}

                      {/* Selection Summary Bar */}
                      {status.remainingDoorsCount > 0 && (
                        <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div>
                            الأبواب المحددة للتسليم الآن:{" "}
                            <strong className="text-indigo-700 font-mono text-sm">{selectedDoorIds.length}</strong> من{" "}
                            <strong className="font-mono">{status.remainingDoorsCount}</strong> باب متبقٍ
                          </div>
                          {selectedDoorIds.length > 0 && (
                            <Badge
                              className={
                                isFinalDelivery
                                  ? "bg-blue-600 text-white"
                                  : "bg-amber-600 text-white"
                              }
                            >
                              {isFinalDelivery ? "دفعة تسليم نهائي (Final)" : "دفعة تسليم جزئي (Partial)"}
                            </Badge>
                          )}
                        </div>
                      )}
                    </div>

                    {/* ── Recipient & Delivery Proof Form ─────────────── */}
                    {status.canDeliver && (
                      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-4">
                        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                          <UserCheck className="w-4 h-4 text-indigo-600" />
                          <h3 className="font-bold text-sm text-slate-900">بيانات المستلم وإثبات الاستلام</h3>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                          <div className="space-y-1.5">
                            <label className="font-medium text-slate-700">اسم المستلم الفعلـي *</label>
                            <Input
                              value={recipientName}
                              onChange={(e) => setRecipientName(e.target.value)}
                              placeholder="اسم الشخص المستلم للأبواب..."
                              className="text-xs"
                            />
                          </div>

                          <div className="space-y-1.5">
                            <label className="font-medium text-slate-700">رقم جوال المستلم *</label>
                            <Input
                              value={recipientPhone}
                              onChange={(e) => setRecipientPhone(e.target.value)}
                              placeholder="05xxxxxxxx"
                              className="text-xs font-mono"
                            />
                          </div>

                          <div className="space-y-1.5">
                            <label className="font-medium text-slate-700">صفة المستلم</label>
                            <select
                              value={recipientType}
                              onChange={(e) => setRecipientType(e.target.value as RecipientType)}
                              className="w-full h-9 rounded-md border border-input bg-transparent px-3 py-1 text-xs shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                            >
                              {RECIPIENT_TYPES.map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.labelAr} - {t.desc}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="space-y-1.5">
                            <label className="font-medium text-slate-700">نوع إثبات الاستلام</label>
                            <select
                              value={proofType}
                              onChange={(e) => setProofType(e.target.value as ProofOfDeliveryType)}
                              className="w-full h-9 rounded-md border border-input bg-transparent px-3 py-1 text-xs shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                            >
                              {PROOF_TYPES.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.labelAr} - {p.desc}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <div className="space-y-1.5 text-xs">
                          <label className="font-medium text-slate-700">المرجع أو رقم السند الورقي (اختياري)</label>
                          <Input
                            value={proofRef}
                            onChange={(e) => setProofRef(e.target.value)}
                            placeholder="رقم سند الاستلام الميداني، أو كود الإشعار..."
                            className="text-xs font-mono"
                          />
                          <p className="text-[11px] text-slate-500 leading-relaxed bg-slate-50 p-2 rounded border border-slate-100">
                            ملاحظة نظامية: إدخال النص المرجعي يوثق رقم السند أو الرمز الورقي فقط، ولا يعتبر دليلاً على وجود وثيقة أو توقيع محفوظ ما لم تكن هناك وثيقة ورقية أو إلكترونية فعلية.
                          </p>
                        </div>

                        <div className="space-y-1.5 text-xs">
                          <label className="font-medium text-slate-700">ملاحظات التسليم (اختياري)</label>
                          <Textarea
                            value={notes}
                            onChange={(e) => setNotes(e.target.value)}
                            placeholder="أي ملاحظات حول التحميل، حالة الأبواب، أو المستلم..."
                            className="text-xs min-h-[60px]"
                          />
                        </div>

                        {/* Submit Action */}
                        <div className="pt-2">
                          <Button
                            type="button"
                            onClick={handleOpenConfirm}
                            disabled={
                              !canExecuteDelivery ||
                              selectedDoorIds.length === 0 ||
                              !status.canDeliver ||
                              recordMutation.isPending
                            }
                            className="w-full bg-indigo-700 hover:bg-indigo-800 text-white font-bold h-11 text-sm shadow-sm gap-2"
                          >
                            {recordMutation.isPending ? (
                              <>
                                <RefreshCw className="w-4 h-4 animate-spin" />
                                جارٍ تسجيل التسليم في النظام...
                              </>
                            ) : (
                              <>
                                <Truck className="w-4 h-4" />
                                تأكيد وتسجيل تسليم ({selectedDoorIds.length}) أبواب
                              </>
                            )}
                          </Button>
                          {!canExecuteDelivery && (
                            <p className="text-[11px] text-amber-700 text-center mt-2">
                              زر التأكيد معطل: تسجيل التسليم متاح حصرياً لمدير الإنتاج (Production Manager).
                            </p>
                          )}
                        </div>
                      </div>
                    )}

                    {/* ── Past Delivery Batches History ───────────────── */}
                    {status.deliveries.length > 0 && (
                      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-3">
                        <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
                          <Calendar className="w-4 h-4 text-indigo-600" />
                          <h3 className="font-bold text-sm text-slate-900">سجل دفعات التسليم السابقة ({status.deliveries.length})</h3>
                        </div>

                        <div className="space-y-3">
                          {status.deliveries.map((del) => (
                            <div key={del.id} className="p-3 bg-slate-50 rounded-lg border border-slate-200 text-xs space-y-2">
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                  <span className="font-mono font-bold text-slate-900">{del.deliveryNumber}</span>
                                  <Badge
                                    variant="outline"
                                    className={
                                      del.deliveryType === "final"
                                        ? "bg-blue-50 text-blue-800 border-blue-200"
                                        : "bg-amber-50 text-amber-800 border-amber-200"
                                    }
                                  >
                                    {del.deliveryType === "final" ? "تسليم نهائي" : "تسليم جزئي"}
                                  </Badge>
                                </div>
                                <span className="text-[11px] text-slate-500 font-mono">
                                  {new Date(del.deliveredAt).toLocaleString("ar-SA")}
                                </span>
                              </div>

                              <div className="text-slate-600 grid grid-cols-2 gap-2 text-[11px]">
                                <div>المستلم: <strong>{del.recipientName}</strong> ({del.recipientPhone})</div>
                                <div>الصفة: {del.recipientType} | الإثبات: {del.proofOfDeliveryType}</div>
                                {del.proofOfDeliveryRef && (
                                  <div className="col-span-2 text-slate-500">المرجع: {del.proofOfDeliveryRef}</div>
                                )}
                                {del.notes && (
                                  <div className="col-span-2 text-slate-500 italic bg-white p-1.5 rounded border border-slate-100">
                                    ملاحظات: {del.notes}
                                  </div>
                                )}
                              </div>

                              <div className="pt-1.5 border-t border-slate-200/60">
                                <div className="text-[11px] text-slate-500 mb-1">الأبواب المسلمة ({del.doors.length}):</div>
                                <div className="flex flex-wrap gap-1">
                                  {del.doors.map((d) => (
                                    <span
                                      key={d.orderDoorId}
                                      className="bg-white border border-slate-200 px-2 py-0.5 rounded text-[10px] font-mono"
                                    >
                                      باب #{d.doorNumber} ({d.doorCode})
                                    </span>
                                  ))}
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </main>

      {/* ── Confirmation Modal ──────────────────────────────────────── */}
      {confirmModalOpen && status && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl space-y-4 text-xs">
            <div className="flex items-center gap-3 border-b border-slate-100 pb-3">
              <div className="p-2 bg-indigo-100 text-indigo-700 rounded-lg">
                <Truck className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 text-base">تأكيد عملية التسليم الفعلي</h3>
                <p className="text-slate-500 text-xs">مراجعة بيانات التسليم قبل الاعتماد النهائي</p>
              </div>
            </div>

            <div className="space-y-2.5 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
              <div className="flex justify-between">
                <span className="text-slate-500">رقم الطلب:</span>
                <span className="font-mono font-bold text-slate-900">{status.canonicalNumber}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">العميل:</span>
                <span className="font-bold text-slate-900">{status.customerName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">نوع التسليم:</span>
                <span className="font-bold text-indigo-700">
                  {isFinalDelivery ? "تسليم نهائي (Final Delivery)" : "تسليم جزئي (Partial Delivery)"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">الأبواب المحددة:</span>
                <span className="font-bold font-mono text-slate-900">{selectedDoorIds.length} باب</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">المستلم:</span>
                <span className="font-medium text-slate-800">{recipientName} ({recipientPhone})</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">طريقة الإثبات:</span>
                <span className="font-medium text-slate-800">{proofType}</span>
              </div>
              {proofRef && (
                <div className="flex justify-between">
                  <span className="text-slate-500">رقم المرجع:</span>
                  <span className="font-mono text-slate-800">{proofRef}</span>
                </div>
              )}
            </div>

            <div className="p-3 bg-amber-50 rounded-lg border border-amber-200 text-amber-800 text-[11px] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
              <span>
                سيتم قفل وتسجيل تسليم هذه الأبواب علائقياً في قاعدة البيانات ولا يمكن تسليمها مرة أخرى. سيتم إنشاء رقم تسليم فريد وتوثيق سجل تدقيق غير قابل للتعديل.
              </span>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setConfirmModalOpen(false)}
                disabled={recordMutation.isPending}
                className="text-xs"
              >
                إلغاء ومراجعة
              </Button>
              <Button
                type="button"
                onClick={handleConfirmSubmit}
                disabled={recordMutation.isPending}
                className="bg-indigo-700 hover:bg-indigo-800 text-white font-bold text-xs gap-1.5"
              >
                {recordMutation.isPending ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    جارٍ الحفظ...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    تأكيد وتسجيل التسليم الآن
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
