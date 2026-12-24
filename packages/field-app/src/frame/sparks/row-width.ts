import { useSyncExternalStore } from "react";

// HOW WIDE THE SPARKS' ROW STANDS AT THE HEAD'S RIGHT END (SA-3, 2026-12-24; DESIGN.md §8 "The head"). What stands
// centred in the head gives way to the wider of its two ends, on both sides, and it does so in two places: the field's
// pill fits its path to a number in script (`HeadView.tsx`), and Godview's circles take their room from a sum in CSS
// (`godview-head.css`). So one number is said both ways: a hook, and `--vf-sparks-row-width` on the document.
//
// Whoever draws the row in the window publishes it: the SUM of what stands there (its stars, the call's pill, the gaps
// and the ends), never a measurement. A sum changes when a spark is pinned, a call begins or a guest arrives, and never
// when the view changes, so a change of view costs no layout read and no style change on the document. The catalog's
// row never publishes, as the catalog's stage never says where the terminals stand (`deck-door.ts`).

let width = 0;
const listeners = new Set<() => void>();

/** The row's side: its width in px, and 0 when nothing stands in it (or its owner leaves). */
export function publishSparksRowWidth(px: number): void {
  if (px === width) return;
  width = px;
  const { style } = document.documentElement;
  if (px === 0) style.removeProperty("--vf-sparks-row-width");
  else style.setProperty("--vf-sparks-row-width", `${px}px`);
  for (const fn of listeners) fn();
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

const read = (): number => width;

/** The centre's side, in script: the row's width in px, 0 while nobody draws one. */
export function useSparksRowWidth(): number {
  return useSyncExternalStore(subscribe, read, read);
}
