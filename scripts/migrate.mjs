#!/usr/bin/env node
/**
 * scripts/migrate.mjs — Automated Staging & Production Migration Runner
 *
 * Reads DATABASE_URL from environment, connects using mysql2,
 * and executes Drizzle migrations from ./drizzle/migrations using the
 * authoritative journal in ./drizzle/migrations/meta/_journal.json.
 */
import { resolve } from "path";
import { fileURLToPath } from "url";
import mysql from "mysql2/promise";
import { drizzle } from "drizzle-orm/mysql2";
import { migrate } from "drizzle-orm/mysql2/migrator";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const migrationsFolder = resolve(__dirname, "..", "drizzle", "migrations");

async function runMigrations() {
  const url = process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL;
  if (!url) {
    console.error("❌ [MIGRATE] Error: MIGRATION_DATABASE_URL or DATABASE_URL environment variable is required.");
    process.exit(1);
  }

  console.log("[MIGRATE] Connecting to MySQL database...");
  const pool = mysql.createPool({
    uri: url,
    multipleStatements: true,
  });

  try {
    const db = drizzle(pool);
    console.log(`[MIGRATE] Applying migrations from: ${migrationsFolder}`);
    await migrate(db, { migrationsFolder });
    console.log("✅ [MIGRATE] All migrations applied successfully.");
  } catch (error) {
    console.error("❌ [MIGRATE] Migration execution failed:", error);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

runMigrations().catch((err) => {
  console.error("❌ [MIGRATE] Unexpected fatal error:", err);
  process.exit(1);
});
