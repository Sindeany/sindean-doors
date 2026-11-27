import { beforeEach, describe, expect, it, vi } from "vitest";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import { auditEventLabelAr, auditFieldChanges, AUDIT_PAGE_SIZE } from "../shared/audit-log.js";

const state = vi.hoisted(() => ({
  events: [] as Array<Record<string, unknown>>,
  users: [] as Array<Record<string, unknown>>,
  roles: [] as Array<Record<string, unknown>>,
}));

const dialect = new MySqlDialect();

const COLUMN: Record<string, string> = {
  canonical_number: "canonicalNumber",
  event_type: "eventType",
  occurred_at: "occurredAt",
  actor_staff_user_id: "actorStaffUserId",
  login_name: "loginName",
  user_id: "userId",
  id: "id",
  name: "name",
};

function normalizeSql(sqlText: string): string {
  return sqlText
    .replace(/`[^`]+`\.`([^`]+)`/g, (_, column: string) => COLUMN[column] ?? column)
    .replace(/\s+/g, " ")
    .trim();
}

function likeMatch(value: unknown, pattern: string): boolean {
  let source = "";
  for (let index = 0; index < pattern.length; index += 1) {
    const character = pattern[index];
    if (character === "\\" && index + 1 < pattern.length) {
      source += pattern[index + 1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      index += 1;
      continue;
    }
    if (character === "%") source += "[\\s\\S]*";
    else if (character === "_") source += "[\\s\\S]";
    else source += character.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  const text = value == null ? "" : String(value);
  return new RegExp(`^${source}$`, "i").test(text);
}

function splitLogical(expression: string, operator: " and " | " or "): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  const lower = expression.toLowerCase();
  for (let index = 0; index < expression.length; index += 1) {
    const character = expression[index];
    if (character === "(") depth += 1;
    else if (character === ")") depth -= 1;
    else if (depth === 0 && lower.startsWith(operator, index)) {
      parts.push(expression.slice(start, index));
      index += operator.length - 1;
      start = index + 1;
    }
  }
  parts.push(expression.slice(start));
  return parts.length > 1 ? parts : [expression];
}

function matchesSql(sqlText: string, params: unknown[], row: Record<string, unknown>): boolean {
  const cursor = { index: 0 };
  const visit = (expression: string): boolean => {
    const trimmed = expression.trim();
    const orParts = splitLogical(trimmed, " or ");
    if (orParts.length > 1) return orParts.some((part) => visit(part));
    const andParts = splitLogical(trimmed, " and ");
    if (andParts.length > 1) return andParts.every((part) => visit(part));
    if (trimmed.startsWith("(") && trimmed.endsWith(")")) return visit(trimmed.slice(1, -1));
    const like = trimmed.match(/^([A-Za-z0-9_]+) like \?$/i);
    if (like) return likeMatch(row[like[1]], String(params[cursor.index++]));
    const compared = trimmed.match(/^([A-Za-z0-9_]+) (>=|<=|=) \?$/);
    if (compared) {
      const expected = params[cursor.index++];
      const actual = row[compared[1]];
      if (compared[2] === "=") return actual === expected;
      if (actual == null) return false;
      return compared[2] === ">=" ? Number(actual) >= Number(expected) : Number(actual) <= Number(expected);
    }
    const included = trimmed.match(/^([A-Za-z0-9_]+) in \((.+)\)$/i);
    if (included) {
      const slots = included[2].split(",").length;
      const values = params.slice(cursor.index, cursor.index + slots);
      cursor.index += slots;
      return values.includes(row[included[1]]);
    }
    throw new Error(`unparsed audit sql: ${trimmed}`);
  };
  return visit(normalizeSql(sqlText));
}

function isAggregate(fields: unknown): boolean {
  if (!fields || typeof fields !== "object") return false;
  return Object.values(fields as Record<string, unknown>).some(
    (value) => Boolean(value) && typeof value === "object" && "queryChunks" in (value as object) && !("table" in (value as object))
  );
}

vi.mock("./factory-settings.js", () => import("./test-support/strict-factory-settings.js"));
vi.mock("./db.js", async () => {
  const schema = await import("../drizzle/schema.js");
  const select = (fields?: unknown) => {
    let source: Array<Record<string, unknown>> = [];
    let whereSql: { sql: string; params: unknown[] } | null = null;
    let ordered = false;
    let limitCount: number | null = null;
    let offsetCount = 0;
    const builder = {
      from(table: unknown) {
        if (table === schema.auditEvents) source = state.events;
        else if (table === schema.staffUsers) source = state.users;
        else if (table === schema.staffUserRoles) source = state.roles;
        else source = [];
        return builder;
      },
      where(condition: { queryChunks: unknown[] }) {
        whereSql = dialect.sqlToQuery(condition as never);
        return builder;
      },
      orderBy() {
        ordered = true;
        return builder;
      },
      limit(count: number) {
        limitCount = count;
        return builder;
      },
      offset(count: number) {
        offsetCount = count;
        return builder;
      },
      then(onFulfilled: (value: unknown) => unknown, onRejected?: (reason: unknown) => unknown) {
        let rows = source.filter((row) => (whereSql ? matchesSql(whereSql.sql, whereSql.params, row) : true));
        if (isAggregate(fields)) {
          return Promise.resolve([{ total: rows.length }]).then(onFulfilled, onRejected);
        }
        if (ordered) {
          rows = [...rows].sort(
            (left, right) => Number(right.occurredAt) - Number(left.occurredAt) || Number(right.id) - Number(left.id)
          );
        }
        const start = offsetCount;
        const end = limitCount == null ? undefined : start + limitCount;
        return Promise.resolve(rows.slice(start, end)).then(onFulfilled, onRejected);
      },
    };
    return builder;
  };
  return { schema, pool: {}, db: { select } };
});

vi.mock("./admin-sessions.js", () => ({
  validateAdminSession: vi.fn(async (token: string | undefined) => token === "admin-ok"),
}));

vi.mock("./staff-sessions.js", async () => {
  const actual = await vi.importActual<typeof import("./staff-sessions.js")>("./staff-sessions.js");
  return { ...actual, validateStaffSession: vi.fn(async () => null) };
});

import { auditRouter } from "./audit.router.js";

function event(partial: Record<string, unknown>) {
  return {
    id: 1,
    eventType: "order.created",
    entityType: "door_order",
    entityId: 1,
    canonicalNumber: "SD-2026-000001",
    actorStaffUserId: 7,
    occurredAt: 1_000,
    beforeJson: null,
    afterJson: { commercialStatus: "draft", materialState: "not_started" },
    ...partial,
  };
}

beforeEach(() => {
  state.users = [{ id: 7, name: "نورة المنسق", loginName: "noura" }];
  state.roles = [{ userId: 7, role: "sales_coordinator" }];
  state.events = [event({})];
});

describe("audit log permission", () => {
  it("rejects a caller without the admin session and allows the admin session", async () => {
    const anonymous = auditRouter.createCaller({});
    await expect(anonymous.list()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    const staffOnly = auditRouter.createCaller({ staffToken: "staff-session" });
    await expect(staffOnly.list()).rejects.toMatchObject({ code: "UNAUTHORIZED" });

    const admin = auditRouter.createCaller({ adminToken: "admin-ok" });
    const page = await admin.list();
    expect(page.rows).toHaveLength(1);
    expect(page.rows[0]).toMatchObject({
      eventLabel: "إنشاء طلب مصنع",
      actorName: "نورة المنسق",
      actorRoles: ["sales_coordinator"],
      canonicalNumber: "SD-2026-000001",
    });
  });
});

describe("audit log filters and pages", () => {
  it("filters by order number, event type, period and employee, newest first", async () => {
    state.users.push({ id: 8, name: "خالد الإنتاج", loginName: "khaled" });
    state.roles.push({ userId: 8, role: "production_manager" });
    state.events = [
      event({ id: 1, occurredAt: 1_000, canonicalNumber: "SD-2026-000001", eventType: "order.created", actorStaffUserId: 7 }),
      event({
        id: 2,
        occurredAt: 3_000,
        canonicalNumber: "SD-2026-000002",
        eventType: "work_order.created",
        actorStaffUserId: 8,
        beforeJson: { status: "issued" },
        afterJson: { status: "issued", priority: "urgent" },
      }),
      event({
        id: 3,
        occurredAt: 2_000,
        canonicalNumber: "SD-2026-000002",
        eventType: "order.commercial.approved",
        actorStaffUserId: 7,
      }),
      event({ id: 4, occurredAt: 4_000, canonicalNumber: null, eventType: "advance.policy.published", actorStaffUserId: null }),
    ];
    const admin = auditRouter.createCaller({ adminToken: "admin-ok" });

    const byOrder = await admin.list({ canonicalNumber: "000002" });
    expect(byOrder.rows.map((row) => row.id)).toEqual([2, 3]);

    const byType = await admin.list({ eventType: "work_order.created" });
    expect(byType.rows.map((row) => row.eventType)).toEqual(["work_order.created"]);
    expect(byType.rows[0]?.eventLabel).toBe("إنشاء أمر تشغيل");

    const byPeriod = await admin.list({ from: 2_000, to: 3_000 });
    expect(byPeriod.rows.map((row) => row.id)).toEqual([2, 3]);

    const byEmployee = await admin.list({ actor: "خالد" });
    expect(byEmployee.total).toBe(1);
    expect(byEmployee.rows.map((row) => row.id)).toEqual([2]);
    expect(byEmployee.rows[0]?.actorRoles).toEqual(["production_manager"]);

    const byLogin = await admin.list({ actor: "noura" });
    expect(byLogin.rows.map((row) => row.id).sort()).toEqual([1, 3]);

    const nobody = await admin.list({ actor: "لا أحد" });
    expect(nobody).toMatchObject({ total: 0, rows: [] });

    const unknown = await admin.list({ eventType: "custom.widget.spun" });
    state.events.push(event({ id: 9, occurredAt: 9, eventType: "custom.widget.spun", actorStaffUserId: null }));
    const raw = await admin.list({ eventType: "custom.widget.spun" });
    expect(raw.rows[0]?.eventLabel).toBe("custom.widget.spun");
    expect(unknown.rows).toHaveLength(0);
    expect(auditEventLabelAr("custom.widget.spun")).toBe("custom.widget.spun");
  });

  it("returns 50 rows per page, newest first", async () => {
    state.events = Array.from({ length: AUDIT_PAGE_SIZE + 1 }, (_, index) =>
      event({
        id: index + 1,
        occurredAt: 1_000 + index,
        canonicalNumber: `SD-2026-${String(index + 1).padStart(6, "0")}`,
      })
    );
    const admin = auditRouter.createCaller({ adminToken: "admin-ok" });
    const first = await admin.list({ page: 1 });
    const second = await admin.list({ page: 2 });
    expect(first.pageSize).toBe(50);
    expect(first.total).toBe(51);
    expect(second.total).toBe(51);
    expect(first.rows).toHaveLength(50);
    expect(first.rows[0]?.id).toBe(51);
    expect(first.rows[49]?.id).toBe(2);
    expect(second.rows.map((row) => row.id)).toEqual([1]);
  });

  it("shows only fields that changed, in Arabic", () => {
    expect(
      auditFieldChanges(
        { commercialStatus: "draft", materialState: "not_started", priority: "normal" },
        { commercialStatus: "approved", materialState: "not_started", priority: "urgent" }
      )
    ).toEqual([
      { field: "commercialStatus", label: "الحالة التجارية", before: "مسودة", after: "معتمد" },
      { field: "priority", label: "الأولوية", before: "عادي", after: "مستعجل" },
    ]);
  });

  it("translates delivery values, halalas, and booleans, and keeps unknown text raw", () => {
    expect(
      auditFieldChanges(null, {
        deliveryType: "partial",
        deliveredDoorsCount: 2,
        doorCodes: ["SD-2026-0001-D01", "SD-2026-0001-D02"],
        isCompleted: false,
        acceptedTotalMinor: "125000",
        status: "issued",
        customFlag: "warehouse_only",
      })
    ).toEqual([
      { field: "acceptedTotalMinor", label: "الإجمالي التعاقدي", before: "—", after: "1,250.00 ر.س" },
      { field: "customFlag", label: "customFlag", before: "—", after: "warehouse_only" },
      { field: "deliveredDoorsCount", label: "عدد الأبواب المسلّمة", before: "—", after: "2" },
      { field: "deliveryType", label: "نوع التسليم", before: "—", after: "جزئي" },
      {
        field: "doorCodes",
        label: "أكواد الأبواب",
        before: "—",
        after: "SD-2026-0001-D01، SD-2026-0001-D02",
      },
      { field: "isCompleted", label: "اكتمل التسليم", before: "—", after: "لا" },
      { field: "status", label: "الحالة", before: "—", after: "صادر" },
    ]);
    expect(
      auditFieldChanges({ deliveryType: "final", isCompleted: false }, { deliveryType: "final", isCompleted: true })
    ).toEqual([{ field: "isCompleted", label: "اكتمل التسليم", before: "لا", after: "نعم" }]);
  });
});
