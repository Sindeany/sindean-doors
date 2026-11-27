import { describe, expect, it } from "vitest";
import { arabicDoorCount } from "@/lib/arabicDoorCount";
import { catalogValueLabel, catalogValueLabelKeepingNote } from "@/lib/catalogLabels";
import { materialLineStockView } from "@/lib/materialRelease";

const colorCatalog = [
  {
    id: "door_color",
    enabled: true,
    groups: [
      {
        id: "color_choice",
        label: "اختر اللون",
        enabled: true,
        type: "color_swatches",
        values: [
          { id: "beige", label: "بيج" },
          { id: "standard_lock", label: "قفل عادي" },
        ],
      },
    ],
  },
];

describe("arabic door count", () => {
  it("uses the counted form for 1, 2, 3, 10, 11, and 100", () => {
    expect(arabicDoorCount(1)).toBe("باب واحد");
    expect(arabicDoorCount(2)).toBe("بابان");
    expect(arabicDoorCount(3)).toBe("3 أبواب");
    expect(arabicDoorCount(10)).toBe("10 أبواب");
    expect(arabicDoorCount(11)).toBe("11 باباً");
    expect(arabicDoorCount(100)).toBe("100 باب");
  });
});

describe("catalog value label", () => {
  it("returns the catalog name for a known key and the key itself when it is unknown", () => {
    expect(catalogValueLabel(colorCatalog, "beige")).toBe("بيج");
    expect(catalogValueLabel(colorCatalog, "not_in_catalog")).toBe("not_in_catalog");
  });
});

describe("catalog value label keeping a note", () => {
  it("names the value before the note and leaves the note and unknown values as written", () => {
    expect(catalogValueLabelKeepingNote(colorCatalog, "beige (نفس لون الباب)")).toBe("بيج (نفس لون الباب)");
    expect(catalogValueLabelKeepingNote(colorCatalog, "beige، Standard")).toBe("بيج، Standard");
    expect(catalogValueLabelKeepingNote(colorCatalog, "Standard")).toBe("Standard");
    expect(catalogValueLabelKeepingNote(colorCatalog, "غير محدد")).toBe("غير محدد");
  });
});

describe("material line stock label", () => {
  it("says the line is not reserved yet when available stock covers the requirement", () => {
    expect(
      materialLineStockView({ isReserved: false, requiredQty: 4, availableQty: 4 })
    ).toEqual({ kind: "unreserved", label: "غير محجوز بعد" });
    expect(
      materialLineStockView({ isReserved: false, requiredQty: "2", availableQty: "9" })
    ).toEqual({ kind: "unreserved", label: "غير محجوز بعد" });
  });

  it("says the line is short only when available stock is below the requirement", () => {
    expect(
      materialLineStockView({ isReserved: false, requiredQty: 4, availableQty: 3 })
    ).toEqual({ kind: "short", label: "نقص (1)" });
  });

  it("keeps a reserved line labeled as reserved", () => {
    expect(
      materialLineStockView({ isReserved: true, requiredQty: 4, availableQty: 0 })
    ).toEqual({ kind: "reserved", label: "محجوز" });
  });
});
