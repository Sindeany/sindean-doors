/**
 * Commercial approval desk copy: the contract total is fixed on approval,
 * and the approved banner names the real material outcome.
 */
import { readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import { BOM_RULES_NOT_BOUND_ALERT, MATERIAL_SHORTAGE_ALERT } from "../shared/material-alerts.js";
import {
  CONTRACT_TOTAL_FIXED_ON_APPROVAL_AR,
  MATERIALS_FULLY_RESERVED_AR,
  MATERIALS_PARTIAL_SHORTAGE_AR,
  approvedMaterialsHeadline,
} from "../client/src/lib/approvalMaterials.ts";

const page = readFileSync(new URL("../client/src/pages/admin/StaffCommercialApprovalDesk.tsx", import.meta.url), "utf8");

describe("approved materials headline", () => {
  it("names a full reservation, a shortage, and unbound rules", () => {
    expect(approvedMaterialsHeadline({ materialState: "fully_reserved", materialAlerts: [], bomReady: true })).toBe(
      MATERIALS_FULLY_RESERVED_AR
    );
    expect(
      approvedMaterialsHeadline({
        materialState: "partially_reserved",
        materialAlerts: [MATERIAL_SHORTAGE_ALERT],
        bomReady: true,
      })
    ).toBe(MATERIALS_PARTIAL_SHORTAGE_AR);
    expect(
      approvedMaterialsHeadline({
        materialState: "pending_materials",
        materialAlerts: [MATERIAL_SHORTAGE_ALERT],
        bomReady: true,
      })
    ).toBe(MATERIALS_PARTIAL_SHORTAGE_AR);
    expect(
      approvedMaterialsHeadline({
        materialState: "pending_materials",
        materialAlerts: [BOM_RULES_NOT_BOUND_ALERT],
        bomReady: false,
      })
    ).toBe(BOM_RULES_NOT_BOUND_ALERT);
    expect(
      approvedMaterialsHeadline({ materialState: "pending_materials", materialAlerts: [], bomReady: false })
    ).toBe("قواعد المواد غير مربوطة");
  });

  it("does not call a partial reservation or unbound rules fully reserved", () => {
    expect(MATERIALS_FULLY_RESERVED_AR).toBe("محجوز بالكامل");
    expect(MATERIALS_PARTIAL_SHORTAGE_AR).toBe("حجز جزئي (نقص)");
    expect(approvedMaterialsHeadline({ materialState: "released", materialAlerts: [], bomReady: true })).toBe(
      "تم صرف المواد"
    );
  });
});

describe("approval desk copy", () => {
  it("says the contract total is fixed automatically at approval", () => {
    expect(CONTRACT_TOTAL_FIXED_ON_APPROVAL_AR).toBe("يُثبَّت الإجمالي التعاقدي تلقائياً عند الاعتماد");
    expect(page).toContain("CONTRACT_TOTAL_FIXED_ON_APPROVAL_AR");
    expect(page).not.toContain("من مكتب الدفعات بإجراء واعٍ من منسق المبيعات");
  });

  it("shows the material headline after approval and not the payments-desk sentence", () => {
    expect(page).toContain("approvedMaterialsHeadline");
    expect(page).toContain("approved-materials-status");
    expect(page).not.toContain("جاهز لمكتب الدفعات وحجز المواد");
  });
});
