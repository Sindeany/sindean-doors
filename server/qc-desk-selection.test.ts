import { describe, expect, it } from "vitest";
import { selectDefaultQcDeskOrder } from "../client/src/lib/qcDesk.js";

const queue = [
  { id: 1, qcStatus: "not_ready" },
  { id: 2, qcStatus: "pending" },
  { id: 3, qcStatus: "passed" },
];

describe("selectDefaultQcDeskOrder", () => {
  it("selects the first order waiting for inspection when one exists", () => {
    expect(selectDefaultQcDeskOrder(queue, null)?.id).toBe(2);
  });

  it("selects the first order in the list when none is waiting for inspection", () => {
    const withoutPending = queue.filter((order) => order.qcStatus !== "pending");
    expect(selectDefaultQcDeskOrder(withoutPending, null)?.id).toBe(1);
    expect(selectDefaultQcDeskOrder([], null)).toBeNull();
  });

  it("keeps an order the inspector already chose", () => {
    expect(selectDefaultQcDeskOrder(queue, 3)?.id).toBe(3);
  });
});
