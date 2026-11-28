/**
 * Disposable MySQL rehearsal for payment idempotency.
 *
 * This process never reads the application DATABASE_URL and never opens
 * sindian_doors. It connects only to an explicit loopback URL whose published
 * port belongs to the isolated local staging container `sindian-local-mysql`
 * (see rehearsal-target.ts), and never opens sindian_doors_staging.
 * CREATE DATABASE and DROP DATABASE run only for names this process created.
 */
import { execSync } from "node:child_process";
import crypto from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, mkdirSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import mysql from "mysql2/promise";
import { drizzle } from "drizzle-orm/mysql2";
import { migrate } from "drizzle-orm/mysql2/migrator";

const BLOCKED = "MYSQL REHEARSAL BLOCKED — UNSAFE TEST TARGET";
const ALLOWED_CONTAINER = "sindian-local-mysql";
const FORBIDDEN_CONTAINERS = new Set(["sindian-mysql", "hasaad-mysql"]);
const FORBIDDEN_DATABASE = "sindian_doors";
const LAB_DATABASE = "sindian_doors_staging";
const ENV_KEY = "REHEARSAL_MYSQL_URL";

const runId = crypto.randomBytes(8).toString("hex");
const mainName = `sindian_rh_pay_${runId}`;
const upgradeName = `sindian_rh_pay_${runId}_up`;
const owned = new Set<string>();
let createdUser: string | null = null;

function failClosed(message: string): never {
  console.error(BLOCKED);
  console.error(message);
  process.exit(2);
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function sanitizeDiagnosticText(value: string): string {
  return value
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "[uuid]")
    .replace(/mysql:\/\/\S+/gi, "[redacted-url]")
    .replace(/\s+/g, " ")
    .slice(0, 240);
}

function constraintName(message: string): string | null {
  const match = /for key '([^']+)'/i.exec(message);
  if (!match) return null;
  return match[1].replace(/[0-9a-f-]{16,}/gi, "[uuid]");
}

/** Walks the thrown value only. Does not print SQL text or parameter values. */
function errorChain(error: unknown): Array<{
  class: string;
  code: string | null;
  errno: number | null;
  sqlState: string | null;
  constraint: string | null;
  message: string | null;
}> {
  const chain = [];
  const queue: unknown[] = [error];
  const seen = new Set<unknown>();
  while (queue.length > 0 && chain.length < 5) {
    const current = queue.shift();
    if (!current || typeof current !== "object" || seen.has(current)) continue;
    seen.add(current);
    const record = current as {
      code?: unknown;
      errno?: unknown;
      sqlState?: unknown;
      message?: unknown;
      cause?: unknown;
    };
    const rawMessage = typeof record.message === "string" ? record.message : null;
    const message =
      rawMessage == null
        ? null
        : /failed query:|\b(insert|select|update|delete)\b/i.test(rawMessage)
          ? "[sql-omitted]"
          : sanitizeDiagnosticText(rawMessage);
    chain.push({
      class: current instanceof Error ? current.name : "object",
      code: typeof record.code === "string" ? record.code : null,
      errno: typeof record.errno === "number" ? record.errno : null,
      sqlState: typeof record.sqlState === "string" ? record.sqlState : null,
      constraint: message ? constraintName(message) : null,
      message,
    });
    if ("cause" in record) queue.push(record.cause);
  }
  return chain;
}

function namePattern(name: string): boolean {
  return name === mainName || name === upgradeName;
}

function quoteNew(name: string): string {
  if (!namePattern(name) || name === FORBIDDEN_DATABASE || name === LAB_DATABASE || owned.has(name)) {
    failClosed(`refusing to create database name ${name}`);
  }
  return `\`${name}\``;
}

function quoteOwned(name: string): string {
  if (!owned.has(name) || !namePattern(name) || name === FORBIDDEN_DATABASE || name === LAB_DATABASE) {
    failClosed(`refusing destructive SQL for ${name}`);
  }
  return `\`${name}\``;
}

function quoteRunUser(name: string): string {
  if (!/^pr_[a-f0-9]{16}$/.test(name)) failClosed("refusing unexpected rehearsal user name");
  return `'${name}'@'%'`;
}

const REHEARSAL_HOST = "127.0.0.1";
const REHEARSAL_PORT = 3318;

export type RehearsalTcpTarget = {
  host: typeof REHEARSAL_HOST;
  port: typeof REHEARSAL_PORT;
  user: string;
  password: string;
};

/**
 * Accepts only mysql://user:password@127.0.0.1:3318/ with no database path,
 * query string, fragment, or transport override. Does not open a connection.
 */
export function inspectRehearsalTarget(
  raw: string
): { ok: true; target: RehearsalTcpTarget } | { ok: false; reason: string } {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return { ok: false, reason: "invalid-url" };
  }
  if (parsed.protocol !== "mysql:") return { ok: false, reason: "protocol" };
  if (parsed.hash) return { ok: false, reason: "fragment" };
  if (parsed.search) return { ok: false, reason: "query" };
  if (parsed.hostname !== REHEARSAL_HOST) return { ok: false, reason: "host" };
  if (parsed.port !== String(REHEARSAL_PORT)) return { ok: false, reason: "port" };
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
  if (database) return { ok: false, reason: "database-path" };
  const user = decodeURIComponent(parsed.username);
  const password = decodeURIComponent(parsed.password);
  if (!user || !password) return { ok: false, reason: "credentials" };
  if (user.length > 64 || /[\u0000\r\n]/.test(user) || /[\u0000\r\n]/.test(password)) {
    return { ok: false, reason: "credentials" };
  }
  return { ok: true, target: { host: REHEARSAL_HOST, port: REHEARSAL_PORT, user, password } };
}

function tcpOptions(
  target: RehearsalTcpTarget,
  user: string,
  password: string,
  database?: string
): mysql.ConnectionOptions {
  if (target.host !== REHEARSAL_HOST || target.port !== REHEARSAL_PORT) {
    failClosed("refusing a non-canonical rehearsal endpoint");
  }
  if (database !== undefined && (database === FORBIDDEN_DATABASE || !owned.has(database))) {
    failClosed("refusing a connection database that this run does not own");
  }
  return {
    host: REHEARSAL_HOST,
    port: REHEARSAL_PORT,
    user,
    password,
    charset: "utf8mb4",
    ...(database ? { database } : {}),
  };
}

function ownedDatabaseUrl(user: string, password: string, database: string): string {
  if (!owned.has(database) || database === FORBIDDEN_DATABASE) {
    failClosed("refusing to publish an unowned database url");
  }
  return `mysql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${REHEARSAL_HOST}:${REHEARSAL_PORT}/${database}`;
}

function assertDockerPort(port: number): void {
  const listing = execSync('docker ps --format "{{.Names}}\t{{.Ports}}"', { encoding: "utf8" });
  const holders = listing
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.includes(`:${port}->`));
  if (holders.length !== 1) failClosed(`port ${port} is not published by exactly one running container`);
  const [name, ports] = holders[0].split("\t");
  if (FORBIDDEN_CONTAINERS.has(name) || name !== ALLOWED_CONTAINER) {
    failClosed(`port ${port} belongs to ${name}, not ${ALLOWED_CONTAINER}`);
  }
  if (!ports.includes(`127.0.0.1:${port}->3306/tcp`)) {
    failClosed("rehearsal port is not bound to loopback only");
  }
  if (ports.includes("0.0.0.0:") || ports.includes("[::]:")) {
    failClosed("rehearsal container publishes a non-loopback address");
  }
}

async function assertNoRealDatabase(conn: mysql.Connection): Promise<void> {
  const [rows] = await conn.query("SHOW DATABASES");
  const names = (rows as Array<{ Database: string }>).map((row) => row.Database);
  if (names.includes(FORBIDDEN_DATABASE)) {
    failClosed("the connected server already contains the real application database");
  }
}

async function createOwned(conn: mysql.Connection, name: string): Promise<void> {
  const quoted = quoteNew(name);
  const [existing] = await conn.query(
    "SELECT SCHEMA_NAME AS name FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?",
    [name]
  );
  if ((existing as unknown[]).length > 0) failClosed(`database ${name} already exists`);
  await conn.query(`CREATE DATABASE ${quoted} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  owned.add(name);
}

async function dropOwned(conn: mysql.Connection): Promise<void> {
  for (const name of [...owned]) {
    await conn.query(`DROP DATABASE ${quoteOwned(name)}`);
    owned.delete(name);
  }
  if (createdUser) {
    await conn.query(`DROP USER IF EXISTS ${quoteRunUser(createdUser)}`);
    createdUser = null;
  }
}

function ownedPoolOptions(
  target: RehearsalTcpTarget,
  user: string,
  password: string,
  database: string
): mysql.PoolOptions {
  return tcpOptions(target, user, password, database);
}

async function currentDatabase(conn: mysql.Connection | mysql.Pool): Promise<string> {
  const [rows] = await conn.query("SELECT DATABASE() AS db");
  const name = (rows as Array<{ db: string | null }>)[0]?.db;
  if (!name || !owned.has(name)) throw new Error("connection is not inside an owned rehearsal database");
  return name;
}

function insertId(result: unknown): number {
  const header = Array.isArray(result) ? result[0] : result;
  const id = Number((header as { insertId?: number } | undefined)?.insertId);
  assert(Number.isInteger(id) && id > 0, "insert id missing");
  return id;
}

async function count(conn: mysql.Connection | mysql.Pool, query: string, params: unknown[] = []): Promise<number> {
  await currentDatabase(conn);
  const [rows] = await conn.query(query, params);
  return Number((rows as Array<{ c: number | string }>)[0]?.c);
}

async function main(): Promise<void> {
  console.log("=== SINDEAN PAYMENT IDEMPOTENCY REHEARSAL ===");
  console.log(`Run ${runId}. CREATE/DROP are limited to ${mainName} and ${upgradeName}.`);
  const raw = process.env[ENV_KEY];
  if (!raw) failClosed(`${ENV_KEY} is required`);
  const inspected = inspectRehearsalTarget(raw);
  if (!inspected.ok) failClosed(`rehearsal URL rejected: ${inspected.reason}`);
  const target = inspected.target;
  if (process.env.DATABASE_URL) {
    try {
      const app = new URL(process.env.DATABASE_URL);
      if (app.hostname === REHEARSAL_HOST && app.port === String(REHEARSAL_PORT)) {
        failClosed("rehearsal target is the same endpoint as DATABASE_URL");
      }
    } catch {
      failClosed("DATABASE_URL is present but not parseable");
    }
  }
  assertDockerPort(target.port);

  const admin = await mysql.createConnection(tcpOptions(target, target.user, target.password));
  try {
    await assertNoRealDatabase(admin);
    await createOwned(admin, mainName);
    await createOwned(admin, upgradeName);

    // The rehearsal account is already confined to sindian_rh_* databases (plus read-only
    // access to the lab database), so app pools reuse it rather than a per-run user.

    const journal = JSON.parse(readFileSync("drizzle/migrations/meta/_journal.json", "utf8")) as {
      entries: Array<{ idx: number }>;
    };
    const fullCount = journal.entries.length;
    const upgradeOptions = ownedPoolOptions(target, target.user, target.password, upgradeName);
    const mainOptions = ownedPoolOptions(target, target.user, target.password, mainName);

    console.log("\n[Upgrade] 0010 with historical NULL keys, then 0011");
    const tempDir = mkdtempSync(join(tmpdir(), "sindian-mig-0010-"));
    try {
      const metaDir = join(tempDir, "meta");
      mkdirSync(metaDir, { recursive: true });
      for (const file of readdirSync("drizzle/migrations")) {
        if (file.endsWith(".sql") && !file.startsWith("0011")) {
          copyFileSync(join("drizzle/migrations", file), join(tempDir, file));
        }
      }
      writeFileSync(
        join(metaDir, "_journal.json"),
        JSON.stringify({ ...journal, entries: journal.entries.filter((entry) => entry.idx <= 10) }, null, 2)
      );
      const upPool = mysql.createPool(upgradeOptions);
      try {
        await migrate(drizzle(upPool), { migrationsFolder: tempDir });
        await currentDatabase(upPool);
        const now = Date.now();
        const staff = insertId(
          await upPool.query(
            `INSERT INTO staff_users (name, login_name, password_hash, is_active, created_at, updated_at)
             VALUES ('منسق', ?, 'hash', 1, ?, ?)`,
            [`up-${runId}`, now, now]
          )
        );
        const order = insertId(
          await upPool.query(
            `INSERT INTO door_orders (
               customer_name, customer_phone, product_id, product_name, selections, sub_selections,
               canonical_number, commercial_status, material_state, accepted_total_minor,
               payment_status_order, status, created_at, updated_at
             ) VALUES ('عميل تاريخي', '0500000099', 'P1', 'باب', '{}', '{}', ?, 'approved', 'pending_materials', 9000, 'unpaid', 'confirmed', ?, ?)`,
            [`SD-UP-${runId.slice(0, 6)}`, now, now]
          )
        );
        const historical = [
          { amount: 1500, reference: "HIST-1" },
          { amount: 2500, reference: "HIST-2" },
        ];
        for (const row of historical) {
          await upPool.query(
            `INSERT INTO order_payments (door_order_id, amount_minor, reference, recorded_by_staff_user_id, received_at, created_at)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [order, row.amount, row.reference, staff, now, now]
          );
        }
        const before = await upPool.query(
          `SELECT id, door_order_id, amount_minor, reference, recorded_by_staff_user_id, received_at, created_at
           FROM order_payments WHERE door_order_id = ? ORDER BY id`,
          [order]
        );
        await migrate(drizzle(upPool), { migrationsFolder: "drizzle/migrations" });
        const [after] = await upPool.query(
          `SELECT id, door_order_id, amount_minor, reference, recorded_by_staff_user_id, received_at, created_at, idempotency_key
           FROM order_payments WHERE door_order_id = ? ORDER BY id`,
          [order]
        );
        const beforeRows = (before as unknown as [Array<Record<string, unknown>>])[0];
        const afterRows = after as Array<Record<string, unknown>>;
        assert(beforeRows.length === 2 && afterRows.length === 2, "historical payment count changed");
        for (let i = 0; i < beforeRows.length; i += 1) {
          for (const field of ["id", "door_order_id", "amount_minor", "reference", "recorded_by_staff_user_id", "received_at", "created_at"]) {
            assert(String(afterRows[i][field]) === String(beforeRows[i][field]), `historical ${field} changed`);
          }
          assert(afterRows[i].idempotency_key == null, "historical idempotency key was not preserved as NULL");
        }
        console.log("✓ Historical payments survived 0011 with NULL idempotency keys and unchanged contents");
      } finally {
        await upPool.end();
      }
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }

    console.log("\n[Fresh] migrate through the current journal");
    const migPool = mysql.createPool(mainOptions);
    try {
      await migrate(drizzle(migPool), { migrationsFolder: "drizzle/migrations" });
      const first = await count(migPool, "SELECT COUNT(*) AS c FROM __drizzle_migrations");
      await migrate(drizzle(migPool), { migrationsFolder: "drizzle/migrations" });
      const second = await count(migPool, "SELECT COUNT(*) AS c FROM __drizzle_migrations");
      assert(first === fullCount && second === fullCount, `migration count ${first}/${second}, expected ${fullCount}`);
    } finally {
      await migPool.end();
    }

    process.env.DATABASE_URL = ownedDatabaseUrl(target.user, target.password, mainName);
    // Attach the InnoDB cause to mapped conflicts so scenario B can prove deadlock vs mismatch.
    process.env.PAYMENT_REHEARSAL_DIAGNOSTICS = "1";
    const dbMod = await import("../server/db.ts");
    const advanceMod = await import("../server/advance-payment.ts");
    const pool = dbMod.pool;
    try {
      await currentDatabase(pool);
      const now = Date.now();
      async function exec(query: string, params: unknown[] = []) {
        await currentDatabase(pool);
        const [result] = await pool.query(query, params);
        return result;
      }
      const staffId = insertId(
        await exec(
          `INSERT INTO staff_users (name, login_name, password_hash, is_active, created_at, updated_at)
           VALUES ('منسق', ?, 'hash', 1, ?, ?)`,
          [`coord-${runId}`, now, now]
        )
      );
      await exec(`INSERT INTO staff_user_roles (user_id, role) VALUES (?, 'sales_coordinator'), (?, 'admin')`, [
        staffId,
        staffId,
      ]);
      await exec(
        `INSERT INTO advance_policies (required_advance_bps, published_by_staff_user_id, published_at, is_current)
         VALUES (5000, ?, ?, 1)`,
        [staffId, now]
      );
      const lineageId = insertId(
        await exec(
          `INSERT INTO bom_lineages (lineage_code, scope_kind, scope_key, created_by_staff_user_id, created_at)
           VALUES (?, 'factory', 'factory', ?, ?)`,
          [`lineage-${runId}`, staffId, now]
        )
      );
      const ruleSetId = insertId(
        await exec(
          `INSERT INTO bom_rule_sets (lineage_id, name, version, rule_set_status, created_by_staff_user_id, published_by_staff_user_id, published_at, created_at, updated_at)
           VALUES (?, 'Rules', 1, 'published', ?, ?, ?, ?, ?)`,
          [lineageId, staffId, staffId, now, now, now]
        )
      );
      async function makeOrder(canonical: string, total: number): Promise<number> {
        return insertId(
          await exec(
            `INSERT INTO door_orders (
               customer_name, customer_phone, product_id, product_name, selections, sub_selections,
               canonical_number, commercial_status, material_state, accepted_total_minor, approved_bom_rule_set_id,
               payment_status_order, status, created_at, updated_at
             ) VALUES ('عميل', '0500000000', 'P1', 'باب', '{}', '{}', ?, 'approved', 'pending_materials', ?, ?, 'unpaid', 'confirmed', ?, ?)`,
            [canonical, total, ruleSetId, now, now]
          )
        );
      }

      const orderA = await makeOrder(`SD-A-${runId.slice(0, 8)}`, 100000);
      const orderB = await makeOrder(`SD-B-${runId.slice(0, 8)}`, 200000);
      const orderC = await makeOrder(`SD-C-${runId.slice(0, 8)}`, 100000);
      const orderD = await makeOrder(`SD-D-${runId.slice(0, 8)}`, 100000);
      const orderSettle = await makeOrder(`SD-E-${runId.slice(0, 8)}`, 200000);

      console.log("\n[A] same order, same key, concurrent");
      const keyA = crypto.randomUUID();
      const [a1, a2] = await Promise.all([
        advanceMod.recordConfirmedPayment(staffId, orderA, 15000, "CONCURRENT", keyA),
        advanceMod.recordConfirmedPayment(staffId, orderA, 15000, "CONCURRENT", keyA),
      ]);
      assert(a1.paymentId === a2.paymentId, "same-key race created two payments");
      assert([a1.replayed, a2.replayed].filter(Boolean).length === 1, "expected one original and one replay");
      assert((await count(pool, "SELECT COUNT(*) AS c FROM order_payments WHERE idempotency_key = ?", [keyA])) === 1, "duplicate row");
      assert(
        (await count(
          pool,
          "SELECT COUNT(*) AS c FROM audit_events WHERE JSON_UNQUOTE(JSON_EXTRACT(after_json, '$.idempotencyKey')) = ?",
          [keyA]
        )) === 1,
        "duplicate audit"
      );
      console.log("✓ One payment and one audit");

      console.log("\n[B] different orders, same key, concurrent");
      const keyB = crypto.randomUUID();
      const raced = await Promise.allSettled([
        advanceMod.recordConfirmedPayment(staffId, orderA, 1000, "CROSS", keyB),
        advanceMod.recordConfirmedPayment(staffId, orderB, 1000, "CROSS", keyB),
      ]);
      const won = raced.filter((item) => item.status === "fulfilled");
      const lost = raced.filter((item) => item.status === "rejected");
      assert(won.length === 1 && lost.length === 1, "cross-order race did not yield one winner");
      const lostError = (lost[0] as PromiseRejectedResult).reason;
      const winner = (won[0] as PromiseFulfilledResult<{
        paymentId: number;
        orderId: number;
        replayed: boolean;
        amountMinor: string;
      }>).value;
      const paymentRows = await count(pool, "SELECT COUNT(*) AS c FROM order_payments WHERE idempotency_key = ?", [keyB]);
      const auditRows = await count(
        pool,
        "SELECT COUNT(*) AS c FROM audit_events WHERE JSON_UNQUOTE(JSON_EXTRACT(after_json, '$.idempotencyKey')) = ?",
        [keyB]
      );
      const loserChain = errorChain(lostError);
      const duplicateKeyRecoveryReached = loserChain.some(
        (part) =>
          part.message?.includes("مفتاح عدم التكرار") === true ||
          part.message?.includes("تعذر تحديد الدفعة المطابقة") === true
      );
      console.log(
        "Scenario B diagnostic",
        JSON.stringify({
          winner: {
            paymentId: winner.paymentId,
            replayed: winner.replayed,
            amountMinor: winner.amountMinor,
          },
          loser: loserChain,
          paymentRows,
          auditRows,
          duplicateKeyRecoveryReached,
        })
      );
      const lostMessage = loserChain[0]?.message ?? "";
      const payloadMismatch = lostMessage.includes("مفتاح عدم التكرار");
      const verifiedDeadlock = loserChain.some(
        (part) => part.errno === 1213 || part.code === "ER_LOCK_DEADLOCK"
      );
      const genericConflict =
        loserChain[0]?.code === "CONFLICT" && lostMessage.includes("تعارض في عملية الدفعة المقدمة");
      let scenarioBranch: "payload-mismatch" | "deadlock-1213";
      if (payloadMismatch && loserChain[0]?.code === "CONFLICT") scenarioBranch = "payload-mismatch";
      else if (verifiedDeadlock && genericConflict) scenarioBranch = "deadlock-1213";
      else assert(false, "loser conflict was not a proven payload mismatch or deadlock");
      assert(winner.replayed === false, "cross-order winner must be the inserted payment, not a replay");
      assert(winner.orderId === orderA || winner.orderId === orderB, "winner receipt names an unrelated order");
      await currentDatabase(pool);
      const [ownerRows] = await pool.query(
        "SELECT door_order_id AS id FROM order_payments WHERE idempotency_key = ?",
        [keyB]
      );
      const storedOrderId = Number((ownerRows as Array<{ id: number | string }>)[0]?.id);
      assert(storedOrderId === winner.orderId, "stored payment order does not match the winning receipt");
      assert(paymentRows === 1, "cross-order duplicate row");
      assert(auditRows === 1, "cross-order duplicate audit");
      console.log(`✓ Scenario B branch: ${scenarioBranch}. One payment, one audit, loser rejected.`);

      console.log("\n[C] different keys approaching the accepted total");
      const settled = await Promise.allSettled([
        advanceMod.recordConfirmedPayment(staffId, orderC, 50000, "HALF-1", crypto.randomUUID()),
        advanceMod.recordConfirmedPayment(staffId, orderC, 50000, "HALF-2", crypto.randomUUID()),
      ]);
      assert(settled.every((item) => item.status === "fulfilled"), "exact halves should both commit");
      const over = await Promise.allSettled([
        advanceMod.recordConfirmedPayment(staffId, orderD, 60000, "OVER-1", crypto.randomUUID()),
        advanceMod.recordConfirmedPayment(staffId, orderD, 60000, "OVER-2", crypto.randomUUID()),
      ]);
      assert(over.filter((item) => item.status === "fulfilled").length === 1, "over-balance pair committed twice");
      const paidC = await count(pool, "SELECT COALESCE(SUM(amount_minor), 0) AS c FROM order_payments WHERE door_order_id = ?", [orderC]);
      const paidD = await count(pool, "SELECT COALESCE(SUM(amount_minor), 0) AS c FROM order_payments WHERE door_order_id = ?", [orderD]);
      assert(paidC === 100000 && paidD === 60000, `balance invariant failed: ${paidC}, ${paidD}`);
      console.log("✓ Paid totals stayed within the accepted contractual total");

      console.log("\n[E/F] replay after a lost response, full settlement, and cancellation");
      const keyE = crypto.randomUUID();
      const original = await advanceMod.recordConfirmedPayment(staffId, orderSettle, 40000, "LOST", keyE);
      const replay = await advanceMod.recordConfirmedPayment(staffId, orderSettle, 40000, "LOST", keyE);
      assert(replay.paymentId === original.paymentId && replay.replayed === true, "lost-response replay failed");
      const closing = crypto.randomUUID();
      await advanceMod.recordConfirmedPayment(staffId, orderSettle, 160000, "CLOSE", closing);
      const afterPaid = await advanceMod.recordConfirmedPayment(staffId, orderSettle, 40000, "LOST", keyE);
      assert(afterPaid.replayed === true && afterPaid.paymentId === original.paymentId, "replay after settlement failed");
      await exec("UPDATE door_orders SET commercial_status = 'cancelled' WHERE id = ?", [orderSettle]);
      const afterCancel = await advanceMod.recordConfirmedPayment(staffId, orderSettle, 40000, "LOST", keyE);
      assert(afterCancel.replayed === true && afterCancel.paymentId === original.paymentId, "replay after cancellation failed");
      console.log("✓ Replay returned the original receipt after settlement and cancellation");

      console.log("\n[H] append-only triggers");
      let updateBlocked = false;
      try {
        await exec("UPDATE order_payments SET amount_minor = 1 WHERE id = ?", [original.paymentId]);
      } catch (error) {
        updateBlocked = String((error as Error).message).includes("append-only");
      }
      let deleteBlocked = false;
      try {
        await exec("DELETE FROM order_payments WHERE id = ?", [original.paymentId]);
      } catch (error) {
        deleteBlocked = String((error as Error).message).includes("append-only");
      }
      assert(updateBlocked && deleteBlocked, "append-only triggers did not block mutation");
      console.log("✓ Append-only triggers blocked UPDATE and DELETE");
      console.log("\n✓ REHEARSAL SCENARIOS PASSED");
    } finally {
      await pool.end();
    }
  } finally {
    await dropOwned(admin);
    await admin.end();
    console.log(`Cleanup removed only databases created by run ${runId}.`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(join(process.argv[1])).href) {
  main().catch((error) => {
    const chain = errorChain(error).map((part) => ({
      class: part.class,
      code: part.code,
      errno: part.errno,
      sqlState: part.sqlState,
    }));
    console.error("REHEARSAL FAILED", JSON.stringify({ scenario: "unhandled", chain }));
    process.exit(1);
  });
}
