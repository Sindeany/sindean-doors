import { describe, expect, it } from "vitest";
import { buildPackingStickers } from "../client/src/lib/packingSticker.js";

describe("packing sticker data", () => {
  it("numbers each door against the order total and keeps customer data off the label", () => {
    const doors = [
      {
        doorNumber: 12,
        doorId: "SD-2026-0007-D12",
        width: 80,
        height: 200,
        color: "أبيض",
        direction: "left",
        customerName: "أحمد العميل",
        customerPhone: "0551111111",
        address: "الرياض، حي النرجس، شارع 5",
        distributorName: "مؤسسة السرية",
        distributorPhone: "0500000000",
      },
      {
        doorNumber: 3,
        doorId: "SD-2026-0007-D03",
        width: 90,
        height: 210,
        color: "سنديان",
        openingType: "مفرد",
        direction: "right",
        customerName: "سارة",
        customerPhone: "0552222222",
        address: "جدة، شارع التحلية",
      },
    ];

    const stickers = buildPackingStickers({
      canonicalNumber: "SD-2026-0007",
      totalDoors: 12,
      doors,
    });

    expect(stickers.map((sticker) => sticker.positionLabel)).toEqual(["باب 3 من 12", "باب 12 من 12"]);
    expect(stickers[0]).toEqual({
      canonicalNumber: "SD-2026-0007",
      positionLabel: "باب 3 من 12",
      doorId: "SD-2026-0007-D03",
      sizeLabel: "90 × 210 سم",
      color: "سنديان",
      openingType: "مفرد",
      direction: "يمين",
      qrText: "SD-2026-0007-D03",
    });
    expect(stickers.every((sticker) => sticker.qrText === sticker.doorId)).toBe(true);

    const serialized = JSON.stringify(stickers);
    expect(serialized).not.toContain("أحمد");
    expect(serialized).not.toContain("سارة");
    expect(serialized).not.toContain("0551111111");
    expect(serialized).not.toContain("0552222222");
    expect(serialized).not.toContain("0500000000");
    expect(serialized).not.toContain("النرجس");
    expect(serialized).not.toContain("التحلية");
    expect(serialized).not.toContain("مؤسسة السرية");
    expect(serialized).not.toContain("customerName");
    expect(serialized).not.toContain("address");
  });

  it("prints the Arabic catalog name for the color and keeps unknown values as stored", () => {
    const catalog = [
      {
        id: "door_color",
        enabled: true,
        groups: [
          {
            id: "color_choice",
            label: "اختر اللون",
            enabled: true,
            type: "color_swatches",
            values: [{ id: "beige", label: "بيج" }],
          },
        ],
      },
    ];
    const stickers = buildPackingStickers({
      canonicalNumber: "SD-2026-0008",
      totalDoors: 3,
      catalog,
      doors: [
        { doorNumber: 1, doorId: "SD-2026-0008-D01", width: 80, height: 200, color: "beige" },
        { doorNumber: 2, doorId: "SD-2026-0008-D02", width: 80, height: 200, color: "not_in_catalog" },
        { doorNumber: 3, doorId: "SD-2026-0008-D03", width: 80, height: 200, color: "أبيض" },
      ],
    });
    expect(stickers.map((sticker) => sticker.color)).toEqual(["بيج", "not_in_catalog", "أبيض"]);

    const withoutCatalog = buildPackingStickers({
      canonicalNumber: "SD-2026-0008",
      totalDoors: 1,
      doors: [{ doorNumber: 1, doorId: "SD-2026-0008-D01", color: "beige" }],
    });
    expect(withoutCatalog[0].color).toBe("beige");
  });
});