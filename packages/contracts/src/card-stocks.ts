import { z } from "zod";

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
export type OfferedCardStock = (typeof OFFERED_CARD_STOCKS)[number];
/** A stock the book offers a kind. A refusal names the ones it does, so `vibefield-plugin check` says what to write. */
export const OfferedCardStock = z.enum(OFFERED_CARD_STOCKS, {
  errorMap: (issue, ctx) =>
    issue.code === "invalid_enum_value"
      ? {
          message: `${JSON.stringify(issue.received)} is not a stock the book offers a kind: one of ${OFFERED_CARD_STOCKS.join(", ")}`,
        }
      : { message: ctx.defaultError },
});

/** The stocks of VibeField's own makers, which no plugin names: words, the note, a file, a picture, the mat. */
export const HOUSE_CARD_STOCKS = ["house", "note", "kraft", "photo", "mat"] as const;

/** Every stock in the book. */
export const CARD_STOCKS = [...HOUSE_CARD_STOCKS, ...OFFERED_CARD_STOCKS] as const;
export type CardStockName = (typeof CARD_STOCKS)[number];

/** The stock of a kind that names none. */
export const PLAIN_CARD_STOCK: CardStockName = "house";

/** A plugin kind's card, as its manifest says it: the stock it is printed on. Its
 * still lies on it, cut to its shape. */
export const ObjectCard = z.object({ stock: OfferedCardStock }).passthrough();
export type ObjectCard = z.infer<typeof ObjectCard>;
