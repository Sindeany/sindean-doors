// ============================================================
// CreateWorkOrderWizard - نموذج إنشاء أمر تشغيل جديد
// 4 خطوات: بيانات PO → إضافة الأبواب → توزيع الأقسام → المراجعة
// ============================================================
import { useState, useCallback, useEffect, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  X,
  ChevronRight,
  ChevronLeft,
  Check,
  Plus,
  Trash2,
  Building2,
  Phone,
  User,
  CalendarDays,
  FileText,
  Hash,
  DoorOpen,
  AlertTriangle,
  Zap,
  Star,
  Copy,
  RefreshCw,
  Package,
  Settings,
  Frame,
  CheckSquare,
  Wrench,
  ArrowRight,
  Info,
  ChevronDown,
  ChevronUp,
  Layers,
  Send,
  Sparkles,
  Warehouse,
  ShieldAlert,
  ShieldCheck,
  TrendingDown,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import type {
  DoorItem,
  DeptTask,
  WorkOrder,
  DeptId,
  Priority,
} from "@/pages/admin/AdminWorkOrders";
import { DEPARTMENTS } from "@/pages/admin/AdminWorkOrders";
import {
  assertSubmittableOrderId,
  isWorkOrderEligibleOrder,
  orderSelectionError,
  parseOrderIdInput,
  selectedOrderId,
} from "@/components/admin/workOrderLink";
import type { ManufactureConfirmationGroup } from "@shared/manufacture-confirmations";
import {
  commercialManufacturingBlock,
  CONFIRMED_FRAME_TYPES,
  confirmationGroupsFromDoors,
  doorAfterConfigurationEdit,
  formAfterOrderSelection,
  readLivePrefillOrderId,
  submissionOrderId,
  unconfirmedCommercialManufacture,
  wizardMayStartMutation,
  wizardMutationUiEffects,
  type WizardSession,
} from "@/pages/admin/workOrderPrefill";


// ─── أنواع النموذج ────────────────────────────────────────────
interface WizardFormData {
  // الخطوة 1: بيانات PO
  orderId: number | null;
  poNumber: string;
  distributorName: string;
  distributorPhone: string;
  supervisorName: string;
  startDate: string;
  dueDate: string;
  priority: Priority;
  orderType: "standard" | "custom";
  notes: string;
  // الخطوة 2: الأبواب
  doors: DoorItem[];
  // الخطوة 3: توزيع الأقسام (يُحسب تلقائياً)
  deptTasks: DeptTask[];
}

// ─── باب جديد بلا قيم افتراضية ────────────────────────────────
// مواصفات الباب (الموديل والمقاس واللون والقفل والمفصلات والكمية) تُشتق من الطلب المعتمد على
// الخادم وتُعرض للقراءة فقط. تأكيدات التصنيع (الاتجاه ونوع الإطار والحافة ولون الإطار) تبدأ فارغة
// ويجب اختيارها صراحة: لا يُرسل للخادم أي «أبيض» أو «يمين» أو «Standard» لم يختره الموظف.
const EMPTY_DOOR: DoorItem = {
  code: "",
  model: "",
  width: 0,
  height: 0,
  direction: "",
  frameType: "",
  edgeType: "",
  doorColor: "",
  frameColor: "",
  lockType: "",
  hingeType: "",
  quantity: 0,
  specialReqs: "",
};

// ─── خيارات الحقول ────────────────────────────────────────────
const MODELS = [
  "Classic 100",
  "Modern 200",
  "Elite 300",
  "Premium 400",
  "Royal 500",
  "Slim 600",
];
const COLORS = [
  "White",
  "Ivory",
  "Beige",
  "Light Grey",
  "Dark Grey",
  "Black",
  "Walnut",
  "Oak",
  "Teak",
  "Gold",
  "Bronze",
];
const LOCK_TYPES = [
  "Mortise",
  "Cylindrical",
  "Deadbolt",
  "Smart Lock",
  "Magnetic",
];
const HINGE_TYPES = ["3 مفصلات", "4 مفصلات", "مفصلات مخفية", "مفصلات بيانو"];

// ─── حساب توزيع الأقسام تلقائياً ─────────────────────────────
export function autoDistribute(
  doors: DoorItem[],
  startDate: string,
  dueDate: string
): DeptTask[] {
  const totalDoors = doors.reduce((s, d) => s + d.quantity, 0);
  if (totalDoors === 0) return [];

  const hasSpecial = doors.some(
    d => d.specialReqs && d.specialReqs.trim() !== ""
  );
  const hasFilm = doors.some(d => d.edgeType === "film");
  const uniqueColors = new Set(doors.map(d => d.doorColor)).size;

  // حساب التواريخ بناءً على المدة الكلية
  const start = new Date(startDate || new Date().toISOString().split("T")[0]);
  const end = new Date(
    dueDate || new Date(Date.now() + 14 * 86400000).toISOString().split("T")[0]
  );
  const totalMs = end.getTime() - start.getTime();

  function addDays(base: Date, days: number): string {
    const d = new Date(base.getTime() + days * 86400000);
    return d.toISOString().split("T")[0];
  }

  // توزيع الوقت بناءً على تسلسل العمليات الحقيقي للفرق الخمسة المعتمدة (DOMAIN_LEARNINGS.md):
  // 1. التلبيس والكبس (Laminating): البداية المستقلة للدرفة (25% من الوقت)
  // 2. القص (Cutting): قص فتحات العميل وإصدار ملصق القص (25% من الوقت)
  // 3. خط السي إن سي (Auto Line): مقاعد الكوالين وشريط ABS (25% من الوقت)
  // 4. الحلق والبرور (Frame & Architrave): مسار متوازٍ ومستقل تماماً (60% من الوقت)
  // 5. التغليف والفحص النهائي (Packing): فحص مدير الإنتاج وملصق التسليم (25% من الوقت)
  const totalDays = Math.max(4, Math.ceil(totalMs / 86400000));
  const lamDays = Math.max(1, Math.round(totalDays * 0.25));
  const cutDays = Math.max(1, Math.round(totalDays * 0.25));
  const autoDays = Math.max(1, Math.round(totalDays * 0.25));
  const frameDays = Math.max(1, Math.round(totalDays * 0.6));

  const lamStart = addDays(start, 0);
  const lamEnd = addDays(start, lamDays);

  const cutStart = lamEnd;
  const cutEnd = addDays(start, lamDays + cutDays);

  const autoStart = cutEnd;
  const autoEnd = addDays(start, lamDays + cutDays + autoDays);

  const frameStart = addDays(start, 0);
  const frameEnd = addDays(start, frameDays);

  const packStart = addDays(
    start,
    Math.min(totalDays - 1, Math.max(lamDays + cutDays + autoDays, frameDays))
  );
  const packEnd = end.toISOString().split("T")[0];

  const totalFrames = totalDoors;

  // مواصفات مُولَّدة تلقائياً
  const colorsList = Array.from(new Set(doors.map(d => d.doorColor))).join(
    "، "
  );
  const frameColorsList = Array.from(
    new Set(doors.map(d => d.frameColor))
  ).join("، ");
  const edgeTypes = Array.from(new Set(doors.map(d => d.edgeType))).join(" + ");
  const lockTypes = Array.from(new Set(doors.map(d => d.lockType))).join("، ");
  const hingeTypes = Array.from(new Set(doors.map(d => d.hingeType))).join(
    "، "
  );

  const tasks: DeptTask[] = [
    {
      deptId: "laminating",
      quantity: totalDoors,
      unit: "باب",
      specs: `ألوان: ${colorsList} · كبس وتلبيس الفيلم على الألواح الخام${hasFilm ? " (فيلم)" : ""}${hasSpecial ? " · متطلبات خاصة" : ""} · ${uniqueColors} لون مختلف`,
      assignedTo: "فريق التلبيس (الكبس)",
      startDate: lamStart,
      dueDate: lamEnd,
      status: "draft",
      completedQty: 0,
      notes: hasSpecial
        ? "⚠️ بعض الأبواب تحتوي على متطلبات خاصة — راجع جدول الأبواب"
        : undefined,
    },
    {
      deptId: "cutting",
      quantity: totalDoors,
      unit: "باب",
      specs: "قص الدرف حسب مقاسات فتحات العميل · طباعة ملصق القص المؤقت (R23)",
      assignedTo: "فريق القص",
      startDate: cutStart,
      dueDate: cutEnd,
      status: "draft",
      completedQty: 0,
    },
    {
      deptId: "auto_line",
      quantity: totalDoors,
      unit: "باب",
      specs: `تخريم مقاعد الكوالين والمفصلات · تركيب أشرطة الحواف ABS · كوالين: ${lockTypes} · مفصلات: ${hingeTypes}`,
      assignedTo: "فريق خط السي إن سي (Auto Line)",
      startDate: autoStart,
      dueDate: autoEnd,
      status: "draft",
      completedQty: 0,
    },
    {
      deptId: "frame_architrave",
      quantity: totalFrames,
      unit: "طقم",
      specs: `ألوان الإطارات: ${frameColorsList} · أنواع الإطارات: ${Array.from(new Set(doors.map(d => d.frameType))).join("، ")} · مسار مستقل متوازٍ`,
      assignedTo: "فريق الحلق والبرور",
      startDate: frameStart,
      dueDate: frameEnd,
      status: "draft",
      completedQty: 0,
    },
    {
      deptId: "packing",
      quantity: totalDoors,
      unit: "طقم",
      specs: "تجميع الدرف والحلوق والبرور · فحص مدير الإنتاج النهائي · طباعة ملصق التسليم النهائي",
      assignedTo: "فريق التغليف والفحص النهائي",
      startDate: packStart,
      dueDate: packEnd,
      status: "draft",
      completedQty: 0,
    },
  ];

  return tasks;
}

type CreationPreviewHeader = {
  canonicalNumber: string | null;
  customerName: string;
  customerPhone: string;
  notes: string | null;
};

// ─── ملخص المواصفات المشتقة على الخادم (للقراءة فقط) ───────────────────
type CreationPreviewView = {
  eligible: boolean;
  blockers: string[];
  totalDoors: number | null;
  activeWorkOrderDoors: number;
  remaining: number | null;
  spec: { model: string; width: number; height: number; doorColor: string | null; lockType: string | null; hingeType: string | null } | null;
  doorsRegistered: boolean;
  registeredDoorsConsistent: boolean;
  partialSplitAllowed: boolean | null;
  confirmationsRequired: boolean;
  confirmationsAllowed: boolean;
};

function ServerSpecBanner({
  loading,
  failed,
  preview,
}: {
  loading: boolean;
  failed: boolean;
  preview: CreationPreviewView | undefined;
}) {
  if (loading) {
    return <div className="mb-3 rounded-xl border border-gray-200 bg-gray-50 p-3 text-xs text-gray-600 text-right">جاري قراءة مواصفات الطلب المعتمد من الخادم...</div>;
  }
  if (failed || !preview) {
    return <div className="mb-3 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800 text-right">تعذر قراءة بيانات الطلب من الخادم. تأكد من تسجيل دخول موظف بدور admin أو production_manager.</div>;
  }
  return (
    <div className="mb-3 space-y-2 rounded-xl border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900 text-right">
      <div className="font-bold">المواصفات تُشتق من الطلب المعتمد على الخادم ولا تُعدَّل هنا</div>
      {preview.spec && (
        <div>
          الموديل: {preview.spec.model} · العرض: {preview.spec.width} · الطول: {preview.spec.height} (كما هي مخزنة في الطلب)
          {preview.spec.doorColor ? ` · اللون: ${preview.spec.doorColor}` : ""}
          {preview.spec.lockType ? ` · القفل: ${preview.spec.lockType}` : ""}
          {preview.spec.hingeType ? ` · المفصلات: ${preview.spec.hingeType}` : ""}
        </div>
      )}
      {preview.totalDoors !== null && (
        <div>
          عدد أبواب العقد: {preview.totalDoors} · في أوامر نشطة: {preview.activeWorkOrderDoors} · المتبقي: {preview.remaining ?? "—"}
          (يُنشأ الأمر بالمتبقي كاملاً)
        </div>
      )}
      <div>
        {preview.confirmationsRequired
          ? "أكّد اتجاه الفتح ونوع الإطار ونوع الحافة ولون الإطار لكل باب؛ مجموع كميات الأبواب يجب أن يساوي عدد أبواب العقد."
          : preview.doorsRegistered && preview.registeredDoorsConsistent
            ? "هويات أبواب الطلب مسجلة مسبقاً ومتطابقة مع الطلب المعتمد: لا حاجة لإعادة إدخال التأكيدات، وتؤخذ من السجل."
            : "تأكيدات التصنيع سُجّلت مسبقاً ولا تُرسل مجدداً."}
      </div>
      {!preview.eligible && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-2 text-red-800">
          لا يمكن إصدار أمر التشغيل حالياً: {preview.blockers.join("؛ ")}
        </div>
      )}
    </div>
  );
}

// ─── مؤشر الخطوات ─────────────────────────────────────────────
const STEPS = [
  { id: 1, label: "بيانات الطلب", icon: <FileText className="w-4 h-4" /> },
  { id: 2, label: "جدول الأبواب", icon: <DoorOpen className="w-4 h-4" /> },
  { id: 3, label: "توزيع الأقسام", icon: <Layers className="w-4 h-4" /> },
  { id: 4, label: "المراجعة والتأكيد", icon: <Check className="w-4 h-4" /> },
];

// ─── خطوة 1: بيانات PO ────────────────────────────────────────
function Step1POData({
  data,
  onChange,
  orderLocked,
  header,
  headerLoading,
}: {
  data: WizardFormData;
  onChange: (updates: Partial<WizardFormData>) => void;
  orderLocked: boolean;
  header: CreationPreviewHeader | null;
  headerLoading: boolean;
}) {
  const { data: orders = [], isLoading, isError } = trpc.orders.list.useQuery(undefined);
  const linkableOrders = orders.filter(order => isWorkOrderEligibleOrder(order));

  return (
    <div className="space-y-6">
      <div className="bg-blue-50 border border-blue-100 rounded-2xl p-4 flex items-start gap-3">
        <Info className="w-4 h-4 text-blue-500 flex-shrink-0 mt-0.5" />
        <p className="text-sm text-blue-700">
          اختر الطلب التجاري القائم أولاً. لن يُقبل أمر التشغيل بدون رقم طلب صالح.
        </p>
      </div>

      <div>
        <label className="block text-sm font-bold text-gray-700 mb-1.5">
          الطلب التجاري المرتبط <span className="text-red-500">*</span>
        </label>
        {isError ? (
          <p className="text-sm text-red-600">
            تعذر تحميل الطلبات. سجّل الدخول كمدير ثم أعد فتح النموذج.
          </p>
        ) : (
          <select
            value={data.orderId == null ? "" : String(data.orderId)}
            onChange={e => onChange({ orderId: parseOrderIdInput(e.target.value) })}
            disabled={isLoading || orderLocked}
            className="w-full px-3 py-2.5 text-sm border border-gray-200 rounded-xl bg-white text-right focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="">
              {isLoading ? "جارٍ تحميل الطلبات..." : "اختر الطلب التجاري"}
            </option>
            {data.orderId != null &&
              !linkableOrders.some(order => order.id === data.orderId) && (
                <option value={data.orderId}>طلب #{data.orderId}</option>
              )}
            {linkableOrders.map(order => (
              <option key={order.id} value={order.id}>
                #{order.id}
                {order.canonicalNumber ? ` · ${order.canonicalNumber}` : ""}
                {" — "}
                {order.customerName}
              </option>
            ))}
          </select>
        )}
        {orderLocked && (
          <p className="text-xs text-gray-600 mt-2">
            الطلب مثبت لهذه الجلسة. لإصدار أمر تشغيل لطلب آخر، أغلق النموذج ثم افتح الطلب المطلوب.
          </p>
        )}
        {!isLoading && !isError && linkableOrders.length === 0 && (
          <p className="text-xs text-amber-700 mt-2">
            لا توجد طلبات تجارية مؤهلة. أنشئ الطلب التجاري أولاً ثم عُد لإصدار أمر التشغيل.
          </p>
        )}
      </div>

      {/* بيانات الطلب المعتمد: تُقرأ من الخادم ولا يُعاد إدخالها */}
      <div className="rounded-2xl border border-gray-200 bg-gray-50 p-4 text-right">
        <div className="flex items-center gap-2 mb-2 text-sm font-bold text-gray-700">
          <Building2 className="w-4 h-4 text-gray-500" />
          بيانات الطلب المعتمد (للقراءة فقط — مصدرها الطلب التجاري على الخادم)
        </div>
        {data.orderId == null ? (
          <p className="text-xs text-gray-500">اختر الطلب التجاري لعرض بياناته.</p>
        ) : headerLoading ? (
          <p className="text-xs text-gray-500">جارٍ قراءة بيانات الطلب من الخادم...</p>
        ) : !header ? (
          <p className="text-xs text-red-700">
            تعذر قراءة بيانات الطلب من الخادم. لا تُستخدم قيم محلية أو افتراضية بدلاً منها.
          </p>
        ) : (
          <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
            <div>
              <dt className="text-xs text-gray-500 flex items-center gap-1"><Hash className="w-3 h-3" /> رقم الطلب (يصبح مرجع أمر التشغيل)</dt>
              <dd className="font-bold text-gray-900" dir="ltr">{header.canonicalNumber ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-xs text-gray-500 flex items-center gap-1"><User className="w-3 h-3" /> العميل</dt>
              <dd className="font-bold text-gray-900">{header.customerName || "—"}</dd>
            </div>
            <div>
              <dt className="text-xs text-gray-500 flex items-center gap-1"><Phone className="w-3 h-3" /> الجوال</dt>
              <dd className="font-bold text-gray-900" dir="ltr">{header.customerPhone || "—"}</dd>
            </div>
            {header.notes && (
              <div className="sm:col-span-3">
                <dt className="text-xs text-gray-500">ملاحظات الطلب التجاري</dt>
                <dd className="text-gray-800 whitespace-pre-wrap">{header.notes}</dd>
              </div>
            )}
          </dl>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-sm font-bold text-gray-700 mb-1.5">
            المشرف المسؤول (اختياري)
          </label>
          <div className="relative">
            <User className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <Input
              value={data.supervisorName}
              onChange={e => onChange({ supervisorName: e.target.value })}
              placeholder="اسم المشرف على التنفيذ"
              maxLength={255}
              className="pr-9 text-right"
            />
          </div>
        </div>
      </div>

      {/* Dates */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-sm font-bold text-gray-700 mb-1.5">
            تاريخ بدء الإنتاج <span className="text-red-500">*</span>
          </label>
          <div className="relative">
            <CalendarDays className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <Input
              type="date"
              value={data.startDate}
              onChange={e => onChange({ startDate: e.target.value })}
              className="pr-9 text-right"
            />
          </div>
        </div>
        <div>
          <label className="block text-sm font-bold text-gray-700 mb-1.5">
            الموعد النهائي للتسليم <span className="text-red-500">*</span>
          </label>
          <div className="relative">
            <CalendarDays className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <Input
              type="date"
              value={data.dueDate}
              onChange={e => onChange({ dueDate: e.target.value })}
              className="pr-9 text-right"
            />
          </div>
        </div>
      </div>

      {/* Priority + Type */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-sm font-bold text-gray-700 mb-2">
            الأولوية
          </label>
          <div className="flex gap-2">
            {(["normal", "urgent", "vip"] as Priority[]).map(p => {
              const cfg = {
                normal: {
                  label: "عادي",
                  color: "oklch(0.50 0.16 250)",
                  bg: "oklch(0.95 0.03 250)",
                },
                urgent: {
                  label: "عاجل",
                  color: "oklch(0.50 0.16 25)",
                  bg: "oklch(0.95 0.03 25)",
                },
                vip: {
                  label: "VIP",
                  color: "oklch(0.50 0.16 60)",
                  bg: "oklch(0.95 0.03 60)",
                },
              }[p];
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => onChange({ priority: p })}
                  className="flex-1 py-2 rounded-xl text-sm font-bold border-2 transition-all"
                  style={
                    data.priority === p
                      ? {
                          background: cfg.bg,
                          borderColor: cfg.color,
                          color: cfg.color,
                        }
                      : {
                          background: "white",
                          borderColor: "#E5E7EB",
                          color: "#6B7280",
                        }
                  }
                >
                  {p === "urgent" && (
                    <Zap className="w-3.5 h-3.5 inline ml-1" />
                  )}
                  {p === "vip" && <Star className="w-3.5 h-3.5 inline ml-1" />}
                  {cfg.label}
                </button>
              );
            })}
          </div>
        </div>
        <div>
          <label className="block text-sm font-bold text-gray-700 mb-2">
            نوع الطلب
          </label>
          <div className="flex gap-2">
            {(["standard", "custom"] as const).map(t => (
              <button
                key={t}
                type="button"
                onClick={() => onChange({ orderType: t })}
                className="flex-1 py-2 rounded-xl text-sm font-bold border-2 transition-all"
                style={
                  data.orderType === t
                    ? {
                        background: "oklch(0.95 0.03 160)",
                        borderColor: "oklch(0.50 0.16 160)",
                        color: "oklch(0.38 0.06 160)",
                      }
                    : {
                        background: "white",
                        borderColor: "#E5E7EB",
                        color: "#6B7280",
                      }
                }
              >
                {t === "standard" ? "قياسي" : "مخصص"}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Notes */}
      <div>
        <label className="block text-sm font-bold text-gray-700 mb-1.5">
          ملاحظات خاصة
        </label>
        <textarea
          value={data.notes}
          onChange={e => onChange({ notes: e.target.value })}
          placeholder="أي ملاحظات أو متطلبات خاصة بهذا الطلب..."
          rows={3}
          className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl bg-white text-right resize-none focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
      </div>
    </div>
  );
}

// ─── خطوة 2: جدول الأبواب ─────────────────────────────────────
function catalogOptions(catalog: readonly string[], current: string): string[] {
  if (current && !catalog.includes(current)) return [current, ...catalog];
  return [...catalog];
}

type ServerDoorSpec = {
  model: string;
  width: number;
  height: number;
  doorColor: string | null;
  lockType: string | null;
  hingeType: string | null;
};

/** The read-only fields of a door row, copied exactly from the approved order spec on the server. */
export function derivedDoorFields(spec: ServerDoorSpec): Pick<
  DoorItem,
  "model" | "width" | "height" | "doorColor" | "lockType" | "hingeType"
> {
  return {
    model: spec.model,
    width: spec.width,
    height: spec.height,
    doorColor: spec.doorColor ?? "",
    lockType: spec.lockType ?? "",
    hingeType: spec.hingeType ?? "",
  };
}

function Step2Doors({
  data,
  onChange,
  onManufacturingDimensionEdit,
  explicitSpecs,
  serverSpec,
}: {
  data: WizardFormData;
  onChange: (updates: Partial<WizardFormData>) => void;
  onManufacturingDimensionEdit?: () => void;
  explicitSpecs?: boolean;
  serverSpec?: ServerDoorSpec | null;
}) {
  const [expandedIdx, setExpandedIdx] = useState<number | null>(0);

  function addDoor() {
    const idx = data.doors.length + 1;
    const newDoor: DoorItem = {
      ...EMPTY_DOOR,
      code: `D-${String(idx).padStart(3, "0")}`,
      ...(serverSpec ? derivedDoorFields(serverSpec) : {}),
      ...unconfirmedCommercialManufacture(),
    };
    onChange({ doors: [...data.doors, newDoor] });
    setExpandedIdx(data.doors.length);
  }

  function removeDoor(i: number) {
    const updated = data.doors.filter((_, idx) => idx !== i);
    onChange({ doors: updated });
    setExpandedIdx(null);
  }

  function updateDoor(i: number, updates: Partial<DoorItem>) {
    const updated = data.doors.map((d, idx) =>
      idx === i ? doorAfterConfigurationEdit(d, updates, explicitSpecs === true) : d
    );
    onChange({ doors: updated });
  }

  function duplicateDoor(i: number) {
    const src = data.doors[i];
    const newDoor: DoorItem = {
      ...src,
      code: `D-${String(data.doors.length + 1).padStart(3, "0")}`,
    };
    const updated = [...data.doors];
    updated.splice(i + 1, 0, newDoor);
    onChange({ doors: updated });
    setExpandedIdx(i + 1);
    toast.success("تم نسخ الباب");
  }

  const totalDoors = data.doors.reduce((s, d) => s + d.quantity, 0);

  return (
    <div className="space-y-4">
      {/* Summary bar */}
      <div className="flex items-center justify-between bg-gray-50 rounded-2xl p-4">
        <div className="flex items-center gap-4">
          <div className="text-center">
            <div className="text-2xl font-bold text-gray-900">
              {data.doors.length}
            </div>
            <div className="text-xs text-gray-400">موديل</div>
          </div>
          <div className="w-px h-10 bg-gray-200" />
          <div className="text-center">
            <div
              className="text-2xl font-bold"
              style={{ color: "oklch(0.50 0.16 250)" }}
            >
              {totalDoors}
            </div>
            <div className="text-xs text-gray-400">باب إجمالي</div>
          </div>
          {data.doors.some(d => d.specialReqs) && (
            <>
              <div className="w-px h-10 bg-gray-200" />
              <div className="flex items-center gap-1.5 text-amber-600">
                <AlertTriangle className="w-4 h-4" />
                <span className="text-sm font-medium">
                  {data.doors.filter(d => d.specialReqs).length} متطلبات خاصة
                </span>
              </div>
            </>
          )}
        </div>
        <Button
          type="button"
          onClick={addDoor}
          className="gap-2"
          style={{ background: "oklch(0.38 0.06 160)" }}
        >
          <Plus className="w-4 h-4" />
          إضافة باب
        </Button>
      </div>

      {data.doors.length === 0 && (
        <div className="text-center py-12 bg-gray-50 rounded-2xl border-2 border-dashed border-gray-200">
          <DoorOpen className="w-10 h-10 text-gray-300 mx-auto mb-3" />
          <p className="text-gray-500 font-medium">لم تُضف أي أبواب بعد</p>
          <p className="text-sm text-gray-400 mt-1">
            اضغط "إضافة باب" لبدء جدول الأبواب
          </p>
        </div>
      )}

      {/* Door Cards */}
      <div className="space-y-3">
        {data.doors.map((door, i) => {
          const isOpen = expandedIdx === i;
          return (
            <motion.div
              key={i}
              layout
              className="border border-gray-200 rounded-2xl overflow-hidden bg-white"
            >
              {/* Door Header */}
              <div
                className="flex items-center gap-3 p-4 cursor-pointer hover:bg-gray-50 transition-colors"
                onClick={() => setExpandedIdx(isOpen ? null : i)}
              >
                <div
                  className="w-8 h-8 rounded-xl flex items-center justify-center text-sm font-bold text-white flex-shrink-0"
                  style={{ background: "oklch(0.50 0.16 250)" }}
                >
                  {i + 1}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-gray-900 text-sm">
                      {door.code || `باب ${i + 1}`}
                    </span>
                    {door.model && (
                      <span className="text-xs text-gray-500">
                        {door.model}
                      </span>
                    )}
                    <span className="text-xs text-gray-400">
                      {door.width}×{door.height} سم
                    </span>
                    <Badge variant="outline" className="text-xs">
                      {door.direction === "right" ? "يمين" : door.direction === "left" ? "يسار" : "اتجاه غير مؤكد"}
                    </Badge>
                    <Badge
                      variant="outline"
                      className={`text-xs ${door.edgeType === "ABS" ? "border-green-200 text-green-700" : door.edgeType === "film" ? "border-orange-200 text-orange-700" : "border-amber-200 text-amber-700"}`}
                    >
                      {door.edgeType === "ABS" ? "ABS" : door.edgeType === "film" ? "فيلم" : "حافة غير مؤكدة"}
                    </Badge>
                    {door.specialReqs && (
                      <span className="text-xs text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full">
                        متطلبات خاصة
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-gray-400 mt-0.5">
                    {door.doorColor} · {door.lockType} · {door.hingeType}
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  <div className="text-center">
                    <div className="text-lg font-bold text-gray-900">
                      {door.quantity}
                    </div>
                    <div className="text-[10px] text-gray-400">باب</div>
                  </div>
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      duplicateDoor(i);
                    }}
                    className="p-1.5 rounded-lg hover:bg-blue-50 text-gray-400 hover:text-blue-600 transition-colors"
                    title="نسخ"
                  >
                    <Copy className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      removeDoor(i);
                    }}
                    className="p-1.5 rounded-lg hover:bg-red-50 text-gray-400 hover:text-red-500 transition-colors"
                    title="حذف"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                  {isOpen ? (
                    <ChevronUp className="w-4 h-4 text-gray-400" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-gray-400" />
                  )}
                </div>
              </div>

              {/* Door Details (Expanded) */}
              <AnimatePresence>
                {isOpen && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.2 }}
                    className="overflow-hidden"
                  >
                    <div className="px-4 pb-4 border-t border-gray-100 pt-4 bg-gray-50">
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                        {/* Code */}
                        <div>
                          <label className="block text-xs font-bold text-gray-600 mb-1">
                            كود الباب
                          </label>
                          <Input
                            value={door.code}
                            onChange={e =>
                              updateDoor(i, { code: e.target.value })
                            }
                            placeholder="D-001"
                            className="text-sm text-right"
                            dir="ltr"
                          />
                        </div>
                        {/* Model */}
                        <div>
                          <label className="block text-xs font-bold text-gray-600 mb-1">
                            الموديل
                          </label>
                          <select
                            value={door.model}
                            disabled
                            title="يُشتق من الطلب المعتمد على الخادم"
                            onChange={e =>
                              updateDoor(i, { model: e.target.value })
                            }
                            className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg bg-white text-right appearance-none focus:outline-none focus:ring-2 focus:ring-blue-500"
                          >
                            <option value="">اختر...</option>
                            {catalogOptions(MODELS, door.model).map(m => (
                              <option key={m} value={m}>
                                {m}
                              </option>
                            ))}
                          </select>
                        </div>
                        {/* Width */}
                        <div>
                          <label className="block text-xs font-bold text-gray-600 mb-1">
                            العرض (سم)
                          </label>
                          <Input
                            type="number"
                            value={door.width}
                            disabled
                            title="يُشتق من الطلب المعتمد على الخادم"
                            onChange={e => {
                              updateDoor(i, { width: Number(e.target.value) });
                              onManufacturingDimensionEdit?.();
                            }}
                            min={60}
                            max={150}
                            className="text-sm text-right"
                          />
                        </div>
                        {/* Height */}
                        <div>
                          <label className="block text-xs font-bold text-gray-600 mb-1">
                            الارتفاع (سم)
                          </label>
                          <Input
                            type="number"
                            value={door.height}
                            disabled
                            title="يُشتق من الطلب المعتمد على الخادم"
                            onChange={e => {
                              updateDoor(i, { height: Number(e.target.value) });
                              onManufacturingDimensionEdit?.();
                            }}
                            min={180}
                            max={260}
                            className="text-sm text-right"
                          />
                        </div>
                        {/* Direction */}
                        <div>
                          <label className="block text-xs font-bold text-gray-600 mb-1">
                            الاتجاه
                            {explicitSpecs && door.direction !== "right" && door.direction !== "left" && (
                              <span className="text-amber-700"> — غير مؤكد</span>
                            )}
                          </label>
                          <div className="flex gap-2">
                            {(["right", "left"] as const).map(d => (
                              <button
                                key={d}
                                type="button"
                                onClick={() => updateDoor(i, { direction: d })}
                                className="flex-1 py-2 text-xs font-bold rounded-lg border-2 transition-all"
                                style={
                                  door.direction === d
                                    ? {
                                        background: "oklch(0.95 0.03 250)",
                                        borderColor: "oklch(0.50 0.16 250)",
                                        color: "oklch(0.38 0.08 250)",
                                      }
                                    : {
                                        background: "white",
                                        borderColor: "#E5E7EB",
                                        color: "#6B7280",
                                      }
                                }
                              >
                                {d === "right" ? "← يمين" : "يسار →"}
                              </button>
                            ))}
                          </div>
                        </div>
                        {/* Frame Type */}
                        <div>
                          <label className="block text-xs font-bold text-gray-600 mb-1">
                            نوع الإطار
                            {explicitSpecs && !door.frameType && (
                              <span className="text-amber-700"> — غير مؤكد</span>
                            )}
                          </label>
                          <select
                            value={door.frameType}
                            onChange={e =>
                              updateDoor(i, { frameType: e.target.value })
                            }
                            className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg bg-white text-right appearance-none focus:outline-none focus:ring-2 focus:ring-blue-500"
                          >
                            {explicitSpecs && <option value="">غير مؤكد — يلزم الاختيار</option>}
                            {CONFIRMED_FRAME_TYPES.map(f => (
                              <option key={f} value={f}>
                                {f}
                              </option>
                            ))}
                          </select>
                        </div>
                        {/* Edge Type */}
                        <div>
                          <label className="block text-xs font-bold text-gray-600 mb-1">
                            نوع الحافة
                            {explicitSpecs && door.edgeType !== "ABS" && door.edgeType !== "film" && (
                              <span className="text-amber-700"> — غير مؤكد</span>
                            )}
                          </label>
                          <div className="flex gap-2">
                            {(["ABS", "film"] as const).map(e => (
                              <button
                                key={e}
                                type="button"
                                onClick={() => updateDoor(i, { edgeType: e })}
                                className="flex-1 py-2 text-xs font-bold rounded-lg border-2 transition-all"
                                style={
                                  door.edgeType === e
                                    ? {
                                        background: "oklch(0.95 0.03 140)",
                                        borderColor: "oklch(0.50 0.16 140)",
                                        color: "oklch(0.38 0.08 140)",
                                      }
                                    : {
                                        background: "white",
                                        borderColor: "#E5E7EB",
                                        color: "#6B7280",
                                      }
                                }
                              >
                                {e === "ABS" ? "ABS" : "فيلم"}
                              </button>
                            ))}
                          </div>
                        </div>
                        {/* Door Color */}
                        <div>
                          <label className="block text-xs font-bold text-gray-600 mb-1">
                            لون الباب
                          </label>
                          <select
                            value={door.doorColor}
                            disabled
                            title="يُشتق من الطلب المعتمد على الخادم"
                            onChange={e =>
                              updateDoor(i, { doorColor: e.target.value })
                            }
                            className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg bg-white text-right appearance-none focus:outline-none focus:ring-2 focus:ring-blue-500"
                          >
                            <option value="">يلزم الاختيار</option>
                            {catalogOptions(COLORS, door.doorColor).map(c => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                        </div>
                        {/* Frame Color */}
                        <div>
                          <label className="block text-xs font-bold text-gray-600 mb-1">
                            لون الإطار
                          </label>
                          <select
                            value={door.frameColor}
                            onChange={e =>
                              updateDoor(i, { frameColor: e.target.value })
                            }
                            className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg bg-white text-right appearance-none focus:outline-none focus:ring-2 focus:ring-blue-500"
                          >
                            <option value="">يلزم الاختيار</option>
                            {catalogOptions(COLORS, door.frameColor).map(c => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                        </div>
                        {/* Lock */}
                        <div>
                          <label className="block text-xs font-bold text-gray-600 mb-1">
                            نوع القفل
                          </label>
                          <select
                            value={door.lockType}
                            disabled
                            title="يُشتق من الطلب المعتمد على الخادم"
                            onChange={e =>
                              updateDoor(i, { lockType: e.target.value })
                            }
                            className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg bg-white text-right appearance-none focus:outline-none focus:ring-2 focus:ring-blue-500"
                          >
                            <option value="">يلزم الاختيار</option>
                            {catalogOptions(LOCK_TYPES, door.lockType).map(l => (
                              <option key={l} value={l}>
                                {l}
                              </option>
                            ))}
                          </select>
                        </div>
                        {/* Hinge */}
                        <div>
                          <label className="block text-xs font-bold text-gray-600 mb-1">
                            نوع المفصلات
                          </label>
                          <select
                            value={door.hingeType}
                            disabled
                            title="يُشتق من الطلب المعتمد على الخادم"
                            onChange={e =>
                              updateDoor(i, { hingeType: e.target.value })
                            }
                            className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg bg-white text-right appearance-none focus:outline-none focus:ring-2 focus:ring-blue-500"
                          >
                            <option value="">يلزم الاختيار</option>
                            {catalogOptions(HINGE_TYPES, door.hingeType).map(h => (
                              <option key={h} value={h}>
                                {h}
                              </option>
                            ))}
                          </select>
                        </div>
                        {/* Quantity */}
                        <div>
                          <label className="block text-xs font-bold text-gray-600 mb-1">
                            الكمية
                          </label>
                          <Input
                            type="number"
                            value={door.quantity}
                            onChange={e =>
                              updateDoor(i, {
                                quantity: Math.max(1, Number(e.target.value)),
                              })
                            }
                            min={1}
                            className="text-sm text-right font-bold"
                          />
                        </div>
                        {/* Special Reqs */}
                        <div className="col-span-2 sm:col-span-3 lg:col-span-4">
                          <label className="block text-xs font-bold text-gray-600 mb-1">
                            متطلبات خاصة (اختياري)
                          </label>
                          <Input
                            value={door.specialReqs || ""}
                            onChange={e =>
                              updateDoor(i, { specialReqs: e.target.value })
                            }
                            placeholder="مثال: مقاومة حريق، عزل صوتي، رطوبة..."
                            className="text-sm text-right"
                          />
                        </div>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          );
        })}
      </div>

      {data.doors.length > 0 && (
        <button
          type="button"
          onClick={addDoor}
          className="w-full py-3 border-2 border-dashed border-gray-200 rounded-2xl text-sm font-medium text-gray-400 hover:border-blue-300 hover:text-blue-500 transition-all flex items-center justify-center gap-2"
        >
          <Plus className="w-4 h-4" />
          إضافة موديل آخر
        </button>
      )}
    </div>
  );
}

// ─── خطوة 3: توزيع الأقسام ────────────────────────────────────
function Step3Departments({
  data,
  onChange,
  orderId,
}: {
  data: WizardFormData;
  onChange: (updates: Partial<WizardFormData>) => void;
  orderId: number | null;
}) {
  function updateTask(deptId: DeptId, updates: Partial<DeptTask>) {
    const updated = data.deptTasks.map(t =>
      t.deptId === deptId ? { ...t, ...updates } : t
    );
    onChange({ deptTasks: updated });
  }
  const totalDoors = data.doors.reduce((s, d) => s + d.quantity, 0);

  // ── المواد: من لقطة BOM المعتمدة وحالة الحجز على الخادم فقط ─────────────
  // لا تُحسب المواد هنا بمعادلة محلية ولا من مخزون محفوظ في المتصفح: مصدر الحقيقة هو لقطة BOM
  // المعتمدة للطلب وحجوزاتها، وهو نفسه ما يستخدمه مكتب صرف المواد.
  const materials = trpc.materialRelease.deskDetails.useQuery(
    { orderId: orderId ?? 0 },
    { enabled: (orderId ?? 0) > 0, retry: false, refetchOnWindowFocus: false }
  );
  const snapshot = materials.data?.snapshot ?? null;
  const shortLines = snapshot ? snapshot.lines.filter(line => !line.isReserved) : [];
  const coverageGaps = materials.data?.coverageGaps ?? [];
  const materialsOk = snapshot !== null && shortLines.length === 0 && coverageGaps.length === 0;

  return (
    <div className="space-y-5">
      {/* ── لوحة المواد من الخادم ─────────────────────────────── */}
      <div
        className={`rounded-2xl border p-4 ${
          materialsOk ? "bg-green-50 border-green-100" : "bg-amber-50 border-amber-100"
        }`}
      >
        <div className="flex items-center gap-2 mb-3">
          {materialsOk ? (
            <ShieldCheck className="w-4 h-4 text-green-600" />
          ) : (
            <ShieldAlert className="w-4 h-4 text-amber-600" />
          )}
          <span className={`text-sm font-bold ${materialsOk ? "text-green-800" : "text-amber-900"}`}>
            {materials.isLoading
              ? "جارٍ قراءة لقطة BOM المعتمدة وحالة الحجز من الخادم..."
              : materials.isError
                ? "تعذر قراءة مواد الطلب من الخادم. لا تُعرض تقديرات محلية بدلاً منها."
                : !snapshot
                  ? "لم تُنشأ لقطة BOM لهذا الطلب بعد — تُنشأ وتُحجز موادها من مكتب صرف المواد"
                  : materialsOk
                    ? `جميع بنود لقطة BOM المعتمدة (${snapshot.lines.length}) محجوزة`
                    : `بنود غير محجوزة بالكامل: ${shortLines.length} من ${snapshot.lines.length}`}
          </span>
        </div>
        {snapshot && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {snapshot.lines.map(line => (
              <div
                key={line.snapshotLineId}
                className={`flex items-center gap-2 rounded-xl px-3 py-2 ${
                  line.isReserved ? "bg-white/70" : "bg-red-100/60"
                }`}
              >
                <div className={`w-2 h-2 rounded-full flex-shrink-0 ${line.isReserved ? "bg-green-500" : "bg-red-500"}`} />
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-bold text-gray-800 truncate">
                    {line.itemName} <span className="font-normal text-gray-500" dir="ltr">({line.itemCode})</span>
                  </div>
                  <div className="text-xs text-gray-500">
                    مطلوب: <span className="font-bold">{line.requiredQty}</span> {line.unit} · محجوز:{" "}
                    <span className={`font-bold ${line.isReserved ? "text-green-700" : "text-red-700"}`}>
                      {line.reservedQty}
                    </span>{" "}
                    {line.unit}
                    {line.shortageQty > 0 && (
                      <span className="text-red-600 font-bold"> · متبقٍ: {line.shortageQty} {line.unit}</span>
                    )}
                  </div>
                </div>
                {line.isReserved ? (
                  <Check className="w-3.5 h-3.5 text-green-500 flex-shrink-0" />
                ) : (
                  <TrendingDown className="w-3.5 h-3.5 text-red-500 flex-shrink-0" />
                )}
              </div>
            ))}
          </div>
        )}
        {coverageGaps.length > 0 && (
          <ul className="mt-3 list-disc pr-4 text-xs text-amber-900">
            {coverageGaps.map(gap => <li key={gap}>{gap}</li>)}
          </ul>
        )}
        <div className="mt-3 flex items-start gap-2 bg-white/60 rounded-xl px-3 py-2">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-700 flex-shrink-0 mt-0.5" />
          <p className="text-xs text-gray-700">
            إنشاء أمر التشغيل لا يحجز ولا يصرف المواد. بدء الإنتاج يبقى ممنوعاً على الخادم حتى صرف المواد من مكتب صرف المواد.
          </p>
        </div>
      </div>

      {/* Auto-distribution notice */}
      <div className="bg-green-50 border border-green-100 rounded-2xl p-4 flex items-start gap-3">
        <Sparkles className="w-4 h-4 text-green-600 flex-shrink-0 mt-0.5" />
        <div>
          <p className="text-sm font-bold text-green-800">
            تم التوزيع التلقائي على الأقسام
          </p>
          <p className="text-xs text-green-700 mt-0.5">
            بناءً على {totalDoors} باب إجمالي والمدة من {data.startDate} إلى{" "}
            {data.dueDate}، تم حساب الكميات والمواصفات والجدول الزمني لكل قسم
            تلقائياً للعرض فقط؛ الخادم يولّد المهام الفعلية عند الإصدار.
          </p>
        </div>
      </div>

      <div className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900 text-right">
        يولّد الخادم الأقسام الخمسة وكمياتها وحالاتها ومواعيدها من الطلب المعتمد عند الإصدار؛ هذه الشاشة للعرض فقط
        ولا يُرسل منها أي تعديل.
      </div>

      {/* Dept Cards (عرض فقط) */}
      <fieldset disabled className="space-y-5 border-0 p-0 m-0">
      {data.deptTasks.map((task, i) => {
        const dept = DEPARTMENTS[task.deptId];
        return (
          <motion.div
            key={task.deptId}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.07 }}
            className="rounded-2xl border border-gray-100 overflow-hidden"
            style={{ borderRight: `4px solid ${dept.color}` }}
          >
            {/* Dept Header */}
            <div className="flex items-center gap-3 p-4 bg-white">
              <div
                className="p-2.5 rounded-xl flex-shrink-0"
                style={{ background: dept.bgColor, color: dept.color }}
              >
                {dept.icon}
              </div>
              <div className="flex-1">
                <div className="font-bold text-gray-900">{dept.labelAr}</div>
                <div className="text-xs text-gray-400">{dept.labelEn}</div>
              </div>
              <div className="text-left flex-shrink-0">
                <div
                  className="text-xl font-bold"
                  style={{ color: dept.color }}
                >
                  {task.quantity}
                </div>
                <div className="text-xs text-gray-400">{task.unit}</div>
              </div>
            </div>

            {/* Editable Fields */}
            <div className="px-4 pb-4 bg-gray-50 border-t border-gray-100">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-4">
                {/* Quantity */}
                <div>
                  <label className="block text-xs font-bold text-gray-600 mb-1">
                    الكمية المطلوبة
                  </label>
                  <div className="flex items-center gap-2">
                    <Input
                    readOnly
                    aria-readonly="true"
                      type="number"
                      value={task.quantity}
                      onChange={e =>
                        updateTask(task.deptId, {
                          quantity: Math.max(0, Number(e.target.value)),
                        })
                      }
                      min={0}
                      className="text-sm font-bold text-right"
                    />
                    <span className="text-xs text-gray-400 whitespace-nowrap">
                      {task.unit}
                    </span>
                  </div>
                </div>
                {/* Assigned To */}
                <div>
                  <label className="block text-xs font-bold text-gray-600 mb-1">
                    المسؤول
                  </label>
                  <Input
                    readOnly
                    aria-readonly="true"
                    value={task.assignedTo}
                    onChange={e =>
                      updateTask(task.deptId, { assignedTo: e.target.value })
                    }
                    className="text-sm text-right"
                  />
                </div>
                {/* Start Date */}
                <div>
                  <label className="block text-xs font-bold text-gray-600 mb-1">
                    تاريخ البدء
                  </label>
                  <Input
                    readOnly
                    aria-readonly="true"
                    type="date"
                    value={task.startDate}
                    onChange={e =>
                      updateTask(task.deptId, { startDate: e.target.value })
                    }
                    className="text-sm text-right"
                  />
                </div>
                {/* Due Date */}
                <div>
                  <label className="block text-xs font-bold text-gray-600 mb-1">
                    الموعد النهائي
                  </label>
                  <Input
                    readOnly
                    aria-readonly="true"
                    type="date"
                    value={task.dueDate}
                    onChange={e =>
                      updateTask(task.deptId, { dueDate: e.target.value })
                    }
                    className="text-sm text-right"
                  />
                </div>
                {/* Specs */}
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-gray-600 mb-1">
                    المواصفات المطلوبة
                  </label>
                  <Input
                    readOnly
                    aria-readonly="true"
                    value={task.specs}
                    onChange={e =>
                      updateTask(task.deptId, { specs: e.target.value })
                    }
                    className="text-sm text-right"
                  />
                </div>
                {/* Notes */}
                <div className="sm:col-span-2 lg:col-span-3">
                  <label className="block text-xs font-bold text-gray-600 mb-1">
                    ملاحظات للقسم (اختياري)
                  </label>
                  <Input
                    readOnly
                    aria-readonly="true"
                    value={task.notes || ""}
                    onChange={e =>
                      updateTask(task.deptId, {
                        notes: e.target.value || undefined,
                      })
                    }
                    placeholder="تعليمات خاصة لهذا القسم..."
                    className="text-sm text-right"
                  />
                </div>
              </div>
            </div>
          </motion.div>
        );
      })}
      </fieldset>
    </div>
  );
}

// ─── خطوة 4: المراجعة والتأكيد ────────────────────────────────
function Step4Review({ data }: { data: WizardFormData }) {
  const totalDoors = data.doors.reduce((s, d) => s + d.quantity, 0);
  const priorityLabels: Record<Priority, string> = {
    normal: "عادي",
    urgent: "عاجل",
    vip: "VIP",
  };

  return (
    <div className="space-y-5">
      <div className="bg-amber-50 border border-amber-100 rounded-2xl p-4 flex items-start gap-3">
        <AlertTriangle className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
        <p className="text-sm text-amber-800">
          راجع جميع البيانات قبل الإصدار. بعد الإصدار سيتم توجيه أمر التشغيل
          لجميع الأقسام المعنية.
        </p>
      </div>

      {/* PO Summary */}
      <div className="bg-white border border-gray-100 rounded-2xl p-5">
        <div className="flex items-center gap-2 mb-4">
          <FileText className="w-4 h-4 text-gray-500" />
          <h3 className="font-bold text-gray-800">بيانات أمر الشراء</h3>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-sm">
          {[
            {
              label: "الطلب التجاري",
              value: data.orderId ? `#${data.orderId}` : "غير محدد — لن يُقبل الإصدار",
            },
            { label: "رقم PO", value: data.poNumber },
            { label: "الموزع", value: data.distributorName },
            { label: "الجوال", value: data.distributorPhone || "—" },
            { label: "المشرف", value: data.supervisorName },
            { label: "تاريخ البدء", value: data.startDate },
            { label: "الموعد النهائي", value: data.dueDate },
            { label: "الأولوية", value: priorityLabels[data.priority] },
            {
              label: "نوع الطلب",
              value: data.orderType === "standard" ? "قياسي" : "مخصص",
            },
          ].map((item, i) => (
            <div key={i}>
              <div className="text-xs text-gray-400">{item.label}</div>
              <div className="font-bold text-gray-900 mt-0.5">{item.value}</div>
            </div>
          ))}
        </div>
        {data.notes && (
          <div className="mt-4 p-3 bg-gray-50 rounded-xl">
            <div className="text-xs text-gray-400 mb-1">ملاحظات</div>
            <div className="text-sm text-gray-700">{data.notes}</div>
          </div>
        )}
      </div>

      {/* Doors Summary */}
      <div className="bg-white border border-gray-100 rounded-2xl p-5">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <DoorOpen className="w-4 h-4 text-gray-500" />
            <h3 className="font-bold text-gray-800">ملخص الأبواب</h3>
          </div>
          <Badge
            className="text-sm font-bold"
            style={{
              background: "oklch(0.95 0.03 250)",
              color: "oklch(0.38 0.08 250)",
            }}
          >
            {totalDoors} باب إجمالي
          </Badge>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead>
              <tr className="border-b border-gray-100">
                {[
                  "الكود",
                  "الموديل",
                  "المقاس",
                  "الاتجاه",
                  "الحافة",
                  "لون الباب",
                  "القفل",
                  "الكمية",
                ].map((h, i) => (
                  <th
                    key={i}
                    className="pb-2 px-2 font-bold text-gray-500 whitespace-nowrap"
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.doors.map((door, i) => (
                <tr key={i} className="border-b border-gray-50">
                  <td className="py-2 px-2 font-mono font-bold text-blue-700">
                    {door.code}
                  </td>
                  <td className="py-2 px-2 text-gray-700">
                    {door.model || "—"}
                  </td>
                  <td className="py-2 px-2 font-mono text-gray-600">
                    {door.width}×{door.height}
                  </td>
                  <td className="py-2 px-2">
                    {door.direction === "right" ? "يمين" : door.direction === "left" ? "يسار" : "اتجاه غير مؤكد"}
                  </td>
                  <td className="py-2 px-2">
                    <Badge
                      variant="outline"
                      className={`text-[10px] ${door.edgeType === "ABS" ? "border-green-200 text-green-700" : door.edgeType === "film" ? "border-orange-200 text-orange-700" : "border-amber-200 text-amber-700"}`}
                    >
                      {door.edgeType === "ABS" ? "ABS" : door.edgeType === "film" ? "فيلم" : "حافة غير مؤكدة"}
                    </Badge>
                  </td>
                  <td className="py-2 px-2 text-gray-700">{door.doorColor}</td>
                  <td className="py-2 px-2 text-gray-600">{door.lockType}</td>
                  <td className="py-2 px-2 font-bold text-gray-900 text-center">
                    {door.quantity}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Departments Summary */}
      <div className="bg-white border border-gray-100 rounded-2xl p-5">
        <div className="flex items-center gap-2 mb-4">
          <Layers className="w-4 h-4 text-gray-500" />
          <h3 className="font-bold text-gray-800">توزيع الأقسام</h3>
        </div>
        <div className="space-y-2">
          {data.deptTasks.map(task => {
            const dept = DEPARTMENTS[task.deptId];
            return (
              <div
                key={task.deptId}
                className="flex items-center gap-3 p-3 bg-gray-50 rounded-xl"
              >
                <div
                  className="p-2 rounded-lg flex-shrink-0"
                  style={{ background: dept.bgColor, color: dept.color }}
                >
                  {dept.icon}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm text-gray-900">
                      {dept.labelAr}
                    </span>
                    <span className="text-xs text-gray-400">
                      {task.assignedTo}
                    </span>
                  </div>
                  <div className="text-xs text-gray-500 mt-0.5 truncate">
                    {task.specs}
                  </div>
                </div>
                <div className="text-left flex-shrink-0">
                  <div className="font-bold text-gray-900">
                    {task.quantity} {task.unit}
                  </div>
                  <div className="text-xs text-gray-400">
                    {task.startDate} → {task.dueDate}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ─── المكوّن الرئيسي للـ Wizard ────────────────────────────────
// ─── نوع البيانات المسبقة من طلب الموزع ────────────────────────────────────
export interface WizardPrefillData {
  source?: "commercial";
  orderLocked?: boolean;
  orderId?: number;
  poNumber?: string;
  distributorName?: string;
  distributorPhone?: string;
  notes?: string;
  priority?: Priority;
  orderType?: "standard" | "custom";
  copiedProductName?: string;
  openingHeightCm?: number;
  confirmedDimensions?: boolean;
  specificationGaps?: string[];
  // أبواب مستخرجة من بنود الطلب
  doors?: Partial<DoorItem>[];
}

export default function CreateWorkOrderWizard({
  onClose,
  onCreated,
  initialData,
  sessionGeneration = 0,
  readRecordedSession,
  onCommittedWithoutSession,
}: {
  onClose: () => void;
  onCreated: (wo: { woNumber: string }) => void;
  initialData?: WizardPrefillData;
  sessionGeneration?: number;
  readRecordedSession?: () => WizardSession;
  onCommittedWithoutSession?: () => void;
}) {
  const today = new Date().toISOString().split("T")[0];
  const twoWeeks = new Date(Date.now() + 14 * 86400000)
    .toISOString()
    .split("T")[0];

  const commercial = initialData?.source === "commercial";
  const lockedOrderId = initialData?.orderLocked
    ? selectedOrderId(initialData.orderId)
    : null;

  // لا قوالب افتراضية في أي مسار: المواصفات المشتقة تأتي من الطلب المعتمد على الخادم (انظر
  // مزامنة previewQuery أدناه)، وتأكيدات التصنيع تبدأ فارغة حتى يختارها الموظف صراحة.
  const prefillDoors: DoorItem[] = (initialData?.doors ?? []).map((d, i) => ({
    code: d.code || `DOOR-${String(i + 1).padStart(3, "0")}`,
    model: d.model ?? "",
    width: typeof d.width === "number" ? d.width : 0,
    height: typeof d.height === "number" ? d.height : 0,
    ...unconfirmedCommercialManufacture(),
    doorColor: d.doorColor ?? "",
    frameColor: "",
    lockType: d.lockType ?? "",
    hingeType: d.hingeType ?? "",
    quantity: typeof d.quantity === "number" ? d.quantity : 0,
    specialReqs: d.specialReqs ?? "",
  }));

  const [step, setStep] = useState(1);
  const [dimensionsEdited, setDimensionsEdited] = useState(
    () => commercial && initialData?.confirmedDimensions === true
  );
  const [form, setForm] = useState<WizardFormData>({
    orderId: selectedOrderId(initialData?.orderId),
    poNumber: initialData?.poNumber || "",
    distributorName: initialData?.distributorName || "",
    distributorPhone: initialData?.distributorPhone || "",
    supervisorName: "",
    startDate: today,
    dueDate: twoWeeks,
    priority: initialData?.priority || "normal",
    orderType: initialData?.orderType || "standard",
    notes: initialData?.notes || "",
    doors: prefillDoors,
    deptTasks: [],
  });

  const updateForm = useCallback((updates: Partial<WizardFormData>) => {
    const keys = Object.keys(updates);
    if (keys.length === 1 && keys[0] === "orderId") {
      if (lockedOrderId === null) setDimensionsEdited(false);
      setForm(prev => formAfterOrderSelection(prev, updates.orderId ?? null, lockedOrderId));
      return;
    }
    setForm(prev => ({ ...prev, ...updates }));
  }, [lockedOrderId]);

  const isPrefilled = commercial || !!initialData?.poNumber;

  // معاينة للقراءة فقط: المتبقي والمواصفات المشتقة من الطلب المعتمد وموانع الإصدار.
  const previewOrderId = lockedOrderId ?? form.orderId ?? 0;
  const previewQuery = trpc.workOrders.creationPreview.useQuery(
    { orderId: previewOrderId },
    { enabled: previewOrderId > 0, retry: false, refetchOnWindowFocus: false }
  );

  function manufacturingBlock(): string | null {
    const preview = previewQuery.data;
    if (!preview || preview.orderId !== previewOrderId) {
      return "لم تُقرأ مواصفات الطلب المعتمد من الخادم بعد. لا تُستخدم قيم افتراضية بدلاً منها.";
    }
    // Doors already registered and verified (or confirmations recorded with an earlier work order):
    // the server needs nothing from this wizard, so unconfirmed direction/frame/edge must not block.
    if (!preview.confirmationsRequired) return null;
    if (!preview.spec) {
      return `مواصفات الطلب المعتمد ناقصة ولا يمكن التصنيع بها: ${preview.specProblems.join("؛ ")}`;
    }
    return commercialManufacturingBlock({
      commercial: true,
      confirmedDimensions: true,
      dimensionsEdited: true,
      doors: form.doors,
    });
  }

  // المواصفات المشتقة (الموديل، المقاس، لون الباب، القفل، المفصلات) تُنسخ من الطلب المعتمد على الخادم
  // إلى كل صف باب، فلا يظهر في الجدول أو المراجعة لون غير لون الطلب. الكمية الابتدائية = عدد أبواب العقد.
  const serverPreview =
    previewQuery.data && previewQuery.data.orderId === previewOrderId ? previewQuery.data : null;
  const serverSpecKey = serverPreview?.spec ? JSON.stringify(serverPreview.spec) : null;
  const serverTotalDoors = serverPreview?.totalDoors ?? null;
  useEffect(() => {
    if (!serverSpecKey) return;
    const derived = derivedDoorFields(JSON.parse(serverSpecKey) as ServerDoorSpec);
    setForm(prev => {
      const doors =
        prev.doors.length > 0
          ? prev.doors.map(door => ({ ...door, ...derived }))
          : [
              {
                ...EMPTY_DOOR,
                code: "D-001",
                ...derived,
                ...unconfirmedCommercialManufacture(),
                quantity: serverTotalDoors ?? 0,
              },
            ];
      return { ...prev, doors };
    });
  }, [serverSpecKey, serverTotalDoors, serverPreview?.orderId]);

  // بيانات العميل ورقم الطلب تُقرأ من الطلب المعتمد على الخادم (الخادم يخزنها في أمر التشغيل منه).
  const serverHeader = serverPreview?.header ?? null;
  useEffect(() => {
    if (!serverHeader) return;
    setForm(prev => ({
      ...prev,
      poNumber: serverHeader.canonicalNumber ?? "",
      distributorName: serverHeader.customerName ?? "",
      distributorPhone: serverHeader.customerPhone ?? "",
    }));
  }, [serverPreview?.orderId, serverHeader?.canonicalNumber, serverHeader?.customerName, serverHeader?.customerPhone]);

  // ── التحقق من صحة كل خطوة ────────────────────────────────────
  function validateStep(s: number): { valid: boolean; message?: string } {
    if (s === 1) {
      const selectionError = orderSelectionError(form.orderId);
      if (selectionError) return { valid: false, message: selectionError };
      if (previewQuery.isError)
        return { valid: false, message: "تعذر قراءة الطلب المعتمد من الخادم. تحقق من صلاحية الدخول ثم أعد المحاولة" };
      if (!serverPreview)
        return { valid: false, message: "انتظر قراءة بيانات الطلب المعتمد من الخادم" };
      if (!form.startDate)
        return { valid: false, message: "حدد تاريخ بدء الإنتاج" };
      if (!form.dueDate) return { valid: false, message: "حدد الموعد النهائي" };
      if (form.dueDate <= form.startDate)
        return {
          valid: false,
          message: "الموعد النهائي يجب أن يكون بعد تاريخ البدء",
        };
    }
    if (s === 2) {
      const specBlock = manufacturingBlock();
      if (specBlock) return { valid: false, message: specBlock };
      if (form.doors.length === 0)
        return { valid: false, message: "أضف باباً واحداً على الأقل" };
      // الموديل يُشتق من الطلب المعتمد على الخادم، فلا يُشترط اختياره هنا.
      const invalid = form.doors.find(d => !d.code);
      if (invalid)
        return {
          valid: false,
          message: "تأكد من إدخال الكود لجميع الأبواب",
        };
    }
    return { valid: true };
  }


  const createMutation = trpc.workOrders.create.useMutation();
  const utils = trpc.useUtils();
  const recordedSession = readRecordedSession ?? (() => ({ mode: "manual" as const, generation: sessionGeneration }));

  function mutationIsCurrent(orderId: number) {
    return wizardMayStartMutation({
      recorded: recordedSession(),
      liveRequestedId: readLivePrefillOrderId(),
      origin: { generation: sessionGeneration, orderId },
    });
  }

  const interactionLive = mutationIsCurrent(lockedOrderId ?? form.orderId ?? 0);

  function handleNext() {
    if (!mutationIsCurrent(lockedOrderId ?? form.orderId ?? 0)) return;
    const { valid, message } = validateStep(step);
    if (!valid) {
      toast.error(message);
      return;
    }

    if (step === 2) {
      // توزيع الأقسام تلقائياً عند الانتقال للخطوة 3
      const tasks = autoDistribute(form.doors, form.startDate, form.dueDate);
      updateForm({ deptTasks: tasks });
    }
    setStep(s => s + 1);
  }

  function handleBack() {
    if (!mutationIsCurrent(lockedOrderId ?? form.orderId ?? 0)) return;
    setStep(s => s - 1);
  }

  async function handleSubmit() {
    if (!mutationIsCurrent(lockedOrderId ?? form.orderId ?? 0)) return;

    const { valid, message } = validateStep(step);
    if (!valid) {
      toast.error(message);
      return;
    }

    let orderId: number;
    try {
      orderId = submissionOrderId(assertSubmittableOrderId(form.orderId), lockedOrderId);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "اختر الطلب التجاري المرتبط قبل إصدار أمر التشغيل"
      );
      return;
    }

    // الخادم هو مصدر المواصفات والعدد والقيمة والرقم. المعاينة (قراءة فقط) تكشف الموانع قبل الإرسال،
    // والقرار النهائي يُتخذ داخل create تحت الأقفال.
    let preview: Awaited<ReturnType<typeof utils.workOrders.creationPreview.fetch>>;
    try {
      preview = await utils.workOrders.creationPreview.fetch({ orderId });
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "تعذر التحقق من الطلب التجاري. أعد المحاولة"
      );
      return;
    }
    if (!mutationIsCurrent(orderId)) return;
    if (!preview.eligible) {
      toast.error(`لا يمكن إصدار أمر التشغيل: ${preview.blockers.join("؛ ")}`);
      return;
    }

    // التأكيدات مطلوبة فقط عند أول تسجيل لأبواب الطلب. إذا كانت الأبواب مسجلة ومتطابقة (أو سُجّلت
    // مع أمر سابق) يقرأها الخادم من السجل ولا تُعاد من المعالج، ولا يمنع فحص التصنيع هذا المسار.
    const specBlock = preview.confirmationsRequired ? manufacturingBlock() : null;
    if (specBlock) {
      toast.error(specBlock);
      return;
    }

    // تأكيدات التصنيع (اتجاه/إطار/حافة/لون إطار) فقط. العرض والطول والعدد واللون والقفل والمفصلات تُشتق من الطلب.
    let manufactureConfirmations: ManufactureConfirmationGroup[] | undefined;
    if (preview.confirmationsRequired) {
      const confirmations = confirmationGroupsFromDoors(form.doors);
      if (!confirmations.ok) {
        toast.error(confirmations.message);
        return;
      }
      if (preview.totalDoors !== null && confirmations.total !== preview.totalDoors) {
        toast.error(
          `مجموع الأبواب في جدول الأبواب (${confirmations.total}) لا يساوي عدد أبواب الطلب المعتمد (${preview.totalDoors})`
        );
        return;
      }
      manufactureConfirmations = confirmations.groups;
    }

    const submitOrigin = { generation: sessionGeneration, orderId };
    if (!wizardMayStartMutation({
      recorded: recordedSession(),
      liveRequestedId: readLivePrefillOrderId(),
      origin: submitOrigin,
    })) {
      return;
    }

    // ── حفظ في DB ──────────────────────────────────────────────────────────────
    let created: { woNumber: string; totalDoors: number };
    try {
      created = await createMutation.mutateAsync({
        orderId,
        startDate: form.startDate,
        dueDate: form.dueDate,
        priority: form.priority,
        supervisorName: form.supervisorName,
        notes: form.notes || undefined,
        ...(manufactureConfirmations ? { manufactureConfirmations } : {}),
      });
    } catch (error) {
      const failure = wizardMutationUiEffects({
        recorded: recordedSession(),
        liveRequestedId: readLivePrefillOrderId(),
        origin: submitOrigin,
        outcome: "failure",
        message: error instanceof Error
          ? error.message
          : "تعذر إنشاء أمر التشغيل. تحقق من الطلب التجاري ثم أعد المحاولة",
      });
      if (failure.disposition !== "apply") return;
      const effect = failure.effects.find(item => item.type === "failure");
      if (effect?.type === "failure") toast.error(effect.message);
      return;
    }

    const woNumber = created.woNumber;
    const success = wizardMutationUiEffects({
      recorded: recordedSession(),
      liveRequestedId: readLivePrefillOrderId(),
      origin: submitOrigin,
      outcome: "success",
      woNumber,
    });
    if (success.disposition !== "apply") {
      onCommittedWithoutSession?.();
      return;
    }

    onCreated({ woNumber });

    toast.success(`تم إنشاء أمر التشغيل ${woNumber} بنجاح`, {
      description:
        `${created.totalDoors} باب · 5 أقسام · صرف المواد يتم لاحقًا من خلال إصدار المواد.`,
    });

    onClose();
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "rgba(0,0,0,0.55)", pointerEvents: interactionLive ? undefined : "none" }}
      inert={interactionLive ? undefined : true}
      aria-hidden={interactionLive ? undefined : true}
      onKeyDownCapture={event => {
        if (interactionLive) return;
        event.preventDefault();
        event.stopPropagation();
      }}
      onClick={() => {
        if (!interactionLive) return;
        onClose();
      }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.2 }}
        className="bg-white rounded-3xl shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        {/* ── Header ─────────────────────────────────────────── */}
        <div
          className="flex items-center justify-between px-6 py-5 border-b border-gray-100 flex-shrink-0"
          style={{ borderTop: "4px solid oklch(0.38 0.06 160)" }}
        >
          <div className="flex items-center gap-3">
            <div
              className="p-2.5 rounded-xl"
              style={{
                background: "oklch(0.95 0.03 160)",
                color: "oklch(0.38 0.06 160)",
              }}
            >
              <Wrench className="w-5 h-5" />
            </div>
            <div>
              <h2
                className="font-bold text-gray-900 text-lg"
                style={{ fontFamily: "DM Serif Display, serif" }}
              >
                إنشاء أمر تشغيل جديد
              </h2>
              <p className="text-sm text-gray-400">
                الخطوة {step} من {STEPS.length}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={!interactionLive}
            className="p-2 rounded-xl hover:bg-gray-100 transition-colors text-gray-400 hover:text-gray-600 disabled:pointer-events-none"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* ── Step Indicator ─────────────────────────────────── */}
        <div className="px-6 py-4 border-b border-gray-100 flex-shrink-0">
          <div className="flex items-center gap-2">
            {STEPS.map((s, i) => {
              const isActive = step === s.id;
              const isCompleted = step > s.id;
              return (
                <div key={s.id} className="flex items-center gap-2 flex-1">
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <div
                      className="w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold transition-all"
                      style={
                        isCompleted
                          ? {
                              background: "oklch(0.50 0.16 140)",
                              color: "white",
                            }
                          : isActive
                            ? {
                                background: "oklch(0.38 0.06 160)",
                                color: "white",
                              }
                            : { background: "#F3F4F6", color: "#9CA3AF" }
                      }
                    >
                      {isCompleted ? <Check className="w-4 h-4" /> : s.icon}
                    </div>
                    <span
                      className={`text-xs font-medium hidden sm:block ${isActive ? "text-gray-900" : isCompleted ? "text-green-600" : "text-gray-400"}`}
                    >
                      {s.label}
                    </span>
                  </div>
                  {i < STEPS.length - 1 && (
                    <div
                      className="flex-1 h-0.5 mx-2 rounded-full"
                      style={{
                        background:
                          step > s.id ? "oklch(0.50 0.16 140)" : "#E5E7EB",
                      }}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* ── Prefill Banner ─────────────────────────────────── */}
        {isPrefilled && (
          <div className="px-6 pt-4 flex-shrink-0">
            <div className="flex items-start gap-3 bg-emerald-50 border border-emerald-200 rounded-2xl px-4 py-3">
              <Sparkles className="w-4 h-4 text-emerald-600 flex-shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-bold text-emerald-800">
                  {commercial
                    ? "مراجعة بيانات الطلب التجاري"
                    : "تم الملء التلقائي من طلب الموزع"}
                </p>
                <p className="text-xs text-emerald-700 mt-0.5">
                  {commercial
                    ? "نُقلت هوية العميل والمقاسات الصالحة فقط. طول الفتحة الإنشائية ليس ارتفاع الباب، والقيم الناقصة لم تُستبدل بتشطيب افتراضي."
                    : `تم نقل بيانات الطلب ${initialData?.poNumber ?? ""} تلقائياً. يمكنك مراجعة وتعديل أي حقل قبل الإصدار.`}
                </p>
                {commercial && initialData?.copiedProductName && (
                  <p className="text-xs text-emerald-700 mt-1">
                    المنتج في الطلب: {initialData.copiedProductName}
                  </p>
                )}
                {commercial && initialData?.openingHeightCm != null && (
                  <p className="text-xs text-emerald-700 mt-1">
                    طول الفتحة الإنشائية المسجّل: {initialData.openingHeightCm} سم. لم يُنسخ إلى ارتفاع الباب.
                  </p>
                )}
                {commercial && (initialData?.specificationGaps?.length ?? 0) > 0 && (
                  <ul className="mt-2 list-disc pr-4 text-xs text-amber-800">
                    {initialData?.specificationGaps?.map(gap => (
                      <li key={gap}>{gap}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        )}
        {/* ── Step Content ───────────────────────────────────── */}
        <div className="flex-1 overflow-y-auto p-6">
          <AnimatePresence mode="wait">
            <motion.div
              key={step}
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              transition={{ duration: 0.18 }}
            >
              {step === 1 && (
                <Step1POData
                  data={form}
                  onChange={updateForm}
                  orderLocked={lockedOrderId !== null}
                  header={serverHeader}
                  headerLoading={previewOrderId > 0 && previewQuery.isLoading}
                />
              )}
              {step === 2 && (
                <>
                  <ServerSpecBanner
                    loading={previewQuery.isLoading}
                    failed={previewQuery.isError}
                    preview={previewQuery.data}
                  />
                  <Step2Doors
                    data={form}
                    onChange={updateForm}
                    explicitSpecs
                    serverSpec={previewQuery.data?.spec ?? null}
                    onManufacturingDimensionEdit={() => setDimensionsEdited(true)}
                  />
                </>
              )}
              {step === 3 && (
                <Step3Departments data={form} onChange={updateForm} orderId={lockedOrderId ?? form.orderId} />
              )}
              {step === 4 && <Step4Review data={form} />}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* ── Footer ─────────────────────────────────────────── */}
        <div className="flex items-center justify-between px-6 py-4 border-t border-gray-100 bg-gray-50 flex-shrink-0">
          <Button
            type="button"
            variant="outline"
            onClick={step === 1 ? onClose : handleBack}
            disabled={!interactionLive}
            className="gap-2"
          >
            {step === 1 ? (
              <>
                <X className="w-4 h-4" /> إلغاء
              </>
            ) : (
              <>
                <ChevronRight className="w-4 h-4" /> السابق
              </>
            )}
          </Button>

          <div className="flex items-center gap-2">
            {/* Step dots */}
            <div className="flex gap-1.5 ml-3">
              {STEPS.map(s => (
                <div
                  key={s.id}
                  className="rounded-full transition-all"
                  style={{
                    width: step === s.id ? "20px" : "6px",
                    height: "6px",
                    background:
                      step === s.id
                        ? "oklch(0.38 0.06 160)"
                        : step > s.id
                          ? "oklch(0.50 0.16 140)"
                          : "#D1D5DB",
                  }}
                />
              ))}
            </div>

            {step < 4 ? (
              <Button
                type="button"
                onClick={handleNext}
                disabled={!interactionLive}
                className="gap-2"
                style={{ background: "oklch(0.38 0.06 160)" }}
              >
                التالي
                <ChevronLeft className="w-4 h-4" />
              </Button>
            ) : (
              <Button
                type="button"
                onClick={handleSubmit}
                disabled={!interactionLive || createMutation.isPending}
                className="gap-2 px-6"
                style={{ background: "oklch(0.50 0.16 140)" }}
              >
                <Send className="w-4 h-4" />
                إصدار أمر التشغيل
              </Button>
            )}
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}
