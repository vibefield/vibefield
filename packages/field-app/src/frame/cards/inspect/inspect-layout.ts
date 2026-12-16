import { CARD_H, CARD_W, type CardWindow } from "../cards-model";
import type { Point } from "../lamp/turn";
import { heldCentre } from "./held-fit";

/**
 * WHERE THE INSPECT STANDS (CF-D4 (a), 2026-12-16; DESIGN.md §8 "Picking one up"): a card picked up in the middle, a
 * callout for each of its marks down the left, its maker's word on its right, and what gives way where the window does
 * not hold them all. Window px, from the window's size and the callouts' measured heights. PURE.
 */

export const INSPECT = {
  /** the callouts: from the window's left, their width, the first one's top, and between two */
  left: 72,
  width: 300,
  first: 186,
  gap: 20,
  /** a tall stack begins higher, as high as this, and ends this far over the window's foot */
  highest: 60,
  foot: 70,
  /** in a window narrower than `under` */
  narrow: { under: 1080, left: 24, width: 240 },
  /** the card keeps this from the callouts */
  clear: 40,
  /** narrower than this the callouts leave their pictures, and than `alone` the card stands alone */
  pictures: 900,
  alone: 720,
  /** a picture's most height and its least: a stack that does not fit cuts its pictures down together, and past the
   * least leaves them; over each, the gap to the callout's name */
  picture: { most: 240, least: 72, gap: 10 },
  /** where a line ends: out from the callout's right side, and down from its top to its name's middle */
  anchor: { out: 14, down: 8.5 },
  /** the maker's word: from the card's side (nearer in a narrow window), clear of the window's right, the least width
   * it is said in, and the width under which it is set smaller */
  word: { off: 66, near: 40, edge: 24, least: 120, small: 200 },
  /** standing alone, its marks' names under the card */
  names: 16,
} as const;

/** A callout as it is drawn now: its whole height, and its picture's with the gap over it (0 with none). */
export interface CalloutSize {
  readonly height: number;
  readonly picture: number;
}

/** What each mark is told by: its picture and its line, its line alone, or, where the card stands alone, its name. */
export type InspectTells = "pictures" | "lines" | "names";

export interface InspectLayout {
  /** the card's middle and its scale */
  readonly card: { readonly middle: Point; readonly scale: number };
  readonly tells: InspectTells;
  readonly left: number;
  readonly width: number;
  /** the tallest a picture may stand */
  readonly picture: number;
  /** each callout's top, in the card's order of its faces */
  readonly tops: readonly number[];
  /** where each one's line ends */
  readonly ends: readonly Point[];
  /** the maker's word, centred on the card's middle; null where it has no room */
  readonly word: { readonly left: number; readonly width: number; readonly small: boolean } | null;
  /** standing alone: the top of the line of its marks' names */
  readonly names: number;
}

const sum = (values: readonly number[]): number =>
  values.reduce((total, value) => total + value, 0);

/** The tallest the pictures can be for the whole stack to fit, or null where its lines alone do not. */
function pictureRoom(win: CardWindow, sizes: readonly CalloutSize[]): number | null {
  const { gap, highest, foot, picture } = INSPECT;
  const lines = sum(sizes.map((size) => size.height - size.picture));
  const room = win.height - highest - foot - lines - gap * (sizes.length - 1);
  if (room < 0) return null;
  return Math.min(picture.most, Math.floor(room / sizes.length) - picture.gap);
}

/** The inspect laid out in `win` for a card whose callouts measure `sizes`, in the order of its faces. The last mark's
 * callout is the highest, so a line never crosses another. */
export function layInspect(win: CardWindow, sizes: readonly CalloutSize[]): InspectLayout {
  const { gap, first, highest, foot, narrow, clear, anchor, word, picture } = INSPECT;
  const centre = heldCentre(win);
  const middle = { x: centre.x + CARD_W / 2, y: centre.y + CARD_H / 2 };
  const half = (CARD_W / 2) * centre.s;
  const tight = win.width < narrow.under;
  const left = tight ? narrow.left : INSPECT.left;
  const width = tight ? narrow.width : INSPECT.width;
  const names = middle.y + (CARD_H / 2) * centre.s + INSPECT.names;

  const room = win.width < INSPECT.alone ? null : pictureRoom(win, sizes);
  if (room === null) {
    const card = { middle, scale: centre.s };
    return { card, tells: "names", left, width, picture: 0, tops: [], ends: [], word: null, names };
  }
  const tells = win.width >= INSPECT.pictures && room >= picture.least ? "pictures" : "lines";

  const x = Math.max(middle.x, left + width + clear + half);
  // a picture still to be taken away, or cut down, is counted at what it will be
  const heights = sizes.map((size) =>
    tells === "pictures"
      ? size.height - Math.max(0, size.picture - picture.gap - room)
      : size.height - size.picture,
  );
  const stack = sum(heights) + gap * (sizes.length - 1);
  let top = Math.max(highest, Math.min(first, win.height - foot - stack));
  const tops: number[] = [];
  for (let i = sizes.length - 1; i >= 0; i -= 1) {
    tops[i] = top;
    top += (heights[i] ?? 0) + gap;
  }
  const ends = tops.map((each) => ({ x: left + width + anchor.out, y: each + anchor.down }));

  const wordLeft = x + half + (tight ? word.near : word.off);
  const wordWidth = win.width - word.edge - wordLeft;
  return {
    card: { middle: { x, y: middle.y }, scale: centre.s },
    tells,
    left,
    width,
    picture: tells === "pictures" ? room : 0,
    tops,
    ends,
    word:
      wordWidth < word.least
        ? null
        : { left: wordLeft, width: wordWidth, small: wordWidth < word.small },
    names,
  };
}

/** The mark ↑ or ↓ lights next: down the callouts as they stand, the last mark's the highest, and round; with none lit,
 * the one at the end the key comes from. PURE. */
export function nextLit(count: number, lit: number, key: "ArrowUp" | "ArrowDown"): number {
  if (count <= 0) return -1;
  if (lit < 0) return key === "ArrowDown" ? count - 1 : 0;
  return (lit + (key === "ArrowDown" ? -1 : 1) + count) % count;
}
