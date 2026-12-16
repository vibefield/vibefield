import type { CardStock } from "../card-maker";
import { HELD_SCALE } from "../inspect/held-fit";
import type { PrintSpec } from "./press";
import { usePrintLight } from "./print-light";
import { usePrint } from "./prints";

/**
 * A CARD'S OWN PRINT (CF, 2026-12-16; DESIGN.md §5 "The stock is printed, once — the press"): the front the press has
 * printed of a card's stock, for the light and the density it stands in, at a card's size or at a held card's. One print
 * a stock, whoever wears it, made the first time a card asks and kept while one does (`prints.ts`).
 */

export interface CardPrintAsk {
  readonly stock: CardStock;
  /** picked up: the print at a held card's size, and until there is one the print it wore in the hand */
  readonly held: boolean;
}

/** The print's address, or null until there is one: the card then wears its stock's flat paper. */
export function useCardPrint({ stock, held }: CardPrintAsk): string | null {
  const { night, density } = usePrintLight();
  const at = (scale: number): PrintSpec | null =>
    density === null ? null : { of: stock, density: density * scale, night };
  return usePrint(at(held ? HELD_SCALE : 1), held ? at(1) : null);
}
