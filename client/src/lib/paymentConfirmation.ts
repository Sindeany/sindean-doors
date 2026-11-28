/** Optional note sent with advance.confirmPayment. The server trims and allows at most 500 characters. */
export const CONFIRM_PAYMENT_NOTE_MAX = 500;

export function confirmPaymentPayload(
  paymentId: number,
  note: string
): { paymentId: number; note?: string } {
  const trimmed = note.trim();
  if (!trimmed) return { paymentId };
  return { paymentId, note: trimmed.slice(0, CONFIRM_PAYMENT_NOTE_MAX) };
}
