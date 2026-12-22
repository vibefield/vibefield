import { type RefObject, type SyntheticEvent, useLayoutEffect, useRef, useState } from "react";
import { useHeaderWord, usePaneHeader } from "./header-store";

/** What of a card is opened, and what its root wears: its list comes in from the side it was opened towards, and the
 * keyboard goes with it, to the way back and then to the row it came from. */
export function useOpened(): {
  into: string | undefined;
  root: { ref: RefObject<HTMLDivElement | null>; "data-into"?: string; "data-been"?: "" };
} {
  const header = usePaneHeader();
  const into = useHeaderWord(() => header.open()?.into);
  const [been, setBeen] = useState(false);
  if (into !== undefined && !been) setBeen(true);
  const ref = useRef<HTMLDivElement>(null);
  const was = useRef(into);
  useLayoutEffect(() => {
    const from = was.current;
    if (from === into) return;
    was.current = into;
    const all = (what: string): HTMLElement[] => [
      ...(ref.current?.querySelectorAll<HTMLElement>(what) ?? []),
    ];
    const rows = all("[data-header-row]");
    const to =
      into === undefined
        ? (rows.find((row) => row.dataset.opens === from) ?? rows[0])
        : all("[data-header-back]")[0];
    (to ?? ref.current?.closest<HTMLElement>("[role=dialog]"))?.focus({ preventScroll: true });
  }, [into]);
  return {
    into,
    root: {
      ref,
      ...(into === undefined ? {} : { "data-into": into }),
      ...(been ? { "data-been": "" } : {}),
    },
  };
}

/** Which row of a card's list is rested on, by its place, so that it and its piece of the picture light together. */
export function useLit(): {
  lit: number | undefined;
  light: {
    onPointerOver: (event: SyntheticEvent) => void;
    onPointerLeave: () => void;
    onFocus: (event: SyntheticEvent) => void;
  };
} {
  const [lit, setLit] = useState<number>();
  const over = ({ target }: SyntheticEvent): void => {
    const at = (target as Element).closest<HTMLElement>("[data-piece]")?.dataset.piece;
    setLit(at === undefined ? undefined : Number(at));
  };
  return {
    lit,
    light: { onPointerOver: over, onPointerLeave: () => setLit(undefined), onFocus: over },
  };
}
