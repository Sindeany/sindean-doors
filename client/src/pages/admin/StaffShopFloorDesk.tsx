// ============================================================
// StaffShopFloorDesk - لوحة أرضية المصنع لفرق الإنتاج الخمسة
// سنديان للأبواب - متابعة وإنجاز مهام خطوط الإنتاج الفعلية
// ============================================================
import { useState, useMemo, useEffect } from "react";
import { trpc } from "@/lib/trpc";
import {
  canActOnTeam,
  completeTaskInput,
  taskSequenceReadiness,
  FACTORY_TEAMS,
  FactoryTeamId,
  formatTaskCompletedAt,
  mapDeptToTeam,
  shopFloorAccess,
  shopFloorDisabledReason,
  shopFloorReadinessDisplay,
  TASK_COMPLETION_NOTE_MAX,
} from "@/lib/shopFloor";
import { STAFF_IDENTITY_OPEN_EVENT } from "@/lib/staffIdentity";
import {
  buildPackingStickers,
  canPrintPackingStickers,
  type PackingSticker,
} from "@/lib/packingSticker";
import { catalogValueLabelKeepingNote } from "@/lib/catalogLabels";
import { stripInternalRuleMarks } from "@shared/task-text";
import QRCode from "qrcode";
import StaffLayout from "@/components/admin/StaffLayout";
import MaterialWarningBadge from "@/components/admin/MaterialWarningBadge";
import PageHeader from "@/components/shell/PageHeader";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import {
  Factory,
  Layers,
  Scissors,
  Cpu,
  Frame,
  Package,
  Search,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Play,
  Check,
  Tag,
  ShieldAlert,
  Printer,
  Calendar,
  User,
  Sliders,
  Wrench,
  CheckSquare,
  FileCheck2,
} from "lucide-react";

export default function StaffShopFloorDesk() {
  const utils = trpc.useUtils();

  // 1. Staff session & access gate
  const meQuery = trpc.staffAuth.me.useQuery(undefined, {
    retry: false,
    refetchOnWindowFocus: false,
  });

  const staff = meQuery.data;
  const access = shopFloorAccess(
    staff,
    meQuery.isLoading ? "pending" : meQuery.isSuccess ? "success" : "error"
  );

  // 2. Determine default active team tab from staff role
  const userTeamRole = useMemo<FactoryTeamId | "all">(() => {
    if (!staff?.roles) return "all";
    if (staff.roles.includes("admin") || staff.roles.includes("production_manager")) {
      return "all";
    }
    for (const team of FACTORY_TEAMS) {
      if (staff.roles.includes(team.role)) return team.id;
    }
    return "all";
  }, [staff]);

  const [activeTab, setActiveTab] = useState<FactoryTeamId | "all">("all");

  useEffect(() => {
    if (userTeamRole !== "all" && activeTab === "all") {
      setActiveTab(userTeamRole);
    }
  }, [userTeamRole]);

  const [filterStatus, setFilterStatus] = useState<"all" | "issued" | "in_progress" | "completed">("all");
  const [searchInput, setSearchInput] = useState("");
  const [cuttingStickerModal, setCuttingStickerModal] = useState<{
    woNumber: string;
    doors: any[];
  } | null>(null);
  const [completeDraft, setCompleteDraft] = useState<{
    workOrderId: number;
    deptId: string;
    teamName: string;
    notes: string;
  } | null>(null);
  const [packingPrint, setPackingPrint] = useState<{
    stickers: PackingSticker[];
    qr: Record<string, string>;
  } | null>(null);

  // Rework Desk States
  const [deskMode, setDeskMode] = useState<"tasks" | "rework">("tasks");
  const [reworkStatusFilter, setReworkStatusFilter] = useState<"all" | "assigned" | "in_progress" | "completed" | "verified">("all");
  const [completeModalTicket, setCompleteModalTicket] = useState<{ id: number; ticketNumber: string; defectDescription: string } | null>(null);
  const [resolutionNotes, setResolutionNotes] = useState("");

  const effectiveReworkTeam = useMemo(() => {
    if (activeTab !== "all") return activeTab;
    if (staff?.roles?.includes("admin") || staff?.roles?.includes("production_manager")) return "all";
    return userTeamRole;
  }, [activeTab, staff?.roles, userTeamRole]);

  // 3. Queue Query
  const queueQuery = trpc.workOrders.floorQueue.useQuery(
    {
      teamId: activeTab,
      status: filterStatus,
      search: searchInput.trim() || undefined,
    },
    {
      enabled: access === "allowed",
      refetchInterval: 12000,
    }
  );

  // Catalog names for stored values (colors, frame and architrave types)
  const catalogQuery = trpc.productOptions.get.useQuery(undefined, {
    retry: false,
    staleTime: 60_000,
  });

  // 3b. Rework Tickets Query
  const reworkQuery = trpc.rework.listByTeam.useQuery(
    {
      team: effectiveReworkTeam as any,
      status: reworkStatusFilter === "all" ? undefined : reworkStatusFilter,
    },
    {
      enabled: access === "allowed",
      refetchInterval: 12000,
    }
  );

  const reworkTickets = reworkQuery.data ?? [];
  const pendingReworkCount = reworkTickets.filter(
    (t: any) => t.status === "assigned" || t.status === "in_progress"
  ).length;

  const filteredReworkTickets = useMemo(() => {
    let list = reworkTickets;
    const q = searchInput.trim().toLowerCase();
    if (q) {
      list = list.filter((t: any) =>
        t.ticketNumber?.toLowerCase().includes(q) ||
        t.woNumber?.toLowerCase().includes(q) ||
        t.distributorName?.toLowerCase().includes(q) ||
        t.defectDescription?.toLowerCase().includes(q) ||
        t.doorCode?.toLowerCase().includes(q)
      );
    }
    return list;
  }, [reworkTickets, searchInput]);

  // 4. Mutations
  const startTaskMutation = trpc.workOrders.startTask.useMutation({
    onSuccess: () => {
      toast.success("تم بدء العمل في المهمة بنجاح");
      utils.workOrders.floorQueue.invalidate();
      utils.workOrders.list.invalidate();
    },
    onError: (err) => {
      toast.error(err.message || "تعذر بدء المهمة");
    },
  });

  const completeTaskMutation = trpc.workOrders.completeTask.useMutation({
    onSuccess: (data) => {
      toast.success(
        data.allCompleted
          ? "🎉 تم إنجاز المهمة واكتمال جميع مهام أمر التشغيل بالكامل!"
          : "تم تسجيل إنجاز المهمة بنجاح"
      );
      setCompleteDraft(null);
      utils.workOrders.floorQueue.invalidate();
      utils.workOrders.list.invalidate();
    },
    onError: (err) => {
      toast.error(err.message || "تعذر إتمام المهمة");
    },
  });

  const startRepairMutation = trpc.rework.startRepair.useMutation({
    onSuccess: () => {
      toast.success("تم بدء أعمال الإصلاح بنجاح");
      utils.rework.listByTeam.invalidate();
    },
    onError: (err) => {
      toast.error(err.message || "تعذر بدء أعمال الإصلاح");
    },
  });

  const completeRepairMutation = trpc.rework.completeRepair.useMutation({
    onSuccess: () => {
      toast.success("✅ تم تسجيل إنجاز الإصلاح، التذكرة بانتظار فحص مدير الإنتاج");
      setCompleteModalTicket(null);
      setResolutionNotes("");
      utils.rework.listByTeam.invalidate();
    },
    onError: (err) => {
      toast.error(err.message || "تعذر إتمام الإصلاح");
    },
  });

  const canActOnTicket = (responsibleTeam: string) => {
    if (!staff?.roles) return false;
    if (staff.roles.includes("admin") || staff.roles.includes("production_manager")) return true;
    return staff.roles.includes(responsibleTeam as any);
  };

  const orders = queueQuery.data?.orders ?? [];

  // Team icon helper
  const getTeamIcon = (id: string) => {
    switch (id) {
      case "laminating":
        return <Layers className="w-4 h-4" />;
      case "cutting":
        return <Scissors className="w-4 h-4" />;
      case "auto_line":
        return <Cpu className="w-4 h-4" />;
      case "frame_architrave":
        return <Frame className="w-4 h-4" />;
      case "packing":
        return <Package className="w-4 h-4" />;
      default:
        return <Factory className="w-4 h-4" />;
    }
  };

  return (
    <StaffLayout>
      <PageHeader
        title="لوحة أرضية المصنع — فرق الإنتاج الخمسة"
        description="متابعة وتحديث مسار التصنيع: التلبيس · القص · الخط الآلي · الحلق والبرواز · التغليف"
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => queueQuery.refetch()}
            disabled={queueQuery.isFetching}
            className="gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${queueQuery.isFetching ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">تحديث</span>
          </Button>
        }
      />
      <div className="space-y-6">
        {/* Access Checks */}
        {access === "loading" && (
          <div className="flex items-center justify-center py-24 text-slate-400 gap-2">
            <RefreshCw className="w-5 h-5 animate-spin text-blue-600" />
            <span className="text-sm">جارٍ فحص صلاحيات موظف الإنتاج...</span>
          </div>
        )}

        {access === "needs_staff_identity" && (
          <div className="max-w-xl mx-auto my-12 rounded-xl border border-amber-200 bg-amber-50 p-6 space-y-4">
            <div className="flex items-center gap-3 text-amber-800">
              <ShieldAlert className="w-6 h-6 shrink-0" />
              <h2 className="text-base font-bold">يلزم تسجيل هوية موظف الورشة</h2>
            </div>
            <p className="text-sm text-amber-900/80 leading-relaxed">
              هذه الشاشة مخصصة لفرق الإنتاج على أرضية المصنع ومدير الإنتاج. يرجى تسجيل بطاقة الهوية أولاً.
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
              حسابك الحالي لا يمتلك دوراً ضمن فرق الإنتاج الخمسة أو إدارة الإنتاج.
            </p>
          </div>
        )}

        {access === "allowed" && (
          <>
            {/* ── Desk Mode Switcher (Manufacturing Tasks vs Rework Tickets) ── */}
            <div className="flex items-center gap-2 border-b border-slate-200">
              <button
                type="button"
                onClick={() => setDeskMode("tasks")}
                className={`pb-3 px-4 text-xs font-bold border-b-2 flex items-center gap-2 transition-all ${
                  deskMode === "tasks"
                    ? "border-blue-600 text-blue-700 font-black"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                <Factory className="w-4 h-4" />
                <span>مهام خطوط الإنتاج والتصنيع</span>
                <Badge variant="secondary" className="mr-1 text-[11px] bg-blue-50 text-blue-700">
                  {orders.length}
                </Badge>
              </button>

              <button
                type="button"
                onClick={() => setDeskMode("rework")}
                className={`pb-3 px-4 text-xs font-bold border-b-2 flex items-center gap-2 transition-all ${
                  deskMode === "rework"
                    ? "border-amber-600 text-amber-700 font-black"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                <Wrench className="w-4 h-4" />
                <span>تذاكر إعادة العمل والإصلاح</span>
                {pendingReworkCount > 0 && (
                  <Badge className="mr-1 text-[10px] bg-amber-600 text-white font-bold animate-pulse">
                    {pendingReworkCount} تذكرة مطلوبة
                  </Badge>
                )}
              </button>
            </div>

            {/* Active Rework Alert Banner on Tasks Mode */}
            {deskMode === "tasks" && pendingReworkCount > 0 && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900 shadow-2xs">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>
                    <strong>تنبيه فني عاجل:</strong> توجد <strong>{pendingReworkCount}</strong> تذكرة إعادة عمل مسندة بعد رفض فحص الجودة.
                  </span>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setDeskMode("rework")}
                  className="text-xs h-7 border-amber-300 text-amber-900 hover:bg-amber-100 font-bold shrink-0"
                >
                  فتح تذاكر الإصلاح ←
                </Button>
              </div>
            )}

            {/* ── Team Tabs Navigation ────────────────────────────── */}
            <div className="bg-white rounded-xl p-3 border border-slate-200 shadow-xs flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => setActiveTab("all")}
                  className={`text-xs px-3.5 py-1.5 rounded-lg font-bold transition-all flex items-center gap-1.5 ${
                    activeTab === "all"
                      ? "bg-slate-900 text-white shadow-xs"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  <Sliders className="w-3.5 h-3.5" />
                  <span>جميع الأقسام</span>
                </button>

                {FACTORY_TEAMS.map((team) => (
                  <button
                    key={team.id}
                    type="button"
                    onClick={() => setActiveTab(team.id)}
                    className={`text-xs px-3 py-1.5 rounded-lg font-bold transition-all flex items-center gap-1.5 border ${
                      activeTab === team.id
                        ? "bg-blue-600 text-white border-blue-600 shadow-xs"
                        : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    {getTeamIcon(team.id)}
                    <span>{team.nameAr}</span>
                  </button>
                ))}
              </div>

              {/* Status Filters & Search */}
              <div className="flex items-center gap-2 w-full md:w-auto">
                <div className="relative flex-1 md:w-56">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-2.5" />
                  <Input
                    placeholder="بحث برقم الأمر أو العميل..."
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    className="pr-8 text-xs h-8"
                  />
                </div>

                {deskMode === "tasks" ? (
                  <div className="flex items-center gap-1 border border-slate-200 p-0.5 rounded-lg bg-slate-50 text-[11px]">
                    {(
                      [
                        { id: "all", label: "الكل" },
                        { id: "issued", label: "بانتظار البدء" },
                        { id: "in_progress", label: "قيد التنفيذ" },
                        { id: "completed", label: "مكتملة" },
                      ] as const
                    ).map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setFilterStatus(s.id)}
                        className={`px-2 py-1 rounded font-medium transition-colors ${
                          filterStatus === s.id ? "bg-white text-slate-900 shadow-2xs font-bold" : "text-slate-500"
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="flex items-center gap-1 border border-amber-200 p-0.5 rounded-lg bg-amber-50/50 text-[11px]">
                    {(
                      [
                        { id: "all", label: "الكل" },
                        { id: "assigned", label: "بانتظار البدء" },
                        { id: "in_progress", label: "قيد الإصلاح" },
                        { id: "completed", label: "بانتظار الفحص" },
                        { id: "verified", label: "معتمدة" },
                      ] as const
                    ).map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setReworkStatusFilter(s.id)}
                        className={`px-2 py-1 rounded font-medium transition-colors ${
                          reworkStatusFilter === s.id
                            ? "bg-amber-600 text-white shadow-2xs font-bold"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* ── Active Team Explanation Banner ──────────────────── */}
            {activeTab !== "all" && (
              <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-3.5 text-xs text-blue-950 flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <div className="p-1.5 bg-blue-100 text-blue-700 rounded-md mt-0.5">
                    {getTeamIcon(activeTab)}
                  </div>
                  <div>
                    <h4 className="font-bold text-blue-900">
                      {FACTORY_TEAMS.find((t) => t.id === activeTab)?.nameAr} — المرحلة رقم{" "}
                      {FACTORY_TEAMS.find((t) => t.id === activeTab)?.stageOrder}
                    </h4>
                    <p className="text-blue-800/80 mt-0.5">
                      {FACTORY_TEAMS.find((t) => t.id === activeTab)?.description}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {deskMode === "tasks" ? (
              <>
                {/* ── Floor Orders & Tasks List ────────────────────────── */}
            {queueQuery.isLoading && (
              <div className="py-20 text-center text-slate-400 text-xs">
                جارٍ تحميل أوامر التشغيل من الورشة...
              </div>
            )}

            {!queueQuery.isLoading && orders.length === 0 && (
              <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-16 text-center space-y-3">
                <Factory className="w-12 h-12 text-slate-300 mx-auto" />
                <h3 className="text-sm font-bold text-slate-700">لا توجد مهام تشغيل حالياً</h3>
                <p className="text-xs text-slate-500 max-w-sm mx-auto">
                  جميع أوامر التشغيل مكتملة أو لم يتم تعيين مهام للفريق المحدد بعد.
                </p>
              </div>
            )}

            <div className="space-y-4">
              {orders.map((ord) => {
                const isUrgent = ord.priority === "urgent" || ord.priority === "vip";

                return (
                  <div
                    key={ord.id}
                    className={`bg-white rounded-xl border shadow-xs overflow-hidden transition-all ${
                      isUrgent ? "border-rose-400 ring-1 ring-rose-300" : "border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    {/* Work Order Top Bar */}
                    <div
                      className={`px-4 py-2.5 border-b flex items-center justify-between gap-3 flex-wrap ${
                        isUrgent ? "bg-rose-50/80 border-rose-200" : "bg-slate-50/70 border-slate-100"
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="font-mono text-xs font-black text-slate-900 bg-white px-2.5 py-1 rounded-md border border-slate-200 shadow-2xs">
                          {ord.woNumber}
                        </span>

                        {/* Customer Rule R11: Clear Red Alert for Urgent Orders */}
                        {isUrgent && (
                          <Badge className="bg-rose-600 hover:bg-rose-700 text-white gap-1 text-[11px] animate-pulse font-bold px-2.5 py-0.5">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            <span>طلب عاجل — أولوية قصوى</span>
                          </Badge>
                        )}

                        {ord.materialWarning && <MaterialWarningBadge label={ord.materialWarning} />}

                        <span className="text-xs font-bold text-slate-800">{ord.distributorName}</span>
                      </div>

                      <div className="flex items-center gap-3 text-xs text-slate-500">
                        <div className="flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5 text-slate-400" />
                          <span>التسليم: {ord.dueDate}</span>
                        </div>
                        <div className="h-3 w-px bg-slate-300" />
                        <div>
                          إجمالي الدرف: <strong className="text-slate-800">{ord.totalDoors}</strong>
                        </div>
                        <div className="h-3 w-px bg-slate-300" />
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px]">الإنجاز العام:</span>
                          <span className="font-mono font-bold text-slate-800">{ord.progressPercent}%</span>
                        </div>
                      </div>
                    </div>

                    {/* Team Tasks Inside This Work Order */}
                    <div className="p-4 space-y-3 divide-y divide-slate-100">
                      {ord.tasks.map((task, idx) => {
                        const teamMeta = FACTORY_TEAMS.find((t) => t.id === task.teamId);
                        const dependency = taskSequenceReadiness(task, ord.allDeptTasks);
                        const readiness = shopFloorReadinessDisplay({
                          reasonAr: dependency.reasonAr,
                          variant: dependency.variant,
                          executionBlockedReason: ord.executionBlockedReason,
                        });
                        const disabledReason = shopFloorDisabledReason({
                          canAct: task.canAct,
                          dependencyReady: dependency.ready,
                          dependencyReasonAr: dependency.reasonAr,
                          executionBlocked: ord.executionBlocked,
                          executionBlockedReason: ord.executionBlockedReason,
                        });
                        const actionBlocked =
                          task.status !== "completed" && (!task.canAct || !dependency.ready);

                        return (
                          <div key={task.deptId} className={`pt-3 first:pt-0 space-y-3`}>
                            <div className="flex items-start justify-between gap-3 flex-wrap">
                              {/* Task Header & Specs */}
                              <div className="space-y-1 max-w-2xl">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <Badge
                                    variant="outline"
                                    className={`gap-1.5 px-2.5 py-0.5 text-xs font-bold border ${
                                      teamMeta?.badgeColor ?? "bg-slate-100"
                                    }`}
                                  >
                                    {getTeamIcon(task.teamId)}
                                    <span>{teamMeta?.nameAr ?? task.deptId}</span>
                                  </Badge>

                                  <Badge
                                    className={`text-[10px] font-bold ${
                                      task.status === "completed"
                                        ? "bg-emerald-600 text-white"
                                        : task.status === "in_progress"
                                        ? "bg-blue-600 text-white"
                                        : "bg-slate-200 text-slate-700"
                                    }`}
                                  >
                                    {task.status === "completed"
                                      ? "مكتملة"
                                      : task.status === "in_progress"
                                      ? "قيد التنفيذ"
                                      : "بانتظار البدء"}
                                  </Badge>

                                  {task.startedBeforeMaterialRelease && (
                                    <MaterialWarningBadge label="بدأت المهمة قبل صرف المواد" />
                                  )}

                                  {/* Readiness Advisory Badge */}
                                  <span
                                    className={`text-[10px] px-2 py-0.5 rounded font-medium ${
                                      readiness.tone === "ready"
                                        ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                                        : readiness.tone === "in_progress"
                                        ? "bg-blue-50 text-blue-800 border border-blue-200"
                                        : "bg-amber-50 text-amber-800 border border-amber-200"
                                    }`}
                                  >
                                    {readiness.text}
                                  </span>
                                </div>

                                <p className="text-xs text-slate-700 font-medium leading-relaxed pt-1">
                                  {stripInternalRuleMarks(task.specs || "") ||
                                    "تنفيذ الأبواب والمواصفات حسب أمر التشغيل"}
                                </p>

                                {task.teamId === "frame_architrave" && ord.frameMeasures && (
                                  <dl className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-[11px] max-w-xl">
                                    {(
                                      [
                                        ["عرض الفتحة", ord.frameMeasures.openingWidth],
                                        ["ارتفاع الفتحة", ord.frameMeasures.openingHeight],
                                        ["عرض الدرفة", ord.frameMeasures.leafWidth],
                                        ["ارتفاع الدرفة", ord.frameMeasures.leafHeight],
                                        ["سماكة الجدار", ord.frameMeasures.wallThickness],
                                        ["نوع الإطار", ord.frameMeasures.frameType],
                                        ["لون الإطار", ord.frameMeasures.frameColor],
                                        ["نوع البرواز", ord.frameMeasures.architraveType],
                                        ["لون البرواز", ord.frameMeasures.architraveColor],
                                        ["العدد", ord.frameMeasures.quantity],
                                      ] as const
                                    ).map(([label, value]) => (
                                      <div key={label} className="flex items-baseline justify-between gap-2 border-b border-slate-100 py-0.5">
                                        <dt className="text-slate-500">{label}</dt>
                                        <dd className="font-semibold text-slate-900">
                                          {catalogValueLabelKeepingNote(catalogQuery.data, value)}
                                        </dd>
                                      </div>
                                    ))}
                                  </dl>
                                )}

                                {task.notes && stripInternalRuleMarks(task.notes) && (
                                  <div className="text-[11px] text-amber-900 bg-amber-50 px-2.5 py-1.5 rounded border border-amber-200 mt-1 space-y-0.5">
                                    <div className="font-bold">
                                      ملاحظة {teamMeta?.nameAr ?? task.deptId}
                                    </div>
                                    <div>{stripInternalRuleMarks(task.notes)}</div>
                                    {formatTaskCompletedAt(task.completedAt) && (
                                      <div className="text-amber-800">
                                        وقت الإتمام: {formatTaskCompletedAt(task.completedAt)}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>

                              {/* Action Buttons */}
                              <div className="flex flex-col items-end gap-1 self-center">
                              <div className="flex items-center gap-2">
                                {task.teamId === "packing" &&
                                  (task.status === "in_progress" || task.status === "completed") &&
                                  canPrintPackingStickers(staff?.roles) && (
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => {
                                      const stickers = buildPackingStickers({
                                        canonicalNumber: ord.canonicalNumber ?? "",
                                        totalDoors: ord.totalDoors,
                                        doors: ord.registeredDoors ?? [],
                                        catalog: catalogQuery.data,
                                      });
                                      void (async () => {
                                        const qr: Record<string, string> = {};
                                        for (const sticker of stickers) {
                                          qr[sticker.doorId] = await QRCode.toDataURL(sticker.qrText, {
                                            margin: 0,
                                            width: 160,
                                            errorCorrectionLevel: "M",
                                          });
                                        }
                                        setPackingPrint({ stickers, qr });
                                      })();
                                    }}
                                    className="gap-1.5 text-xs text-purple-800 border-purple-300 hover:bg-purple-50"
                                  >
                                    <Tag className="w-3.5 h-3.5" />
                                    <span>طباعة ملصقات التغليف</span>
                                  </Button>
                                )}

                                {/* Cutting Sticker Button (for cutting team) */}
                                {task.teamId === "cutting" && ord.doors.length > 0 && (
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() =>
                                      setCuttingStickerModal({
                                        woNumber: ord.woNumber,
                                        doors: ord.doors,
                                      })
                                    }
                                    className="gap-1.5 text-xs text-amber-800 border-amber-300 hover:bg-amber-50"
                                  >
                                    <Tag className="w-3.5 h-3.5" />
                                    <span>ملصق القص المؤقت</span>
                                  </Button>
                                )}

                                {/* Start Task Action */}
                                {task.status !== "in_progress" && task.status !== "completed" && (
                                  <Button
                                    size="sm"
                                    onClick={() =>
                                      startTaskMutation.mutate({
                                        workOrderId: ord.id,
                                        deptId: task.deptId,
                                      })
                                    }
                                    disabled={!task.canAct || !dependency.ready || startTaskMutation.isPending}
                                    title={disabledReason ?? undefined}
                                    className="gap-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-2xs"
                                  >
                                    <Play className="w-3.5 h-3.5" />
                                    <span>بدء العمل</span>
                                  </Button>
                                )}

                                {/* Complete Task Action */}
                                {task.status === "in_progress" && (
                                  <Button
                                    size="sm"
                                    onClick={() =>
                                      setCompleteDraft({
                                        workOrderId: ord.id,
                                        deptId: task.deptId,
                                        teamName: teamMeta?.nameAr ?? task.deptId,
                                        notes: "",
                                      })
                                    }
                                    disabled={!task.canAct || !dependency.ready || completeTaskMutation.isPending}
                                    title={disabledReason ?? undefined}
                                    className="gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-2xs"
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                    <span>إتمام العمل</span>
                                  </Button>
                                )}

                                {task.status === "completed" && (
                                  <span className="text-xs text-emerald-700 font-bold flex items-center gap-1 bg-emerald-50 px-2.5 py-1 rounded-md border border-emerald-200">
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    <span>تم إنجاز المهمة</span>
                                  </span>
                                )}
                              </div>
                              {actionBlocked && disabledReason && (
                                <p className="max-w-xs text-[11px] leading-relaxed text-amber-800">{disabledReason}</p>
                              )}
                              </div>
                            </div>

                            {/* Quantity progress meter */}
                            <div className="flex items-center gap-3 pt-1 text-[11px] text-slate-500">
                              <span>
                                الكمية: <strong className="text-slate-800">{task.completedQty}</strong> /{" "}
                                {task.quantity} {task.unit}
                              </span>
                              <div className="flex-1 bg-slate-100 h-1.5 rounded-full overflow-hidden max-w-xs">
                                <div
                                  className={`h-full transition-all ${
                                    task.status === "completed" ? "bg-emerald-500" : "bg-blue-500"
                                  }`}
                                  style={{
                                    width: `${Math.min(
                                      100,
                                      Math.round(((task.completedQty || (task.status === "completed" ? task.quantity : 0)) / (task.quantity || 1)) * 100)
                                    )}%`,
                                  }}
                                />
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        ) : (
          <>
            {/* ── Rework Tickets View ─────────────────────────────── */}
            {reworkQuery.isLoading && (
              <div className="py-20 text-center text-slate-400 text-xs">
                جارٍ تحميل تذاكر إعادة العمل...
              </div>
            )}

            {!reworkQuery.isLoading && filteredReworkTickets.length === 0 && (
              <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-16 text-center space-y-3">
                <Wrench className="w-12 h-12 text-slate-300 mx-auto" />
                <h3 className="text-sm font-bold text-slate-700">لا توجد تذاكر إعادة عمل حالياً</h3>
                <p className="text-xs text-slate-500 max-w-sm mx-auto">
                  سجل الجودة نظيف لهذا الفريق ولا توجد ملاحظات أو عيوب تتطلب الإصلاح في هذا العرض.
                </p>
              </div>
            )}

            <div className="space-y-4">
              {filteredReworkTickets.map((ticket: any) => {
                const teamInfo = FACTORY_TEAMS.find((t) => t.id === ticket.responsibleTeam);
                const canAct = canActOnTicket(ticket.responsibleTeam);

                return (
                  <div
                    key={ticket.id}
                    className={`bg-white rounded-xl border shadow-xs overflow-hidden transition-all ${
                      ticket.status === "assigned"
                        ? "border-amber-300 ring-1 ring-amber-200"
                        : ticket.status === "in_progress"
                        ? "border-blue-300 ring-1 ring-blue-200"
                        : ticket.status === "completed"
                        ? "border-purple-200"
                        : ticket.status === "verified"
                        ? "border-emerald-200"
                        : "border-slate-200"
                    }`}
                  >
                    {/* Ticket Top Bar */}
                    <div className="px-4 py-3 bg-slate-50/80 border-b border-slate-100 flex items-center justify-between gap-3 flex-wrap">
                      <div className="flex items-center gap-2.5">
                        <span className="font-mono text-xs font-black text-slate-900 bg-white px-2.5 py-1 rounded-md border border-slate-200 shadow-2xs">
                          {ticket.ticketNumber}
                        </span>

                        {ticket.status === "assigned" && (
                          <Badge className="bg-amber-500 hover:bg-amber-600 text-white gap-1 text-[11px] font-bold">
                            <Clock className="w-3 h-3" />
                            <span>بانتظار بدء الإصلاح</span>
                          </Badge>
                        )}
                        {ticket.status === "in_progress" && (
                          <Badge className="bg-blue-600 hover:bg-blue-700 text-white gap-1 text-[11px] font-bold">
                            <Wrench className="w-3 h-3" />
                            <span>قيد أعمال الإصلاح</span>
                          </Badge>
                        )}
                        {ticket.status === "completed" && (
                          <Badge className="bg-purple-600 hover:bg-purple-700 text-white gap-1 text-[11px] font-bold">
                            <FileCheck2 className="w-3 h-3" />
                            <span>تم الإصلاح — بانتظار فحص الجودة</span>
                          </Badge>
                        )}
                        {ticket.status === "verified" && (
                          <Badge className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1 text-[11px] font-bold">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>معتمدة من الجودة</span>
                          </Badge>
                        )}
                        {ticket.status === "cancelled" && (
                          <Badge variant="outline" className="text-slate-500 border-slate-300 text-[11px]">
                            <span>ملغاة</span>
                          </Badge>
                        )}

                        <span className="text-xs font-semibold text-slate-600 flex items-center gap-1.5 mr-2">
                          {getTeamIcon(ticket.responsibleTeam)}
                          <span>{teamInfo?.nameAr ?? ticket.responsibleTeam}</span>
                        </span>
                      </div>

                      <div className="flex items-center gap-3 text-xs text-slate-500">
                        <div>
                          أمر التشغيل: <strong className="text-slate-800 font-mono">{ticket.woNumber || ticket.workOrderId}</strong>
                        </div>
                        <div className="h-3 w-px bg-slate-300" />
                        <div>
                          العميل: <strong className="text-slate-800">{ticket.distributorName || "—"}</strong>
                        </div>
                        <div className="h-3 w-px bg-slate-300" />
                        <div className="text-[11px] text-slate-400">
                          تاريخ الإسناد: {ticket.assignedAt ? new Date(ticket.assignedAt).toLocaleDateString("ar-SA") : "—"}
                        </div>
                      </div>
                    </div>

                    {/* Ticket Content Body */}
                    <div className="p-4 space-y-3">
                      {/* Door Identity (Rule R13: Individual Door Identity) */}
                      <div className="flex items-center gap-2 p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700">
                        <Tag className="w-4 h-4 text-slate-400 shrink-0" />
                        <div className="flex-1 flex items-center justify-between flex-wrap gap-2">
                          {ticket.orderDoorId ? (
                            <>
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-slate-900">
                                  الدرفة المتأثرة: #{ticket.doorNumber || ticket.orderDoorId}
                                </span>
                                {ticket.doorCode && (
                                  <span className="font-mono bg-white px-2 py-0.5 rounded border border-slate-200 text-slate-800">
                                    {ticket.doorCode}
                                  </span>
                                )}
                                {ticket.model && (
                                  <span className="text-slate-600">موديل: {ticket.model}</span>
                                )}
                              </div>
                              {ticket.doorDimensions && (
                                <span className="font-mono text-slate-500" dir="ltr">
                                  {ticket.doorDimensions}
                                </span>
                              )}
                            </>
                          ) : (
                            <span className="font-semibold text-slate-700">
                              العيب عام لكافة درف أمر التشغيل (غير مقترن بباب فردي محدد)
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Defect Description Box */}
                      <div className="p-3 rounded-lg bg-rose-50/70 border border-rose-200 text-xs space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-rose-900 flex items-center gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                            <span>نوع العيب: {ticket.defectType}</span>
                          </span>
                        </div>
                        <p className="text-rose-950 font-medium leading-relaxed pr-5">
                          {ticket.defectDescription}
                        </p>
                      </div>

                      {/* Resolution Notes (if available) */}
                      {ticket.resolutionNotes && (
                        <div className="p-3 rounded-lg bg-emerald-50/70 border border-emerald-200 text-xs space-y-1">
                          <span className="font-bold text-emerald-900 flex items-center gap-1.5">
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                            <span>إجراءات وملاحظات الإصلاح المنفذة:</span>
                          </span>
                          <p className="text-emerald-950 font-medium leading-relaxed pr-5">
                            {ticket.resolutionNotes}
                          </p>
                          {ticket.completedAt && (
                            <div className="text-[10px] text-emerald-700/80 pr-5">
                              تاريخ الإنجاز: {new Date(ticket.completedAt).toLocaleString("ar-SA")}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Cancellation Reason (if cancelled) */}
                      {ticket.cancellationReason && (
                        <div className="p-3 rounded-lg bg-slate-100 border border-slate-200 text-xs space-y-1">
                          <span className="font-bold text-slate-800">سبب إلغاء التذكرة:</span>
                          <p className="text-slate-700">{ticket.cancellationReason}</p>
                        </div>
                      )}

                      {/* Status Alerts & Next Step Guidance */}
                      {ticket.status === "completed" && (
                            <div className="p-2.5 rounded-lg bg-purple-50 border border-purple-200 text-xs text-purple-900 flex items-center gap-2">
                              <Clock className="w-4 h-4 text-purple-600 shrink-0" />
                              <span>
                                أعمال الإصلاح مكتملة بنجاح. الباب الآن بانتظار إعادة الفحص من قِبل مدير الإنتاج لاعتماد الجودة رسمياً.
                              </span>
                            </div>
                          )}

                      {ticket.status === "verified" && (
                            <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2">
                              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                              <span>
                                تم فحص الباب واعتماده بنجاح من قِبل مدير الإنتاج واجتياز تدقيق الجودة.
                              </span>
                            </div>
                          )}

                      {/* Action Buttons */}
                      <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                        <div className="text-[11px] text-slate-500">
                          {!canAct && (ticket.status === "assigned" || ticket.status === "in_progress") && (
                            <span className="text-amber-700">
                              * يتطلب صلاحية {teamInfo?.nameAr ?? ticket.responsibleTeam} أو إدارة الإنتاج لتحديث حالة الإصلاح.
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          {ticket.status === "assigned" && (
                            <Button
                              size="sm"
                              onClick={() => startRepairMutation.mutate({ ticketId: ticket.id })}
                              disabled={!canAct || startRepairMutation.isPending}
                              className="gap-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-2xs"
                            >
                              <Play className="w-3.5 h-3.5" />
                              <span>بدء أعمال الإصلاح</span>
                            </Button>
                          )}

                          {ticket.status === "in_progress" && (
                            <Button
                              size="sm"
                              onClick={() => {
                                setCompleteModalTicket({
                                  id: ticket.id,
                                  ticketNumber: ticket.ticketNumber,
                                  defectDescription: ticket.defectDescription,
                                });
                                setResolutionNotes("");
                              }}
                              disabled={!canAct}
                              className="gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-2xs"
                            >
                              <CheckSquare className="w-3.5 h-3.5" />
                              <span>إنهاء الإصلاح وتسجيل الملاحظات</span>
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </>
    )}
      </div>

      {packingPrint && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs print:static print:inset-auto print:bg-white print:p-0">
          <style>{`
            @media print {
              body * { visibility: hidden !important; }
              .packing-print-root, .packing-print-root * { visibility: visible !important; }
              .packing-print-root { position: absolute; left: 0; top: 0; width: 100%; background: white; }
              .packing-label {
                width: 100mm;
                height: 60mm;
                break-after: page;
                page-break-after: always;
                overflow: hidden;
              }
              .packing-label:last-child { break-after: auto; page-break-after: auto; }
              @page { size: 100mm 60mm; margin: 0; }
            }
          `}</style>
          <div className="packing-print-root bg-white rounded-2xl max-w-3xl w-full p-6 space-y-4 shadow-2xl border border-slate-200 text-right max-h-[85vh] overflow-y-auto print:max-h-none print:overflow-visible print:shadow-none print:border-0 print:p-0 print:rounded-none">
            <div className="flex items-start justify-between print:hidden">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Package className="w-5 h-5 text-purple-700" />
                  <span>ملصقات التغليف النهائي</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  ملصق لكل باب: رقم الطلب وهوية الباب والمقاس. لا تُطبع بيانات العميل.
                </p>
              </div>
              <Button variant="outline" size="sm" onClick={() => setPackingPrint(null)}>
                إغلاق
              </Button>
            </div>
            {packingPrint.stickers.length === 0 ? (
              <p className="text-sm text-slate-600 print:hidden">لا توجد أبواب مسجلة لهوية الملصق.</p>
            ) : (
              <div className="space-y-3">
                {packingPrint.stickers.map((sticker) => (
                  <article
                    key={sticker.doorId}
                    className="packing-label border border-slate-300 rounded-xl p-3 flex items-stretch justify-between gap-3 bg-white"
                  >
                    <div className="space-y-1 text-xs text-slate-800 min-w-0">
                      <div className="font-bold text-sm text-slate-900">سنديان للأبواب</div>
                      <div className="font-mono font-bold" dir="ltr">{sticker.canonicalNumber}</div>
                      <div className="font-bold">{sticker.positionLabel}</div>
                      <div>
                        <span className="text-slate-500">هوية الباب: </span>
                        <strong className="font-mono" dir="ltr">{sticker.doorId}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500">المقاس: </span>
                        <strong dir="ltr">{sticker.sizeLabel}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500">اللون: </span>
                        <strong>{sticker.color}</strong>
                      </div>
                      {sticker.openingType && (
                        <div>
                          <span className="text-slate-500">نوع الفتح: </span>
                          <strong>{sticker.openingType}</strong>
                        </div>
                      )}
                      {sticker.direction && (
                        <div>
                          <span className="text-slate-500">الاتجاه: </span>
                          <strong>{sticker.direction}</strong>
                        </div>
                      )}
                    </div>
                    {packingPrint.qr[sticker.doorId] && (
                      <img
                        src={packingPrint.qr[sticker.doorId]}
                        alt=""
                        className="w-16 h-16 shrink-0"
                      />
                    )}
                  </article>
                ))}
              </div>
            )}
            <div className="flex justify-end print:hidden">
              <Button
                size="sm"
                onClick={() => window.print()}
                disabled={packingPrint.stickers.length === 0}
                className="gap-1.5 bg-slate-900 text-white"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>طباعة الملصقات</span>
              </Button>
            </div>
          </div>
        </div>
      )}
      {/* ── Temporary Cutting Stickers Modal (Customer Rule R23) ── */}
      {cuttingStickerModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 space-y-4 shadow-2xl border border-slate-200 text-right animate-in fade-in zoom-in-95 duration-150 max-h-[85vh] overflow-y-auto">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Scissors className="w-5 h-5 text-amber-700" />
                  <span>ملصقات القص المؤقتة — أمر {cuttingStickerModal.woNumber}</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  وفق معايير المصنع: ملصق مؤقت يوضع على الدرفة بعد القص مباشرةً ويحتوي على رقم الطلب ورقم الدرفة والمقاس.
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCuttingStickerModal(null)}
              >
                إغلاق
              </Button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              {cuttingStickerModal.doors.map((door, idx) => (
                <div
                  key={idx}
                  className="p-3.5 rounded-xl border border-slate-300 bg-amber-50/30 text-xs space-y-2 font-mono"
                >
                  <div className="flex items-center justify-between border-b border-slate-200 pb-1.5 font-bold">
                    <span className="text-amber-900">سنديان للأبواب</span>
                    <span className="text-slate-700">{cuttingStickerModal.woNumber}</span>
                  </div>
                  <div className="space-y-1 text-slate-800">
                    <div className="flex justify-between">
                      <span className="text-slate-500 font-sans">كود الدرفة:</span>
                      <strong>{door.code || `D-${idx + 1}`}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500 font-sans">المقاس (عرض × ارتفاع):</span>
                      <strong dir="ltr">{door.width} × {door.height} cm</strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500 font-sans">الاتجاه:</span>
                      <span>{door.direction === "right" ? "يمين" : door.direction === "left" ? "يسار" : "—"}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500 font-sans">اللون:</span>
                      <span>{door.doorColor || "—"}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex justify-end pt-2">
              <Button
                size="sm"
                onClick={() => window.print()}
                className="gap-1.5 bg-slate-900 text-white"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>طباعة الملصقات</span>
              </Button>
            </div>
          </div>
        </div>
      )}
      {completeDraft && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-2xl border border-slate-200 text-right">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">إتمام مهمة {completeDraft.teamName}</h3>
                <p className="text-xs text-slate-500 mt-1">
                  ملاحظة الفريق اختيارية. تُحفظ مع المهمة وتظهر لبقية الأقسام.
                </p>
              </div>
              <Button variant="outline" size="sm" onClick={() => setCompleteDraft(null)}>
                إلغاء
              </Button>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-800" htmlFor="task-completion-note">
                ملاحظة الفريق
              </label>
              <Textarea
                id="task-completion-note"
                value={completeDraft.notes}
                maxLength={TASK_COMPLETION_NOTE_MAX}
                onChange={(event) =>
                  setCompleteDraft((current) =>
                    current ? { ...current, notes: event.target.value.slice(0, TASK_COMPLETION_NOTE_MAX) } : current
                  )
                }
                placeholder="ملاحظة اختيارية عن التنفيذ"
                rows={4}
                className="text-xs leading-relaxed"
              />
              <p className="text-[11px] text-slate-500">
                {completeDraft.notes.length} / {TASK_COMPLETION_NOTE_MAX}
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <Button variant="outline" size="sm" onClick={() => setCompleteDraft(null)}>
                إلغاء
              </Button>
              <Button
                size="sm"
                disabled={completeTaskMutation.isPending}
                onClick={() =>
                  completeTaskMutation.mutate(
                    completeTaskInput({
                      workOrderId: completeDraft.workOrderId,
                      deptId: completeDraft.deptId,
                      notes: completeDraft.notes,
                    })
                  )
                }
                className="gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
              >
                <Check className="w-4 h-4" />
                <span>{completeTaskMutation.isPending ? "جارٍ الحفظ..." : "تأكيد الإتمام"}</span>
              </Button>
            </div>
          </div>
        </div>
      )}
      {/* ── Complete Repair Modal ─────────────────────────────────── */}
      {completeModalTicket && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-2xl border border-slate-200 text-right animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Wrench className="w-5 h-5 text-emerald-600" />
                  <span>إنهاء أعمال الإصلاح — تذكرة {completeModalTicket.ticketNumber}</span>
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  توثيق ما تم تنفيذه فعلياً لمعالجة العيب قبل إحالة التذكرة لإعادة الفحص من مدير الإنتاج.
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setCompleteModalTicket(null);
                  setResolutionNotes("");
                }}
              >
                إلغاء
              </Button>
            </div>

            <div className="p-3 rounded-lg bg-amber-50/70 border border-amber-200 text-xs">
              <span className="font-bold text-amber-900">العيب المسجل:</span>
              <p className="text-amber-950 mt-0.5">{completeModalTicket.defectDescription}</p>
            </div>

            <div className="space-y-1.5 text-right">
              <label className="text-xs font-bold text-slate-800">
                ملاحظات وإجراءات الإصلاح المنفذة <span className="text-rose-500">*</span>
              </label>
              <Textarea
                value={resolutionNotes}
                onChange={(e) => setResolutionNotes(e.target.value)}
                placeholder="اكتب بالتفصيل ما تم تنفيذه (مثل: تمت إعادة صنفرة السطح وكبس شريط القشاط حرارياً وضبط خلوص الحلق...)"
                rows={4}
                className="text-xs leading-relaxed"
              />
              <p className="text-[11px] text-slate-500">
                تسجيل الملاحظات الفنية إلزامي لضمان جودة التدقيق وسجل الإصلاحات.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setCompleteModalTicket(null);
                  setResolutionNotes("");
                }}
              >
                إلغاء
              </Button>
              <Button
                size="sm"
                disabled={!resolutionNotes.trim() || completeRepairMutation.isPending}
                onClick={() =>
                  completeRepairMutation.mutate({
                    ticketId: completeModalTicket.id,
                    resolutionNotes: resolutionNotes.trim(),
                  })
                }
                className="gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
              >
                <Check className="w-4 h-4" />
                <span>{completeRepairMutation.isPending ? "جارٍ الحفظ..." : "تأكيد إنجاز الإصلاح"}</span>
              </Button>
            </div>
          </div>
        </div>
      )}
    </StaffLayout>
  );
}
