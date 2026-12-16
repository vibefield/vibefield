import { useSparklings } from "@vibefield/design-kit/spark-face";
import type { CardStock } from "../card-maker";

/**
 * A SPARK'S TWO DEEP HUES (CF, 2026-12-16; DESIGN.md §5 "The stock book", the night): what its card's sky falls between
 * until the press has printed it, and where it cannot. They are its palette's, dealt by its seed, so they are the kit's
 * engine's data and no token. Null for any other stock, and until the engine is here: the card is then the night's own
 * ground (`--vf-spark-night`).
 */
export function useNightHues(stock: CardStock): readonly [string, string] | null {
  const engine = useSparklings(stock.name === "night");
  if (stock.name !== "night" || engine === null || engine === "failed") return null;
  const [top, foot] = engine.PALETTES[engine.agentDNA(stock.seed).palette]?.deep ?? [];
  return top === undefined || foot === undefined ? null : [top, foot];
}
