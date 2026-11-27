/**
 * Nullable distributor fields from the preserved admin router.
 * The Zod object is not exported, so these tests call the real procedures
 * and compile the resulting Drizzle update. No database connection is opened.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import { MySqlUpdateBuilder } from "drizzle-orm/mysql-core/query-builders/update";
import { distributors } from "../drizzle/schema.js";

const { validateAdminSession, memory } = vi.hoisted(() => ({
  validateAdminSession: vi.fn(),
  memory: {
    updates: [] as Array<Record<string, unknown>>,
  },
}));

vi.mock("./admin-sessions.js", () => ({
  validateAdminSession,
}));

vi.mock("./factory-settings.js", () => import("./test-support/strict-factory-settings.js"));
vi.mock("./db.js", async () => {
  const schema = await import("../drizzle/schema.js");
  return {
    schema,
    pool: {},
    db: {
      query: {
        distributors: {
          async findFirst() {
            return null;
          },
        },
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
    },
  };
});

import { distributorsAdminRouter } from "./distributors-admin.router.js";

const baseDistributor = {
  name: "موزع الاختبار",
  company: "شركة الاختبار",
  city: "الرياض",
  region: "الوسطى",
  phone: "0500000000",
  email: "legacy-null@example.com",
  status: "active" as const,
  tier: "gold" as const,
  joinDate: "2024-03-15",
  creditLimit: 80000,
  discountRate: 12,
  totalOrders: 4,
  totalRevenue: 1500.5,
  avgRating: 4.2,
  pendingOrders: 1,
  openComplaints: 0,
};

const financialFields = [
  "creditLimit",
  "discountRate",
  "totalOrders",
  "totalRevenue",
  "avgRating",
  "pendingOrders",
  "openComplaints",
] as const;

type Compiled = { sql: string; params: unknown[] };

function updateColumn(query: Compiled, column: string): unknown {
  const setClause = query.sql.split(" where ")[0];
  const match = new RegExp("`" + column + "` = (\\?|default)").exec(setClause);
  if (!match || match.index === undefined) return "absent";
  if (match[1] === "default") return "default";
  const paramsBefore = (setClause.slice(0, match.index).match(/\?/g) ?? []).length;
  return query.params[paramsBefore];
}

function compileUpdate(row: Record<string, unknown>): Compiled {
  return new MySqlUpdateBuilder(distributors, undefined as never, new MySqlDialect())
    .set(row)
    .where(eq(distributors.id, 7))
    .toSQL();
}

function adminCaller() {
  validateAdminSession.mockImplementation(async (token: string | undefined) => token === "valid-admin-token");
  return distributorsAdminRouter.createCaller({ adminToken: "valid-admin-token" });
}

beforeEach(() => {
  memory.updates = [];
  validateAdminSession.mockReset();
});

describe("distributor nullable admin update", () => {
  it("leaves bankIban and adminNotes out of the update when they are omitted", async () => {
    await adminCaller().update({ id: 7, ...baseDistributor });

    const compiled = compileUpdate(memory.updates[0]);
    expect(memory.updates[0].bankIban).toBeUndefined();
    expect(memory.updates[0].adminNotes).toBeUndefined();
    expect(memory.updates[0].passwordHash).toBeUndefined();
    expect(updateColumn(compiled, "bank_iban")).toBe("absent");
    expect(updateColumn(compiled, "admin_notes")).toBe("absent");
    expect(updateColumn(compiled, "password_hash")).toBe("absent");
    expect(updateColumn(compiled, "name")).toBe(baseDistributor.name);
    expect(updateColumn(compiled, "credit_limit")).toBe(baseDistributor.creditLimit);
  });

  it("accepts explicit null and compiles it as SQL NULL", async () => {
    await adminCaller().update({
      id: 7,
      ...baseDistributor,
      bankIban: null,
      adminNotes: null,
    });

    const compiled = compileUpdate(memory.updates[0]);
    expect(memory.updates[0].bankIban).toBeNull();
    expect(memory.updates[0].adminNotes).toBeNull();
    expect(updateColumn(compiled, "bank_iban")).toBeNull();
    expect(updateColumn(compiled, "admin_notes")).toBeNull();
  });

  it("keeps an empty string distinct from null", async () => {
    await adminCaller().update({
      id: 7,
      ...baseDistributor,
      bankIban: "",
      adminNotes: "",
    });

    const compiled = compileUpdate(memory.updates[0]);
    expect(updateColumn(compiled, "bank_iban")).toBe("");
    expect(updateColumn(compiled, "admin_notes")).toBe("");
  });

  it("rejects password null before writing", async () => {
    await expect(
      adminCaller().update({ id: 7, ...baseDistributor, password: null })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(memory.updates).toHaveLength(0);
  });

  it.each(financialFields)("rejects null %s before writing", async (field) => {
    await expect(
      adminCaller().update({ id: 7, ...baseDistributor, [field]: null })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(memory.updates).toHaveLength(0);
  });
});
