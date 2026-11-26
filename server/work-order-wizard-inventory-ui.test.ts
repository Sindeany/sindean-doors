/**
 * Phase 2B-4B-7 — Work Order wizard must not deduct browser inventory.
 */
import { existsSync, readFileSync } from "fs";
import { describe, expect, it } from "vitest";

function source(path: string): string {
  return readFileSync(path, "utf8");
}

describe("CreateWorkOrderWizard inventory neutrality", () => {
  const wizard = source("client/src/components/admin/CreateWorkOrderWizard.tsx");

  it("does not import or call consumeMaterialsForWorkOrder", () => {
    expect(wizard).not.toContain("consumeMaterialsForWorkOrder");
    expect(wizard).not.toContain("MaterialConsumption");
  });

  it("does not call server inventory.consumeForWorkOrder", () => {
    expect(wizard).not.toMatch(/inventory\.consumeForWorkOrder/);
    expect(wizard).not.toMatch(/trpc\.inventory\.consumeForWorkOrder/);
  });

  it("still creates work orders through workOrders.create", () => {
    expect(wizard).toContain("trpc.workOrders.create.useMutation");
    expect(wizard).toContain("createMutation.mutateAsync");
  });

  it("success messaging does not claim materials were deducted", () => {
    expect(wizard).toContain("تم إنشاء أمر التشغيل");
    expect(wizard).toContain("صرف المواد يتم لاحقًا من خلال إصدار المواد");
    expect(wizard).not.toContain("تم خصم المواد من المخزون");
  });

  it("step 3 reads materials from the approved BOM snapshot on the server, never from local stock", () => {
    // The old panel used a hardcoded per-door formula over a localStorage demo inventory
    // (e.g. a zero-stock "Mortise" lock) and contradicted the approved BOM snapshot.
    expect(wizard).not.toContain("checkMaterialAvailability");
    expect(wizard).not.toContain("@/stores/inventoryStore");
    expect(wizard).toContain("trpc.materialRelease.deskDetails.useQuery");
    expect(wizard).toContain("coverageGaps");
    expect(wizard).toContain("validateStep");
    const validate = wizard.slice(
      wizard.indexOf("function validateStep"),
      wizard.indexOf("const createMutation")
    );
    expect(validate).not.toContain("materialRelease");
    expect(validate).not.toContain("materialsOk");
  });
});

describe("inventoryStore consume helper callers", () => {
  it("does not keep a browser inventory store for the wizard to call", () => {
    expect(existsSync("client/src/stores/inventoryStore.ts")).toBe(false);
    const wizard = source("client/src/components/admin/CreateWorkOrderWizard.tsx");
    expect(wizard).not.toContain("consumeMaterialsForWorkOrder");
    expect(wizard).not.toContain("@/stores/inventoryStore");
  });
});
