import { useCallback, useSyncExternalStore } from "react";
import type { Card } from "../cards-model";
import { cardThings } from "./card-things";

const NOTHING = (): (() => void) => () => undefined;

/** Why what this card points at has gone, as the line says it; null while it has not, or for no card (CF, 2026-12-17). */
export function useCardGone(card: Card | null): string | null {
  const gone = (): string | null => {
    const standing = card === null ? "there" : cardThings.standing(card);
    return typeof standing === "object" ? standing.gone : null;
  };
  return useSyncExternalStore(
    useCallback((moved) => (card === null ? NOTHING() : cardThings.follow(card, moved)), [card]),
    gone,
    gone,
  );
}
