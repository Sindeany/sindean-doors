/**
 * Disposable MySQL rehearsal for BOM binding migration 0010 and publication races.
 * Runs only on the local staging server inside sindian_rh_* databases (see rehearsal-target.ts).
 * Reads sindian_doors_staging for a before/after snapshot and never writes it.
 *
 * T1–T9 run here against the installed drizzle-orm/mysql2 migrator and the
 * domain procedures. T10 is the existing vitest suite.
 */
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import mysql from "mysql2/promise";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import { migrate } from "drizzle-orm/mysql2/migrator";
import { disposableUrl, localRehearsalEndpoint, redact, serverUrl, type RehearsalEndpoint } from "./rehearsal-target.ts";

const REAL_DATABASE = "sindian_doors_staging";
const FRESH_DATABASE = "sindian_rh_bom_binding";
const UPGRADE_DATABASE = "sindian_rh_bom_upgrade";
let endpointForRedaction: RehearsalEndpoint | null = null;

function journalCount(): number {
  return (JSON.parse(readFileSync("drizzle/migrations/meta/_journal.json", "utf8")) as { entries: unknown[] }).entries
    .length;
}

type Report = Record<string, unknown>;

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function insertId(result: unknown): number {
  const header = Array.isArray(result) ? result[0] : result;
  const id = Number((header as { insertId?: number } | undefined)?.insertId);
  assert(Number.isInteger(id) && id > 0, "insert id missing");
  return id;
}

function errnoOf(error: unknown): number | null {
  const queue: unknown[] = [error];
  const seen = new Set<unknown>();
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || typeof current !== "object" || seen.has(current)) continue;
    seen.add(current);
    const record = current as { errno?: unknown; cause?: unknown };
    if (typeof record.errno === "number") return record.errno;
    if ("cause" in record) queue.push(record.cause);
  }
  return null;
}

async function count(conn: mysql.Connection | mysql.Pool, query: string, params: unknown[] = []) {
  const [rows] = await conn.query(query, params);
  return Number((rows as Array<{ c: number }>)[0]?.c);
}

const LOCK_NOWAIT = 3572;

async function rowLockHeld(conn: mysql.Connection, query: string, params: unknown[] = []): Promise<boolean> {
  try {
    await conn.query(query, params);
    return false;
  } catch (error) {
    if (errnoOf(error) === LOCK_NOWAIT) return true;
    throw error;
  }
}

function track(promise: Promise<unknown>) {
  let settled = false;
  let failure: unknown = null;
  const tracked = promise.then(
    (value) => {
      settled = true;
      return value;
    },
    (error) => {
      settled = true;
      failure = error;
      throw error;
    }
  );
  return {
    tracked,
    pending: () => !settled,
    failure: () => failure,
  };
}

async function waitFor(label: string, ready: () => Promise<boolean> | boolean) {
  const started = Date.now();
  let reason = "";
  while (Date.now() - started < 8000) {
    try {
      if (await ready()) return;
    } catch (error) {
      reason = error instanceof Error ? error.message : String(error);
    }
    await delay(40);
  }
  throw new Error(`${label} was not observed${reason ? `: ${reason}` : ""}`);
}

function fixedRule(itemId: number, quantity: number) {
  return {
    inventoryItemId: itemId,
    enabled: true,
    kind: "fixed_per_order" as const,
    quantity,
    dimensionKey: null,
    secondaryDimensionKey: null,
    selectionKey: null,
    selectionValue: null,
    appliesPer: null as null,
    wasteNumerator: 0,
    wasteDenominator: 1,
  };
}

async function main(): Promise<void> {
  const endpoint = localRehearsalEndpoint();
  endpointForRedaction = endpoint;
  const freshUrl = disposableUrl(endpoint, FRESH_DATABASE);
  const upgradeUrl = disposableUrl(endpoint, UPGRADE_DATABASE);

  const admin = await mysql.createConnection(serverUrl(endpoint));
  const before = {
    migrations: await count(admin, "SELECT COUNT(*) AS c FROM sindian_doors_staging.__drizzle_migrations"),
    latest: await count(
      admin,
      "SELECT created_at AS c FROM sindian_doors_staging.__drizzle_migrations ORDER BY created_at DESC LIMIT 1"
    ),
    orders: await count(admin, "SELECT COUNT(*) AS c FROM sindian_doors_staging.door_orders"),
    payments: await count(admin, "SELECT COUNT(*) AS c FROM sindian_doors_staging.order_payments"),
    bindingColumn: await count(
      admin,
      `SELECT COUNT(*) AS c FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = 'sindian_doors_staging' AND TABLE_NAME = 'door_orders'
         AND COLUMN_NAME = 'approved_bom_rule_set_id'`
    ),
  };

  await admin.query(`DROP DATABASE IF EXISTS \`${FRESH_DATABASE}\``);
  await admin.query(`DROP DATABASE IF EXISTS \`${UPGRADE_DATABASE}\``);
  await admin.query(
    `CREATE DATABASE \`${FRESH_DATABASE}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
  );
  await admin.query(
    `CREATE DATABASE \`${UPGRADE_DATABASE}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
  );

  const report: Report = { before, realDatabase: REAL_DATABASE };
  let appPool: mysql.Pool | null = null;
  let observer: mysql.Connection | null = null;
  try {
    const upgradeOnly = mkdtempSync(join(tmpdir(), "sindian-0009-"));
    cpSync(join(process.cwd(), "drizzle", "migrations"), upgradeOnly, { recursive: true });
    // Stop the upgrade database at 0009: drizzle applies only migrations newer than the last
    // applied one, so 0010 must not be preceded by any later migration.
    const journal = JSON.parse(readFileSync(join(upgradeOnly, "meta", "_journal.json"), "utf8")) as {
      entries: Array<{ tag: string; idx: number }>;
    };
    journal.entries = journal.entries.filter((entry) => entry.idx < 10);
    writeFileSync(join(upgradeOnly, "meta", "_journal.json"), JSON.stringify(journal, null, 2));

    const upgradePool = mysql.createPool(upgradeUrl);
    const upgradeDb = drizzle(upgradePool);
    await migrate(upgradeDb, { migrationsFolder: upgradeOnly });
    const historicalId = insertId(
      await upgradePool.query(
        `INSERT INTO door_orders
           (customer_name, customer_phone, product_id, product_name, selections, sub_selections,
            base_price, total_price, status, payment_status_order, canonical_number, commercial_status,
            material_state, accepted_total_minor, notes, created_at, updated_at)
         VALUES ('قديم', '050', 'legacy-door', 'Legacy', '{}', '{}', 0, 0, 'new', 'unpaid',
                 'SD-LEGACY-0001', 'approved', 'pending_materials', 250000, 'before-binding', ?, ?)`,
        [Date.now(), Date.now()]
      )
    );
    const beforeUpgrade = await upgradePool.query(
      `SELECT customer_name AS customerName, commercial_status AS commercialStatus,
              accepted_total_minor AS acceptedTotal, notes
       FROM door_orders WHERE id = ?`,
      [historicalId]
    );
    await migrate(drizzle(upgradePool), { migrationsFolder: "drizzle/migrations" });
    await migrate(drizzle(upgradePool), { migrationsFolder: "drizzle/migrations" });
    const upgradeMigrations = await count(upgradePool, "SELECT COUNT(*) AS c FROM __drizzle_migrations");
    const [afterRows] = await upgradePool.query(
      `SELECT customer_name AS customerName, commercial_status AS commercialStatus,
              accepted_total_minor AS acceptedTotal, notes,
              approved_bom_rule_set_id AS binding
       FROM door_orders WHERE id = ?`,
      [historicalId]
    );
    const after = (afterRows as Array<Record<string, unknown>>)[0];
    const beforeRow = (beforeUpgrade[0] as Array<Record<string, unknown>>)[0];
    assert(upgradeMigrations === journalCount(), `upgrade migration count ${upgradeMigrations}`);
    assert(after?.binding == null, "historical order was backfilled");
    assert(after?.customerName === beforeRow?.customerName, "historical customer changed");
    assert(String(after?.acceptedTotal) === String(beforeRow?.acceptedTotal), "historical total changed");
    assert(after?.commercialStatus === "approved", "historical status changed");
    await upgradePool.query("UPDATE door_orders SET notes = 'still-null' WHERE id = ?", [historicalId]);
    const nullable = await count(
      upgradePool,
      `SELECT COUNT(*) AS c FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'door_orders'
         AND COLUMN_NAME = 'approved_bom_rule_set_id' AND IS_NULLABLE = 'YES'`,
      [UPGRADE_DATABASE]
    );
    assert(nullable === 1, "upgraded binding column is not nullable");
    await upgradePool.end();
    rmSync(upgradeOnly, { recursive: true, force: true });
    report.upgrade = { migrations: upgradeMigrations, historicalId, binding: after?.binding, nullable };

    const freshPool = mysql.createPool(freshUrl);
    await migrate(drizzle(freshPool), { migrationsFolder: "drizzle/migrations" });
    const first = await count(freshPool, "SELECT COUNT(*) AS c FROM __drizzle_migrations");
    await migrate(drizzle(freshPool), { migrationsFolder: "drizzle/migrations" });
    const second = await count(freshPool, "SELECT COUNT(*) AS c FROM __drizzle_migrations");
    assert(first === journalCount() && second === first, `fresh migrate ${first} then ${second}`);
    const indexCount = await count(
      freshPool,
      `SELECT COUNT(*) AS c FROM information_schema.STATISTICS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'door_orders' AND COLUMN_NAME = 'approved_bom_rule_set_id'`,
      [FRESH_DATABASE]
    );
    const [indexRows] = await freshPool.query(
      `SELECT INDEX_NAME AS indexName, NON_UNIQUE AS nonUnique
       FROM information_schema.STATISTICS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'door_orders' AND COLUMN_NAME = 'approved_bom_rule_set_id'`,
      [FRESH_DATABASE]
    );
    const [fkRows] = await freshPool.query(
      `SELECT DELETE_RULE AS deleteRule, UPDATE_RULE AS updateRule
       FROM information_schema.REFERENTIAL_CONSTRAINTS
       WHERE CONSTRAINT_SCHEMA = ? AND CONSTRAINT_NAME = ?`,
      [FRESH_DATABASE, "door_orders_approved_bom_rule_set_id_bom_rule_sets_id_fk"]
    );
    const triggerCount = await count(
      freshPool,
      `SELECT COUNT(*) AS c FROM information_schema.TRIGGERS
       WHERE TRIGGER_SCHEMA = ? AND TRIGGER_NAME = 'door_orders_approved_bom_rule_set_immutable'`,
      [FRESH_DATABASE]
    );
    const fk = (fkRows as Array<{ deleteRule: string; updateRule: string }>)[0];
    const index = (indexRows as Array<{ indexName: string; nonUnique: number }>)[0];
    assert(indexCount === 1, `expected one binding index, found ${indexCount}`);
    assert(index?.indexName === "door_orders_approved_bom_rule_set_idx", "binding index name");
    assert(Number(index?.nonUnique) === 1, "binding index should not be unique");
    assert(fk?.deleteRule === "RESTRICT" && fk?.updateRule === "NO ACTION", "binding foreign key");
    assert(triggerCount === 1, "immutability trigger missing");
    await freshPool.end();
    report.freshMigrate = { first, second, index: index?.indexName, fk };

    process.env.DATABASE_URL = freshUrl;
    const dbMod = await import("../server/db.ts");
    const bom = await import("../server/bom-rules.ts");
    const lifecycle = await import("../server/commercial-order-lifecycle.ts");
    appPool = dbMod.pool;
    const { db } = dbMod;
    observer = await mysql.createConnection(freshUrl);
    const [isolationRows] = await observer.query("SELECT @@transaction_isolation AS isolation");
    const isolation = (isolationRows as Array<{ isolation: string }>)[0]?.isolation;
    assert(isolation === "REPEATABLE-READ", `isolation ${isolation}`);

    const now = Date.now();
    const staffId = insertId(
      await appPool.query(
        `INSERT INTO staff_users (name, login_name, password_hash, is_active, created_at, updated_at)
         VALUES ('موظف بروفة', 'bom-binding', 'x', 1, ?, ?)`,
        [now, now]
      )
    );
    const itemId = insertId(
      await appPool.query(
        `INSERT INTO inventory_items
           (code, name, category, unit, current_qty, reserved_qty, min_qty, max_qty, reorder_qty,
            unit_cost, supplier, location, created_at, updated_at)
         VALUES ('BOM-BIND', 'مادة', 'accessory', 'piece', 100, 0, 0, 0, 0, 0, '', '', ?, ?)`,
        [now, now]
      )
    );

    async function holdItem() {
      const conn = await appPool!.getConnection();
      await conn.beginTransaction();
      await conn.query("SELECT id FROM inventory_items WHERE id = ? FOR UPDATE", [itemId]);
      let released = false;
      return {
        async release() {
          if (released) return;
          released = true;
          await conn.commit();
          conn.release();
        },
      };
    }

    async function insertOrder(options: {
      canonical: string;
      productId: string;
      status: string;
      materialState: string;
      dimensions?: Record<string, unknown>;
      acceptedTotal?: number;
      binding?: number | null;
    }): Promise<number> {
      return insertId(
        await appPool!.query(
          `INSERT INTO door_orders
             (customer_name, customer_phone, product_id, product_name, selections, sub_selections,
              dimensions, base_price, total_price, status, total_doors, payment_status_order,
              canonical_number, commercial_status, material_state, accepted_total_minor,
              approved_bom_rule_set_id, created_at, updated_at)
           VALUES ('بروفة', '050', ?, ?, ?, '{}', ?, 0, 0, 'new', 1, 'unpaid', ?, ?, ?, ?, ?, ?, ?)`,
          [
            options.productId,
            options.productId,
            // Approval requires the manufacturing-mandatory spec (width, leaf height, door and frame color).
            JSON.stringify({ color_choice: "beige", frame_color: "same_as_door" }),
            JSON.stringify({ width: 90, door_leaf_height: 210, ...(options.dimensions ?? {}) }),
            options.canonical,
            options.status,
            options.materialState,
            options.acceptedTotal ?? 100000,
            options.binding ?? null,
            Date.now(),
            Date.now(),
          ]
        )
      );
    }

    async function publishProduct(productId: string, code: string, quantity: number) {
      const draft = await db.transaction((tx) =>
        bom.createDraftBomRuleSet(
          tx,
          { lineageCode: code, name: code, productId },
          staffId
        )
      );
      await db.transaction((tx) =>
        bom.setDraftBomRules(tx, draft.ruleSetId, [fixedRule(itemId, quantity)], staffId)
      );
      const published = await db.transaction((tx) =>
        bom.publishBomRuleSet(tx, draft.ruleSetId, staffId)
      );
      return { ...draft, ...published };
    }

    async function openNextVersion(sourceRuleSetId: number, quantity: number) {
      const next = await db.transaction((tx) =>
        bom.createNextBomRuleVersion(tx, sourceRuleSetId, staffId)
      );
      await db.transaction((tx) =>
        bom.setDraftBomRules(tx, next.ruleSetId, [fixedRule(itemId, quantity)], staffId)
      );
      return next;
    }

    const factory = await publishProduct(null as unknown as string, "factory-door", 3);
    assert(factory.version === 1, "factory version");

    const t1 = await publishProduct("t1-door", "t1-line", 1);
    const t1Next = await openNextVersion(t1.ruleSetId, 5);
    const t1Order = await insertOrder({
      canonical: "SD-T1-0001",
      productId: "t1-door",
      status: "admin_review",
      materialState: "not_started",
    });
    const scopeHeld = (scopeKey: string) =>
      rowLockHeld(observer, "SELECT id FROM bom_lineages WHERE scope_key = ? FOR UPDATE NOWAIT", [
        scopeKey,
      ]);
    const orderHeld = (orderId: number) =>
      rowLockHeld(observer, "SELECT id FROM door_orders WHERE id = ? FOR UPDATE NOWAIT", [orderId]);
    const t1Hold = await holdItem();
    let t1Publish: Promise<unknown> = Promise.resolve();
    let t1Approve: Promise<unknown> = Promise.resolve();
    try {
      const publishTask = track(
        db.transaction((tx) => bom.publishBomRuleSet(tx, t1Next.ruleSetId, staffId))
      );
      t1Publish = publishTask.tracked;
      await waitFor("T1 publish holds the lineage while blocked on the item", async () => {
        if (publishTask.failure()) throw publishTask.failure();
        return publishTask.pending() && (await scopeHeld("product:t1-door"));
      });
      const approveTask = track(
        db.transaction((tx) => lifecycle.applyCommercialCommand(tx, "approve", t1Order, staffId))
      );
      t1Approve = approveTask.tracked;
      await waitFor("T1 approval waits behind the lineage lock", async () => {
        if (approveTask.failure()) throw approveTask.failure();
        return (
          approveTask.pending() &&
          publishTask.pending() &&
          (await orderHeld(t1Order)) &&
          (await scopeHeld("product:t1-door"))
        );
      });
      await t1Hold.release();
      const approved = await t1Approve;
      await t1Publish;
      const [boundRows] = await appPool.query(
        "SELECT approved_bom_rule_set_id AS binding FROM door_orders WHERE id = ?",
        [t1Order]
      );
      const binding = Number((boundRows as Array<{ binding: number }>)[0]?.binding);
      assert(binding === t1Next.ruleSetId, `T1 bound ${binding}, expected ${t1Next.ruleSetId}`);
      assert(binding !== t1.ruleSetId, "T1 bound superseded version 1");
      report.t1 = { binding, version: 2, approved, observed: "innodb nowait" };
    } catch (error) {
      await t1Hold.release().catch(() => undefined);
      await Promise.allSettled([t1Publish, t1Approve]);
      throw error;
    }

    const t2 = await publishProduct("t2-door", "t2-line", 1);
    const t2Next = await openNextVersion(t2.ruleSetId, 9);
    const t2Order = await insertOrder({
      canonical: "SD-T2-0001",
      productId: "t2-door",
      status: "admin_review",
      materialState: "not_started",
    });
    const t2Hold = await holdItem();
    let t2Approve: Promise<unknown> = Promise.resolve();
    let t2Publish: Promise<unknown> = Promise.resolve();
    try {
      const approveTask = track(
        db.transaction((tx) => lifecycle.applyCommercialCommand(tx, "approve", t2Order, staffId))
      );
      t2Approve = approveTask.tracked;
      await waitFor("T2 approval holds version 1 while blocked on the item", async () => {
        if (approveTask.failure()) throw approveTask.failure();
        return (
          approveTask.pending() &&
          (await orderHeld(t2Order)) &&
          (await scopeHeld("product:t2-door"))
        );
      });
      const publishTask = track(
        db.transaction((tx) => bom.publishBomRuleSet(tx, t2Next.ruleSetId, staffId))
      );
      t2Publish = publishTask.tracked;
      await waitFor("T2 publication waits on the lineage", async () => {
        if (publishTask.failure()) throw publishTask.failure();
        return publishTask.pending() && approveTask.pending() && (await scopeHeld("product:t2-door"));
      });
      await t2Hold.release();
      await t2Approve;
      await t2Publish;
      await db.transaction((tx) => bom.createOrderBomSnapshot(tx, t2Order, staffId));
      const [snapRows] = await appPool.query(
        `SELECT s.rule_set_id AS ruleSetId, s.rule_set_version AS version, o.approved_bom_rule_set_id AS binding
         FROM bom_snapshots s JOIN door_orders o ON o.id = s.door_order_id WHERE o.id = ?`,
        [t2Order]
      );
      const snap = (snapRows as Array<{ ruleSetId: number; version: number; binding: number }>)[0];
      assert(Number(snap?.binding) === t2.ruleSetId, "T2 binding changed after version 2");
      assert(Number(snap?.ruleSetId) === t2.ruleSetId && Number(snap?.version) === 1, "T2 snapshot left version 1");
      report.t2 = snap;
    } catch (error) {
      await t2Hold.release().catch(() => undefined);
      await Promise.allSettled([t2Approve, t2Publish]);
      throw error;
    }

    const t3Order = await insertOrder({
      canonical: "SD-T3-GAP",
      productId: "t3-gap-door",
      status: "admin_review",
      materialState: "not_started",
    });
    const t3Hold = await holdItem();
    let t3Approve: Promise<unknown> = Promise.resolve();
    let t3Create: Promise<unknown> = Promise.resolve();
    try {
      const approveTask = track(
        db.transaction((tx) => lifecycle.applyCommercialCommand(tx, "approve", t3Order, staffId))
      );
      t3Approve = approveTask.tracked;
      let t3Debug = "";
      await waitFor("T3 approval holds the order and factory lineage", async () => {
        if (approveTask.failure()) throw approveTask.failure();
        const pending = approveTask.pending();
        const order = pending && (await orderHeld(t3Order));
        const factoryLock = order && (await scopeHeld("factory"));
        t3Debug = JSON.stringify({ pending, order, factoryLock });
        return Boolean(pending && order && factoryLock);
      }).catch((error) => {
        throw new Error(`${error instanceof Error ? error.message : error} ${t3Debug}`);
      });
      await observer.query("SET SESSION innodb_lock_wait_timeout = 1");
      let gapBlocked = false;
      try {
        await observer.beginTransaction();
        await observer.query(
          `INSERT INTO bom_lineages
             (lineage_code, scope_kind, product_id, scope_key, created_by_staff_user_id, created_at)
           VALUES ('t3-gap-probe', 'product', 't3-gap-door', 'product:t3-gap-door', ?, ?)`,
          [staffId, Date.now()]
        );
        await observer.rollback();
      } catch (error) {
        gapBlocked = errnoOf(error) === 1205;
        await observer.rollback();
      }
      await observer.query("SET SESSION innodb_lock_wait_timeout = 50");
      assert(gapBlocked && approveTask.pending(), `T3 product gap was not locked ${t3Debug}`);
      const createTask = track(
        db.transaction((tx) =>
          bom.createDraftBomRuleSet(
            tx,
            { lineageCode: "t3-gap-line", name: "T3", productId: "t3-gap-door" },
            staffId
          )
        )
      );
      t3Create = createTask.tracked;
      await waitFor("T3 first product lineage waits on the gap", async () => {
        if (createTask.failure()) throw createTask.failure();
        return createTask.pending() && approveTask.pending();
      });
      await t3Hold.release();
      await t3Approve;
      await t3Create;
      const [gapRows] = await appPool.query(
        "SELECT approved_bom_rule_set_id AS binding FROM door_orders WHERE id = ?",
        [t3Order]
      );
      const gapBinding = Number((gapRows as Array<{ binding: number }>)[0]?.binding);
      assert(gapBinding === factory.ruleSetId, `T3 gap bound ${gapBinding}, expected factory ${factory.ruleSetId}`);
      report.t3Gap = { binding: gapBinding, observed: "gap nowait" };
    } catch (error) {
      await t3Hold.release().catch(() => undefined);
      await Promise.allSettled([t3Approve, t3Create]);
      throw error;
    }

    const t3Product = await publishProduct("t3-win-door", "t3-win-line", 1);
    const t3WinNext = await openNextVersion(t3Product.ruleSetId, 8);
    await db.transaction((tx) => bom.setDraftBomRules(tx, t3WinNext.ruleSetId, [fixedRule(itemId, 8)], staffId));
    const t3WinOrder = await insertOrder({
      canonical: "SD-T3-WIN",
      productId: "t3-win-door",
      status: "admin_review",
      materialState: "not_started",
    });
    const t3WinHold = await holdItem();
    let t3WinPublish: Promise<unknown> = Promise.resolve();
    let t3WinApprove: Promise<unknown> = Promise.resolve();
    try {
      const publishTask = track(
        db.transaction((tx) => bom.publishBomRuleSet(tx, t3WinNext.ruleSetId, staffId))
      );
      t3WinPublish = publishTask.tracked;
      await waitFor("T3 product publish holds its lineage", async () => {
        if (publishTask.failure()) throw publishTask.failure();
        return publishTask.pending() && (await scopeHeld("product:t3-win-door"));
      });
      const approveTask = track(
        db.transaction((tx) => lifecycle.applyCommercialCommand(tx, "approve", t3WinOrder, staffId))
      );
      t3WinApprove = approveTask.tracked;
      await waitFor("T3 approval waits for the product lineage", async () => {
        if (approveTask.failure()) throw approveTask.failure();
        return (
          approveTask.pending() &&
          publishTask.pending() &&
          (await orderHeld(t3WinOrder)) &&
          (await scopeHeld("product:t3-win-door"))
        );
      });
      await t3WinHold.release();
      await t3WinPublish;
      await t3WinApprove;
      const [winRows] = await appPool.query(
        "SELECT approved_bom_rule_set_id AS binding FROM door_orders WHERE id = ?",
        [t3WinOrder]
      );
      const winBinding = Number((winRows as Array<{ binding: number }>)[0]?.binding);
      assert(winBinding === t3WinNext.ruleSetId, `T3 product publication bound ${winBinding}`);
      assert(winBinding !== factory.ruleSetId, "T3 fell back to factory after product publication");
      report.t3ProductFirst = { binding: winBinding };
    } catch (error) {
      await t3WinHold.release().catch(() => undefined);
      await Promise.allSettled([t3WinPublish, t3WinApprove]);
      throw error;
    }

    const t4 = await publishProduct("t4-door", "t4-line", 1);
    const t4Next = await openNextVersion(t4.ruleSetId, 4);
    const t4Hold = await holdItem();
    let t4Publish: Promise<unknown> = Promise.resolve();
    let t4Create: Promise<unknown> = Promise.resolve();
    try {
      const publishTask = track(
        db.transaction((tx) => bom.publishBomRuleSet(tx, t4Next.ruleSetId, staffId))
      );
      t4Publish = publishTask.tracked;
      await waitFor("T4 publish holds the lineage", async () => {
        if (publishTask.failure()) throw publishTask.failure();
        return publishTask.pending() && (await scopeHeld("product:t4-door"));
      });
      const createTask = track(
        db.transaction((tx) => bom.createNextBomRuleVersion(tx, t4.ruleSetId, staffId))
      );
      t4Create = createTask.tracked;
      await waitFor("T4 version creation waits on the lineage", async () => {
        if (createTask.failure()) throw createTask.failure();
        return createTask.pending() && publishTask.pending() && (await scopeHeld("product:t4-door"));
      });
      await t4Hold.release();
      await t4Publish;
      await t4Create;
      const [versionRows] = await appPool.query(
        `SELECT version, rule_set_status AS status
         FROM bom_rule_sets WHERE lineage_id = (SELECT lineage_id FROM bom_rule_sets WHERE id = ?)
         ORDER BY version`,
        [t4.ruleSetId]
      );
      const versions = versionRows as Array<{ version: number; status: string }>;
      const numbers = versions.map((row) => Number(row.version));
      assert(numbers.join(",") === numbers.map((_, index) => index + 1).join(","), "T4 versions are not contiguous");
      assert(versions.filter((row) => row.status === "draft").length <= 1, "T4 has more than one draft");
      report.t4 = { versions };
    } catch (error) {
      await t4Hold.release().catch(() => undefined);
      await Promise.allSettled([t4Publish, t4Create]);
      throw error;
    }

    const t5a = await publishProduct("t5-a", "t5-a-line", 2);
    const t5b = await publishProduct("t5-b", "t5-b-line", 6);
    const t5Order = await insertOrder({
      canonical: "SD-T5-0001",
      productId: "t5-a",
      status: "approved",
      materialState: "pending_materials",
      binding: t5b.ruleSetId,
    });
    let t5SnapshotFailed = false;
    try {
      await db.transaction((tx) => bom.createOrderBomSnapshot(tx, t5Order, staffId));
    } catch (error) {
      t5SnapshotFailed = error instanceof bom.BomDomainError && error.code === "CONFLICT";
    }
    const t5Preview = await db.transaction((tx) => bom.previewOrderBomReadiness(tx, t5Order));
    assert(t5SnapshotFailed, "T5 snapshot accepted another product");
    assert(t5Preview.ready === false && t5Preview.bound === true, "T5 preview substituted another product");
    const t5FactoryOrder = await insertOrder({
      canonical: "SD-T5-FACTORY",
      productId: "t5-factory-door",
      status: "approved",
      materialState: "pending_materials",
      binding: factory.ruleSetId,
    });
    await publishProduct("t5-factory-door", "t5-later", 11);
    const t5Kept = await db.transaction((tx) => bom.createOrderBomSnapshot(tx, t5FactoryOrder, staffId));
    assert(t5Kept.ruleSetId === factory.ruleSetId && t5Kept.ruleSetVersion === 1, "T5 factory binding was replaced");
    report.t5 = { snapshotFailed: t5SnapshotFailed, preview: t5Preview, kept: t5Kept.ruleSetId };

    const t6Order = await insertOrder({
      canonical: "SD-T6-0001",
      productId: "t6-door",
      status: "approved",
      materialState: "pending_materials",
      binding: null,
    });
    const t6Preview = await db.transaction((tx) => bom.previewOrderBomReadiness(tx, t6Order));
    let t6SnapshotFailed = false;
    try {
      await db.transaction((tx) => bom.createOrderBomSnapshot(tx, t6Order, staffId));
    } catch (error) {
      t6SnapshotFailed = error instanceof bom.BomDomainError && error.code === "CONFLICT";
    }
    assert(t6Preview.ready === false && t6SnapshotFailed, "T6 unbound approved was treated as ready");
    const legacySet = await publishProduct("t6-door", "t6-line", 4);
    const legacySnapshot = insertId(
      await appPool.query(
        `INSERT INTO bom_snapshots
           (door_order_id, canonical_number, rule_set_id, lineage_code, rule_set_version,
            created_by_staff_user_id, created_at)
         VALUES (?, 'SD-T6-0001', ?, 't6-line', 1, ?, ?)`,
        [t6Order, legacySet.ruleSetId, staffId, Date.now()]
      )
    );
    const legacyLine = insertId(
      await appPool.query(
        `INSERT INTO bom_snapshot_lines
           (snapshot_id, line_number, rule_id, inventory_item_id, required_qty, unit, created_at)
         VALUES (?, 1, (SELECT id FROM bom_rules WHERE rule_set_id = ? LIMIT 1), ?, 4, 'piece', ?)`,
        [legacySnapshot, legacySet.ruleSetId, itemId, Date.now()]
      )
    );
    await appPool.query(
      `INSERT INTO audit_events
         (event_type, entity_type, entity_id, canonical_number, actor_staff_user_id, occurred_at, before_json, after_json)
       VALUES ('order.bom_snapshot.created', 'door_order', ?, 'SD-T6-0001', ?, ?, JSON_OBJECT('snapshotId', NULL),
               JSON_OBJECT('snapshotId', ?))`,
      [t6Order, staffId, Date.now(), legacySnapshot]
    );
    const t6AgainPreview = await db.transaction((tx) => bom.previewOrderBomReadiness(tx, t6Order));
    const t6AgainSnapshot = await db.transaction((tx) => bom.createOrderBomSnapshot(tx, t6Order, staffId));
    assert(
      t6AgainPreview.ready === true &&
        t6AgainPreview.ruleSetId === legacySet.ruleSetId &&
        t6AgainSnapshot.created === false &&
        t6AgainSnapshot.snapshotId === legacySnapshot,
      "T6 existing snapshot disagreed"
    );
    assert(legacyLine > 0, "legacy line missing");
    report.t6 = { unboundPreview: t6Preview, existing: t6AgainSnapshot.snapshotId };

    const t8Line = await db.transaction((tx) =>
      bom.createDraftBomRuleSet(tx, { lineageCode: "t8-line", name: "T8", productId: "t8-door" }, staffId)
    );
    await db.transaction((tx) =>
      bom.setDraftBomRules(
        tx,
        t8Line.ruleSetId,
        [
          {
            inventoryItemId: itemId,
            enabled: true,
            kind: "linear_dimension",
            quantity: 1,
            dimensionKey: "width",
            secondaryDimensionKey: null,
            selectionKey: null,
            selectionValue: null,
            appliesPer: null,
            wasteNumerator: 0,
            wasteDenominator: 1,
          },
        ],
        staffId
      )
    );
    await db.transaction((tx) => bom.publishBomRuleSet(tx, t8Line.ruleSetId, staffId));
    const t8Order = await insertOrder({
      canonical: "SD-T8-0001",
      productId: "t8-door",
      status: "admin_review",
      materialState: "not_started",
      dimensions: { width: 90.5 },
      acceptedTotal: 5000,
    });
    const paymentId = insertId(
      await appPool.query(
        `INSERT INTO order_payments
           (door_order_id, amount_minor, recorded_by_staff_user_id, received_at, created_at)
         VALUES (?, 1000, ?, ?, ?)`,
        [t8Order, staffId, Date.now(), Date.now()]
      )
    );
    let t8Failed = false;
    try {
      await db.transaction((tx) => lifecycle.applyCommercialCommand(tx, "approve", t8Order, staffId));
    } catch (error) {
      t8Failed = error instanceof lifecycle.CommercialOrderError && error.code === "CONFLICT";
      if (!t8Failed) throw error;
    }
    const [t8Rows] = await appPool.query(
      `SELECT commercial_status AS status, material_state AS materialState,
              accepted_total_minor AS acceptedTotal, approved_bom_rule_set_id AS binding
       FROM door_orders WHERE id = ?`,
      [t8Order]
    );
    const t8OrderRow = (t8Rows as Array<Record<string, unknown>>)[0];
    const approvalAudits = await count(
      appPool,
      `SELECT COUNT(*) AS c FROM audit_events
       WHERE entity_id = ? AND event_type = 'order.commercial.approved'`,
      [t8Order]
    );
    const paymentCount = await count(
      appPool,
      "SELECT COUNT(*) AS c FROM order_payments WHERE id = ? AND amount_minor = 1000",
      [paymentId]
    );
    assert(t8Failed, "T8 approval succeeded");
    assert(t8OrderRow?.status === "admin_review", "T8 status changed");
    assert(t8OrderRow?.materialState === "not_started", "T8 material state changed");
    assert(String(t8OrderRow?.acceptedTotal) === "5000", "T8 accepted total changed");
    assert(t8OrderRow?.binding == null, "T8 binding changed");
    assert(approvalAudits === 0 && paymentCount === 1, "T8 audit or payment changed");

    const t8Hold = await holdItem();
    let t8Timeout = false;
    const t8TimeoutOrder = await insertOrder({
      canonical: "SD-T8-LOCK",
      productId: "t1-door",
      status: "admin_review",
      materialState: "not_started",
    });
    try {
      await db.transaction(async (tx) => {
        await tx.execute(sql`SET SESSION innodb_lock_wait_timeout = 1`);
        return lifecycle.applyCommercialCommand(tx, "approve", t8TimeoutOrder, staffId);
      });
    } catch (error) {
      const mapped = lifecycle.commercialConflictFromDatabaseError(error);
      t8Timeout = mapped?.code === "CONFLICT" || errnoOf(error) === 1205;
      if (!t8Timeout) throw error;
    } finally {
      await t8Hold.release();
      const resetters = [];
      for (let index = 0; index < 10; index += 1) {
        const conn = await appPool.getConnection();
        await conn.query("SET SESSION innodb_lock_wait_timeout = 50");
        resetters.push(conn);
      }
      resetters.forEach((conn) => conn.release());
    }
    const [timeoutRows] = await appPool.query(
      "SELECT commercial_status AS status, approved_bom_rule_set_id AS binding FROM door_orders WHERE id = ?",
      [t8TimeoutOrder]
    );
    const timeoutRow = (timeoutRows as Array<{ status: string; binding: number | null }>)[0];
    assert(t8Timeout && timeoutRow?.status === "admin_review" && timeoutRow.binding == null, "T8 lock wait committed");
    report.t8 = { readinessRolledBack: t8Failed, lockWaitRolledBack: t8Timeout };

    const t9 = await publishProduct("t9-door", "t9-line", 2);
    const t9Order = await insertOrder({
      canonical: "SD-T9-0001",
      productId: "t9-door",
      status: "admin_review",
      materialState: "not_started",
    });
    await db.transaction((tx) => lifecycle.applyCommercialCommand(tx, "approve", t9Order, staffId));
    let clearFailed = false;
    let replaceFailed = false;
    try {
      await appPool.query("UPDATE door_orders SET approved_bom_rule_set_id = NULL WHERE id = ?", [t9Order]);
    } catch (error) {
      clearFailed = errnoOf(error) === 1644;
    }
    try {
      await appPool.query("UPDATE door_orders SET approved_bom_rule_set_id = ? WHERE id = ?", [
        factory.ruleSetId,
        t9Order,
      ]);
    } catch (error) {
      replaceFailed = errnoOf(error) === 1644;
    }
    await db.transaction((tx) => lifecycle.applyCommercialCommand(tx, "cancel", t9Order, staffId, Date.now(), undefined, { reason: "rehearsal cancel reason" }));
    const [t9Rows] = await appPool.query(
      `SELECT commercial_status AS status, approved_bom_rule_set_id AS binding
       FROM door_orders WHERE id = ?`,
      [t9Order]
    );
    const t9Row = (t9Rows as Array<{ status: string; binding: number }>)[0];
    const historicalStillNull = await count(
      admin,
      `SELECT COUNT(*) AS c FROM \`${UPGRADE_DATABASE}\`.door_orders
       WHERE canonical_number = 'SD-LEGACY-0001' AND approved_bom_rule_set_id IS NULL AND notes = 'still-null'`
    );
    assert(clearFailed && replaceFailed, "T9 immutability trigger did not reject");
    assert(t9Row?.status === "cancelled" && Number(t9Row.binding) === t9.ruleSetId, "T9 cancel cleared the binding");
    assert(historicalStillNull === 1, "historical null binding did not survive");
    report.t9 = {
      clearFailed,
      replaceFailed,
      status: t9Row?.status,
      binding: Number(t9Row?.binding),
      historicalStillNull,
    };

    const heldConnections = [];
    for (let index = 0; index < 10; index += 1) {
      const conn = await appPool.getConnection();
      await conn.query("SET SESSION transaction_isolation = 'READ-COMMITTED'");
      heldConnections.push(conn);
    }
    heldConnections.forEach((conn) => conn.release());
    appPool.on("connection", (connection) => {
      connection.query("SET SESSION transaction_isolation = 'READ-COMMITTED'");
    });
    const sessions = await import("../server/repeatable-transaction.ts");

    const nativeOptions = { isolationLevel: "repeatable read" as const };
    const negative = await appPool.getConnection();
    await negative.beginTransaction();
    await negative.query("SELECT id FROM bom_lineages WHERE scope_key = ? FOR UPDATE", [
      "product:rc-negative-door",
    ]);
    await observer.query("SET SESSION innodb_lock_wait_timeout = 1");
    let negativeBlocked = false;
    let negativeInserted = false;
    try {
      await observer.query(
        `INSERT INTO bom_lineages
           (lineage_code, scope_kind, product_id, scope_key, created_by_staff_user_id, created_at)
         VALUES ('rc-negative', 'product', 'rc-negative-door', 'product:rc-negative-door', ?, ?)`,
        [staffId, Date.now()]
      );
      negativeInserted = true;
    } catch (error) {
      negativeBlocked = errnoOf(error) === 1205;
    }
    await negative.rollback();
    negative.release();
    if (negativeInserted) {
      await appPool.query("DELETE FROM bom_lineages WHERE lineage_code = 'rc-negative'");
    }
    await observer.query("SET SESSION innodb_lock_wait_timeout = 50");
    assert(
      negativeInserted && !negativeBlocked,
      "read committed lookup blocked the missing product key"
    );

    const during = await db.transaction(async (tx) => {
      return JSON.stringify(
        await tx.execute(sql`select @@session.transaction_isolation as session_iso`)
      );
    }, nativeOptions);
    const afterPlain = await db.transaction(async (tx) => {
      return JSON.stringify(
        await tx.execute(sql`select @@session.transaction_isolation as session_iso`)
      );
    });
    assert(afterPlain.includes("READ-COMMITTED"), `session isolation changed ${afterPlain}`);
    assert(!afterPlain.includes("REPEATABLE-READ"), `plain transaction stayed repeatable read ${afterPlain}`);
    let performanceSchema = "unavailable";
    try {
      await observer.query("SELECT ISOLATION_LEVEL AS level FROM performance_schema.events_transactions_current LIMIT 1");
      performanceSchema = "readable";
    } catch {
      performanceSchema = "unavailable";
    }

    const rcOrder = await insertOrder({
      canonical: "SD-RC-0001",
      productId: "rc-door",
      status: "admin_review",
      materialState: "not_started",
    });
    const rcHold = await holdItem();
    let rcApprove: Promise<unknown> = Promise.resolve();
    let rcCreate: Promise<unknown> = Promise.resolve();
    try {
      const approveTask = track(
        sessions.runRepeatableTransaction(
          (tx) => lifecycle.applyCommercialCommand(tx, "approve", rcOrder, staffId),
          bom.isDeadlockError
        )
      );
      rcApprove = approveTask.tracked;
      await waitFor("RC approval holds factory while the session default is read committed", async () => {
        if (approveTask.failure()) throw approveTask.failure();
        return (
          approveTask.pending() &&
          (await orderHeld(rcOrder)) &&
          (await scopeHeld("factory"))
        );
      });
      await observer.query("SET SESSION innodb_lock_wait_timeout = 1");
      let gapBlocked = false;
      try {
        await observer.beginTransaction();
        await observer.query(
          `INSERT INTO bom_lineages
             (lineage_code, scope_kind, product_id, scope_key, created_by_staff_user_id, created_at)
           VALUES ('rc-gap-probe', 'product', 'rc-door', 'product:rc-door', ?, ?)`,
          [staffId, Date.now()]
        );
        await observer.rollback();
      } catch (error) {
        gapBlocked = errnoOf(error) === 1205;
        await observer.rollback();
      }
      await observer.query("SET SESSION innodb_lock_wait_timeout = 50");
      assert(gapBlocked && approveTask.pending(), "RC approval did not protect the missing product key");
      const createTask = track(
        sessions.runRepeatableTransaction(
          (tx) =>
            bom.createDraftBomRuleSet(
              tx,
              { lineageCode: "rc-line", name: "RC", productId: "rc-door" },
              staffId
            ),
          bom.isDeadlockError
        )
      );
      rcCreate = createTask.tracked;
      await waitFor("RC product creation waits on the approval gap", async () => {
        if (createTask.failure()) throw createTask.failure();
        return createTask.pending() && approveTask.pending();
      });
      await rcHold.release();
      await rcApprove;
      const created = await rcCreate;
      await sessions.runRepeatableTransaction(
        (tx) =>
          bom.setDraftBomRules(
            tx,
            (created as { ruleSetId: number }).ruleSetId,
            [fixedRule(itemId, 8)],
            staffId
          ),
        bom.isDeadlockError
      );
      await sessions.runRepeatableTransaction(
        (tx) => bom.publishBomRuleSet(tx, (created as { ruleSetId: number }).ruleSetId, staffId),
        bom.isDeadlockError
      );
      const snap = await sessions.runRepeatableTransaction(
        (tx) => bom.createOrderBomSnapshot(tx, rcOrder, staffId),
        bom.isDeadlockError
      );
      const [rcRows] = await appPool.query(
        "SELECT approved_bom_rule_set_id AS binding FROM door_orders WHERE id = ?",
        [rcOrder]
      );
      const rcBinding = Number((rcRows as Array<{ binding: number }>)[0]?.binding);
      assert(rcBinding === factory.ruleSetId, `RC approval bound ${rcBinding}`);
      assert(snap.ruleSetId === factory.ruleSetId && snap.ruleSetVersion === 1, "RC snapshot left the bound factory version");
      const afterApproval = await db.transaction(async (tx) => {
        return JSON.stringify(
          await tx.execute(sql`select @@session.transaction_isolation as session_iso`)
        );
      });
      let rollbackPreserved = false;
      try {
        await db.transaction(async (tx) => {
          await bom.createDraftBomRuleSet(
            tx,
            { lineageCode: "n5-line", name: "N5", productId: "n5-door" },
            staffId
          );
          throw new Error("forced approval rollback");
        }, nativeOptions);
      } catch (error) {
        rollbackPreserved = error instanceof Error && error.message === "forced approval rollback";
      }
      const n5Rows = await count(
        appPool,
        "SELECT COUNT(*) AS c FROM bom_lineages WHERE lineage_code = 'n5-line'"
      );
      await db.transaction(async (tx) => {
        await tx.execute(sql`select 1 as ok`);
      });
      assert(rollbackPreserved && n5Rows === 0, "failed transaction left a lineage");
      assert(afterApproval.includes("READ-COMMITTED"), `approval changed session isolation ${afterApproval}`);
      report.readCommitted = {
        during,
        afterPlain,
        afterApproval,
        negativeInserted,
        negativeBlocked,
        gapBlocked,
        performanceSchema,
        binding: rcBinding,
        snapshotRuleSetId: snap.ruleSetId,
        rollbackPreserved,
      };
    } catch (error) {
      await rcHold.release().catch(() => undefined);
      await Promise.allSettled([rcApprove, rcCreate]);
      throw error;
    }

    const [g1a, g1b] = await Promise.all([
      sessions.runRepeatableTransaction(
        (tx) =>
          bom.createDraftBomRuleSet(
            tx,
            { lineageCode: "g1-a", name: "A", productId: "g1-a-door" },
            staffId
          ),
        bom.isDeadlockError
      ),
      sessions.runRepeatableTransaction(
        (tx) =>
          bom.createDraftBomRuleSet(
            tx,
            { lineageCode: "g1-b", name: "B", productId: "g1-b-door" },
            staffId
          ),
        bom.isDeadlockError
      ),
    ]);
    const g1Count = await count(
      appPool,
      "SELECT COUNT(*) AS c FROM bom_lineages WHERE scope_key IN ('product:g1-a-door', 'product:g1-b-door')"
    );
    const g1Drafts = await count(
      appPool,
      `SELECT COUNT(*) AS c FROM bom_rule_sets
       WHERE lineage_id IN (SELECT id FROM bom_lineages WHERE scope_key IN ('product:g1-a-door', 'product:g1-b-door'))
         AND version = 1 AND rule_set_status = 'draft'`
    );
    assert(g1a.ruleSetId !== g1b.ruleSetId && g1Count === 2 && g1Drafts === 2, "distinct product creation collided");
    report.g1 = { lineages: g1Count, drafts: g1Drafts };

    const g2 = await Promise.allSettled([
      sessions.runRepeatableTransaction(
        (tx) =>
          bom.createDraftBomRuleSet(
            tx,
            { lineageCode: "g2-a", name: "A", productId: "g2-door" },
            staffId
          ),
        bom.isDeadlockError
      ),
      sessions.runRepeatableTransaction(
        (tx) =>
          bom.createDraftBomRuleSet(
            tx,
            { lineageCode: "g2-b", name: "B", productId: "g2-door" },
            staffId
          ),
        bom.isDeadlockError
      ),
    ]);
    const g2Ok = g2.filter((entry) => entry.status === "fulfilled");
    const g2Conflict = g2.filter(
      (entry) =>
        entry.status === "rejected" &&
        entry.reason instanceof bom.BomDomainError &&
        entry.reason.code === "CONFLICT"
    );
    const g2Lineages = await count(
      appPool,
      "SELECT COUNT(*) AS c FROM bom_lineages WHERE scope_key = 'product:g2-door'"
    );
    assert(g2Ok.length === 1 && g2Conflict.length === 1 && g2Lineages === 1, "same product creation duplicated a lineage");
    report.g2 = { succeeded: g2Ok.length, conflicts: g2Conflict.length, lineages: g2Lineages };

    const itemB = insertId(
      await appPool.query(
        `INSERT INTO inventory_items
           (code, name, category, unit, current_qty, reserved_qty, min_qty, max_qty, reorder_qty,
            unit_cost, supplier, location, created_at, updated_at)
         VALUES ('BOM-BIND-2', 'مادة', 'accessory', 'piece', 100, 0, 0, 0, 0, 0, '', '', ?, ?)`,
        [Date.now(), Date.now()]
      )
    );
    const deadlockLeft = await appPool.getConnection();
    const deadlockRight = await appPool.getConnection();
    let deadlockErrno = 0;
    let victimInsertGone = false;
    try {
      await deadlockLeft.beginTransaction();
      await deadlockLeft.query(
        `INSERT INTO bom_lineages
           (lineage_code, scope_kind, product_id, scope_key, created_by_staff_user_id, created_at)
         VALUES ('deadlock-victim', 'product', 'deadlock-door', 'product:deadlock-door', ?, ?)`,
        [staffId, Date.now()]
      );
      await deadlockLeft.query("SELECT id FROM inventory_items WHERE id = ? FOR UPDATE", [itemId]);
      await deadlockRight.beginTransaction();
      await deadlockRight.query("SELECT id FROM inventory_items WHERE id = ? FOR UPDATE", [itemB]);
      const leftWait = deadlockLeft.query("SELECT id FROM inventory_items WHERE id = ? FOR UPDATE", [itemB]);
      await delay(150);
      let rightError: unknown = null;
      try {
        await deadlockRight.query("SELECT id FROM inventory_items WHERE id = ? FOR UPDATE", [itemId]);
      } catch (error) {
        rightError = error;
      }
      const leftError = await leftWait.then(() => null, (error) => error);
      deadlockErrno = [leftError, rightError].map(errnoOf).find((errno) => errno === 1213) ?? 0;
      assert(deadlockErrno === 1213, "controlled transactions did not deadlock");
      if (errnoOf(leftError) === 1213) {
        await deadlockLeft.rollback();
        await deadlockRight.commit();
      } else {
        await deadlockRight.rollback();
        await deadlockLeft.commit();
      }
      victimInsertGone =
        (await count(appPool, "SELECT COUNT(*) AS c FROM bom_lineages WHERE lineage_code = 'deadlock-victim'")) ===
        (errnoOf(leftError) === 1213 ? 0 : 1);
      if (errnoOf(leftError) !== 1213) {
        await appPool.query("DELETE FROM bom_lineages WHERE lineage_code = 'deadlock-victim'");
      }
    } finally {
      await deadlockLeft.rollback().catch(() => undefined);
      await deadlockRight.rollback().catch(() => undefined);
      deadlockLeft.release();
      deadlockRight.release();
    }
    assert(victimInsertGone, "deadlock victim committed its lineage insert");

    let attemptsLeft = 0;
    let attemptsRight = 0;
    const leftTransactions = new Set<object>();
    const rightTransactions = new Set<object>();
    const lockItem = async (
      tx: { execute: (query: ReturnType<typeof sql>) => Promise<unknown> },
      id: number
    ) => {
      await tx.execute(sql`select id from inventory_items where id = ${id} for update`);
    };
    let leftHolding = false;
    let rightHolding = false;
    await Promise.all([
      sessions.runRepeatableTransaction(async (tx) => {
        attemptsLeft += 1;
        leftTransactions.add(tx);
        await tx.execute(sql`set session innodb_lock_wait_timeout = 3`);
        await lockItem(tx, itemId);
        leftHolding = true;
        const started = Date.now();
        while (!rightHolding) {
          if (Date.now() - started > 8000) throw new Error("right did not acquire its row");
          await delay(20);
        }
        await lockItem(tx, itemB);
      }, bom.isDeadlockError),
      sessions.runRepeatableTransaction(async (tx) => {
        attemptsRight += 1;
        rightTransactions.add(tx);
        await tx.execute(sql`set session innodb_lock_wait_timeout = 3`);
        await lockItem(tx, itemB);
        rightHolding = true;
        const started = Date.now();
        while (!leftHolding) {
          if (Date.now() - started > 8000) throw new Error("left did not acquire its row");
          await delay(20);
        }
        await lockItem(tx, itemId);
      }, bom.isDeadlockError),
    ]);
    assert(attemptsLeft + attemptsRight >= 3, `deadlock retry did not run (${attemptsLeft}, ${attemptsRight})`);
    assert(leftTransactions.size === attemptsLeft && rightTransactions.size === attemptsRight, "retry reused a transaction object");
    report.g3 = { deadlockErrno, attemptsLeft, attemptsRight, victimInsertGone };

    const captured = new Error("Deadlock found when trying to get lock; try restarting transaction") as Error & {
      errno: number;
      code: string;
    };
    captured.errno = 1213;
    captured.code = "ER_LOCK_DEADLOCK";
    let exhaustAttempts = 0;
    const exhaustCodes = ["exhaust-line-1", "exhaust-line-2"];
    let exhausted: unknown = null;
    try {
      await sessions.runRepeatableTransaction(async (tx) => {
        const code = exhaustCodes[exhaustAttempts] ?? `exhaust-line-${exhaustAttempts}`;
        exhaustAttempts += 1;
        await bom.createDraftBomRuleSet(
          tx,
          { lineageCode: code, name: code, productId: `exhaust-door-${exhaustAttempts}` },
          staffId
        );
        throw captured;
      }, bom.isDeadlockError);
    } catch (error) {
      exhausted = error;
    }
    const exhaustRows = await count(
      appPool,
      "SELECT COUNT(*) AS c FROM bom_lineages WHERE lineage_code IN ('exhaust-line-1', 'exhaust-line-2')"
    );
    assert(exhaustAttempts === 2 && exhausted === captured && exhaustRows === 0, "retry exhaustion left a draft lineage");
    report.g4 = { attempts: exhaustAttempts, lineages: exhaustRows };

    const g5Order = await insertOrder({
      canonical: "SD-G5-0001",
      productId: "t1-door",
      status: "admin_review",
      materialState: "not_started",
    });
    const g5Hold = await holdItem();
    let g5Errno = 0;
    try {
      await sessions.runRepeatableTransaction(async (tx) => {
        await tx.execute(sql`set session innodb_lock_wait_timeout = 1`);
        return lifecycle.applyCommercialCommand(tx, "approve", g5Order, staffId);
      }, bom.isDeadlockError);
    } catch (error) {
      g5Errno = errnoOf(error) ?? 0;
    } finally {
      await g5Hold.release();
      const resetters = [];
      for (let index = 0; index < 10; index += 1) {
        const conn = await appPool.getConnection();
        await conn.query("SET SESSION innodb_lock_wait_timeout = 50");
        await conn.query("SET SESSION transaction_isolation = 'READ-COMMITTED'");
        resetters.push(conn);
      }
      resetters.forEach((conn) => conn.release());
    }
    const [g5Rows] = await appPool.query(
      "SELECT commercial_status AS status, approved_bom_rule_set_id AS binding FROM door_orders WHERE id = ?",
      [g5Order]
    );
    const g5Row = (g5Rows as Array<{ status: string; binding: number | null }>)[0];
    assert(g5Errno === 1205 && g5Row?.status === "admin_review" && g5Row.binding == null, "lock wait committed an approval");
    report.g5 = { errno: g5Errno, status: g5Row?.status };

    const g6 = await publishProduct("g6-door", "g6-line", 1);
    const g6Next = await openNextVersion(g6.ruleSetId, 5);
    const g6Order = await insertOrder({
      canonical: "SD-G6-PUB",
      productId: "g6-door",
      status: "admin_review",
      materialState: "not_started",
    });
    const g6Hold = await holdItem();
    let g6Publish: Promise<unknown> = Promise.resolve();
    let g6Approve: Promise<unknown> = Promise.resolve();
    try {
      const publishTask = track(
        sessions.runRepeatableTransaction(
          (tx) => bom.publishBomRuleSet(tx, g6Next.ruleSetId, staffId),
          bom.isDeadlockError
        )
      );
      g6Publish = publishTask.tracked;
      await waitFor("G6 publish holds the lineage", async () => {
        if (publishTask.failure()) throw publishTask.failure();
        return publishTask.pending() && (await scopeHeld("product:g6-door"));
      });
      const approveTask = track(
        sessions.runRepeatableTransaction(
          (tx) => lifecycle.applyCommercialCommand(tx, "approve", g6Order, staffId),
          bom.isDeadlockError
        )
      );
      g6Approve = approveTask.tracked;
      await waitFor("G6 approval waits for publication", async () => {
        if (approveTask.failure()) throw approveTask.failure();
        return approveTask.pending() && publishTask.pending() && (await orderHeld(g6Order));
      });
      await g6Hold.release();
      await g6Publish;
      await g6Approve;
    } catch (error) {
      await g6Hold.release().catch(() => undefined);
      await Promise.allSettled([g6Publish, g6Approve]);
      throw error;
    }
    const [g6Rows] = await appPool.query(
      "SELECT approved_bom_rule_set_id AS binding FROM door_orders WHERE id = ?",
      [g6Order]
    );
    const g6Binding = Number((g6Rows as Array<{ binding: number }>)[0]?.binding);
    assert(g6Binding === g6Next.ruleSetId, `G6 publication-first bound ${g6Binding}`);

    const g6b = await publishProduct("g6b-door", "g6b-line", 1);
    const g6bNext = await openNextVersion(g6b.ruleSetId, 9);
    const g6bOrder = await insertOrder({
      canonical: "SD-G6-APP",
      productId: "g6b-door",
      status: "admin_review",
      materialState: "not_started",
    });
    const g6bHold = await holdItem();
    let g6bApprove: Promise<unknown> = Promise.resolve();
    let g6bPublish: Promise<unknown> = Promise.resolve();
    try {
      const approveTask = track(
        sessions.runRepeatableTransaction(
          (tx) => lifecycle.applyCommercialCommand(tx, "approve", g6bOrder, staffId),
          bom.isDeadlockError
        )
      );
      g6bApprove = approveTask.tracked;
      await waitFor("G6 approval holds version 1", async () => {
        if (approveTask.failure()) throw approveTask.failure();
        return approveTask.pending() && (await scopeHeld("product:g6b-door"));
      });
      const publishTask = track(
        sessions.runRepeatableTransaction(
          (tx) => bom.publishBomRuleSet(tx, g6bNext.ruleSetId, staffId),
          bom.isDeadlockError
        )
      );
      g6bPublish = publishTask.tracked;
      await waitFor("G6 publication waits for approval", async () => {
        if (publishTask.failure()) throw publishTask.failure();
        return publishTask.pending() && approveTask.pending();
      });
      await g6bHold.release();
      await g6bApprove;
      await g6bPublish;
    } catch (error) {
      await g6bHold.release().catch(() => undefined);
      await Promise.allSettled([g6bApprove, g6bPublish]);
      throw error;
    }
    const firstSnap = await sessions.runRepeatableTransaction(
      (tx) => bom.createOrderBomSnapshot(tx, g6bOrder, staffId),
      bom.isDeadlockError
    );
    const secondSnap = await sessions.runRepeatableTransaction(
      (tx) => bom.createOrderBomSnapshot(tx, g6bOrder, staffId),
      bom.isDeadlockError
    );
    assert(
      firstSnap.ruleSetId === g6b.ruleSetId &&
        firstSnap.ruleSetVersion === 1 &&
        secondSnap.created === false &&
        secondSnap.snapshotId === firstSnap.snapshotId,
      "G6 snapshot did not stay on the bound version"
    );
    const g6Wrong = await insertOrder({
      canonical: "SD-G6-SCOPE",
      productId: "g6-door",
      status: "approved",
      materialState: "pending_materials",
      binding: g6b.ruleSetId,
    });
    let scopeRejected = false;
    try {
      await sessions.runRepeatableTransaction(
        (tx) => bom.createOrderBomSnapshot(tx, g6Wrong, staffId),
        bom.isDeadlockError
      );
    } catch (error) {
      scopeRejected = error instanceof bom.BomDomainError && error.code === "CONFLICT";
    }
    assert(scopeRejected, "G6 accepted a binding from another product");
    report.g6 = {
      publicationFirst: g6Binding,
      approvalFirst: firstSnap.ruleSetId,
      snapshotReused: secondSnap.snapshotId,
      scopeRejected,
    };

    await observer.end();
    observer = null;
    report.isolation = isolation;
  } catch (error) {
    report.scenarioError = redact(
      error instanceof Error ? error.stack ?? error.message : String(error),
      endpointForRedaction
    );
    throw error;
  } finally {
    await observer?.end().catch(() => undefined);
    if (appPool) await appPool.end().catch(() => undefined);
    await admin.query(`DROP DATABASE IF EXISTS \`${FRESH_DATABASE}\``);
    await admin.query(`DROP DATABASE IF EXISTS \`${UPGRADE_DATABASE}\``);
    const after = {
      migrations: await count(admin, "SELECT COUNT(*) AS c FROM sindian_doors_staging.__drizzle_migrations"),
      latest: await count(
        admin,
        "SELECT created_at AS c FROM sindian_doors_staging.__drizzle_migrations ORDER BY created_at DESC LIMIT 1"
      ),
      orders: await count(admin, "SELECT COUNT(*) AS c FROM sindian_doors_staging.door_orders"),
      payments: await count(admin, "SELECT COUNT(*) AS c FROM sindian_doors_staging.order_payments"),
      bindingColumn: await count(
        admin,
        `SELECT COUNT(*) AS c FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = 'sindian_doors_staging' AND TABLE_NAME = 'door_orders'
           AND COLUMN_NAME = 'approved_bom_rule_set_id'`
      ),
      freshLeft: await count(
        admin,
        "SELECT COUNT(*) AS c FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?",
        [FRESH_DATABASE]
      ),
      upgradeLeft: await count(
        admin,
        "SELECT COUNT(*) AS c FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?",
        [UPGRADE_DATABASE]
      ),
    };
    await admin.end();
    report.after = after;
    const unchanged =
      after.migrations === before.migrations &&
      after.latest === before.latest &&
      after.orders === before.orders &&
      after.payments === before.payments &&
      after.bindingColumn === before.bindingColumn &&
      after.freshLeft === 0 &&
      after.upgradeLeft === 0;
    report.realUnchanged = unchanged;
    console.log(JSON.stringify(report, null, 2));
    if (!unchanged) throw new Error("real database changed or a disposable database remains");
  }
}

main().catch((error) => {
  console.error(redact(error instanceof Error ? error.stack ?? error.message : String(error), endpointForRedaction));
  process.exitCode = 1;
});
