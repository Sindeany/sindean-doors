/**
 * Pure rules for creating work orders (P0 phase 3): specification derivation, manufacture
 * confirmations, registered-door verification, numbering and exact value allocation.
 * No database. The router/transaction behaviour is covered in work-order-creation.test.ts.
 */
import { describe, expect, it } from "vitest";
import {
  allocateValueMinor,
  buildDeptTasks,
  buildWorkOrderDoorLines,
  deriveApprovedSpec,
  doorCodeFor,
  frameArchitraveMeasures,
  UNSPECIFIED_MEASURE,
  isIsoDate,
  nextWorkOrderNumber,
  normalizeConfirmationGroups,
  parseConfirmationGroups,
  bindConfirmationFrameColors,
  PARTIAL_MULTI_GROUP_MESSAGE,
  partialSplitRefusal,
  readSiblingValueMinor,
  verifyRegisteredDoors,
  type ApprovedSpec,
  type RegisteredDoorRow,
} from "./work-order-spec.js";

const goodOrder = {
  productName: "Flush Door",
  dimensions: { width: 90, door_leaf_height: 210, opening_height: 215 },
  selections: { color_choice: "White", frame_color: "same_as_door", lock: "Mortise", hinge: "3 مفصلات" },
};

describe("deriveApprovedSpec", () => {
  it("copies width and leaf height exactly and never uses opening_height as a door height", () => {
    const verdict = deriveApprovedSpec(goodOrder);
    expect(verdict).toEqual({
      ok: true,
      value: {
        model: "Flush Door",
        width: 90,
        height: 210,
        doorColor: "White",
        lockType: "Mortise",
        hingeType: "3 مفصلات",
        frameColor: "White",
        frameColorSource: "same_as_door",
      },
    });
    const onlyOpening = deriveApprovedSpec({ ...goodOrder, dimensions: { width: 90, opening_height: 215 } });
    expect(onlyOpening.ok).toBe(false);
    if (!onlyOpening.ok) expect(onlyOpening.problems.join(" ")).toContain("طول الدرفة غير موجود");
  });

  it("accepts the alternative keys and JSON-encoded columns without converting units", () => {
    const verdict = deriveApprovedSpec({
      productName: " Door ",
      dimensions: JSON.stringify({ door_leaf_width: 800, height: 2100 }),
      selections: JSON.stringify({ color_choice: "beige", frame_color: "same_as_door" }),
    });
    expect(verdict).toMatchObject({ ok: true, value: { model: "Door", width: 800, height: 2100, doorColor: "beige" } });
  });

  it("refuses missing, conflicting, invalid and fractional dimensions with the data to fix", () => {
    const cases: Array<[unknown, string]> = [
      [null, "مقاسات الطلب غير موجودة"],
      [{ door_leaf_height: 210 }, "عرض الباب غير موجود"],
      [{ width: 90, door_leaf_width: 91, height: 210 }, "عرض الباب متعارض"],
      [{ width: 90, height: 0 }, "ليس مقاساً مخزناً صالحاً"],
      [{ width: "90", height: 210 }, "ليس مقاساً مخزناً صالحاً"],
      [{ width: 87.5, height: 210 }, "كسري"],
      [{ width: 90, height: 209.9 }, "كسري"],
    ];
    for (const [dimensions, expected] of cases) {
      const verdict = deriveApprovedSpec({ ...goodOrder, dimensions });
      expect(verdict.ok).toBe(false);
      if (!verdict.ok) expect(verdict.problems.join(" ")).toContain(expected);
    }
  });

  it("refuses a missing product name and non-text selections, but stores absent lock and hinge as null", () => {
    expect(deriveApprovedSpec({ ...goodOrder, productName: "  " }).ok).toBe(false);
    expect(deriveApprovedSpec({ ...goodOrder, selections: { color_choice: "beige", frame_color: "same_as_door", lock: 5 } }).ok).toBe(false);
    expect(deriveApprovedSpec({ ...goodOrder, selections: { color_choice: "beige", frame_color: "same_as_door" } })).toMatchObject({
      ok: true,
      value: { doorColor: "beige", lockType: null, hingeType: null, frameColor: "beige", frameColorSource: "same_as_door" },
    });
  });

  it("requires the door color and never substitutes a default for it", () => {
    for (const selections of [{}, { color_choice: "" }, { color_choice: "   " }, { lock: "mortise" }]) {
      const verdict = deriveApprovedSpec({ ...goodOrder, selections });
      expect(verdict.ok).toBe(false);
      if (!verdict.ok) expect(verdict.problems.join(" ")).toContain("color_choice");
    }
    const numeric = deriveApprovedSpec({ ...goodOrder, selections: { color_choice: 7 } });
    expect(numeric.ok).toBe(false);
    if (!numeric.ok) expect(numeric.problems.filter((p) => p.includes("color_choice"))).toHaveLength(1);
  });

  it("keeps the ordered color exactly as stored (beige stays beige, never White)", () => {
    for (const color of ["beige", "Beige", "بيج"]) {
      const verdict = deriveApprovedSpec({ ...goodOrder, selections: { color_choice: color, frame_color: "same_as_door" } });
      expect(verdict).toMatchObject({ ok: true, value: { doorColor: color } });
    }
  });
});

describe("parseConfirmationGroups", () => {
  const group = { quantity: 6, direction: "right", frameType: "Standard", edgeType: "ABS", frameColor: "White" };

  it("accepts groups whose quantities sum to the contract count", () => {
    const verdict = parseConfirmationGroups([group, { ...group, quantity: 4, direction: "left" }], 10);
    expect(verdict.ok).toBe(true);
  });

  it("refuses a missing list, a wrong sum and values outside the strict lists", () => {
    expect(parseConfirmationGroups(undefined, 10).ok).toBe(false);
    expect(parseConfirmationGroups([], 10).ok).toBe(false);
    expect(parseConfirmationGroups([group], 10).ok).toBe(false); // 6 != 10
    for (const bad of [
      { ...group, direction: "universal" },
      { ...group, direction: "none" },
      { ...group, frameType: "Wood" },
      { ...group, edgeType: "PVC" },
      { ...group, frameColor: "  " },
      { ...group, quantity: 0 },
      { ...group, quantity: 1.5 },
    ]) {
      expect(parseConfirmationGroups([bad], bad.quantity === 6 ? 6 : 1).ok).toBe(false);
    }
  });
});

const spec: ApprovedSpec = {
  model: "Flush Door",
  width: 90,
  height: 210,
  doorColor: "White",
  lockType: "Mortise",
  hingeType: "3 مفصلات",
  frameColor: "White",
  frameColorSource: "explicit",
};

function rows(total = 4, patch: (row: RegisteredDoorRow) => void = () => {}): RegisteredDoorRow[] {
  return Array.from({ length: total }, (_, index) => {
    const doorNumber = index + 1;
    const row: RegisteredDoorRow = {
      doorNumber,
      doorCode: doorCodeFor("SD-2026-0001", doorNumber),
      model: spec.model,
      width: spec.width,
      height: spec.height,
      direction: doorNumber <= 3 ? "right" : "left",
      doorColor: spec.doorColor,
      frameColor: "White",
      frameType: "Standard",
      edgeType: "ABS",
      lockType: spec.lockType,
      hingeType: spec.hingeType,
    };
    patch(row);
    return row;
  });
}

const verify = (
  registered: RegisteredDoorRow[],
  extra: Partial<Parameters<typeof verifyRegisteredDoors>[0]> = {}
) =>
  verifyRegisteredDoors({
    rows: registered,
    spec,
    canonicalNumber: "SD-2026-0001",
    totalDoors: 4,
    submittedGroups: null,
    laterWorkOrder: false,
    ...extra,
  });

describe("verifyRegisteredDoors", () => {
  it("accepts complete consistent rows and reports their confirmation groups", () => {
    const verdict = verify(rows());
    expect(verdict.ok).toBe(true);
    if (verdict.ok) {
      expect(verdict.value.confirmationGroups).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ quantity: 3, direction: "right" }),
          expect.objectContaining({ quantity: 1, direction: "left" }),
        ])
      );
    }
  });

  it("reports every kind of inconsistency instead of repairing it", () => {
    const cases: Array<[string, RegisteredDoorRow[], string]> = [
      ["count", rows(3), "عدد الأبواب المسجلة (3)"],
      ["gap", rows(4).filter((r) => r.doorNumber !== 2), "ناقص: 2"],
      ["duplicate", [...rows(4), { ...rows(4)[0] }], "مكرر: 1"],
      ["code", rows(4, (r) => (r.doorNumber === 2 ? (r.doorCode = "X-D02") : undefined)), "الباب 2: الكود"],
      ["width", rows(4, (r) => (r.doorNumber === 3 ? (r.width = 91) : undefined)), "العرض 91"],
      ["height", rows(4, (r) => (r.doorNumber === 3 ? (r.height = 200) : undefined)), "الطول 200"],
      ["model", rows(4, (r) => (r.doorNumber === 1 ? (r.model = "Other") : undefined)), "الموديل"],
      ["color", rows(4, (r) => (r.doorNumber === 1 ? (r.doorColor = "Black") : undefined)), "لون الباب"],
      ["lock", rows(4, (r) => (r.doorNumber === 1 ? (r.lockType = "Cylinder") : undefined)), "القفل"],
      ["hinge", rows(4, (r) => (r.doorNumber === 1 ? (r.hingeType = null) : undefined)), "المفصلات"],
      ["direction none", rows(4, (r) => (r.doorNumber === 4 ? (r.direction = "none") : undefined)), "تأكيدات التصنيع غير صالحة"],
      ["direction universal", rows(4, (r) => (r.doorNumber === 4 ? (r.direction = "universal") : undefined)), "تأكيدات التصنيع غير صالحة"],
      ["frame type", rows(4, (r) => (r.doorNumber === 2 ? (r.frameType = "Wood") : undefined)), "تأكيدات التصنيع غير صالحة"],
      ["edge null", rows(4, (r) => (r.doorNumber === 2 ? (r.edgeType = null) : undefined)), "تأكيدات التصنيع غير صالحة"],
      ["frame color empty", rows(4, (r) => (r.doorNumber === 2 ? (r.frameColor = "") : undefined)), "تأكيدات التصنيع غير صالحة"],
    ];
    for (const [label, registered, expected] of cases) {
      const verdict = verify(registered);
      expect(verdict.ok, label).toBe(false);
      if (!verdict.ok) expect(verdict.problems.join("\n"), label).toContain(expected);
    }
  });

  it("matches submitted confirmations as a multiset and forbids them for a later work order", () => {
    const matching = [
      { quantity: 3, direction: "right", frameType: "Standard", edgeType: "ABS", frameColor: "White" },
      { quantity: 1, direction: "left", frameType: "Standard", edgeType: "ABS", frameColor: "White" },
    ] as const;
    expect(verify(rows(), { submittedGroups: matching }).ok).toBe(true);

    const mismatching = [{ ...matching[0], quantity: 2 }, { ...matching[1], quantity: 2 }];
    const bad = verify(rows(), { submittedGroups: mismatching });
    expect(bad.ok).toBe(false);

    const later = verify(rows(), { submittedGroups: matching, laterWorkOrder: true });
    expect(later.ok).toBe(false);
    if (!later.ok) expect(later.problems.join(" ")).toContain("ولا تُرسل مع أوامر لاحقة");
  });

  it("caps a very long report", () => {
    const verdict = verify(rows(40, (r) => (r.width = 1)), { totalDoors: 40 });
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.problems.at(-1)).toContain("فروق أخرى");
  });
});

describe("nextWorkOrderNumber", () => {
  const c = "SD-2026-0001";
  it("starts at 1 and ignores numbers in other formats", () => {
    expect(nextWorkOrderNumber(c, [])).toEqual({ ok: true, sequence: 1, woNumber: `${c}-WO1` });
    expect(nextWorkOrderNumber(c, ["WO-2026-5555", `SD-2026-0002-WO9`, `${c}-WO0`, `${c}-WO007`, `${c}-WOx`])).toMatchObject({
      sequence: 1,
    });
  });

  it("uses the highest sequence + 1, never COUNT + 1, so gaps and cancelled orders never reuse a number", () => {
    expect(nextWorkOrderNumber(c, [`${c}-WO1`, `${c}-WO3`])).toMatchObject({ sequence: 4, woNumber: `${c}-WO4` });
    expect(nextWorkOrderNumber(c, [`${c}-WO2`])).toMatchObject({ sequence: 3 });
    expect(nextWorkOrderNumber(c, [`${c}-WO10`, `${c}-WO2`])).toMatchObject({ sequence: 11 });
  });

  it("refuses unsafe sequences and numbers that do not fit", () => {
    expect(nextWorkOrderNumber(c, [`${c}-WO99999999999999999999`]).ok).toBe(false);
    expect(nextWorkOrderNumber(c, [`${c}-WO${Number.MAX_SAFE_INTEGER}`]).ok).toBe(false);
    // 32-character canonical + "-WO" + 16 digits = 51 > 50 (varchar(50)).
    const long = "X".repeat(32);
    expect(nextWorkOrderNumber(long, [`${long}-WO${"9".repeat(15)}`])).toMatchObject({ ok: false });
  });
});

describe("exact value allocation", () => {
  const wo = { id: 5, woNumber: "SD-2026-0001-WO1", totalDoors: 6 };

  it("reads a sibling's value only from its creation audit event and fails closed otherwise", () => {
    expect(readSiblingValueMinor(wo, [{ entityId: 5, afterJson: { valueMinor: "600000", quantity: 6 } }])).toEqual({
      ok: true,
      value: 600000n,
    });
    const refusals: Array<unknown[]> = [
      [],
      [{ entityId: 9, afterJson: { valueMinor: "600000", quantity: 6 } }],
      [
        { entityId: 5, afterJson: { valueMinor: "1", quantity: 6 } },
        { entityId: 5, afterJson: { valueMinor: "1", quantity: 6 } },
      ],
      [{ entityId: 5, afterJson: { valueMinor: 600000, quantity: 6 } }],
      [{ entityId: 5, afterJson: { valueMinor: "6e5", quantity: 6 } }],
      [{ entityId: 5, afterJson: { valueMinor: "-1", quantity: 6 } }],
      [{ entityId: 5, afterJson: { valueMinor: "600000", quantity: 5 } }],
      [{ entityId: 5, afterJson: null }],
    ];
    for (const events of refusals) {
      const verdict = readSiblingValueMinor(wo, events as never);
      expect(verdict.ok).toBe(false);
      if (!verdict.ok) expect(verdict.reason).toContain("تعذر ضمان التوزيع المالي");
    }
  });

  it("floors a partial share and gives the completing order the exact remainder", () => {
    const first = allocateValueMinor({ accepted: 1_000_001n, totalDoors: 10, quantity: 3, remaining: 10, siblingsTotal: 0n });
    expect(first).toEqual({ ok: true, value: 300000n }); // floor(1000001*3/10)
    const second = allocateValueMinor({ accepted: 1_000_001n, totalDoors: 10, quantity: 3, remaining: 7, siblingsTotal: 300000n });
    expect(second).toEqual({ ok: true, value: 300000n });
    const last = allocateValueMinor({ accepted: 1_000_001n, totalDoors: 10, quantity: 4, remaining: 4, siblingsTotal: 600000n });
    expect(last).toEqual({ ok: true, value: 400001n });
    expect(300000n + 300000n + 400001n).toBe(1_000_001n);
  });

  it("stays exact for amounts beyond FLOAT and JS number precision", () => {
    const accepted = 90_071_992_547_409_930n; // > Number.MAX_SAFE_INTEGER
    const a = allocateValueMinor({ accepted, totalDoors: 7, quantity: 3, remaining: 7, siblingsTotal: 0n });
    const b = allocateValueMinor({ accepted, totalDoors: 7, quantity: 4, remaining: 4, siblingsTotal: a.ok ? a.value : 0n });
    expect(a.ok && b.ok).toBe(true);
    if (a.ok && b.ok) expect(a.value + b.value).toBe(accepted);
  });

  it("refuses a zero share, an exhausted total and an over-allocation", () => {
    expect(allocateValueMinor({ accepted: 5n, totalDoors: 10, quantity: 1, remaining: 10, siblingsTotal: 0n }).ok).toBe(false);
    expect(allocateValueMinor({ accepted: 100n, totalDoors: 10, quantity: 4, remaining: 4, siblingsTotal: 100n }).ok).toBe(false);
    expect(allocateValueMinor({ accepted: 100n, totalDoors: 10, quantity: 4, remaining: 4, siblingsTotal: 150n }).ok).toBe(false);
    expect(allocateValueMinor({ accepted: 100n, totalDoors: 10, quantity: 5, remaining: 10, siblingsTotal: 90n }).ok).toBe(false);
  });
});

describe("generated tasks and door lines", () => {
  it("builds the five teams with this work order's own quantity, issued and not started", () => {
    const tasks = buildDeptTasks({
      quantity: 6,
      startDate: "2026-11-01",
      dueDate: "2026-11-15",
      spec,
      frameColors: ["White"],
      frameTypes: ["Standard"],
    });
    expect(tasks.map((t) => t.deptId)).toEqual(["laminating", "cutting", "auto_line", "frame_architrave", "packing"]);
    expect(tasks.every((t) => t.quantity === 6 && t.status === "issued" && t.completedQty === 0)).toBe(true);
    expect(tasks.map((t) => t.unit)).toEqual(["باب", "باب", "باب", "طقم", "طقم"]);
    expect(tasks[0].startDate).toBe("2026-11-01");
    expect(tasks[4].dueDate).toBe("2026-11-15");
  });

  it("emits one door line per confirmation group for a full-contract order, and one aggregated line otherwise", () => {
    const groups = [
      { quantity: 6, direction: "right", frameType: "Standard", edgeType: "ABS", frameColor: "White" },
      { quantity: 4, direction: "left", frameType: "Flush", edgeType: "film", frameColor: "Black" },
    ] as const;
    const full = buildWorkOrderDoorLines({ quantity: 10, totalDoors: 10, spec, groups });
    expect(full).toHaveLength(2);
    expect(full[0]).toMatchObject({ width: 90, height: 210, quantity: 6, direction: "right" });
    // A partial order over a single group keeps that group's exact manufacturing fields.
    const partial = buildWorkOrderDoorLines({ quantity: 4, totalDoors: 10, spec, groups: [groups[0]] });
    expect(partial).toEqual([
      expect.objectContaining({
        quantity: 4,
        width: 90,
        height: 210,
        direction: "right",
        frameType: "Standard",
        edgeType: "ABS",
        frameColor: "White",
      }),
    ]);
    // Several groups cannot be split: the manufacturing fields would be dropped, so it must never get here.
    expect(() => buildWorkOrderDoorLines({ quantity: 4, totalDoors: 10, spec, groups })).toThrow(
      "must be refused earlier"
    );
  });

  it("refuses a partial split over several groups and allows whole-contract and homogeneous splits", () => {
    const one = [{ quantity: 10, direction: "right", frameType: "Standard", edgeType: "ABS", frameColor: "White" }] as const;
    const two = [
      { quantity: 6, direction: "right", frameType: "Standard", edgeType: "ABS", frameColor: "White" },
      { quantity: 4, direction: "left", frameType: "Standard", edgeType: "ABS", frameColor: "White" },
    ] as const;
    expect(partialSplitRefusal({ quantity: 10, totalDoors: 10, groups: two })).toBeNull();
    expect(partialSplitRefusal({ quantity: 4, totalDoors: 10, groups: one })).toBeNull();
    expect(partialSplitRefusal({ quantity: 4, totalDoors: 10, groups: two })).toBe(PARTIAL_MULTI_GROUP_MESSAGE);
  });

  it("treats groups with the same specification as one, whatever their quantities", () => {
    const same = [
      { quantity: 4, direction: "right", frameType: "Standard", edgeType: "ABS", frameColor: "White" },
      { quantity: 6, direction: "right", frameType: "Standard", edgeType: "ABS", frameColor: "White" },
    ] as const;
    expect(normalizeConfirmationGroups(same)).toEqual([
      { quantity: 10, direction: "right", frameType: "Standard", edgeType: "ABS", frameColor: "White" },
    ]);
    expect(partialSplitRefusal({ quantity: 4, totalDoors: 10, groups: same })).toBeNull();
    // Any single differing field keeps them apart.
    for (const other of [
      { direction: "left" },
      { frameType: "Flush" },
      { edgeType: "film" },
      { frameColor: "Black" },
    ]) {
      expect(
        partialSplitRefusal({ quantity: 4, totalDoors: 10, groups: [same[0], { ...same[1], ...other } as never] })
      ).toBe(PARTIAL_MULTI_GROUP_MESSAGE);
    }
    // The partial line keeps the work order's exact quantity and the shared specification.
    expect(buildWorkOrderDoorLines({ quantity: 4, totalDoors: 10, spec, groups: same })).toEqual([
      expect.objectContaining({ quantity: 4, direction: "right", frameType: "Standard", edgeType: "ABS", frameColor: "White" }),
    ]);
    // The whole contract merges them into one line with the full quantity.
    expect(buildWorkOrderDoorLines({ quantity: 10, totalDoors: 10, spec, groups: same })).toEqual([
      expect.objectContaining({ quantity: 10, direction: "right" }),
    ]);
  });

  it("validates ISO dates strictly", () => {
    expect(isIsoDate("2026-11-05")).toBe(true);
    for (const bad of ["2026-13-01", "2026-02-30", "26-11-05", "2026-11-5", "", "2026-11-05T00:00:00Z"]) {
      expect(isIsoDate(bad)).toBe(false);
    }
  });
});

describe("frame color from the order", () => {
  const catalog = [
    {
      id: "door_color",
      enabled: true,
      groups: [
        {
          id: "color_choice",
          label: "اللون",
          enabled: true,
          values: [{ id: "beige", label: "بيج" }, { id: "white", label: "أبيض" }],
        },
        {
          id: "frame_color",
          label: "لون الإطار",
          enabled: true,
          values: [
            { id: "same_as_door", label: "نفس لون الباب" },
            { id: "beige", label: "بيج" },
            { id: "white", label: "أبيض" },
          ],
        },
        { id: "lock", label: "القفل", enabled: true, values: [{ id: "mortise", label: "قفل عادي" }] },
        { id: "hinge", label: "المفصلات", enabled: true, values: [{ id: "hidden_hinge", label: "مخفي" }] },
      ],
    },
  ];

  it("refuses approval when frame_color is missing and names it", () => {
    const verdict = deriveApprovedSpec({
      productName: "باب",
      dimensions: { width: 90, door_leaf_height: 210 },
      selections: { color_choice: "beige" },
    });
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.problems.join(" ")).toContain("frame_color");
  });

  it("resolves same_as_door to the door color and keeps an explicit frame color separate", () => {
    const same = deriveApprovedSpec({
      ...goodOrder,
      selections: { color_choice: "beige", frame_color: "same_as_door" },
    });
    expect(same).toMatchObject({
      ok: true,
      value: { doorColor: "beige", frameColor: "beige", frameColorSource: "same_as_door" },
    });
    const explicit = deriveApprovedSpec({
      ...goodOrder,
      selections: { color_choice: "beige", frame_color: "white" },
    });
    expect(explicit).toMatchObject({
      ok: true,
      value: { doorColor: "beige", frameColor: "white", frameColorSource: "explicit" },
    });
  });

  it("refuses a confirmation color that differs from the resolved order color and does not rewrite it", () => {
    const same = deriveApprovedSpec({
      ...goodOrder,
      selections: { color_choice: "beige", frame_color: "same_as_door" },
    });
    const explicit = deriveApprovedSpec({
      ...goodOrder,
      selections: { color_choice: "beige", frame_color: "white" },
    });
    if (!same.ok || !explicit.ok) throw new Error("spec");
    const group = { quantity: 1, direction: "right" as const, frameType: "Standard" as const, edgeType: "ABS" as const, frameColor: "white" };
    expect(bindConfirmationFrameColors([group], same.value, null).ok).toBe(false);
    expect(bindConfirmationFrameColors([{ ...group, frameColor: "beige" }], explicit.value, null).ok).toBe(false);
    expect(bindConfirmationFrameColors([{ ...group, frameColor: "beige" }], same.value, null)).toMatchObject({
      ok: true,
      value: [{ frameColor: "beige" }],
    });
  });

  it("lets a legacy order take a catalog frame color, resolves same_as_door, and rejects an unknown key", () => {
    const legacy = deriveApprovedSpec(
      { ...goodOrder, selections: { color_choice: "beige", lock: "mortise", hinge: "hidden_hinge" } },
      "work_order"
    );
    if (!legacy.ok) throw new Error(legacy.problems.join(" "));
    expect(legacy.value.frameColor).toBeNull();
    const group = { quantity: 1, direction: "right" as const, frameType: "Standard" as const, edgeType: "ABS" as const, frameColor: "white" };
    const ids = ["same_as_door", "beige", "white"];
    expect(bindConfirmationFrameColors([group], legacy.value, ids)).toMatchObject({
      ok: true,
      value: [{ frameColor: "white" }],
    });
    expect(bindConfirmationFrameColors([{ ...group, frameColor: "same_as_door" }], legacy.value, ids)).toMatchObject({
      ok: true,
      value: [{ frameColor: "beige" }],
    });
    expect(bindConfirmationFrameColors([{ ...group, frameColor: "brown" }], legacy.value, ids).ok).toBe(false);
  });

  it("writes the Arabic catalog name, notes same-as-door, and falls back to the key", () => {
    const same = deriveApprovedSpec({
      ...goodOrder,
      selections: { color_choice: "beige", frame_color: "same_as_door", lock: "mortise", hinge: "hidden_hinge" },
    });
    if (!same.ok) throw new Error("spec");
    const tasks = buildDeptTasks({
      quantity: 1,
      startDate: "2026-11-01",
      dueDate: "2026-11-15",
      spec: same.value,
      frameColors: ["beige"],
      frameTypes: ["Standard"],
      catalog,
    });
    expect(tasks.find((task) => task.deptId === "laminating")?.specs).toContain("لون: بيج");
    expect(tasks.find((task) => task.deptId === "frame_architrave")?.specs).toContain("لون الإطار: بيج (نفس لون الباب)");
    expect(tasks.find((task) => task.deptId === "auto_line")?.specs).toContain("قفل عادي");
    const unknown = buildDeptTasks({
      quantity: 1,
      startDate: "2026-11-01",
      dueDate: "2026-11-15",
      spec: { ...same.value, doorColor: "no_such_color", frameColorSource: "explicit" },
      frameColors: ["no_such_color"],
      frameTypes: ["Standard"],
      catalog,
    });
    expect(unknown.find((task) => task.deptId === "laminating")?.specs).toContain("لون: no_such_color");
  });
});

describe("frameArchitraveMeasures", () => {
  it("reads approved leaf size and the extra frame measures, and names every gap", () => {
    const full = frameArchitraveMeasures({
      productName: "Flush Door",
      totalDoors: 12,
      dimensions: {
        width: 90,
        door_leaf_height: 210,
        opening_width: 100,
        opening_height: 215,
        wall_thickness: 15,
      },
      selections: {
        color_choice: "White",
        frame_color: "same_as_door",
        frame_type: "Standard",
        architrave_type: "7 سم",
        architrave_color: "أبيض",
      },
    });
    expect(full).toEqual({
      openingWidth: "100 سم",
      openingHeight: "215 سم",
      leafWidth: "90 سم",
      leafHeight: "210 سم",
      wallThickness: "15 سم",
      frameType: "Standard",
      frameColor: "White (نفس لون الباب)",
      architraveType: "7 سم",
      architraveColor: "أبيض",
      quantity: "12",
    });
    expect(full.leafHeight).not.toBe(full.openingHeight);

    const empty = frameArchitraveMeasures({});
    expect(Object.values(empty).every((value) => value === UNSPECIFIED_MEASURE)).toBe(true);

    const fromDoors = frameArchitraveMeasures(
      {
        productName: "Flush Door",
        totalDoors: 2,
        dimensions: { width: 80, door_leaf_height: 200 },
        selections: { color_choice: "Oak", frame_color: "Oak" },
      },
      { frameTypes: ["Rebated", "Rebated", ""] }
    );
    expect(fromDoors.frameType).toBe("Rebated");
    expect(fromDoors.wallThickness).toBe(UNSPECIFIED_MEASURE);
    expect(fromDoors.architraveType).toBe(UNSPECIFIED_MEASURE);
    expect(fromDoors.openingWidth).toBe(UNSPECIFIED_MEASURE);
  });
});
