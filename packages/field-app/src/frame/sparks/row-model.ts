import type { SparkStatus } from "@vibefield/design-kit/spark-face";
import type { ViewKeys } from "../views";

// THE SPARKS' ROW, PURE (SA-6, 2026-12-24; DESIGN.md §8 "The sparks' row", §10): how wide it is, where each thing in it
// sits, which pin a key names, and which star moves. Who stands in it and in what order is `rowSparks`
// (`chat/spark-pins.ts`). The row is laid from its right end, so what joins at its left moves nobody, and its width is a
// sum of what stands in it, never a measurement: the head's centre gives way to that number (`row-width.ts`).

/** In the head, or in the title bar of the terminals while they fill the window. */
export type SparksRowPlace = "head" | "bar";

/** px: a star, the gap between two, and what the glass keeps at each end (the bar has no glass). */
export const SPARKS_ROW: Readonly<
  Record<SparksRowPlace, { readonly star: number; readonly gap: number; readonly end: number }>
> = {
  head: { star: 30, gap: 8, end: 5 },
  bar: { star: 22, gap: 6, end: 0 },
};

/** How wide the row is with these in it, each by its own width; 0 with none. */
export function sparksRowWidth(widths: readonly number[], place: SparksRowPlace): number {
  if (widths.length === 0) return 0;
  const { gap, end } = SPARKS_ROW[place];
  return widths.reduce((sum, width) => sum + width, 0) + gap * (widths.length - 1) + 2 * end;
}

/** px: the widest the row may stand in the head of a window `windowWidth` px wide. All five of Godview's circles stand
 * beside it there: 124 of them to each side of the window's middle, their 8 clear of the row, and the 16 it stands in
 * from the window's edge (`godview-head.css`). Half of an odd width is rounded down, for the half pixel left over is the
 * circles', and five that lack it page. */
export function sparksRowMost(windowWidth: number): number {
  return Math.max(0, Math.floor(windowWidth / 2) - 148);
}

/** What the row says it takes of the head, which the head's centre gives up on both sides (`row-width.ts`): its width
 * there, in whole pixels, and never more than the window can spare. */
export function sparksRowSaid(widths: readonly number[], windowWidth: number): number {
  return Math.min(Math.ceil(sparksRowWidth(widths, "head")), sparksRowMost(windowWidth));
}

/** How far each one's right edge stands from the row's right end, in the order given. */
export function sparksRowSeats(
  widths: readonly number[],
  place: SparksRowPlace,
): readonly number[] {
  const { gap, end } = SPARKS_ROW[place];
  return widths.map((_, at) =>
    widths.slice(at + 1).reduce((seat, width) => seat + width + gap, end),
  );
}

/** The pins' digits, the five after the four views': the first pin answers to the first. */
export const PIN_DIGITS: readonly string[] = ["5", "6", "7", "8", "9"];

type PinKey = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey"> &
  Partial<Pick<KeyboardEvent, "code">>;

/** Which pin a key names, counted from 0, or null when it names none. Whether one stands there is the caller's to say.
 * Read as the views' keys are (`viewForKey`): the physical digit row first, then the digit of a key with no code. */
export function pinForKey(event: PinKey, keys: ViewKeys): number | null {
  const command =
    keys === "mac" ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  if (!command || event.altKey || event.shiftKey) return null;
  const pin = PIN_DIGITS.indexOf(/^Digit(\d)$/u.exec(event.code ?? "")?.[1] ?? event.key);
  return pin < 0 ? null : pin;
}

/** A pin's key, as it is printed ("⌘5", "Ctrl+5") and as `aria-keyshortcuts` spells it; null past the fifth. */
export function pinKeyOf(
  pin: number,
  keys: ViewKeys,
): { readonly label: string; readonly shortcut: string } | null {
  const digit = PIN_DIGITS[pin];
  if (digit === undefined) return null;
  return keys === "mac"
    ? { label: `⌘${digit}`, shortcut: `Meta+${digit}` }
    : { label: `Ctrl+${digit}`, shortcut: `Control+${digit}` };
}

/** The statuses a star moves through while its spark works (§2.10's table), in the row and in Chat's list alike. */
const AT_WORK: ReadonlySet<SparkStatus> = new Set([
  "thinking",
  "planning",
  "searching",
  "reviewing",
  "running",
  "focus",
]);

export function sparkWorks(status: SparkStatus): boolean {
  return AT_WORK.has(status);
}
