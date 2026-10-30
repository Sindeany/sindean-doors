/**
 * Display mapping for a stored work order.
 * row.id is the work-order database id. row.orderId is doorOrders.id.
 */
import type { WorkOrder } from "@/pages/admin/AdminWorkOrders";
import { selectedOrderId } from "@/components/admin/workOrderLink";

export const NEW_WORK_ORDER_PATH = "/admin/work-orders";

/** selectedOrderId allows integers past the safe range. Links must not. */
function linkedCommercialOrderId(value: unknown): number | null {
  const id = selectedOrderId(value);
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0) return null;
  return id;
}

export function commercialOrderLink(orderId: unknown): string | null {
  const id = linkedCommercialOrderId(orderId);
  if (id === null) return null;
  return `/admin/orders-db?orderId=${id}`;
}

function safeParseJsonArray(val: unknown): unknown[] {
  if (Array.isArray(val)) return val;
  if (typeof val === "string" && val.trim() !== "") {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
      console.error("Failed to parse JSON field:", error);
      return [];
    }
  }
  return [];
}

export function mapDbWORow(row: any): WorkOrder {
  const commercialOrderId = linkedCommercialOrderId(row.orderId);
  return {
    id: row.woNumber,
    dbId: row.id,
    ...(commercialOrderId === null ? {} : { orderId: commercialOrderId }),
    woNumber: row.woNumber,
    poNumber: row.poNumber,
    distributorName: row.distributorName,
    distributorPhone: row.distributorPhone ?? "",
    issuedAt: new Date(row.issuedAt).toLocaleString("ar-SA"),
    startDate: row.startDate,
    dueDate: row.dueDate,
    status: row.status,
    priority: row.priority,
    orderType: row.orderType,
    totalDoors: row.totalDoors,
    totalValue: row.totalValue,
    doors: safeParseJsonArray(row.doors) as WorkOrder["doors"],
    deptTasks: safeParseJsonArray(row.deptTasks) as WorkOrder["deptTasks"],
    supervisorName: row.supervisorName ?? "",
    notes: row.notes ?? undefined,
    progressPercent: row.progressPercent,
    cancelReason: row.cancelReason ?? undefined,
    cancelledBy: row.cancelledBy ?? undefined,
    cancelledAt: row.cancelledAt ?? undefined,
  };
}
