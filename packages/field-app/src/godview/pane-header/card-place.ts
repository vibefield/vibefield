// WHERE A HEADER'S CARD STANDS, AND THE BUBBLE BESIDE IT (DESIGN.md §8 "The pane header's cards"), in the deck's own pixels.

/** its top from its pane's: the band's foot and 3 */
const UNDER_PANE_TOP = 27;
/** where it stands over its button, its foot from its pane's top */
const OVER_PANE_TOP = 3;
/** never nearer than this to the deck's edges */
const DECK_EDGE = 6;
/** the bubble from the row it speaks for, and from the deck's edges */
const BESIDE_ROW = 12;
const UNDER_ROW = 9;
const BUBBLE_EDGE = 8;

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

/** Under its button, or over it where there is no room under it and there is over it. */
export const cardSide = (deckHeight: number, paneTop: number, height: number): CardSide =>
  paneTop + UNDER_PANE_TOP + height > deckHeight - DECK_EDGE &&
  paneTop - OVER_PANE_TOP - height >= DECK_EDGE
    ? "over"
    : "under";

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

/** Beside its row, on the right where there is room, else on the left, else under it, else over it. */
export function bubblePlace(deck: Size, row: Box, bubble: Size): BubblePlace {
  const middle = row.top + row.height / 2;
  const top = within(middle - bubble.height / 2, bubble.height, deck.height, BUBBLE_EDGE);
  const beside = (left: number, side: "right" | "left"): BubblePlace => ({
    left: Math.round(left),
    top,
    side,
    arrow: middle - top,
  });
  const right = row.left + row.width + BESIDE_ROW;
  if (right + bubble.width <= deck.width - BUBBLE_EDGE) return beside(right, "right");
  const left = row.left - BESIDE_ROW - bubble.width;
  if (left >= BUBBLE_EDGE) return beside(left, "left");
  const at = within(row.left, bubble.width, deck.width, BUBBLE_EDGE);
  const arrow = Math.min(bubble.width - 16, row.left - at + 20);
  const under = Math.round(row.top + row.height + UNDER_ROW);
  return under + bubble.height <= deck.height - BUBBLE_EDGE
    ? { left: at, top: under, side: "under", arrow }
    : { left: at, top: Math.round(row.top - UNDER_ROW - bubble.height), side: "over", arrow };
}
