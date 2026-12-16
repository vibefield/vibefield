import type { CardStockName } from "@vibefield/contracts";
import type { Card } from "./cards-model";
import type { MarkRow } from "./face/mark-row";

/**
 * WHO MADE A CARD, AND WHAT IT IS PRINTED ON (CF, 2026-12-16; DESIGN.md §5 "The stock book", §8 "A card"): a card wears
 * its maker's stock and its maker's own preview. This module is the one reading of both, from the card alone; the face,
 * the press, the inspect and Make a card's paper card all ask it. PURE.
 */

export type CardMaker = "words" | "file" | "picture" | "object" | "agent" | "terminal" | "spark";

/** What a card's front is printed on: a stock of the book by its name, or one of the three the window makes. */
export type CardStock =
  | { readonly name: CardStockName }
  /** an agent's: pearl under a holographic film */
  | { readonly name: "holo" }
  /** a plain terminal's: black, the film on its edge and its window's cursor */
  | { readonly name: "black" }
  /** a spark's: its own night, dealt from its seed */
  | { readonly name: "night"; readonly seed: number };

/** Who made this card. */
export function makerOf(card: Card): CardMaker {
  if (card.object !== undefined) return "object";
  const face = card.faces[0];
  switch (face.type) {
    case "session":
      return face.who;
    case "image":
    case "ref":
      return "picture";
    case "file":
      return "file";
    case "text":
    case "link":
      return "words";
  }
}

const NOTHING_NAMED: CardStock = { name: "house" };

/** The stock this card is printed on. */
export function stockOf(card: Card): CardStock {
  if (card.object !== undefined) return { name: card.object.stock };
  const face = card.faces[0];
  switch (face.type) {
    case "session":
      if (face.who === "agent") return { name: "holo" };
      if (face.who === "terminal") return { name: "black" };
      return { name: "night", seed: face.seed };
    case "image":
    case "ref":
      return { name: "photo" };
    case "file":
      return { name: "kraft" };
    case "text":
    case "link":
      return NOTHING_NAMED;
  }
}

/** A stock whose light moves with the turn: the film's bands and a night's shine. Held, it is drawn live under the face
 * (§5 "The lamp, live"); every other stock is its print, with the lamp over the face. */
export const isLitGround = (stock: CardStock): boolean =>
  stock.name === "holo" || stock.name === "black" || stock.name === "night";

/** A stock's key: two cards with the same one wear the same print. */
export const stockKey = (stock: CardStock): string =>
  stock.name === "night" ? `night-${stock.seed}` : stock.name;

/** The inspect's one word for what a card is, before "Card": "Note", "Agent", "Snapshot". */
export function makerWord(card: Card): string {
  switch (makerOf(card)) {
    case "object":
      return card.object?.title ?? "Object";
    case "agent":
      return "Agent";
    case "terminal":
      return "Terminal";
    case "spark":
      return "Spark";
    case "file":
      return "File";
    case "picture":
      return card.origin.how === "snapshot" ? "Snapshot" : "Picture";
    case "words":
      return "Text";
  }
}

/** The marks a card wears along its top, one for each face it can be dealt as. A session's is the live thing itself, so it
 * wears the Live mark (`type-ref`), never a session's. */
export const marksOf = (card: Card): MarkRow =>
  card.faces.map((face) => ({
    face: face.id,
    type: face.type === "session" ? "ref" : face.type,
    label: face.label,
  }));
