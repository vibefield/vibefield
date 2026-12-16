import {
  type CardStockName,
  deskKind,
  type ObjectCard,
  PLAIN_CARD_STOCK,
} from "@vibefield/contracts";
import { type TypeDefinition, typeDefinition } from "../../plugin-host/build-widget";

// WHAT A KIND'S CARD IS PRINTED ON (CF, 2026-12-16; DESIGN.md §5 "The stock book", §8 "A card"): the one door that asks a
// kind for its stock. A built-in names its own (`DESK_KINDS`); a plugin's kind names one from the book in its manifest
// (`contributes.objects[].card`, kept on this realm's definition); a kind that names none, and a type this window has no
// kind for, is printed on the house's paper. Several objects at once lie on the mat's stock. The selection bar's paper
// card and the card the desk deals both read it here.

/** The stock `type`'s card is printed on. */
export function kindStock(type: string): CardStockName {
  return deskKind(type)?.card.stock ?? manifestStock(type) ?? PLAIN_CARD_STOCK;
}

/** The stock a card of a selection is printed on: one object's kind's, several on the mat's, none on the house's. */
export function selectionStock(count: number, type: string | undefined): CardStockName {
  if (count > 1) return "mat";
  return count === 1 && type !== undefined ? kindStock(type) : PLAIN_CARD_STOCK;
}

/** A plugin kind's card as its manifest names it, on this realm's definition of the kind. */
function manifestStock(type: string): CardStockName | undefined {
  const definition: (TypeDefinition & { readonly card?: ObjectCard }) | undefined =
    typeDefinition(type);
  return definition?.card?.stock;
}
