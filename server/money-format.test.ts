import { describe, expect, it } from "vitest";
import { formatHalalasAsSar } from "../shared/money-format.js";

describe("formatHalalasAsSar", () => {
  it("formats zero, a few halalas, and grouped riyals with Latin digits", () => {
    expect(formatHalalasAsSar(0)).toBe("0.00 ر.س");
    expect(formatHalalasAsSar(0n)).toBe("0.00 ر.س");
    expect(formatHalalasAsSar(5)).toBe("0.05 ر.س");
    expect(formatHalalasAsSar(125000)).toBe("1,250.00 ر.س");
    expect(formatHalalasAsSar("125000")).toBe("1,250.00 ر.س");
    expect(formatHalalasAsSar(100000000)).toBe("1,000,000.00 ر.س");
    expect(formatHalalasAsSar(100000000n)).toBe("1,000,000.00 ر.س");
  });

  it("keeps an unreadable amount at zero riyals", () => {
    expect(formatHalalasAsSar(null)).toBe("0.00 ر.س");
    expect(formatHalalasAsSar(undefined)).toBe("0.00 ر.س");
  });
});
