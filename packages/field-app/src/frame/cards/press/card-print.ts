import type { CardStock } from "../card-maker";

/**
 * A CARD'S OWN PRINT (CF, 2026-12-16; DESIGN.md §5 "The stock is printed, once — the press"): the front the press has
 * printed of a card's stock, for the light and the density it stands in, at a card's size or at a held card's. One print
 * a stock, whoever wears it, made the first time a card asks and kept while one does.
 */

export interface CardPrintAsk {
  readonly stock: CardStock;
  /** picked up: the print at a held card's size */
  readonly held: boolean;
}

/** The print's address, or null until there is one: the card then wears its stock's flat paper. */
export function useCardPrint(_ask: CardPrintAsk): string | null {
  return null;
}
