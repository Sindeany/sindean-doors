/**
 * Recovery remediation (docs/SINDEAN-RECOVERY-REMEDIATION.md): pure rules added for the staging
 * findings A, B, E, F and G. Database-backed paths are covered in the existing router suites.
 */
import { describe, expect, it } from "vitest";
import {
  bomCoverageGaps,
  catalogRequiredGaps,
  describeOrderSpecification,
  jsonRecord,
} from "../shared/order-specification.js";
import { draftTotalMinorFromWholeSar, paymentWorklistAction } from "./advance-payment.js";
import {
  legacyFrameColorNotes,
  manufacturingApprovalProblems,
  manufacturingSpecContext,
} from "./commercial-order-lifecycle.js";
import { minorToSarInput, parseSarToMinor } from "../client/src/lib/staffOrderPayment.js";

const catalog = [
  {
    id: "dimensions",
    label: "المقاسات",
    enabled: true,
    groups: [
      { id: "width", label: "عرض الباب", type: "number_input", required: true, enabled: true, unit: "سم" },
      { id: "door_leaf_height", label: "طول الدرفة", type: "number_input", required: true, enabled: true, unit: "سم" },
      { id: "wall_thickness", label: "سماكة الجدار", type: "number_input", required: false, enabled: true },
      { id: "disabled_dim", label: "معطل", type: "number_input", required: true, enabled: false },
    ],
  },
  {
    id: "finish",
    label: "التشطيب",
    enabled: true,
    groups: [
      {
        id: "color_choice",
        label: "اللون",
        type: "color_swatches",
        required: true,
        enabled: true,
        values: [
          { id: "beige", label: "بيج" },
          { id: "white", label: "أبيض" },
        ],
      },
      { id: "lock", label: "القفل", type: "radio_cards", required: false, enabled: true, values: [{ id: "mortise", label: "مورتيز" }] },
      { id: "photos", label: "صور", type: "file_upload", required: true, enabled: true },
    ],
  },
  { id: "hidden", label: "قسم معطل", enabled: false, groups: [{ id: "x", label: "x", type: "text_input", required: true }] },
];

describe("G: manufacturing-mandatory specification at approval", () => {
  const good = {
    productName: "باب WPC",
    totalDoors: 1,
    dimensions: { width: 90, door_leaf_height: 210 },
    selections: { color_choice: "beige", frame_color: "same_as_door" },
  };

  it("accepts a complete order", () => {
    expect(manufacturingApprovalProblems(good)).toEqual([]);
  });

  it("reports every missing manufacturing field instead of one at a time", () => {
    const problems = manufacturingApprovalProblems({
      productName: "",
      totalDoors: 0,
      dimensions: { opening_height: 215 },
      selections: {},
    });
    const text = problems.join(" | ");
    expect(text).toContain("عدد الأبواب");
    expect(text).toContain("اسم المنتج");
    expect(text).toContain("عرض الباب");
    expect(text).toContain("طول الدرفة");
    expect(text).toContain("color_choice");
  });

  it("never treats the structural opening height as the door leaf height", () => {
    const problems = manufacturingApprovalProblems({ ...good, dimensions: { width: 90, opening_height: 215 } });
    expect(problems.join(" ")).toContain("طول الدرفة");
  });

  it("keeps a missing frame color as an approval block while the order is still in review", () => {
    const order = { ...good, selections: { color_choice: "beige" } };
    for (const status of ["draft", "coordinator_review", "admin_review"] as const) {
      const context = manufacturingSpecContext(status);
      expect(context).toBe("approval");
      expect(manufacturingApprovalProblems(order, context).join(" ")).toContain("frame_color");
      expect(legacyFrameColorNotes(order, context)).toEqual([]);
    }
  });

  it("does not treat a missing frame color as a manufacturing block after approval, and records a legacy note", () => {
    const order = { ...good, selections: { color_choice: "beige" } };
    const context = manufacturingSpecContext("approved");
    expect(context).toBe("work_order");
    expect(manufacturingApprovalProblems(order, context)).toEqual([]);
    expect(legacyFrameColorNotes(order, context)).toEqual([
      "لون الإطار غير محدد في هذا الطلب (اعتُمد قبل إضافة الحقل) — يحدده مدير الإنتاج عند إصدار أمر التشغيل",
    ]);
    expect(manufacturingSpecContext("cancelled")).toBe("work_order");
    expect(
      legacyFrameColorNotes({ selections: { color_choice: "beige", frame_color: "white" } }, context)
    ).toEqual([]);
  });
});

describe("G: catalog-required options (commercially required, shown at review)", () => {
  it("lists required enabled data groups with no answer, ignoring disabled groups and uploads", () => {
    expect(catalogRequiredGaps(catalog, {}, {})).toEqual([
      { id: "width", label: "عرض الباب" },
      { id: "door_leaf_height", label: "طول الدرفة" },
      { id: "color_choice", label: "اللون" },
    ]);
  });

  it("is satisfied by stored dimensions and selections; blank or non-positive values do not count", () => {
    expect(catalogRequiredGaps(catalog, { color_choice: "beige" }, { width: 90, door_leaf_height: 210 })).toEqual([]);
    expect(catalogRequiredGaps(catalog, { color_choice: "  " }, { width: 0, door_leaf_height: "210" })).toEqual([
      { id: "width", label: "عرض الباب" },
      { id: "door_leaf_height", label: "طول الدرفة" },
      { id: "color_choice", label: "اللون" },
    ]);
  });

  it("returns nothing for a missing or malformed catalog (never invents requirements)", () => {
    expect(catalogRequiredGaps(null, {}, {})).toEqual([]);
    expect(catalogRequiredGaps("oops", {}, {})).toEqual([]);
  });
});

describe("A: specification rows keep the stored value next to the catalog label", () => {
  it("labels known keys, keeps unknown keys, and never replaces the stored value", () => {
    const rows = describeOrderSpecification(
      catalog,
      { color_choice: "beige", lock: "mortise", custom_key: "x" },
      { width: 90, door_leaf_height: 210 }
    );
    expect(rows).toEqual([
      { key: "width", label: "عرض الباب", stored: "90", display: "90", kind: "dimension", unit: "سم" },
      { key: "door_leaf_height", label: "طول الدرفة", stored: "210", display: "210", kind: "dimension", unit: "سم" },
      { key: "color_choice", label: "اللون", stored: "beige", display: "بيج", kind: "selection" },
      { key: "lock", label: "القفل", stored: "mortise", display: "مورتيز", kind: "selection" },
      { key: "custom_key", label: "custom_key", stored: "x", display: "x", kind: "selection" },
    ]);
  });

  it("shows a value the catalog does not know exactly as stored", () => {
    const [row] = describeOrderSpecification(catalog, { color_choice: "teal" }, null);
    expect(row).toMatchObject({ stored: "teal", display: "teal" });
  });

  it("parses JSON-encoded columns and rejects malformed ones", () => {
    expect(jsonRecord('{"color_choice":"beige"}')).toEqual({ color_choice: "beige" });
    expect(jsonRecord("{bad")).toBeNull();
    expect(jsonRecord([1])).toBeNull();
  });
});

describe("F: BOM coverage gaps against the approved snapshot", () => {
  it("flags a selected lock or hinge that no snapshot line covers", () => {
    const gaps = bomCoverageGaps({ lock: "mortise", hinge: "3_hinges" }, ["wpc_board"]);
    expect(gaps).toHaveLength(2);
    expect(gaps[0]).toContain("mortise");
    expect(gaps[1]).toContain("3_hinges");
  });

  it("is silent when the snapshot covers the category or the order selects no such component", () => {
    expect(bomCoverageGaps({ lock: "mortise" }, ["wpc_board", "lock"])).toEqual([]);
    expect(bomCoverageGaps({ lock: "none", hinge: "بدون" }, ["wpc_board"])).toEqual([]);
    expect(bomCoverageGaps({}, [])).toEqual([]);
    expect(bomCoverageGaps(null, [])).toEqual([]);
  });
});

describe("E: contract total suggestion is exact and never automatic", () => {
  it("converts the whole-SAR order price to halalas with BigInt", () => {
    expect(draftTotalMinorFromWholeSar(2500)).toBe("250000");
    expect(draftTotalMinorFromWholeSar(Number.MAX_SAFE_INTEGER)).toBe(`${BigInt(Number.MAX_SAFE_INTEGER) * 100n}`);
  });

  it("offers no suggestion for zero, negative, fractional or non-numeric prices", () => {
    for (const value of [0, -5, 12.5, Number.NaN, "2500", null, undefined]) {
      expect(draftTotalMinorFromWholeSar(value)).toBeNull();
    }
  });

  it("prefills the exact text the accepted-total parser accepts (round trip, no float)", () => {
    for (const minor of ["250000", "5", "99", "100", "123456789012345678"]) {
      const text = minorToSarInput(minor);
      expect(parseSarToMinor(text)).toMatchObject({ ok: true, minor });
    }
    expect(minorToSarInput("5")).toBe("0.05");
    expect(minorToSarInput(null)).toBe("");
    expect(minorToSarInput("1.5")).toBe("");
  });
});

describe("B: payment worklist classification", () => {
  const base = { commercialStatus: "approved", materialState: "pending_materials", acceptedTotalMinor: 100_000n, paid: 0n };

  it("asks to fix the accepted total while materials have not started", () => {
    expect(paymentWorklistAction({ ...base, commercialStatus: "admin_review", acceptedTotalMinor: null })).toBe(
      "set_accepted_total"
    );
    expect(paymentWorklistAction({ ...base, acceptedTotalMinor: null, materialState: "fully_reserved" })).toBeNull();
  });

  it("asks to record a payment for an open order with an open balance (phase 2: also during review)", () => {
    expect(paymentWorklistAction(base)).toBe("record_payment");
    expect(paymentWorklistAction({ ...base, paid: 60_000n })).toBe("record_payment");
    expect(paymentWorklistAction({ ...base, paid: 100_000n })).toBeNull();
    expect(paymentWorklistAction({ ...base, commercialStatus: "admin_review" })).toBe("record_payment");
    expect(paymentWorklistAction({ ...base, commercialStatus: "rejected" })).toBeNull();
    expect(paymentWorklistAction({ ...base, commercialStatus: "cancelled" })).toBeNull();
    // Before approval the contract total is the ceiling.
    expect(
      paymentWorklistAction({ ...base, commercialStatus: "draft", acceptedTotalMinor: null, contractTotalMinor: 100_000n })
    ).toBe("record_payment");
  });

  it("surfaces unverifiable or contradictory money instead of hiding the order", () => {
    expect(paymentWorklistAction({ ...base, paid: null })).toBe("verify_financials");
    expect(paymentWorklistAction({ ...base, paid: 100_001n })).toBe("verify_financials");
    expect(paymentWorklistAction({ ...base, acceptedTotalMinor: "abc" })).toBe("verify_financials");
    expect(paymentWorklistAction({ ...base, acceptedTotalMinor: 0n })).toBe("verify_financials");
  });
});
