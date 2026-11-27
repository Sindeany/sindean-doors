/**
 * Nullable inventory metadata from the preserved router.
 * Exercises the exported Zod schemas, the real create/update procedures,
 * and Drizzle's SQL compiler. No database connection is opened.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import { MySqlInsertBuilder } from "drizzle-orm/mysql-core/query-builders/insert";
import { MySqlUpdateBuilder } from "drizzle-orm/mysql-core/query-builders/update";
import { inventoryItems } from "../drizzle/schema.js";

const { validateAdminSession, memory } = vi.hoisted(() => ({
  validateAdminSession: vi.fn(),
  memory: {
    items: [] as Array<Record<string, unknown>>,
    inserts: [] as Array<Record<string, unknown>>,
    updates: [] as Array<Record<string, unknown>>,
    nextId: 1,
  },
}));

vi.mock("./admin-sessions.js", () => ({
  validateAdminSession,
}));

vi.mock("./factory-settings.js", () => import("./test-support/strict-factory-settings.js"));
vi.mock("./db.js", async () => {
  const schema = await import("../drizzle/schema.js");

  const tx = {
    select() {
      return {
        from() {
          return {
            where() {
              return {
                for() {
                  return {
                    async limit() {
                      const row = memory.items[0];
                      return row
                        ? [{
                            id: row.id,
                            unit: row.unit ?? "لوح",
                            currentQty: row.currentQty ?? 0,
                            reservedQty: row.reservedQty ?? 0,
                          }]
                        : [];
                    },
                  };
                },
                async limit() {
                  return [];
                },
              };
            },
          };
        },
      };
    },
    update() {
      return {
        set(data: Record<string, unknown>) {
          return {
            async where() {
              memory.updates.push({ ...data });
            },
          };
        },
      };
    },
  };

  return {
    schema,
    pool: {},
    db: {
      async transaction(run: (inner: typeof tx) => Promise<unknown>) {
        return run(tx);
      },
      insert() {
        return {
          async values(row: Record<string, unknown>) {
            const id = memory.nextId++;
            memory.inserts.push({ ...row });
            memory.items.push({ id, ...row });
            return [{ insertId: id }];
          },
        };
      },
    },
  };
});

import { itemCreateInput, itemUpdateInput, inventoryRouter } from "./inventory.router.js";

const optionalFields = ["nameEn", "supplierPhone", "lastReceived", "lastConsumed", "notes"] as const;
const optionalColumns = {
  nameEn: "name_en",
  supplierPhone: "supplier_phone",
  lastReceived: "last_received",
  lastConsumed: "last_consumed",
  notes: "notes",
} as const;

const baseMetadata = {
  code: "NULL-1",
  name: "مادة اختبار",
  category: "wpc_board" as const,
  unit: "لوح",
  minQty: 10,
  maxQty: 100,
  reorderQty: 20,
  unitCost: 12.5,
  supplier: "مورد",
  location: "مستودع A",
};

const explicitNulls = {
  nameEn: null,
  supplierPhone: null,
  lastReceived: null,
  lastConsumed: null,
  notes: null,
};

const emptyStrings = {
  nameEn: "",
  supplierPhone: "",
  lastReceived: "",
  lastConsumed: "",
  notes: "",
};

type Compiled = { sql: string; params: unknown[] };

function insertColumn(query: Compiled, column: string): unknown {
  const match = query.sql.match(/insert into `[^`]+` \(([^)]+)\) values \(([^)]+)\)/);
  if (!match) throw new Error("unparsed insert: " + query.sql);
  const columns = match[1].split(",").map((part) => part.trim().replaceAll("`", ""));
  const tokens = match[2].split(",").map((part) => part.trim());
  const index = columns.indexOf(column);
  if (index < 0) return "absent";
  if (tokens[index] === "default") return "default";
  const paramIndex = tokens.slice(0, index).filter((token) => token === "?").length;
  return query.params[paramIndex];
}

function updateColumn(query: Compiled, column: string): unknown {
  const setClause = query.sql.split(" where ")[0];
  const match = new RegExp("`" + column + "` = (\\?|default)").exec(setClause);
  if (!match || match.index === undefined) return "absent";
  if (match[1] === "default") return "default";
  const paramsBefore = (setClause.slice(0, match.index).match(/\?/g) ?? []).length;
  return query.params[paramsBefore];
}

function compileInsert(row: Record<string, unknown>): Compiled {
  return new MySqlInsertBuilder(inventoryItems, undefined as never, new MySqlDialect())
    .values(row)
    .toSQL();
}

function compileUpdate(row: Record<string, unknown>): Compiled {
  return new MySqlUpdateBuilder(inventoryItems, undefined as never, new MySqlDialect())
    .set(row)
    .where(eq(inventoryItems.id, 1))
    .toSQL();
}

function adminCaller() {
  validateAdminSession.mockImplementation(async (token: string | undefined) => token === "valid-admin-token");
  return inventoryRouter.createCaller({ adminToken: "valid-admin-token" });
}

beforeEach(() => {
  memory.items = [{ id: 1, unit: "لوح", currentQty: 40, reservedQty: 2 }];
  memory.inserts = [];
  memory.updates = [];
  memory.nextId = 1;
  validateAdminSession.mockReset();
});

describe("inventory nullable metadata schema", () => {
  it.each([itemCreateInput, itemUpdateInput])("keeps omitted optional fields undefined", (schema) => {
    const parsed = schema.parse(baseMetadata);
    for (const field of optionalFields) {
      expect(parsed[field]).toBeUndefined();
    }
  });

  it.each([itemCreateInput, itemUpdateInput])("accepts explicit null without coercing it to empty string", (schema) => {
    const parsed = schema.parse({ ...baseMetadata, ...explicitNulls });
    for (const field of optionalFields) {
      expect(parsed[field]).toBeNull();
    }
  });

  it.each([itemCreateInput, itemUpdateInput])("keeps empty strings distinct from null", (schema) => {
    const parsed = schema.parse({ ...baseMetadata, ...emptyStrings });
    for (const field of optionalFields) {
      expect(parsed[field]).toBe("");
    }
  });

  it.each([
    "name",
    "code",
    "category",
    "unit",
    "minQty",
    "maxQty",
    "reorderQty",
    "unitCost",
  ] as const)("rejects null for %s", (field) => {
    expect(itemCreateInput.safeParse({ ...baseMetadata, [field]: null }).success).toBe(false);
    expect(itemUpdateInput.safeParse({ ...baseMetadata, [field]: null }).success).toBe(false);
  });

  it("strips client balance instead of accepting null currentQty", () => {
    const parsed = itemCreateInput.parse({ ...baseMetadata, currentQty: null });
    expect(parsed).not.toHaveProperty("currentQty");
  });
});

describe("inventory nullable metadata handlers and compiled SQL", () => {
  it("omits optional fields from insert and update, so existing values are not assigned", async () => {
    await adminCaller().create(baseMetadata);
    await adminCaller().update({ id: 1, ...baseMetadata, nameEn: "اسم جديد" });

    const inserted = compileInsert(memory.inserts[0]);
    const updated = compileUpdate(memory.updates[0]);
    for (const field of optionalFields) {
      expect(memory.inserts[0][field]).toBeUndefined();
      expect(insertColumn(inserted, optionalColumns[field])).toBe("default");
    }
    expect(updateColumn(updated, "name_en")).toBe("اسم جديد");
    expect(updateColumn(updated, "supplier_phone")).toBe("absent");
    expect(updateColumn(updated, "last_received")).toBe("absent");
    expect(updateColumn(updated, "last_consumed")).toBe("absent");
    expect(updateColumn(updated, "notes")).toBe("absent");
    expect(updateColumn(updated, "current_qty")).toBe("absent");
  });

  it("compiles explicit null as SQL NULL, including activity dates", async () => {
    await adminCaller().create({ ...baseMetadata, ...explicitNulls });
    await adminCaller().update({ id: 1, ...baseMetadata, ...explicitNulls });

    const inserted = compileInsert(memory.inserts[0]);
    const updated = compileUpdate(memory.updates[0]);
    for (const field of optionalFields) {
      expect(memory.inserts[0][field]).toBeNull();
      expect(memory.updates[0][field]).toBeNull();
      expect(insertColumn(inserted, optionalColumns[field])).toBeNull();
      expect(updateColumn(updated, optionalColumns[field])).toBeNull();
    }
    expect(updateColumn(updated, "current_qty")).toBe("absent");
  });

  it("compiles empty strings as empty strings rather than NULL", async () => {
    await adminCaller().create({ ...baseMetadata, ...emptyStrings });
    await adminCaller().update({ id: 1, ...baseMetadata, ...emptyStrings });

    const inserted = compileInsert(memory.inserts[0]);
    const updated = compileUpdate(memory.updates[0]);
    for (const field of optionalFields) {
      expect(insertColumn(inserted, optionalColumns[field])).toBe("");
      expect(updateColumn(updated, optionalColumns[field])).toBe("");
    }
  });

  it("still forces opening balance to zero when the client sends a quantity or null", async () => {
    await adminCaller().create({ ...baseMetadata, currentQty: 500 } as never);
    await adminCaller().create({ ...baseMetadata, code: "NULL-2", currentQty: null } as never);

    expect(memory.inserts[0].currentQty).toBe(0);
    expect(memory.inserts[1].currentQty).toBe(0);
    expect(insertColumn(compileInsert(memory.inserts[0]), "current_qty")).toBe(0);
    expect(insertColumn(compileInsert(memory.inserts[1]), "current_qty")).toBe(0);
  });

  it("rejects null cost and quantity before writing", async () => {
    const caller = adminCaller();
    await expect(caller.create({ ...baseMetadata, unitCost: null })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(caller.update({ id: 1, ...baseMetadata, minQty: null })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(memory.inserts).toHaveLength(0);
    expect(memory.updates).toHaveLength(0);
  });
});
