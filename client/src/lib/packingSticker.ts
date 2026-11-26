/**
 * Data for the final packing label. One label per physical door.
 * The label carries the factory identity of the door only: never a customer name,
 * phone, or address. The QR payload is the door id as plain text.
 */

export type PackingStickerDoor = {
  doorNumber: number;
  doorId: string;
  width?: number | null;
  height?: number | null;
  color?: string | null;
  openingType?: string | null;
  direction?: string | null;
};

export type PackingSticker = {
  canonicalNumber: string;
  positionLabel: string;
  doorId: string;
  sizeLabel: string;
  color: string;
  openingType: string | null;
  direction: string | null;
  qrText: string;
};

const ABSENT_DIRECTION = new Set(["", "none", "null", "undefined"]);

function cleanText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function directionLabel(value: unknown): string | null {
  const raw = cleanText(value);
  if (!raw || ABSENT_DIRECTION.has(raw.toLowerCase())) return null;
  if (raw === "right") return "يمين";
  if (raw === "left") return "يسار";
  if (raw === "universal") return "عام";
  return raw;
}

export function canPrintPackingStickers(roles: readonly string[] | null | undefined): boolean {
  if (!roles) return false;
  return (
    roles.includes("packing") ||
    roles.includes("production_manager") ||
    roles.includes("admin")
  );
}

export function buildPackingStickers(input: {
  canonicalNumber: string;
  totalDoors: number;
  doors: readonly PackingStickerDoor[];
}): PackingSticker[] {
  const numbered = input.doors.filter(
    (door) => Number.isInteger(door.doorNumber) && door.doorNumber > 0 && door.doorId.trim() !== ""
  );
  const highestNumber = numbered.reduce((max, door) => Math.max(max, door.doorNumber), 0);
  const total =
    Number.isInteger(input.totalDoors) && input.totalDoors > 0
      ? Math.max(input.totalDoors, highestNumber)
      : Math.max(numbered.length, highestNumber);
  const canonicalNumber = input.canonicalNumber.trim() || "غير محدد";

  return [...numbered]
    .sort((a, b) => a.doorNumber - b.doorNumber || a.doorId.localeCompare(b.doorId))
    .map((door) => {
      const width = typeof door.width === "number" && Number.isFinite(door.width) ? door.width : null;
      const height = typeof door.height === "number" && Number.isFinite(door.height) ? door.height : null;
      const doorId = door.doorId.trim();
      return {
        canonicalNumber,
        positionLabel: `باب ${door.doorNumber} من ${total}`,
        doorId,
        sizeLabel: width != null && height != null ? `${width} × ${height} سم` : "غير محدد",
        color: cleanText(door.color) ?? "غير محدد",
        openingType: cleanText(door.openingType),
        direction: directionLabel(door.direction),
        qrText: doorId,
      };
    });
}
