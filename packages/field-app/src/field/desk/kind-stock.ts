import { type CardStockName, PLAIN_CARD_STOCK } from "@vibefield/contracts";
import { typeDefinition } from "../../plugin-host/build-widget";

// WHAT A KIND'S CARD IS PRINTED ON (CF, 2026-12-16; DESIGN.md §5 "The stock book", §8 "A card"): the one door that asks a
// kind for its stock. Its pack's manifest names it (`contributes.objects[].card`, kept on this realm's definition): the
// Essential pack's for an object the engine draws, as any pack's for its own; a kind that names none, and a type no pack
// read here declares, is printed on the house's paper. Several objects at once lie on the mat's stock. The selection bar's paper
// card and the card the desk deals both read it here.

/** The stock `type`'s card is printed on. */
export function kindStock(type: string): CardStockName {
  return typeDefinition(type)?.card?.stock ?? PLAIN_CARD_STOCK;
}

/** The stock a card of a selection is printed on: one object's kind's, several on the mat's, none on the house's. */
export function selectionStock(count: number, type: string | undefined): CardStockName {
  if (count > 1) return "mat";
  return count === 1 && type !== undefined ? kindStock(type) : PLAIN_CARD_STOCK;
}
