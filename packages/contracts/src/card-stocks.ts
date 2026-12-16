import { z } from "zod";
import { isEngineObject } from "./packs";

// THE STOCK BOOK'S NAMES (CF, 2026-12-16; DESIGN.md §5 "The stock book"): what a card in the hand is printed on, by the
// name its maker gives. A card wears its maker's stock, so its colour says what made it. Names alone: each stock's paper
// and ink are tokens (`--vf-stock-‹name›`, `--vf-stock-‹name›-ink`), which the window reads. Three more stocks are made,
// not named: an agent's film, a plain terminal's black and a spark's night are the window's own.

/** The stocks a plugin's kind may name (`contributes.objects[].card.stock`). */
export const OFFERED_CARD_STOCKS = [
  "low-iron",
  "cosmic",
  "ivory",
  "sage",
  "clay",
  "rose",
  "lilac",
  "sky",
  "ochre",
  "dial",
  "petrol",
  "oxblood",
  "graphite",
] as const;
/** A refusal names the stocks the book does offer, so `vibefield-plugin check` says what to write. */
const notOffered = (stock: unknown): string =>
  `${JSON.stringify(stock)} is not a stock the book offers a kind: one of ${OFFERED_CARD_STOCKS.join(", ")}`;

/** The stocks of VibeField's own makers: words, the note, a file, a picture, the mat. Of the kinds, only the engine's own name
 * one, in the Essential pack's rows (MK-S1, 2026-12-16; `cardStockProblem`). */
export const HOUSE_CARD_STOCKS = ["house", "note", "kraft", "photo", "mat"] as const;

/** Every stock in the book. */
export const CARD_STOCKS = [...HOUSE_CARD_STOCKS, ...OFFERED_CARD_STOCKS] as const;
export type CardStockName = (typeof CARD_STOCKS)[number];

/** The stock of a kind that names none. */
export const PLAIN_CARD_STOCK: CardStockName = "house";

const CardStock = z.enum(CARD_STOCKS, {
  errorMap: (issue, ctx) =>
    issue.code === "invalid_enum_value"
      ? { message: notOffered(issue.received) }
      : { message: ctx.defaultError },
});

/** A kind's card, as its manifest says it: the stock it is printed on. Its still lies on it, cut to its shape. */
export const ObjectCard = z.object({ stock: CardStock }).passthrough();
export type ObjectCard = z.infer<typeof ObjectCard>;

/** Why an object of `type` cannot have its card printed on `stock`, or undefined: a house stock is VibeField's own makers',
 * so of the kinds only an object the engine draws names one. The manifest's law asks it of every row. */
export function cardStockProblem(type: string, stock: CardStockName): string | undefined {
  const house = (HOUSE_CARD_STOCKS as readonly string[]).includes(stock);
  return house && !isEngineObject(type) ? notOffered(stock) : undefined;
}
