import type { SparkId } from "@vibefield/contracts";
import { useSyncExternalStore } from "react";
import type { StarBox } from "../spark-chat-door";

// WHICH SPARK'S CHAT STANDS OVER THE WINDOW (SA-6, 2026-12-24; DESIGN.md §8 "A spark's chat"). One at a time, and it
// stays as the view changes. Two readers sit in different subtrees: the frame, whose row wears it, and Chat's own view,
// which takes the thread over as it shows and has to read it in its own render, since an effect would draw its old thread
// for one commit, and a thread drawn is a thread read. So it is a module store, as Godview's terminals are
// (`deck-door.ts`), and the frame is its one writer but for two: the letting go, and a spark just made, which opens its
// own chat (`chat/NewSparkSheet.tsx`).
//
// Folded is not gone: the thread stays mounted behind its star, so a half-written message, the scroll and an answer under
// way are there when it opens again. Only one is kept so, and another spark's chat takes its place.

export interface SmallChatNow {
  readonly spark: SparkId;
  /** false: folded into its star. Its thread stays mounted, hidden and out of reach */
  readonly open: boolean;
  /** where its glass grows from, in window px; null: it grows out of its own star in the row */
  readonly from: StarBox | null;
  /** counted: moves at each opening, and as an open one is brought back to sight. The draft takes the caret at one made
   * by hand (`SparksAnywhere.tsx`) */
  readonly seq: number;
}

let now: SmallChatNow | null = null;
/** The window's openings so far. It outlives what stands, so no opening is ever counted as one before it. */
let openings = 0;
const listeners = new Set<() => void>();

function stand(next: SmallChatNow | null): void {
  now = next;
  for (const fn of listeners) fn();
}

/** The same spark while it is open folds it; another swaps it in place. `stays`: what lay over it was folded for this, so
 * an open one is only brought back to sight. */
export function openSmallChat(spark: SparkId, from: StarBox | null, stays = false): void {
  if (now?.open === true && now.spark === spark && !stays) {
    foldSmallChat();
    return;
  }
  openings += 1;
  stand({ spark, open: true, from, seq: openings });
}

export function foldSmallChat(): void {
  if (now?.open === true) stand({ ...now, open: false });
}

/** Chat has the thread now, or its spark is gone: nothing stands. */
export function letGoSmallChat(): void {
  if (now !== null) stand(null);
}

/** What stands, or null: the same object while nothing moved. */
export function smallChatNow(): SmallChatNow | null {
  return now;
}

/** The window's openings so far, also while nothing stands: whether a chat was opened since this was last read. */
export function smallChatOpenings(): number {
  return openings;
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function useSmallChat(): SmallChatNow | null {
  return useSyncExternalStore(subscribe, smallChatNow, smallChatNow);
}

/** Test seam. */
export function resetSmallChatForTest(): void {
  now = null;
  openings = 0;
  listeners.clear();
}
