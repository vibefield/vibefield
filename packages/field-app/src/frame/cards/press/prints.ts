import { useEffect, useRef, useSyncExternalStore } from "react";
import { createPress, type Press, type PrintSpec, pressKey, printedOf } from "./press";

/**
 * THE HAND'S PRINTS (CF, 2026-12-16; DESIGN.md §5 "The stock is printed, once — the press"): one print a key (a stock's
 * front or the back, its size, its light), however many cards wear it. It is made the first time one asks, kept while one
 * wears it, and let go when none does, its image's address revoked; the last few let go are kept, so a card put back and
 * picked up, or a theme turned twice, finds its print.
 */

/** How many prints nobody wears are kept. */
const SPARE = 4;

interface Print {
  /** the image's address, once it is printed */
  url: string | null;
  /** the press has it */
  printing: boolean;
  wearers: number;
}

export interface Prints {
  /** The address of a print there is now, or null. */
  urlOf(key: string): string | null;
  /** Ask for a print and wear it, until what this answers is called. */
  ask(spec: PrintSpec): () => void;
  /** Wear a print there is already, until what this answers is called. */
  wear(key: string): () => void;
  /** Hear that a print has come. */
  listen(heard: () => void): () => void;
}

export function createPrints(
  press: Press,
  revoke: (url: string) => void = (url) => URL.revokeObjectURL(url),
): Prints {
  // the prints nobody wears stand last let go last
  const prints = new Map<string, Print>();
  const listeners = new Set<() => void>();

  // once whatever changed has settled: one card may let a print go as another takes it up
  let trimming = false;
  function trimSoon(): void {
    if (trimming) return;
    trimming = true;
    queueMicrotask(() => {
      trimming = false;
      trim();
    });
  }

  function trim(): void {
    const spare = [...prints].filter(([, print]) => print.wearers === 0 && !print.printing);
    for (const [index, [key, print]] of spare.entries()) {
      // one the press could not make is not kept: the next card that asks, asks it again
      if (print.url !== null && index >= spare.length - SPARE) continue;
      prints.delete(key);
      if (print.url !== null) revoke(print.url);
    }
  }

  function wear(key: string): () => void {
    const print = prints.get(key);
    if (print === undefined) return () => {};
    print.wearers += 1;
    return () => {
      print.wearers -= 1;
      if (print.wearers > 0) return;
      prints.delete(key);
      prints.set(key, print);
      trimSoon();
    };
  }

  return {
    urlOf: (key) => prints.get(key)?.url ?? null,
    wear,
    ask(spec) {
      const key = pressKey(spec);
      const print = prints.get(key) ?? { url: null, printing: false, wearers: 0 };
      prints.set(key, print);
      if (print.url === null && !print.printing) {
        print.printing = true;
        void press.print(spec).then((url) => {
          print.url = url;
          print.printing = false;
          trimSoon();
          for (const heard of listeners) heard();
        });
      }
      return wear(key);
    },
    listen(heard) {
      listeners.add(heard);
      return () => listeners.delete(heard);
    },
  };
}

const HAND = createPrints(createPress());

/**
 * The address of `spec`'s print, for whoever wears it, or null until there is one. While it is being made, what was worn
 * for another light, density or size of the same thing stands on, else `meanwhile` if that is there: a change of theme
 * never shows the flat stock between two prints.
 */
export function usePrint(
  spec: PrintSpec | null,
  meanwhile: PrintSpec | null = null,
  prints: Prints = HAND,
): string | null {
  const worn = useRef<{ readonly key: string; readonly what: string } | null>(null);
  const asked = spec === null ? null : pressKey(spec);
  const what = spec === null ? null : printedOf(spec);
  const read = (): string | null => {
    const last = worn.current !== null && worn.current.what === what ? worn.current.key : null;
    const other = meanwhile === null ? null : pressKey(meanwhile);
    return [asked, last, other].find((key) => key !== null && prints.urlOf(key) !== null) ?? null;
  };
  const key = useSyncExternalStore(prints.listen, read, () => null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the key is the spec
  useEffect(() => (spec === null ? undefined : prints.ask(spec)), [asked, prints]);
  useEffect(() => {
    worn.current = key === null || what === null ? null : { key, what };
    return key === null ? undefined : prints.wear(key);
  }, [key, what, prints]);
  return key === null ? null : prints.urlOf(key);
}
