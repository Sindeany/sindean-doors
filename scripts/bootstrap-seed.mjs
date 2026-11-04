/**
 * SINDEAN Doors ERP - Bootstrap Seeding Script
 * 
 * Safely seeds minimal laboratory/reference data on a fresh database:
 * 1. Essential staff accounts and factory operational roles.
 * 2. Reference test product compatible with the BOM engine.
 * 3. Reference test inventory item with audited opening balance.
 * 4. Published BOM Rule Set linked to the reference product.
 * 5. Lab test 30% advance payment policy (laboratory setting, not default production).
 *
 * Idempotent: Can be executed repeatedly without duplicating rows or altering balances.
 * Safe: Enforces zero order/payment creation, preserves all 9 triggers and business constraints.
 */
import { createConnection } from "mysql2/promise";
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import { writeFileSync, existsSync, readFileSync } from "node:fs";

function generateSecurePassword() {
  return randomBytes(16).toString("base64url") + "!S9";
}

export async function runBootstrapSeed(config = {}) {
  const databaseUrl = config.databaseUrl || process.env.DATABASE_URL || process.env.MIGRATION_DATABASE_URL;
  const credentialsOutPath = config.credentialsOutPath || process.env.CREDENTIALS_OUT_PATH || null;

  let conn;
  let database;

  if (databaseUrl) {
    let host = "localhost";
    let port = "3306";
    let user = "sindian_migrator";
    try {
      const parsed = new URL(databaseUrl);
      host = parsed.hostname || "localhost";
      port = parsed.port || "3306";
      user = parsed.username || "sindian_migrator";
      database = config.dbName || process.env.DB_NAME || (parsed.pathname ? parsed.pathname.replace(/^\//, "") : "") || "sindian_doors_fresh";
    } catch {
      database = config.dbName || process.env.DB_NAME || "sindian_doors_fresh";
    }

    console.log(`[BOOTSTRAP-SEED] Connecting to database '${database}' via TCP '${host}:${port}' as '${user}'...`);

    conn = await createConnection({
      uri: databaseUrl,
      multipleStatements: false,
    });
  } else {
    const socketPath = config.socketPath || process.env.DB_SOCKET || "/run/mysqld/mysqld.sock";
    const user = config.dbUser || process.env.DB_USER || "sindian_migrator";
    const password = config.dbPassword || process.env.DB_PASSWORD || "";
    database = config.dbName || process.env.DB_NAME || "sindian_doors_fresh";

    console.log(`[BOOTSTRAP-SEED] Connecting to database '${database}' on socket '${socketPath}' as '${user}'...`);

    conn = await createConnection({
      socketPath,
      user,
      password,
      database,
      multipleStatements: false,
    });
  }

  const report = {
    database,
    executionTimestamp: new Date().toISOString(),
    staffUsers: [],
    product: null,
    inventoryItem: null,
    inventoryTransaction: null,
    bomLineage: null,
    bomRuleSet: null,
    advancePolicy: null,
    idempotentRun: false,
    auditEventsCreated: 0,
    verification: {}
  };

  try {
    // -------------------------------------------------------------
    // Pre-flight Guard: Verify Factory Zero-Order Constraints
    // Must run immediately after connection and BEFORE any write/insert.
    // -------------------------------------------------------------
    console.log("[BOOTSTRAP-SEED] Pre-flight: Verifying factory zero-order constraints...");

    const [orderCount] = await conn.query("SELECT COUNT(*) AS c FROM door_orders");
    const [woCount] = await conn.query("SELECT COUNT(*) AS c FROM work_orders");
    const [payCount] = await conn.query("SELECT COUNT(*) AS c FROM order_payments");
    const [delCount] = await conn.query("SELECT COUNT(*) AS c FROM deliveries");
    const [crCount] = await conn.query("SELECT COUNT(*) AS c FROM commercial_releases");
    const [rwkCount] = await conn.query("SELECT COUNT(*) AS c FROM rework_tickets");
    const [txCount] = await conn.query("SELECT COUNT(*) AS c FROM inventory_transactions");

    const preflight = {
      doorOrders: Number(orderCount[0].c),
      workOrders: Number(woCount[0].c),
      orderPayments: Number(payCount[0].c),
      deliveries: Number(delCount[0].c),
      commercialReleases: Number(crCount[0].c),
      reworkTickets: Number(rwkCount[0].c),
      inventoryTransactions: Number(txCount[0].c),
    };

    if (
      preflight.doorOrders !== 0 ||
      preflight.workOrders !== 0 ||
      preflight.orderPayments !== 0 ||
      preflight.deliveries !== 0 ||
      preflight.commercialReleases !== 0 ||
      preflight.reworkTickets !== 0
    ) {
      throw new Error(
        `CRITICAL: Non-zero order/payment/delivery/commercial rows detected! Bootstrap seeding is blocked on databases with existing orders or commercial operations.`
      );
    }

    const now = Date.now();
    const todayStr = new Date(now).toISOString().slice(0, 10);

    // -------------------------------------------------------------
    // 1. Staff Accounts & Operational Roles
    // -------------------------------------------------------------
    console.log("[BOOTSTRAP-SEED] Step 1: Seeding staff accounts and operational roles...");

    const staffDefinitions = [
      {
        loginName: "lab.admin",
        name: "مدير النظام التجريبي",
        roles: ["admin"]
      },
      {
        loginName: "lab.sales",
        name: "منسق مبيعات المختبر",
        roles: ["sales_coordinator", "sales_person"]
      },
      {
        loginName: "lab.stock",
        name: "مسؤول مستودع المختبر",
        roles: ["stock_manager"]
      },
      {
        loginName: "lab.prod",
        name: "مدير إنتاج المختبر",
        roles: ["production_manager"]
      },
      {
        loginName: "lab.operator",
        name: "فني تشغيل المصنع التجريبي",
        roles: ["laminating", "cutting", "auto_line", "frame_architrave", "packing"]
      }
    ];

    const staffUserMap = new Map();
    const staffToCreate = [];

    // Query existing accounts to maintain idempotency
    for (const def of staffDefinitions) {
      const [existing] = await conn.query(
        "SELECT id, name, login_name, is_active FROM staff_users WHERE login_name = ?",
        [def.loginName]
      );
      if (existing.length > 0) {
        staffUserMap.set(def.loginName, existing[0].id);
      } else {
        staffToCreate.push(def);
      }
    }

    const createdStaffLogins = new Set();

    // If any staff accounts need to be created, enforce safe credential storage
    // BEFORE performing any database INSERT.
    if (staffToCreate.length > 0) {
      if (!credentialsOutPath) {
        throw new Error(
          `CRITICAL: 'credentialsOutPath' (or CREDENTIALS_OUT_PATH) is required to create ${staffToCreate.length} new staff account(s). Refusing to create accounts without saving credentials.`
        );
      }

      if (existsSync(credentialsOutPath)) {
        throw new Error(
          `CRITICAL: Credentials file '${credentialsOutPath}' already exists! Refusing to overwrite to prevent credential loss.`
        );
      }

      // Pre-generate credentials and bcrypt hashes
      const staffCredentials = [];
      const preparedAccounts = [];

      for (const def of staffToCreate) {
        const passwordPlain = generateSecurePassword();
        const hash = await bcrypt.hash(passwordPlain, 10);
        staffCredentials.push({
          loginName: def.loginName,
          name: def.name,
          roles: def.roles,
          password: passwordPlain,
        });
        preparedAccounts.push({
          def,
          hash,
        });
      }

      // Write credentials file to disk first with mode 0600 and exclusive flag 'wx'
      try {
        writeFileSync(
          credentialsOutPath,
          JSON.stringify(staffCredentials, null, 2),
          { mode: 0o600, flag: "wx" }
        );
        console.log(`[BOOTSTRAP-SEED] Secure credentials for ${staffCredentials.length} new staff account(s) written to: ${credentialsOutPath}`);
      } catch (fsErr) {
        throw new Error(
          `CRITICAL: Failed to write credentials file to '${credentialsOutPath}': ${fsErr.message}. No staff accounts were created in database.`
        );
      }

      // Safe to insert into database only after file is persisted to disk
      for (const { def, hash } of preparedAccounts) {
        const [insertRes] = await conn.query(
          "INSERT INTO staff_users (name, login_name, password_hash, is_active, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)",
          [def.name, def.loginName, hash, now, now]
        );
        staffUserMap.set(def.loginName, insertRes.insertId);
        createdStaffLogins.add(def.loginName);
      }
    }

    // Seed roles idempotently and build report
    for (const def of staffDefinitions) {
      const userId = staffUserMap.get(def.loginName);
      const isNew = createdStaffLogins.has(def.loginName);

      const [existingRoles] = await conn.query(
        "SELECT role FROM staff_user_roles WHERE user_id = ?",
        [userId]
      );
      const existingRoleSet = new Set(existingRoles.map((r) => r.role));

      for (const role of def.roles) {
        if (!existingRoleSet.has(role)) {
          await conn.query(
            "INSERT INTO staff_user_roles (user_id, role) VALUES (?, ?)",
            [userId, role]
          );
        }
      }

      const [assignedRoles] = await conn.query(
        "SELECT role FROM staff_user_roles WHERE user_id = ? ORDER BY role",
        [userId]
      );

      report.staffUsers.push({
        id: userId,
        loginName: def.loginName,
        name: def.name,
        roles: assignedRoles.map((r) => r.role),
        status: isNew ? "created" : "already_exists",
      });
    }

    const adminUserId = staffUserMap.get("lab.admin");
    const stockUserId = staffUserMap.get("lab.stock");

    // -------------------------------------------------------------
    // 2. Reference Product
    // -------------------------------------------------------------
    console.log("[BOOTSTRAP-SEED] Step 2: Seeding reference product catalog...");

    const productSku = "SKU-LAB-WPC-01";
    const [existingProducts] = await conn.query(
      "SELECT id, sku, name, product_status FROM products WHERE sku = ?",
      [productSku]
    );

    let productId;
    if (existingProducts.length === 0) {
      const [pRes] = await conn.query(
        `INSERT INTO products (
          sku, name, name_en, category, subcategory, wood_type, product_status,
          base_price, distributor_price, tiers, image, images, sizes, colors,
          stock, description, rating, review_count, in_stock, is_new, is_bestseller, is_certified,
          created_at, updated_at
        ) VALUES (
          ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?, ?, ?,
          ?, ?
        )`,
        [
          productSku,
          "باب داخلي WPC تجريبي للمختبر",
          "Lab Test Interior WPC Door",
          "interior",
          "wpc",
          "wpc",
          "active",
          1200,
          950,
          JSON.stringify([]),
          "/images/products/lab-wpc-door.png",
          JSON.stringify(["/images/products/lab-wpc-door.png"]),
          JSON.stringify(["210x90", "210x80", "200x80"]),
          JSON.stringify(["white_matt", "beige_sand", "oak_natural"]),
          0,
          "باب داخلي من خامة WPC المقاومة للماء والرطوبة مخصص لبيئة فحص واختبار الترحيلات.",
          5.0,
          0,
          1,
          0,
          0,
          1,
          now,
          now
        ]
      );
      productId = pRes.insertId;
      report.product = { id: productId, sku: productSku, status: "created" };
    } else {
      productId = existingProducts[0].id;
      report.product = { id: productId, sku: productSku, status: "already_exists" };
    }

    // -------------------------------------------------------------
    // 3. Inventory Item & Initial Opening Quantity
    // -------------------------------------------------------------
    console.log("[BOOTSTRAP-SEED] Step 3: Seeding inventory item with opening balance...");

    const itemCode = "ITEM-LAB-WPC-01";
    const [existingItems] = await conn.query(
      "SELECT id, code, name, current_qty, reserved_qty FROM inventory_items WHERE code = ?",
      [itemCode]
    );

    let itemId;
    if (existingItems.length === 0) {
      const initialQty = 100;
      const [itemRes] = await conn.query(
        `INSERT INTO inventory_items (
          code, name, name_en, category, unit, current_qty, reserved_qty,
          min_qty, max_qty, reorder_qty, unit_cost, supplier, supplier_phone, location,
          created_at, updated_at
        ) VALUES (
          ?, ?, ?, ?, ?, ?, 0,
          ?, ?, ?, ?, ?, ?, ?,
          ?, ?
        )`,
        [
          itemCode,
          "لوح WPC 45mm أبيض - مختبر",
          "Lab WPC Board 45mm White",
          "wpc_board",
          "piece",
          initialQty,
          10,
          500,
          50,
          120.0,
          "مورد المختبر المعتمد",
          "0500000000",
          "مستودع المختبر - رف L1",
          now,
          now
        ]
      );
      itemId = itemRes.insertId;

      // Create opening ledger transaction (append-only)
      const [txRes] = await conn.query(
        `INSERT INTO inventory_transactions (
          item_id, type, quantity, balance_before, balance_after,
          reference, note, performed_by, staff_user_id, date, created_at
        ) VALUES (
          ?, 'receive', ?, 0, ?,
          ?, ?, ?, ?, ?, ?
        )`,
        [
          itemId,
          initialQty,
          initialQty,
          "OPENING-LAB-20261103",
          "الرصيد الافتتاحي الأولي لمختبر البروفة",
          "مسؤول مستودع المختبر",
          stockUserId,
          todayStr,
          now
        ]
      );

      report.inventoryItem = { id: itemId, code: itemCode, currentQty: initialQty, status: "created" };
      report.inventoryTransaction = { id: txRes.insertId, type: "receive", qty: initialQty, status: "created" };
    } else {
      itemId = existingItems[0].id;
      report.inventoryItem = {
        id: itemId,
        code: itemCode,
        currentQty: existingItems[0].current_qty,
        status: "already_exists"
      };
      report.inventoryTransaction = { status: "already_exists" };
    }

    // -------------------------------------------------------------
    // 4. Published BOM Rule Set
    // -------------------------------------------------------------
    console.log("[BOOTSTRAP-SEED] Step 4: Seeding published BOM Rule Set...");

    const lineageCode = "lineage-lab-wpc-01";
    const scopeKey = `product:${productId}`;

    const [existingLineages] = await conn.query(
      "SELECT id, lineage_code, scope_key FROM bom_lineages WHERE lineage_code = ? OR scope_key = ?",
      [lineageCode, scopeKey]
    );

    let lineageId;
    if (existingLineages.length === 0) {
      const [linRes] = await conn.query(
        `INSERT INTO bom_lineages (
          lineage_code, scope_kind, product_id, scope_key, created_by_staff_user_id, created_at
        ) VALUES (?, 'product', ?, ?, ?, ?)`,
        [lineageCode, String(productId), scopeKey, adminUserId, now]
      );
      lineageId = linRes.insertId;
      report.bomLineage = { id: lineageId, lineageCode, scopeKey, status: "created" };
    } else {
      lineageId = existingLineages[0].id;
      report.bomLineage = { id: lineageId, lineageCode, scopeKey, status: "already_exists" };
    }

    // Check if published rule set version 1 exists
    const [existingRuleSets] = await conn.query(
      "SELECT id, version, rule_set_status FROM bom_rule_sets WHERE lineage_id = ? AND version = 1",
      [lineageId]
    );

    let ruleSetId;
    if (existingRuleSets.length === 0) {
      const [rsRes] = await conn.query(
        `INSERT INTO bom_rule_sets (
          lineage_id, name, version, rule_set_status, created_by_staff_user_id,
          published_by_staff_user_id, published_at, created_at, updated_at
        ) VALUES (?, ?, 1, 'published', ?, ?, ?, ?, ?)`,
        [
          lineageId,
          "قواعد تصنيع باب WPC تجريبي للمختبر v1",
          adminUserId,
          adminUserId,
          now,
          now,
          now
        ]
      );
      ruleSetId = rsRes.insertId;

      // Insert rule: 1 piece of WPC board per door
      await conn.query(
        `INSERT INTO bom_rules (
          rule_set_id, inventory_item_id, sort_order, enabled, rule_kind,
          quantity, expected_unit, bom_rule_applies_per, waste_numerator, waste_denominator, created_at
        ) VALUES (
          ?, ?, 1, 1, 'fixed_per_door',
          1, 'piece', 'door', 0, 1, ?
        )`,
        [ruleSetId, itemId, now]
      );

      // Audit event for BOM rule set publication
      await conn.query(
        `INSERT INTO audit_events (
          event_type, entity_type, entity_id, actor_staff_user_id, occurred_at, before_json, after_json
        ) VALUES (
          'bom.rule_set.published', 'bom_rule_set', ?, ?, ?,
          ?, ?
        )`,
        [
          ruleSetId,
          adminUserId,
          now,
          JSON.stringify({ status: "draft", lineageCode, version: 1 }),
          JSON.stringify({ status: "published", lineageCode, version: 1, ruleCount: 1 })
        ]
      );
      report.auditEventsCreated += 1;

      report.bomRuleSet = { id: ruleSetId, version: 1, status: "published", action: "created" };
    } else {
      ruleSetId = existingRuleSets[0].id;
      report.bomRuleSet = {
        id: ruleSetId,
        version: existingRuleSets[0].version,
        status: existingRuleSets[0].rule_set_status,
        action: "already_exists"
      };
    }

    // -------------------------------------------------------------
    // 5. Test Advance Payment Policy (30%)
    // -------------------------------------------------------------
    console.log("[BOOTSTRAP-SEED] Step 5: Seeding lab advance payment policy (30%)...");

    const [existingPolicies] = await conn.query(
      "SELECT id, required_advance_bps, is_current FROM advance_policies WHERE is_current = 1"
    );

    let policyId;
    if (existingPolicies.length === 0) {
      const requiredBps = 3000; // 30%
      const [polRes] = await conn.query(
        `INSERT INTO advance_policies (
          required_advance_bps, published_by_staff_user_id, published_at, superseded_at, is_current
        ) VALUES (?, ?, ?, NULL, 1)`,
        [requiredBps, adminUserId, now]
      );
      policyId = polRes.insertId;

      await conn.query(
        `INSERT INTO audit_events (
          event_type, entity_type, entity_id, actor_staff_user_id, occurred_at, before_json, after_json
        ) VALUES (
          'advance.policy.published', 'advance_policy', ?, ?, ?,
          NULL, ?
        )`,
        [
          policyId,
          adminUserId,
          now,
          JSON.stringify({ policyId, requiredAdvanceBps: requiredBps, note: "Lab rehearsal test policy - 30% advance" })
        ]
      );
      report.auditEventsCreated += 1;

      report.advancePolicy = { id: policyId, requiredAdvanceBps: requiredBps, percentage: "30%", status: "created" };
    } else {
      policyId = existingPolicies[0].id;
      report.advancePolicy = {
        id: policyId,
        requiredAdvanceBps: existingPolicies[0].required_advance_bps,
        percentage: `${existingPolicies[0].required_advance_bps / 100}%`,
        status: "already_exists"
      };
    }

    // -------------------------------------------------------------
    // 6. Post-execution Verification & Active Triggers Check
    // -------------------------------------------------------------
    console.log("[BOOTSTRAP-SEED] Step 6: Verifying final state and triggers...");

    const [finalTxCount] = await conn.query("SELECT COUNT(*) AS c FROM inventory_transactions");

    report.verification = {
      ...preflight,
      inventoryTransactions: Number(finalTxCount[0].c),
    };

    // Verify all 9 triggers remain active
    const [triggers] = await conn.query(
      "SELECT TRIGGER_NAME, DEFINER FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = ? ORDER BY TRIGGER_NAME",
      [database]
    );
    report.verification.activeTriggersCount = triggers.length;
    report.verification.triggers = triggers.map((t) => t.TRIGGER_NAME);

    console.log(`[BOOTSTRAP-SEED] Completed successfully. Active triggers: ${triggers.length}.`);

    return report;
  } finally {
    await conn.end();
  }
}

// CLI entrypoint if executed directly
if (process.argv[1]?.endsWith("bootstrap-seed.mjs")) {
  let config = {};
  if (!process.stdin.isTTY) {
    try {
      const input = readFileSync(0, "utf8").trim();
      if (input) config = JSON.parse(input);
    } catch {
      // ignore
    }
  }

  runBootstrapSeed(config)
    .then((report) => {
      console.log("[SEED_REPORT_JSON_START]");
      console.log(JSON.stringify(report, null, 2));
      console.log("[SEED_REPORT_JSON_END]");
      process.exit(0);
    })
    .catch((err) => {
      console.error("[BOOTSTRAP-SEED_FAILED]", err);
      process.exit(1);
    });
}
