import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("order BOM rule binding migration", () => {
  const sql = readFileSync("drizzle/migrations/0010_order_bom_rule_binding.sql", "utf8");
  const journal = JSON.parse(readFileSync("drizzle/migrations/meta/_journal.json", "utf8")) as {
    entries: Array<{ idx: number; tag: string; when: number; breakpoints: boolean }>;
  };

  it("uses migrator breakpoints and does not backfill existing orders", () => {
    const parts = sql.split("--> statement-breakpoint").map((part) => part.trim()).filter(Boolean);
    expect(parts).toHaveLength(4);
    expect(parts[0]).toBe("ALTER TABLE `door_orders` ADD `approved_bom_rule_set_id` int;");
    expect(parts[1]).toContain("CREATE INDEX `door_orders_approved_bom_rule_set_idx`");
    expect(parts[2]).toContain("door_orders_approved_bom_rule_set_id_bom_rule_sets_id_fk");
    expect(parts[2]).toContain("ON DELETE restrict ON UPDATE no action");
    expect(parts[3]).toContain("CREATE TRIGGER `door_orders_approved_bom_rule_set_immutable`");
    expect(parts[3]).toContain("BEFORE UPDATE ON `door_orders`");
    expect(parts[3]).toContain("OLD.`approved_bom_rule_set_id` IS NOT NULL");
    expect(parts[3]).toContain("Approved BOM rule set is immutable");
    expect(sql).not.toMatch(/^\s*UPDATE\b/im);
    expect(sql).not.toMatch(/^\s*INSERT\b/im);
    expect(sql).not.toMatch(/^\s*DELETE\s+FROM\b/im);
    expect(parts[0]).not.toContain("NOT NULL");
    const entry = journal.entries[10];
    expect(entry).toMatchObject({
      idx: 10,
      tag: "0010_order_bom_rule_binding",
      breakpoints: true,
      when: 1792850432039,
    });
    expect(entry?.when).toBeGreaterThan(journal.entries[9]?.when ?? 0);
  });

  it("chains a generated snapshot that adds only the nullable binding", () => {
    const previous = JSON.parse(readFileSync("drizzle/migrations/meta/0009_snapshot.json", "utf8")) as {
      id: string;
      prevId: string;
      tables: Record<string, { columns: Record<string, { notNull: boolean }> }>;
    };
    const next = JSON.parse(readFileSync("drizzle/migrations/meta/0010_snapshot.json", "utf8")) as {
      id: string;
      prevId: string;
      tables: Record<string, { columns: Record<string, { notNull: boolean }>; indexes: Record<string, unknown>; foreignKeys: Record<string, unknown> }>;
    };
    expect(next.prevId).toBe(previous.id);
    expect(next.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    const column = next.tables.door_orders?.columns.approved_bom_rule_set_id;
    expect(column).toMatchObject({ notNull: false });
    expect(next.tables.door_orders?.indexes.door_orders_approved_bom_rule_set_idx).toBeTruthy();
    expect(
      next.tables.door_orders?.foreignKeys.door_orders_approved_bom_rule_set_id_bom_rule_sets_id_fk
    ).toBeTruthy();
    const { id: previousId, prevId: previousPrev, ...previousBody } = previous;
    const { id: nextId, prevId: nextPrev, ...nextBody } = next;
    expect(previousId).toBe(previous.id);
    expect(previousPrev).toBe(previous.prevId);
    expect(nextId).toBe(next.id);
    expect(nextPrev).toBe(previous.id);
    delete nextBody.tables.door_orders?.columns.approved_bom_rule_set_id;
    delete nextBody.tables.door_orders?.indexes.door_orders_approved_bom_rule_set_idx;
    delete nextBody.tables.door_orders?.foreignKeys
      .door_orders_approved_bom_rule_set_id_bom_rule_sets_id_fk;
    expect(nextBody).toEqual(previousBody);
  });
});
