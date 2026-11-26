/**
 * Production worklist split. The functions are the ones AdminWorkOrders uses.
 * No database and no React: this repo has no jsdom.
 */
import { readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import { isWorkOrderEligibleOrder } from "@/components/admin/workOrderLink";
import {
  classifyProductionWorklistOrder,
  hasAcceptedContractTotal,
  type ProductionWorklistOrder,
} from "@/lib/productionWorklist";

function order(partial: Partial<ProductionWorklistOrder> = {}): ProductionWorklistOrder {
  return {
    id: 15,
    status: "confirmed",
    commercialStatus: "approved",
    totalDoors: 4,
    acceptedTotalMinor: 250_000n,
    ...partial,
  };
}

const covered = [{ orderId: 15, status: "issued", totalDoors: 4 }];

describe("production worklist contract-total split", () => {
  it("treats only a positive exact minor amount as a fixed contract total", () => {
    expect(hasAcceptedContractTotal(250_000n)).toBe(true);
    expect(hasAcceptedContractTotal(250_000)).toBe(true);
    expect(hasAcceptedContractTotal("250000")).toBe(true);
    for (const value of [null, undefined, 0, 0n, -5n, "", "0", "12.5", 1.5, Number.MAX_SAFE_INTEGER + 1]) {
      expect(hasAcceptedContractTotal(value)).toBe(false);
    }
  });

  it("lists an approved order with a fixed total as ready for a work order", () => {
    expect(classifyProductionWorklistOrder(order(), [])).toEqual({ bucket: "ready", remaining: 4 });
    expect(classifyProductionWorklistOrder(order({ acceptedTotalMinor: "250000" }), [
      { orderId: 15, status: "cancelled", totalDoors: 4 },
      { orderId: 15, status: "issued", totalDoors: 1 },
    ])).toEqual({ bucket: "ready", remaining: 3 });
  });

  it("holds an approved order with no fixed total for the payment desk", () => {
    for (const acceptedTotalMinor of [null, undefined, 0n, 0, "0"]) {
      expect(classifyProductionWorklistOrder(order({ acceptedTotalMinor }), [])).toEqual({
        bucket: "awaiting_total",
        remaining: 4,
      });
    }
  });

  it("hides a cancelled order and an order whose doors are already on active work orders", () => {
    expect(classifyProductionWorklistOrder(order({ status: "cancelled" }), [])).toBeNull();
    expect(classifyProductionWorklistOrder(order({ commercialStatus: "cancelled" }), [])).toBeNull();
    expect(classifyProductionWorklistOrder(order({ status: "delivered" }), [])).toBeNull();
    expect(classifyProductionWorklistOrder(order({ commercialStatus: "admin_review" }), [])).toBeNull();
    expect(classifyProductionWorklistOrder(order(), covered)).toBeNull();
    expect(classifyProductionWorklistOrder(order({ acceptedTotalMinor: null }), covered)).toBeNull();
  });

  it("keeps the wizard order picker on eligibility alone", () => {
    expect(isWorkOrderEligibleOrder({ status: "confirmed", commercialStatus: "approved" })).toBe(true);
    const wizard = readFileSync("client/src/components/admin/CreateWorkOrderWizard.tsx", "utf8");
    expect(wizard).toContain("isWorkOrderEligibleOrder(order)");
    expect(wizard).not.toContain("hasAcceptedContractTotal");
    expect(wizard).not.toContain("classifyProductionWorklistOrder");

    const page = readFileSync("client/src/pages/admin/AdminWorkOrders.tsx", "utf8");
    expect(page).toContain("classifyProductionWorklistOrder");
    expect(page).toContain("جاهزة لأمر التشغيل");
    expect(page).toContain("بانتظار تثبيت الإجمالي التعاقدي في مكتب الدفعات");
    expect(page).toContain('staffRoleLabelAr("sales_coordinator")');
    expect(page).toContain("<WorklistOrderRows orders={waiting.ready} onCreate={onCreate} />");
    expect(page).toContain("<WorklistOrderRows orders={waiting.awaitingTotal} />");
  });
});
