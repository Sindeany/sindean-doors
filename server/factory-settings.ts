import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
import type { MySql2Database } from "drizzle-orm/mysql2";
import * as schema from "../drizzle/schema.js";
import {
  normalizeFactorySettings,
  type FactorySettings,
} from "../shared/factory-settings.js";
import { db } from "./db.js";

export type { FactorySettings } from "../shared/factory-settings.js";

/**
 * Factory settings are a single typed row (id = 1). Every server decision that depends on a
 * setting calls getFactorySettings() at decision time; nothing is cached and the browser copy
 * is never trusted. A missing row reads as the declared defaults (the same values the migration seeds).
 */
export const FACTORY_SETTINGS_ROW_ID = 1;
export const FACTORY_SETTINGS_UPDATED_EVENT = "factory.settings.updated";
export const FACTORY_SETTINGS_CONFLICT =
  "تغيرت الإعدادات من شاشة أخرى بعد فتح الصفحة. حدّث الصفحة وأعد التعديل.";

type SettingsReader = Pick<MySql2Database<typeof schema>, "select">;
type SettingsTx = Pick<MySql2Database<typeof schema>, "select" | "insert" | "update">;

export type FactorySettingsView = FactorySettings & {
  updatedAt: number | null;
  updatedByStaffUserId: number | null;
};

async function readRow(reader: SettingsReader, lock: boolean) {
  const query = reader
    .select()
    .from(schema.factorySettings)
    .where(eq(schema.factorySettings.id, FACTORY_SETTINGS_ROW_ID));
  const [row] = lock ? await query.for("update").limit(1) : await query.limit(1);
  return row ?? null;
}

export async function readFactorySettingsView(reader: SettingsReader = db): Promise<FactorySettingsView> {
  const row = await readRow(reader, false);
  return {
    ...normalizeFactorySettings(row),
    updatedAt: row ? Number(row.updatedAt) : null,
    updatedByStaffUserId: row?.updatedByStaffUserId ?? null,
  };
}

/** The settings that govern a decision. Read fresh from the database on every call. */
export async function getFactorySettings(reader: SettingsReader = db): Promise<FactorySettings> {
  const view = await readFactorySettingsView(reader);
  return {
    productionMaterialGate: view.productionMaterialGate,
    teamSequence: view.teamSequence,
    approvalAdvanceGate: view.approvalAdvanceGate,
    releaseBeforeFullPayment: view.releaseBeforeFullPayment,
    salesPersonVisibility: view.salesPersonVisibility,
  };
}

/**
 * Saves every setting at once under an optimistic check (same contract as productOptions.save):
 * expectedUpdatedAt must equal the stored updated_at, or null when no row exists yet.
 * Writes one audit event with the full before/after, the actor, and the optional reason.
 */
export async function saveFactorySettings(
  tx: SettingsTx,
  actorStaffUserId: number,
  input: FactorySettings & { expectedUpdatedAt: number | null; reason?: string | null },
  now = Date.now()
): Promise<FactorySettingsView & { applied: boolean }> {
  if (!Number.isInteger(actorStaffUserId) || actorStaffUserId <= 0) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: "هوية الموظف غير صالحة" });
  }
  const next = normalizeFactorySettings(input);
  const existing = await readRow(tx, true);
  const storedUpdatedAt = existing ? Number(existing.updatedAt) : null;
  if (storedUpdatedAt !== input.expectedUpdatedAt) {
    throw new TRPCError({ code: "CONFLICT", message: FACTORY_SETTINGS_CONFLICT });
  }
  const before = normalizeFactorySettings(existing);
  const changed = (Object.keys(next) as Array<keyof FactorySettings>).filter((key) => before[key] !== next[key]);
  if (existing && changed.length === 0) {
    return { ...before, updatedAt: storedUpdatedAt, updatedByStaffUserId: existing.updatedByStaffUserId ?? null, applied: false };
  }
  // Strictly increasing so a stale expectedUpdatedAt can never match again.
  const updatedAt = storedUpdatedAt != null && now <= storedUpdatedAt ? storedUpdatedAt + 1 : now;
  if (existing) {
    await tx
      .update(schema.factorySettings)
      .set({ ...next, updatedAt, updatedByStaffUserId: actorStaffUserId })
      .where(eq(schema.factorySettings.id, FACTORY_SETTINGS_ROW_ID));
  } else {
    await tx.insert(schema.factorySettings).values({
      id: FACTORY_SETTINGS_ROW_ID,
      ...next,
      updatedAt,
      updatedByStaffUserId: actorStaffUserId,
    });
  }
  const reason = typeof input.reason === "string" && input.reason.trim() ? input.reason.trim() : null;
  await tx.insert(schema.auditEvents).values({
    eventType: FACTORY_SETTINGS_UPDATED_EVENT,
    entityType: "factory_settings",
    entityId: FACTORY_SETTINGS_ROW_ID,
    canonicalNumber: null,
    actorStaffUserId,
    occurredAt: now,
    beforeJson: existing ? before : null,
    afterJson: { ...next, ...(reason ? { reason } : {}) },
  });
  return { ...next, updatedAt, updatedByStaffUserId: actorStaffUserId, applied: true };
}
