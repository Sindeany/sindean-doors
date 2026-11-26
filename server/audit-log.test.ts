import { beforeEach, describe, expect, it, vi } from "vitest";
import { auditEventLabelAr, auditFieldChanges, AUDIT_PAGE_SIZE } from "../shared/audit-log.js";

const state = vi.hoisted(() => ({
  events: [] as Array<Record<string, unknown>>,
  users: [] as Array<Record<string, unknown>>,
  roles: [] as Array<Record<string, unknown>>,
}));

vi.mock("./db.js", async () => {
  const schema = await import("../drizzle/schema.js");
  const select = () => {
    let rows: Array<Record<string, unknown>> = [];
    const builder = {
      from(table: unknown) {
        if (table === schema.auditEvents) rows = state.events;
        else if (table === schema.staffUsers) rows = state.users;
        else if (table === schema.staffUserRoles) rows = state.roles;
        else rows = [];
        return builder;
      },
      where() {
        return builder;
      },
      orderBy() {
        return builder;
      },
      limit() {
        return builder;
      },
      offset() {
        return builder;
      },
      then(onFulfilled: (value: unknown) => unknown, onRejected?: (reason: unknown) => unknown) {
        return Promise.resolve(rows).then(onFulfilled, onRejected);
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
    expect(byEmployee.rows.map((row) => row.id)).toEqual([2]);
    expect(byEmployee.rows[0]?.actorRoles).toEqual(["production_manager"]);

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
});
