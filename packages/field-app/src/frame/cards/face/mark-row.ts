import type { ChipType } from "@vibefield/contracts";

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

/** The middle of the `index`th pip. */
export const pipAt = (index: number): { readonly x: number; readonly y: number } => ({
  x: PIPS.inset + PIPS.size / 2 + index * (PIPS.size + PIPS.gap),
  y: PIPS.inset + PIPS.size / 2,
});
