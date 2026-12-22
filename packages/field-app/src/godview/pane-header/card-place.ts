// WHERE A HEADER'S CARD STANDS (DESIGN.md §8 "The pane header's cards"), in the deck's own pixels.

/** its top from its pane's: the band's foot and 3 */
const UNDER_PANE_TOP = 27;
/** never nearer than this to the deck's edges */
const DECK_EDGE = 6;

export interface CardPlace {
  readonly left: number;
  readonly top: number;
}

/** Under its button, over its own pane and the ones below it, and never past the deck. */
export function cardPlace(
  deck: { width: number; height: number },
  paneTop: number,
  buttonLeft: number,
  card: { width: number; height: number },
): CardPlace {
  const within = (at: number, size: number, room: number): number =>
    Math.round(Math.max(DECK_EDGE, Math.min(at, room - size - DECK_EDGE)));
  return {
    left: within(buttonLeft, card.width, deck.width),
    top: within(paneTop + UNDER_PANE_TOP, card.height, deck.height),
  };
}
