import {
  loadSparklings,
  type Sparklings,
  type SparkPalette,
} from "@vibefield/design-kit/spark-face";

/**
 * A SPARK'S PALETTE, FOR ITS CARD (CF, 2026-12-16; DESIGN.md §5 "The night"): the one its face is dealt, from the kit's
 * own engine. The engine loads once a window and later than the window does, so a night waits for its first palette and
 * reads every later one at once.
 */

let engine: Sparklings | null = null;

/** The palette `seed` is dealt, or null until the engine has loaded. */
export const paletteNow = (seed: number): SparkPalette | null =>
  engine?.PALETTES[engine.agentDNA(seed).palette] ?? null;

/** The palette `seed` is dealt, once the engine has loaded; null where it cannot. */
export async function loadPalette(seed: number): Promise<SparkPalette | null> {
  try {
    engine ??= await loadSparklings();
  } catch {
    return null;
  }
  return paletteNow(seed);
}
