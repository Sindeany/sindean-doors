/**
 * Counted form of «باب».
 * 1 باب واحد، 2 بابان، 3–10 أبواب، 11–99 باباً، and 0 / 100 / 200… باب.
 */
export function arabicDoorCount(count: number): string {
  const n = Math.abs(Math.trunc(count));
  if (n === 1) return "باب واحد";
  if (n === 2) return "بابان";
  const mod100 = n % 100;
  if (mod100 >= 3 && mod100 <= 10) return `${n} أبواب`;
  if (mod100 >= 11 && mod100 <= 99) return `${n} باباً`;
  return `${n} باب`;
}
