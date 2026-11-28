/**
 * Disposable MySQL rehearsal for reservation phase 2B-4C-3B-2.
 * Runs only on the local staging server inside sindian_rh_reservation (see rehearsal-target.ts).
 * Reads sindian_doors_staging for a before/after snapshot and never writes it.
 */
import { readFileSync, writeFileSync } from "node:fs";
import mysql from "mysql2/promise";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import { migrate } from "drizzle-orm/mysql2/migrator";
import {
  disposableUrl,
  localRehearsalEndpoint,
  redact,
  serverUrl,
  type RehearsalEndpoint,
} from "./rehearsal-target.ts";

const REHEARSAL_DATABASE = "sindian_rh_reservation";
let endpointForRedaction: RehearsalEndpoint | null = null;

function journalCount(): number {
  return (JSON.parse(readFileSync("drizzle/migrations/meta/_journal.json", "utf8")) as { entries: unknown[] }).entries
    .length;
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

async function count(conn: mysql.Connection, query: string): Promise<number> {
  const [rows] = await conn.query(query);
  return Number((rows as Array<{ c: number }>)[0]?.c);
}

async function main(): Promise<void> {
  const endpoint = localRehearsalEndpoint();
  endpointForRedaction = endpoint;
  const rehearsalUrl = disposableUrl(endpoint, REHEARSAL_DATABASE);

  const admin = await mysql.createConnection(serverUrl(endpoint));
  const before = {
    migrations: await count(admin, "SELECT COUNT(*) AS c FROM sindian_doors_staging.__drizzle_migrations"),
    orders: await count(admin, "SELECT COUNT(*) AS c FROM sindian_doors_staging.door_orders"),
    items: await count(admin, "SELECT COUNT(*) AS c FROM sindian_doors_staging.inventory_items"),
    reservationTables: await count(
      admin,
      "SELECT COUNT(*) AS c FROM information_schema.tables WHERE table_schema = 'sindian_doors_staging' AND table_name = 'reservation_lines'"
    ),
  };
  await admin.query(`DROP DATABASE IF EXISTS \`${REHEARSAL_DATABASE}\``);
  await admin.query(
    `CREATE DATABASE \`${REHEARSAL_DATABASE}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
  );

  const report: Record<string, unknown> = { before };
  let appPool: mysql.Pool | null = null;
  try {
    process.env.DATABASE_URL = rehearsalUrl;
    const migPool = mysql.createPool(rehearsalUrl);
    const migDb = drizzle(migPool);
    await migrate(migDb, { migrationsFolder: "drizzle/migrations" });
    const probe = await migPool.getConnection();
    const first = await count(probe, "SELECT COUNT(*) AS c FROM __drizzle_migrations");
    await migrate(migDb, { migrationsFolder: "drizzle/migrations" });
    const second = await count(probe, "SELECT COUNT(*) AS c FROM __drizzle_migrations");
    const secondConn = probe;
    const [fkRows] = await secondConn.query(
      `SELECT DELETE_RULE AS deleteRule
       FROM information_schema.REFERENTIAL_CONSTRAINTS
       WHERE CONSTRAINT_SCHEMA = ? AND CONSTRAINT_NAME = ?`,
      [REHEARSAL_DATABASE, "door_orders_reservation_advance_policy_id_advance_policies_id_fk"]
    );
    probe.release();
    await migPool.end();
    assert(first === second, `migrate twice changed count ${first} -> ${second}`);
    assert(first === journalCount(), `expected ${journalCount()} migrations, got ${first}`);
    assert((fkRows as Array<{ deleteRule: string }>)[0]?.deleteRule === "RESTRICT", "policy fk missing");
    report.migrate = { first, second, fk: "RESTRICT" };

    const dbMod = await import("../server/db.ts");
    const reservation = await import("../server/reservation.ts");
    const lifecycle = await import("../server/commercial-order-lifecycle.ts");
    const sessions = await import("../server/staff-sessions.ts");
    const adminSessions = await import("../server/admin-sessions.ts");
    const routers = await import("../server/routers.ts");
    const { pool, db } = dbMod;
    appPool = pool;
    const { TRPCError } = await import("@trpc/server");

    async function exec(query: string, params: unknown[] = []): Promise<unknown> {
      const [result] = await pool.query(query, params);
      return result;
    }
    async function one<T>(query: string, params: unknown[] = []): Promise<T> {
      const rows = (await exec(query, params)) as T[];
      return rows[0] as T;
    }

    const now = Date.now();
    const staffId = insertId(
      await exec(
        `INSERT INTO staff_users (name, login_name, password_hash, is_active, created_at, updated_at)
         VALUES ('موظف بروفة', 'rehearsal-staff', 'x', 1, ?, ?)`,
        [now, now]
      )
    );
    await exec(
      `INSERT INTO staff_user_roles (user_id, role) VALUES (?, 'stock_manager'), (?, 'admin')`,
      [staffId, staffId]
    );
    const staffSession = await sessions.createStaffSession(staffId);
    const adminToken = await adminSessions.createAdminSession();
    const caller = routers.appRouter.createCaller({ staffToken: staffSession.rawToken });
    const adminCaller = routers.appRouter.createCaller({ adminToken });

    async function seedWorld(options: {
      code: string;
      current: number;
      reserved?: number;
      required: number[];
      orders?: Array<{
        canonical: string;
        priorityAt: number;
        paid?: boolean;
        materialState?: string;
        unit?: string;
        audit?: boolean;
        lineUnits?: string[];
      }>;
    }): Promise<{ itemId: number; orders: Array<{ id: number; lineIds: number[] }> }> {
      const itemId = insertId(
        await exec(
          `INSERT INTO inventory_items
             (code, name, category, unit, current_qty, reserved_qty, min_qty, max_qty, reorder_qty, unit_cost, supplier, location, created_at, updated_at)
           VALUES (?, 'مادة', 'accessory', 'piece', ?, ?, 0, 0, 0, 0, '', '', ?, ?)`,
          [options.code, options.current, options.reserved ?? 0, now, now]
        )
      );
      const orders = [];
      let lineSeed = 1;
      for (const order of options.orders ?? []) {
        const orderId = insertId(
          await exec(
            `INSERT INTO door_orders
               (customer_name, customer_phone, product_id, product_name, selections, sub_selections,
                base_price, total_price, status, payment_status_order, canonical_number, commercial_status,
                material_state, accepted_total_minor, priority_at, created_at, updated_at)
             VALUES ('بروفة', '050', 'p', 'p', '{}', '{}', 0, 0, 'new', 'unpaid', ?, 'approved',
                     ?, 100000, ?, ?, ?)`,
            [
              order.canonical,
              order.materialState ?? "pending_materials",
              order.priorityAt,
              now,
              now,
            ]
          )
        );
        if (order.paid !== false) {
          const paymentId = insertId(
            await exec(
              `INSERT INTO order_payments
                 (door_order_id, amount_minor, recorded_by_staff_user_id, received_at, created_at)
               VALUES (?, 100000, ?, ?, ?)`,
              [orderId, staffId, now, now]
            )
          );
          // Phase 2: a payment counts as paid only once admin confirms it.
          await exec(
            `INSERT INTO order_payment_confirmations
               (payment_id, door_order_id, confirmed_by_staff_user_id, confirmed_at, created_at)
             VALUES (?, ?, ?, ?, ?)`,
            [paymentId, orderId, staffId, now, now]
          );
        }
        const lineageId = insertId(
          await exec(
            `INSERT INTO bom_lineages
               (lineage_code, scope_kind, product_id, scope_key, created_by_staff_user_id, created_at)
             VALUES (?, 'product', ?, ?, ?, ?)`,
            [`lin-${order.canonical}`, order.canonical, `product:${order.canonical}`, staffId, now]
          )
        );
        const setId = insertId(
          await exec(
            `INSERT INTO bom_rule_sets
               (lineage_id, name, version, rule_set_status, created_by_staff_user_id, created_at, updated_at)
             VALUES (?, 'set', 1, 'published', ?, ?, ?)`,
            [lineageId, staffId, now, now]
          )
        );
        const snapshotId = insertId(
          await exec(
            `INSERT INTO bom_snapshots
               (door_order_id, canonical_number, rule_set_id, lineage_code, rule_set_version, created_by_staff_user_id, created_at)
             VALUES (?, ?, ?, ?, 1, ?, ?)`,
            [orderId, order.canonical, setId, `lin-${order.canonical}`, staffId, now]
          )
        );
        const lineIds: number[] = [];
        for (let index = 0; index < options.required.length; index += 1) {
          const ruleId = insertId(
            await exec(
              `INSERT INTO bom_rules
                 (rule_set_id, inventory_item_id, sort_order, enabled, rule_kind, quantity, waste_numerator, waste_denominator, expected_unit, created_at)
               VALUES (?, ?, ?, 1, 'fixed_per_order', 1, 0, 1, 'piece', ?)`,
              [setId, itemId, lineSeed, now]
            )
          );
          lineSeed += 1;
          const unit = order.lineUnits?.[index] ?? order.unit ?? "piece";
          const lineId = insertId(
            await exec(
              `INSERT INTO bom_snapshot_lines
                 (snapshot_id, line_number, rule_id, inventory_item_id, required_qty, unit, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?)`,
              [snapshotId, index + 1, ruleId, itemId, options.required[index], unit, now]
            )
          );
          lineIds.push(lineId);
        }
        if (order.audit !== false) {
          await exec(
            `INSERT INTO audit_events
               (event_type, entity_type, entity_id, canonical_number, actor_staff_user_id, occurred_at, after_json)
             VALUES ('order.bom_snapshot.created', 'door_order', ?, ?, ?, ?, ?)`,
            [orderId, order.canonical, staffId, now, JSON.stringify({ snapshotId })]
          );
        }
        orders.push({ id: orderId, lineIds });
      }
      return { itemId, orders };
    }

    await exec(
      `INSERT INTO advance_policies
         (required_advance_bps, published_by_staff_user_id, published_at, is_current)
       VALUES (5000, ?, ?, 1)`,
      [staffId, now]
    );

    const originalGetConnection = pool.getConnection.bind(pool);
    const seenIds: number[] = [];
    pool.getConnection = async () => {
      const conn = await originalGetConnection();
      const originalQuery = conn.query.bind(conn);
      const wrapped = async (text: unknown, params?: unknown) => {
        const sqlText = typeof text === "string" ? text : String((text as { sql?: string } | null)?.sql ?? "");
        const result = await originalQuery(text as never, params as never);
        if (sqlText.includes("GET_LOCK") || sqlText.includes("RELEASE_LOCK")) {
          const [rows] = await originalQuery("SELECT CONNECTION_ID() AS id");
          seenIds.push(Number((rows as Array<{ id: number }>)[0]?.id));
        }
        return result;
      };
      conn.query = wrapped as typeof conn.query;
      return conn;
    };
    const txIds = await reservation.withReservationAllocator(async (connDb) => {
      return connDb.transaction(async (tx) => {
        const rows = await tx.execute(sql`SELECT CONNECTION_ID() AS connectionId`);
        const queue: unknown[] = [rows];
        const seen = new Set<unknown>();
        while (queue.length > 0) {
          const current = queue.shift();
          if (current == null || typeof current !== "object" || seen.has(current)) continue;
          seen.add(current);
          if (Array.isArray(current)) {
            queue.push(...current);
            continue;
          }
          for (const [key, value] of Object.entries(current as Record<string, unknown>)) {
            if (key.toLowerCase().includes("connection")) {
              const id = Number(value);
              if (Number.isFinite(id) && id > 0) return id;
            }
            if (value && typeof value === "object") queue.push(value);
          }
        }
        throw new Error("transaction connection id missing");
      });
    });
    pool.getConnection = originalGetConnection;
    assert(seenIds.length >= 2, "lock connection ids were not recorded");
    assert(seenIds.every((id) => id === txIds && id > 0), `connection ids differ ${seenIds.join(",")} tx ${txIds}`);
    report.connectionIds = { lock: seenIds[0], transaction: txIds, release: seenIds[seenIds.length - 1] };

    const reactivation = await seedWorld({
      code: "REACT",
      current: 10,
      required: [4],
      orders: [{ canonical: "SD-R-REACT", priorityAt: 1000 }],
    });
    const reactOrder = reactivation.orders[0]!.id;
    await reservation.reserveOrder(staffId, reactOrder, now);
    const reservedOnce = await one<{ id: number; qty: number; status: string }>(
      `SELECT id, reserved_qty AS qty, reservation_line_status AS status
       FROM reservation_lines WHERE door_order_id = ?`,
      [reactOrder]
    );
    await caller.inventory.bulkAdjustForStocktaking({
      sessionRef: "ST-ZERO",
      date: "2026-10-23",
      adjustments: [{ itemId: reactivation.itemId, actualQty: 0 }],
    });
    const cancelled = await one<{ id: number; qty: number; status: string }>(
      `SELECT id, reserved_qty AS qty, reservation_line_status AS status FROM reservation_lines WHERE id = ?`,
      [reservedOnce.id]
    );
    assert(cancelled.id === reservedOnce.id && cancelled.status === "cancelled" && cancelled.qty === 0, "stocktake did not cancel");
    await caller.inventory.addTransaction({
      itemId: reactivation.itemId,
      type: "receive",
      quantity: 10,
      date: "2026-10-23",
    });
    await reservation.reserveOrder(staffId, reactOrder, now + 1);
    const reactivated = await one<{ id: number; qty: number; status: string; material: string; reserved: number; current: number }>(
      `SELECT l.id, l.reserved_qty AS qty, l.reservation_line_status AS status,
              o.material_state AS material, i.reserved_qty AS reserved, i.current_qty AS current
       FROM reservation_lines l
       JOIN door_orders o ON o.id = l.door_order_id
       JOIN inventory_items i ON i.id = l.inventory_item_id
       WHERE l.door_order_id = ?`,
      [reactOrder]
    );
    const allocAudits = await one<{ c: number }>(
      `SELECT COUNT(*) AS c FROM audit_events
       WHERE entity_id = ? AND event_type = 'order.reservation.allocated'`,
      [reactOrder]
    );
    assert(reactivated.id === reservedOnce.id, "reactivation inserted a second row");
    assert(reactivated.status === "active" && reactivated.qty === 4, "reactivated qty");
    assert(reactivated.reserved === 4 && reactivated.current === 10, "cache after reactivation");
    assert(reactivated.material === "fully_reserved", "material state after reactivation");
    assert(allocAudits.c >= 2, "missing allocation audit");
    report.reactivation = { id: reactivated.id, qty: reactivated.qty, audits: allocAudits.c };

    async function raceConsume(kind: "consumeForWorkOrder" | "addTransaction"): Promise<void> {
      const world = await seedWorld({
        code: `CON-${kind}`,
        current: 10,
        required: [8],
        orders: [{ canonical: `SD-R-${kind}`, priorityAt: 3000 }],
      });
      const itemId = world.itemId;
      const orderId = world.orders[0]!.id;
      const consume =
        kind === "consumeForWorkOrder"
          ? adminCaller.inventory.consumeForWorkOrder({
              workOrderRef: "WO-RACE",
              consumptions: [{ itemId, quantity: 5 }],
            })
          : caller.inventory.addTransaction({
              itemId,
              type: "consume",
              quantity: 5,
              date: "2026-10-23",
            });
      const results = await Promise.allSettled([reservation.reserveOrder(staffId, orderId, now), consume]);
      const row = await one<{ current: number; reserved: number; txs: number }>(
        `SELECT i.current_qty AS current, i.reserved_qty AS reserved,
                (SELECT COUNT(*) FROM inventory_transactions t WHERE t.item_id = i.id AND t.type = 'consume') AS txs
         FROM inventory_items i WHERE i.id = ?`,
        [itemId]
      );
      assert(row.reserved <= row.current, `${kind} reserved above current`);
      assert(!(row.current === 5 && row.reserved === 8), `${kind} illegal 5/8`);
      const consumeFailed = results[1].status === "rejected";
      const reserveFailed = results[0].status === "rejected";
      if (consumeFailed) {
        assert(row.current === 10 && row.reserved === 8 && row.txs === 0, `${kind} reserve-first outcome`);
      } else {
        assert(!reserveFailed, `${kind} both failed`);
        assert(row.current === 5 && row.reserved <= 5 && row.txs === 1, `${kind} consume-first outcome`);
      }
      for (const result of results) {
        if (result.status === "rejected") {
          const error = result.reason as { code?: string };
          const code = error instanceof TRPCError ? error.code : error?.code;
          assert(code === "CONFLICT", `${kind} unexpected ${String(result.reason)}`);
        }
      }
      report[kind] = { current: row.current, reserved: row.reserved, txs: row.txs };
    }
    await raceConsume("consumeForWorkOrder");
    await raceConsume("addTransaction");

    const priority = await seedWorld({
      code: "PRI",
      current: 4,
      required: [4],
      orders: [
        { canonical: "SD-R-A", priorityAt: 2000 },
        { canonical: "SD-R-B", priorityAt: 1000 },
      ],
    });
    const orderA = priority.orders[0]!.id;
    const orderB = priority.orders[1]!.id;
    await reservation.overrideReservationPriority(staffId, orderA, 500, now);
    const afterOverride = await reservation.reserveOrder(staffId, orderB, now);
    assert(afterOverride.lines[0]?.reservedQty === 0, "override-then-reserve used stale priority");
    const prioritySecond = await seedWorld({
      code: "PRI2",
      current: 4,
      required: [4],
      orders: [
        { canonical: "SD-R-A2", priorityAt: 2000 },
        { canonical: "SD-R-B2", priorityAt: 1000 },
      ],
    });
    const reservedFirst = await reservation.reserveOrder(staffId, prioritySecond.orders[1]!.id, now);
    assert(reservedFirst.lines[0]?.reservedQty === 4, "reserve before override should allocate");
    await reservation.overrideReservationPriority(staffId, prioritySecond.orders[0]!.id, 500, now + 2);
    const priorityRace = await seedWorld({
      code: "PRI3",
      current: 4,
      required: [4],
      orders: [
        { canonical: "SD-R-A3", priorityAt: 2000 },
        { canonical: "SD-R-B3", priorityAt: 1000 },
      ],
    });
    const raced = await Promise.allSettled([
      reservation.overrideReservationPriority(staffId, priorityRace.orders[0]!.id, 500, now + 3),
      reservation.reserveOrder(staffId, priorityRace.orders[1]!.id, now + 3),
    ]);
    assert(raced.every((result) => result.status === "fulfilled"), "priority race failed");
    const racedRow = await one<{ priority: number; reserved: number; current: number }>(
      `SELECT o.priority_at AS priority, i.reserved_qty AS reserved, i.current_qty AS current
       FROM door_orders o JOIN inventory_items i ON i.id = ?
       WHERE o.id = ?`,
      [priorityRace.itemId, priorityRace.orders[0]!.id]
    );
    const bReserved = await one<{ qty: number }>(
      `SELECT COALESCE(SUM(reserved_qty), 0) AS qty FROM reservation_lines
       WHERE door_order_id = ? AND reservation_line_status = 'active'`,
      [priorityRace.orders[1]!.id]
    );
    assert(racedRow.priority === 500, "priority override lost");
    assert(Number(bReserved.qty) === 0 || Number(bReserved.qty) === 4, `priority race qty ${bReserved.qty}`);
    assert(racedRow.reserved <= racedRow.current, "priority race cache");
    report.priority = { bReserved: bReserved.qty, aPriority: racedRow.priority };

    const multi = await seedWorld({
      code: "MULTI",
      current: 8,
      required: [4],
      orders: [
        { canonical: "SD-R-OLD", priorityAt: 100 },
        { canonical: "SD-R-NEW", priorityAt: 200 },
      ],
    });
    await reservation.reserveOrder(staffId, multi.orders[0]!.id, now);
    await reservation.reserveOrder(staffId, multi.orders[1]!.id, now);
    const beforeAudits = await one<{ c: number }>(
      `SELECT COUNT(*) AS c FROM audit_events WHERE event_type = 'order.reservation.reallocated'`
    );
    await caller.inventory.bulkAdjustForStocktaking({
      sessionRef: "ST-MULTI",
      date: "2026-10-23",
      adjustments: [{ itemId: multi.itemId, actualQty: 5 }],
    });
    const realloc = (await exec(
      `SELECT entity_id AS entityId, after_json AS afterJson
       FROM audit_events WHERE event_type = 'order.reservation.reallocated' AND entity_id IN (?, ?)`,
      [multi.orders[0]!.id, multi.orders[1]!.id]
    )) as Array<{ entityId: number; afterJson: { lines?: Array<{ beforeReservedQty: number; afterReservedQty: number }> } }>;
    const stock = await one<{ current: number; reserved: number; oldState: string; newState: string }>(
      `SELECT i.current_qty AS current, i.reserved_qty AS reserved,
              (SELECT material_state FROM door_orders WHERE id = ?) AS oldState,
              (SELECT material_state FROM door_orders WHERE id = ?) AS newState
       FROM inventory_items i WHERE i.id = ?`,
      [multi.orders[0]!.id, multi.orders[1]!.id, multi.itemId]
    );
    assert(realloc.length === 1 && realloc[0]?.entityId === multi.orders[1]!.id, "older order was audited");
    assert(realloc[0]?.afterJson.lines?.[0]?.beforeReservedQty === 4, "delta before");
    assert(realloc[0]?.afterJson.lines?.[0]?.afterReservedQty === 1, "delta after");
    assert(stock.current === 5 && stock.reserved === 5, "multi stocktake cache");
    assert(stock.oldState === "fully_reserved" && stock.newState === "partially_reserved", "multi states");
    assert(beforeAudits.c >= 0, "audit baseline");
    report.multi = stock;

    const upward = await seedWorld({
      code: "UP",
      current: 5,
      required: [5],
      orders: [{ canonical: "SD-R-UP", priorityAt: 100 }],
    });
    await exec(
      `INSERT INTO reservation_lines
         (door_order_id, bom_snapshot_line_id, inventory_item_id, reserved_qty, reservation_line_status, created_by_staff_user_id, created_at, updated_at)
       VALUES (?, ?, ?, 5, 'active', ?, ?, ?)`,
      [upward.orders[0]!.id, upward.orders[0]!.lineIds[0], upward.itemId, staffId, now, now]
    );
    await exec(`UPDATE inventory_items SET current_qty = 2, reserved_qty = 2 WHERE id = ?`, [upward.itemId]);
    await caller.inventory.bulkAdjustForStocktaking({
      sessionRef: "ST-UP",
      date: "2026-10-23",
      adjustments: [{ itemId: upward.itemId, actualQty: 5 }],
    });
    const upRow = await one<{ current: number; reserved: number }>(
      `SELECT current_qty AS current, reserved_qty AS reserved FROM inventory_items WHERE id = ?`,
      [upward.itemId]
    );
    assert(upRow.current === 5 && upRow.reserved === 5, `upward cache ${upRow.current}/${upRow.reserved}`);
    const repair = await one<{ c: number }>(
      `SELECT COUNT(*) AS c FROM audit_events
       WHERE event_type = 'inventory.reservation_cache.repaired' AND entity_id = ?`,
      [upward.itemId]
    );
    assert(Number(repair.c) === 1, "cache repair audit missing");
    report.upward = upRow;

    const downward = await seedWorld({
      code: "DOWN",
      current: 10,
      required: [8],
      orders: [{ canonical: "SD-R-DOWN", priorityAt: 100 }],
    });
    await reservation.reserveOrder(staffId, downward.orders[0]!.id, now);
    await caller.inventory.bulkAdjustForStocktaking({
      sessionRef: "ST-DOWN",
      date: "2026-10-23",
      adjustments: [{ itemId: downward.itemId, actualQty: 5 }],
    });
    const downRow = await one<{ current: number; reserved: number }>(
      `SELECT current_qty AS current, reserved_qty AS reserved FROM inventory_items WHERE id = ?`,
      [downward.itemId]
    );
    assert(downRow.current === 5 && downRow.reserved <= 5, "downward stocktake");
    report.downward = downRow;

    const lines = await seedWorld({
      code: "LINES",
      current: 4,
      required: [3, 3],
      orders: [
        { canonical: "SD-R-LINES-OLD", priorityAt: 100 },
        { canonical: "SD-R-LINES-NEW", priorityAt: 300 },
      ],
    });
    await reservation.reserveOrder(staffId, lines.orders[0]!.id, now);
    const newer = await reservation.reserveOrder(staffId, lines.orders[1]!.id, now);
    assert(newer.lines.every((line) => line.reservedQty === 0), "newer passed older duplicate lines");
    const olderLines = (await exec(
      `SELECT bom_snapshot_line_id AS lineId, reserved_qty AS qty
       FROM reservation_lines WHERE door_order_id = ? ORDER BY bom_snapshot_line_id`,
      [lines.orders[0]!.id]
    )) as Array<{ lineId: number; qty: number }>;
    assert(olderLines.map((line) => line.qty).join(",") === "3,1", `line split ${olderLines.map((line) => line.qty)}`);
    const lineCache = await one<{ reserved: number }>(
      `SELECT reserved_qty AS reserved FROM inventory_items WHERE id = ?`,
      [lines.itemId]
    );
    assert(lineCache.reserved === 4, "duplicate line cache");
    await caller.inventory.bulkAdjustForStocktaking({
      sessionRef: "ST-LINES",
      date: "2026-10-23",
      adjustments: [{ itemId: lines.itemId, actualQty: 3 }],
    });
    const reduced = (await exec(
      `SELECT reserved_qty AS qty, reservation_line_status AS status
       FROM reservation_lines WHERE door_order_id = ? ORDER BY bom_snapshot_line_id`,
      [lines.orders[0]!.id]
    )) as Array<{ qty: number; status: string }>;
    assert(reduced[0]?.qty === 3 && reduced[0]?.status === "active", "first line kept");
    assert(reduced[1]?.qty === 0 && reduced[1]?.status === "cancelled", "second line cancelled");
    report.lines = { older: olderLines.map((line) => line.qty), reduced };

    const malformed = await seedWorld({
      code: "BAD",
      current: 5,
      required: [4],
      orders: [
        { canonical: "SD-R-BAD", priorityAt: 100, lineUnits: ["box"] },
        { canonical: "SD-R-GOOD", priorityAt: 500 },
      ],
    });
    let malformedCode = "";
    try {
      await reservation.reserveOrder(staffId, malformed.orders[1]!.id, now);
    } catch (error) {
      malformedCode = error instanceof reservation.ReservationError ? error.code : "OTHER";
    }
    const badReserved = await one<{ c: number }>(
      `SELECT COUNT(*) AS c FROM reservation_lines WHERE inventory_item_id = ?`,
      [malformed.itemId]
    );
    assert(malformedCode === "CONFLICT" && Number(badReserved.c) === 0, "malformed older did not fail closed");
    const unpaid = await seedWorld({
      code: "UNPAID",
      current: 4,
      required: [4],
      orders: [
        { canonical: "SD-R-UNPAID", priorityAt: 100, paid: false },
        { canonical: "SD-R-PAID", priorityAt: 500 },
      ],
    });
    const paidResult = await reservation.reserveOrder(staffId, unpaid.orders[1]!.id, now);
    assert(paidResult.lines[0]?.reservedQty === 4, "unpaid older blocked a newer order");
    report.eligibility = { malformed: malformedCode, unpaidBlocks: false };

    const auditFail = await seedWorld({
      code: "AUD",
      current: 8,
      required: [4],
      orders: [
        { canonical: "SD-R-AUD1", priorityAt: 100 },
        { canonical: "SD-R-AUD2", priorityAt: 200 },
      ],
    });
    await reservation.reserveOrder(staffId, auditFail.orders[0]!.id, now);
    await reservation.reserveOrder(staffId, auditFail.orders[1]!.id, now);
    await exec(
      `CREATE TRIGGER rehearsal_fail_realloc BEFORE INSERT ON audit_events
       FOR EACH ROW
       BEGIN
         IF NEW.event_type = 'order.reservation.reallocated' THEN
           SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'forced audit failure';
         END IF;
       END`
    );
    let auditError = "";
    try {
      await caller.inventory.bulkAdjustForStocktaking({
        sessionRef: "ST-FAIL",
        date: "2026-10-23",
        adjustments: [{ itemId: auditFail.itemId, actualQty: 3 }],
      });
    } catch (error) {
      auditError = error instanceof TRPCError ? error.code : "OTHER";
    }
    await exec(`DROP TRIGGER IF EXISTS rehearsal_fail_realloc`);
    const rolled = await one<{ current: number; reserved: number; active: number }>(
      `SELECT i.current_qty AS current, i.reserved_qty AS reserved,
              (SELECT COALESCE(SUM(reserved_qty), 0) FROM reservation_lines
                WHERE inventory_item_id = i.id AND reservation_line_status = 'active') AS active
       FROM inventory_items i WHERE i.id = ?`,
      [auditFail.itemId]
    );
    assert(auditError === "CONFLICT", `audit failure code ${auditError}`);
    assert(rolled.current === 8 && rolled.reserved === 8 && Number(rolled.active) === 8, "audit failure did not roll back");
    report.auditRollback = rolled;

    const cancelWorld = await seedWorld({
      code: "CAN",
      current: 6,
      required: [4],
      orders: [{ canonical: "SD-R-CAN", priorityAt: 100 }],
    });
    const cancelId = cancelWorld.orders[0]!.id;
    const cancelRace = await Promise.allSettled([
      reservation.reserveOrder(staffId, cancelId, now),
      db.transaction((tx) => lifecycle.applyCommercialCommand(tx, "cancel", cancelId, staffId, now, undefined, { reason: "rehearsal cancel reason" })),
    ]);
    const cancelRow = await one<{ status: string; lineCount: number; active: number }>(
      `SELECT o.commercial_status AS status,
              (SELECT COUNT(*) FROM reservation_lines WHERE door_order_id = o.id) AS lineCount,
              (SELECT COUNT(*) FROM reservation_lines WHERE door_order_id = o.id AND reservation_line_status = 'active') AS active
       FROM door_orders o WHERE o.id = ?`,
      [cancelId]
    );
    const reserveWon = cancelRace[0].status === "fulfilled" && cancelRace[1].status === "rejected";
    const cancelWon = cancelRace[1].status === "fulfilled" && cancelRace[0].status === "rejected";
    assert(reserveWon || cancelWon, "cancel race had an invalid pair");
    if (reserveWon) assert(cancelRow.status === "approved" && Number(cancelRow.active) === 1, "reserve-first cancel state");
    if (cancelWon) assert(cancelRow.status === "cancelled" && Number(cancelRow.lineCount) === 0, "cancel-first reserve state");
    report.cancelRace = { reserveWon, cancelWon, status: cancelRow.status };

    const same = await seedWorld({
      code: "SAME",
      current: 10,
      required: [6],
      orders: [{ canonical: "SD-R-SAME", priorityAt: 100 }],
    });
    await Promise.all([
      reservation.reserveOrder(staffId, same.orders[0]!.id, now),
      reservation.reserveOrder(staffId, same.orders[0]!.id, now),
    ]);
    const sameRow = await one<{ rowCount: number; qty: number; reserved: number }>(
      `SELECT COUNT(*) AS rowCount, COALESCE(SUM(reserved_qty), 0) AS qty,
              (SELECT reserved_qty FROM inventory_items WHERE id = ?) AS reserved
       FROM reservation_lines WHERE door_order_id = ?`,
      [same.itemId, same.orders[0]!.id]
    );
    assert(Number(sameRow.rowCount) === 1 && Number(sameRow.qty) === 6 && sameRow.reserved === 6, "same-order reserve doubled");
    report.sameOrder = sameRow;

    const stocktakeRace = await seedWorld({
      code: "STR",
      current: 10,
      required: [6],
      orders: [{ canonical: "SD-R-STR", priorityAt: 100 }],
    });
    await Promise.allSettled([
      reservation.reserveOrder(staffId, stocktakeRace.orders[0]!.id, now),
      caller.inventory.bulkAdjustForStocktaking({
        sessionRef: "ST-RACE",
        date: "2026-10-23",
        adjustments: [{ itemId: stocktakeRace.itemId, actualQty: 4 }],
      }),
    ]);
    const raceStock = await one<{ current: number; reserved: number }>(
      `SELECT current_qty AS current, reserved_qty AS reserved FROM inventory_items WHERE id = ?`,
      [stocktakeRace.itemId]
    );
    assert(raceStock.current === 4 && raceStock.reserved <= raceStock.current, "reserve vs stocktake");
    report.stocktakeRace = raceStock;
  } finally {
    await appPool?.end().catch(() => undefined);
    await admin.query(`DROP DATABASE IF EXISTS \`${REHEARSAL_DATABASE}\``);
    const after = {
      migrations: await count(admin, "SELECT COUNT(*) AS c FROM sindian_doors_staging.__drizzle_migrations"),
      orders: await count(admin, "SELECT COUNT(*) AS c FROM sindian_doors_staging.door_orders"),
      items: await count(admin, "SELECT COUNT(*) AS c FROM sindian_doors_staging.inventory_items"),
      reservationTables: await count(
        admin,
        "SELECT COUNT(*) AS c FROM information_schema.tables WHERE table_schema = 'sindian_doors_staging' AND table_name = 'reservation_lines'"
      ),
    };
    const [dropped] = await admin.query(
      "SELECT COUNT(*) AS c FROM information_schema.schemata WHERE schema_name = ?",
      [REHEARSAL_DATABASE]
    );
    await admin.end();
    report.after = after;
    report.disposableDropped = Number((dropped as Array<{ c: number }>)[0]?.c) === 0;
    report.realUnchanged = JSON.stringify(before) === JSON.stringify(after);
    console.log(JSON.stringify(report, null, 2));
    if (!report.realUnchanged || !report.disposableDropped) {
      throw new Error("real database changed or disposable database remains");
    }
  }
}

main().catch((error) => {
  const details =
    error instanceof AggregateError
      ? error.errors.map((item) => (item instanceof Error ? `${item.name}: ${item.message}` : String(item))).join("\n")
      : "";
  const text = redact(`${error instanceof Error ? error.message : String(error)}\n${details}\n${error instanceof Error ? error.stack ?? "" : ""}`, endpointForRedaction);
  writeFileSync(new URL("./reservation-rehearsal-error.txt", import.meta.url), text);
  console.error(text);
  process.exitCode = 1;
});
