import { beforeAll, describe, expect, it, vi } from "vitest";
import * as schema from "../drizzle/schema.js";
import { listBomLineages, previewRuleSetForOrder, readBomRuleSet } from "./bom-rules.js";
import { BOM_RULE_KIND_LABELS, wastePercentToFraction } from "../client/src/lib/bomRules.js";
import type { StaffIdentity, StaffRole } from "./staff-sessions.js";

const { validateStaffSession } = vi.hoisted(() => ({ validateStaffSession: vi.fn() }));
vi.mock("./staff-sessions.js", async () => {
  const actual = await vi.importActual<typeof import("./staff-sessions.js")>("./staff-sessions.js");
  return { ...actual, validateStaffSession };
});
vi.mock("./factory-settings.js", () => import("./test-support/strict-factory-settings.js"));

function numbers(condition: unknown): number[] {
  const found: number[] = [];
  const seen = new Set<unknown>();
  const walk = (node: unknown) => {
    if (node === null || typeof node !== "object" || seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) return node.forEach(walk);
    const record = node as Record<string, unknown>;
    if ("value" in record && typeof record.value === "number") found.push(record.value);
    Object.values(record).forEach(walk);
  };
  walk(condition);
  return found;
}

const data = {
  lineages: [{ id: 1, lineageCode: "WPC-STD", scopeKind: "factory", productId: null }],
  sets: [
    { id: 10, lineageId: 1, name: "قواعد 1", version: 1, status: "published", publishedAt: 5, updatedAt: 5 },
    { id: 11, lineageId: 1, name: "قواعد 2", version: 2, status: "draft", publishedAt: null, updatedAt: 6 },
  ],
  rules: [
    {
      id: 100,
      ruleSetId: 11,
      inventoryItemId: 5,
      sortOrder: 1,
      enabled: true,
      kind: "fixed_per_door",
      quantity: 2,
      dimensionKey: null,
      secondaryDimensionKey: null,
      selectionKey: null,
      selectionValue: null,
      appliesPer: null,
      wasteNumerator: 1000,
      wasteDenominator: 10000,
      expectedUnit: "piece",
    },
  ],
  items: [{ id: 5, code: "HNG-01", name: "مفصلة", unit: "piece" }],
  orders: [{ id: 7, productId: "wpc", totalDoors: 5, selections: {}, dimensions: { width: 90 } }],
};

const reader = {
  select() {
    return {
      from(table: unknown) {
        const all = (): Array<Record<string, unknown>> => {
          if (table === schema.bomLineages) return data.lineages;
          if (table === schema.bomRuleSets) return data.sets;
          if (table === schema.bomRules) return data.rules;
          if (table === schema.inventoryItems) return data.items;
          if (table === schema.doorOrders) return data.orders;
          return [];
        };
        const filtered = (cond: unknown) => {
          const ids = numbers(cond);
          if (ids.length === 0) return all();
          if (table === schema.bomRules) return all().filter((row) => row.ruleSetId === ids[0]);
          return all().filter((row) => row.id === ids[0]);
        };
        const chainFor = (rows: () => Array<Record<string, unknown>>) => {
          const chain = {
            orderBy: () => chain,
            limit: async () => rows(),
            for: () => chain,
            then: (resolve: (value: unknown) => unknown) => Promise.resolve(rows()).then(resolve),
          };
          return chain;
        };
        return { ...chainFor(all), where: (cond: unknown) => chainFor(() => filtered(cond)) };
      },
    };
  },
} as never;

describe("BOM rules page read models", () => {
  it("lists lineages with their versions and rule counts", async () => {
    const lineages = await listBomLineages(reader);
    expect(lineages).toHaveLength(1);
    expect(lineages[0].versions.map((v) => [v.version, v.status, v.ruleCount])).toEqual([
      [1, "published", 0],
      [2, "draft", 1],
    ]);
  });

  it("marks a published version read only", async () => {
    expect((await readBomRuleSet(reader, 10)).readOnly).toBe(true);
    const draft = await readBomRuleSet(reader, 11);
    expect(draft.readOnly).toBe(false);
    expect(draft.rules).toHaveLength(1);
  });

  it("previews the quantities a draft would require for an existing order", async () => {
    const preview = await previewRuleSetForOrder(reader, 11, 7);
    // 2 per door x 5 doors = 10, plus 10% waste = 11 (waste must divide exactly).
    expect(preview).toEqual({
      ok: true,
      lines: [{ ruleId: 100, inventoryItemId: 5, requiredQty: 11, unit: "piece", itemCode: "HNG-01", itemName: "مفصلة" }],
    });
    expect(await previewRuleSetForOrder(reader, 10, 7)).toEqual({ ok: false, message: "مجموعة القواعد بلا قواعد بعد" });
  });

  it("converts the waste percentage exactly and refuses malformed input", () => {
    expect(wastePercentToFraction("10")).toEqual({ numerator: 1000, denominator: 10000 });
    expect(wastePercentToFraction("2.5")).toEqual({ numerator: 250, denominator: 10000 });
    expect(wastePercentToFraction("")).toEqual({ numerator: 0, denominator: 10000 });
    expect(wastePercentToFraction("-1")).toBeNull();
    expect(wastePercentToFraction("1.234")).toBeNull();
    expect(Object.values(BOM_RULE_KIND_LABELS).every((label) => /[؀-ۿ]/.test(label))).toBe(true);
  });
});

describe("BOM rules page access", () => {
  // Importing the whole router tree is slow under a full parallel run; keep it out of the case timeout.
  let appRouter: typeof import("./routers.js").appRouter;
  beforeAll(async () => {
    ({ appRouter } = await import("./routers.js"));
  }, 60_000);

  it.each<StaffRole>(["sales_coordinator", "stock_manager", "production_manager"])("refuses %s", async (role) => {
    const identity: StaffIdentity = { userId: 9, sessionId: 1, name: "x", loginName: "x", roles: [role], expiresAt: Date.now() + 60_000 };
    validateStaffSession.mockImplementation(async () => identity);
    const api = appRouter.createCaller({ staffToken: "t" });
    await expect(api.bomRules.list()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(api.bomRules.previewForOrder({ ruleSetId: 11, orderId: 7 })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
