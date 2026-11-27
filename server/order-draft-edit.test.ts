import { beforeEach, describe, expect, it } from "vitest";
import * as schema from "../drizzle/schema.js";
import { CommercialOrderError } from "./commercial-order-lifecycle.js";
import { updateDraftFactoryOrder, type DraftOrderFields } from "./order-draft-edit.js";

type Row = Record<string, unknown>;

const state = {
  order: null as Row | null,
  payments: [] as Row[],
  audits: [] as Row[],
  updates: [] as Row[],
};

const tx = {
  select() {
    return {
      from(table: unknown) {
        const rows = (): Row[] => {
          if (table === schema.doorOrders) return state.order ? [{ ...state.order }] : [];
          if (table === schema.orderPayments) return state.payments;
          if (table === schema.orderPaymentConfirmations) return [];
          return [];
        };
        const chain = {
          where() {
            return chain;
          },
          for() {
            return chain;
          },
          limit: async () => rows(),
          then(resolve: (value: Row[]) => unknown) {
            return Promise.resolve(rows()).then(resolve);
          },
        };
        return chain;
      },
    };
  },
  update() {
    return {
      set(values: Row) {
        return {
          async where() {
            state.updates.push(values);
            state.order = { ...state.order, ...values };
          },
        };
      },
    };
  },
  insert(table: unknown) {
    return {
      async values(values: Row) {
        if (table === schema.auditEvents) state.audits.push(values);
      },
    };
  },
} as never;

const base: DraftOrderFields = {
  customerName: "عميل",
  customerPhone: "0500000000",
  customerEmail: null,
  productId: "wpc",
  productName: "باب WPC",
  totalDoors: 2,
  selections: { color_choice: "beige" },
  subSelections: {},
  dimensions: { width: 90, door_leaf_height: 210 },
  basePrice: 1000,
  totalPrice: 2000,
  notes: null,
  priority: "normal",
};

function seed(partial: Row = {}) {
  state.order = {
    id: 7,
    canonicalNumber: "SD-2026-000007",
    commercialStatus: "draft",
    createdByStaffUserId: 41,
    acceptedTotalMinor: null,
    contractTotalMinor: null,
    ...base,
    ...partial,
  };
}

beforeEach(() => {
  state.order = null;
  state.payments = [];
  state.audits = [];
  state.updates = [];
});

const coordinator = { userId: 42, roles: ["sales_coordinator"] };

describe("updateDraftFactoryOrder", () => {
  it("writes only the changed fields and audits them before and after", async () => {
    seed();
    const result = await updateDraftFactoryOrder(tx, 7, { ...base, totalDoors: 3, notes: "باب إضافي" }, coordinator, 1000);
    expect(result).toMatchObject({ applied: true, changedFields: ["totalDoors", "notes"] });
    expect(state.audits).toHaveLength(1);
    expect(state.audits[0]).toMatchObject({
      eventType: "order.draft.updated",
      entityId: 7,
      actorStaffUserId: 42,
      beforeJson: { totalDoors: 2, notes: null },
      afterJson: { totalDoors: 3, notes: "باب إضافي" },
    });
  });

  it("does nothing and audits nothing when no field changed", async () => {
    seed();
    const result = await updateDraftFactoryOrder(tx, 7, base, coordinator);
    expect(result.applied).toBe(false);
    expect(state.audits).toHaveLength(0);
    expect(state.updates).toHaveLength(0);
  });

  it("refuses orders that are not drafts", async () => {
    for (const status of ["coordinator_review", "admin_review", "approved", "cancelled", "rejected", null]) {
      seed({ commercialStatus: status });
      await expect(updateDraftFactoryOrder(tx, 7, { ...base, totalDoors: 5 }, coordinator)).rejects.toMatchObject({
        code: "CONFLICT",
        message: "يُعدَّل الطلب في حالة المسودة فقط",
      });
    }
  });

  it("lets a sales person edit only their own drafts and not mark them urgent", async () => {
    seed({ createdByStaffUserId: 41 });
    await expect(
      updateDraftFactoryOrder(tx, 7, { ...base, totalDoors: 4 }, { userId: 99, roles: ["sales_person"] })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    seed({ createdByStaffUserId: null });
    await expect(
      updateDraftFactoryOrder(tx, 7, { ...base, totalDoors: 4 }, { userId: 41, roles: ["sales_person"] })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    seed({ createdByStaffUserId: 41 });
    await expect(
      updateDraftFactoryOrder(tx, 7, { ...base, totalDoors: 4 }, { userId: 41, roles: ["sales_person"] })
    ).resolves.toMatchObject({ applied: true });
    await expect(
      updateDraftFactoryOrder(tx, 7, { ...base, priority: "urgent" }, { userId: 41, roles: ["sales_person"] })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("changes the contract total but never below recorded payments", async () => {
    seed({ contractTotalMinor: 500000n });
    state.payments = [{ id: 1, amountMinor: 200000n }];
    await expect(
      updateDraftFactoryOrder(tx, 7, { ...base, contractTotalMinor: "199999" }, coordinator)
    ).rejects.toBeInstanceOf(CommercialOrderError);
    const ok = await updateDraftFactoryOrder(tx, 7, { ...base, contractTotalMinor: "600000" }, coordinator);
    expect(ok.changedFields).toEqual(["contractTotalMinor"]);
    expect(state.audits[0]).toMatchObject({
      beforeJson: { contractTotalMinor: "500000" },
      afterJson: { contractTotalMinor: "600000" },
    });
  });

  it("rejects unsafe configuration keys like the creation path", async () => {
    seed();
    await expect(
      updateDraftFactoryOrder(tx, 7, { ...base, selections: { __proto__x: "a" } as never }, coordinator)
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});
