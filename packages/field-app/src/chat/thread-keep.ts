import type { SparkId } from "@vibefield/contracts";
import { type SetStateAction, useSyncExternalStore } from "react";
import type { DraftPart } from "./composer-draft";

// WHAT A THREAD KEEPS (SA-7, 2026-12-24; DESIGN.md §8 "Chat's thread", "Chat's composer"). A spark has one thread,
// wherever it is drawn: Chat, or a chat over another view. So its half-written message, the one act that runs in it,
// what its Wake came to, and whether its earlier conversations were asked for are the thread's, not its place's. A
// module store, for the window's life and written nowhere (HN-D9's rule), as the sends on their way are
// (`pending-says.ts`); until then Chat's controller held each as its own state.
// The draft here is the one copy: the composer drawn for the thread parks each change, and a send's clearing is made
// here, to the draft as the thread holds it when the send is queued, so whichever composer is drawn for it by then
// follows. What was parked is handed back as the same array: a composer takes an array it did not park for a new draft.

/** What a thread's Wake is doing: at rest, under way, or refused in fieldd's words. */
export type ChatAct =
  | { readonly state: "idle" }
  | { readonly state: "busy" }
  | { readonly state: "refused"; readonly reason: string };

export interface ThreadKept {
  /** the message being written: the very array its composer parked, never a copy */
  readonly draft: readonly DraftPart[];
  /** its earlier conversations were asked for */
  readonly whole: boolean;
  /** an act runs in it (a Wake, a Send or a starter): the others wait, and a press of any does nothing */
  readonly held: boolean;
  readonly act: ChatAct;
}

/** A thread nothing has happened in: one object, so what reads it is not redrawn. */
const UNTOUCHED: ThreadKept = Object.freeze({
  draft: Object.freeze([]),
  whole: false,
  held: false,
  act: Object.freeze({ state: "idle" }),
});

let threads: ReadonlyMap<SparkId, ThreadKept> = new Map();
const listeners = new Set<() => void>();

function publish(next: ReadonlyMap<SparkId, ThreadKept>): void {
  threads = next;
  for (const listener of listeners) listener();
}

function keptNow(spark: SparkId): ThreadKept {
  return threads.get(spark) ?? UNTOUCHED;
}

/** What `spark`'s thread keeps, with `change` made to it: every other thread's is left the same object. */
function keep(spark: SparkId, change: Partial<ThreadKept>): void {
  publish(new Map(threads).set(spark, { ...keptNow(spark), ...change }));
}

/** Two drafts are the same message: the same words and the same chips, in the same places. */
function sameDraft(one: readonly DraftPart[], other: readonly DraftPart[]): boolean {
  return (
    one.length === other.length &&
    one.every((part, index) => {
      const beside = other[index];
      return part.kind === "text"
        ? beside?.kind === "text" && beside.text === part.text
        : beside?.kind === "chip" && beside.chip === part.chip;
    })
  );
}

/** The message being written changed: what it is now, or what to make of the one the thread holds. One that says what
 * the thread holds already changes nothing: a composer parks a copy of its own as it is drawn, and were that a new
 * draft, two composers of one thread would each take the other's, and answer it with their own, without end. It makes
 * no second composer safe: a copy parked late still takes the place of what was typed since in the other. A thread has
 * one composer at a time. */
export function parkDraft(spark: SparkId, next: SetStateAction<readonly DraftPart[]>): void {
  const { draft } = keptNow(spark);
  const parts = typeof next === "function" ? next(draft) : next;
  if (!sameDraft(parts, draft)) keep(spark, { draft: parts });
}

/** "Earlier conversations" was pressed: the thread shows them from now on. */
export function askWhole(spark: SparkId): void {
  if (!keptNow(spark).whole) keep(spark, { whole: true });
}

/** An act takes the thread. False: another holds it already, and this one does nothing. Read and taken in one step, so
 * a press within the tick of another is turned away. */
export function holdThread(spark: SparkId): boolean {
  if (keptNow(spark).held) return false;
  keep(spark, { held: true });
  return true;
}

/** The act that held the thread is over. */
export function freeThread(spark: SparkId): void {
  if (keptNow(spark).held) keep(spark, { held: false });
}

/** What the thread's Wake is doing now. */
export function setThreadAct(spark: SparkId, act: ChatAct): void {
  keep(spark, { act });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** What `spark`'s thread keeps, live; null, an untouched thread's. */
export function useThreadKept(spark: SparkId | null): ThreadKept {
  return useSyncExternalStore(subscribe, () => (spark === null ? UNTOUCHED : keptNow(spark)));
}

/** What `spark`'s Wake is doing, live. A view that draws nothing else of the thread hears no letter typed in it. */
export function useThreadAct(spark: SparkId | null): ChatAct {
  return useSyncExternalStore(subscribe, () => (spark === null ? UNTOUCHED : keptNow(spark)).act);
}

/** Tests: a fresh window's store. */
export function resetThreadKeepForTest(): void {
  publish(new Map());
}
