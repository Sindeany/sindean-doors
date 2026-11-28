/**
 * Phase 2 workflow rehearsal on real MySQL (InnoDB, REPEATABLE READ).
 *
 * Runs only on the local staging server inside sindian_rh_phase2 (see rehearsal-target.ts),
 * migrated from the full journal. Reads sindian_doors_staging for a before/after snapshot and
 * never writes it. Every action goes through the tRPC router with real staff sessions.
 *
 *   REHEARSAL_MYSQL_URL=mysql://user:pass@127.0.0.1:3318/ pnpm exec tsx scripts/phase2-workflow-rehearsal.ts
 *
 * Covers:
 *   A. Approval in warn mode prepares the BOM snapshot and the reservation by itself;
 *      retrying (prepare, concurrent) never duplicates the snapshot or the reservation.
 *   B. Reservation without the advance payment in warn mode; block mode refuses the approval.
 *      Material release (stock deduction) happens once under concurrent pressure.
 *   C. Two concurrent confirmations of one payment record one confirmation and one audit.
 *   D. Early commercial release by admin with a written reason; refused without a reason, from
 *      non-admin roles, when the setting forbids it, and a second time for the same order.
 */
import crypto from "node:crypto";
import { readFileSync } from "node:fs";
import mysql from "mysql2/promise";
import { drizzle } from "drizzle-orm/mysql2";
import { migrate } from "drizzle-orm/mysql2/migrator";
import { disposableUrl, localRehearsalEndpoint, redact, serverUrl, type RehearsalEndpoint } from "./rehearsal-target.ts";

const NAME = "sindian_rh_phase2";
let endpointForRedaction: RehearsalEndpoint | null = null;

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`ASSERTION FAILED: ${message}`);
}

function journalCount(): number {
  return (JSON.parse(readFileSync("drizzle/migrations/meta/_journal.json", "utf8")) as { entries: unknown[] }).entries
    .length;
}

function insertId(result: unknown): number {
  const header = Array.isArray(result) ? result[0] : result;
  const id = Number((header as { insertId?: number } | undefined)?.insertId);
  assert(Number.isInteger(id) && id > 0, "insert id missing");
  return id;
}

async function count(conn: mysql.Connection | mysql.Pool, query: string, params: unknown[] = []): Promise<number> {
  const [rows] = await conn.query(query, params);
  return Number((rows as Array<{ c: number | string }>)[0]?.c);
}

async function labSnapshot(conn: mysql.Connection) {
  const lab = "sindian_doors_staging";
  return {
    migrations: await count(conn, `SELECT COUNT(*) AS c FROM ${lab}.__drizzle_migrations`),
    orders: await count(conn, `SELECT COUNT(*) AS c FROM ${lab}.door_orders`),
    orderStates: JSON.stringify(
      (await conn.query(`SELECT id, commercial_status, material_state, status, updated_at FROM ${lab}.door_orders ORDER BY id`))[0]
    ),
    payments: await count(conn, `SELECT COUNT(*) AS c FROM ${lab}.order_payments`),
    confirmations: await count(conn, `SELECT COUNT(*) AS c FROM ${lab}.order_payment_confirmations`),
    releases: await count(conn, `SELECT COUNT(*) AS c FROM ${lab}.commercial_releases`),
    txs: await count(conn, `SELECT COUNT(*) AS c FROM ${lab}.inventory_transactions`),
    qty: await count(conn, `SELECT COALESCE(SUM(current_qty), 0) AS c FROM ${lab}.inventory_items`),
    audits: await count(conn, `SELECT COUNT(*) AS c FROM ${lab}.audit_events`),
  };
}

type Outcome = { status: "ok"; value: any } | { status: "error"; code: string; message: string };

async function outcome(promise: Promise<unknown>): Promise<Outcome> {
  try {
    return { status: "ok", value: await promise };
  } catch (error) {
    const value = error as { code?: string; message?: string };
    return { status: "error", code: String(value.code ?? "OTHER"), message: String(value.message ?? error) };
  }
}

function codeOf(result: Outcome): string {
  return result.status === "ok" ? "OK" : result.code;
}

async function main(): Promise<void> {
  const endpoint = localRehearsalEndpoint();
  endpointForRedaction = endpoint;
  const rehearsalUrl = disposableUrl(endpoint, NAME);
  const admin = await mysql.createConnection(serverUrl(endpoint));
  const before = await labSnapshot(admin);
  await admin.query(`DROP DATABASE IF EXISTS \`${NAME}\``);
  await admin.query(`CREATE DATABASE \`${NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  const report: Record<string, unknown> = { before };
  let appPool: mysql.Pool | null = null;
  let failure: unknown = null;

  try {
    const migPool = mysql.createPool(rehearsalUrl);
    await migrate(drizzle(migPool), { migrationsFolder: "drizzle/migrations" });
    const migrations = await count(migPool, "SELECT COUNT(*) AS c FROM __drizzle_migrations");
    const [settingsRows] = await migPool.query("SELECT * FROM factory_settings");
    await migPool.end();
    assert(migrations === journalCount(), `migrations ${migrations}`);
    const seeded = (settingsRows as Array<Record<string, unknown>>)[0];
    assert(
      (settingsRows as unknown[]).length === 1 &&
        seeded?.production_material_gate === "warn" &&
        seeded?.team_sequence === "flexible" &&
        seeded?.approval_advance_gate === "warn" &&
        seeded?.release_before_full_payment === "admin_with_reason" &&
        seeded?.sales_person_visibility === "own",
      `factory_settings seed ${JSON.stringify(settingsRows)}`
    );
    report.migrate = { migrations, settings: "warn/flexible/warn/admin_with_reason/own" };

    process.env.DATABASE_URL = rehearsalUrl;
    const dbMod = await import("../server/db.ts");
    const sessions = await import("../server/staff-sessions.ts");
    const routers = await import("../server/routers.ts");
    const bom = await import("../server/bom-rules.ts");
    const releaseMod = await import("../server/commercial-release.ts");
    const { db, pool } = dbMod;
    appPool = pool;
    const [isolationRows] = await pool.query("SELECT @@transaction_isolation AS iso");
    report.isolation = (isolationRows as Array<{ iso: string }>)[0]?.iso;

    async function exec(query: string, params: unknown[] = []) {
      const [result] = await pool.query(query, params);
      return result;
    }
    async function one<T>(query: string, params: unknown[] = []): Promise<T> {
      return ((await exec(query, params)) as T[])[0] as T;
    }

    const now = Date.now();
    async function staff(login: string, name: string, roles: string[]) {
      const id = insertId(
        await exec(
          `INSERT INTO staff_users (name, login_name, password_hash, is_active, created_at, updated_at)
           VALUES (?, ?, 'x', 1, ?, ?)`,
          [name, login, now, now]
        )
      );
      for (const role of roles) {
        await exec(`INSERT INTO staff_user_roles (user_id, role) VALUES (?, ?)`, [id, role]);
      }
      const session = await sessions.createStaffSession(id);
      const api = routers.appRouter.createCaller({ staffToken: session.rawToken });
      const identity = await api.staffAuth.me();
      return { id, api, identity };
    }
    const adminStaff = await staff("rh.admin", "إدارة بروفة", ["admin"]);
    const stock = await staff("rh.stock", "مخزون بروفة", ["stock_manager"]);
    const coord = await staff("rh.coord", "منسق بروفة", ["sales_coordinator"]);
    const sales = await staff("rh.sales", "مندوب بروفة", ["sales_person"]);
    const prod = await staff("rh.prod", "إنتاج بروفة", ["production_manager"]);

    // Current advance policy: 50%. In warn mode it must not block reservation or release.
    await exec(
      `INSERT INTO advance_policies (required_advance_bps, published_by_staff_user_id, published_at, is_current)
       VALUES (5000, ?, ?, 1)`,
      [adminStaff.id, now]
    );
    const itemId = insertId(
      await exec(
        `INSERT INTO inventory_items
           (code, name, category, unit, current_qty, reserved_qty, min_qty, max_qty, reorder_qty,
            unit_cost, supplier, location, created_at, updated_at)
         VALUES ('RH-P2-WPC', 'لوح WPC بروفة', 'wpc_board', 'piece', 40, 0, 0, 0, 0, 0, '', '', ?, ?)`,
        [now, now]
      )
    );
    const productId = "rh-phase2-door";
    const draft = await db.transaction((tx) =>
      bom.createDraftBomRuleSet(tx, { lineageCode: "rh-phase2", name: "باب بروفة", productId }, adminStaff.id)
    );
    await db.transaction((tx) =>
      bom.setDraftBomRules(
        tx,
        draft.ruleSetId,
        [
          {
            inventoryItemId: itemId,
            enabled: true,
            kind: "fixed_per_order" as const,
            quantity: 4,
            dimensionKey: null,
            secondaryDimensionKey: null,
            selectionKey: null,
            selectionValue: null,
            appliesPer: null,
            wasteNumerator: 0,
            wasteDenominator: 1,
          },
        ],
        adminStaff.id
      )
    );
    await db.transaction((tx) => bom.publishBomRuleSet(tx, draft.ruleSetId, adminStaff.id));

    let sequence = 0;
    async function insertOrder(status: "admin_review" | "draft" = "admin_review"): Promise<number> {
      sequence += 1;
      return insertId(
        await exec(
          `INSERT INTO door_orders
             (customer_name, customer_phone, product_id, product_name, selections, sub_selections, dimensions,
              base_price, total_price, status, total_doors, payment_status_order, canonical_number,
              commercial_status, material_state, contract_total_minor, created_by_staff_user_id, created_at, updated_at)
           VALUES ('عميل بروفة', '0500000000', ?, 'باب WPC', ?, '{}', ?, 0, 0, 'new', 1, 'unpaid', ?, ?,
                   'not_started', 100000, ?, ?, ?)`,
          [
            productId,
            JSON.stringify({ color_choice: "beige", frame_color: "same_as_door" }),
            JSON.stringify({ width: 90, door_leaf_height: 210 }),
            `SD-2026-${String(900000 + sequence)}`,
            status,
            coord.id,
            now,
            now,
          ]
        )
      );
    }
    const itemRow = () =>
      one<{ current: number; reserved: number }>(
        "SELECT current_qty AS current, reserved_qty AS reserved FROM inventory_items WHERE id = ?",
        [itemId]
      );
    const orderRow = (orderId: number) =>
      one<{ commercial: string; material: string; accepted: string | null; policy: number | null }>(
        `SELECT commercial_status AS commercial, material_state AS material,
                accepted_total_minor AS accepted, reservation_advance_policy_id AS policy
         FROM door_orders WHERE id = ?`,
        [orderId]
      );
    const reservationOf = async (orderId: number) => ({
      lines: await count(pool, "SELECT COUNT(*) AS c FROM reservation_lines WHERE door_order_id = ?", [orderId]),
      active: await count(
        pool,
        "SELECT COALESCE(SUM(reserved_qty), 0) AS c FROM reservation_lines WHERE door_order_id = ? AND reservation_line_status = 'active'",
        [orderId]
      ),
      snapshots: await count(pool, "SELECT COUNT(*) AS c FROM bom_snapshots WHERE door_order_id = ?", [orderId]),
    });

    // ── A. Approval in warn mode prepares materials; retry never duplicates ─────────────────────
    console.log("\n[A] approval in warn mode prepares snapshot and reservation; retries do not duplicate");
    const orderA = await insertOrder();
    const approvedA = (await adminStaff.api.orders.approve({ orderId: orderA })) as any;
    assert(approvedA?.materials, "approval returned no material preparation result");
    assert(approvedA.materials.snapshot === "created", `A snapshot ${approvedA.materials.snapshot}`);
    assert(approvedA.materials.reservation === "fully_reserved", `A reservation ${approvedA.materials.reservation}`);
    const rowA = await orderRow(orderA);
    assert(rowA.commercial === "approved" && rowA.material === "fully_reserved", `A row ${JSON.stringify(rowA)}`);
    assert(String(rowA.accepted) === "100000", "contract total was not copied into the accepted total");
    const resA = await reservationOf(orderA);
    assert(resA.snapshots === 1 && resA.active === 4, `A reservation ${JSON.stringify(resA)}`);
    const retries = await Promise.all([
      outcome(adminStaff.api.materialRelease.prepare({ orderId: orderA })),
      outcome(stock.api.materialRelease.prepare({ orderId: orderA })),
      outcome(prod.api.materialRelease.prepare({ orderId: orderA })),
    ]);
    const reapprove = await outcome(adminStaff.api.orders.approve({ orderId: orderA }));
    const resA2 = await reservationOf(orderA);
    const stockA = await itemRow();
    assert(
      retries.every((r) => r.status === "ok" && r.value.snapshot === "exists" && r.value.reservation === "fully_reserved"),
      `A retries ${JSON.stringify(retries)}`
    );
    assert(JSON.stringify(resA2) === JSON.stringify(resA), `A retry changed reservation ${JSON.stringify(resA2)}`);
    assert(stockA.reserved === 4 && stockA.current === 40, `A stock ${JSON.stringify(stockA)}`);
    const salesPrepare = codeOf(await outcome(sales.api.materialRelease.prepare({ orderId: orderA })));
    assert(salesPrepare === "FORBIDDEN", `sales prepare ${salesPrepare}`);
    report.A = {
      approval: approvedA.materials,
      reservation: resA,
      concurrentRetries: retries.map((r) => (r.status === "ok" ? `${r.value.snapshot}/${r.value.reservation}` : r.code)),
      reapprove: reapprove.status === "ok" ? "ok" : reapprove.code,
      afterRetries: resA2,
      stock: stockA,
      salesPrepare,
    };
    console.log("✓ one snapshot, one reservation (4), retries returned exists/fully_reserved");

    // ── B. Reservation without advance (warn) vs block; release once under pressure ─────────────
    console.log("\n[B] reservation without advance in warn, block refuses, release happens once");
    const confirmedA = await count(
      pool,
      "SELECT COUNT(*) AS c FROM order_payment_confirmations WHERE door_order_id = ?",
      [orderA]
    );
    const paymentsA = await count(pool, "SELECT COUNT(*) AS c FROM order_payments WHERE door_order_id = ?", [orderA]);
    assert(confirmedA === 0 && paymentsA === 0, "order A unexpectedly has payments");
    assert(rowA.policy != null, "warn reservation did not pin the current advance policy");

    const settingsView = await adminStaff.api.factorySettings.get();
    const saveSettings = async (patch: Record<string, string>) => {
      const current = await adminStaff.api.factorySettings.get();
      return adminStaff.api.factorySettings.save({
        productionMaterialGate: current.productionMaterialGate,
        teamSequence: current.teamSequence,
        approvalAdvanceGate: current.approvalAdvanceGate,
        releaseBeforeFullPayment: current.releaseBeforeFullPayment,
        salesPersonVisibility: current.salesPersonVisibility,
        ...patch,
        expectedUpdatedAt: current.updatedAt,
        reason: "بروفة المرحلة 2",
      } as never);
    };
    await saveSettings({ approvalAdvanceGate: "block" });
    const orderBlock = await insertOrder();
    const blockApprove = await outcome(adminStaff.api.orders.approve({ orderId: orderBlock }));
    const blockRow = await orderRow(orderBlock);
    await saveSettings({ approvalAdvanceGate: "warn" });
    assert(codeOf(blockApprove) === "CONFLICT", `block approval ${codeOf(blockApprove)}`);
    assert(blockRow.commercial === "admin_review" && blockRow.material === "not_started", "block approval changed the order");
    const blockReservation = await reservationOf(orderBlock);
    assert(blockReservation.lines === 0 && blockReservation.snapshots === 0, "block approval left materials behind");

    const txBefore = await count(pool, "SELECT COUNT(*) AS c FROM inventory_transactions WHERE item_id = ? AND type = 'consume'", [itemId]);
    const sameKey = `rel-a-${crypto.randomBytes(6).toString("hex")}`;
    const pressure = await Promise.all([
      ...Array.from({ length: 4 }, () => outcome(stock.api.materialRelease.release({ orderId: orderA, idempotencyKey: sameKey }))),
      ...Array.from({ length: 4 }, (_, i) =>
        outcome(stock.api.materialRelease.release({ orderId: orderA, idempotencyKey: `rel-b${i}-${crypto.randomBytes(6).toString("hex")}` }))
      ),
    ]);
    const releasesA = await count(pool, "SELECT COUNT(*) AS c FROM material_releases WHERE door_order_id = ?", [orderA]);
    const issuesA = await count(
      pool,
      "SELECT COUNT(*) AS c FROM material_issues mi JOIN material_releases mr ON mr.id = mi.material_release_id WHERE mr.door_order_id = ?",
      [orderA]
    );
    const txAfter = await count(pool, "SELECT COUNT(*) AS c FROM inventory_transactions WHERE item_id = ? AND type = 'consume'", [itemId]);
    const stockAfter = await itemRow();
    const rowAfter = await orderRow(orderA);
    const winners = pressure.filter((r) => r.status === "ok");
    const releaseIds = new Set(winners.map((r) => (r as { value: { materialReleaseId: number } }).value.materialReleaseId));
    const losers = pressure.filter((r) => r.status === "error").map((r) => (r as { code: string }).code);
    assert(winners.length >= 1 && releaseIds.size === 1, `release winners ${JSON.stringify(pressure)}`);
    assert(losers.every((code) => code === "CONFLICT"), `release losers ${JSON.stringify(losers)}`);
    assert(releasesA === 1 && issuesA === 1, `releases ${releasesA}, issues ${issuesA}`);
    assert(txAfter - txBefore === 1, `consume movements ${txAfter - txBefore}`);
    assert(stockAfter.current === 36 && stockAfter.reserved === 0, `stock after release ${JSON.stringify(stockAfter)}`);
    assert(rowAfter.material === "released", `material state ${rowAfter.material}`);
    const adminRelease = codeOf(
      await outcome(adminStaff.api.materialRelease.release({ orderId: orderA, idempotencyKey: `rel-adm-${crypto.randomBytes(6).toString("hex")}` }))
    );
    assert(adminRelease === "FORBIDDEN", `admin physical release ${adminRelease}`);
    report.B = {
      warnReservationWithoutPayment: { payments: paymentsA, material: rowA.material, pinnedPolicy: rowA.policy },
      blockApproval: { code: codeOf(blockApprove), state: blockRow, materials: blockReservation },
      releasePressure: {
        calls: pressure.length,
        succeeded: winners.length,
        sameReleaseId: releaseIds.size === 1,
        replays: winners.filter((r) => (r as { value: { applied: boolean } }).value.applied === false).length,
        losers,
      },
      releases: releasesA,
      consumeMovements: txAfter - txBefore,
      stock: stockAfter,
      adminRelease,
      settingsRestored: (await adminStaff.api.factorySettings.get()).approvalAdvanceGate,
      settingsBefore: settingsView.approvalAdvanceGate,
    };
    console.log("✓ warn reserved without payment, block refused approval, one release and one movement under 8 calls");

    // ── C. Concurrent confirmations of one payment ──────────────────────────────────────────────
    console.log("\n[C] two concurrent confirmations of one payment record one confirmation");
    const orderC = await insertOrder("draft");
    const recorded = await coord.api.advance.recordPayment({
      orderId: orderC,
      amountMinor: "30000",
      reference: "RH-C-1",
      idempotencyKey: crypto.randomUUID(),
    });
    const unconfirmed = await count(
      pool,
      "SELECT COUNT(*) AS c FROM order_payment_confirmations WHERE payment_id = ?",
      [recorded.paymentId]
    );
    assert(unconfirmed === 0, "recorded payment was confirmed on recording");
    const confirmRace = await Promise.all([
      outcome(adminStaff.api.advance.confirmPayment({ paymentId: recorded.paymentId })),
      outcome(adminStaff.api.advance.confirmPayment({ paymentId: recorded.paymentId, note: "تأكيد ثان" })),
    ]);
    const confirmations = await count(
      pool,
      "SELECT COUNT(*) AS c FROM order_payment_confirmations WHERE payment_id = ?",
      [recorded.paymentId]
    );
    const confirmAudits = await count(
      pool,
      `SELECT COUNT(*) AS c FROM audit_events
       WHERE event_type = 'order.payment.confirmed' AND JSON_EXTRACT(after_json, '$.paymentId') = ?`,
      [recorded.paymentId]
    );
    const fresh = confirmRace.filter((r) => r.status === "ok" && r.value.replayed === false).length;
    const replayed = confirmRace.filter((r) => r.status === "ok" && r.value.replayed === true).length;
    const raceErrors = confirmRace.filter((r) => r.status === "error").map((r) => (r as { code: string }).code);
    assert(confirmations === 1 && confirmAudits === 1, `confirmations ${confirmations}, audits ${confirmAudits}`);
    assert(fresh === 1 && fresh + replayed + raceErrors.length === 2, `confirm race ${JSON.stringify(confirmRace)}`);
    assert(raceErrors.every((code) => code === "CONFLICT"), `confirm race errors ${JSON.stringify(raceErrors)}`);
    const coordConfirm = codeOf(await outcome(coord.api.advance.confirmPayment({ paymentId: recorded.paymentId })));
    const salesConfirm = codeOf(await outcome(sales.api.advance.confirmPayment({ paymentId: recorded.paymentId })));
    assert(coordConfirm === "FORBIDDEN" && salesConfirm === "FORBIDDEN", "non-admin confirmation allowed");
    const totals = await count(
      pool,
      `SELECT COALESCE(SUM(p.amount_minor), 0) AS c FROM order_payments p
       JOIN order_payment_confirmations c ON c.payment_id = p.id WHERE p.door_order_id = ?`,
      [orderC]
    );
    assert(totals === 30000, `confirmed total ${totals}`);
    report.C = { fresh, replayed, raceErrors, confirmations, audits: confirmAudits, coordConfirm, salesConfirm, confirmedTotal: totals };
    console.log("✓ one confirmation, one audit; the other call replayed; non-admin refused");

    // ── D. Early commercial release ─────────────────────────────────────────────────────────────
    console.log("\n[D] early release by admin with a reason; refusals without reason or by other roles");
    async function producedOrder(paidMinor: number): Promise<number> {
      const orderId = await insertOrder();
      await adminStaff.api.orders.approve({ orderId });
      const payment = await coord.api.advance.recordPayment({
        orderId,
        amountMinor: String(paidMinor),
        reference: `RH-D-${orderId}`,
        idempotencyKey: crypto.randomUUID(),
      });
      await adminStaff.api.advance.confirmPayment({ paymentId: payment.paymentId });
      const t = Date.now();
      const woId = insertId(
        await exec(
          `INSERT INTO work_orders (order_id, wo_number, po_number, distributor_name, issued_at, start_date, due_date,
                                    wo_status, total_doors, created_at, updated_at)
           VALUES (?, ?, ?, 'بروفة', ?, '2026-11-01', '2026-11-30', 'completed', 1, ?, ?)`,
          [orderId, `WO-RH-${orderId}`, `PO-RH-${orderId}`, t, t, t]
        )
      );
      await exec(
        `INSERT INTO order_doors (order_id, door_number, door_code, model, width, height, created_at, updated_at)
         VALUES (?, 1, ?, 'WPC', 90, 210, ?, ?)`,
        [orderId, `D-RH-${orderId}-1`, t, t]
      );
      await exec(
        `INSERT INTO qc_inspections (order_number, qc_order_source, source_id, distributor_name, total_doors, qc_type,
                                     qc_result, inspector, inspected_at, created_at, updated_at)
         VALUES (?, 'door_order', ?, 'بروفة', 1, 'final', 'pass', 'بروفة', ?, ?, ?)`,
        [`WO-RH-${orderId}`, woId, t, t, t]
      );
      return orderId;
    }
    const orderD = await producedOrder(30000);
    const eligibility = await adminStaff.api.commercialRelease.eligibility({ orderId: orderD });
    assert(
      eligibility.canIssue === false && eligibility.canIssueBeforeFullPayment === true,
      `eligibility ${JSON.stringify(eligibility.ineligibilityReasons)}`
    );
    const reason = "العميل جهة حكومية والسداد بعد الاستلام";
    const attempts = {
      normalByCoordinator: codeOf(
        await outcome(coord.api.commercialRelease.issue({ orderId: orderD, idempotencyKey: crypto.randomUUID() }))
      ),
      earlyByCoordinator: codeOf(
        await outcome(
          coord.api.commercialRelease.issueBeforeFullPayment({ orderId: orderD, idempotencyKey: crypto.randomUUID(), reason })
        )
      ),
      earlyBySales: codeOf(
        await outcome(
          sales.api.commercialRelease.issueBeforeFullPayment({ orderId: orderD, idempotencyKey: crypto.randomUUID(), reason })
        )
      ),
      earlyByStock: codeOf(
        await outcome(
          stock.api.commercialRelease.issueBeforeFullPayment({ orderId: orderD, idempotencyKey: crypto.randomUUID(), reason })
        )
      ),
      adminEmptyReason: codeOf(
        await outcome(
          adminStaff.api.commercialRelease.issueBeforeFullPayment({ orderId: orderD, idempotencyKey: crypto.randomUUID(), reason: "" })
        )
      ),
      adminShortReason: codeOf(
        await outcome(
          adminStaff.api.commercialRelease.issueBeforeFullPayment({
            orderId: orderD,
            idempotencyKey: crypto.randomUUID(),
            reason: "قصير",
          })
        )
      ),
      // Below the router: the domain refuses a blank reason on its own as well.
      domainBlankReason: codeOf(
        await outcome(
          releaseMod.issueCommercialRelease(
            db,
            adminStaff.identity as never,
            { orderId: orderD, idempotencyKey: crypto.randomUUID() },
            "warn",
            { reason: "          " }
          )
        )
      ),
    };
    assert(attempts.normalByCoordinator === "CONFLICT", `normal release ${attempts.normalByCoordinator}`);
    assert(attempts.earlyByCoordinator === "FORBIDDEN", `coord early ${attempts.earlyByCoordinator}`);
    assert(attempts.earlyBySales === "FORBIDDEN", `sales early ${attempts.earlyBySales}`);
    assert(attempts.earlyByStock === "FORBIDDEN", `stock early ${attempts.earlyByStock}`);
    assert(attempts.adminEmptyReason === "BAD_REQUEST", `empty reason ${attempts.adminEmptyReason}`);
    assert(attempts.adminShortReason === "BAD_REQUEST", `short reason ${attempts.adminShortReason}`);
    assert(attempts.domainBlankReason === "BAD_REQUEST", `domain blank reason ${attempts.domainBlankReason}`);
    const releasesBefore = await count(pool, "SELECT COUNT(*) AS c FROM commercial_releases WHERE door_order_id = ?", [orderD]);
    assert(releasesBefore === 0, "a refused attempt wrote a release");

    const key = crypto.randomUUID();
    const issued = await adminStaff.api.commercialRelease.issueBeforeFullPayment({ orderId: orderD, idempotencyKey: key, reason });
    const replay = await adminStaff.api.commercialRelease.issueBeforeFullPayment({ orderId: orderD, idempotencyKey: key, reason });
    const secondKey = codeOf(
      await outcome(
        adminStaff.api.commercialRelease.issueBeforeFullPayment({ orderId: orderD, idempotencyKey: crypto.randomUUID(), reason })
      )
    );
    const releaseRow = await one<{ early: number; reason: string; paid: string; accepted: string; releasedBy: number }>(
      `SELECT released_before_full_payment AS early, override_reason AS reason, paid_total_minor AS paid,
              accepted_total_minor AS accepted, released_by_staff_user_id AS releasedBy
       FROM commercial_releases WHERE door_order_id = ?`,
      [orderD]
    );
    const releaseCount = await count(pool, "SELECT COUNT(*) AS c FROM commercial_releases WHERE door_order_id = ?", [orderD]);
    assert(issued.releasedBeforeFullPayment === true && issued.isRetry === false, `issued ${JSON.stringify(issued)}`);
    assert(replay.isRetry === true && replay.id === issued.id, "same-key retry did not replay");
    assert(secondKey === "CONFLICT", `second release ${secondKey}`);
    assert(releaseCount === 1, `releases ${releaseCount}`);
    assert(
      Number(releaseRow.early) === 1 && releaseRow.reason === reason && String(releaseRow.paid) === "30000" &&
        String(releaseRow.accepted) === "100000" && releaseRow.releasedBy === adminStaff.id,
      `release row ${JSON.stringify(releaseRow)}`
    );

    // Two admins racing with different keys on a fresh produced order: one release.
    const orderE = await producedOrder(20000);
    const race = await Promise.all([
      outcome(adminStaff.api.commercialRelease.issueBeforeFullPayment({ orderId: orderE, idempotencyKey: crypto.randomUUID(), reason })),
      outcome(adminStaff.api.commercialRelease.issueBeforeFullPayment({ orderId: orderE, idempotencyKey: crypto.randomUUID(), reason })),
    ]);
    const raceReleases = await count(pool, "SELECT COUNT(*) AS c FROM commercial_releases WHERE door_order_id = ?", [orderE]);
    assert(raceReleases === 1 && race.filter((r) => r.status === "ok").length === 1, `release race ${JSON.stringify(race)}`);

    // Setting = forbidden: admin is refused too.
    const orderF = await producedOrder(20000);
    await saveSettings({ releaseBeforeFullPayment: "forbidden" });
    const forbidden = codeOf(
      await outcome(
        adminStaff.api.commercialRelease.issueBeforeFullPayment({ orderId: orderF, idempotencyKey: crypto.randomUUID(), reason })
      )
    );
    await saveSettings({ releaseBeforeFullPayment: "admin_with_reason" });
    const forbiddenReleases = await count(pool, "SELECT COUNT(*) AS c FROM commercial_releases WHERE door_order_id = ?", [orderF]);
    assert(forbidden === "FORBIDDEN" && forbiddenReleases === 0, `forbidden setting ${forbidden}/${forbiddenReleases}`);
    const earlyAudits = await count(
      pool,
      `SELECT COUNT(*) AS c FROM audit_events WHERE entity_id IN (?, ?) AND after_json LIKE '%releasedBeforeFullPayment%'`,
      [orderD, orderE]
    );
    report.D = {
      eligibility: { canIssue: eligibility.canIssue, canIssueBeforeFullPayment: eligibility.canIssueBeforeFullPayment },
      refusals: attempts,
      issued: { early: Number(releaseRow.early), paid: releaseRow.paid, accepted: releaseRow.accepted, reasonStored: releaseRow.reason === reason },
      sameKeyReplay: replay.isRetry,
      secondKey,
      race: race.map(codeOf),
      raceReleases,
      forbiddenSetting: forbidden,
      earlyAudits,
    };
    console.log("✓ admin released early with a reason; every refusal held; one release per order under a race");
    console.log("\n✓ PHASE 2 WORKFLOW REHEARSAL PASSED");
  } catch (error) {
    failure = error;
  } finally {
    await appPool?.end().catch(() => undefined);
    await admin.query(`DROP DATABASE IF EXISTS \`${NAME}\``);
    const left = await count(admin, "SELECT COUNT(*) AS c FROM information_schema.schemata WHERE schema_name = ?", [NAME]);
    const after = await labSnapshot(admin);
    await admin.end();
    report.after = after;
    report.disposableDropped = left === 0;
    report.labUnchanged = JSON.stringify(before) === JSON.stringify(after);
    console.log(JSON.stringify(report, null, 2));
    if (failure) throw failure;
    if (!report.disposableDropped || !report.labUnchanged) throw new Error("lab database changed or disposable database remains");
  }
}

main().catch((error) => {
  console.error(redact(error instanceof Error ? error.stack ?? error.message : String(error), endpointForRedaction));
  process.exitCode = 1;
});
