import { useEffect, useLayoutEffect, useState } from "react";
import { useTheme } from "../../../theme";
import { HELD_SCALE } from "../inspect/held-fit";
import { markCardLight, markCardPrint } from "./print-light";
import { usePrint } from "./prints";

/**
 * The hand's light, said on the root for its cards to print by (`print-light.ts`), and the one back they share (DESIGN.md
 * §5 "the press"): printed at the window's pixel density, and again at a card picked up's 2.4×, for the theme's light, as
 * two properties on the root, with `data-vf-card-print="ready"` once it has printed. Until then, and where WebGL2 is
 * refused, a back is its flat field and rule. Each card's front is its stock's, which the card asks for itself
 * (`card-print.ts`). The product's hand prints for the app's theme (`usePrintedStock`); the catalog hands its page's theme
 * in (`usePrintedStockFor`), as a host hands the product its own, and never reaches the theme's owner (item 403).
 */

const PROPS = { back: "--vf-card-print-back", held: "--vf-card-print-back-held" } as const;

function put(root: HTMLElement, name: string, url: string | null): void {
  if (url === null) root.style.removeProperty(name);
  else root.style.setProperty(name, `url("${url}")`);
}

function useDensity(): number {
  const [density, setDensity] = useState(() =>
    typeof window === "undefined" ? 1 : window.devicePixelRatio || 1,
  );
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const query = window.matchMedia(`(resolution: ${density}dppx)`);
    const moved = (): void => setDensity(window.devicePixelRatio || 1);
    query.addEventListener?.("change", moved);
    return () => query.removeEventListener?.("change", moved);
  }, [density]);
  return density;
}

/** The hand's prints for the app's theme. */
export function usePrintedStock(): void {
  const { dark } = useTheme();
  usePrintedStockFor(dark);
}

/** The hand's prints for the theme handed in: by night, or by day. */
export function usePrintedStockFor(night: boolean): void {
  const density = useDensity();
  useEffect(() => markCardLight(document.documentElement, night, density), [night, density]);
  const back = usePrint({ of: "back", density, night });
  const held = usePrint({ of: "back", density: density * HELD_SCALE, night });
  useLayoutEffect(() => {
    const root = document.documentElement;
    put(root, PROPS.back, back);
    put(root, PROPS.held, held);
    markCardPrint(root, back !== null);
    return () => {
      put(root, PROPS.back, null);
      put(root, PROPS.held, null);
      markCardPrint(root, false);
    };
  }, [back, held]);
}
