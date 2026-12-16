/**
 * How a card sets the words that must fit a line (CF, 2026-12-16; DESIGN.md §8 "A card"). A file's name with its
 * extension, a terminal's folder and a spark's name take one: each is set at its largest and down in quarter steps to its
 * smallest before it is ever cut, a file's in its middle, as Finder cuts one, so its extension stays. An agent's title
 * takes two at the most, about even. Words wrap by themselves, and the stylesheet clamps them. PURE but for
 * `faceMeasure`, the one 2D context it measures with (it never draws), and the small cache that keeps what it set: the
 * same card is drawn by the fan, the held layer and the carry.
 */

/** The width of `text` in px, set in the face's sans at `px`, weight `weight`, tracked `tracking` px. */
export type Measure = (text: string, px: number, weight: number, tracking: number) => number;

/** The one line a card is called by under the mark in its middle, a terminal's folder or a spark's name: 650 at 15, set
 * down by 0.25 to 11, tracked −0.3, 9 inside the card's sides. */
export const NAME = {
  max: 15,
  min: 11,
  step: 0.25,
  weight: 650,
  tracking: -0.3,
  room: 102,
} as const;

/** An agent's title: 650 at 13.4 on 14.6, tracked −0.25, at most two lines 9 inside the card's sides. */
export const TITLE = { px: 13.4, pitch: 14.6, weight: 650, tracking: -0.25, room: 102 } as const;

/** A file's name over its first lines: at 14, set down by 0.25 to 9, 12 inside the card's sides; the name 700 and its
 * extension 600. */
export const FILE_NAME = {
  max: 14,
  min: 9,
  step: 0.25,
  stem: 700,
  ext: 600,
  tracking: -0.2,
  room: 96,
} as const;

/** Where a picture lies on its card: 6.5 inside every side, its corners 3 (the stylesheet and `picture-shape.ts` draw it
 * there; a held card's lamp reads where it is, §5 "The lamp, live"). */
export const WINDOW = { left: 6.5, top: 6.5, width: 107, height: 155, corner: 3 } as const;

/** The longest name that is measured: past it none could fit at its smallest, so the rest is never read. */
const NAME_CAP = 120;

export interface FittedName {
  /** the size it is set at */
  readonly px: number;
  /** what it prints: the name, or the name cut with an ellipsis */
  readonly text: string;
}

export interface FittedFile {
  readonly px: number;
  /** the name up to its extension, whole or cut in its middle */
  readonly stem: string;
  /** "." and the extension, or "" for a name with none */
  readonly ext: string;
}

/** The first `n` UTF-16 units of `text`, never splitting a pair. PURE. */
export function headOf(text: string, n: number): string {
  if (text.length <= n) return text;
  const code = text.charCodeAt(n - 1);
  return text.slice(0, code >= 0xd800 && code <= 0xdbff ? n - 1 : n);
}

/** The longest head of `chars` (at least one) whose `shape` fits `room`. Binary: a head's width grows with it. */
function longestThatFits(
  chars: readonly string[],
  room: number,
  width: (text: string) => number,
  shape: (head: string) => string,
): string {
  let lo = 1;
  let hi = chars.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (width(shape(chars.slice(0, mid).join(""))) <= room) lo = mid;
    else hi = mid - 1;
  }
  return shape(chars.slice(0, lo).join(""));
}

/** Cut at the end: after a whole word where that keeps more than half the line, else where it runs out. */
function cutEnd(text: string, room: number, width: (text: string) => number): string {
  const cut = longestThatFits(Array.from(text), room, width, (head) => `${head.trimEnd()}…`);
  const word = cut.slice(0, -1).lastIndexOf(" ");
  if (word < 0 || text.startsWith(`${cut.slice(0, -1)} `)) return cut;
  const whole = `${cut.slice(0, word).replace(/[,;:·]$/u, "")}…`;
  return width(whole) > room / 2 ? whole : cut;
}

/** The largest size from `max` down to `min` at which `width` fits `room`, or `min`. */
function largestThatFits(
  line: { readonly max: number; readonly min: number; readonly step: number },
  room: number,
  width: (px: number) => number,
): number {
  let px = line.max;
  while (px > line.min && width(px) > room) px -= line.step;
  return px;
}

/** A name on its one line, cut at its end past its smallest size. With no measure (no 2D context, as in a test's DOM) it
 * stands whole at its largest, and the stylesheet's own clip holds it. PURE. */
export function fitName(name: string, measure: Measure | null): FittedName {
  const text = headOf(name, NAME_CAP);
  if (measure === null) return { px: NAME.max, text };
  const at = (px: number) => (t: string) => measure(t, px, NAME.weight, NAME.tracking);
  const px = largestThatFits(NAME, NAME.room, (size) => at(size)(text));
  if (text === name && at(px)(text) <= NAME.room) return { px, text };
  return { px, text: cutEnd(text, NAME.room, at(px)) };
}

/** A title on one line where it fits, else on two: broken where the two are nearest even, or, where no two lines hold it,
 * filled and then cut at its end. With no measure it stands whole, and the stylesheet's own clip holds it. PURE. */
export function fitTitle(title: string, measure: Measure | null): readonly string[] {
  const text = headOf(title, NAME_CAP);
  if (measure === null) return [text];
  const { room } = TITLE;
  const width = (t: string): number => measure(t, TITLE.px, TITLE.weight, TITLE.tracking);
  if (text === title && width(text) <= room) return [text];
  const words = text.split(" ");
  let even: { readonly lines: readonly string[]; readonly widest: number } | null = null;
  let filled = "";
  for (let at = 1; at <= words.length; at += 1) {
    const first = words.slice(0, at).join(" ");
    if (width(first) > room) break;
    filled = first;
    const second = words.slice(at).join(" ");
    const widest = Math.max(width(first), width(second));
    if (text === title && widest <= room && (even === null || widest < even.widest))
      even = { lines: [first, second], widest };
  }
  if (even !== null) return even.lines;
  // a word no line holds (a name run together, a script that writes no spaces) fills the line it starts on
  const next = words[filled === "" ? 0 : filled.split(" ").length] ?? "";
  if (width(next) > room) filled = longestThatFits(Array.from(text), room, width, (head) => head);
  const rest = text.slice(filled.length).trimStart();
  if (text === title && width(rest) <= room) return [filled.trimEnd(), rest];
  return [filled.trimEnd(), cutEnd(rest, room, width)];
}

/** What follows a name's last dot, when it reads as an extension: short, and one word. */
const EXTENSION = /^(.+?)(\.[^\s.]{1,10})$/u;

/** A file's name and its extension. PURE. */
export function splitName(name: string): { readonly stem: string; readonly ext: string } {
  const found = EXTENSION.exec(name);
  return found === null ? { stem: name, ext: "" } : { stem: found[1] ?? "", ext: found[2] ?? "" };
}

/** The last characters of a file's name that a cut keeps, before its extension. */
const TAIL = 3;

/** A file's name on its one line, its extension always whole. PURE. */
export function fitFile(name: string, measure: Measure | null): FittedFile {
  const { stem, ext } = splitName(name);
  if (measure === null) return { px: FILE_NAME.max, stem: headOf(stem, NAME_CAP), ext };
  const width = (text: string, px: number): number =>
    measure(text, px, FILE_NAME.stem, FILE_NAME.tracking) +
    (ext === "" ? 0 : measure(ext, px, FILE_NAME.ext, FILE_NAME.tracking));
  const whole = headOf(stem, NAME_CAP);
  const px = largestThatFits(FILE_NAME, FILE_NAME.room, (size) => width(whole, size));
  if (whole === stem && width(stem, px) <= FILE_NAME.room) return { px, stem, ext };
  const chars = Array.from(stem);
  const tail = chars.slice(-TAIL).join("");
  const head = chars.slice(0, Math.min(chars.length - TAIL, NAME_CAP));
  return {
    px,
    stem: longestThatFits(
      head,
      FILE_NAME.room,
      (text) => width(text, px),
      (kept) => `${kept.trimEnd()}…${tail}`,
    ),
    ext,
  };
}

/** The 2D context the face measures with, or null where the DOM has none (a test's DOM answers null or throws). */
function measuringContext(): CanvasRenderingContext2D | null {
  if (typeof document === "undefined") return null;
  try {
    const context = document.createElement("canvas").getContext("2d");
    return context != null && typeof context.measureText === "function" ? context : null;
  } catch {
    return null;
  }
}

let made: Measure | null | undefined;

/** The face's own measure: one 2D context, set in the face's sans (`--vf-font-sans`), made at first use. Null where
 * there is no 2D context (a test's DOM). */
export function faceMeasure(): Measure | null {
  if (made !== undefined) return made;
  const context = measuringContext();
  if (context === null) {
    made = null;
    return made;
  }
  const family =
    getComputedStyle(document.documentElement).getPropertyValue("--vf-font-sans").trim() ||
    "system-ui, sans-serif";
  made = (text, px, weight, tracking) => {
    context.font = `${weight} ${px}px ${family}`;
    context.letterSpacing = `${tracking}px`;
    return context.measureText(text).width;
  };
  return made;
}

/** What the face has set, by what it set: a name is measured once however many places draw it. */
function keeper<T>(make: (name: string) => T): (name: string) => T {
  const kept = new Map<string, T>();
  return (name) => {
    const had = kept.get(name);
    if (had !== undefined) return had;
    if (kept.size >= KEPT_MAX) kept.clear();
    const value = make(name);
    kept.set(name, value);
    return value;
  };
}
const KEPT_MAX = 256;

/** A terminal's folder or a spark's name as its card sets it, kept. */
export const nameOnCard = keeper((name) => fitName(name, faceMeasure()));

/** An agent's title as its card sets it, kept. */
export const titleOnCard = keeper((title) => fitTitle(title, faceMeasure()));

/** A file's name as its card sets it, kept. */
export const fileOnCard = keeper((name) => fitFile(name, faceMeasure()));
