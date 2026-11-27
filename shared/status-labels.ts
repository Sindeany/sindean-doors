/**
 * Arabic names for internal status keys that otherwise leak into staff messages.
 * Unknown keys stay unlabeled as "غير معروفة" so a new key is not shown raw.
 */

const MATERIAL_STATE_LABELS: Record<string, string> = {
  not_started: "لم تبدأ",
  pending_materials: "بانتظار صرف المواد",
  partially_reserved: "حجز جزئي",
  fully_reserved: "محجوز بالكامل",
  released: "تم صرف المواد",
};

const COMMERCIAL_STATUS_LABELS: Record<string, string> = {
  draft: "مسودة",
  coordinator_review: "مراجعة المنسق",
  admin_review: "مراجعة الإدارة",
  approved: "معتمد",
  rejected: "مرفوض",
  cancelled: "ملغى",
};

const REWORK_STATUS_LABELS: Record<string, string> = {
  assigned: "مُسندة",
  in_progress: "قيد التنفيذ",
  completed: "مكتملة",
  verified: "معتمدة",
  cancelled: "ملغاة",
};

const QC_RESULT_LABELS: Record<string, string> = {
  pass: "اجتياز",
  fail: "عدم اجتياز",
  pending: "بانتظار الفحص",
};

const DELIVERY_TYPE_LABELS: Record<string, string> = {
  partial: "جزئي",
  final: "نهائي",
};

const WORK_ORDER_STATUS_LABELS: Record<string, string> = {
  draft: "مسودة",
  issued: "صادر",
  in_progress: "قيد التنفيذ",
  completed: "مكتمل",
  on_hold: "موقوف",
  cancelled: "ملغى",
};

function named(labels: Record<string, string>, value: string | null | undefined, empty: string): string {
  if (value == null || value === "") return empty;
  return labels[value] ?? "غير معروفة";
}

export function materialStateLabelAr(state: string | null | undefined): string {
  return named(MATERIAL_STATE_LABELS, state, "غير محددة");
}

export function commercialStatusLabelAr(status: string | null | undefined): string {
  return named(COMMERCIAL_STATUS_LABELS, status, "غير محددة");
}

export function reworkStatusLabelAr(status: string | null | undefined): string {
  return named(REWORK_STATUS_LABELS, status, "غير معروفة");
}

export function qcResultLabelAr(result: string | null | undefined): string {
  return named(QC_RESULT_LABELS, result, "غير معروفة");
}

export function workOrderStatusLabelAr(status: string | null | undefined): string {
  return named(WORK_ORDER_STATUS_LABELS, status, "غير معروفة");
}

export function deliveryTypeLabelAr(value: string | null | undefined): string {
  return named(DELIVERY_TYPE_LABELS, value, "غير محدد");
}
