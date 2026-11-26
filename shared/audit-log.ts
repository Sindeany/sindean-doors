/**
 * Read model for the audit log. Labels and the changed-field view are shared
 * so the screen and the tests format an event the same way.
 */
import { commercialStatusLabelAr, materialStateLabelAr } from "./status-labels.js";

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
};

const FIELD_LABELS: Record<string, string> = {
  commercialStatus: "الحالة التجارية",
  materialState: "حالة المواد",
  priority: "الأولوية",
  status: "الحالة",
  canonicalNumber: "رقم الطلب",
  notes: "الملاحظات",
  totalDoors: "عدد الأبواب",
  cancelReason: "سبب الإلغاء",
  progressPercent: "نسبة الإنجاز",
};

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

export type AuditPageQuery = {
  page?: number;
  canonicalNumber?: string;
  eventType?: string;
  actor?: string;
  from?: number;
  to?: number;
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
  if (field === "commercialStatus" && typeof value === "string") return commercialStatusLabelAr(value);
  if (field === "materialState" && typeof value === "string") return materialStateLabelAr(value);
  if (field === "priority" && typeof value === "string") return PRIORITY_LABELS[value] ?? value;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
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

function actorOf(
  event: AuditEventRow,
  actors: ReadonlyMap<number, AuditActor>
): AuditActor | null {
  if (event.actorStaffUserId == null) return null;
  return actors.get(event.actorStaffUserId) ?? null;
}

function matchesActor(actor: AuditActor | null, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  if (!actor) return false;
  if (String(actor.id) === needle) return true;
  return actor.name.toLowerCase().includes(needle) || actor.loginName.toLowerCase().includes(needle);
}

export function buildAuditPage(
  events: readonly AuditEventRow[],
  actors: ReadonlyMap<number, AuditActor>,
  query: AuditPageQuery = {}
): { page: number; pageSize: number; total: number; rows: AuditPageRow[] } {
  const canonical = query.canonicalNumber?.trim().toLowerCase() ?? "";
  const eventType = query.eventType?.trim() ?? "";
  const actorQuery = query.actor?.trim() ?? "";
  const from = query.from;
  const to = query.to;
  const filtered = events.filter((event) => {
    if (canonical) {
      const number = (event.canonicalNumber ?? "").toLowerCase();
      if (!number.includes(canonical)) return false;
    }
    if (eventType && event.eventType !== eventType) return false;
    if (from != null && event.occurredAt < from) return false;
    if (to != null && event.occurredAt > to) return false;
    if (actorQuery && !matchesActor(actorOf(event, actors), actorQuery)) return false;
    return true;
  });
  const sorted = [...filtered].sort((a, b) => b.occurredAt - a.occurredAt || b.id - a.id);
  const page = query.page && query.page > 0 ? Math.floor(query.page) : 1;
  const start = (page - 1) * AUDIT_PAGE_SIZE;
  const rows = sorted.slice(start, start + AUDIT_PAGE_SIZE).map((event) => {
    const actor = actorOf(event, actors);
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
  return { page, pageSize: AUDIT_PAGE_SIZE, total: sorted.length, rows };
}
