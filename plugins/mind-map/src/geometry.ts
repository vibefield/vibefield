// The layouts' GEOMETRY — boxes, strokes and the grid they are filed in. Pure.
//
// A frame's words and strokes are filed in a uniform grid, so a placement tests only what is near it: a map of a
// thousand ideas meets a few words a test, never all of them. Every item is filed in the cells its box reaches grown by
// PAD: the clearances and the strokes' growth all lie within it, so a test reads only the cells its own box, or its own
// line, meets.

import { CLEAR, EM, type Extent } from "./law";

export type Pt = readonly [number, number];

/** A word's box (or a ring's reach round it), about its frame's origin. */
export interface Box extends Extent {
  readonly id: number;
  /** The grid's stamp: the query that read it last. */
  q?: number;
}

/** A stroke between two words: from `a` to `b`, reaching the idea `id`. */
export interface Tick {
  readonly id: number;
  readonly a: Pt;
  readonly b: Pt;
  q?: number;
}

/** A word in a frame: an idea and its centre. */
export interface Word {
  readonly id: number;
  readonly cx: number;
  readonly cy: number;
}

export const boxAt = (
  m: { readonly w: number; readonly h: number },
  cx: number,
  cy: number,
  id: number,
): Box => ({
  id,
  x0: cx - m.w / 2,
  y0: cy - m.h / 2,
  x1: cx + m.w / 2,
  y1: cy + m.h / 2,
});
export const shift = (b: Box, dx: number, dy: number): Box => ({
  id: b.id,
  x0: b.x0 + dx,
  y0: b.y0 + dy,
  x1: b.x1 + dx,
  y1: b.y1 + dy,
});
/** Do two boxes come nearer than the clearance? */
export const hits = (a: Extent, b: Extent): boolean =>
  a.x0 < b.x1 + CLEAR.x * EM &&
  b.x0 < a.x1 + CLEAR.x * EM &&
  a.y0 < b.y1 + CLEAR.y * EM &&
  b.y0 < a.y1 + CLEAR.y * EM;

/** Where the segment a–b runs inside box `o`, as [t0, t1] along it, or null (Liang–Barsky). */
export function span(a: Pt, b: Pt, o: Extent): [number, number] | null {
  let t0 = 0;
  let t1 = 1;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const ps = [-dx, dx, -dy, dy];
  const qs = [a[0] - o.x0, o.x1 - a[0], a[1] - o.y0, o.y1 - a[1]];
  for (let i = 0; i < 4; i += 1) {
    const pp = ps[i] as number;
    const q = qs[i] as number;
    if (Math.abs(pp) < 1e-9) {
      if (q < 0) return null;
      continue;
    }
    const t = q / pp;
    if (pp < 0) {
      if (t > t1) return null;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return null;
      if (t < t1) t1 = t;
    }
  }
  return [t0, t1];
}
/** Does the segment a–b cross box `o`? A stroke that would run through a word is no place for it. */
export const crosses = (a: Pt, b: Pt, o: Extent): boolean => span(a, b, o) !== null;
export const grow = (o: Box, m: number): Box => ({
  id: o.id,
  x0: o.x0 - m,
  y0: o.y0 - m,
  x1: o.x1 + m,
  y1: o.y1 + m,
});
/** Do segments a–b and c–d meet? */
export function meets(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const side = (p: Pt, q: Pt, r: Pt): number =>
    (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = side(c, d, a);
  const d2 = side(c, d, b);
  const d3 = side(a, b, c);
  const d4 = side(a, b, d);
  return d1 * d2 < 0 && d3 * d4 < 0;
}
/** Where a ray from a box's centre leaves it: the distance along `d`. */
export function exitOf(b: Extent, d: Pt): number {
  const hx = (b.x1 - b.x0) / 2;
  const hy = (b.y1 - b.y0) / 2;
  const tx = Math.abs(d[0]) > 1e-9 ? hx / Math.abs(d[0]) : Number.POSITIVE_INFINITY;
  const ty = Math.abs(d[1]) > 1e-9 ? hy / Math.abs(d[1]) : Number.POSITIVE_INFINITY;
  return Math.min(tx, ty);
}

const CELL = 3 * EM;
const PAD = 0.4 * EM;
const cellKey = (c: number, r: number): number => (c + 32768) * 65536 + (r + 32768);

/** A grid of what a frame holds: each cell its words and its strokes. */
export interface Space {
  readonly cells: Map<number, { readonly boxes: Box[]; readonly ticks: Tick[] }>;
  stamp: number;
}
export const space = (): Space => ({ cells: new Map(), stamp: 0 });

function cellsOf(
  sp: Space,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  fn: (cell: { readonly boxes: Box[]; readonly ticks: Tick[] }) => void,
): void {
  const c0 = Math.floor((x0 - PAD) / CELL);
  const c1 = Math.floor((x1 + PAD) / CELL);
  const r0 = Math.floor((y0 - PAD) / CELL);
  const r1 = Math.floor((y1 + PAD) / CELL);
  for (let c = c0; c <= c1; c += 1)
    for (let r = r0; r <= r1; r += 1) {
      const k = cellKey(c, r);
      let cell = sp.cells.get(k);
      if (cell === undefined) {
        cell = { boxes: [], ticks: [] };
        sp.cells.set(k, cell);
      }
      fn(cell);
    }
}

/** Each word filed in a cell the box meets, once; true as soon as `fn` answers true. */
export function nearBoxes(
  sp: Space,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  fn: (b: Box) => boolean,
): boolean {
  sp.stamp += 1;
  const q = sp.stamp;
  for (let c = Math.floor(x0 / CELL), c1 = Math.floor(x1 / CELL); c <= c1; c += 1)
    for (let r = Math.floor(y0 / CELL), r1 = Math.floor(y1 / CELL); r <= r1; r += 1) {
      const cell = sp.cells.get(cellKey(c, r));
      if (cell === undefined) continue;
      for (const it of cell.boxes) {
        if (it.q === q) continue;
        it.q = q;
        if (fn(it)) return true;
      }
    }
  return false;
}
/** Each stroke filed in a cell the box meets, once; true as soon as `fn` answers true. */
export function nearTicks(
  sp: Space,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  fn: (t: Tick) => boolean,
): boolean {
  sp.stamp += 1;
  const q = sp.stamp;
  for (let c = Math.floor(x0 / CELL), c1 = Math.floor(x1 / CELL); c <= c1; c += 1)
    for (let r = Math.floor(y0 / CELL), r1 = Math.floor(y1 / CELL); r <= r1; r += 1) {
      const cell = sp.cells.get(cellKey(c, r));
      if (cell === undefined) continue;
      for (const it of cell.ticks) {
        if (it.q === q) continue;
        it.q = q;
        if (fn(it)) return true;
      }
    }
  return false;
}

/** The cells the segment a–b passes through (the grid walked along it), in order; true as soon as `fn` answers true. */
function walk(
  sp: Space,
  a: Pt,
  b: Pt,
  fn: (cell: { readonly boxes: Box[]; readonly ticks: Tick[] }) => boolean,
): boolean {
  let cx = Math.floor(a[0] / CELL);
  let cy = Math.floor(a[1] / CELL);
  const ex = Math.floor(b[0] / CELL);
  const ey = Math.floor(b[1] / CELL);
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const sx = dx > 0 ? 1 : -1;
  const sy = dy > 0 ? 1 : -1;
  const tdx = dx !== 0 ? CELL / Math.abs(dx) : Number.POSITIVE_INFINITY;
  const tdy = dy !== 0 ? CELL / Math.abs(dy) : Number.POSITIVE_INFINITY;
  let tx =
    dx !== 0
      ? (sx > 0 ? (cx + 1) * CELL - a[0] : a[0] - cx * CELL) / Math.abs(dx)
      : Number.POSITIVE_INFINITY;
  let ty =
    dy !== 0
      ? (sy > 0 ? (cy + 1) * CELL - a[1] : a[1] - cy * CELL) / Math.abs(dy)
      : Number.POSITIVE_INFINITY;
  for (let guard = 0; guard < 100_000; guard += 1) {
    const cell = sp.cells.get(cellKey(cx, cy));
    if (cell !== undefined && fn(cell)) return true;
    if (cx === ex && cy === ey) break;
    if (tx < ty) {
      tx += tdx;
      cx += sx;
    } else {
      ty += tdy;
      cy += sy;
    }
  }
  return false;
}
/** Each word filed in a cell the segment a–b passes through, once. */
export function alongBoxes(sp: Space, a: Pt, b: Pt, fn: (o: Box) => boolean): boolean {
  sp.stamp += 1;
  const q = sp.stamp;
  return walk(sp, a, b, (cell) => {
    for (const it of cell.boxes) {
      if (it.q === q) continue;
      it.q = q;
      if (fn(it)) return true;
    }
    return false;
  });
}
/** Each stroke filed in a cell the segment a–b passes through, once. */
export function alongTicks(sp: Space, a: Pt, b: Pt, fn: (t: Tick) => boolean): boolean {
  sp.stamp += 1;
  const q = sp.stamp;
  return walk(sp, a, b, (cell) => {
    for (const it of cell.ticks) {
      if (it.q === q) continue;
      it.q = q;
      if (fn(it)) return true;
    }
    return false;
  });
}

/** A frame (a column, a subtree): its words, their boxes and its strokes, indexed, and the box round them all. */
export interface Frame {
  readonly words: Word[];
  readonly boxes: Box[];
  readonly ticks: Tick[];
  /** The idea a stroke to this frame reaches. */
  readonly anchor: number;
  readonly space: Space;
  readonly bbox: Extent;
  /** The word a moving block met last (tested first at its next step). */
  lastMet?: Box;
}

const tickExtent = (t: Tick): [number, number, number, number] => [
  Math.min(t.a[0], t.b[0]),
  Math.min(t.a[1], t.b[1]),
  Math.max(t.a[0], t.b[0]),
  Math.max(t.a[1], t.b[1]),
];

/** A word's box added to a frame (`push`: to its list too), filed and counted in its box. */
export function addBox(out: Frame, b: Box, push: boolean): void {
  if (push) out.boxes.push(b);
  b.q = 0;
  cellsOf(out.space, b.x0, b.y0, b.x1, b.y1, (cell) => cell.boxes.push(b));
  const o = out.bbox;
  o.x0 = Math.min(o.x0, b.x0);
  o.y0 = Math.min(o.y0, b.y0);
  o.x1 = Math.max(o.x1, b.x1);
  o.y1 = Math.max(o.y1, b.y1);
}
/** A stroke added to a frame, filed and counted in its box. */
export function addTick(out: Frame, t: Tick, push: boolean): void {
  if (push) out.ticks.push(t);
  t.q = 0;
  const [x0, y0, x1, y1] = tickExtent(t);
  cellsOf(out.space, x0, y0, x1, y1, (cell) => cell.ticks.push(t));
  const o = out.bbox;
  o.x0 = Math.min(o.x0, x0);
  o.y0 = Math.min(o.y0, y0);
  o.x1 = Math.max(o.x1, x1);
  o.y1 = Math.max(o.y1, y1);
}
/** A frame of these words, boxes and strokes, indexed. */
export function frameOf(words: Word[], boxes: Box[], ticks: Tick[], anchor: number): Frame {
  const out: Frame = {
    words,
    boxes,
    ticks,
    anchor,
    space: space(),
    bbox: {
      x0: Number.POSITIVE_INFINITY,
      y0: Number.POSITIVE_INFINITY,
      x1: Number.NEGATIVE_INFINITY,
      y1: Number.NEGATIVE_INFINITY,
    },
  };
  for (const b of boxes) addBox(out, b, false);
  for (const t of ticks) addTick(out, t, false);
  return out;
}
