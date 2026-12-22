// WHERE A HEADER'S CARD STANDS, AND THE BUBBLE BESIDE IT (DESIGN.md §8 "The pane header's cards"), in the deck's own pixels.

/** its top from its pane's: the band's foot and 3 */
const UNDER_PANE_TOP = 27;
/** where it stands over its button, its foot from its pane's top */
const OVER_PANE_TOP = 3;
/** never nearer than this to the deck's edges */
const DECK_EDGE = 6;
/** the bubble from its card, and from the deck's edges; a list stands a little further, by its row's top */
const BESIDE_CARD = 6;
const LIST_BESIDE_CARD = 8;
const LIST_OVER_ROW = 6;
/** the narrowest a list is worth reading */
const LIST_LEAST = 200;
const UNDER_ROW = 9;
const BUBBLE_EDGE = 8;
/** where the arrow of one under or over a wide row points, from the row's start */
const ARROW_IN = 20;

export interface Size {
  readonly width: number;
  readonly height: number;
}
export interface Box extends Size {
  readonly left: number;
  readonly top: number;
}

/** An element's box in the layer's own pixels: the stage may be scaled as it comes and goes, and those are not. */
export function boxIn(layer: HTMLElement, element: Element): Box {
  const from = layer.getBoundingClientRect();
  const at = element.getBoundingClientRect();
  const scale = layer.offsetWidth / from.width || 1;
  return {
    left: (at.left - from.left) * scale,
    top: (at.top - from.top) * scale,
    width: at.width * scale,
    height: at.height * scale,
  };
}

const within = (at: number, size: number, room: number, edge: number): number =>
  Math.round(Math.max(edge, Math.min(at, room - size - edge)));

export type CardSide = "under" | "over";

/** The side of its button a card this tall stands on, and the most it may take there: under it, or over it where there is
 * no room under it and there is over it. With room at neither it has the whole deck. */
export function cardRoom(
  deckHeight: number,
  paneTop: number,
  height: number,
): { side: CardSide; most: number } {
  const under = deckHeight - paneTop - UNDER_PANE_TOP - DECK_EDGE;
  const over = paneTop - OVER_PANE_TOP - DECK_EDGE;
  if (height <= under) return { side: "under", most: under };
  if (height <= over) return { side: "over", most: over };
  return { side: "under", most: deckHeight - 2 * DECK_EDGE };
}

/** On its side of its button, over its own pane and the ones beside it, and never past the deck. */
export const cardPlace = (
  deck: Size,
  paneTop: number,
  buttonLeft: number,
  card: Size,
  side: CardSide,
): { left: number; top: number } => ({
  left: within(buttonLeft, card.width, deck.width, DECK_EDGE),
  top: within(
    side === "over" ? paneTop - OVER_PANE_TOP - card.height : paneTop + UNDER_PANE_TOP,
    card.height,
    deck.height,
    DECK_EDGE,
  ),
});

export interface BubblePlace {
  readonly left: number;
  readonly top: number;
  readonly side: "right" | "left" | "under" | "over";
  /** where along its side the arrow points at the row */
  readonly arrow: number;
}

/** The most a list may take in the bubble's place, so that it never covers its own row. */
export function listRoom(deck: Size, card: Box, row: Box): Size {
  const right = deck.width - card.left - card.width;
  const beside = Math.max(right, card.left) - LIST_BESIDE_CARD - BUBBLE_EDGE;
  if (beside >= LIST_LEAST) return { width: beside, height: deck.height - 2 * BUBBLE_EDGE };
  const under = deck.height - row.top - row.height;
  return {
    width: deck.width - 2 * BUBBLE_EDGE,
    height: Math.max(under, row.top) - UNDER_ROW - BUBBLE_EDGE,
  };
}

/** Beside the card, level with what it speaks for: on the right where there is room, else on the left. With room at
 * neither it stands under that, else over it. */
export function bubblePlace(
  deck: Size,
  card: Box,
  row: Box,
  bubble: Size,
  list = false,
): BubblePlace {
  const middle = row.top + row.height / 2;
  const gap = list ? LIST_BESIDE_CARD : BESIDE_CARD;
  const top = within(
    list ? row.top - LIST_OVER_ROW : middle - bubble.height / 2,
    bubble.height,
    deck.height,
    BUBBLE_EDGE,
  );
  const beside = (left: number, side: "right" | "left"): BubblePlace => ({
    left: Math.round(left),
    top,
    side,
    arrow: middle - top,
  });
  const right = card.left + card.width + gap;
  if (right + bubble.width <= deck.width - BUBBLE_EDGE) return beside(right, "right");
  const left = card.left - gap - bubble.width;
  if (left >= BUBBLE_EDGE) return beside(left, "left");
  const at = within(row.left, bubble.width, deck.width, BUBBLE_EDGE);
  const arrow = Math.min(bubble.width - 16, row.left - at + Math.min(ARROW_IN, row.width / 2));
  const under = Math.round(row.top + row.height + UNDER_ROW);
  return under + bubble.height <= deck.height - BUBBLE_EDGE
    ? { left: at, top: under, side: "under", arrow }
    : { left: at, top: Math.round(row.top - UNDER_ROW - bubble.height), side: "over", arrow };
}
