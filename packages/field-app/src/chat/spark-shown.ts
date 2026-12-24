import type { SparkId } from "@vibefield/contracts";
import type { SparkStatus } from "@vibefield/design-kit/spark-face";
import { useMemo, useSyncExternalStore } from "react";
import { followSparksFeed, sparkEntryNow } from "./sparks-feed";

// A SPARK AS A STAR WEARS IT (SA-2, 2026-12-24; DESIGN.md §2.10: one status on every surface). A star outside Chat, in
// a pane's header or in the row of pinned sparks, wants its spark's name, face and status and nothing else. The feed
// makes Chat's list anew at every delta of the board, any agent's, so a reader of the list (`useSparksReading`) draws
// as often as every agent moves: right for Chat, which draws them all, and not for a star on each pane. These draw only
// when what the star wears moves. They read the feed the window already runs, and ask fieldd nothing.

/** What a star wears of its spark, as Chat's list holds it. */
export interface SparkShown {
  readonly spark: SparkId;
  readonly name: string;
  readonly seed: number;
  readonly status: SparkStatus;
  readonly needsYou: boolean;
}

function shownNow(spark: SparkId): SparkShown | null {
  const entry = sparkEntryNow(spark);
  if (entry === null) return null;
  const { name, face } = entry.spark;
  return { spark, name, seed: face.seed, status: entry.status, needsYou: entry.needsYou };
}

/** Several, in the order asked, each null while the list is not read or does not hold it. The same array while none of
 * them moved, whatever array they are asked with. */
export function useSparksShown(sparks: readonly SparkId[]): readonly (SparkShown | null)[] {
  // read as text, which is compared by what it says, and handed over parsed once for each text
  const said = useSyncExternalStore(followSparksFeed, () => JSON.stringify(sparks.map(shownNow)));
  return useMemo(() => JSON.parse(said) as (SparkShown | null)[], [said]);
}

/** One, the same object while none of it moved; null for no spark, and as above. */
export function useSparkShown(spark: SparkId | undefined): SparkShown | null {
  return useSparksShown(spark === undefined ? [] : [spark])[0] ?? null;
}
