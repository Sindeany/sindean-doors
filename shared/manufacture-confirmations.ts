/**
 * Manufacture confirmations a work order needs but the approved commercial order does
 * not carry: opening direction, frame type, edge type and frame color.
 * One list, used by the server (strict validation) and the React wizard (choices).
 */

export const CONFIRMED_DIRECTIONS = ["right", "left"] as const;
export const CONFIRMED_EDGE_TYPES = ["ABS", "film"] as const;
export const CONFIRMED_FRAME_TYPES = [
  "Standard",
  "Rebated",
  "Double Rebated",
  "Flush",
  "Fire Rated",
] as const;

export const MAX_FRAME_COLOR_LENGTH = 100;

export type ConfirmedDirection = (typeof CONFIRMED_DIRECTIONS)[number];
export type ConfirmedEdgeType = (typeof CONFIRMED_EDGE_TYPES)[number];
export type ConfirmedFrameType = (typeof CONFIRMED_FRAME_TYPES)[number];

/** A group of doors that share the same confirmations. Σ quantity must equal the contract door count. */
export type ManufactureConfirmationGroup = {
  quantity: number;
  direction: ConfirmedDirection;
  frameType: ConfirmedFrameType;
  edgeType: ConfirmedEdgeType;
  frameColor: string;
};
