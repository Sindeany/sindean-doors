/**
 * Product options catalog: the server row is the only source, and save is an
 * optimistic compare-and-swap on product_options.updated_at.
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { selectEnabledSections, type Section } from "@/stores/productOptionsStore";

type CatalogRow = {
  id: number;
  sectionsJson: string;
  updatedAt: number;
  updatedBy: string | null;
};

const state = vi.hoisted(() => ({
  rows: [] as CatalogRow[],
  /** Simulates another writer committing before this UPDATE's WHERE runs. */
  bumpUpdatedAtBeforeWrite: null as number | null,
}));

vi.mock("./factory-settings.js", () => import("./test-support/strict-factory-settings.js"));
vi.mock("./db.js", async () => {
  const schema = await import("../drizzle/schema.js");
  const { getTableColumns } = await import("drizzle-orm");

  const keyOf = (table: unknown, dbColumnName: string): string => {
    const columns = getTableColumns(table as never) as Record<string, { name: string }>;
    const key = Object.keys(columns).find((name) => columns[name].name === dbColumnName);
    if (!key) throw new Error(`unknown column ${dbColumnName}`);
    return key;
  };

  function pairsOf(clause: unknown): Array<{ column: string; value: unknown }> {
    const pairs: Array<{ column: string; value: unknown }> = [];
    const visit = (node: unknown, column: string) => {
      if (Array.isArray(node)) {
        for (const item of node) visit(item, column);
        return;
      }
      if (!node || typeof node !== "object") return;
      const record = node as {
        queryChunks?: unknown[];
        name?: unknown;
        table?: unknown;
        encoder?: unknown;
        value?: unknown;
      };
      if ("encoder" in record && "value" in record) {
        pairs.push({ column, value: record.value });
        return;
      }
      if (Array.isArray(record.queryChunks)) {
        let current = column;
        for (const chunk of record.queryChunks) {
          if (chunk && typeof chunk === "object" && "name" in chunk && "table" in chunk) {
            current = String((chunk as { name: unknown }).name);
          } else {
            visit(chunk, current);
          }
        }
      }
    };
    visit(clause, "");
    return pairs;
  }

  function matchingRows(clause: unknown): CatalogRow[] {
    const pairs = pairsOf(clause).filter((pair) => pair.column);
    return state.rows.filter((row) =>
      pairs.every((pair) => row[keyOf(schema.productOptions, pair.column) as keyof CatalogRow] === pair.value)
    );
  }

  return {
    schema,
    pool: {},
    db: {
      query: {
        productOptions: {
          findFirst: async () => {
            if (state.rows.length === 0) return undefined;
            const row = state.rows.reduce((best, candidate) =>
              candidate.updatedAt >= best.updatedAt ? candidate : best
            );
            return { ...row };
          },
        },
      },
      insert() {
        return {
          async values(value: { sectionsJson: string; updatedAt: number; updatedBy?: string | null }) {
            const id = state.rows.reduce((max, row) => Math.max(max, row.id), 0) + 1;
            state.rows.push({
              id,
              sectionsJson: value.sectionsJson,
              updatedAt: value.updatedAt,
              updatedBy: value.updatedBy ?? null,
            });
            return [{ insertId: id }];
          },
        };
      },
      update() {
        return {
          set(values: Partial<CatalogRow>) {
            return {
              async where(clause: unknown) {
                if (state.bumpUpdatedAtBeforeWrite != null) {
                  const bumped = state.bumpUpdatedAtBeforeWrite;
                  state.bumpUpdatedAtBeforeWrite = null;
                  for (const row of state.rows) row.updatedAt = bumped;
                }
                const matched = matchingRows(clause);
                for (const row of matched) Object.assign(row, values);
                return [{ affectedRows: matched.length }];
              },
            };
          },
        };
      },
    },
  };
});

vi.mock("./admin-sessions.js", () => ({
  validateAdminSession: vi.fn(async (token: string) => token === "admin-ok"),
  createAdminSession: vi.fn(),
  deleteAdminSession: vi.fn(),
}));

import { productOptionsRouter } from "./productOptions.router.js";

const CONFLICT_MESSAGE = "تم تعديل الكتالوج من جلسة أخرى. أعد تحميل الصفحة قبل الحفظ.";

function catalog(groups: Array<{ id: string; values?: Array<Record<string, unknown>> }>) {
  return [
    {
      id: "door_type",
      label: "نوع الباب",
      enabled: true,
      order: 1,
      groups: groups.map((group) => ({
        id: group.id,
        label: group.id,
        type: "chips",
        enabled: true,
        required: false,
        hint: "keep-me",
        values: group.values ?? [{ id: `${group.id}_v`, label: "قيمة", enabled: true, priceAdj: 5 }],
      })),
    },
  ];
}

function seed(sections: unknown, updatedAt = 1_000) {
  state.rows = [
    {
      id: 7,
      sectionsJson: JSON.stringify(sections),
      updatedAt,
      updatedBy: "admin",
    },
  ];
}

function admin() {
  return productOptionsRouter.createCaller({ adminToken: "admin-ok" });
}

function save(sections: unknown, expectedUpdatedAt: number | null) {
  return admin().save({
    sectionsJson: JSON.stringify(sections),
    updatedBy: "admin",
    expectedUpdatedAt,
  });
}

beforeEach(() => {
  state.rows = [];
  state.bumpUpdatedAtBeforeWrite = null;
});

describe("productOptions.save concurrency and shape", () => {
  it("rejects a stale expectedUpdatedAt and does not write", async () => {
    const original = catalog([{ id: "material" }]);
    seed(original, 1_000);

    await expect(save(catalog([{ id: "color_choice" }]), 500)).rejects.toMatchObject({
      code: "CONFLICT",
      message: CONFLICT_MESSAGE,
    });

    expect(state.rows).toHaveLength(1);
    expect(state.rows[0].updatedAt).toBe(1_000);
    expect(JSON.parse(state.rows[0].sectionsJson)).toEqual(original);
  });

  it("rejects when updated_at changes before the conditional write", async () => {
    const original = catalog([{ id: "material" }]);
    seed(original, 1_000);
    state.bumpUpdatedAtBeforeWrite = 2_000;

    await expect(save(catalog([{ id: "color_choice" }]), 1_000)).rejects.toMatchObject({
      code: "CONFLICT",
      message: CONFLICT_MESSAGE,
    });

    expect(JSON.parse(state.rows[0].sectionsJson)).toEqual(original);
    expect(state.rows[0].updatedAt).toBe(2_000);
  });

  it("saves when expectedUpdatedAt matches and returns the new updatedAt", async () => {
    seed(catalog([{ id: "material" }]), 1_000);
    const next = catalog([{ id: "color_choice" }]);

    const result = await save(next, 1_000);

    expect(result.success).toBe(true);
    expect(result.updatedAt).toBeGreaterThan(1_000);
    expect(state.rows[0].updatedAt).toBe(result.updatedAt);
    expect(state.rows[0].updatedBy).toBe("admin");
    const stored = JSON.parse(state.rows[0].sectionsJson);
    expect(stored[0].groups[0].id).toBe("color_choice");
    expect(stored[0].groups[0].hint).toBe("keep-me");
  });

  it("creates the catalog when expectedUpdatedAt is null and no row exists", async () => {
    const next = catalog([{ id: "material" }]);
    const result = await save(next, null);

    expect(result.success).toBe(true);
    expect(typeof result.updatedAt).toBe("number");
    expect(state.rows).toHaveLength(1);
    expect(state.rows[0].updatedAt).toBe(result.updatedAt);

    const edited = await admin().getForEdit();
    expect(edited).toMatchObject({
      updatedAt: result.updatedAt,
      updatedBy: "admin",
    });
    expect(edited?.sections).toEqual(JSON.parse(state.rows[0].sectionsJson));
  });

  it("rejects expectedUpdatedAt null when a row already exists", async () => {
    const original = catalog([{ id: "material" }]);
    seed(original, 1_000);

    await expect(save(catalog([{ id: "lock" }]), null)).rejects.toMatchObject({
      code: "CONFLICT",
      message: CONFLICT_MESSAGE,
    });

    expect(state.rows).toHaveLength(1);
    expect(state.rows[0].updatedAt).toBe(1_000);
    expect(JSON.parse(state.rows[0].sectionsJson)).toEqual(original);
  });

  it("rejects a section, group, or value without an id", async () => {
    const original = catalog([{ id: "material" }]);
    seed(original, 1_000);
    const cases = [
      [{ groups: [{ id: "material", values: [{ id: "wpc" }] }] }],
      [{ id: "door_type", groups: [{ values: [{ id: "wpc" }] }] }],
      [{ id: "door_type", groups: [{ id: "material", values: [{ label: "WPC" }] }] }],
      [{ id: "", groups: [{ id: "material", values: [{ id: "wpc" }] }] }],
      [],
    ];

    for (const body of cases) {
      await expect(save(body, 1_000)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }

    expect(state.rows[0].updatedAt).toBe(1_000);
    expect(JSON.parse(state.rows[0].sectionsJson)).toEqual(original);
  });

  it("rejects a duplicate group id anywhere in the catalog", async () => {
    const original = catalog([{ id: "material" }]);
    seed(original, 1_000);
    const duplicated = [
      ...catalog([{ id: "lock" }]),
      {
        id: "accessories",
        groups: [{ id: "lock", values: [{ id: "other" }] }],
      },
    ];

    await expect(save(duplicated, 1_000)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(JSON.parse(state.rows[0].sectionsJson)).toEqual(original);
    expect(state.rows[0].updatedAt).toBe(1_000);
  });
});

describe("selectEnabledSections", () => {
  it("drops disabled sections, groups, and values", () => {
    const sections = [
      {
        id: "hidden",
        label: "مخفي",
        icon: "x",
        order: 0,
        enabled: false,
        groups: [
          {
            id: "still-hidden",
            sectionId: "hidden",
            label: "مجموعة",
            type: "chips",
            required: false,
            enabled: true,
            order: 0,
            values: [{ id: "v", label: "v", enabled: true }],
          },
        ],
      },
      {
        id: "visible",
        label: "ظاهر",
        icon: "x",
        order: 2,
        enabled: true,
        groups: [
          {
            id: "off-group",
            sectionId: "visible",
            label: "معطلة",
            type: "chips",
            required: false,
            enabled: false,
            order: 0,
            values: [{ id: "kept-if-group-on", label: "v", enabled: true }],
          },
          {
            id: "on-group",
            sectionId: "visible",
            label: "مفعّلة",
            type: "chips",
            required: true,
            enabled: true,
            order: 1,
            values: [
              { id: "off-value", label: "لا", enabled: false },
              { id: "on-value", label: "نعم", enabled: true },
            ],
          },
        ],
      },
    ] as Section[];

    const enabled = selectEnabledSections(sections);
    expect(enabled.map((section) => section.id)).toEqual(["visible"]);
    expect(enabled[0].groups.map((group) => group.id)).toEqual(["on-group"]);
    expect(enabled[0].groups[0].values.map((value) => value.id)).toEqual(["on-value"]);
  });
});

describe("productOptions.get shape", () => {
  it("returns null when no row is stored", async () => {
    expect(await productOptionsRouter.createCaller({}).get()).toBeNull();
  });

  it("keeps the previous get payload, including the door_shape style rewrite", async () => {
    const stored = [
      {
        id: "door_shape",
        label: "شكل الباب",
        enabled: true,
        groups: [
          {
            id: "style",
            type: "radio_cards",
            label: "تصميم",
            values: [{ id: "flat", label: "فلات", enabled: true }],
            customNote: "يبقى",
          },
        ],
      },
      {
        id: "door_color",
        enabled: true,
        groups: [{ id: "color_choice", type: "color_swatches", values: [{ id: "white", enabled: true }] }],
      },
    ];
    seed(stored, 4_200);

    const result = await productOptionsRouter.createCaller({}).get();

    expect(Array.isArray(result)).toBe(true);
    expect(result).not.toHaveProperty("sections");
    const sections = result as Array<{ id: string; groups: Array<{ id: string; type: string; customNote?: string }> }>;
    expect(sections.find((section) => section.id === "door_shape")?.groups[0]).toMatchObject({
      id: "style",
      type: "checkbox_cards",
      customNote: "يبقى",
    });
    expect(sections.find((section) => section.id === "door_color")?.groups[0].type).toBe("color_swatches");

    const edited = await admin().getForEdit();
    expect(edited?.updatedAt).toBe(4_200);
    expect(edited?.updatedBy).toBe("admin");
    const raw = edited?.sections as typeof stored;
    expect(raw.find((section) => section.id === "door_shape")?.groups[0].type).toBe("radio_cards");
    expect(JSON.parse(state.rows[0].sectionsJson)).toEqual(stored);
  });
});

describe("catalog readers do not fall back to the browser", () => {
  it("does not read localStorage or substitute DEFAULT_SECTIONS", () => {
    const store = readFileSync("client/src/stores/productOptionsStore.ts", "utf8");
    const wizard = readFileSync("client/src/components/DoorOrderWizard.tsx", "utf8");
    expect(store).not.toContain("localStorage");
    expect(wizard).not.toContain("localStorage");
    expect(wizard).not.toContain("DEFAULT_SECTIONS");
    expect(wizard).not.toContain("useProductOptions");
    expect(store).not.toMatch(/\?\?\s*DEFAULT_SECTIONS|\|\|\s*DEFAULT_SECTIONS|return DEFAULT_SECTIONS/);
  });
});
