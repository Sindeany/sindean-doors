/**
 * Confirming a payment opens a dialog (amount, reference, order) and sends an optional note.
 * advance.confirmPayment already accepts note (trim, max 500).
 */
import { readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import { confirmPaymentPayload } from "../client/src/lib/paymentConfirmation.ts";

const page = readFileSync(
  new URL("../client/src/pages/admin/StaffPaymentConfirmationDesk.tsx", import.meta.url),
  "utf8"
);
const router = readFileSync(new URL("./advance-payment.router.ts", import.meta.url), "utf8");

describe("confirm payment payload", () => {
  it("omits a blank note and keeps a trimmed note", () => {
    expect(confirmPaymentPayload(4, "  ")).toEqual({ paymentId: 4 });
    expect(confirmPaymentPayload(4, "  تحويل بنكي  ")).toEqual({ paymentId: 4, note: "تحويل بنكي" });
  });

  it("caps the note at the server maximum", () => {
    expect(confirmPaymentPayload(4, "ا".repeat(600)).note).toHaveLength(500);
  });
});

describe("payment confirmation dialog", () => {
  it("opens from تأكيد الاستلام and shows the order, amount, and reference", () => {
    expect(page).toContain('data-testid="confirm-payment-dialog"');
    expect(page).toContain('data-testid="confirm-order"');
    expect(page).toContain('data-testid="confirm-amount"');
    expect(page).toContain('data-testid="confirm-reference"');
    expect(page).toContain("بدون مرجع");
    expect(page).toContain("ملاحظة (اختياري)");
    expect(page).toContain("confirmPaymentPayload");
    const openButton = page.indexOf("open-confirm-");
    const submit = page.indexOf("confirm.mutate(confirmPaymentPayload");
    expect(openButton).toBeGreaterThan(-1);
    expect(submit).toBeGreaterThan(openButton);
  });

  it("matches a server that accepts an optional note", () => {
    expect(router).toMatch(/note:\s*z\.string\(\)\.trim\(\)\.max\(500\)\.optional\(\)/);
  });
});
