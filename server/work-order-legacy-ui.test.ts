/**
 * Linked commercial-order display and the workflow shortcut to work orders.
 * These tests call the production helpers. They do not mount React: Vitest
 * here runs in node, with no jsdom or Testing Library.
 */
import { readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import {
  assertSubmittableOrderId,
  orderSelectionError,
} from "@/components/admin/workOrderLink";
import {
  commercialOrderLink,
  mapDbWORow,
  NEW_WORK_ORDER_PATH,
} from "@/components/admin/workOrderDisplay";

function workOrderRow(orderId: unknown, id = 44) {
  return {
    id,
    orderId,
    woNumber: "WO-2026-1000",
    poNumber: "PO-15",
    distributorName: "عميل",
    distributorPhone: "0500000015",
    issuedAt: 1_700_000_000_000,
    startDate: "2026-01-01",
    dueDate: "2026-01-15",
    status: "issued",
    priority: "normal",
    orderType: "standard",
    totalDoors: 2,
    totalValue: 3600,
    doors: [],
    deptTasks: [],
    supervisorName: "مشرف",
    progressPercent: 0,
  };
}

describe("linked commercial order display", () => {
  it("keeps the work-order database id distinct from doorOrders.id", () => {
    const mapped = mapDbWORow(workOrderRow(15, 44));
    expect(mapped.dbId).toBe(44);
    expect(mapped.orderId).toBe(15);
    expect(mapped.id).toBe("WO-2026-1000");
    expect(mapped.dbId).not.toBe(mapped.orderId);
  });

  it("preserves a positive commercial order id from the work-order row", () => {
    const mapped = mapDbWORow(workOrderRow(15, 44));
    expect(mapped.orderId).toBe(15);
    expect(commercialOrderLink(mapped.orderId)).toBe("/admin/orders-db?orderId=15");
  });

  it("hides the link when the commercial id is missing or not a positive integer", () => {
    for (const orderId of [undefined, null, 0, -4, 1.5, "15", Number.NaN, Number.POSITIVE_INFINITY, ""]) {
      const mapped = mapDbWORow(workOrderRow(orderId, 44));
      expect(mapped.dbId).toBe(44);
      expect(mapped.orderId).toBeUndefined();
      expect(commercialOrderLink(orderId)).toBeNull();
    }
  });

  it("rejects integers outside the safe range and does not build a link", () => {
    const beyondSafe = Number.MAX_SAFE_INTEGER + 1;
    const huge = 1e21;
    expect(beyondSafe).toBe(9007199254740992);
    expect(Number.isSafeInteger(beyondSafe)).toBe(false);
    expect(Number.isSafeInteger(huge)).toBe(false);
    for (const orderId of [beyondSafe, huge]) {
      const mapped = mapDbWORow(workOrderRow(orderId, 44));
      expect(mapped.dbId).toBe(44);
      expect(mapped.orderId).toBeUndefined();
      expect(commercialOrderLink(orderId)).toBeNull();
      expect(JSON.stringify(mapped)).not.toContain(String(orderId));
    }
    const kept = mapDbWORow(workOrderRow(Number.MAX_SAFE_INTEGER, 44));
    expect(kept.orderId).toBe(Number.MAX_SAFE_INTEGER);
    expect(commercialOrderLink(kept.orderId)).toBe(
      `/admin/orders-db?orderId=${Number.MAX_SAFE_INTEGER}`
    );
  });

  it("does not copy the work-order id into the commercial order link", () => {
    const mapped = mapDbWORow(workOrderRow(undefined, 15));
    expect(mapped.dbId).toBe(15);
    expect(mapped.orderId).toBeUndefined();
    expect(commercialOrderLink(mapped.dbId)).toBe("/admin/orders-db?orderId=15");
    expect(commercialOrderLink(mapped.orderId)).toBeNull();
  });
});

describe("workflow shortcut to the work-orders page", () => {
  it("points the new-work-order action at the approved page", () => {
    expect(NEW_WORK_ORDER_PATH).toBe("/admin/work-orders");
    const page = readFileSync("client/src/pages/admin/AdminWorkflow.tsx", "utf8");
    expect(page).toContain("navigate(NEW_WORK_ORDER_PATH)");
    expect(page).not.toContain("CreateWorkOrderWizard");
    expect(page).not.toContain("workOrders.create");
    expect(page).not.toContain("prefillOrder");
    expect(page).not.toContain("manual=1");
  });
});

describe("manual work-order selection remains guarded", () => {
  it("still requires a positive commercial order id before issuance", () => {
    expect(orderSelectionError(null)).toContain("اختر الطلب التجاري");
    expect(orderSelectionError(0)).toContain("غير صالح");
    expect(orderSelectionError(1.5)).toContain("غير صالح");
    expect(assertSubmittableOrderId(15)).toBe(15);
    expect(commercialOrderLink(assertSubmittableOrderId(15))).toBe(
      "/admin/orders-db?orderId=15"
    );
  });
});
