import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_FACTORY_SETTINGS,
  FACTORY_SETTING_DEFINITIONS,
  STRICT_FACTORY_SETTINGS,
  normalizeFactorySettings,
} from "../shared/factory-settings.js";
import { auditFieldChanges } from "../shared/audit-log.js";
import type { StaffIdentity, StaffRole } from "./staff-sessions.js";

const state = vi.hoisted(() => ({
  row: null as null | Record<string, unknown>,
  audits: [] as Array<Record<string, unknown>>,
  lockedReads: 0,
}));

const { validateStaffSession } = vi.hoisted(() => ({ validateStaffSession: vi.fn() }));
vi.mock("./staff-sessions.js", async () => {
  const actual = await vi.importActual<typeof import("./staff-sessions.js")>("./staff-sessions.js");
  return { ...actual, validateStaffSession };
});

vi.mock("./db.js", async () => {
  const schema = await import("../drizzle/schema.js");
  const reader = {
    select() {
      return {
        from() {
          return {
            where() {
              const rows = async () => (state.row ? [{ ...state.row }] : []);
              return {
                limit: rows,
                for() {
                  state.lockedReads += 1;
                  return { limit: rows };
                },
              };
            },
          };
        },
      };
    },
  };
  const tx = {
    ...reader,
    update() {
      return {
        set(values: Record<string, unknown>) {
          return {
            async where() {
              state.row = { ...state.row, ...values };
            },
          };
        },
      };
    },
    insert(table: unknown) {
      return {
        async values(values: Record<string, unknown>) {
          if (table === schema.auditEvents) state.audits.push(values);
          else state.row = { ...values };
        },
      };
    },
  };
  return {
    schema,
    pool: {},
    db: { ...reader, transaction: async (work: (t: unknown) => Promise<unknown>) => work(tx) },
  };
});

import { appRouter } from "./routers.js";
import { getFactorySettings } from "./factory-settings.js";

function identity(roles: StaffRole[], userId = 7): StaffIdentity {
  return { userId, sessionId: 1, name: "موظف", loginName: "u", roles, expiresAt: Date.now() + 60_000 };
}

function caller(staff: StaffIdentity | null) {
  validateStaffSession.mockImplementation(async (token: string | undefined) => (token && staff ? staff : null));
  return appRouter.createCaller({ staffToken: staff ? "t" : undefined });
}

const seeded = { id: 1, ...DEFAULT_FACTORY_SETTINGS, updatedAt: 1000, updatedByStaffUserId: null };

beforeEach(() => {
  state.row = { ...seeded };
  state.audits = [];
  state.lockedReads = 0;
  validateStaffSession.mockReset();
});

describe("factory settings definitions", () => {
  it("declares the requested defaults", () => {
    expect(DEFAULT_FACTORY_SETTINGS).toEqual({
      productionMaterialGate: "warn",
      teamSequence: "flexible",
      approvalAdvanceGate: "warn",
      releaseBeforeFullPayment: "admin_with_reason",
      salesPersonVisibility: "own",
    });
  });

  it("gives every option a one-line Arabic meaning", () => {
    for (const definition of FACTORY_SETTING_DEFINITIONS) {
      expect(definition.titleAr).toMatch(/[؀-ۿ]/);
      for (const option of definition.options) {
        expect(option.meaningAr).toMatch(/[؀-ۿ]/);
        expect(option.meaningAr).not.toContain("\n");
      }
    }
  });

  it("falls back to the default for an unknown stored value", () => {
    expect(normalizeFactorySettings({ teamSequence: "chaos", productionMaterialGate: "block" })).toEqual({
      ...DEFAULT_FACTORY_SETTINGS,
      productionMaterialGate: "block",
    });
    expect(normalizeFactorySettings(null)).toEqual(DEFAULT_FACTORY_SETTINGS);
  });
});

describe("getFactorySettings", () => {
  it("reads the stored row at call time", async () => {
    expect(await getFactorySettings()).toEqual(DEFAULT_FACTORY_SETTINGS);
    state.row = { ...seeded, ...STRICT_FACTORY_SETTINGS };
    expect(await getFactorySettings()).toEqual(STRICT_FACTORY_SETTINGS);
  });

  it("reads the declared defaults when the row is missing", async () => {
    state.row = null;
    expect(await getFactorySettings()).toEqual(DEFAULT_FACTORY_SETTINGS);
  });
});

describe("factorySettings router", () => {
  it("lets an admin save every setting with an audit row holding before, after and reason", async () => {
    const result = await caller(identity(["admin"])).factorySettings.save({
      ...STRICT_FACTORY_SETTINGS,
      expectedUpdatedAt: 1000,
      reason: "تجربة",
    });
    expect(result.applied).toBe(true);
    expect(state.lockedReads).toBe(1);
    expect(state.row).toMatchObject({ ...STRICT_FACTORY_SETTINGS, updatedByStaffUserId: 7 });
    expect(state.audits).toHaveLength(1);
    expect(state.audits[0]).toMatchObject({
      eventType: "factory.settings.updated",
      entityType: "factory_settings",
      entityId: 1,
      actorStaffUserId: 7,
      beforeJson: DEFAULT_FACTORY_SETTINGS,
      afterJson: { ...STRICT_FACTORY_SETTINGS, reason: "تجربة" },
    });
    const changes = auditFieldChanges(state.audits[0].beforeJson, state.audits[0].afterJson);
    expect(changes.find((change) => change.field === "teamSequence")).toMatchObject({
      label: "تسلسل الفرق",
      before: "مرن",
      after: "صارم",
    });
  });

  it("refuses a stale expectedUpdatedAt and writes nothing", async () => {
    await expect(
      caller(identity(["admin"])).factorySettings.save({ ...STRICT_FACTORY_SETTINGS, expectedUpdatedAt: 999 })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(state.audits).toHaveLength(0);
    expect(state.row).toMatchObject(DEFAULT_FACTORY_SETTINGS);
  });

  it("does not audit a save that changes nothing", async () => {
    const result = await caller(identity(["admin"])).factorySettings.save({
      ...DEFAULT_FACTORY_SETTINGS,
      expectedUpdatedAt: 1000,
    });
    expect(result.applied).toBe(false);
    expect(state.audits).toHaveLength(0);
  });

  it.each<StaffRole>(["sales_coordinator", "sales_person", "stock_manager", "production_manager", "packing"])(
    "refuses %s",
    async (role) => {
      await expect(caller(identity([role])).factorySettings.get()).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        caller(identity([role])).factorySettings.save({ ...STRICT_FACTORY_SETTINGS, expectedUpdatedAt: 1000 })
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
  );

  it("requires a staff session even to read the informational copy", async () => {
    await expect(caller(null).factorySettings.current()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(caller(identity(["packing"])).factorySettings.current()).resolves.toEqual(DEFAULT_FACTORY_SETTINGS);
  });
});
