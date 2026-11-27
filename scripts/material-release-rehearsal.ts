/**
 * Disposable MySQL rehearsal for Material Release.
 * Never migrates or writes sindian_doors.
 */
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import mysql from "mysql2/promise";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import { migrate } from "drizzle-orm/mysql2/migrator";

const REAL = "sindian_doors";
const NAME = "sindian_phase2b4c3c1_release";

function databaseName(url: string): string {
  const path = url.split("?")[0] ?? url;
  return decodeURIComponent(path.slice(path.lastIndexOf("/") + 1));
}

function swapDatabase(url: string, name: string): string {
  const queryAt = url.indexOf("?");
  const base = queryAt === -1 ? url : url.slice(0, queryAt);
  const query = queryAt === -1 ? "" : url.slice(queryAt);
  return `${base.slice(0, base.lastIndexOf("/") + 1)}${name}${query}`;
}

function loadDatabaseUrl(): string {
  const env = readFileSync(new URL("../.env", import.meta.url), "utf8");
  const line = env.split(/\r?\n/).find((entry) => entry.startsWith("DATABASE_URL="));
  if (!line) throw new Error("DATABASE_URL missing");
  return line.slice("DATABASE_URL=".length).trim().replace("@localhost:", "@127.0.0.1:");
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function insertId(result: unknown): number {
  const header = Array.isArray(result) ? result[0] : result;
  const id = Number((header as { insertId?: number } | undefined)?.insertId);
  assert(Number.isInteger(id) && id > 0, "insert id missing");
  return id;
}

async function count(conn: mysql.Connection | mysql.Pool, query: string): Promise<number> {
  const [rows] = await conn.query(query);
  return Number((rows as Array<{ c: number | string }>)[0]?.c);
}

async function realSnapshot(conn: mysql.Connection) {
  return {
    migrations: await count(conn, "SELECT COUNT(*) AS c FROM sindian_doors.__drizzle_migrations"),
    orders: await count(conn, "SELECT COUNT(*) AS c FROM sindian_doors.door_orders"),
    items: await count(conn, "SELECT COUNT(*) AS c FROM sindian_doors.inventory_items"),
    txs: await count(conn, "SELECT COUNT(*) AS c FROM sindian_doors.inventory_transactions"),
    staff: await count(conn, "SELECT COUNT(*) AS c FROM sindian_doors.staff_users"),
    currentQty: await count(conn, "SELECT COALESCE(SUM(current_qty),0) AS c FROM sindian_doors.inventory_items"),
    reservedQty: await count(conn, "SELECT COALESCE(SUM(reserved_qty),0) AS c FROM sindian_doors.inventory_items"),
    lines: await count(conn, "SELECT COUNT(*) AS c FROM sindian_doors.reservation_lines"),
    captures: await count(conn, "SELECT COUNT(*) AS c FROM sindian_doors.door_orders WHERE reservation_advance_policy_id IS NOT NULL"),
    releases: await count(conn, "SELECT COUNT(*) AS c FROM information_schema.tables WHERE table_schema = 'sindian_doors' AND table_name = 'material_releases'"),
  };
}

async function main(): Promise<void> {
  const containers = execSync(
    "docker ps -a --filter name=sindian-mysql --filter name=hasaad-mysql --format \"{{.Names}} {{.Status}}\"",
    { encoding: "utf8" }
  );
  assert(containers.includes("sindian-mysql Up"), "sindian-mysql is not running");
  assert(!/hasaad-mysql Up/.test(containers), "hasaad-mysql must stay stopped");

  const realUrl = loadDatabaseUrl();
  assert(databaseName(realUrl) === REAL, "refusing non-local database");
  const rehearsalUrl = swapDatabase(realUrl, NAME);
  assert(databaseName(rehearsalUrl) === NAME, "rehearsal database name mismatch");
  const admin = await mysql.createConnection(realUrl);
  const before = await realSnapshot(admin);
  await admin.query(`DROP DATABASE IF EXISTS \`${NAME}\``);
  await admin.query(`CREATE DATABASE \`${NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  const report: Record<string, unknown> = { before };

  let appPool: mysql.Pool | null = null;
  let migPool: mysql.Pool | null = null;
  try {
    migPool = mysql.createPool(rehearsalUrl);
    await migrate(drizzle(migPool), { migrationsFolder: "drizzle/migrations" });
    const probe = await migPool.getConnection();
    const first = await count(probe, "SELECT COUNT(*) AS c FROM __drizzle_migrations");
    await migrate(drizzle(migPool), { migrationsFolder: "drizzle/migrations" });
    const second = await count(probe, "SELECT COUNT(*) AS c FROM __drizzle_migrations");
    probe.release();
    await migPool.end();
    migPool = null;
    assert(first === 9 && second === 9, `migrate counts ${first}/${second}`);
    report.migrate = { first, second };

    process.env.DATABASE_URL = rehearsalUrl;
    const dbMod = await import("../server/db.ts");
    const reservation = await import("../server/reservation.ts");
    const releaseMod = await import("../server/material-release.ts");
    const advance = await import("../server/advance-payment.ts");
    const lifecycle = await import("../server/commercial-order-lifecycle.ts");
    const sessions = await import("../server/staff-sessions.ts");
    const routers = await import("../server/routers.ts");
    const { pool, db } = dbMod;
    appPool = pool;
    const { TRPCError } = await import("@trpc/server");

    async function exec(query: string, params: unknown[] = []) {
      const [result] = await pool.query(query, params);
      return result;
    }
    async function one<T>(query: string, params: unknown[] = []): Promise<T> {
      return ((await exec(query, params)) as T[])[0] as T;
    }
    const now = Date.now();
    const staffId = insertId(await exec(
      `INSERT INTO staff_users (name, login_name, password_hash, is_active, created_at, updated_at)
       VALUES ('صرف', 'release-staff', 'x', 1, ?, ?)`,
      [now, now]
    ));
    await exec(`INSERT INTO staff_user_roles (user_id, role) VALUES (?, 'stock_manager'), (?, 'admin')`, [staffId, staffId]);
    const staffSession = await sessions.createStaffSession(staffId);
    const caller = routers.appRouter.createCaller({ staffToken: staffSession.rawToken });
    const actor = { userId: staffId, name: "صرف" };
    await exec(
      `INSERT INTO advance_policies (required_advance_bps, published_by_staff_user_id, published_at, is_current)
       VALUES (5000, ?, ?, 1)`,
      [staffId, now]
    );

    let lineSeed = 1;
    async function seed(options: {
      code: string;
      current: number;
      required: number[];
      orders: Array<{ canonical: string; priorityAt: number; paid?: boolean; unit?: string }>;
    }) {
      const itemId = insertId(await exec(
        `INSERT INTO inventory_items
           (code, name, category, unit, current_qty, reserved_qty, min_qty, max_qty, reorder_qty, unit_cost, supplier, location, created_at, updated_at)
         VALUES (?, 'مادة', 'accessory', 'piece', ?, 0, 0, 0, 0, 0, '', '', ?, ?)`,
        [options.code, options.current, now, now]
      ));
      const orders = [];
      for (const order of options.orders) {
        const orderId = insertId(await exec(
          `INSERT INTO door_orders
             (customer_name, customer_phone, product_id, product_name, selections, sub_selections,
              base_price, total_price, status, payment_status_order, canonical_number, commercial_status,
              material_state, accepted_total_minor, priority_at, created_at, updated_at)
           VALUES ('بروفة', '050', 'p', 'p', '{}', '{}', 0, 0, 'new', 'unpaid', ?, 'approved',
                   'pending_materials', 100000, ?, ?, ?)`,
          [order.canonical, order.priorityAt, now, now]
        ));
        if (order.paid !== false) {
          await exec(
            `INSERT INTO order_payments (door_order_id, amount_minor, recorded_by_staff_user_id, received_at, created_at)
             VALUES (?, 100000, ?, ?, ?)`,
            [orderId, staffId, now, now]
          );
        }
        const lineageId = insertId(await exec(
          `INSERT INTO bom_lineages (lineage_code, scope_kind, product_id, scope_key, created_by_staff_user_id, created_at)
           VALUES (?, 'product', ?, ?, ?, ?)`,
          [`lin-${order.canonical}`, order.canonical, `product:${order.canonical}`, staffId, now]
        ));
        const setId = insertId(await exec(
          `INSERT INTO bom_rule_sets (lineage_id, name, version, rule_set_status, created_by_staff_user_id, created_at, updated_at)
           VALUES (?, 'set', 1, 'published', ?, ?, ?)`,
          [lineageId, staffId, now, now]
        ));
        const snapshotId = insertId(await exec(
          `INSERT INTO bom_snapshots
             (door_order_id, canonical_number, rule_set_id, lineage_code, rule_set_version, created_by_staff_user_id, created_at)
           VALUES (?, ?, ?, ?, 1, ?, ?)`,
          [orderId, order.canonical, setId, `lin-${order.canonical}`, staffId, now]
        ));
        const lineIds: number[] = [];
        for (let index = 0; index < options.required.length; index += 1) {
          const ruleId = insertId(await exec(
            `INSERT INTO bom_rules
               (rule_set_id, inventory_item_id, sort_order, enabled, rule_kind, quantity, waste_numerator, waste_denominator, expected_unit, created_at)
             VALUES (?, ?, ?, 1, 'fixed_per_order', 1, 0, 1, 'piece', ?)`,
            [setId, itemId, lineSeed, now]
          ));
          lineSeed += 1;
          lineIds.push(insertId(await exec(
            `INSERT INTO bom_snapshot_lines
               (snapshot_id, line_number, rule_id, inventory_item_id, required_qty, unit, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [snapshotId, index + 1, ruleId, itemId, options.required[index], order.unit ?? "piece", now]
          )));
        }
        await exec(
          `INSERT INTO audit_events
             (event_type, entity_type, entity_id, canonical_number, actor_staff_user_id, occurred_at, after_json)
           VALUES ('order.bom_snapshot.created', 'door_order', ?, ?, ?, ?, ?)`,
          [orderId, order.canonical, staffId, now, JSON.stringify({ snapshotId })]
        );
        orders.push({ id: orderId, lineIds, snapshotId });
      }
      return { itemId, orders };
    }

    async function codeOf(promise: Promise<unknown>): Promise<string> {
      try {
        await promise;
        return "OK";
      } catch (error) {
        const value = error as { code?: string };
        return value instanceof TRPCError ? value.code : value.code ?? "OTHER";
      }
    }

    const seen: number[] = [];
    const originalGet = pool.getConnection.bind(pool);
    pool.getConnection = async () => {
      const conn = await originalGet();
      const originalQuery = conn.query.bind(conn);
      conn.query = (async (text: unknown, params?: unknown) => {
        const sqlText = typeof text === "string" ? text : String((text as { sql?: string } | null)?.sql ?? "");
        const result = await originalQuery(text as never, params as never);
        if (sqlText.includes("GET_LOCK") || sqlText.includes("RELEASE_LOCK")) {
          const [rows] = await originalQuery("SELECT CONNECTION_ID() AS id");
          seen.push(Number((rows as Array<{ id: number }>)[0]?.id));
        }
        return result;
      }) as typeof conn.query;
      return conn;
    };
    const txId = await reservation.withReservationAllocator(async (connDb) =>
      connDb.transaction(async (tx) => {
        const rows = await tx.execute(sql`SELECT CONNECTION_ID() AS connectionId`);
        const queue: unknown[] = [rows];
        const visited = new Set<unknown>();
        while (queue.length > 0) {
          const current = queue.shift();
          if (!current || typeof current !== "object" || visited.has(current)) continue;
          visited.add(current);
          if (Array.isArray(current)) {
            queue.push(...current);
            continue;
          }
          for (const [key, value] of Object.entries(current as Record<string, unknown>)) {
            if (key.toLowerCase().includes("connection")) {
              const id = Number(value);
              if (id > 0) return id;
            }
            if (value && typeof value === "object") queue.push(value);
          }
        }
        throw new Error("connection id missing");
      })
    );
    pool.getConnection = originalGet;
    assert(seen.length >= 2 && seen.every((id) => id === txId), "allocator connection mismatch");
    report.connection = { lock: seen[0], transaction: txId, release: seen.at(-1) };

    const happy = await seed({
      code: "HAPPY",
      current: 10,
      required: [4],
      orders: [{ canonical: "SD-M-HAPPY", priorityAt: 1000 }],
    });
    await reservation.reserveOrder(staffId, happy.orders[0]!.id, now);
    const released = await releaseMod.releaseMaterials(actor, happy.orders[0]!.id, "happy-key-1", now);
    const happyRow = await one<{ current: number; reserved: number; status: string; qty: number; state: string; commercial: string; releases: number; issues: number; lines: number; txs: number; audits: number }>(
      `SELECT i.current_qty AS current, i.reserved_qty AS reserved,
              r.reservation_line_status AS status, r.reserved_qty AS qty,
              o.material_state AS state, o.commercial_status AS commercial,
              (SELECT COUNT(*) FROM material_releases WHERE door_order_id = o.id) AS releases,
              (SELECT COUNT(*) FROM material_issues mi JOIN material_releases mr ON mr.id = mi.material_release_id WHERE mr.door_order_id = o.id) AS issues,
              (SELECT COUNT(*) FROM material_issue_lines) AS \`lines\`,
              (SELECT COUNT(*) FROM inventory_transactions WHERE item_id = i.id AND type = 'consume') AS txs,
              (SELECT COUNT(*) FROM audit_events WHERE entity_id = o.id AND event_type = 'order.material_release.completed') AS audits
       FROM inventory_items i
       JOIN reservation_lines r ON r.inventory_item_id = i.id
       JOIN door_orders o ON o.id = r.door_order_id
       WHERE o.id = ?`,
      [happy.orders[0]!.id]
    );
    assert(released.applied && released.materialState === "released", "happy release");
    assert(Number(happyRow.current) === 6 && Number(happyRow.reserved) === 0, "happy inventory");
    assert(happyRow.status === "consumed" && Number(happyRow.qty) === 4, "consumed history");
    assert(happyRow.state === "released" && happyRow.commercial === "approved", "happy state");
    assert(Number(happyRow.releases) === 1 && Number(happyRow.issues) === 1 && Number(happyRow.lines) === 1, "happy documents");
    assert(Number(happyRow.txs) === 1 && Number(happyRow.audits) === 1, "happy audit");
    report.happy = { id: released.materialReleaseId, current: happyRow.current, reserved: happyRow.reserved };

    const shared = await seed({
      code: "SHARE",
      current: 20,
      required: [8],
      orders: [
        { canonical: "SD-M-TARGET", priorityAt: 100 },
        { canonical: "SD-M-OTHER", priorityAt: 200 },
      ],
    });
    await exec(`UPDATE bom_snapshot_lines SET required_qty = 6 WHERE id = ?`, [shared.orders[1]!.lineIds[0]]);
    await reservation.reserveOrder(staffId, shared.orders[0]!.id, now);
    await reservation.reserveOrder(staffId, shared.orders[1]!.id, now);
    await releaseMod.releaseMaterials(actor, shared.orders[0]!.id, "share-key-1", now);
    const shareRow = await one<{ current: number; reserved: number; other: number; otherState: string }>(
      `SELECT i.current_qty AS current, i.reserved_qty AS reserved,
              (SELECT reserved_qty FROM reservation_lines WHERE door_order_id = ?) AS other,
              (SELECT material_state FROM door_orders WHERE id = ?) AS otherState
       FROM inventory_items i WHERE i.id = ?`,
      [shared.orders[1]!.id, shared.orders[1]!.id, shared.itemId]
    );
    assert(Number(shareRow.current) === 12 && Number(shareRow.reserved) === 6, "shared inventory");
    assert(Number(shareRow.other) === 6 && shareRow.otherState === "fully_reserved", "other order untouched");
    report.shared = shareRow;

    const multi = await seed({
      code: "MULTI",
      current: 10,
      required: [3, 3],
      orders: [{ canonical: "SD-M-MULTI", priorityAt: 100 }],
    });
    await reservation.reserveOrder(staffId, multi.orders[0]!.id, now);
    const multiRelease = await releaseMod.releaseMaterials(actor, multi.orders[0]!.id, "multi-key-1", now);
    const multiRow = await one<{ current: number; reserved: number; txs: number; lines: number }>(
      `SELECT current_qty AS current, reserved_qty AS reserved,
              (SELECT COUNT(*) FROM inventory_transactions WHERE item_id = inventory_items.id AND note LIKE 'material-release:%') AS txs,
              (SELECT COUNT(*) FROM material_issue_lines mil JOIN material_issues mi ON mi.id = mil.material_issue_id WHERE mi.material_release_id = ?) AS \`lines\`
       FROM inventory_items WHERE id = ?`,
      [multiRelease.materialReleaseId, multi.itemId]
    );
    assert(multiRelease.lines.length === 2, "two issue lines");
    assert(new Set(multiRelease.lines.map((line) => line.inventoryTransactionId)).size === 2, "two transactions");
    assert(Number(multiRow.current) === 4 && Number(multiRow.reserved) === 0, "aggregate decrement");
    assert(Number(multiRow.txs) === 2 && Number(multiRow.lines) === 2, "traceability");
    report.multi = { current: multiRow.current, reserved: multiRow.reserved };

    const partial = await seed({
      code: "PART",
      current: 3,
      required: [8],
      orders: [{ canonical: "SD-M-PART", priorityAt: 100 }],
    });
    await reservation.reserveOrder(staffId, partial.orders[0]!.id, now);
    const partialCode = await codeOf(releaseMod.releaseMaterials(actor, partial.orders[0]!.id, "part-key-1", now));
    const partialRow = await one<{ releases: number; current: number }>(
      `SELECT (SELECT COUNT(*) FROM material_releases WHERE door_order_id = ?) AS releases, current_qty AS current
       FROM inventory_items WHERE id = ?`,
      [partial.orders[0]!.id, partial.itemId]
    );
    assert(partialCode === "CONFLICT" && Number(partialRow.releases) === 0 && Number(partialRow.current) === 3, "partial rejected");
    report.partial = partialCode;

    const policyCase = await seed({
      code: "POL",
      current: 5,
      required: [4],
      orders: [{ canonical: "SD-M-POL", priorityAt: 100 }],
    });
    await reservation.reserveOrder(staffId, policyCase.orders[0]!.id, now);
    const captured = await one<{ policyId: number }>(
      `SELECT reservation_advance_policy_id AS policyId FROM door_orders WHERE id = ?`,
      [policyCase.orders[0]!.id]
    );
    await advance.publishAdvancePolicy(staffId, 10000, now + 5);
    const policyRelease = await releaseMod.releaseMaterials(actor, policyCase.orders[0]!.id, "policy-key-1", now);
    assert(policyRelease.advancePolicyId === Number(captured.policyId), "release used current policy");
    report.policy = { captured: captured.policyId, used: policyRelease.advancePolicyId };

    const idem = await seed({
      code: "IDEM",
      current: 9,
      required: [4],
      orders: [{ canonical: "SD-M-IDEM", priorityAt: 100 }, { canonical: "SD-M-IDEM2", priorityAt: 300 }],
    });
    await reservation.reserveOrder(staffId, idem.orders[0]!.id, now);
    await reservation.reserveOrder(staffId, idem.orders[1]!.id, now);
    const firstRelease = await releaseMod.releaseMaterials(actor, idem.orders[0]!.id, "idem-key-same", now);
    const secondRelease = await releaseMod.releaseMaterials(actor, idem.orders[0]!.id, "idem-key-same", now + 1);
    const idemRow = await one<{ releases: number; txs: number; audits: number; current: number }>(
      `SELECT (SELECT COUNT(*) FROM material_releases WHERE door_order_id = ?) AS releases,
              (SELECT COUNT(*) FROM inventory_transactions WHERE item_id = i.id AND type = 'consume') AS txs,
              (SELECT COUNT(*) FROM audit_events WHERE entity_id = ? AND event_type = 'order.material_release.completed') AS audits,
              i.current_qty AS current
       FROM inventory_items i WHERE i.id = ?`,
      [idem.orders[0]!.id, idem.orders[0]!.id, idem.itemId]
    );
    assert(secondRelease.applied === false && secondRelease.materialReleaseId === firstRelease.materialReleaseId, "idempotent id");
    assert(Number(idemRow.releases) === 1 && Number(idemRow.txs) === 1 && Number(idemRow.audits) === 1, "idempotent writes");
    const otherKey = await codeOf(releaseMod.releaseMaterials(actor, idem.orders[0]!.id, "idem-key-other", now));
    const crossKey = await codeOf(releaseMod.releaseMaterials(actor, idem.orders[1]!.id, "idem-key-same", now));
    assert(otherKey === "CONFLICT" && crossKey === "CONFLICT", "idempotency conflicts");
    assert(Number(idemRow.current) === 5, "no second physical issue");
    report.idempotency = { same: secondRelease.materialReleaseId, otherKey, crossKey };

    const race = await seed({
      code: "RACE",
      current: 8,
      required: [4],
      orders: [{ canonical: "SD-M-RACE", priorityAt: 100 }],
    });
    await reservation.reserveOrder(staffId, race.orders[0]!.id, now);
    await Promise.all([
      releaseMod.releaseMaterials(actor, race.orders[0]!.id, "race-key-1", now),
      releaseMod.releaseMaterials(actor, race.orders[0]!.id, "race-key-1", now),
    ]);
    const raceRow = await one<{ releases: number; txs: number }>(
      `SELECT (SELECT COUNT(*) FROM material_releases WHERE door_order_id = ?) AS releases,
              (SELECT COUNT(*) FROM inventory_transactions WHERE item_id = ?) AS txs`,
      [race.orders[0]!.id, race.itemId]
    );
    assert(Number(raceRow.releases) === 1 && Number(raceRow.txs) === 1, "concurrent release duplicated");
    report.concurrent = raceRow;

    const stock = await seed({
      code: "STK",
      current: 10,
      required: [8],
      orders: [{ canonical: "SD-M-STK", priorityAt: 100 }],
    });
    await reservation.reserveOrder(staffId, stock.orders[0]!.id, now);
    await Promise.allSettled([
      releaseMod.releaseMaterials(actor, stock.orders[0]!.id, "stock-key-1", now),
      caller.inventory.bulkAdjustForStocktaking({
        sessionRef: "ST-REL",
        date: "2026-10-23",
        adjustments: [{ itemId: stock.itemId, actualQty: 3 }],
      }),
    ]);
    const stockRow = await one<{ current: number; reserved: number; releases: number; active: number; state: string }>(
      `SELECT i.current_qty AS current, i.reserved_qty AS reserved,
              (SELECT COUNT(*) FROM material_releases WHERE door_order_id = ?) AS releases,
              (SELECT COUNT(*) FROM reservation_lines WHERE door_order_id = ? AND reservation_line_status = 'active') AS active,
              (SELECT material_state FROM door_orders WHERE id = ?) AS state
       FROM inventory_items i WHERE i.id = ?`,
      [stock.orders[0]!.id, stock.orders[0]!.id, stock.orders[0]!.id, stock.itemId]
    );
    assert(Number(stockRow.reserved) <= Number(stockRow.current), "stocktake race cache");
    if (Number(stockRow.releases) === 1) {
      assert(Number(stockRow.active) === 0 && stockRow.state === "released", "release won but reservations stayed active");
    } else {
      assert(stockRow.state !== "released", "stocktake left a released order without a release");
    }
    report.stocktake = stockRow;

    const consume = await seed({
      code: "CON",
      current: 10,
      required: [8],
      orders: [{ canonical: "SD-M-CON", priorityAt: 100 }],
    });
    await reservation.reserveOrder(staffId, consume.orders[0]!.id, now);
    await Promise.allSettled([
      releaseMod.releaseMaterials(actor, consume.orders[0]!.id, "consume-key-1", now),
      caller.inventory.addTransaction({ itemId: consume.itemId, type: "consume", quantity: 5, date: "2026-10-23" }),
    ]);
    const consumeRow = await one<{ current: number; reserved: number; consumeTx: number }>(
      `SELECT current_qty AS current, reserved_qty AS reserved,
              (SELECT COUNT(*) FROM inventory_transactions t WHERE t.item_id = inventory_items.id AND t.type = 'consume' AND t.reference = '') AS consumeTx
       FROM inventory_items WHERE id = ?`,
      [consume.itemId]
    );
    assert(Number(consumeRow.current) === 2 && Number(consumeRow.reserved) === 0, "consume broke the reserved units");
    assert(Number(consumeRow.consumeTx) === 0, "ordinary consume was posted");
    report.consume = consumeRow;

    const later = await codeOf(reservation.reserveOrder(staffId, happy.orders[0]!.id, now));
    assert(later === "CONFLICT", "reserve after release succeeded");
    const cancelCode = await codeOf(
      db.transaction((tx) => lifecycle.applyCommercialCommand(tx, "cancel", happy.orders[0]!.id, staffId, now, undefined, { reason: "rehearsal cancel reason" }))
    );
    const cancelState = await one<{ commercial: string; state: string }>(
      `SELECT commercial_status AS commercial, material_state AS state FROM door_orders WHERE id = ?`,
      [happy.orders[0]!.id]
    );
    assert(cancelCode === "CONFLICT" && cancelState.commercial === "approved" && cancelState.state === "released", "cancel after release");
    report.cancel = cancelCode;

    const corrupt = await seed({
      code: "BADCACHE",
      current: 8,
      required: [4],
      orders: [{ canonical: "SD-M-CACHE", priorityAt: 100 }],
    });
    await reservation.reserveOrder(staffId, corrupt.orders[0]!.id, now);
    const beforeCurrent = await one<{ current: number }>(`SELECT current_qty AS current FROM inventory_items WHERE id = ?`, [corrupt.itemId]);
    await exec(`UPDATE inventory_items SET reserved_qty = reserved_qty - 1 WHERE id = ?`, [corrupt.itemId]);
    const cacheCode = await codeOf(releaseMod.releaseMaterials(actor, corrupt.orders[0]!.id, "cache-key-1", now));
    const cacheAfter = await one<{ current: number; releases: number }>(
      `SELECT current_qty AS current, (SELECT COUNT(*) FROM material_releases WHERE door_order_id = ?) AS releases
       FROM inventory_items WHERE id = ?`,
      [corrupt.orders[0]!.id, corrupt.itemId]
    );
    assert(cacheCode === "CONFLICT" && Number(cacheAfter.releases) === 0 && Number(cacheAfter.current) === Number(beforeCurrent.current), "cache mismatch issued");
    report.cache = cacheCode;

    const unit = await seed({
      code: "UNIT",
      current: 8,
      required: [4],
      orders: [{ canonical: "SD-M-UNIT", priorityAt: 100 }],
    });
    await reservation.reserveOrder(staffId, unit.orders[0]!.id, now);
    await exec(`UPDATE bom_snapshot_lines SET unit = 'box' WHERE id = ?`, [unit.orders[0]!.lineIds[0]]);
    const unitCode = await codeOf(releaseMod.releaseMaterials(actor, unit.orders[0]!.id, "unit-key-1", now));
    const unitRow = await one<{ releases: number; status: string }>(
      `SELECT (SELECT COUNT(*) FROM material_releases WHERE door_order_id = ?) AS releases,
              reservation_line_status AS status
       FROM reservation_lines WHERE door_order_id = ?`,
      [unit.orders[0]!.id, unit.orders[0]!.id]
    );
    assert(unitCode === "CONFLICT" && Number(unitRow.releases) === 0 && unitRow.status === "active", "unit corruption issued");
    report.unit = unitCode;

    async function expectRollback(label: string, triggerSql: string, orderId: number, itemId: number) {
      const beforeRow = await one<{ current: number; reserved: number; state: string }>(
        `SELECT i.current_qty AS current, i.reserved_qty AS reserved, o.material_state AS state
         FROM inventory_items i JOIN door_orders o ON o.id = ?
         WHERE i.id = ?`,
        [orderId, itemId]
      );
      await exec(triggerSql);
      const failure = await codeOf(releaseMod.releaseMaterials(actor, orderId, `${label}-rollback-key`, now));
      await exec(`DROP TRIGGER IF EXISTS rehearsal_${label}`);
      const afterRow = await one<{ current: number; reserved: number; state: string; releases: number; txs: number }>(
        `SELECT i.current_qty AS current, i.reserved_qty AS reserved, o.material_state AS state,
                (SELECT COUNT(*) FROM material_releases WHERE door_order_id = o.id) AS releases,
                (SELECT COUNT(*) FROM inventory_transactions WHERE item_id = i.id AND note LIKE 'material-release:%') AS txs
         FROM inventory_items i JOIN door_orders o ON o.id = ?
         WHERE i.id = ?`,
        [orderId, itemId]
      );
      assert(failure === "CONFLICT", `${label} did not conflict (${failure})`);
      assert(Number(afterRow.current) === Number(beforeRow.current) && Number(afterRow.reserved) === Number(beforeRow.reserved), `${label} changed inventory`);
      assert(afterRow.state === "fully_reserved" && Number(afterRow.releases) === 0 && Number(afterRow.txs) === 0, `${label} left a partial release`);
    }

    const auditFail = await seed({
      code: "AUD",
      current: 8,
      required: [4],
      orders: [{ canonical: "SD-M-AUD", priorityAt: 100 }],
    });
    await reservation.reserveOrder(staffId, auditFail.orders[0]!.id, now);
    await expectRollback(
      "audit",
      `CREATE TRIGGER rehearsal_audit BEFORE INSERT ON audit_events FOR EACH ROW
       BEGIN
         IF NEW.event_type = 'order.material_release.completed' THEN
           SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'forced audit failure';
         END IF;
       END`,
      auditFail.orders[0]!.id,
      auditFail.itemId
    );
    const txFail = await seed({
      code: "TXF",
      current: 8,
      required: [4],
      orders: [{ canonical: "SD-M-TXF", priorityAt: 100 }],
    });
    await reservation.reserveOrder(staffId, txFail.orders[0]!.id, now);
    await expectRollback(
      "tx",
      `CREATE TRIGGER rehearsal_tx BEFORE INSERT ON inventory_transactions FOR EACH ROW
       BEGIN
         SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'forced transaction failure';
       END`,
      txFail.orders[0]!.id,
      txFail.itemId
    );
    report.rollback = { audit: true, transaction: true };

    const otherPolicy = await one<{ policyId: number; state: string }>(
      `SELECT reservation_advance_policy_id AS policyId, material_state AS state FROM door_orders WHERE id = ?`,
      [shared.orders[1]!.id]
    );
    assert(otherPolicy.state === "fully_reserved" && otherPolicy.policyId != null, "other order changed");
    report.other = otherPolicy;
  } finally {
    await migPool?.end().catch(() => undefined);
    await appPool?.end().catch(() => undefined);
    await admin.query(`DROP DATABASE IF EXISTS \`${NAME}\``);
    const [left] = await admin.query(
      "SELECT COUNT(*) AS c FROM information_schema.schemata WHERE schema_name = ?",
      [NAME]
    );
    const after = await realSnapshot(admin);
    await admin.end();
    report.after = after;
    report.dropped = Number((left as Array<{ c: number }>)[0]?.c) === 0;
    report.realUnchanged = JSON.stringify(before) === JSON.stringify(after);
    console.log(JSON.stringify(report, null, 2));
    if (!report.dropped || !report.realUnchanged) throw new Error("disposable database remains or real data changed");
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : error);
  process.exitCode = 1;
});
