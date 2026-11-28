/**
 * The commercial-review banner is the first wizard step only.
 * Later steps keep their fields clear of that block.
 */
import { readFileSync } from "fs";
import { describe, expect, it } from "vitest";

const wizard = readFileSync(
  new URL("../client/src/components/admin/CreateWorkOrderWizard.tsx", import.meta.url),
  "utf8"
);

describe("work order wizard review banner", () => {
  it("renders the commercial review box only on step 1", () => {
    expect(wizard).toContain("مراجعة بيانات الطلب التجاري");
    expect(wizard).toContain("isPrefilled && step === 1");
    expect(wizard).not.toMatch(/\{isPrefilled && \(\s*\n\s*<div className="px-6 pt-4 flex-shrink-0">/);
  });
});
