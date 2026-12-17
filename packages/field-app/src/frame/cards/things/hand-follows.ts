import { sayOnLine } from "../../line-door";
import { cancelCardDrag, getCarriedCard } from "../card-drag";
import { type CardStore, cardsStore } from "../cards-store";
import { type CardThings, cardThings } from "./card-things";

/**
 * THE HAND FOLLOWS ITS THINGS (CF, 2026-12-17; DESIGN.md §8 "The hand", a card goes with its thing). While it runs, every
 * card in the hand is followed, and whenever anything one of them points at may have moved, each card is asked of again and
 * the ones whose thing has gone leave. A card dealt is asked of too. The line says why only for a card in use: picked up, or
 * carried. Returns the way to stop.
 */
export function followHand(
  store: CardStore = cardsStore,
  things: CardThings = cardThings,
  say: (words: string) => void = sayOnLine,
): () => void {
  const followed = new Map<string, () => void>();
  let asked = false;
  let running = true;

  const settle = (): void => {
    if (!running) return;
    for (const card of store.snapshot().cards) {
      const standing = things.standing(card);
      if (typeof standing !== "object") continue;
      const carried = getCarriedCard();
      const carrying =
        carried?.card.id === card.id && (carried.phase === "carry" || carried.phase === "hub");
      const inUse = carrying || store.snapshot().held === card.id;
      // out of the hand first, so a carried card has no place to fly home to and fades where it is
      store.remove(card.id);
      if (carrying) cancelCardDrag();
      if (inUse) say(standing.gone);
    }
  };

  /** Once for all that moved in this task: an edit is told before the board has settled. */
  const ask = (): void => {
    if (asked) return;
    asked = true;
    queueMicrotask(() => {
      asked = false;
      settle();
    });
  };

  const refollow = (): void => {
    const cards = store.snapshot().cards;
    const here = new Set(cards.map((card) => card.id));
    for (const [id, off] of followed) {
      if (here.has(id)) continue;
      followed.delete(id);
      off();
    }
    for (const card of cards) {
      if (followed.has(card.id)) continue;
      followed.set(card.id, things.follow(card, ask));
      ask();
    }
  };

  const offStore = store.subscribe(refollow);
  const offKept = things.keep(settle);
  refollow();
  return () => {
    running = false;
    offKept();
    offStore();
    for (const off of followed.values()) off();
    followed.clear();
  };
}
