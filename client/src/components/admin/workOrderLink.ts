/**
 * Client-side guard for the commercial order linked to a new work order.
 * The server repeats this check; the wizard uses it to block submission.
 */

export function orderSelectionError(orderId: unknown): string | null {
  if (orderId == null || orderId === "") {
    return "اختر الطلب التجاري المرتبط قبل إصدار أمر التشغيل";
  }
  if (typeof orderId !== "number" || !Number.isInteger(orderId) || orderId <= 0) {
    return "معرّف الطلب التجاري غير صالح. اختر طلباً من القائمة";
  }
  return null;
}

export function selectedOrderId(value: unknown): number | null {
  if (orderSelectionError(value) !== null || typeof value !== "number") return null;
  return value;
}

/** Accept only a canonical positive integer from the order <select>. */
export function parseOrderIdInput(raw: string): number | null {
  if (!/^[1-9]\d*$/.test(raw.trim())) return null;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value <= 0) return null;
  return value;
}

export function isLinkableCommercialOrder(order: {
  status: string;
  commercialStatus?: string | null;
}): boolean {
  if (order.status === "cancelled") return false;
  if (order.commercialStatus === "cancelled" || order.commercialStatus === "rejected") {
    return false;
  }
  return true;
}

/**
 * Orders that may receive a NEW work order: approved on the commercial lifecycle only.
 * Legacy orders (commercialStatus null, e.g. confirmed distributor orders), drafts, reviews,
 * rejected, cancelled and delivered orders cannot. Existing work orders of legacy orders continue.
 * The server decides again under row locks.
 */
export function isWorkOrderEligibleOrder(order: {
  status: string;
  commercialStatus?: string | null;
}): boolean {
  return (
    isLinkableCommercialOrder(order) &&
    order.commercialStatus === "approved" &&
    order.status !== "delivered"
  );
}

export function assertSubmittableOrderId(orderId: unknown): number {
  const message = orderSelectionError(orderId);
  if (message !== null || typeof orderId !== "number") {
    throw new Error(message ?? "معرّف الطلب التجاري غير صالح. اختر طلباً من القائمة");
  }
  return orderId;
}
