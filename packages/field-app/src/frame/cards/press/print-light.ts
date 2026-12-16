import { useSyncExternalStore } from "react";

/**
 * THE LIGHT THE HAND STANDS IN (DESIGN.md §5 "the press", "The lamp, live"): which light the hand's cards are printed
 * for, by day or by night, at which pixel density, and whether the press has printed yet, said on the root
 * (`use-printed-stock.ts` says it; `data-vf-card-print="ready"` is the stylesheet's own key). A card asks for its print by
 * it (`card-print.ts`), and a held card's lamp reads it, so the light that runs across a card as it turns is the light
 * the card was printed in.
 */

const LIGHT = "data-vf-card-light";
const DENSITY = "data-vf-card-density";
const PRINT = "data-vf-card-print";

export interface PrintLight {
  /** the theme's light: the lamp by night, or by day */
  readonly night: boolean;
  /** the window's device px a CSS px; null while no hand has said its light, and nothing is printed for it */
  readonly density: number | null;
  /** the press has printed: a lamp has something to light */
  readonly printed: boolean;
}

/** Say the light the hand stands in, and the pixel density it is printed at. */
export function markCardLight(root: HTMLElement, night: boolean, density: number): void {
  root.setAttribute(LIGHT, night ? "night" : "day");
  root.setAttribute(DENSITY, String(density));
}

/** Say whether the press has printed. */
export function markCardPrint(root: HTMLElement, printed: boolean): void {
  if (printed) root.setAttribute(PRINT, "ready");
  else root.removeAttribute(PRINT);
}

/** The root's three words as one, so a reader sees a change as a new value and no change as the same one. */
function read(): string {
  if (typeof document === "undefined") return "";
  return [LIGHT, DENSITY, PRINT]
    .map((name) => document.documentElement.getAttribute(name) ?? "")
    .join(" ");
}

const heard = new Set<() => void>();
let watch: MutationObserver | null = null;

/** Every card reads the light, so one observer hears the root for all of them. */
function listen(changed: () => void): () => void {
  if (typeof MutationObserver === "undefined") return () => {};
  heard.add(changed);
  if (watch === null) {
    watch = new MutationObserver(() => {
      for (const tell of heard) tell();
    });
    watch.observe(document.documentElement, {
      attributes: true,
      attributeFilter: [LIGHT, DENSITY, PRINT],
    });
  }
  return () => {
    heard.delete(changed);
    if (heard.size > 0) return;
    watch?.disconnect();
    watch = null;
  };
}

/** The light the hand stands in now. */
export function usePrintLight(): PrintLight {
  const [light = "", density = "", print = ""] = useSyncExternalStore(listen, read, () => "").split(
    " ",
  );
  return {
    night: light === "night",
    density: density === "" ? null : Number(density),
    printed: print === "ready",
  };
}
