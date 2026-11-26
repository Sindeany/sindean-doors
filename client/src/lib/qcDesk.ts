export type QcDeskOrderRef = {
  id: number;
  qcStatus: string;
};

/**
 * Opening the QC desk selects the first order waiting for inspection.
 * A choice the user already made stays. If that order left the list, or none
 * is waiting, the first row is used.
 */
export function selectDefaultQcDeskOrder<T extends QcDeskOrderRef>(
  orders: readonly T[],
  selectedId: number | null
): T | null {
  if (selectedId != null) {
    const chosen = orders.find((order) => order.id === selectedId);
    if (chosen) return chosen;
  }
  return orders.find((order) => order.qcStatus === "pending") ?? orders[0] ?? null;
}
