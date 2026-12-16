import type { ChipType } from "@vibefield/contracts";
import { CARD_W } from "../cards-model";

/**
 * THE MARKS' ROW (CF-D2 (a), 2026-12-16; DESIGN.md §8 "A card"): where each pip stands on a card, in the card's own units.
 * The face draws them there, and the inspect's lines leave from there. PURE.
 */

export interface CardPip {
  /** the face it stands for */
  readonly face: string;
  /** the type whose glyph it wears */
  readonly type: ChipType;
  readonly label: string;
}
export type MarkRow = readonly CardPip[];

export const PIPS = {
  /** a pip's across */
  size: 15,
  /** between two */
  gap: 6,
  /** the first pip's left and top */
  inset: 7,
  glyph: 9.4,
  /** where a card's preview starts: the row's foot and 4 clear */
  foot: 26,
} as const;

/** From one pip to the next in a row of `count`: 21, and in a row too long for the card (six and more; a kind may declare
 * eight) as far as keeps the last one 7 inside its edge. */
const stepOf = (count: number): number =>
  Math.min(PIPS.size + PIPS.gap, (CARD_W - 2 * PIPS.inset - PIPS.size) / Math.max(1, count - 1));

/** The middle of the `index`th pip in a row of `count`. */
export const pipAt = (
  index: number,
  count: number,
): { readonly x: number; readonly y: number } => ({
  x: PIPS.inset + PIPS.size / 2 + index * stepOf(count),
  y: PIPS.inset + PIPS.size / 2,
});
