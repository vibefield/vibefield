import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import { loadSparklings, type Sparklings } from "@vibefield/design-kit/spark-face";
import { type CSSProperties, type ReactElement, useEffect, useState } from "react";
import type { CardStock } from "./card-maker";
import "./paper-card.css";

/**
 * THE PAPER CARD (CS-D12 E, ruled 2026-11-09; JC-D6 (a); CF, 2026-12-16; DESIGN.md §13 "the paper card"): Make a card
 * wears the thing it makes, a tiny card in the stock of the card it makes with the live object's mark printed on it. A
 * named stock is its paper and its ink, by token; an agent's pearl wears its film as one still sweep of pale colour; a
 * terminal's black wears the film on its edge; a spark's night is its palette's two deep hues, a flat night until the
 * kit's engine has loaded. All of it is CSS: the paper card asks nothing of the GPU. It stands on the selection bar, a
 * Godview pane's band (at 0.82, `band`) and Chat's head, and is decoration beside the button's word, so it says nothing
 * to a screen reader.
 */

/** On a Godview pane's band the paper card stands at this much of its size (§8 "Make a card, in Godview and in Chat"). */
export const PAPER_CARD_BAND = 0.82;
/** The mark printed on it, at its full size. */
const MARK = 9;

export interface PaperCardProps {
  /** what the card it makes is printed on (`stockOf`'s, or the kind's) */
  readonly stock: CardStock;
  /** `band`: on a pane's band, at `PAPER_CARD_BAND` of its size */
  readonly size?: "full" | "band";
}

export function PaperCard({ stock, size = "full" }: PaperCardProps): ReactElement {
  const hues = useNightHues(stock.name === "night" ? stock.seed : undefined);
  return (
    <span
      className="vf-paper-card"
      data-stock={stock.name}
      {...(size === "band" ? { "data-size": "band" } : {})}
      style={paperOf(stock, hues)}
      aria-hidden="true"
    >
      <FieldGlyph name="type-ref" size={size === "band" ? MARK * PAPER_CARD_BAND : MARK} />
    </span>
  );
}

/** A named stock's paper and ink by its tokens, and a night's two hues once the engine has dealt them; the film's stocks
 * are the stylesheet's own. PURE. */
function paperOf(stock: CardStock, hues: NightHues | null): CSSProperties | undefined {
  switch (stock.name) {
    case "holo":
    case "black":
      return undefined;
    case "night":
      return hues === null
        ? undefined
        : ({ "--vf-paper-card-deep": hues[0], "--vf-paper-card-deep-2": hues[1] } as CSSProperties);
    default:
      return {
        "--vf-paper-card-paper": `var(--vf-stock-${stock.name})`,
        "--vf-paper-card-ink": `var(--vf-stock-${stock.name}-ink)`,
      } as CSSProperties;
  }
}

/** A palette's backdrop, top then bottom: the two deep hues a spark's night is dealt in. */
type NightHues = readonly [string, string];

/** The kit's engine once a paper card has loaded it: every night after the first is dealt as it is drawn. */
let loaded: Sparklings | null = null;

/** A spark's two deep hues, from its seed through the kit's engine (DESIGN.md §2.10); null until the engine has loaded,
 * for a seed whose palette it does not hold, and where it cannot load: the paper card stays its flat night. */
function useNightHues(seed: number | undefined): NightHues | null {
  const [engine, setEngine] = useState<Sparklings | null>(() => loaded);
  useEffect(() => {
    if (seed === undefined || engine !== null) return;
    let live = true;
    loadSparklings().then(
      (answered) => {
        loaded = answered;
        if (live) setEngine(answered);
      },
      // the engine did not load: the night stays flat, as it stands before it loads
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [seed, engine]);
  if (seed === undefined || engine === null) return null;
  const [top, bottom] = engine.PALETTES[engine.agentDNA(seed).palette]?.deep ?? [];
  return top === undefined || bottom === undefined ? null : [top, bottom];
}
