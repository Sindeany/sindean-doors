/**
 * vi.mock factory for "./factory-settings.js": pins the pre-phase-2 behaviour
 * (strict sequence, material block, advance block, no early release, all visible),
 * so the older tests keep exercising the strict rules they were written for.
 *
 *   vi.mock("./factory-settings.js", () => import("./test-support/strict-factory-settings.js"));
 */
import { STRICT_FACTORY_SETTINGS, type FactorySettings } from "../../shared/factory-settings.js";

let current: FactorySettings = { ...STRICT_FACTORY_SETTINGS };

/** Tests of the new modes switch one setting at a time. */
export function setTestFactorySettings(patch: Partial<FactorySettings>): void {
  current = { ...current, ...patch };
}

export function resetTestFactorySettings(): void {
  current = { ...STRICT_FACTORY_SETTINGS };
}

export async function getFactorySettings(): Promise<FactorySettings> {
  return { ...current };
}

export async function readFactorySettingsView() {
  return { ...current, updatedAt: 1, updatedByStaffUserId: null };
}

export async function saveFactorySettings(): Promise<never> {
  throw new Error("saveFactorySettings is not available in this test");
}

export const FACTORY_SETTINGS_ROW_ID = 1;
export const FACTORY_SETTINGS_UPDATED_EVENT = "factory.settings.updated";
export const FACTORY_SETTINGS_CONFLICT = "conflict";
