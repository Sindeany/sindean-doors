/**
 * Prefill navigation, dimensions, and wizard isolation.
 * These tests call the same functions the page and wizard use.
 * They do not open a database and do not mount React: this repo has no jsdom
 * or Testing Library, so browser clicks are not executed here.
 */
import { readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import { labelCatalogTokens } from "@/lib/catalogLabels";
import {
  commercialManufacturingBlock,
  doorAfterConfigurationEdit,
  doorsWithConfirmedManufacture,
  formAfterOrderSelection,
  prefillOrderIdFromSearch,
  prefillStatusMessage,
  prefillWizardData,
  resolvePrefillLoad,
  submissionOrderId,
  unconfirmedCommercialManufacture,
  wizardDismissDecision,
  wizardIsOpen,
  wizardMayStartMutation,
  wizardMutationUiEffects,
  wizardSessionAfterClose,
  wizardSessionAfterSearch,
  wizardSessionOpenManual,
  type CommercialOrderPrefillSource,
  type ManufacturingDoorCheck,
  type WizardMutationOrigin,
  type WizardSession,
} from "@/pages/admin/workOrderPrefill";

const orderA: CommercialOrderPrefillSource = {
  id: 15,
  status: "confirmed",
  commercialStatus: "approved",
  customerName: "عميل أ",
  customerPhone: "0500000015",
  notes: "ملاحظة أ",
  priority: "vip",
  productName: "Classic 100",
  totalDoors: 3,
  dimensions: { width: 90.5, door_leaf_height: 200, opening_height: 215 },
  selections: { color_choice: "Walnut", lock: "standard_lock", hinge: "butterfly" },
};

const orderB: CommercialOrderPrefillSource = {
  ...orderA,
  id: 16,
  customerName: "عميل ب",
  customerPhone: "0500000016",
  notes: "ملاحظة ب",
  dimensions: { width: 80, door_leaf_height: 190, opening_height: 198 },
};

function blankForm(orderId: number | null = null) {
  return {
    orderId,
    poNumber: "",
    distributorName: "",
    distributorPhone: "",
    notes: "",
    priority: "normal" as const,
    orderType: "standard" as const,
    doors: [] as Array<{ code: string }>,
    deptTasks: [] as string[],
    supervisorName: "مشرف",
  };
}

describe("query-only prefill navigation", () => {
  it("reads the canonical prefill id and ignores a coerced or unrelated id", () => {
    expect(prefillOrderIdFromSearch("?prefillOrder=15")).toBe(15);
    expect(prefillOrderIdFromSearch("prefillOrder=16&orderId=15")).toBe(16);
    for (const search of ["", "?prefillOrder=", "?prefillOrder=1.5", "?prefillOrder=12abc", "?orderId=15"]) {
      expect(prefillOrderIdFromSearch(search)).toBeNull();
    }
  });

  it("switches the wizard session from A to B before B's payload arrives", () => {
    let session: WizardSession = { mode: "closed", generation: 0 };
    session = wizardSessionAfterSearch(session, 15);
    expect(session).toEqual({ mode: "prefill", orderId: 15, generation: 1 });
    session = wizardSessionAfterSearch(session, 16);
    expect(session).toEqual({ mode: "prefill", orderId: 16, generation: 2 });

    const lateA = resolvePrefillLoad({ requestedId: 16, order: orderA, isError: false });
    expect(lateA.kind).toBe("loading");
    expect(prefillWizardData(lateA, session)).toBeUndefined();
    expect(wizardIsOpen(session, undefined)).toBe(false);
    expect(prefillStatusMessage(lateA)).toContain("#16");

    const readyB = resolvePrefillLoad({ requestedId: 16, order: orderB, isError: false });
    const prefillB = prefillWizardData(readyB, session);
    expect(prefillB?.orderId).toBe(16);
    expect(prefillB?.distributorName).toBe("عميل ب");
    expect(prefillB?.doors[0]).toMatchObject({ width: 80, height: 190 });
    expect(prefillB?.openingHeightCm).toBe(198);
    expect(() => submissionOrderId(15, 16)).toThrow(/طلب مختلف/);
    expect(submissionOrderId(16, 16)).toBe(16);
  });

  it("does not reopen a closed wizard when A's response arrives after the query is cleared", () => {
    let session = wizardSessionAfterSearch({ mode: "closed", generation: 0 }, 15);
    const loading = resolvePrefillLoad({ requestedId: 15, order: undefined, isError: false });
    expect(loading.kind).toBe("loading");
    expect(wizardIsOpen(session, prefillWizardData(loading, session))).toBe(false);

    session = wizardSessionAfterClose(session);
    session = wizardSessionAfterSearch(session, null);
    const late = resolvePrefillLoad({ requestedId: null, order: orderA, isError: false });
    expect(session).toEqual({ mode: "closed", generation: 2 });
    expect(late.kind).toBe("idle");
    expect(wizardIsOpen(session, prefillWizardData(late, session))).toBe(false);
  });

  it("opens a blank manual wizard after closing A and keeps a later prefill from restoring A", () => {
    let session = wizardSessionAfterSearch({ mode: "closed", generation: 0 }, 15);
    session = wizardSessionAfterClose(session);
    session = wizardSessionAfterSearch(session, null);
    session = wizardSessionOpenManual(session, null);
    expect(session).toEqual({ mode: "manual", generation: 3 });
    expect(wizardIsOpen(session, undefined)).toBe(true);
    expect(prefillWizardData(resolvePrefillLoad({
      requestedId: null,
      order: orderA,
      isError: false,
    }), session)).toBeUndefined();

    session = wizardSessionAfterSearch(session, 16);
    expect(session).toEqual({ mode: "prefill", orderId: 16, generation: 4 });
  });

  it("refuses a missing, cancelled, or rejected order without substituting another order", () => {
    const missing = resolvePrefillLoad({ requestedId: 99, order: undefined, isError: true });
    expect(missing).toMatchObject({ kind: "failed", orderId: 99 });
    expect(prefillWizardData(missing, { mode: "prefill", orderId: 99, generation: 1 })).toBeUndefined();

    const cancelled = resolvePrefillLoad({
      requestedId: 15,
      order: { ...orderA, status: "cancelled", commercialStatus: null },
      isError: false,
    });
    expect(cancelled).toMatchObject({ kind: "not-linkable", reason: "cancelled" });

    const rejected = resolvePrefillLoad({
      requestedId: 15,
      order: { ...orderA, commercialStatus: "rejected" },
      isError: false,
    });
    expect(rejected).toMatchObject({ kind: "not-linkable", reason: "rejected" });

    const unverified = resolvePrefillLoad({
      requestedId: 15,
      order: { ...orderA, status: undefined },
      isError: false,
    });
    expect(unverified).toMatchObject({ kind: "not-linkable", reason: "unverified" });
    expect(prefillStatusMessage(missing)).toContain("لم يُستخدم طلب آخر");
    expect(prefillStatusMessage(cancelled)).toContain("ملغى");
    expect(prefillStatusMessage(rejected)).toContain("مرفوض");
  });

  it("subscribes the page through wouter useSearch and clears the query with router navigation", () => {
    const page = readFileSync("client/src/pages/admin/AdminWorkOrders.tsx", "utf8");
    expect(page).toContain("useSearch()");
    expect(page).toContain('navigate("/admin/work-orders", { replace: true })');
    expect(page).toContain("wizardSessionAfterSearch");
    expect(page).toContain("prefillWizardData");
    expect(page).not.toContain("window.location.search");
    expect(page).not.toContain("replaceState");
    expect(page).not.toContain("parseInt");
    const wizardHeading = page.indexOf("Create Work Order Wizard");
    const wizardTag = page.indexOf("<CreateWorkOrderWizard", wizardHeading);
    expect(page.slice(wizardHeading, wizardTag)).not.toContain("AnimatePresence");
    expect(page).toContain("wizardDismissDecision");
    expect(page).toContain("readLivePrefillOrderId");
  });
});

describe("commercial door dimensions", () => {
  it("keeps width, leaf height, and opening height distinct and in centimeters", () => {
    const load = resolvePrefillLoad({ requestedId: 15, order: orderA, isError: false });
    expect(load.kind).toBe("open");
    if (load.kind !== "open") return;
    expect(load.prefill.doors[0]).toMatchObject({
      width: 90.5,
      height: 200,
      model: "Classic 100",
      quantity: 3,
      doorColor: "Walnut",
      lockType: "standard_lock",
      hingeType: "butterfly",
      frameColor: "",
    });
    expect(load.prefill.openingHeightCm).toBe(215);
    expect(load.prefill.distributorName).toBe("عميل أ");
    expect(load.prefill.orderId).toBe(15);
    expect(load.prefill.poNumber).toBe("");
    expect(load.prefill.confirmedDimensions).toBe(true);
  });

  it("does not turn leaf height into width or opening height into leaf height", () => {
    const leafOnly = resolvePrefillLoad({
      requestedId: 8,
      order: {
        id: 8,
        status: "new",
        commercialStatus: null,
        dimensions: { door_leaf_height: 200 },
      },
      isError: false,
    });
    expect(leafOnly.kind).toBe("open");
    if (leafOnly.kind !== "open") return;
    expect(leafOnly.prefill.doors).toEqual([]);
    expect(leafOnly.prefill.confirmedDimensions).toBe(false);
    expect(leafOnly.prefill.specificationGaps.join("\n")).toContain("عرض الباب غير موجود");
    expect(leafOnly.prefill.openingHeightCm).toBeUndefined();

    const legacyHeight = resolvePrefillLoad({
      requestedId: 9,
      order: {
        id: 9,
        status: "new",
        dimensions: { width: 90, height: 200, opening_height: 215 },
      },
      isError: false,
    });
    if (legacyHeight.kind !== "open") throw new Error("expected open");
    expect(legacyHeight.prefill.doors[0]).toMatchObject({ width: 90, height: 200 });
    expect(legacyHeight.prefill.openingHeightCm).toBe(215);

    const leafWins = resolvePrefillLoad({
      requestedId: 10,
      order: {
        id: 10,
        status: "new",
        dimensions: { width: 70, door_leaf_height: 200, height: 180, opening_height: 215 },
      },
      isError: false,
    });
    if (leafWins.kind !== "open") throw new Error("expected open");
    expect(leafWins.prefill.doors[0]).toMatchObject({ width: 70, height: 200 });
  });

  it("uses door_leaf_width only when width itself is absent", () => {
    const load = resolvePrefillLoad({
      requestedId: 11,
      order: {
        id: 11,
        status: "new",
        dimensions: { door_leaf_width: 88, door_leaf_height: 205 },
      },
      isError: false,
    });
    if (load.kind !== "open") throw new Error("expected open");
    expect(load.prefill.doors[0]).toMatchObject({ width: 88, height: 205 });

    const corruptWidth = resolvePrefillLoad({
      requestedId: 12,
      order: {
        id: 12,
        status: "new",
        dimensions: { width: "90", door_leaf_width: 88, door_leaf_height: 205 },
      },
      isError: false,
    });
    if (corruptWidth.kind !== "open") throw new Error("expected open");
    expect(corruptWidth.prefill.doors).toEqual([]);
    expect(corruptWidth.prefill.confirmedDimensions).toBe(false);
  });

  it("keeps a valid leaf size visible when opening height is corrupt, without confirming it", () => {
    const load = resolvePrefillLoad({
      requestedId: 13,
      order: {
        id: 13,
        status: "new",
        dimensions: { width: 90, door_leaf_height: 200, opening_height: "215" },
      },
      isError: false,
    });
    if (load.kind !== "open") throw new Error("expected open");
    expect(load.prefill.doors[0]).toMatchObject({ width: 90, height: 200 });
    expect(load.prefill.openingHeightCm).toBeUndefined();
    expect(load.prefill.confirmedDimensions).toBe(false);
    expect(load.prefill.specificationGaps.join("\n")).toContain("طول الفتحة الإنشائية");
  });

  it("does not turn malformed JSON into 90×210, White, or Mortise", () => {
    const load = resolvePrefillLoad({
      requestedId: 14,
      order: {
        id: 14,
        status: "confirmed",
        customerName: "عميل سليم",
        dimensions: "{not-json",
        selections: ["not-a-record"],
      },
      isError: false,
    });
    if (load.kind !== "open") throw new Error("expected open");
    expect(load.prefill.doors).toEqual([]);
    expect(load.prefill.confirmedDimensions).toBe(false);
    expect(load.prefill.distributorName).toBe("عميل سليم");
    expect(load.prefill.orderId).toBe(14);
    expect(JSON.stringify(load.prefill)).not.toContain("White");
    expect(JSON.stringify(load.prefill)).not.toContain("Mortise");
    expect(JSON.stringify(load.prefill)).not.toContain("90");
    expect(load.prefill.specificationGaps.join("\n")).toContain("تعذر قراءة مقاسات");

    const parsed = resolvePrefillLoad({
      requestedId: 17,
      order: {
        id: 17,
        status: "new",
        dimensions: JSON.stringify({ width: 90.5, door_leaf_height: 200, opening_height: 215 }),
        selections: JSON.stringify({ color_choice: "Oak" }),
      },
      isError: false,
    });
    if (parsed.kind !== "open") throw new Error("expected open");
    expect(parsed.prefill.doors[0]).toMatchObject({
      width: 90.5,
      height: 200,
      doorColor: "Oak",
      lockType: "",
      frameColor: "",
    });
    expect(parsed.prefill.openingHeightCm).toBe(215);
  });

  it("copies the order priority into the work order prefill and leaves it changeable", () => {
    const urgent = resolvePrefillLoad({
      requestedId: 21,
      order: {
        id: 21,
        status: "in_production",
        commercialStatus: "approved",
        priority: "urgent",
        customerName: "عميل مستعجل",
        productName: "باب",
        totalDoors: 2,
        dimensions: { width: 90, door_leaf_height: 210 },
        selections: { color_choice: "Oak", frame_color: "Oak" },
      },
      isError: false,
    });
    if (urgent.kind !== "open") throw new Error("expected open");
    expect(urgent.prefill.priority).toBe("urgent");

    const normal = resolvePrefillLoad({
      requestedId: 22,
      order: {
        id: 22,
        status: "in_production",
        commercialStatus: "approved",
        priority: "normal",
        customerName: "عميل عادي",
        productName: "باب",
        totalDoors: 1,
        dimensions: { width: 80, door_leaf_height: 200 },
        selections: { color_choice: "Oak", frame_color: "Oak" },
      },
      isError: false,
    });
    if (normal.kind !== "open") throw new Error("expected open");
    expect(normal.prefill.priority).toBe("normal");
  });
});

describe("wizard order isolation and submission", () => {
  it("clears order-specific fields when the manual selection changes from A to B", () => {
    const filled = {
      ...blankForm(15),
      poNumber: "PO-A",
      distributorName: "عميل أ",
      distributorPhone: "0500000015",
      notes: "ملاحظة أ",
      priority: "vip" as const,
      orderType: "custom" as const,
      doors: [{ code: "A-1", width: 90.5, height: 200 }],
      deptTasks: ["door_line"],
    };
    const firstPick = formAfterOrderSelection(blankForm(null), 15, null);
    expect(firstPick.supervisorName).toBe("مشرف");
    expect(firstPick.orderId).toBe(15);

    const switched = formAfterOrderSelection(filled, 16, null);
    expect(switched).toMatchObject({
      orderId: 16,
      poNumber: "",
      distributorName: "",
      distributorPhone: "",
      notes: "",
      priority: "normal",
      orderType: "standard",
      doors: [],
      deptTasks: [],
      supervisorName: "مشرف",
    });
    expect(submissionOrderId(switched.orderId, null)).toBe(16);
  });

  it("keeps a prefilled session locked to its order and blocks an incomplete specification", () => {
    const locked = formAfterOrderSelection(
      {
        ...blankForm(15),
        distributorName: "عميل أ",
        notes: "ملاحظة أ",
        doors: [{ code: "A-1" }],
      },
      16,
      15
    );
    expect(locked.orderId).toBe(15);
    expect(locked.distributorName).toBe("عميل أ");
    expect(locked.notes).toBe("ملاحظة أ");
    expect(() => submissionOrderId(16, 15)).toThrow(/طلب مختلف/);
    expect(submissionOrderId(15, 15)).toBe(15);

    const open = resolvePrefillLoad({ requestedId: 15, order: orderA, isError: false });
    if (open.kind !== "open") throw new Error("expected open");
    const door = open.prefill.doors[0];
    if (!door) throw new Error("expected door");
    expect(commercialManufacturingBlock({
      commercial: true,
      confirmedDimensions: open.prefill.confirmedDimensions,
      dimensionsEdited: true,
      doors: [{ ...door, code: "DOOR-001", model: door.model }],
    })).toContain("لون الإطار");

    const readyDoor = {
      ...door,
      code: "DOOR-001",
      model: door.model,
      frameColor: "Oak",
      ...unconfirmedCommercialManufacture(),
    };
    expect(commercialManufacturingBlock({
      commercial: true,
      confirmedDimensions: true,
      dimensionsEdited: true,
      doors: [readyDoor],
    })).toContain("اتجاه الباب 1");

    expect(commercialManufacturingBlock({
      commercial: true,
      confirmedDimensions: true,
      dimensionsEdited: true,
      doors: [{ ...readyDoor, direction: "left", frameType: "Flush", edgeType: "film" }],
    })).toBeNull();

    expect(commercialManufacturingBlock({
      commercial: true,
      confirmedDimensions: false,
      dimensionsEdited: false,
      doors: [],
    })).toContain("لم تُستبدل");

    expect(commercialManufacturingBlock({
      commercial: false,
      confirmedDimensions: false,
      dimensionsEdited: false,
      doors: [],
    })).toBeNull();
  });

  it("wires the wizard to the locked reset and the manufacturing block", () => {
    const wizard = readFileSync("client/src/components/admin/CreateWorkOrderWizard.tsx", "utf8");
    expect(wizard).toContain("formAfterOrderSelection");
    expect(wizard).toContain("submissionOrderId");
    expect(wizard).toContain("commercialManufacturingBlock");
    expect(wizard).toContain("orderLocked");
    expect(wizard).toContain("explicitSpecs");
    const submitStart = wizard.indexOf("async function handleSubmit");
    const submit = wizard.slice(submitStart, wizard.indexOf("onCreated({ woNumber })", submitStart));
    expect(submit).toContain("manufacturingBlock()");
    // Only the staff-confirmed fields are sent; width/height/quantity/colors/lock/hinge come from the server.
    expect(submit).toContain("confirmationGroupsFromDoors");
    expect(submit).toContain("creationPreview");
    expect(submit).not.toContain("totalValue");
    expect(submit).not.toContain("deptTasks");
    expect(submit).not.toContain("Math.random");
    // Pre-registered, consistent doors: confirmations are asked for only on the first registration,
    // and the manufacturing block must not stop the legitimate path.
    expect(submit).toContain("preview.confirmationsRequired ? manufacturingBlock() : null");
    expect(submit).toContain("if (preview.confirmationsRequired) {");
    expect(submit).not.toContain("confirmationsAllowed");
    expect(wizard).toContain("if (!preview.confirmationsRequired) return null;");
    // No silent manufacturing defaults anywhere in the wizard (staging bug: beige order showed White).
    expect(wizard).not.toMatch(/doorColor:\s*"White"/);
    expect(wizard).not.toMatch(/frameColor:\s*"White"/);
    expect(wizard).not.toMatch(/\|\|\s*"White"/);
    expect(wizard).not.toMatch(/direction:\s*"right"/);
    expect(wizard).not.toMatch(/frameType:\s*"Standard"/);
    expect(wizard).not.toMatch(/edgeType:\s*"ABS"/);
    expect(wizard).not.toMatch(/lockType:\s*"Mortise"/);
    expect(wizard).not.toContain("SUPERVISORS");
    // Derived door fields are synced from the server spec; header comes from the server too.
    expect(wizard).toContain("derivedDoorFields(");
    expect(wizard).toContain("serverPreview?.header");
    expect(wizard).toContain("registeredDoorsConsistent");
    expect(submit).toContain("wizardMutationUiEffects");
    expect(submit.indexOf("wizardMayStartMutation")).toBeGreaterThan(-1);
    expect(submit.indexOf("wizardMayStartMutation")).toBeLessThan(submit.indexOf("mutateAsync"));
    expect(submit.indexOf("submissionOrderId")).toBeGreaterThan(-1);
    expect(submit.indexOf("submissionOrderId")).toBeLessThan(submit.indexOf("mutateAsync"));
    expect(wizard).toContain("unconfirmedCommercialManufacture()");
    expect(wizard).not.toContain("exit={{ opacity: 0, scale: 0.96, y: 16 }}");
    const nextStart = wizard.indexOf("function handleNext");
    const nextBody = wizard.slice(nextStart, wizard.indexOf("function handleBack", nextStart));
    expect(nextBody).not.toContain("unconfirmedCommercialManufacture");
    expect(nextBody).not.toContain("doorAfterConfigurationEdit");
  });
});

function originOf(session: WizardSession, orderId: number): WizardMutationOrigin {
  return { generation: session.generation, orderId };
}

function sideEffects(input: {
  recorded: WizardSession;
  liveRequestedId: number | null;
  origin: WizardMutationOrigin;
  outcome: "success" | "failure";
  woNumber?: string;
  message?: string;
  url: string;
  error: string | null;
}) {
  const decision = wizardMutationUiEffects(input);
  if (decision.disposition !== "apply") {
    return { url: input.url, error: input.error, session: input.recorded, started: false };
  }
  let url = input.url;
  let error = input.error;
  if (decision.effects.some(effect => effect.type === "clear-url")) url = "";
  const failure = decision.effects.find(effect => effect.type === "failure");
  if (failure?.type === "failure") error = failure.message;
  return { url, error, session: decision.session, started: true };
}

describe("wizard session lifecycle", () => {
  const sessionA: WizardSession = { mode: "prefill", orderId: 15, generation: 1 };
  const sessionB: WizardSession = { mode: "prefill", orderId: 16, generation: 2 };

  it("refuses a submission from A once B is the active session", () => {
    expect(wizardMayStartMutation({
      recorded: sessionB,
      liveRequestedId: 16,
      origin: originOf(sessionA, 15),
    })).toBe(false);
    expect(wizardMayStartMutation({
      recorded: sessionB,
      liveRequestedId: 16,
      origin: originOf(sessionB, 16),
    })).toBe(true);
  });

  it("blocks an exiting wizard when the live request has already moved to B", () => {
    expect(wizardMayStartMutation({
      recorded: sessionA,
      liveRequestedId: 16,
      origin: originOf(sessionA, 15),
    })).toBe(false);
    const dismissed = wizardDismissDecision({
      recorded: sessionA,
      liveRequestedId: 16,
      origin: originOf(sessionA, 15),
    });
    expect(dismissed.disposition).toBe("ignore");
    expect(dismissed.session).toEqual(sessionA);
    expect(dismissed.clearUrl).toBe(false);
  });

  it("drops a late success from A without closing or clearing B", () => {
    const result = sideEffects({
      recorded: sessionB,
      liveRequestedId: 16,
      origin: originOf(sessionA, 15),
      outcome: "success",
      woNumber: "WO-A",
      url: "prefillOrder=16",
      error: null,
    });
    expect(result.started).toBe(false);
    expect(result.url).toBe("prefillOrder=16");
    expect(result.session).toEqual(sessionB);
  });

  it("drops a late failure from A without replacing B's error", () => {
    const result = sideEffects({
      recorded: sessionB,
      liveRequestedId: 16,
      origin: originOf(sessionA, 15),
      outcome: "failure",
      message: "تعذر إنشاء أمر الطلب أ",
      url: "prefillOrder=16",
      error: "ملاحظة ب",
    });
    expect(result.error).toBe("ملاحظة ب");
    expect(result.session).toEqual(sessionB);
    expect(result.url).toBe("prefillOrder=16");
  });

  it("does not revive the first A generation when navigation returns to A", () => {
    let session: WizardSession = { mode: "closed", generation: 0 };
    session = wizardSessionAfterSearch(session, 15);
    const firstA = session;
    session = wizardSessionAfterSearch(session, 16);
    session = wizardSessionAfterSearch(session, 15);
    expect(session).toEqual({ mode: "prefill", orderId: 15, generation: 3 });
    expect(wizardMayStartMutation({
      recorded: session,
      liveRequestedId: 15,
      origin: originOf(firstA, 15),
    })).toBe(false);
    const late = sideEffects({
      recorded: session,
      liveRequestedId: 15,
      origin: originOf(firstA, 15),
      outcome: "success",
      woNumber: "WO-OLD-A",
      url: "prefillOrder=15",
      error: null,
    });
    expect(late.session).toEqual(session);
    expect(late.url).toBe("prefillOrder=15");
  });

  it("closes and clears the URL when the current prefill session succeeds", () => {
    const result = sideEffects({
      recorded: sessionA,
      liveRequestedId: 15,
      origin: originOf(sessionA, 15),
      outcome: "success",
      woNumber: "WO-A",
      url: "prefillOrder=15",
      error: null,
    });
    expect(result.started).toBe(true);
    expect(result.url).toBe("");
    expect(result.session).toEqual({ mode: "closed", generation: 2 });
  });

  it("shows a failure only for the session that started the request", () => {
    const result = sideEffects({
      recorded: sessionA,
      liveRequestedId: 15,
      origin: originOf(sessionA, 15),
      outcome: "failure",
      message: "تعذر إنشاء أمر الطلب أ",
      url: "prefillOrder=15",
      error: null,
    });
    expect(result.error).toBe("تعذر إنشاء أمر الطلب أ");
    expect(result.session).toEqual(sessionA);
    expect(result.url).toBe("prefillOrder=15");
  });

  it("ignores a response that arrives after the wizard was closed, including a later reopen", () => {
    let session = wizardSessionAfterClose(sessionA);
    const closed = sideEffects({
      recorded: session,
      liveRequestedId: null,
      origin: originOf(sessionA, 15),
      outcome: "success",
      woNumber: "WO-A",
      url: "",
      error: null,
    });
    expect(closed.session).toEqual({ mode: "closed", generation: 2 });
    expect(closed.url).toBe("");

    session = wizardSessionAfterSearch(session, 15);
    expect(session.generation).not.toBe(sessionA.generation);
    const reopened = sideEffects({
      recorded: session,
      liveRequestedId: 15,
      origin: originOf(sessionA, 15),
      outcome: "failure",
      message: "تعذر إنشاء أمر الطلب أ",
      url: "prefillOrder=15",
      error: null,
    });
    expect(reopened.error).toBeNull();
    expect(reopened.session).toEqual(session);
  });

  it("keeps a manual wizard usable after a previous prefill session", () => {
    let session = wizardSessionAfterClose(sessionA);
    session = wizardSessionAfterSearch(session, null);
    session = wizardSessionOpenManual(session, null);
    expect(wizardIsOpen(session, undefined)).toBe(true);
    expect(wizardMayStartMutation({
      recorded: session,
      liveRequestedId: null,
      origin: originOf(sessionA, 15),
    })).toBe(false);
    expect(wizardMayStartMutation({
      recorded: session,
      liveRequestedId: null,
      origin: originOf(session, 21),
    })).toBe(true);
    const created = sideEffects({
      recorded: session,
      liveRequestedId: null,
      origin: originOf(session, 21),
      outcome: "success",
      woNumber: "WO-MANUAL",
      url: "",
      error: null,
    });
    expect(created.started).toBe(true);
    expect(created.url).toBe("");
    expect(created.session.mode).toBe("closed");
  });
});

describe("explicit commercial manufacture confirmation", () => {
  function readyDoor(overrides: Partial<ManufacturingDoorCheck> = {}): ManufacturingDoorCheck {
    return {
      code: "DOOR-001",
      model: "Classic 100",
      width: 90.5,
      height: 200,
      doorColor: "Walnut",
      frameColor: "Oak",
      lockType: "standard_lock",
      hingeType: "butterfly",
      quantity: 3,
      ...unconfirmedCommercialManufacture(),
      ...overrides,
    };
  }

  it("blocks issuance until direction, frame type, and edge type are each chosen", () => {
    const base = {
      commercial: true,
      confirmedDimensions: true,
      dimensionsEdited: true,
    };
    expect(commercialManufacturingBlock({
      ...base,
      doors: [readyDoor({ direction: "left", frameType: "Flush" })],
    })).toContain("نوع حافة الباب 1");
    expect(commercialManufacturingBlock({
      ...base,
      doors: [readyDoor({ direction: "left", edgeType: "ABS" })],
    })).toContain("نوع إطار الباب 1");
    expect(commercialManufacturingBlock({
      ...base,
      doors: [readyDoor({ frameType: "Flush", edgeType: "film" })],
    })).toContain("اتجاه الباب 1");
    expect(commercialManufacturingBlock({
      ...base,
      doors: [
        readyDoor({ direction: "left", frameType: "Flush", edgeType: "film" }),
        readyDoor({ code: "DOOR-002", direction: "right", frameType: "Standard" }),
      ],
    })).toContain("نوع حافة الباب 2");
  });

  it("permits issuance only from the values the employee confirmed", () => {
    const door = readyDoor({ direction: "left", frameType: "Flush", edgeType: "film" });
    expect(commercialManufacturingBlock({
      commercial: true,
      confirmedDimensions: true,
      dimensionsEdited: true,
      doors: [door],
    })).toBeNull();
    expect(doorsWithConfirmedManufacture([readyDoor(), door])).toBeNull();
    const issued = doorsWithConfirmedManufacture([door]);
    expect(issued?.[0]).toMatchObject({
      direction: "left",
      frameType: "Flush",
      edgeType: "film",
    });
    expect(issued?.[0]?.direction).not.toBe("right");
    expect(issued?.[0]?.frameType).not.toBe("Standard");
    expect(issued?.[0]?.edgeType).not.toBe("ABS");
  });

  it("resets one door's confirmation when its model or size changes and keeps the other door", () => {
    const first = readyDoor({ direction: "left", frameType: "Flush", edgeType: "film" });
    const second = readyDoor({
      code: "DOOR-002",
      direction: "right",
      frameType: "Standard",
      edgeType: "ABS",
    });
    const edited = doorAfterConfigurationEdit(first, { width: 91 }, true);
    expect(edited).toMatchObject({ width: 91, direction: "", frameType: "", edgeType: "" });
    expect(doorAfterConfigurationEdit(second, { doorColor: "Oak" }, true)).toMatchObject({
      direction: "right",
      frameType: "Standard",
      edgeType: "ABS",
    });
    expect(commercialManufacturingBlock({
      commercial: true,
      confirmedDimensions: true,
      dimensionsEdited: true,
      doors: [edited, second],
    })).toContain("اتجاه الباب 1");
    expect(doorAfterConfigurationEdit(first, { model: "Modern 200" }, true)).toMatchObject({
      model: "Modern 200",
      direction: "",
      frameType: "",
      edgeType: "",
    });
    expect(doorAfterConfigurationEdit(first, { height: 205 }, true)).toMatchObject({
      height: 205,
      direction: "",
      frameType: "",
      edgeType: "",
    });
    expect(doorAfterConfigurationEdit(first, { width: 91 }, false)).toMatchObject({
      width: 91,
      direction: "left",
      frameType: "Flush",
      edgeType: "film",
    });
  });

  it("keeps a confirmed choice while moving between wizard steps", () => {
    const confirmed = readyDoor({ direction: "right", frameType: "Rebated", edgeType: "ABS" });
    const afterColorEdit = doorAfterConfigurationEdit(confirmed, { doorColor: "Ivory" }, true);
    expect(afterColorEdit).toMatchObject({
      direction: "right",
      frameType: "Rebated",
      edgeType: "ABS",
      doorColor: "Ivory",
    });
    expect(doorsWithConfirmedManufacture([afterColorEdit])?.[0]?.frameType).toBe("Rebated");
  });

  it("does not put an unverified manufacturing default on a commercial prefill", () => {
    const load = resolvePrefillLoad({ requestedId: 15, order: orderA, isError: false });
    if (load.kind !== "open") throw new Error("expected open");
    expect(load.prefill.specificationGaps.join("\n")).toContain("اتجاه الفتح");
    expect(load.prefill.doors[0]).not.toHaveProperty("direction");
    expect(load.prefill.doors[0]).not.toHaveProperty("frameType");
    expect(load.prefill.doors[0]).not.toHaveProperty("edgeType");
    const seeded = { ...load.prefill.doors[0], code: "DOOR-001", ...unconfirmedCommercialManufacture() };
    expect(doorsWithConfirmedManufacture([seeded])).toBeNull();
    expect(JSON.stringify(unconfirmedCommercialManufacture())).not.toContain("Standard");
    expect(JSON.stringify(unconfirmedCommercialManufacture())).not.toContain("ABS");
  });
});

const colorCatalog = [
  {
    id: "door_color",
    enabled: true,
    groups: [
      {
        id: "color_choice",
        label: "اللون",
        enabled: true,
        values: [
          { id: "beige", label: "بيج" },
          { id: "white", label: "أبيض" },
        ],
      },
      {
        id: "frame_color",
        label: "لون الإطار",
        enabled: true,
        values: [
          { id: "same_as_door", label: "نفس لون الباب" },
          { id: "white", label: "أبيض" },
        ],
      },
    ],
  },
];

function openGaps(order: CommercialOrderPrefillSource): string {
  const load = resolvePrefillLoad({ requestedId: 15, order, isError: false });
  if (load.kind !== "open") throw new Error("expected open");
  return load.prefill.specificationGaps.join("\n");
}

describe("commercial prefill notes follow stored fields", () => {
  it("names a stored same-as-door frame color and does not call it missing", () => {
    const gaps = openGaps({
      ...orderA,
      selections: { color_choice: "beige", frame_color: "same_as_door", lock: "standard_lock", hinge: "butterfly" },
    });
    expect(gaps).not.toContain("لون الإطار غير موجود");
    expect(gaps).toContain("لون الإطار من الطلب: نفس لون الباب (beige)");
    expect(labelCatalogTokens(colorCatalog, "لون الإطار من الطلب: نفس لون الباب (beige)")).toBe(
      "لون الإطار من الطلب: نفس لون الباب (بيج)",
    );
  });

  it("names an explicit stored frame color from the catalog id", () => {
    const gaps = openGaps({
      ...orderA,
      selections: { color_choice: "beige", frame_color: "white", lock: "standard_lock", hinge: "butterfly" },
    });
    expect(gaps).not.toContain("لون الإطار غير موجود");
    expect(gaps).toContain("لون الإطار من الطلب: white");
    expect(labelCatalogTokens(colorCatalog, "لون الإطار من الطلب: white")).toBe("لون الإطار من الطلب: أبيض");
  });

  it("warns only when the commercial order has no frame_color", () => {
    const gaps = openGaps(orderA);
    expect(gaps).toContain("لون الإطار غير موجود في الطلب التجاري ويحتاج اختياراً قبل الإصدار.");
  });

  it("does not describe a present selection as missing, and does not invent one that failed to parse", () => {
    const present = openGaps({
      ...orderA,
      selections: {
        color_choice: "beige",
        frame_color: "white",
        lock: "standard_lock",
        hinge: "butterfly",
        direction: "left",
      },
    });
    expect(present).not.toContain("لون الباب غير موجود");
    expect(present).not.toContain("القفل غير موجود");
    expect(present).not.toContain("المفصلات غير موجودة");
    expect(present).not.toContain("اتجاه الفتح غير موجود");
    expect(present).not.toContain("اتجاه الفتح ونوع الإطار ونوع الحافة غير موجودة");
    expect(present).toContain("اتجاه الفتح من الطلب: left");
    expect(present).toContain("نوع الإطار غير موجود في الطلب التجاري");
    expect(present).toContain("نوع الحافة غير موجود في الطلب التجاري");

    const invalid = openGaps({
      ...orderA,
      selections: { color_choice: 4, lock: "standard_lock", hinge: "butterfly" },
    });
    expect(invalid).not.toContain("لون الباب غير موجود");
    expect(invalid).toContain("لون الباب في الطلب ليس نصاً مخزناً صالحاً");

    const unreadable = openGaps({
      ...orderA,
      dimensions: { width: 90, door_leaf_height: 200 },
      selections: ["not-a-record"],
    });
    expect(unreadable).toContain("تعذر قراءة خيارات");
    expect(unreadable).not.toContain("لون الإطار غير موجود");
    expect(unreadable).not.toContain("لون الباب غير موجود");
  });

  it("labels the review-box sentences with the catalog when the wizard renders them", () => {
    const wizard = readFileSync("client/src/components/admin/CreateWorkOrderWizard.tsx", "utf8");
    const listStart = wizard.indexOf("specificationGaps?.map");
    expect(wizard.slice(listStart, listStart + 180)).toContain("catalogLabel.text(gap)");
  });
});
