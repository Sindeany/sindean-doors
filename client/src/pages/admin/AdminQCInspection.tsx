// ============================================================
// AdminQCInspection - مكتب فحص الجودة الشامل والنهائي (QC Desk)
// سنديان للأبواب - اعتماد جودة الإنتاج وتوثيق العيوب وإعادة العمل
// ============================================================
import { useState, useMemo } from "react";
import { Link } from "wouter";
import StaffIdentityControl from "@/components/admin/StaffIdentityControl";
import { STAFF_IDENTITY_OPEN_EVENT } from "@/lib/staffIdentity";
import { staffRoleLabelAr } from "@/lib/staffRoles";
import { motion, AnimatePresence } from "framer-motion";
import {
  ShieldCheck,
  Eye,
  CheckSquare,
  AlertTriangle,
  CheckCircle2,
  X,
  Camera,
  Search,
  Clock,
  Package,
  Hash,
  User,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  BarChart3,
  Sliders,
  Calendar,
  AlertCircle,
  Phone,
  DoorOpen,
  Layers,
  History,
  FileCheck2,
  FileX2,
  Tag,
  ShieldAlert,
  Wrench,
  Plus,
  Trash2,
  Check,
  RotateCcw,
  Ban,
  Scissors,
  Cpu,
  Frame,
  ArrowRight,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";

// ─── أنواع البيانات ───────────────────────────────────────────
type QCType = "incoming" | "final" | "po_matching";
type QCResult = "pass" | "fail" | "pending";
type QCQueueStatus = "all" | "pending" | "failed" | "passed" | "not_ready";

const DEFECT_TAGS = [
  "خدش في فيلم التلبيس",
  "مقاس العرض/الارتفاع غير مطابق",
  "خلل في تخريم مقعد القفل",
  "خلل في شريط الحواف (ABS)",
  "عدم استقامة أو فراغ في الحلق",
  "اتجاه الفتح مخالف للمواصفات",
  "عيب بصري أو شرخ في الدرفة",
  "فراغ في ربر الإحكام (Rubber)",
];

export default function AdminQCInspection() {
  const utils = trpc.useUtils();
  const [activeTab, setActiveTab] = useState<"final_desk" | "all_logs">("final_desk");
  const [statusFilter, setStatusFilter] = useState<QCQueueStatus>("all");
  const [search, setSearch] = useState("");
  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(null);

  // 1. Staff session to enforce inspector permissions
  const meQuery = trpc.staffAuth.me.useQuery(undefined, {
    retry: false,
    refetchOnWindowFocus: false,
  });
  const staff = meQuery.data;
  const isProductionManager = Boolean(staff?.roles.includes("production_manager"));
  const canInspect = isProductionManager;
  const canAccess = Boolean(
    staff?.roles.includes("production_manager") ||
    staff?.roles.includes("admin") ||
    staff?.roles.includes("packing")
  );

  // 2. Final QC Desk Queue
  const queueQuery = trpc.qc.deskQueue.useQuery(
    { status: statusFilter, search: search.trim() },
    { refetchInterval: false }
  );

  const workOrders = queueQuery.data?.queue ?? [];

  // Default selection
  const activeOrder = useMemo(() => {
    if (selectedOrderId) {
      const found = workOrders.find((w) => w.id === selectedOrderId);
      if (found) return found;
    }
    return workOrders[0] ?? null;
  }, [workOrders, selectedOrderId]);

  // 3. Inspections for selected order
  const orderInspectionsQuery = trpc.qc.orderInspections.useQuery(
    { workOrderId: activeOrder?.id ?? 0 },
    { enabled: Boolean(activeOrder?.id) }
  );

  // 3b. Order doors for selected order's commercial order
  const orderDoorsQuery = trpc.orderDoors.listByOrderId.useQuery(
    { orderId: activeOrder?.orderId ?? 0 },
    { enabled: Boolean(activeOrder?.orderId) }
  );
  const orderDoors = orderDoorsQuery.data?.doors ?? [];

  // 3c. Rework tickets for selected work order
  const reworkTicketsQuery = trpc.rework.listByWorkOrder.useQuery(
    { workOrderId: activeOrder?.id ?? 0 },
    { enabled: Boolean(activeOrder?.id) }
  );
  const reworkTickets = reworkTicketsQuery.data ?? [];

  // 3d. Summary of rework tickets for selected work order
  const reworkSummaryQuery = trpc.rework.getSummary.useQuery(
    { workOrderId: activeOrder?.id ?? 0 },
    { enabled: Boolean(activeOrder?.id) }
  );
  const reworkSummary = reworkSummaryQuery.data;

  // 4. Checklist state for active inspection
  const [checkItems, setCheckItems] = useState<Record<string, boolean | null>>({
    dimensions: null,
    color: null,
    direction: null,
    lockPosition: null,
    defects: null,
    functional: null,
  });
  const [selectedIssues, setSelectedIssues] = useState<string[]>([]);
  const [customIssue, setCustomIssue] = useState("");
  const [notes, setNotes] = useState("");

  // 4b. Rework Defect Items state (for structured Rework tickets)
  type DefectItem = {
    id: string;
    responsibleTeam: "laminating" | "cutting" | "auto_line" | "frame_architrave" | "packing";
    defectType: string;
    defectDescription: string;
    orderDoorId: number | null;
  };

  const [defects, setDefects] = useState<DefectItem[]>([]);
  const [cancelModalTicket, setCancelModalTicket] = useState<{ id: number; ticketNumber: string } | null>(null);
  const [cancelReason, setCancelReason] = useState("");

  const addDefect = () => {
    setDefects((prev) => [
      ...prev,
      {
        id: `def-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        responsibleTeam: "laminating",
        defectType: DEFECT_TAGS[0],
        defectDescription: "",
        orderDoorId: null,
      },
    ]);
  };

  const removeDefect = (id: string) => {
    setDefects((prev) => prev.filter((d) => d.id !== id));
  };

  const updateDefect = (id: string, updates: Partial<DefectItem>) => {
    setDefects((prev) => prev.map((d) => (d.id === id ? { ...d, ...updates } : d)));
  };

  const finalChecklist = [
    { key: "dimensions", label: "المقاسات مطابقة لفتحات العميل (صافي الأبعاد)" },
    { key: "color", label: "اللون والفيلم سليم وخالٍ من الخدوش أو التموج" },
    { key: "direction", label: "اتجاه فتح الأبواب مطابق لجدول الأبواب (يمين/يسار)" },
    { key: "lockPosition", label: "أماكن وتفريز الكوالين والمفصلات دقيقة" },
    { key: "defects", label: "خلو الدرف والحلوق والبرور من الشروخ والعيوب البصرية" },
    { key: "functional", label: "الحركة الميكانيكية وإحكام الربر والتجميع سليم" },
  ];

  const allPassed = finalChecklist.every((c) => checkItems[c.key] === true);
  const anyFailed = finalChecklist.some((c) => checkItems[c.key] === false);

  // 5. Inspection submission mutation
  const recordInspectionMutation = trpc.qc.recordFinalInspection.useMutation({
    onSuccess: (data) => {
      toast.success(
        data.result === "pass"
          ? data.verifiedTicketsCount && data.verifiedTicketsCount > 0
            ? `✅ تم اعتماد اجتياز الجودة واعتماد اكتمال ${data.verifiedTicketsCount} تذكرة إصلاح بنجاح`
            : "✅ تم اعتماد اجتياز الجودة بنجاح"
          : data.createdTicketsCount && data.createdTicketsCount > 0
          ? `⚠️ تم تسجيل عدم اجتياز الجودة وإنشاء ${data.createdTicketsCount} تذكرة إعادة عمل وإسنادها للفرق`
          : "⚠️ تم تسجيل عدم اجتياز الجودة وإحالة الطلب لإعادة العمل"
      );
      // Reset checklist inputs
      setCheckItems({
        dimensions: null,
        color: null,
        direction: null,
        lockPosition: null,
        defects: null,
        functional: null,
      });
      setSelectedIssues([]);
      setCustomIssue("");
      setNotes("");
      setDefects([]);
      utils.qc.deskQueue.invalidate();
      utils.qc.orderInspections.invalidate();
      utils.rework.listByWorkOrder.invalidate();
      utils.rework.getSummary.invalidate();
    },
    onError: (err: any) => {
      toast.error(err.message || "فشل تسجيل نتيجة الفحص");
    },
  });

  const cancelTicketMutation = trpc.rework.cancelTicket.useMutation({
    onSuccess: () => {
      toast.success("تم إلغاء تذكرة إعادة العمل بنجاح");
      setCancelModalTicket(null);
      setCancelReason("");
      utils.rework.listByWorkOrder.invalidate();
      utils.rework.getSummary.invalidate();
      utils.qc.deskQueue.invalidate();
    },
    onError: (err: any) => {
      toast.error(err.message || "تعذر إلغاء التذكرة");
    },
  });

  const handleRecord = (result: "pass" | "fail") => {
    if (!activeOrder) return;
    if (!canInspect) {
      toast.error(`صلاحية اعتماد أو رفض الجودة محصورة حصرياً ب${staffRoleLabelAr("production_manager")}`);
      return;
    }

    if (result === "fail") {
      if (defects.length === 0) {
        addDefect();
        toast.info("يرجى تحديد تفاصيل العيب وتعيين الفريق المسؤول في قسم Rework أدناه");
        return;
      }

      for (const d of defects) {
        if (!d.defectDescription.trim()) {
          toast.error("يجب إدخال وصف الخلل وتوجيه الإصلاح لكل عيب مسجل");
          return;
        }
      }

      recordInspectionMutation.mutate({
        workOrderId: activeOrder.id,
        result: "fail",
        checkItems,
        issues: selectedIssues,
        notes: notes.trim() || undefined,
        defects: defects.map((d) => ({
          responsibleTeam: d.responsibleTeam,
          defectType: d.defectType.trim(),
          defectDescription: d.defectDescription.trim(),
          orderDoorId: d.orderDoorId ?? undefined,
        })),
      });
      return;
    }

    // result === "pass"
    if (reworkSummary && !reworkSummary.isCleanForQcPass) {
      if (reworkSummary.assigned + reworkSummary.inProgress > 0) {
        toast.error(
          `لا يمكن اعتماد اجتياز الجودة: توجد ${reworkSummary.assigned + reworkSummary.inProgress} تذكرة إعادة عمل لم تكتمل بعد من فرق الإنتاج`
        );
      } else if (reworkSummary.cancelled > 0) {
        toast.error(
          `لا يمكن اعتماد اجتياز الجودة: توجد ${reworkSummary.cancelled} تذكرة إعادة عمل ملغاة غير محسومة؛ لا يُسمح بتجاوز العيوب الملغاة دون مسار تسوية فنية رسمي وموثق`
        );
      }
      return;
    }

    recordInspectionMutation.mutate({
      workOrderId: activeOrder.id,
      result: "pass",
      checkItems,
      issues: [],
      notes: notes.trim() || undefined,
      defects: [],
    });
  };

  const toggleIssueTag = (tag: string) => {
    setSelectedIssues((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const addCustomIssue = () => {
    if (!customIssue.trim()) return;
    if (!selectedIssues.includes(customIssue.trim())) {
      setSelectedIssues((prev) => [...prev, customIssue.trim()]);
    }
    setCustomIssue("");
  };

  // 6. Legacy general inspections log
  const { data: dbRows = [] } = trpc.qc.list.useQuery(undefined, {
    enabled: activeTab === "all_logs",
  });

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dir-rtl" dir="rtl">
      {/* ── Top Header ────────────────────────────────────────── */}
      <header className="border-b border-slate-200 bg-white sticky top-0 z-30 shadow-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link href="/admin/work-orders">
              <Button variant="ghost" size="sm" className="gap-1.5 text-slate-600 hover:text-slate-900">
                <ArrowRight className="w-4 h-4" />
                <span className="hidden sm:inline">أوامر التشغيل</span>
              </Button>
            </Link>
            <div className="h-5 w-px bg-slate-200" />
            <div className="flex items-center gap-2.5">
              <div className="p-2 bg-purple-50 text-purple-700 rounded-lg">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-base font-bold text-slate-900 leading-tight">
                  مكتب الفحص النهائي وضبط الجودة (Final QC Desk)
                </h1>
                <p className="text-xs text-slate-500">
                  فحص الدرف والحلوق والبرور المجمعة واعتماد المطابقة للمواصفات أو إحالتها لإعادة العمل
                </p>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                queueQuery.refetch();
                if (activeTab === "all_logs") utils.qc.list.invalidate();
              }}
              disabled={queueQuery.isFetching}
              className="gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${queueQuery.isFetching ? "animate-spin" : ""}`} />
              <span className="hidden sm:inline">تحديث</span>
            </Button>
            <StaffIdentityControl />
          </div>
        </div>
      </header>

      {/* ── Main Body ─────────────────────────────────────────── */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* Access Checks */}
        {meQuery.isLoading && (
          <div className="flex items-center justify-center py-24 text-slate-400 gap-2">
            <RefreshCw className="w-5 h-5 animate-spin text-purple-600" />
            <span className="text-sm">جارٍ فحص صلاحيات موظف الجودة...</span>
          </div>
        )}

        {!meQuery.isLoading && !staff && (
          <div className="max-w-xl mx-auto my-12 rounded-xl border border-amber-200 bg-amber-50 p-6 space-y-4">
            <div className="flex items-center gap-3 text-amber-800">
              <ShieldAlert className="w-6 h-6 shrink-0" />
              <h2 className="text-base font-bold">يلزم تسجيل هوية الموظف</h2>
            </div>
            <p className="text-sm text-amber-900/80 leading-relaxed">
              هذه الشاشة مخصصة لمدير الإنتاج لمتابعة واعتماد الفحص النهائي. يرجى تسجيل بطاقة الهوية أولاً.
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

        {!meQuery.isLoading && staff && !canAccess && (
          <div className="max-w-xl mx-auto my-12 rounded-xl border border-rose-200 bg-rose-50 p-6 space-y-4">
            <div className="flex items-center gap-3 text-rose-800">
              <ShieldAlert className="w-6 h-6 shrink-0" />
              <h2 className="text-base font-bold">غير مصرّح بالدخول</h2>
            </div>
            <p className="text-sm text-rose-900/80 leading-relaxed">
              هذه الصفحة مخصصة لمدير الإنتاج أو الإدارة لمتابعة الفحص النهائي. حسابك الحالي لا يمتلك الصلاحية الكافية.
            </p>
            <Link href="/admin/work-orders">
              <Button variant="outline" className="border-rose-300 text-rose-800 hover:bg-rose-100">
                العودة إلى أوامر التشغيل
              </Button>
            </Link>
          </div>
        )}

        {!meQuery.isLoading && staff && canAccess && (
          <>
            {/* Non-PM Informative Banner */}
            {!canInspect && (
              <div className="rounded-xl border border-blue-200 bg-blue-50/90 p-4 flex items-start gap-3 shadow-xs">
                <AlertCircle className="w-5 h-5 text-blue-700 shrink-0 mt-0.5" />
                <div className="text-xs text-blue-900 space-y-1">
                  <p className="font-bold">وضع الاستعراض والمطابقة (صلاحية المشاهدة)</p>
                  <p>
                    أنت مسجل بحساب لا يحمل رتبة <strong>{staffRoleLabelAr("production_manager")}</strong>. وفق وثائق المصنع الرسمية، يتيح لك النظام معاينة طابور الفحص النهائي وسجل الفحوصات وتذاكر الإصلاح، بينما تنحصر صلاحية اعتماد أو رفض الجودة رسمياً في {staffRoleLabelAr("production_manager")} فقط.
                  </p>
                </div>
              </div>
            )}

        {/* ── Navigation Tabs ──────────────────────────────────── */}
        <div className="flex items-center gap-2 border-b border-slate-200">
          <button
            onClick={() => setActiveTab("final_desk")}
            className={`pb-3 px-4 text-sm font-bold border-b-2 flex items-center gap-2 transition-colors ${
              activeTab === "final_desk"
                ? "border-purple-600 text-purple-700"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            <Eye className="w-4 h-4" />
            <span>لوحة الفحص النهائي لأوامر التشغيل</span>
            <Badge variant="secondary" className="mr-1 text-[11px] bg-purple-50 text-purple-700">
              {workOrders.length}
            </Badge>
          </button>

          <button
            onClick={() => setActiveTab("all_logs")}
            className={`pb-3 px-4 text-sm font-bold border-b-2 flex items-center gap-2 transition-colors ${
              activeTab === "all_logs"
                ? "border-purple-600 text-purple-700"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            <History className="w-4 h-4" />
            <span>سجل كافة الفحوصات السابقة</span>
          </button>
        </div>

        {/* ── Tab 1: Final QC Desk ─────────────────────────────── */}
        {activeTab === "final_desk" && (
          <div className="space-y-4">
            {/* Regulatory Separation Banner */}
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-start gap-3">
              <ShieldAlert className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
              <div className="text-xs text-amber-900 leading-relaxed">
                <strong className="font-bold text-amber-950 block text-sm mb-0.5">
                  قاعدة الاعتماد الرقابية:
                </strong>
                اكتمال مراحل التصنيع في أرضية المصنع أو وصول نسبة الإنجاز إلى 100% لا يمنح الطلب موافقة الجودة أو إذناً بالتسليم التجاري. اجتياز الجودة يتطلب فحصاً فعلياً واعتماداً صريحاً مسجلاً من قِبل مدير الإنتاج.
              </div>
            </div>

            {/* Filter & Search Bar */}
            <div className="bg-white p-3 rounded-2xl border border-slate-200 shadow-2xs flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1.5 overflow-x-auto py-1">
                <span className="text-xs font-bold text-slate-500 ml-2">الحالة:</span>
                {(
                  [
                    { id: "all", label: "الكل" },
                    { id: "pending", label: "بانتظار الفحص" },
                    { id: "failed", label: "مرفوض / إعادة عمل" },
                    { id: "passed", label: "مجتاز للجودة" },
                    { id: "not_ready", label: "قيد التصنيع" },
                  ] as const
                ).map((s) => (
                  <Button
                    key={s.id}
                    variant={statusFilter === s.id ? "default" : "outline"}
                    size="sm"
                    onClick={() => setStatusFilter(s.id)}
                    className={`text-xs font-bold h-8 rounded-lg ${
                      statusFilter === s.id
                        ? "bg-purple-700 hover:bg-purple-800 text-white"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {s.label}
                  </Button>
                ))}
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 absolute right-3 top-2.5 text-slate-400" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="بحث برقم الأمر أو العميل..."
                  className="pr-8 text-xs h-8 rounded-lg"
                />
              </div>
            </div>

            {/* Master-Detail Layout */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Right Column: Work Orders Queue */}
              <div className="lg:col-span-5 space-y-3">
                <div className="flex items-center justify-between text-xs font-bold text-slate-600 px-1">
                  <span>طابور أوامر التشغيل ({workOrders.length})</span>
                  {queueQuery.isFetching && <RefreshCw className="w-3.5 h-3.5 animate-spin text-purple-600" />}
                </div>

                {workOrders.length === 0 ? (
                  <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-slate-400">
                    <CheckSquare className="w-8 h-8 mx-auto mb-2 text-slate-300" />
                    <p className="text-sm font-bold">لا توجد أوامر مطابقة لشرط الفلتر</p>
                  </div>
                ) : (
                  <div className="space-y-2.5 max-h-[750px] overflow-y-auto pl-1">
                    {workOrders.map((wo) => {
                      const isSelected = activeOrder?.id === wo.id;
                      return (
                        <div
                          key={wo.id}
                          onClick={() => setSelectedOrderId(wo.id)}
                          className={`p-4 rounded-2xl border transition-all cursor-pointer text-right space-y-2 ${
                            isSelected
                              ? "bg-purple-50/60 border-purple-300 shadow-xs ring-1 ring-purple-300"
                              : "bg-white border-slate-200 hover:border-slate-300 shadow-2xs"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-sm font-black text-slate-900">{wo.woNumber}</span>
                            <Badge
                              className={`text-[10px] font-bold ${
                                wo.qcStatus === "passed"
                                  ? "bg-emerald-600 text-white"
                                  : wo.qcStatus === "failed"
                                  ? "bg-red-600 text-white"
                                  : wo.qcStatus === "pending"
                                  ? "bg-amber-500 text-white"
                                  : "bg-slate-200 text-slate-700"
                              }`}
                            >
                              {wo.qcStatus === "passed"
                                ? "مجتاز للجودة"
                                : wo.qcStatus === "failed"
                                ? "مرفوض / إعادة عمل"
                                : wo.qcStatus === "pending"
                                ? "بانتظار الفحص"
                                : "قيد التصنيع"}
                            </Badge>
                          </div>

                          <div className="text-xs text-slate-600 flex items-center justify-between">
                            <span className="font-bold text-slate-800">{wo.distributorName}</span>
                            <span>{wo.totalDoors} باب</span>
                          </div>

                          <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1 border-t border-slate-100">
                            <span>رقم الطلب: {wo.poNumber}</span>
                            <span>تقدم: {wo.progressPercent}%</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Left Column: Detail & Inspection Form */}
              <div className="lg:col-span-7 space-y-4">
                {!activeOrder ? (
                  <div className="bg-white border border-slate-200 rounded-3xl p-12 text-center text-slate-400">
                    <p className="text-sm font-bold">اختر أمر تشغيل من الطابور لعرض تفاصيله وفحصه</p>
                  </div>
                ) : (
                  <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm space-y-6">
                    {/* Active Order Card Header */}
                    <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-100">
                      <div>
                        <div className="flex items-center gap-2">
                          <h2 className="text-xl font-black text-slate-900 font-mono">{activeOrder.woNumber}</h2>
                          {activeOrder.priority === "urgent" && (
                            <Badge className="bg-red-600 text-white text-[10px] font-bold">عاجل</Badge>
                          )}
                          {activeOrder.priority === "vip" && (
                            <Badge className="bg-amber-600 text-white text-[10px] font-bold">VIP</Badge>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 mt-1">
                          العميل: <strong className="text-slate-800">{activeOrder.distributorName}</strong> | رقم الطلب:{" "}
                          <strong className="text-slate-800">{activeOrder.poNumber}</strong>
                        </p>
                      </div>

                      <div className="text-left">
                        <Badge
                          className={`text-xs font-bold px-3 py-1 ${
                            activeOrder.qcStatus === "passed"
                              ? "bg-emerald-600 text-white"
                              : activeOrder.qcStatus === "failed"
                              ? "bg-red-600 text-white"
                              : activeOrder.qcStatus === "pending"
                              ? "bg-amber-500 text-white"
                              : "bg-slate-200 text-slate-700"
                          }`}
                        >
                          {activeOrder.qcStatus === "passed"
                            ? "مجتاز للجودة (QC Passed)"
                            : activeOrder.qcStatus === "failed"
                            ? "مرفوض / يلزم إعادة عمل"
                            : activeOrder.qcStatus === "pending"
                            ? "بانتظار الفحص النهائي"
                            : "قيد التصنيع (غير جاهز)"}
                        </Badge>
                        <div className="text-[10px] text-slate-400 mt-1 text-right">
                          عدد الفحوصات السابقة: {activeOrder.inspectionCount}
                        </div>
                      </div>
                    </div>

                    {/* Linked Commercial Order Details */}
                    {activeOrder.commercialOrder && (
                      <div className="bg-blue-50/50 border border-blue-100 rounded-2xl p-3.5 space-y-1.5 text-xs">
                        <div className="font-bold text-blue-900 flex items-center gap-1.5">
                          <DoorOpen className="w-4 h-4 text-blue-700" />
                          <span>الطلب التجاري المرتبط (رقم #{activeOrder.commercialOrder.id})</span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-slate-600 pt-1">
                          <div>اسم العميل النهائي: <strong className="text-slate-800">{activeOrder.commercialOrder.customerName}</strong></div>
                          <div>هاتف العميل: <strong className="text-slate-800">{activeOrder.commercialOrder.customerPhone}</strong></div>
                          <div className="col-span-2">الموديل الأساسي: <strong className="text-slate-800">{activeOrder.commercialOrder.productName}</strong></div>
                        </div>
                      </div>
                    )}

                    {/* Door Specifications Table */}
                    <div className="space-y-2">
                      <div className="text-xs font-bold text-slate-700 flex items-center justify-between">
                        <span>مواصفات الأبواب ({activeOrder.totalDoors} باب)</span>
                        <span className="text-[11px] text-slate-500">حالة أمر التشغيل: {activeOrder.workOrderStatus}</span>
                      </div>

                      {activeOrder.doors.length === 0 ? (
                        <p className="text-xs text-slate-400 italic">لا توجد تفاصيل درف مسجلة في أمر التشغيل</p>
                      ) : (
                        <div className="border border-slate-200 rounded-xl overflow-hidden text-xs">
                          <table className="w-full text-right divide-y divide-slate-200">
                            <thead className="bg-slate-50 font-bold text-slate-600">
                              <tr>
                                <th className="p-2.5">الكود</th>
                                <th className="p-2.5">الكمية</th>
                                <th className="p-2.5">المقاس (عرض × ارتفاع سم)</th>
                                <th className="p-2.5">لون الدرفة</th>
                                <th className="p-2.5">نوع الحلق واللون</th>
                                <th className="p-2.5">الاتجاه</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 bg-white">
                              {activeOrder.doors.map((door: any, idx: number) => (
                                <tr key={idx} className="hover:bg-slate-50/50">
                                  <td className="p-2.5 font-mono font-bold">{door.doorCode || `D-${idx + 1}`}</td>
                                  <td className="p-2.5">{door.quantity ?? 1}</td>
                                  <td className="p-2.5 font-mono font-bold text-purple-700">
                                    {door.width || 90} × {door.height || 215}
                                  </td>
                                  <td className="p-2.5">{door.doorColor || "حسب العقد"}</td>
                                  <td className="p-2.5">{door.frameType || "WPC"} ({door.frameColor || "مطابق"})</td>
                                  <td className="p-2.5 font-bold">
                                    {door.direction === "right" ? "يمين (R)" : door.direction === "left" ? "يسار (L)" : "محدد"}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>

                    {/* Inspection History Log for Selected Order */}
                    <div className="space-y-2 pt-2 border-t border-slate-100">
                      <div className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                        <History className="w-3.5 h-3.5 text-slate-500" />
                        <span>سجل الفحوصات والقرارات السابقة لهذا الأمر</span>
                      </div>

                      {orderInspectionsQuery.isLoading ? (
                        <p className="text-xs text-slate-400">جارٍ تحميل السجل...</p>
                      ) : (orderInspectionsQuery.data?.inspections.length ?? 0) === 0 ? (
                        <p className="text-xs text-slate-400 italic bg-slate-50 p-3 rounded-xl border border-slate-100">
                          لم يتم تسجيل أي فحص جودة سابق لهذا الأمر حتى الآن.
                        </p>
                      ) : (
                        <div className="space-y-2 max-h-48 overflow-y-auto">
                          {orderInspectionsQuery.data?.inspections.map((insp) => (
                            <div
                              key={insp.id}
                              className={`p-3 rounded-xl border text-xs space-y-1.5 ${
                                insp.result === "pass"
                                  ? "bg-emerald-50/50 border-emerald-200"
                                  : "bg-red-50/50 border-red-200"
                              }`}
                            >
                              <div className="flex items-center justify-between font-bold">
                                <span className={insp.result === "pass" ? "text-emerald-800" : "text-red-800"}>
                                  {insp.result === "pass" ? "✅ اجتياز الجودة (Passed)" : "❌ عدم اجتياز الجودة (Failed / Rework)"}
                                </span>
                                <span className="text-[11px] text-slate-500">
                                  {new Date(insp.inspectedAt).toLocaleString("ar-SA")}
                                </span>
                              </div>

                              <div className="text-[11px] text-slate-600">
                                القائم بالفحص: <strong>{insp.inspector}</strong>
                              </div>

                              {insp.issues.length > 0 && (
                                <div className="text-[11px] text-red-700 bg-red-100/60 p-2 rounded-lg">
                                  <strong>أسباب الرفض:</strong> {insp.issues.join(" · ")}
                                </div>
                              )}

                              {insp.notes && (
                                <div className="text-[11px] text-slate-600 italic">
                                  ملاحظات: {insp.notes}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Rework Tickets Section for Selected Order */}
                    <div className="space-y-3 pt-2 border-t border-slate-100">
                      <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                        <div className="flex items-center gap-1.5">
                          <Wrench className="w-3.5 h-3.5 text-amber-600" />
                          <span>تذاكر إعادة العمل والإصلاح (Rework Desk)</span>
                        </div>
                        {reworkSummary && reworkSummary.totalTickets > 0 && (
                          <div className="flex items-center gap-1.5 text-[11px]">
                            {reworkSummary.assigned > 0 && (
                              <Badge className="bg-amber-100 text-amber-800 border-amber-300">
                                {reworkSummary.assigned} بانتظار البدء
                              </Badge>
                            )}
                            {reworkSummary.inProgress > 0 && (
                              <Badge className="bg-blue-100 text-blue-800 border-blue-300">
                                {reworkSummary.inProgress} قيد الإصلاح
                              </Badge>
                            )}
                            {reworkSummary.completed > 0 && (
                              <Badge className="bg-purple-100 text-purple-800 border-purple-300">
                                {reworkSummary.completed} بانتظار الفحص
                              </Badge>
                            )}
                            {reworkSummary.verified > 0 && (
                              <Badge className="bg-emerald-100 text-emerald-800 border-emerald-300">
                                {reworkSummary.verified} معتمدة
                              </Badge>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Operational Blockers / Readiness Banners */}
                      {reworkSummary && !reworkSummary.isCleanForQcPass && (
                        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900 flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                          <div>
                            <strong className="font-bold block">حاجز جودة نشط:</strong>
                            توجد {reworkSummary.assigned + reworkSummary.inProgress} تذكرة إعادة عمل قيد التعيين أو التنفيذ لدى فرق المصنع. لا يمكن اعتماد اجتياز الجودة أو فتح إذن الصرف التجاري حتى تكتمل جميع الإصلاحات.
                          </div>
                        </div>
                      )}

                      {reworkSummary && reworkSummary.totalTickets > 0 && reworkSummary.isCleanForQcPass && reworkSummary.completed > 0 && (
                        <div className="bg-purple-50 border border-purple-200 rounded-xl p-3 text-xs text-purple-900 flex items-start gap-2">
                          <CheckCircle2 className="w-4 h-4 text-purple-600 shrink-0 mt-0.5" />
                          <div>
                            <strong className="font-bold block">جاهز لإعادة الفحص والاعتماد:</strong>
                            تم إنهاء جميع مهام الإصلاح من قِبل فرق الإنتاج ({reworkSummary.completed} تذكرة مكتملة). يرجى إجراء الفحص واعتماد اجتياز الجودة لتوثيق التحقق وفتح الصرف التجاري.
                          </div>
                        </div>
                      )}

                      {reworkTicketsQuery.isLoading ? (
                        <p className="text-xs text-slate-400">جارٍ تحميل تذاكر الإصلاح...</p>
                      ) : reworkTickets.length === 0 ? (
                        <p className="text-xs text-slate-400 italic bg-slate-50 p-3 rounded-xl border border-slate-100">
                          لا توجد أي تذاكر إعادة عمل مسجلة لهذا الأمر حالياً.
                        </p>
                      ) : (
                        <div className="space-y-2.5 max-h-60 overflow-y-auto">
                          {reworkTickets.map((ticket: any) => {
                            const isAssigned = ticket.status === "assigned";
                            const isInProgress = ticket.status === "in_progress";
                            const isCompleted = ticket.status === "completed";
                            const isVerified = ticket.status === "verified";
                            const isCancelled = ticket.status === "cancelled";

                            return (
                              <div
                                key={ticket.id}
                                className={`p-3 rounded-xl border text-xs space-y-2 transition-all ${
                                  isVerified
                                    ? "bg-emerald-50/50 border-emerald-200"
                                    : isCompleted
                                    ? "bg-purple-50/50 border-purple-200"
                                    : isInProgress
                                    ? "bg-blue-50/50 border-blue-200"
                                    : isCancelled
                                    ? "bg-slate-50 border-slate-200 opacity-60"
                                    : "bg-amber-50/50 border-amber-200"
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2">
                                    <span className="font-mono font-bold text-slate-900">{ticket.ticketNumber}</span>
                                    <Badge
                                      className={`text-[10px] font-bold ${
                                        isVerified
                                          ? "bg-emerald-600 text-white"
                                          : isCompleted
                                          ? "bg-purple-600 text-white"
                                          : isInProgress
                                          ? "bg-blue-600 text-white"
                                          : isCancelled
                                          ? "bg-slate-500 text-white"
                                          : "bg-amber-600 text-white"
                                      }`}
                                    >
                                      {isVerified
                                        ? "معتمدة ومتحققة ✓"
                                        : isCompleted
                                        ? "مكتملة — بانتظار الفحص"
                                        : isInProgress
                                        ? "قيد الإصلاح حالياً"
                                        : isCancelled
                                        ? "ملغاة"
                                        : "مسندة للفريق (جديدة)"}
                                    </Badge>
                                  </div>

                                  <div className="flex items-center gap-1.5">
                                    <Badge variant="outline" className="text-[10px] bg-white font-bold">
                                      فريق: {ticket.responsibleTeam === "laminating"
                                        ? "كبس وتلبيس القشرة"
                                        : ticket.responsibleTeam === "cutting"
                                        ? "القص والتحجيم"
                                        : ticket.responsibleTeam === "auto_line"
                                        ? "خط الدرف والـ CNC"
                                        : ticket.responsibleTeam === "frame_architrave"
                                        ? "الحلوق والبرور"
                                        : "التغليف"}
                                    </Badge>

                                    {canInspect && !isVerified && !isCancelled && (
                                      <button
                                        type="button"
                                        onClick={() => setCancelModalTicket({ id: ticket.id, ticketNumber: ticket.ticketNumber })}
                                        className="text-[10px] text-red-600 hover:text-red-800 font-bold px-1.5 py-0.5 rounded border border-red-200 bg-white"
                                        title="إلغاء التذكرة مع تسجيل السبب"
                                      >
                                        إلغاء
                                      </button>
                                    )}
                                  </div>
                                </div>

                                <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-600">
                                  <div>
                                    الباب المتأثر:{" "}
                                    <strong className="text-slate-800">
                                      {ticket.doorCode
                                        ? `باب #${ticket.doorNumber} (${ticket.doorCode})`
                                        : ticket.orderDoorId
                                        ? `باب رقم #${ticket.orderDoorId}`
                                        : "عام لأمر التشغيل"}
                                    </strong>
                                  </div>
                                  <div>
                                    نوع العيب: <strong className="text-red-700">{ticket.defectType}</strong>
                                  </div>
                                </div>

                                <div className="text-[11px] text-slate-700 bg-white/80 p-2 rounded-lg border border-slate-100">
                                  <strong>تفاصيل الخلل والتوجيه:</strong> {ticket.defectDescription}
                                </div>

                                {ticket.resolutionNotes && (
                                  <div className="text-[11px] text-blue-900 bg-blue-100/50 p-2 rounded-lg border border-blue-200">
                                    <strong>ملاحظات الإصلاح الفني:</strong> {ticket.resolutionNotes}
                                  </div>
                                )}

                                {isVerified && (
                                  <div className="text-[10px] text-emerald-800 flex items-center justify-between pt-1 border-t border-emerald-100 font-medium">
                                    <span>معتمد بفحص الجودة رقم #{ticket.verificationQcInspectionId}</span>
                                    <span>بتاريخ: {ticket.verifiedAt ? new Date(ticket.verifiedAt).toLocaleDateString("ar-SA") : "—"}</span>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Inspection Execution Form */}
                    <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 space-y-4">
                      <div className="flex items-center justify-between">
                        <div className="text-sm font-black text-slate-900 flex items-center gap-2">
                          <CheckSquare className="w-4 h-4 text-purple-700" />
                          <span>قائمة الفحص النهائي واعتماد الجودة</span>
                        </div>
                        <span className="text-xs text-slate-500">
                          المفتش المخوّل: <strong className="text-slate-900">{staff?.name ?? "مدير الإنتاج"}</strong>
                        </span>
                      </div>

                      {/* Checklist Items */}
                      <div className="space-y-2">
                        {finalChecklist.map((item) => {
                          const val = checkItems[item.key];
                          return (
                            <div
                              key={item.key}
                              className="flex items-center justify-between bg-white rounded-xl px-3.5 py-2.5 border border-slate-200 text-xs"
                            >
                              <span className="font-medium text-slate-800">{item.label}</span>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setCheckItems((p) => ({ ...p, [item.key]: true }))}
                                  className={`px-3 py-1 rounded-md font-bold transition-all ${
                                    val === true
                                      ? "bg-emerald-600 text-white"
                                      : "bg-slate-100 text-slate-600 hover:bg-emerald-100"
                                  }`}
                                >
                                  مطابق ✓
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setCheckItems((p) => ({ ...p, [item.key]: false }))}
                                  className={`px-3 py-1 rounded-md font-bold transition-all ${
                                    val === false
                                      ? "bg-red-600 text-white"
                                      : "bg-slate-100 text-slate-600 hover:bg-red-100"
                                  }`}
                                >
                                  غير مطابق ✗
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Structured Rework Defects Assignment Form */}
                      <div className="space-y-3 pt-3 border-t border-slate-200">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                            <Wrench className="w-4 h-4 text-amber-600" />
                            <span>تحديد العيوب وإسناد تذاكر إعادة العمل (Rework Assignment):</span>
                          </label>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={addDefect}
                            className="text-xs h-7 gap-1 font-bold border-amber-300 text-amber-800 hover:bg-amber-50"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>إضافة عيب وتذكرة جديدة</span>
                          </Button>
                        </div>

                        {defects.length === 0 ? (
                          <div className="bg-amber-50/60 border border-dashed border-amber-200 rounded-xl p-3.5 text-xs text-amber-800 flex items-center justify-between">
                            <span>لم تقم بإضافة تذاكر عيوب بعد. عند تسجيل الرفض، سيطلب منك النظام تحديد عيب واحد على الأقل وتوجيهه للفريق المختص.</span>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={addDefect}
                              className="text-xs font-bold text-amber-900 underline hover:bg-amber-100"
                            >
                              + إضافة عيب الآن
                            </Button>
                          </div>
                        ) : (
                          <div className="space-y-3">
                            {defects.map((defect, dIdx) => (
                              <div
                                key={defect.id}
                                className="bg-white border border-amber-200 rounded-xl p-3.5 space-y-3 shadow-2xs relative"
                              >
                                <div className="flex items-center justify-between pb-2 border-b border-slate-100 text-xs">
                                  <span className="font-bold text-amber-950 flex items-center gap-1.5">
                                    <Tag className="w-3.5 h-3.5 text-amber-600" />
                                    <span>تذكرة عيب #{dIdx + 1}</span>
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => removeDefect(defect.id)}
                                    className="text-slate-400 hover:text-red-600 p-1 rounded-md transition-colors"
                                    title="حذف هذا العيب"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                                  {/* Responsible Team Dropdown */}
                                  <div>
                                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                                      الفريق الإنتاجي المسؤول عن الإصلاح <span className="text-red-500">*</span>:
                                    </label>
                                    <select
                                      value={defect.responsibleTeam}
                                      onChange={(e) =>
                                        updateDefect(defect.id, {
                                          responsibleTeam: e.target.value as any,
                                        })
                                      }
                                      className="w-full h-8 text-xs rounded-lg border border-slate-200 bg-white px-2 font-medium"
                                    >
                                      <option value="laminating">كبس وتلبيس القشرة (Laminating)</option>
                                      <option value="cutting">القص والتحجيم (Cutting)</option>
                                      <option value="auto_line">خط الدرف الآلي والـ CNC (Auto Line)</option>
                                      <option value="frame_architrave">تجميع الحلوق والبرور (Frames & Architrave)</option>
                                      <option value="packing">التغليف والفحص النهائي (Packing & Final)</option>
                                    </select>
                                  </div>

                                  {/* Affected Door Dropdown */}
                                  <div>
                                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                                      الباب المتأثر من الطلب (order_doors):
                                    </label>
                                    <select
                                      value={defect.orderDoorId ?? ""}
                                      onChange={(e) =>
                                        updateDefect(defect.id, {
                                          orderDoorId: e.target.value ? parseInt(e.target.value, 10) : null,
                                        })
                                      }
                                      className="w-full h-8 text-xs rounded-lg border border-slate-200 bg-white px-2 font-medium"
                                    >
                                      <option value="">عام / كامل أمر التشغيل (غير محصور بباب فردي)</option>
                                      {orderDoors.map((door) => (
                                        <option key={door.id} value={door.id}>
                                          باب #{door.doorNumber}: {door.doorCode} ({door.model} - {door.width}×{door.height} سم)
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                                  {/* Defect Type */}
                                  <div>
                                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                                      نوع وتصنيف العيب <span className="text-red-500">*</span>:
                                    </label>
                                    <div className="space-y-1.5">
                                      <select
                                        value={DEFECT_TAGS.includes(defect.defectType) ? defect.defectType : "custom"}
                                        onChange={(e) => {
                                          if (e.target.value === "custom") {
                                            updateDefect(defect.id, { defectType: "" });
                                          } else {
                                            updateDefect(defect.id, { defectType: e.target.value });
                                          }
                                        }}
                                        className="w-full h-8 text-xs rounded-lg border border-slate-200 bg-white px-2 font-medium"
                                      >
                                        {DEFECT_TAGS.map((t) => (
                                          <option key={t} value={t}>
                                            {t}
                                          </option>
                                        ))}
                                        <option value="custom">نوع خلل آخر (إدخال يدوي)...</option>
                                      </select>

                                      {!DEFECT_TAGS.includes(defect.defectType) && (
                                        <Input
                                          value={defect.defectType}
                                          onChange={(e) => updateDefect(defect.id, { defectType: e.target.value })}
                                          placeholder="اكتب نوع العيب بدقة..."
                                          className="text-xs h-8 bg-white"
                                        />
                                      )}
                                    </div>
                                  </div>

                                  {/* Defect Description */}
                                  <div>
                                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                                      وصف الخلل وتوجيهات الإصلاح الفني <span className="text-red-500">*</span>:
                                    </label>
                                    <Textarea
                                      value={defect.defectDescription}
                                      onChange={(e) => updateDefect(defect.id, { defectDescription: e.target.value })}
                                      placeholder="اشرح الخلل المطلوب علاجه ومكانه بدقة لفريق الورشة..."
                                      className="text-xs bg-white resize-none h-18"
                                    />
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* General Inspector Notes Textarea */}
                      <div className="space-y-1 pt-2 border-t border-slate-200">
                        <label className="text-xs font-bold text-slate-700">ملاحظات عامة لسجل الفحص (اختياري / إلزامي للفحوصات السابقة بدون تذاكر):</label>
                        <Textarea
                          value={notes}
                          onChange={(e) => setNotes(e.target.value)}
                          placeholder="ملاحظات توثيقية إضافية للاعتماد أو المراجعة..."
                          className="text-xs bg-white resize-none h-16"
                        />
                      </div>

                      {/* Decision Action Buttons */}
                      <div className="space-y-2 pt-2">
                        <div className="flex items-center gap-3">
                          {/* QC Pass Button */}
                          <Button
                            type="button"
                            disabled={
                              recordInspectionMutation.isPending ||
                              !canInspect ||
                              anyFailed ||
                              Boolean(reworkSummary && !reworkSummary.isCleanForQcPass)
                            }
                            onClick={() => handleRecord("pass")}
                            className="flex-1 gap-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold h-10 shadow-xs"
                          >
                            <FileCheck2 className="w-4 h-4" />
                            <span>اعتماد واجتياز الجودة (QC Passed)</span>
                          </Button>

                          {/* QC Fail / Rework Button */}
                          <Button
                            type="button"
                            variant="destructive"
                            disabled={
                              recordInspectionMutation.isPending ||
                              !canInspect
                            }
                            onClick={() => handleRecord("fail")}
                            className="flex-1 gap-2 bg-red-600 hover:bg-red-700 text-white text-xs font-bold h-10 shadow-xs"
                          >
                            <FileX2 className="w-4 h-4" />
                            <span>رفض المنتج وإعادة العمل (QC Failed / Rework)</span>
                          </Button>
                        </div>

                        {reworkSummary && !reworkSummary.isCleanForQcPass && (
                          <p className="text-[11px] text-amber-700 font-medium text-center bg-amber-50 p-2 rounded-lg border border-amber-200">
                            ⚠️ زر الاعتماد مقفل: توجد {reworkSummary.assigned + reworkSummary.inProgress} تذكرة إعادة عمل غير مكتملة لدى الورشة.
                          </p>
                        )}
                      </div>

                      {!canInspect && (
                        <p className="text-[11px] text-amber-700 text-center font-medium bg-amber-50 p-2 rounded-lg border border-amber-200">
                          ⚠️ أزرار الاعتماد والرفض مقفلة: تسجيل القرارات محصور بمدير الإنتاج أو مسؤول النظام.
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ── Cancel Ticket Modal ──────────────────────────────── */}
        {cancelModalTicket && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4">
            <div className="bg-white rounded-2xl p-5 max-w-md w-full shadow-xl border border-slate-200 space-y-3 text-right" dir="rtl">
              <div className="flex items-center gap-2 text-red-600 font-bold text-sm">
                <Ban className="w-5 h-5" />
                <span>إلغاء تذكرة إعادة العمل {cancelModalTicket.ticketNumber}</span>
              </div>
              <p className="text-xs text-slate-500 leading-relaxed">
                إلغاء التذكرة محصور بمدير الإنتاج ويتطلب تسجيل سبب استثنائي مبرر (مثل استبدال القطعة بموافقة العميل دون الحاجة للإصلاح). لاحظ أن إلغاء التذكرة لا يرفع حظر الجودة عن الطلب تلقائياً.
              </p>
              <Textarea
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="اكتب سبب إلغاء التذكرة بدقة..."
                className="text-xs h-20"
              />
              <div className="flex items-center justify-end gap-2 pt-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setCancelModalTicket(null);
                    setCancelReason("");
                  }}
                  className="text-xs"
                >
                  تراجع
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  disabled={!cancelReason.trim() || cancelTicketMutation.isPending}
                  onClick={() =>
                    cancelTicketMutation.mutate({
                      ticketId: cancelModalTicket.id,
                      reason: cancelReason.trim(),
                    })
                  }
                  className="text-xs font-bold"
                >
                  تأكيد الإلغاء
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* ── Tab 2: All Inspections Log ───────────────────────── */}
        {activeTab === "all_logs" && (
          <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h2 className="text-sm font-black text-slate-900">سجل كافة عمليات الفحص المسجلة في النظام</h2>
              <span className="text-xs text-slate-500">إجمالي الفحوصات: {dbRows.length}</span>
            </div>

            <div className="border border-slate-200 rounded-xl overflow-hidden text-xs">
              <table className="w-full text-right divide-y divide-slate-200">
                <thead className="bg-slate-50 font-bold text-slate-700">
                  <tr>
                    <th className="p-3">رقم الأمر</th>
                    <th className="p-3">النوع</th>
                    <th className="p-3">العميل / المورد</th>
                    <th className="p-3">الأبواب</th>
                    <th className="p-3">النتيجة</th>
                    <th className="p-3">المفتش</th>
                    <th className="p-3">التاريخ</th>
                    <th className="p-3">الملاحظات والعيوب</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {dbRows.map((row: any) => (
                    <tr key={row.id} className="hover:bg-slate-50/50">
                      <td className="p-3 font-mono font-bold text-slate-900">{row.orderNumber}</td>
                      <td className="p-3">
                        <Badge variant="outline" className="text-[10px]">
                          {row.qcType === "final" ? "نهائي" : row.qcType === "incoming" ? "مواد داخلة" : "مطابقة PO"}
                        </Badge>
                      </td>
                      <td className="p-3 font-medium text-slate-800">{row.distributorName}</td>
                      <td className="p-3">{row.totalDoors}</td>
                      <td className="p-3">
                        <Badge
                          className={`text-[10px] font-bold ${
                            row.result === "pass"
                              ? "bg-emerald-600 text-white"
                              : row.result === "fail"
                              ? "bg-red-600 text-white"
                              : "bg-amber-500 text-white"
                          }`}
                        >
                          {row.result === "pass" ? "ناجح" : row.result === "fail" ? "مرفوض" : "معلق"}
                        </Badge>
                      </td>
                      <td className="p-3">{row.inspector || "—"}</td>
                      <td className="p-3 font-mono text-slate-500">
                        {new Date(row.inspectedAt).toISOString().split("T")[0]}
                      </td>
                      <td className="p-3 text-slate-600 max-w-xs truncate">
                        {Array.isArray(row.issues) && row.issues.length > 0 ? (
                          <span className="text-red-600 font-bold">{row.issues.join(", ")}</span>
                        ) : (
                          row.notes || "—"
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </>
    )}
  </main>
</div>
);
}
