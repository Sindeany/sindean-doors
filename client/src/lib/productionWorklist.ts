/**
 * Production-manager worklist split.
 *
 * The creation preview blocks an order whose accepted total is missing or not a positive
 * exact minor amount (`parseExactMinor` then `<= 0`). `orders.list` already returns
 * `acceptedTotalMinor`, so the list can separate those orders before the wizard opens.
 * This is only that one check. A commercial release, registered door identities, and the
 * derived manufacturing spec are not on this payload; the server preview still decides them.
 *
 * The check stays out of `isWorkOrderEligibleOrder`. The wizard uses that predicate to fill
 * its order picker, so folding the total in would hide orders the wizard can still open.
 */
import {
  activeWorkOrderDoorCount,
  isWorkOrderEligibleOrder,
  remainingContractDoors,
} from "@/components/admin/workOrderLink";

export type ProductionWorklistOrder = {
  id: number;
  status: string;
  commercialStatus?: string | null;
  totalDoors?: unknown;
  acceptedTotalMinor?: unknown;
};

export type ProductionWorklistWorkOrder = {
  orderId: number | null;
  status: string;
  totalDoors: number | null;
};

export type ProductionWorklistPlacement = {
  bucket: "ready" | "awaiting_total";
  remaining: number;
};

/** Same acceptance rule as the work-order preview: a positive exact minor amount. */
export function hasAcceptedContractTotal(value: unknown): boolean {
  const minor = exactMinor(value);
  return minor != null && minor > 0n;
}

/**
 * Approved orders with doors still outside active work orders.
 * `null` means the row does not belong on the production worklist.
 */
export function classifyProductionWorklistOrder(
  order: ProductionWorklistOrder,
  workOrders: readonly ProductionWorklistWorkOrder[],
): ProductionWorklistPlacement | null {
  if (!isWorkOrderEligibleOrder(order)) return null;
  const remaining = remainingContractDoors(
    order.totalDoors,
    activeWorkOrderDoorCount(order.id, workOrders),
  );
  if (remaining == null || remaining <= 0) return null;
  return {
    bucket: hasAcceptedContractTotal(order.acceptedTotalMinor) ? "ready" : "awaiting_total",
    remaining,
  };
}

/** Exact integer minor units. Unsafe JS numbers are rejected, matching the server parser. */
function exactMinor(value: unknown): bigint | null {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) return null;
    return BigInt(value);
  }
  if (typeof value === "string" && /^(0|[1-9][0-9]*)$/.test(value)) return BigInt(value);
  return null;
}
