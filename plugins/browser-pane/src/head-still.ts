// THE COMMITTED HEADS (PT-1 ruling 8) — the head rasters a pane draws where no host lends its head service: a still on
// Node (the playground's Dawn still lends the desk's text raster alone, and Node has no Canvas 2D of the platform's).
// Made ONCE by `scripts/make-head-still.ts` — the very `drawHead` the product's service runs, on a Node canvas — and
// committed as run-length runs (head-still.gen.ts): the engraving's alpha, the print's colour. Each is keyed exactly as
// the record keys a head (head.ts `headKey`), so a pane draws a committed raster only when it says what that raster says
// — a still's pane does; a head nothing committed says nothing, and its glass is drawn clear (never another's words).
//
// What is committed is the still's: the default pane (a laptop's) and a phone's with no address yet (PK-3), the default
// pane on a file's address, and on a live page — each at the still's band (zoom 1 × dpr 2: 2 texels a world unit).
//
// WO-5 (2026-11-27) — and the COVERED pane's (the playground's `covered` state): its head, whose capsule says nothing, and
// its film's readout (notice.ts `readoutKey`), committed as runs of its colour (`STILL_NOTICES`), the words' light over
// black, drawn by the product's own `drawReadout` on the same Node canvas.
//
// BP-S5a (2026-11-27) — and the default pane with no address yet wearing a browser profile's badge, its name's masks with it.

import { STILL_HEADS, STILL_NOTICES } from "./head-still.gen";
import type { BadgePlace } from "./law";
import type { HeadBitmap } from "./layout";
import type { NoticeBitmap } from "./notice";

/** One committed head: its key, its size and split, its two halves as base64 runs. */
export interface StillHead {
  readonly key: string;
  readonly width: number;
  readonly height: number;
  readonly h: number;
  readonly at: number;
  /** The engraving's rows [0, h): runs of (count 1…255, alpha). */
  readonly engraving: string;
  /** The print's rows [at, height): runs of (count 1…255, r, g, b, a) — premultiplied. */
  readonly print: string;
  /** BP-S5a — a head that wears a badge: the engraving rows' colour (its name's masks, head-canvas.ts `badgeMasks`) as runs of
   * (count 1…255, r, g, b), and where it lies. */
  readonly masks?: string;
  readonly badge?: BadgePlace;
}

const bytesOf = (base64: string): Uint8Array => {
  const s = atob(base64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
};

/** A committed head unpacked into the bitmap the pass lays (premultiplied RGBA, rows top-down). */
export function unpackHead(still: StillHead): HeadBitmap {
  const { width, height, h, at } = still;
  const bytes = new Uint8Array(width * height * 4);
  const eng = bytesOf(still.engraving);
  let px = 0;
  for (let i = 0; i + 1 < eng.length && px < width * h; i += 2) {
    const n = eng[i] as number;
    const a = eng[i + 1] as number;
    for (let k = 0; k < n && px < width * h; k++, px++) {
      const o = px * 4;
      bytes[o] = a;
      bytes[o + 1] = a;
      bytes[o + 2] = a;
      bytes[o + 3] = a;
    }
  }
  const pr = bytesOf(still.print);
  px = at * width;
  for (let i = 0; i + 4 < pr.length && px < width * height; i += 5) {
    const n = pr[i] as number;
    for (let k = 0; k < n && px < width * height; k++, px++) {
      const o = px * 4;
      bytes[o] = pr[i + 1] as number;
      bytes[o + 1] = pr[i + 2] as number;
      bytes[o + 2] = pr[i + 3] as number;
      bytes[o + 3] = pr[i + 4] as number;
    }
  }
  if (still.masks === undefined || still.badge === undefined)
    return { bytes, width, height, h, at };
  // BP-S5a: a badge's masks over the engraving's colour
  const ms = bytesOf(still.masks);
  px = 0;
  for (let i = 0; i + 3 < ms.length && px < width * h; i += 4) {
    const n = ms[i] as number;
    for (let k = 0; k < n && px < width * h; k++, px++) {
      const o = px * 4;
      bytes[o] = ms[i + 1] as number;
      bytes[o + 1] = ms[i + 2] as number;
      bytes[o + 2] = ms[i + 3] as number;
    }
  }
  return { bytes, width, height, h, at, badge: still.badge };
}

/** Run-length runs of a channel's values (count 1…255, value…), `stride` bytes a value — the maker's packing. */
export function packRuns(
  bytes: Uint8Array,
  from: number,
  to: number,
  channels: readonly number[],
): Uint8Array {
  const out: number[] = [];
  let run = 0;
  let prev: number[] = [];
  const flush = () => {
    if (run > 0) out.push(run, ...prev);
  };
  for (let px = from; px < to; px++) {
    const v = channels.map((c) => bytes[px * 4 + c] as number);
    if (run > 0 && run < 255 && v.every((x, i) => x === prev[i])) run++;
    else {
      flush();
      prev = v;
      run = 1;
    }
  }
  flush();
  return Uint8Array.from(out);
}

const cache = new Map<string, HeadBitmap>();

/** The committed head a key names, unpacked once — or undefined: nothing committed says it. */
export function stillHead(key: string): HeadBitmap | undefined {
  const had = cache.get(key);
  if (had !== undefined) return had;
  const still = STILL_HEADS.find((s) => s.key === key);
  if (still === undefined) return undefined;
  const bitmap = unpackHead(still);
  cache.set(key, bitmap);
  return bitmap;
}

/** The split a committed head's key names, without unpacking it (the record's `ink`). */
export function stillSplit(
  key: string,
): { readonly height: number; readonly h: number; readonly at: number } | undefined {
  const still = STILL_HEADS.find((s) => s.key === key);
  return still === undefined ? undefined : { height: still.height, h: still.h, at: still.at };
}

/** WO-5 (2026-11-27) — one committed readout: its key, its size, the block of the page it covers, its colour as base64
 * runs of (count 1…255, r, g, b), opaque (the words' light over black). */
export interface StillNotice {
  readonly key: string;
  readonly width: number;
  readonly height: number;
  readonly block: readonly [number, number, number, number];
  readonly runs: string;
}

/** A committed readout unpacked into the bitmap the pass lays (opaque sRGB rgba8, rows from the top). */
export function unpackNotice(still: StillNotice): NoticeBitmap {
  const { width, height } = still;
  const bytes = new Uint8Array(width * height * 4);
  const runs = bytesOf(still.runs);
  let px = 0;
  for (let i = 0; i + 3 < runs.length && px < width * height; i += 4) {
    const n = runs[i] as number;
    for (let k = 0; k < n && px < width * height; k++, px++) {
      const o = px * 4;
      bytes[o] = runs[i + 1] as number;
      bytes[o + 1] = runs[i + 2] as number;
      bytes[o + 2] = runs[i + 3] as number;
      bytes[o + 3] = 255;
    }
  }
  return { bytes, width, height, block: still.block };
}

const notices = new Map<string, NoticeBitmap>();

/** The committed readout a key names, unpacked once — or undefined: nothing committed says it. */
export function stillNotice(key: string): NoticeBitmap | undefined {
  const had = notices.get(key);
  if (had !== undefined) return had;
  const still = STILL_NOTICES.find((s) => s.key === key);
  if (still === undefined) return undefined;
  const bitmap = unpackNotice(still);
  notices.set(key, bitmap);
  return bitmap;
}

/** BP-S5a — where the committed head a key names laid its badge, or undefined: none committed, or it wears none. */
export function stillBadge(key: string): BadgePlace | undefined {
  return STILL_HEADS.find((s) => s.key === key)?.badge;
}
