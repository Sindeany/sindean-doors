/**
 * Read model for the audit log. Labels and the changed-field view are shared
 * so the screen and the tests format an event the same way.
 */
import { formatHalalasAsSar } from "./money-format.js";
import { FACTORY_SETTING_DEFINITIONS, factorySettingValueLabelAr, type FactorySettingKey } from "./factory-settings.js";
import {
  commercialStatusLabelAr,
  deliveryTypeLabelAr,
  materialStateLabelAr,
  workOrderStatusLabelAr,
} from "./status-labels.js";

export const AUDIT_PAGE_SIZE = 50;

const AUDIT_EVENT_LABELS: Record<string, string> = {
  "order.created": "إنشاء طلب مصنع",
  "order.commercial.submitted_for_coordinator_review": "إرسال لمراجعة المنسق",
  "order.commercial.submitted_for_admin_review": "إرسال لمراجعة الإدارة",
  "order.commercial.approved": "اعتماد تجاري",
  "order.commercial.rejected": "رفض تجاري",
  "order.commercial.cancelled": "إلغاء تجاري",
  "order.accepted_total.set": "تثبيت الإجمالي التعاقدي",
  "order.payment.recorded": "تسجيل دفعة",
  "advance.policy.published": "نشر سياسة الدفعة المقدمة",
  "order.commercial_release.issued": "إصدار إذن الصرف التجاري",
  "order.material_release.completed": "اكتمال صرف المواد",
  "order.reservation.allocated": "حجز مواد",
  "order.reservation.reallocated": "إعادة توزيع الحجز",
  "order.reservation_priority.overridden": "تجاوز أولوية الحجز",
  "inventory.reservation_cache.repaired": "إصلاح ذاكرة الحجز",
  "order.bom_snapshot.created": "تثبيت لقطة قواعد المواد",
  "bom.rule_set.published": "نشر قواعد المواد",
  "work_order.created": "إنشاء أمر تشغيل",
  "work_order.cancelled": "إلغاء أمر تشغيل",
  "order.doors.registered": "تسجيل أبواب الطلب",
  "order.delivery.recorded": "تسجيل تسليم",
  "factory.settings.updated": "تعديل إعدادات المصنع",
  "order.payment.confirmed": "تأكيد دفعة من الإدارة",
  "order.draft.updated": "تعديل مسودة الطلب",
  "order.contract_total.set": "تعديل الإجمالي التعاقدي قبل الاعتماد",
  "order.bom_rule_set.bound": "ربط قواعد المواد بعد الاعتماد",
  "work_order.task.started_before_material_release": "بدء مهمة قبل صرف المواد",
  "work_order.task.completed_before_material_release": "إتمام مهمة قبل صرف المواد",
};

const FIELD_LABELS: Record<string, string> = {
  acceptedTotalMinor: "الإجمالي التعاقدي",
  contractTotalMinor: "الإجمالي التعاقدي قبل الاعتماد",
  confirmed: "مؤكدة",
  confirmedPaidMinor: "المدفوع المؤكد",
  requiredAdvanceMinor: "الدفعة المقدمة المطلوبة",
  advanceSatisfied: "اكتملت الدفعة المقدمة",
  bomBindingIssue: "سبب عدم ربط قواعد المواد",
  releasedBeforeFullPayment: "أُفرج قبل السداد",
  remainingMinor: "المتبقي",
  customerName: "اسم العميل",
  customerPhone: "جوال العميل",
  customerEmail: "بريد العميل",
  productId: "المنتج",
  productName: "اسم المنتج",
  selections: "الخيارات",
  subSelections: "الخيارات الفرعية",
  dimensions: "المقاسات",
  basePrice: "سعر الأساس",
  totalPrice: "سعر الطلب",
  startedBeforeMaterialRelease: "بدأ قبل صرف المواد",
  deptId: "الفريق",
  source: "المصدر",
  advancePolicyId: "سياسة الدفعة",
  amountMinor: "مبلغ الدفعة",
  approvedBomRuleSetId: "نسخة قواعد المواد",
  bomSnapshotId: "لقطة المواد",
  cancelReason: "سبب الإلغاء",
  cancelledBy: "ألغاه",
  canonicalNumber: "رقم الطلب",
  commercialReleaseId: "رقم الإذن التجاري",
  commercialStatus: "الحالة التجارية",
  currentQty: "الكمية الحالية",
  deliveredDoorsCount: "عدد الأبواب المسلّمة",
  deliveryId: "رقم عملية التسليم",
  deliveryNumber: "رقم التسليم",
  deliveryType: "نوع التسليم",
  differsFromDraft: "يختلف عن المسودة",
  doorCodes: "أكواد الأبواب",
  doors: "الأبواب",
  draftTotalMinor: "إجمالي المسودة",
  idempotencyKey: "مفتاح عدم التكرار",
  inventoryItemId: "المادة",
  isCompleted: "اكتمل التسليم",
  lineCount: "عدد البنود",
  lineageCode: "رمز السلالة",
  lines: "البنود",
  manufactureConfirmations: "تأكيدات التصنيع",
  materialIssueId: "رقم إذن الصرف",
  materialReleaseId: "رقم صرف المواد",
  materialState: "حالة المواد",
  notes: "الملاحظات",
  orderDoors: "أبواب الطلب",
  orderId: "رقم الطلب الداخلي",
  paidTotalMinor: "إجمالي المدفوع",
  paymentId: "رقم الدفعة",
  policyId: "رقم السياسة",
  previousPolicyId: "السياسة السابقة",
  priority: "الأولوية",
  priorityAt: "وقت الأولوية",
  progressPercent: "نسبة الإنجاز",
  qcInspectionIds: "فحوصات الجودة",
  quantity: "الكمية",
  reason: "السبب",
  recipientName: "اسم المستلم",
  remainingDoorsCount: "عدد الأبواب المتبقية",
  requiredAdvanceBps: "نسبة الدفعة المقدمة",
  reservationAdvancePolicyId: "سياسة حجز الدفعة",
  reservedQty: "الكمية المحجوزة",
  ruleCount: "عدد القواعد",
  ruleSetId: "مجموعة القواعد",
  ruleSetVersion: "إصدار القواعد",
  scopeKey: "نطاق القواعد",
  snapshotId: "رقم اللقطة",
  status: "الحالة",
  totalDoors: "عدد الأبواب",
  valueMinor: "قيمة الأمر",
  version: "الإصدار",
  woNumber: "رقم أمر التشغيل",
  productionMaterialGate: "بدء الإنتاج قبل صرف المواد",
  teamSequence: "تسلسل الفرق",
  approvalAdvanceGate: "الدفعة المقدمة عند الاعتماد",
  releaseBeforeFullPayment: "الإفراج قبل السداد الكامل",
  salesPersonVisibility: "ما يراه المندوب",
  workOrderIds: "أوامر التشغيل",
};

const MONEY_FIELDS = new Set([
  "acceptedTotalMinor",
  "contractTotalMinor",
  "confirmedPaidMinor",
  "requiredAdvanceMinor",
  "remainingMinor",
  "amountMinor",
  "draftTotalMinor",
  "paidTotalMinor",
  "valueMinor",
]);

const COMMERCIAL_STATUSES = new Set([
  "draft",
  "coordinator_review",
  "admin_review",
  "approved",
  "rejected",
  "cancelled",
]);

const MATERIAL_STATES = new Set([
  "not_started",
  "pending_materials",
  "partially_reserved",
  "fully_reserved",
  "released",
]);

const WORK_ORDER_STATUSES = new Set(["draft", "issued", "in_progress", "completed", "on_hold", "cancelled"]);

const DELIVERY_TYPES = new Set(["partial", "final"]);

const SETTING_FIELDS = new Set<string>(FACTORY_SETTING_DEFINITIONS.map((definition) => definition.key));

const PRIORITY_LABELS: Record<string, string> = {
  normal: "عادي",
  urgent: "مستعجل",
  vip: "VIP",
};

export type AuditActor = {
  id: number;
  name: string;
  loginName: string;
  roles: readonly string[];
};

export type AuditEventRow = {
  id: number;
  eventType: string;
  canonicalNumber: string | null;
  actorStaffUserId: number | null;
  occurredAt: number;
  beforeJson: unknown;
  afterJson: unknown;
};

export type AuditFieldChange = {
  field: string;
  label: string;
  before: string;
  after: string;
};

export type AuditPageRow = {
  id: number;
  occurredAt: number;
  eventType: string;
  eventLabel: string;
  canonicalNumber: string | null;
  actorName: string;
  actorRoles: string[];
  beforeJson: unknown;
  afterJson: unknown;
};

export function auditEventLabelAr(eventType: string): string {
  return AUDIT_EVENT_LABELS[eventType] ?? eventType;
}

export function auditEventTypeOptions(): Array<{ value: string; label: string }> {
  return Object.entries(AUDIT_EVENT_LABELS).map(([value, label]) => ({ value, label }));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function formatAuditValue(field: string, value: unknown): string {
  if (value == null || value === "") return "—";
  if (typeof value === "boolean") return value ? "نعم" : "لا";
  if (
    MONEY_FIELDS.has(field) &&
    (typeof value === "string" || typeof value === "number" || typeof value === "bigint")
  ) {
    return formatHalalasAsSar(value);
  }
  if (typeof value === "string") {
    if (field === "commercialStatus" && COMMERCIAL_STATUSES.has(value)) return commercialStatusLabelAr(value);
    if (field === "materialState" && MATERIAL_STATES.has(value)) return materialStateLabelAr(value);
    if (field === "status" && WORK_ORDER_STATUSES.has(value)) return workOrderStatusLabelAr(value);
    if (field === "deliveryType" && DELIVERY_TYPES.has(value)) return deliveryTypeLabelAr(value);
    if (field === "priority" && PRIORITY_LABELS[value]) return PRIORITY_LABELS[value];
    if (SETTING_FIELDS.has(field)) return factorySettingValueLabelAr(field as FactorySettingKey, value);
    return value;
  }
  if (Array.isArray(value) && value.every((item) => typeof item === "string" || typeof item === "number")) {
    return value.map(String).join("، ");
  }
  if (typeof value === "number") return String(value);
  return JSON.stringify(value);
}

/** Top-level keys whose stored value changed. Unchanged keys are omitted. */
export function auditFieldChanges(before: unknown, after: unknown): AuditFieldChange[] {
  const left = isRecord(before) ? before : {};
  const right = isRecord(after) ? after : {};
  const keys = [...new Set([...Object.keys(left), ...Object.keys(right)])].sort();
  const changes: AuditFieldChange[] = [];
  for (const field of keys) {
    if (JSON.stringify(left[field]) === JSON.stringify(right[field])) continue;
    changes.push({
      field,
      label: FIELD_LABELS[field] ?? field,
      before: formatAuditValue(field, left[field]),
      after: formatAuditValue(field, right[field]),
    });
  }
  return changes;
}

/** Labels and actor names for rows the database already filtered and paged. */
export function presentAuditRows(
  events: readonly AuditEventRow[],
  actors: ReadonlyMap<number, AuditActor>
): AuditPageRow[] {
  return events.map((event) => {
    const actor = event.actorStaffUserId == null ? null : (actors.get(event.actorStaffUserId) ?? null);
    return {
      id: event.id,
      occurredAt: event.occurredAt,
      eventType: event.eventType,
      eventLabel: auditEventLabelAr(event.eventType),
      canonicalNumber: event.canonicalNumber,
      actorName: actor?.name ?? "النظام",
      actorRoles: actor ? [...actor.roles] : [],
      beforeJson: event.beforeJson,
      afterJson: event.afterJson,
    };
  });
}
