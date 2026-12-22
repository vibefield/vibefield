import { useEffect, useRef, useState } from "react";

/** What a card has read of its run. It stands while the card reads again, and when a later read fails. */
export interface Read<T> {
  readonly answer?: T;
  readonly failed?: boolean;
}

interface Held<T> extends Read<T> {
  /** the last read: what the row said as it began, and when that was */
  readonly last?: { readonly of: unknown; readonly at: number; readonly done: boolean };
}

/** Reads as the card opens, and again when `of` moves: one read at a time, never sooner than `restMs` after the last began. */
export function useRead<T>(read: () => Promise<T>, of: unknown, restMs: number): Read<T> {
  const [held, setHeld] = useState<Held<T>>({});
  const reads = useRef(read);
  reads.current = read;
  const { last } = held;
  const due = last === undefined ? 0 : last.done && last.of !== of ? last.at + restMs : undefined;
  useEffect(() => {
    if (due === undefined) return;
    const timer = setTimeout(
      () => {
        const at = Date.now();
        setHeld((now) => ({ ...now, last: { of, at, done: false } }));
        reads.current().then(
          (answer) => setHeld({ answer, last: { of, at, done: true } }),
          () => setHeld((now) => ({ ...now, failed: true, last: { of, at, done: true } })),
        );
      },
      Math.max(0, due - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [due, of]);
  return held;
}
