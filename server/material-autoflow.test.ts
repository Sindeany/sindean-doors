import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AWAITING_RESERVATION_ALERT,
  BOM_RULES_NOT_BOUND_ALERT,
  MATERIAL_SHORTAGE_ALERT,
  materialAlerts,
} from "../shared/material-alerts.js";
import { resetTestFactorySettings, setTestFactorySettings } from "./test-support/strict-factory-settings.js";

const store = vi.hoisted(() => ({
  order: null as null | {
    id: number;
    commercialStatus: string;
    materialState: string;
    approvedBomRuleSetId: number | null;
  },
  snapshot: false,
  bindError: null as null | Error,
  reserveResult: "fully_reserved" as "fully_reserved" | "partially_reserved" | "pending_materials",
  reserveError: null as null | Error,
  calls: { bind: 0, snapshot: 0, reserve: 0 },
  reserveOptions: [] as unknown[],
}));

vi.mock("./factory-settings.js", () => import("./test-support/strict-factory-settings.js"));

vi.mock("./db.js", async () => {
  const schema = await import("../drizzle/schema.js");
  const reader = {
    select() {
      return {
        from(table: unknown) {
          return {
            where() {
              const rows = async () => {
                if (table === schema.doorOrders) return store.order ? [{ ...store.order }] : [];
                if (table === schema.bomSnapshots) return store.snapshot ? [{ id: 1, doorOrderId: store.order?.id }] : [];
                return [];
              };
              const promise = rows();
              return Object.assign(promise, { limit: rows });
            },
          };
        },
      };
    },
  };
  return { schema, pool: {}, db: { transaction: async (work: (tx: unknown) => unknown) => work(reader) } };
});

vi.mock("./repeatable-transaction.js", () => ({
  runRepeatableTransaction: async (work: (tx: unknown) => unknown) => work({}),
}));

vi.mock("./bom-rules.js", async () => {
  const actual = await vi.importActual<typeof import("./bom-rules.js")>("./bom-rules.js");
  return {
    ...actual,
    bindApprovedOrderBomRuleSet: vi.fn(async () => {
      store.calls.bind += 1;
      if (store.bindError) throw store.bindError;
      const applied = store.order!.approvedBomRuleSetId == null;
      store.order!.approvedBomRuleSetId = 3;
      return { bound: true, applied, ruleSetId: 3 };
    }),
    createOrderBomSnapshot: vi.fn(async () => {
      store.calls.snapshot += 1;
      const created = !store.snapshot;
      store.snapshot = true;
      return { created, snapshotId: 1 };
    }),
  };
});

vi.mock("./reservation.js", async () => {
  const actual = await vi.importActual<typeof import("./reservation.js")>("./reservation.js");
  return {
    ...actual,
    reserveOrder: vi.fn(async (_actor: number, _orderId: number, _now: number, options: unknown) => {
      store.calls.reserve += 1;
      store.reserveOptions.push(options);
      if (store.reserveError) throw store.reserveError;
      store.order!.materialState = store.reserveResult;
      return { materialState: store.reserveResult };
    }),
  };
});

import { BomDomainError } from "./bom-rules.js";
import { runMaterialAutoflow } from "./material-autoflow.js";

beforeEach(() => {
  store.order = { id: 7, commercialStatus: "approved", materialState: "pending_materials", approvedBomRuleSetId: 3 };
  store.snapshot = false;
  store.bindError = null;
  store.reserveError = null;
  store.reserveResult = "fully_reserved";
  store.calls = { bind: 0, snapshot: 0, reserve: 0 };
  store.reserveOptions = [];
});
afterEach(() => resetTestFactorySettings());

describe("material alerts", () => {
  const base = { commercialStatus: "approved", approvedBomRuleSetId: null, hasSnapshot: false, advanceGate: "warn" as const };
  it("flags unbound rules, shortages, and nothing once released or before approval", () => {
    expect(materialAlerts({ ...base, materialState: "pending_materials" })).toEqual([BOM_RULES_NOT_BOUND_ALERT]);
    expect(materialAlerts({ ...base, approvedBomRuleSetId: 2, hasSnapshot: true, materialState: "partially_reserved" })).toEqual([
      MATERIAL_SHORTAGE_ALERT,
    ]);
    expect(materialAlerts({ ...base, approvedBomRuleSetId: 2, hasSnapshot: true, materialState: "pending_materials" })).toEqual([
      MATERIAL_SHORTAGE_ALERT,
    ]);
    expect(
      materialAlerts({ ...base, advanceGate: "block", approvedBomRuleSetId: 2, hasSnapshot: true, materialState: "pending_materials" })
    ).toEqual([AWAITING_RESERVATION_ALERT]);
    expect(materialAlerts({ ...base, approvedBomRuleSetId: 2, hasSnapshot: true, materialState: "fully_reserved" })).toEqual([]);
    expect(materialAlerts({ ...base, materialState: "released" })).toEqual([]);
    expect(materialAlerts({ ...base, commercialStatus: "admin_review", materialState: "not_started" })).toEqual([]);
  });
});

describe("runMaterialAutoflow", () => {
  it("freezes the snapshot and reserves, passing the advance gate from settings", async () => {
    setTestFactorySettings({ approvalAdvanceGate: "warn" });
    const result = await runMaterialAutoflow(7, 55);
    expect(result).toMatchObject({
      binding: "already_bound",
      snapshot: "created",
      reservation: "fully_reserved",
      materialState: "fully_reserved",
      issues: [],
      alerts: [],
    });
    expect(store.reserveOptions).toEqual([{ advanceGate: "warn" }]);
  });

  it("is idempotent: a second run creates nothing new and does not reserve a fully reserved order", async () => {
    await runMaterialAutoflow(7, 55);
    const second = await runMaterialAutoflow(7, 55);
    expect(second.snapshot).toBe("exists");
    expect(second.reservation).toBe("fully_reserved");
    expect(store.calls.snapshot).toBe(1);
    expect(store.calls.reserve).toBe(1);
  });

  it("keeps a partial reservation and reports the shortage without failing", async () => {
    setTestFactorySettings({ approvalAdvanceGate: "warn" });
    store.reserveResult = "partially_reserved";
    const result = await runMaterialAutoflow(7, 55);
    expect(result.reservation).toBe("partially_reserved");
    expect(result.alerts).toEqual([MATERIAL_SHORTAGE_ALERT]);
  });

  it("reports unbound rules and stops before the snapshot", async () => {
    store.order!.approvedBomRuleSetId = null;
    store.bindError = new BomDomainError("CONFLICT", "لا توجد نسخة منشورة من قواعد المواد");
    const result = await runMaterialAutoflow(7, 55);
    expect(result.binding).toBe("not_bound");
    expect(result.snapshot).toBe("skipped");
    expect(result.reservation).toBe("skipped");
    expect(result.issues).toEqual(["لا توجد نسخة منشورة من قواعد المواد"]);
    expect(result.alerts).toEqual([BOM_RULES_NOT_BOUND_ALERT]);
  });

  it("never touches an order that is not approved or already released", async () => {
    store.order!.commercialStatus = "admin_review";
    expect((await runMaterialAutoflow(7, 55)).snapshot).toBe("skipped");
    store.order!.commercialStatus = "approved";
    store.order!.materialState = "released";
    await runMaterialAutoflow(7, 55);
    expect(store.calls).toEqual({ bind: 0, snapshot: 0, reserve: 0 });
  });
});
