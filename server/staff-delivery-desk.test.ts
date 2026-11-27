/**
 * Tests for Staff Delivery Desk (مكتب التسليم الفعلي للأبواب - Phase 13B).
 * Verifies UI access guards, production_manager exclusive execution privileges,
 * UUIDv4 idempotency generation, route and layout navigation, and tRPC role guards.
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { readFileSync } from "fs";
import {
  canPerformDelivery,
  canUseDeliveryDesk,
  deliveryDeskAccess,
  generateDeliveryIdempotencyKey,
  deliveryStateMeta,
  DELIVERY_DESK_PATH,
  DELIVERY_EXECUTION_ROLE,
  PROOF_TYPES,
  RECIPIENT_TYPES,
} from "../client/src/lib/delivery.js";
import type { StaffIdentity, StaffRole } from "./staff-sessions.js";

const { validateStaffSession } = vi.hoisted(() => ({
  validateStaffSession: vi.fn(),
}));

vi.mock("drizzle-orm/mysql2", async () => {
  const actual = await vi.importActual<typeof import("drizzle-orm/mysql2")>("drizzle-orm/mysql2");
  return {
    ...actual,
    drizzle: () => ({
      transaction: async (run: (tx: unknown) => Promise<unknown>) => run({}),
    }),
  };
});

vi.mock("./staff-sessions.js", async () => {
  const actual = await vi.importActual<typeof import("./staff-sessions.js")>("./staff-sessions.js");
  return { ...actual, validateStaffSession };
});

vi.mock("./factory-settings.js", () => import("./test-support/strict-factory-settings.js"));
vi.mock("./db.js", async () => {
  const schema = await import("../drizzle/schema.js");
  const mockDb = {
    select() {
      return {
        from() {
          return {
            where() {
              return {
                orderBy: () => [],
                limit: async () => [],
                for: () => ({
                  limit: async () => [],
                }),
              };
            },
            orderBy: () => [],
          };
        },
      };
    },
    transaction: async (run: (tx: any) => Promise<any>) => run(mockDb),
  };
  return {
    schema,
    db: mockDb,
    pool: {
      async getConnection() {
        return {
          async query(text: string) {
            if (text.includes("GET_LOCK")) return [[{ locked: 1 }]];
            if (text.includes("RELEASE_LOCK")) return [[{ released: 1 }]];
            throw new Error(text);
          },
          release() {},
          destroy() {},
        };
      },
    },
  };
});

import { appRouter } from "./routers.js";

function makeStaff(roles: StaffRole[], userId = 20, name = "مدير الإنتاج"): StaffIdentity {
  return {
    userId,
    sessionId: 2,
    name,
    loginName: "prod-manager",
    roles,
    expiresAt: Date.now() + 60_000,
  };
}

const sessions = new Map<string, StaffIdentity>();

function caller(identity: StaffIdentity | null) {
  const token = identity ? `staff-${identity.userId}-${identity.roles.join(".")}` : undefined;
  if (identity && token) sessions.set(token, identity);
  validateStaffSession.mockImplementation(async (presented: string | undefined) =>
    presented ? sessions.get(presented) ?? null : null
  );
  return appRouter.createCaller({ staffToken: token });
}

beforeEach(() => {
  sessions.clear();
  validateStaffSession.mockReset();
});

describe("Delivery Desk Access Guards & Client Helpers", () => {
  it("allows production_manager and admin to view the delivery desk", () => {
    expect(canUseDeliveryDesk(["production_manager"])).toBe(true);
    expect(canUseDeliveryDesk(["admin"])).toBe(true);
    expect(canUseDeliveryDesk(["admin", "production_manager"])).toBe(true);
  });

  it("forbids non-production roles from accessing the delivery desk", () => {
    expect(canUseDeliveryDesk(["sales_coordinator"])).toBe(false);
    expect(canUseDeliveryDesk(["sales_person"])).toBe(false);
    expect(canUseDeliveryDesk(["stock_manager"])).toBe(false);
    expect(canUseDeliveryDesk(["laminating"])).toBe(false);
    expect(canUseDeliveryDesk(["cutting"])).toBe(false);
    expect(canUseDeliveryDesk(["auto_line"])).toBe(false);
    expect(canUseDeliveryDesk(["frame_architrave"])).toBe(false);
    expect(canUseDeliveryDesk(["packing"])).toBe(false);
    expect(canUseDeliveryDesk([])).toBe(false);
    expect(canUseDeliveryDesk(null)).toBe(false);
    expect(canUseDeliveryDesk(undefined)).toBe(false);
  });

  it("strictly enforces that ONLY production_manager can execute delivery (Admin alone is forbidden)", () => {
    expect(DELIVERY_EXECUTION_ROLE).toBe("production_manager");
    expect(canPerformDelivery(["production_manager"])).toBe(true);
    expect(canPerformDelivery(["admin", "production_manager"])).toBe(true);

    // Admin ALONE cannot execute delivery per SINDEAN_FACTORY_DOMAIN_SPEC.md line 390
    expect(canPerformDelivery(["admin"])).toBe(false);
    expect(canPerformDelivery(["sales_coordinator"])).toBe(false);
    expect(canPerformDelivery(["stock_manager"])).toBe(false);
    expect(canPerformDelivery([])).toBe(false);
    expect(canPerformDelivery(null)).toBe(false);
  });

  it("evaluates deliveryDeskAccess states correctly", () => {
    expect(deliveryDeskAccess(undefined, "pending")).toBe("loading");
    expect(deliveryDeskAccess(undefined, "error")).toBe("needs_staff_identity");
    expect(deliveryDeskAccess(null, "success")).toBe("needs_staff_identity");
    expect(deliveryDeskAccess({ roles: ["sales_coordinator"] }, "success")).toBe("forbidden");
    expect(deliveryDeskAccess({ roles: ["admin"] }, "success")).toBe("allowed");
    expect(deliveryDeskAccess({ roles: ["production_manager"] }, "success")).toBe("allowed");
  });

  it("generates valid RFC 4122 UUIDv4 idempotency keys", () => {
    const key1 = generateDeliveryIdempotencyKey();
    const key2 = generateDeliveryIdempotencyKey();
    expect(key1).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    expect(key2).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    expect(key1).not.toBe(key2);
  });

  it("provides correct metadata for all delivery states", () => {
    const ready = deliveryStateMeta("ready_for_delivery");
    expect(ready.labelAr).toBe("جاهز للتسليم");
    expect(ready.badgeClass).toContain("emerald");

    const partial = deliveryStateMeta("partially_delivered");
    expect(partial.labelAr).toBe("مسلّم جزئياً");
    expect(partial.badgeClass).toContain("amber");

    const completed = deliveryStateMeta("completed");
    expect(completed.labelAr).toBe("مكتمل التسليم");
    expect(completed.badgeClass).toContain("blue");

    const notReady = deliveryStateMeta("not_ready");
    expect(notReady.labelAr).toBe("غير جاهز للتسليم");
    expect(notReady.badgeClass).toContain("rose");
  });

  it("provides complete options for recipient and proof types", () => {
    expect(RECIPIENT_TYPES).toHaveLength(4);
    expect(RECIPIENT_TYPES.map((t) => t.id)).toEqual(["customer", "representative", "driver", "contractor"]);
    expect(PROOF_TYPES).toHaveLength(4);
    expect(PROOF_TYPES.map((p) => p.id)).toEqual(["signature", "signed_receipt", "photo", "otp"]);
  });
});

describe("Route & Layout Registration for Delivery Desk", () => {
  it("registers Delivery Desk route in App.tsx", () => {
    const appSource = readFileSync("client/src/App.tsx", "utf8");
    expect(DELIVERY_DESK_PATH).toBe("/admin/orders/delivery");
    expect(appSource).toContain('import StaffDeliveryDesk from "./pages/admin/StaffDeliveryDesk";');
    expect(appSource).toContain('path={"/admin/orders/delivery"}');
    expect(appSource).toContain("component={StaffDeliveryDesk}");
  });

  it("registers delivery-desk navigation item in AdminLayout.tsx", () => {
    const layoutSource = readFileSync("client/src/components/admin/AdminLayout.tsx", "utf8");
    expect(layoutSource).toContain('id: "delivery-desk"');
    expect(layoutSource).toContain('path: "/admin/orders/delivery"');
    expect(layoutSource).toContain("deliveryDesk: true");
    expect(layoutSource).toContain("showDeliveryNav");
  });

  it("provides navigation shortcuts in AdminOrdersDB.tsx and AdminPackingDelivery.tsx", () => {
    const ordersDbSource = readFileSync("client/src/pages/admin/AdminOrdersDB.tsx", "utf8");
    expect(ordersDbSource).toContain('/admin/orders/delivery');
    expect(ordersDbSource).toContain("مكتب تسليم الأبواب");

    const packingSource = readFileSync("client/src/pages/admin/AdminPackingDelivery.tsx", "utf8");
    expect(packingSource).toContain('/admin/orders/delivery');
    expect(packingSource).toContain("مكتب تسليم الأبواب الفعلي");
  });
});

describe("tRPC Delivery Router Permissions & Guards", () => {
  it("rejects anonymous callers on queue, getStatus, and record", async () => {
    const unauthed = caller(null);

    await expect(unauthed.delivery.queue({})).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });

    await expect(unauthed.delivery.getStatus({ orderId: 1 })).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });

    await expect(
      unauthed.delivery.record({
        orderId: 1,
        doorIds: [10],
        recipientName: "خالد",
        recipientPhone: "0501234567",
        idempotencyKey: "11111111-2222-4333-8444-555555555555",
      })
    ).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });

  it("forbids non-authorized roles from accessing the queue", async () => {
    const salesClient = caller(makeStaff(["sales_coordinator"]));

    await expect(salesClient.delivery.queue({})).rejects.toMatchObject({
      code: "FORBIDDEN",
    });

    await expect(salesClient.delivery.getStatus({ orderId: 1 })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("allows production_manager and admin to query queue and getStatus", async () => {
    const prodCaller = caller(makeStaff(["production_manager"]));
    const adminCaller = caller(makeStaff(["admin"]));

    // Both pass role checks on queue
    const prodQueue = await prodCaller.delivery.queue({});
    expect(prodQueue).toHaveProperty("orders");

    const adminQueue = await adminCaller.delivery.queue({});
    expect(adminQueue).toHaveProperty("orders");
  });

  it("strictly enforces that admin ALONE is FORBIDDEN from recording delivery", async () => {
    const adminOnlyCaller = caller(makeStaff(["admin"]));

    await expect(
      adminOnlyCaller.delivery.record({
        orderId: 1,
        doorIds: [10],
        recipientName: "خالد",
        recipientPhone: "0501234567",
        idempotencyKey: "11111111-2222-4333-8444-555555555555",
      })
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("authorizes production_manager to pass the role guard on record", async () => {
    const prodCaller = caller(makeStaff(["production_manager"]));

    // Since mock db does not return actual order, it will throw DeliveryDomainError (NOT_FOUND)
    // rather than role guard FORBIDDEN, confirming the role check passed successfully!
    await expect(
      prodCaller.delivery.record({
        orderId: 999,
        doorIds: [101],
        recipientName: "سعد",
        recipientPhone: "0507654321",
        idempotencyKey: "22222222-3333-4444-8555-666666666666",
      })
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
});
