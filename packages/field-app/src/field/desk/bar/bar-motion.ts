import { useSyncExternalStore } from "react";

// THE BAR'S MOTION (DK-11; DESIGN.md §8 "The selection bar" — Motion, R8; "More, and a choice's menu" — Motion; §6 M6). Its numbers,
// one table: away for a gesture and while a note is written — out in 90 ms, back 200 ms after it ends, in over 180 ms (ICE's, as
// built); deselected, out over 120 ms ease-out. The small menu comes from its button in 220 ms on the island curve, from 0.94 and clear,
// and goes in 120 ms (OM-D6, 2026-12-16; the bar grew into its menu over 600 ms until then).
// REDUCED MOTION (M6, R8) HALVES EVERY DURATION AND FADES ONLY: the menu fades in at its size.
//
// IN HAND (DK-12; §8 "Tools in hand"; R13, M1): the same element TRAVELS into the hand — the anchor's `travelMs` (560, I20)
// on the island curve — its contents swapping by a 120 ms cross-fade over the travel's last 120 ms, so it arrives as the
// tools in hand; back the same way when the hand is gone. Reduced motion: no travel — out over half the cross-fade, the
// new place and contents, in over the other half (a fade only); the dots do not pop.

export interface BarMotion {
  /** Out for a gesture or a note being written. */
  readonly awayMs: number;
  /** Back this long after the gesture ends… */
  readonly backMs: number;
  /** …fading in over this. */
  readonly inMs: number;
  /** Deselected: out over this, ease-out. */
  readonly outMs: number;
  /** The small menu comes in this. */
  readonly menuMs: number;
  /** …and goes in this. */
  readonly contentOutMs: number;
  /** The menu GROWS from its button (false: it fades in at its size, M6). */
  readonly grows: boolean;
  /** In hand: the contents' cross-fade at the travel's end — or, reduced, the fade out and in again around the jump. */
  readonly swapMs: number;
  /** The bar TRAVELS between the selection and the hand (false: it fades, M6). */
  readonly travels: boolean;
}

/** The travel into the hand when the anchor carries none (the layer's `hold.travelMs` — DESK_HOLD's 560). */
export const TRAVEL_MS = 560;

/**
 * How long the travel's transitions stay declared past its length: the browser starts a transition on the frame after the
 * style changed, so one taken off at its nominal end by the timer is CANCELLED a frame or two short — its last frames
 * snapped (DK-12's recorder: the width's 120 ms cut to 101). One beat more lets it end on its own frame.
 */
export const TRAVEL_GRACE_MS = 100;

export const BAR_MOTION: BarMotion = {
  awayMs: 90,
  backMs: 200,
  inMs: 180,
  outMs: 120,
  menuMs: 220,
  contentOutMs: 120,
  grows: true,
  swapMs: 120,
  travels: true,
};

/** The bar's motion — under reduced motion every duration halved, fades only (R8, M6). */
export function barMotion(reduced: boolean): BarMotion {
  if (!reduced) return BAR_MOTION;
  const half = (ms: number): number => ms / 2;
  return {
    awayMs: half(BAR_MOTION.awayMs),
    backMs: half(BAR_MOTION.backMs),
    inMs: half(BAR_MOTION.inMs),
    outMs: half(BAR_MOTION.outMs),
    menuMs: half(BAR_MOTION.menuMs),
    contentOutMs: half(BAR_MOTION.contentOutMs),
    grows: false,
    swapMs: half(BAR_MOTION.swapMs),
    travels: false,
  };
}

/** The travel's transform transition (M1): its length the anchor's, on the island curve. */
export const travelTransition = (travelMs: number): string =>
  `transform ${travelMs}ms var(--vf-ease-island)`;

/** When the cross-fade starts in a travel: its last `swapMs`, so the bar arrives as the tools in hand. */
export const swapAt = (m: BarMotion, travelMs: number): number => Math.max(0, travelMs - m.swapMs);

/** The bar's opacity transition: away for a gesture, in again, or out on a deselect (its visibility after). */
export function shownTransition(m: BarMotion, phase: "away" | "in" | "out"): string {
  if (phase === "away") return `opacity ${m.awayMs}ms ease-out, visibility 0s linear ${m.awayMs}ms`;
  if (phase === "in") return `opacity ${m.inMs}ms ease-out`;
  return `opacity ${m.outMs}ms ease-out, visibility 0s linear ${m.outMs}ms`;
}

const REDUCED = "(prefers-reduced-motion: reduce)";

const subscribeReduced = (fn: () => void): (() => void) => {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
  const query = window.matchMedia(REDUCED);
  query.addEventListener("change", fn);
  return () => query.removeEventListener("change", fn);
};

const readReduced = (): boolean =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia(REDUCED).matches;

/** Whether the person asked for reduced motion — followed live. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReduced, readReduced, () => false);
}
