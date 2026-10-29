/**
 * Staff payment desk UI.
 *
 * Two kinds of proof live here:
 *  - behavior tests call the pure helpers in client/src/lib/staffOrderPayment.ts
 *  - structural tests read the page, route, and navigation sources
 * There is no DOM or browser here. A real browser pass is a separate step.
 * Server read/authorization behavior is covered in advance-payment.test.ts.
 */
import { readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import {
  adminAreaShouldRedirectOnUnauthorized,
  isStaffGatedAdminProcedure,
} from "@/lib/staffIdentity";
import {
  MAX_MINOR_UNITS,
  PAYMENT_DESK_PATH,
  PAYMENT_REFERENCE_MAX_LENGTH,
  REFRESH_FAILED_AFTER_PAYMENT_WARNING,
  SAR_ERROR_MESSAGES,
  STALE_FINANCIALS_WARNING,
  UNCERTAIN_PAYMENT_MESSAGE,
  acceptedTotalSubmitBlock,
  canUsePaymentDesk,
  classifyPaymentFailure,
  commercialStatusLabelAr,
  formatMinorAsSar,
  formatReceivedAt,
  minorExceeds,
  normalizeCanonicalInput,
  paymentDeskAccess,
  paymentDeskPageAccess,
  paymentSubmitBlock,
  parseSarToMinor,
  updateOrderSessionMap,
  validateAcceptedTotalForm,
  validatePaymentForm,
  type OrderSessionState,
} from "@/lib/staffOrderPayment";

function source(path: string): string {
  return readFileSync(path, "utf8");
}

const ARABIC = /[\u0600-\u06FF]/;

describe("payment desk access", () => {
  it("allows sales_coordinator alone or combined with other roles", () => {
    expect(canUsePaymentDesk(["sales_coordinator"])).toBe(true);
    expect(canUsePaymentDesk(["admin", "sales_coordinator"])).toBe(true);
    expect(canUsePaymentDesk(["stock_manager", "sales_coordinator", "packing"])).toBe(true);
    expect(paymentDeskAccess({ roles: ["admin", "sales_coordinator"] }, "success")).toBe("allowed");
  });

  it("rejects admin alone, sales_person, and every other role", () => {
    for (const role of [
      "admin",
      "sales_person",
      "stock_manager",
      "production_manager",
      "laminating",
      "cutting",
      "auto_line",
      "frame_architrave",
      "packing",
    ]) {
      expect(canUsePaymentDesk([role])).toBe(false);
      expect(paymentDeskAccess({ roles: [role] }, "success")).toBe("forbidden");
    }
    expect(canUsePaymentDesk([])).toBe(false);
    expect(canUsePaymentDesk(null)).toBe(false);
    expect(canUsePaymentDesk(undefined)).toBe(false);
  });

  it("asks for the staff identity when the staff session is missing or failed", () => {
    expect(paymentDeskAccess(undefined, "pending")).toBe("loading");
    expect(paymentDeskAccess(undefined, "error")).toBe("needs_staff_identity");
    expect(paymentDeskAccess(null, "success")).toBe("needs_staff_identity");
  });

  it("ignores a legacy admin session and a customer session", () => {
    expect(
      paymentDeskPageAccess({
        staff: undefined,
        staffStatus: "error",
        legacyAdminSession: true,
        customerSession: true,
      })
    ).toBe("needs_staff_identity");
    expect(
      paymentDeskPageAccess({
        staff: { roles: ["admin"] },
        staffStatus: "success",
        legacyAdminSession: true,
        customerSession: true,
      })
    ).toBe("forbidden");
  });
});

describe("canonical number lookup input", () => {
  it("normalizes case and spacing", () => {
    expect(normalizeCanonicalInput("  sd-2026-000123 ")).toEqual({ ok: true, value: "SD-2026-000123" });
  });

  it("rejects empty and malformed input with Arabic messages", () => {
    for (const bad of ["", "   ", "123", "SD 2026 1", "SD-2026-1;DROP", "A".repeat(40)]) {
      const result = normalizeCanonicalInput(bad);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.message).toMatch(ARABIC);
    }
  });
});

describe("exact SAR to halala conversion", () => {
  it("converts strict two-decimal SAR to minor-unit text", () => {
    expect(parseSarToMinor("10.50")).toEqual({ ok: true, minor: "1050" });
    expect(parseSarToMinor("0.01")).toEqual({ ok: true, minor: "1" });
    expect(parseSarToMinor("0.50")).toEqual({ ok: true, minor: "50" });
    expect(parseSarToMinor("1500.00")).toEqual({ ok: true, minor: "150000" });
    expect(parseSarToMinor("  25.99  ")).toEqual({ ok: true, minor: "2599" });
  });

  it("does not suffer floating-point drift", () => {
    expect(1.15 * 100).not.toBe(115);
    expect(parseSarToMinor("1.15")).toEqual({ ok: true, minor: "115" });
    expect(parseSarToMinor("0.29")).toEqual({ ok: true, minor: "29" });
    expect(parseSarToMinor("4.35")).toEqual({ ok: true, minor: "435" });
  });

  it("accepts Arabic-Indic digits and the Arabic decimal separator", () => {
    expect(parseSarToMinor("١٠٫٥٠")).toEqual({ ok: true, minor: "1050" });
    expect(parseSarToMinor("۱۰.۵۰")).toEqual({ ok: true, minor: "1050" });
  });

  it("stays exact beyond the JavaScript safe-integer range", () => {
    expect(Number.isSafeInteger(900719925474099301)).toBe(false);
    expect(parseSarToMinor("9007199254740993.01")).toEqual({ ok: true, minor: "900719925474099301" });
    expect(parseSarToMinor("92233720368547758.07")).toEqual({
      ok: true,
      minor: "9223372036854775807",
    });
    expect(MAX_MINOR_UNITS.toString()).toBe("9223372036854775807");
  });

  it("rejects overflow", () => {
    expect(parseSarToMinor("92233720368547758.08")).toEqual({ ok: false, code: "overflow" });
    expect(parseSarToMinor("999999999999999999999.99")).toEqual({ ok: false, code: "overflow" });
  });

  it("rejects zero, negative, empty, and fractional-minor-unit input", () => {
    expect(parseSarToMinor("0.00")).toEqual({ ok: false, code: "zero" });
    expect(parseSarToMinor("-5.00")).toEqual({ ok: false, code: "negative" });
    expect(parseSarToMinor("-0.00")).toEqual({ ok: false, code: "negative" });
    expect(parseSarToMinor("")).toEqual({ ok: false, code: "empty" });
    expect(parseSarToMinor("   ")).toEqual({ ok: false, code: "empty" });
    expect(parseSarToMinor("10.505")).toEqual({ ok: false, code: "too_many_decimals" });
    expect(parseSarToMinor("0.001")).toEqual({ ok: false, code: "too_many_decimals" });
  });

  it("rejects malformed input", () => {
    for (const bad of [
      "10",
      "10.5",
      "10.",
      ".50",
      "1,000.00",
      "1 000.00",
      "abc",
      "1e3",
      "1e3.00",
      "10.50.1",
      "+5.00",
      "007.50",
      "NaN",
      "Infinity",
      "0x10.00",
      "10,50",
      "SAR 10.50",
    ]) {
      expect(parseSarToMinor(bad), bad).toEqual({ ok: false, code: "malformed" });
    }
  });

  it("explains every SAR error in Arabic", () => {
    for (const message of Object.values(SAR_ERROR_MESSAGES)) {
      expect(message).toMatch(ARABIC);
    }
  });

  it("round-trips minor text through the display formatter", () => {
    for (const sar of ["0.01", "10.50", "1500.00", "9007199254740993.01", "92233720368547758.07"]) {
      const parsed = parseSarToMinor(sar);
      expect(parsed.ok).toBe(true);
      if (parsed.ok) {
        const shown = formatMinorAsSar(parsed.minor).replace(/,/g, "");
        expect(shown).toBe(sar);
      }
    }
  });
});

describe("minor-unit display", () => {
  it("formats halala text as SAR with two decimals and grouping", () => {
    expect(formatMinorAsSar("1050")).toBe("10.50");
    expect(formatMinorAsSar("5")).toBe("0.05");
    expect(formatMinorAsSar("0")).toBe("0.00");
    expect(formatMinorAsSar("100000")).toBe("1,000.00");
    expect(formatMinorAsSar("9223372036854775807")).toBe("92,233,720,368,547,758.07");
  });

  it("shows a dash for missing or malformed values", () => {
    expect(formatMinorAsSar(null)).toBe("—");
    expect(formatMinorAsSar(undefined)).toBe("—");
    expect(formatMinorAsSar("")).toBe("—");
    expect(formatMinorAsSar("-5")).toBe("—");
    expect(formatMinorAsSar("1.5")).toBe("—");
    expect(formatMinorAsSar("abc")).toBe("—");
  });

  it("compares exact halala text only as a display aid", () => {
    expect(minorExceeds("9007199254740993", "9007199254740992")).toBe(true);
    expect(minorExceeds("100", "100")).toBe(false);
    expect(minorExceeds("100", null)).toBe(false);
    expect(minorExceeds("x", "100")).toBe(false);
  });

  it("labels commercial states in Arabic and formats receipt time in Riyadh", () => {
    expect(commercialStatusLabelAr("approved")).toBe("معتمد");
    expect(commercialStatusLabelAr("draft")).toBe("مسودة");
    expect(commercialStatusLabelAr("rejected")).toBe("مرفوض");
    expect(commercialStatusLabelAr("cancelled")).toBe("ملغى");
    expect(commercialStatusLabelAr(null)).toMatch(ARABIC);
    expect(commercialStatusLabelAr("surprise")).toMatch(ARABIC);
    expect(formatReceivedAt(Date.UTC(2026, 9, 29, 9, 45))).toBe("2026-10-29 12:45");
    expect(formatReceivedAt(Number.NaN)).toBe("—");
  });
});

describe("payment form validation", () => {
  it("builds an exact string payload and an optional reference", () => {
    expect(validatePaymentForm({ amount: "10.50", reference: "  TRX-1  " })).toEqual({
      ok: true,
      payload: { amountMinor: "1050", reference: "TRX-1" },
    });
    expect(validatePaymentForm({ amount: "10.50", reference: "   " })).toEqual({
      ok: true,
      payload: { amountMinor: "1050", reference: null },
    });
  });

  it("reports Arabic field errors and never builds a payload for bad input", () => {
    const bad = validatePaymentForm({ amount: "10.505", reference: "" });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors.amount).toMatch(ARABIC);

    const long = validatePaymentForm({
      amount: "1.00",
      reference: "x".repeat(PAYMENT_REFERENCE_MAX_LENGTH + 1),
    });
    expect(long.ok).toBe(false);
    if (!long.ok) expect(long.errors.reference).toMatch(ARABIC);

    expect(validatePaymentForm({ amount: "", reference: "" }).ok).toBe(false);
    expect(validatePaymentForm({ amount: "-1.00", reference: "" }).ok).toBe(false);
  });

  it("validates the accepted total with the same exact parser", () => {
    expect(validateAcceptedTotalForm("1500.00")).toEqual({ ok: true, amountMinor: "150000" });
    const bad = validateAcceptedTotalForm("0.00");
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error).toMatch(ARABIC);
    expect(validateAcceptedTotalForm("15").ok).toBe(false);
  });
});

describe("submission guards", () => {
  it("blocks while a payment request is pending", () => {
    expect(paymentSubmitBlock({ pending: true, uncertain: false, canRecordPayment: true })).toBe("pending");
  });

  it("blocks after an uncertain outcome until the history is refreshed", () => {
    expect(paymentSubmitBlock({ pending: false, uncertain: true, canRecordPayment: true })).toBe("uncertain");
    expect(paymentSubmitBlock({ pending: false, uncertain: false, canRecordPayment: true })).toBeNull();
  });

  it("blocks when the server says recording is not currently allowed", () => {
    expect(paymentSubmitBlock({ pending: false, uncertain: false, canRecordPayment: false })).toBe(
      "not_allowed"
    );
  });

  it("requires explicit acknowledgement before saving the accepted total", () => {
    expect(
      acceptedTotalSubmitBlock({ pending: false, acknowledged: false, canSetAcceptedTotal: true })
    ).toBe("not_confirmed");
    expect(
      acceptedTotalSubmitBlock({ pending: false, acknowledged: true, canSetAcceptedTotal: true })
    ).toBeNull();
    expect(
      acceptedTotalSubmitBlock({ pending: true, acknowledged: true, canSetAcceptedTotal: true })
    ).toBe("pending");
    expect(
      acceptedTotalSubmitBlock({ pending: false, acknowledged: true, canSetAcceptedTotal: false })
    ).toBe("not_allowed");
  });

  it("treats server refusals as definite and network or internal failures as uncertain", () => {
    for (const code of ["BAD_REQUEST", "CONFLICT", "FORBIDDEN", "UNAUTHORIZED", "NOT_FOUND"]) {
      expect(classifyPaymentFailure({ data: { code } })).toBe("rejected");
    }
    for (const code of ["INTERNAL_SERVER_ERROR", "TIMEOUT", "CLIENT_CLOSED_REQUEST", "PARSE_ERROR"]) {
      expect(classifyPaymentFailure({ data: { code } })).toBe("uncertain");
    }
    expect(classifyPaymentFailure(new TypeError("Failed to fetch"))).toBe("uncertain");
    expect(classifyPaymentFailure({ data: null })).toBe("uncertain");
    expect(classifyPaymentFailure(undefined)).toBe("uncertain");
  });
});

describe("staff-authentication integration", () => {
  it("treats both financial mutations as staff-gated so a missing staff session stays on the page", () => {
    expect(isStaffGatedAdminProcedure("advance.recordPayment")).toBe(true);
    expect(isStaffGatedAdminProcedure("advance.setAcceptedTotal")).toBe(true);
    expect(isStaffGatedAdminProcedure("orders.create")).toBe(true);
    expect(isStaffGatedAdminProcedure("inventory.addTransaction")).toBe(true);
    for (const path of ["advance.recordPayment", "advance.setAcceptedTotal"]) {
      expect(
        adminAreaShouldRedirectOnUnauthorized({ data: { code: "UNAUTHORIZED", path } })
      ).toBe(false);
    }
  });

  it("does not widen the gated list beyond the staff mutations", () => {
    expect(isStaffGatedAdminProcedure("advance.publishPolicy")).toBe(false);
    expect(isStaffGatedAdminProcedure("orders.updateStatus")).toBe(false);
    expect(isStaffGatedAdminProcedure("advance.eligibility")).toBe(false);
  });

  it("keeps the global redirect on mutations only", () => {
    const main = source("client/src/main.tsx");
    expect(main).toContain("adminAreaShouldRedirectOnUnauthorized(error)");
    expect(main).not.toContain("queryCache");
    expect(main).not.toContain("QueryCache");
  });
});

describe("payment desk page wiring", () => {
  const page = source("client/src/pages/admin/StaffOrderPaymentDesk.tsx");
  const lib = source("client/src/lib/staffOrderPayment.ts");
  const app = source("client/src/App.tsx");
  const factoryPage = source("client/src/pages/admin/AdminFactoryOrderEntry.tsx");

  it("is routed directly before /admin/orders and outside the legacy admin shell", () => {
    expect(PAYMENT_DESK_PATH).toBe("/admin/orders/payments");
    const routeAt = app.indexOf('path={"/admin/orders/payments"}');
    expect(routeAt).toBeGreaterThan(-1);
    expect(routeAt).toBeLessThan(app.indexOf('path={"/admin/orders"}'));
    expect(app).toContain('import StaffOrderPaymentDesk from "./pages/admin/StaffOrderPaymentDesk"');
    expect(app).toContain('component={StaffOrderPaymentDesk}');
    expect(page).toContain("export default function StaffOrderPaymentDesk");
  });

  it("authenticates through staffAuth.me and never through the legacy admin session", () => {
    expect(page).toContain("trpc.staffAuth.me.useQuery");
    expect(page).toContain("paymentDeskPageAccess");
    expect(page).toContain("legacyAdminSession: false");
    expect(page).toContain("customerSession: false");
    expect(page).toContain("StaffIdentityControl");
    expect(page).not.toContain("AdminLayout");
    expect(page).not.toContain("useAdminAuth");
    expect(page).not.toContain("adminAuth");
    expect(page).not.toContain("/admin/login");
    expect(page).not.toContain("navigate(");
    expect(page).not.toContain("window.location");
    expect(page).toContain('access === "allowed"');
    expect(page).toContain('access === "forbidden"');
    expect(page).toContain('access === "needs_staff_identity"');
  });

  it("keeps nothing about the session or money in browser storage, so reload re-reads the cookie session", () => {
    for (const text of [page, lib]) {
      expect(text).not.toContain("localStorage");
      expect(text).not.toContain("sessionStorage");
      expect(text).not.toContain("document.cookie");
    }
  });

  it("guards the lookup behind the allowed state", () => {
    const lookup = page.slice(page.indexOf("const onLookup"), page.indexOf("return ("));
    expect(lookup).toContain('if (access !== "allowed") return;');
    expect(lookup.indexOf('if (access !== "allowed") return;')).toBeLessThan(
      lookup.indexOf("normalizeCanonicalInput")
    );
    expect(page).toContain("{lookup && <OrderPaymentDesk");
  });

  it("uses only the existing financial procedures and the new read query", () => {
    const used = new Set(
      [...page.matchAll(/trpc\.([A-Za-z.]+?)\.(?:useQuery|useMutation|useUtils)/g)].map((m) => m[1])
    );
    expect([...used].sort()).toEqual([
      "advance.paymentDesk",
      "advance.recordPayment",
      "advance.setAcceptedTotal",
      "staffAuth.me",
    ]);
    expect(page).toContain("trpc.useUtils()");
    for (const forbidden of [
      "orders.",
      "invoice",
      "updatePaymentStatus",
      "publishPolicy",
      "distributorPayments",
      "reservation",
      "materialRelease",
      "inventory",
      "workOrders",
    ]) {
      expect(page).not.toContain(forbidden);
    }
    expect(page).not.toContain("actorStaffUserId");
    expect(page).not.toContain("recordedByStaffUserId");
  });

  it("sends the order id from the server read and exact string minor units", () => {
    expect(page).toContain("orderId: desk.orderId");
    expect(page).toContain("amountMinor: validated.payload.amountMinor");
    expect(page).toContain("acceptedTotalMinor: pendingTotalMinor");
    expect(page).not.toMatch(/amountMinor:\s*(Number|BigInt|parse)/);
  });

  it("does no floating-point money arithmetic", () => {
    for (const text of [page, lib]) {
      expect(text).not.toMatch(/parseFloat|parseInt|Number\(|\.toFixed|Math\.|\*\s*100|\/\s*100/);
    }
    expect(lib).toContain("BigInt");
  });

  it("shows the payment form only when the server reports eligibility, with the server reason otherwise", () => {
    expect(page).toContain("desk.canRecordPayment ? (");
    expect(page).toContain('data-testid="payment-form"');
    expect(page).toContain('data-testid="payment-blocked"');
    expect(page).toContain("desk.recordPaymentBlockReason");
    const submit = page.slice(page.indexOf("const onSubmitPayment"), page.indexOf("const onReviewTotal"));
    expect(submit).toContain("desk.canRecordPayment");
    expect(submit.indexOf("paymentSubmitBlock")).toBeLessThan(submit.indexOf("recordPayment.mutate"));
    expect(submit.indexOf("validatePaymentForm")).toBeLessThan(submit.indexOf("recordPayment.mutate"));
  });

  it("shows the accepted-total section only while the server allows first registration", () => {
    expect(page).toContain("desk.canSetAcceptedTotal && (");
    expect(page).toContain('data-testid="accepted-total-section"');
    expect(page).toContain("onReviewTotal");
    const review = page.slice(page.indexOf("const onReviewTotal"), page.indexOf("const onConfirmTotal"));
    expect(review).not.toContain(".mutate(");
    expect(review).toContain("validateAcceptedTotalForm");
    expect(review).toContain("setPendingTotalMinor(validated.amountMinor)");
  });

  it("requires explicit confirmation that the total cannot be edited before saving it", () => {
    expect(page).toContain("أفهم أن هذه القيمة نهائية ولا يمكن تعديلها لاحقاً");
    expect(page).toContain("لا يمكن تعديله بعد الحفظ");
    expect(page.match(/setAcceptedTotal\.mutate\(/g)).toHaveLength(1);
    const confirm = page.slice(page.indexOf("const onConfirmTotal"), page.indexOf("if (deskQuery.isLoading)"));
    expect(confirm).toContain("acceptedTotalSubmitBlock");
    expect(confirm.indexOf("acceptedTotalSubmitBlock")).toBeLessThan(
      confirm.indexOf("setAcceptedTotal.mutate(")
    );
    expect(page).toContain("disabled={totalBlock !== null}");
  });

  it("never offers a way to overwrite an existing accepted total", () => {
    expect(page).not.toContain("تعديل الإجمالي");
    expect(page).not.toContain("غيّر الإجمالي");
    const totalSection = page.slice(
      page.indexOf("desk.canSetAcceptedTotal && ("),
      page.indexOf('data-testid="payment-success"')
    );
    expect(totalSection).toContain("accepted-total-section");
    expect(totalSection).not.toContain("acceptedTotalMinor={");
    expect(totalSection).not.toContain("defaultValue");
  });

  it("disables duplicate submission while a mutation is pending", () => {
    expect(page).toContain("const paymentBusy = useRef(false)");
    expect(page).toContain("if (!desk || paymentBusy.current) return;");
    expect(page).toContain("paymentBusy.current = true;");
    expect(page).toContain("paymentBusy.current = false;");
    expect(page).toContain("disabled={paymentBlock !== null}");
    expect(page).toContain("aria-busy={recordPayment.isPending}");
    expect(page).toContain("disabled={recordPayment.isPending}");
    expect(page).toContain("const totalBusy = useRef(false)");
    expect(page).toContain("totalBusy.current = true;");
  });

  it("never retries a financial mutation automatically", () => {
    expect(page.match(/retry:\s*false/g)?.length).toBeGreaterThanOrEqual(4);
    expect(page).not.toMatch(/retry:\s*(true|[1-9])/);
    expect(page).not.toContain("setTimeout");
    expect(page).not.toContain("setInterval");
    expect(page).not.toContain("mutateAsync");
    expect(page).not.toContain("refetchInterval");
    const mutationBlock = page.slice(
      page.indexOf("trpc.advance.recordPayment.useMutation"),
      page.indexOf("// Accepted-total state")
    );
    expect(mutationBlock).toContain("retry: false");
    expect(mutationBlock).toContain("classifyPaymentFailure(error)");
    expect(mutationBlock).toContain("setUncertain(true)");
  });

  it("holds further payments after an uncertain outcome until the history has been refreshed", () => {
    expect(page).toContain("UNCERTAIN_PAYMENT_MESSAGE");
    expect(page).toContain('data-testid="payment-uncertain"');
    expect(page).toContain("تحديث السجل ثم المتابعة");
    const refresh = page.slice(page.indexOf("const onRefreshHistory"), page.indexOf("const onSubmitPayment"));
    expect(refresh).toContain("deskQuery.refetch()");
    expect(refresh).toContain("if (result.isSuccess) setUncertain(false)");
    expect(page).toContain("uncertain,");
  });

  it("reports success from the server mutation result and refetches balances and history", () => {
    const success = page.slice(
      page.indexOf("onSuccess: async (result) => {"),
      page.indexOf("onError: async (error) => {")
    );
    expect(success).toContain("paymentId: result.paymentId");
    expect(success).toContain("amountMinor: result.amountMinor");
    expect(success).toContain("canonicalNumber: result.canonicalNumber");
    expect(page).toContain("utils.advance.paymentDesk.invalidate({ canonicalNumber })");
    expect(page.match(/await refreshDesk\(\)/g)?.length).toBeGreaterThanOrEqual(3);
    expect(page).toContain('data-testid="payment-success-id"');
    expect(page).toContain("payment-success-amount");
    expect(page).toContain("desk.payments.some((payment) => payment.id === paymentOutcome.paymentId)");
    expect(page).not.toContain("toast");
    expect(page).not.toContain("sonner");
  });

  it("renders the order identification, totals, remaining balance, and history from the read result", () => {
    for (const marker of [
      "desk.canonicalNumber",
      "desk.customerName",
      "commercialStatusLabelAr(desk.commercialStatus)",
      "desk.acceptedTotalMinor",
      "desk.totalPaidMinor",
      "desk.remainingMinor",
      "desk.payments.map",
      "payment.reference",
      "formatReceivedAt(payment.receivedAt)",
      "formatMinorAsSar(payment.amountMinor)",
      "desk.paymentsTruncated",
    ]) {
      expect(page).toContain(marker);
    }
  });

  it("surfaces server error messages and refetches the read after a definite refusal", () => {
    expect(page).toContain("message: error.message");
    expect(page).toContain('paymentOutcome?.kind === "rejected"');
    expect(page).toContain('data-testid="payment-error"');
    expect(page).toContain('data-testid="accepted-total-error"');
  });

  it("adds exactly one navigation link from the factory order page and leaves creation untouched", () => {
    expect(factoryPage).toContain('import { Link } from "wouter"');
    expect(factoryPage).toContain("href={PAYMENT_DESK_PATH}");
    expect(factoryPage.match(/PAYMENT_DESK_PATH/g)).toHaveLength(2);
    expect(factoryPage).toContain("trpc.orders.create.useMutation");
    expect(factoryPage).toContain("createOrder.mutate(validated.payload)");
    expect(factoryPage).not.toContain("advance.");
    expect(factoryPage).not.toContain("recordPayment");
    expect(factoryPage).not.toContain("setAcceptedTotal");
    expect(factoryPage).not.toContain("submitForCoordinatorReview");
  });

  // ── Regression G1 & G2 UI Safety Tests ────────────────────────────────────

  describe("remediation G1: payment result and stale financial state", () => {
    it("behavioral: blocks further payment submission when financial state is unverified", () => {
      expect(
        paymentSubmitBlock({
          pending: false,
          uncertain: false,
          canRecordPayment: true,
          unverified: true,
        })
      ).toBe("unverified");

      expect(
        paymentSubmitBlock({
          pending: false,
          uncertain: false,
          canRecordPayment: true,
          unverified: false,
        })
      ).toBeNull();
    });

    it("structural: retains confirmed payment receipt and does not replace desk with error when cached data exists", () => {
      // Structural inspection: verifies full-page error branch is not taken when desk data exists
      expect(page).toContain("if (!desk) {");
      expect(page).not.toContain("if (deskQuery.isError || !desk) {");
      expect(page).toContain("const isUnverified = refreshFailed || (deskQuery.isError && Boolean(desk));");
      expect(page).toContain('data-testid="payment-success"');
      expect(page).toContain('data-testid="payment-success-id"');
      expect(page).toContain('data-testid="payment-success-amount"');
      expect(page).toContain('data-testid="payment-refresh-failed"');
      expect(page).toContain("REFRESH_FAILED_AFTER_PAYMENT_WARNING");
      expect(page).toContain('data-testid="payment-refresh-retry"');
    });

    it("structural: marks stale financial totals as unverified and blocks further submission", () => {
      expect(page).toContain("STALE_FINANCIALS_WARNING");
      expect(page).toContain('data-testid="payment-desk-stale-warning"');
      expect(page).toContain('data-testid={`${testId}-unverified`}');
      expect(page).toContain("unverified={isUnverified}");
      expect(page).toContain('data-testid="payment-submit-blocked-unverified"');
      expect(page).toContain("disabled={paymentBlock !== null}");
    });

    it("structural: does not report a failed refresh as a failed payment after server confirmation", () => {
      const successBlock = page.slice(
        page.indexOf("onSuccess: async (result) => {"),
        page.indexOf("onError: async (error) => {")
      );
      expect(successBlock).toContain("setPaymentOutcome(outcome)");
      expect(successBlock).toContain("await refreshDesk()");
      expect(successBlock).toContain("setRefreshFailed(true)");
      expect(successBlock).not.toContain('setPaymentOutcome({ kind: "rejected"');
    });
  });

  describe("remediation G2: order switching and cross-order isolation", () => {
    it("behavioral: updateOrderSessionMap preserves state per canonical number and avoids cross-order contamination", () => {
      let map: Record<string, OrderSessionState> = {};
      map = updateOrderSessionMap(map, "SD-2026-000001", {
        paymentOutcome: {
          kind: "success",
          paymentId: 101,
          amountMinor: "50000",
          canonicalNumber: "SD-2026-000001",
        },
        uncertain: false,
        refreshFailed: false,
      });

      // Different order has no payment outcome
      expect(map["SD-2026-000002"]).toBeUndefined();

      // Now set SD-2026-000002 with an uncertain outcome
      map = updateOrderSessionMap(map, "SD-2026-000002", {
        uncertain: true,
        paymentOutcome: { kind: "uncertain" },
      });

      // SD-2026-000001 still has its confirmed payment receipt
      expect(map["SD-2026-000001"]?.paymentOutcome?.kind).toBe("success");
      if (map["SD-2026-000001"]?.paymentOutcome?.kind === "success") {
        expect(map["SD-2026-000001"]?.paymentOutcome?.paymentId).toBe(101);
        expect(map["SD-2026-000001"]?.paymentOutcome?.canonicalNumber).toBe("SD-2026-000001");
      }
      expect(map["SD-2026-000001"]?.uncertain).toBe(false);

      // SD-2026-000002 has its own uncertain outcome
      expect(map["SD-2026-000002"]?.uncertain).toBe(true);
      expect(map["SD-2026-000002"]?.paymentOutcome?.kind).toBe("uncertain");
    });

    it("behavioral: returning to an order with an unresolved payment outcome preserves safety lock", () => {
      const map = updateOrderSessionMap({}, "SD-2026-000005", {
        uncertain: true,
      });
      const restored = map["SD-2026-000005"];
      expect(restored?.uncertain).toBe(true);
      // Submit block remains active
      expect(
        paymentSubmitBlock({
          pending: false,
          uncertain: restored.uncertain,
          canRecordPayment: true,
        })
      ).toBe("uncertain");
    });

    it("behavioral: fresh successful server read clears uncertain and refresh-failed states", () => {
      let map = updateOrderSessionMap({}, "SD-2026-000007", {
        uncertain: true,
        refreshFailed: true,
      });
      expect(map["SD-2026-000007"]?.uncertain).toBe(true);
      expect(map["SD-2026-000007"]?.refreshFailed).toBe(true);

      // Fresh read clears uncertainty and refresh failure
      map = updateOrderSessionMap(map, "SD-2026-000007", {
        uncertain: false,
        refreshFailed: false,
      });
      expect(map["SD-2026-000007"]?.uncertain).toBe(false);
      expect(map["SD-2026-000007"]?.refreshFailed).toBe(false);
      expect(
        paymentSubmitBlock({
          pending: false,
          uncertain: map["SD-2026-000007"]!.uncertain,
          canRecordPayment: true,
          unverified: map["SD-2026-000007"]!.refreshFailed,
        })
      ).toBeNull();
    });

    it("structural: disables search and lookup controls while financial mutation or refresh is active", () => {
      expect(page).toContain("const [deskBusy, setDeskBusy] = useState(false);");
      expect(page).toContain("disabled={deskBusy}");
      expect(page).toContain('disabled={deskBusy || access !== "allowed"}');
      expect(page).toContain("if (deskBusy) return;");
      expect(page).toContain('data-testid="payment-desk-busy-warning"');
      expect(page).toContain("onBusyChange={setDeskBusy}");
      expect(page).toContain("onBusyChange?.(true);");
      expect(page).toContain("onBusyChange?.(false);");
    });

    it("structural: links parent session state to child desk per canonical number", () => {
      expect(page).toContain("const [orderSessions, setOrderSessions] = useState<Record<string, OrderSessionState>>({});");
      expect(page).toContain("sessionState={orderSessions[lookup]}");
      expect(page).toContain("updateOrderSessionMap(prev, lookup, patch)");
    });
  });
});
