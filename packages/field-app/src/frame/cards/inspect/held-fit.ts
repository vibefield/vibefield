import { CARD_H, CARD_W, type Card, type CardWindow } from "../cards-model";
import type { Turn } from "../lamp/turn";

/** A card picked up: how large it stands, where its middle is, and what the hand says of it (DESIGN.md §8 "Picking one
 * up"). PURE. */

/** The held card: reading size, in the reading fit the desk keeps for a held object (DESIGN.md §8
 * "Tools in hand": 116 under the window's top, 100 over its foot). */
export const HELD_SCALE = 2.4;
const HELD_TOP = 116;
const HELD_FOOT = 100;

export interface HeldCard {
  readonly card: Card;
  /** up: at reading size over the quiet window · home: back into its place after a 140ms lead · gone:
   * removed, shrinking where it stands */
  readonly phase: "up" | "home" | "gone";
  /** a still's pose: the catalog stands the card at a turn (radians); the product never sets it, and
   * the card floats and turns toward the pointer */
  readonly pose?: Turn;
}

/** The held card's middle: centred across the window and in the reading fit, at reading size
 * (smaller only where the window is too short for 2.4). PURE. */
export function heldCentre(win: CardWindow): { x: number; y: number; s: number } {
  const room = win.height - HELD_TOP - HELD_FOOT;
  const s = Math.max(1, Math.min(HELD_SCALE, room / CARD_H, (win.width - 32) / CARD_W));
  return { x: win.width / 2 - CARD_W / 2, y: HELD_TOP + room / 2 - CARD_H / 2, s };
}
