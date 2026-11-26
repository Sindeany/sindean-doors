/**
 * Halala amounts as SAR text. Integer or BigInt arithmetic only:
 * the last two digits are the halala fraction, with no floating point.
 */

function minorUnits(value: bigint | string | number): bigint | null {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) return null;
    return BigInt(value);
  }
  const text = value.trim();
  if (!/^-?\d+$/.test(text)) return null;
  return BigInt(text);
}

/** "125000" halalas → "1,250.00 ر.س". Null and unreadable input → "0.00 ر.س". */
export function formatHalalasAsSar(minor: bigint | string | number | null | undefined): string {
  if (minor == null) return "0.00 ر.س";
  const units = minorUnits(minor);
  if (units == null) return "0.00 ر.س";
  const negative = units < 0n;
  const digits = (negative ? -units : units).toString(10).padStart(3, "0");
  const whole = digits.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const formatted = `${whole}.${digits.slice(-2)}`;
  return `${negative ? "-" : ""}${formatted} ر.س`;
}
