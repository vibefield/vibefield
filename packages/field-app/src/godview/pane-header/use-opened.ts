import { type RefObject, type SyntheticEvent, useLayoutEffect, useRef, useState } from "react";
import { useHeaderWord, usePaneHeader } from "./header-store";

type Trail = readonly string[];
const NOWHERE: Trail = [];

const middleOf = (element: Element): number => {
  const { top, height } = element.getBoundingClientRect();
  return top + height / 2;
};

/** How far into a card one has gone, and what its root wears: its list comes in from the side one went to, and the keyboard
 * goes with it, to the way back or to the row that was gone into. */
export function useOpened(): {
  into: Trail;
  root: {
    ref: RefObject<HTMLDivElement | null>;
    "data-into": string | undefined;
    "data-way": "in" | "back" | undefined;
  };
} {
  const header = usePaneHeader();
  const into = useHeaderWord(() => header.open()?.into ?? NOWHERE);
  const [step, setStep] = useState<{ to: Trail; from?: Trail }>({ to: into });
  if (step.to !== into) setStep({ to: into, from: step.to });
  const { from } = step;
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (from === undefined) return;
    const all = (what: string): HTMLElement[] => [
      ...(ref.current?.querySelectorAll<HTMLElement>(what) ?? []),
    ];
    if (into.length > from.length) {
      all("[data-header-back]")[0]?.focus({ preventScroll: true });
      return;
    }
    const rows = all("[data-header-row]");
    const row = rows.find((one) => one.dataset.opens === from[into.length]) ?? rows[0];
    (row ?? ref.current?.closest<HTMLElement>("[role=dialog]"))?.focus({ preventScroll: true });
    // by its own list alone: the browser would move the card too, which hasn't its new height yet
    const list = row?.closest("ul");
    if (row && list) list.scrollTop += middleOf(row) - middleOf(list);
  }, [into, from]);
  const way = from && (into.length > from.length ? "in" : "back");
  return { into, root: { ref, "data-into": into[0], "data-way": way } };
}

/** The row of a card's list that something is or belongs to, or whose piece of the picture it is, by its place. */
export function placeOf(target: EventTarget): number | undefined {
  const at = (target as Element).closest<HTMLElement>("[data-piece]")?.dataset.piece;
  return at === undefined ? undefined : Number(at);
}

/** Which row of a card's list is rested on, so that it and its piece of the picture light together. */
export function useLit(): {
  lit: number | undefined;
  light: {
    onPointerOver: (event: SyntheticEvent) => void;
    onPointerLeave: () => void;
    onFocus: (event: SyntheticEvent) => void;
  };
} {
  const [lit, setLit] = useState<number>();
  const over = ({ target }: SyntheticEvent): void => setLit(placeOf(target));
  return {
    lit,
    light: { onPointerOver: over, onPointerLeave: () => setLit(undefined), onFocus: over },
  };
}
