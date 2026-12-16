import type { ActChoiceTries } from "@vibecook/ice";
import { type FocusEvent, type PointerEvent, useCallback, useEffect, useRef } from "react";

// POINT AT A SETTING AND THE OBJECT SHOWS IT (OM-D6, 2026-12-16; DESIGN.md §8 "An act that is a choice"; ICE I67, I68). A pointer that
// rests on a setting, or the keyboard's focus on one, asks the controller to try it on the object; leaving asks for nothing. The first
// waits a beat, so a pointer crossing the bar on its way elsewhere changes nothing; while one is on, the next is shown at once. A
// touch tries nothing: it has no pointing apart from the press.

/** How long the pointer rests on a setting before the first is tried, ms. */
export const TRY_REST_MS = 120;

export interface TryHandlers {
  readonly onPointerEnter?: (event: PointerEvent) => void;
  readonly onPointerLeave?: () => void;
  readonly onFocus?: (event: FocusEvent) => void;
  readonly onBlur?: () => void;
}

const NOTHING: TryHandlers = {};

export interface TryDoor {
  /** A setting's handlers: `tries` is what it would make of the object; none for the one it is on, or one that says nothing. */
  on(tries: ActChoiceTries | undefined, current: boolean): TryHandlers;
  /** Nothing is tried: the setting was taken, the menu folded, the bar went. */
  off(): void;
}

export function useTry(onTry: ((tries: ActChoiceTries | null) => void) | undefined): TryDoor {
  const door = useRef(onTry);
  door.current = onTry;
  const rest = useRef<ReturnType<typeof setTimeout> | null>(null);
  const trying = useRef(false);
  const off = useCallback((): void => {
    if (rest.current !== null) clearTimeout(rest.current);
    rest.current = null;
    if (!trying.current) return;
    trying.current = false;
    door.current?.(null);
  }, []);
  useEffect(() => off, [off]);
  const start = useCallback((tries: ActChoiceTries, wait: boolean): void => {
    if (rest.current !== null) clearTimeout(rest.current);
    const go = (): void => {
      rest.current = null;
      trying.current = true;
      door.current?.(tries);
    };
    if (wait && !trying.current) rest.current = setTimeout(go, TRY_REST_MS);
    else go();
  }, []);
  const on = useCallback(
    (tries: ActChoiceTries | undefined, current: boolean): TryHandlers => {
      if (door.current === undefined) return NOTHING;
      // the one it is on, or one that says nothing of the object, takes off whatever is tried
      const begin = (wait: boolean): void => {
        if (tries === undefined || current) off();
        else start(tries, wait);
      };
      return {
        onPointerEnter: (event) => {
          if (event.pointerType !== "touch") begin(true);
        },
        onPointerLeave: off,
        onFocus: (event) => {
          if (event.currentTarget.matches(":focus-visible")) begin(false);
        },
        onBlur: off,
      };
    },
    [off, start],
  );
  return { on, off };
}
