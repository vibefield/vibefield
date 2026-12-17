// THE SHEET'S OWN STROKES — what the pen draws between and round the words, as parts (record.ts): a web's tick or line
// from a word to the next, a tree's curve in pieces, a keeper's ring. Pure. Each is a hand's stroke: a tick's ends a
// little off its line with a slight bow, a ring a wobbling loop that overlaps where it closes, a curve thinning from
// the idea it leaves to the one it reaches. Its hand comes from the idea it reaches, so it is the same stroke each
// time it is drawn. A stroke knows its moment: the pen pulls it through from its start over its time.

import { hashHand, type RGB } from "@vibefield/plugin-sdk/desk";
import type { Pt, Tick } from "./geometry";
import { EM, LINE, RING, strokeMs, TICK, TREE } from "./law";
import type { Curve, Measured } from "./measure";
import { BEFORE, INK, PART, putPart } from "./record";

/** When a stroke is drawn: its start, ms from its map's epoch (`BEFORE`: on the paper already), and how long it takes. */
export interface StrokeMoment {
  readonly start: number;
  readonly dur: number;
}
export const DRAWN: StrokeMoment = { start: BEFORE, dur: 0 };

/** A stroke's colour: the sheet's own pen, or a colour of its own. */
export type StrokeInk = RGB | undefined;
const inkOf = (c: StrokeInk): number[] =>
  c === undefined ? [0, 0, 0, INK.own] : [c[0], c[1], c[2], INK.colour];

const hashOf = (id: number, salt: number): readonly [number, number, number, number] =>
  hashHand((Math.imul(id, 131) + salt) | 0, 77);

/** A curve's length along its points. */
export function lengthOf(pts: readonly Pt[]): number {
  let n = 0;
  for (let i = 1; i < pts.length; i += 1) {
    const p = pts[i - 1] as Pt;
    const q = pts[i] as Pt;
    n += Math.hypot(q[0] - p[0], q[1] - p[1]);
  }
  return n;
}

/** How long the pen takes over a tick or a line, ms. */
export const tickMs = (t: Tick): number =>
  strokeMs(Math.hypot(t.b[0] - t.a[0], t.b[1] - t.a[1]) / EM);
/** …over a curve, and over a ring round words `m`. */
export const curveMs = (c: Curve): number => strokeMs(lengthOf(c.pts) / EM);
export const ringMs = (m: Measured): number => strokeMs((Math.PI * (m.w + m.h)) / EM);

/** A tick's part (a line's, when the web is joined by lines) at part `i` of `out`. */
export function putTick(
  out: Float32Array,
  i: number,
  t: Tick,
  line: boolean,
  ink: StrokeInk,
  at: StrokeMoment,
): void {
  const r = hashOf(t.id, 3);
  const len = Math.hypot(t.b[0] - t.a[0], t.b[1] - t.a[1]);
  const hw = (line ? LINE.hw : TICK.hw) * EM;
  // a hand's stroke: its ends a little off the line, a slight bow, a little shorter or longer
  const j = (r[0] - 0.5) * (line ? 0.06 : 0.18);
  const ca = Math.cos(j);
  const sa = Math.sin(j);
  const mx = (t.a[0] + t.b[0]) / 2;
  const my = (t.a[1] + t.b[1]) / 2;
  const s = 1 + (r[1] - 0.5) * (line ? 0.04 : 0.16);
  const turn = (x: number, y: number): [number, number] => {
    const dx = (x - mx) * s;
    const dy = (y - my) * s;
    return [mx + ca * dx - sa * dy, my + sa * dx + ca * dy];
  };
  const a = turn(t.a[0], t.a[1]);
  const b = turn(t.b[0], t.b[1]);
  const bow = (r[2] - 0.5) * 2 * TICK.bow * Math.min(len, 3 * EM);
  putPart(
    out,
    i,
    PART.tick,
    [a[0], a[1], b[0], b[1]],
    [hw, bow, TICK.press, 0],
    inkOf(ink),
    [],
    at.start,
    at.dur,
  );
}

/** A keeper's ring: its middle, its two radii, its half width, its tilt and where the pen sets off (radians). */
export interface Ring {
  readonly c: Pt;
  readonly rx: number;
  readonly ry: number;
  readonly hw: number;
  readonly tilt: number;
  readonly from: number;
}

/** The ring round the words `m` of the idea `id`, centred at `c`. */
export function ringOf(id: number, m: Measured, c: Pt): Ring {
  const r = hashOf(id, 11);
  const k = m.k;
  // the words' own height: from a little under the first line's top to the last line's foot
  const y0 = c[1] - m.h / 2 + 0.02 * EM * k;
  const y1 = c[1] + m.h / 2 - 0.04 * EM * k;
  return {
    c: [c[0], (y0 + y1) / 2],
    rx: m.w / 2 + RING.padX * EM * k,
    ry: (y1 - y0) / 2 + RING.padY * EM * k,
    hw: RING.hw * EM * Math.min(1.6, Math.max(1, k * 0.8)),
    tilt: (r[0] - 0.5) * 0.14,
    from: -2.35 + (r[1] - 0.5) * 0.8,
  };
}

/** A ring's part round an idea's words `m` centred at `c`. */
export function putRing(
  out: Float32Array,
  i: number,
  id: number,
  m: Measured,
  c: Pt,
  ink: StrokeInk,
  at: StrokeMoment,
): void {
  const ring = ringOf(id, m, c);
  putPart(
    out,
    i,
    PART.ring,
    [ring.c[0], ring.c[1], ring.rx, ring.ry],
    [ring.hw, ring.tilt, ring.from, RING.press],
    inkOf(ink),
    [],
    at.start,
    at.dur,
  );
}

/** How many points a ring's line is drawn through where no shader draws it. */
const RING_POINTS = 40;

/** A ring as the line the pen draws, from where it sets off round past where it began: sheet.wgsl's `map_ring`. */
export function ringLine({ c, rx, ry, tilt, from }: Ring): Pt[] {
  const total = Math.PI * 2 + 0.6;
  const cs = Math.cos(tilt);
  const sn = Math.sin(tilt);
  return Array.from({ length: RING_POINTS + 1 }, (_, i): Pt => {
    const w = i / RING_POINTS;
    const th = w * total;
    const s = 1 + 0.045 * Math.sin(1.6 * th + 3 * from) + 0.085 * w;
    const x = Math.cos(from + th) * s * rx;
    const y = Math.sin(from + th) * s * ry;
    return [c[0] + cs * x - sn * y, c[1] + sn * x + cs * y];
  });
}

/** A curve's own end: no piece of it lies past there, and the piece is whole. */
const WHOLE_END = 1_000;

/** A piece of a curve no longer than this, so its quad stays close about it. */
const PIECE_MOST = 2.5 * EM;

/** A curve's half width where it leaves its idea and where it reaches the next, sheet units. */
export function curveEnds(c: Curve): readonly [number, number] {
  const at = (level: number): number => TREE.hw[Math.min(TREE.hw.length - 1, level)] as number;
  return [at(c.level) * EM, at(c.level + 1) * EM * 0.85];
}

/** How many parts a curve takes. */
export function curvePieces(c: Curve): number {
  let n = 0;
  for (let i = 1; i < c.pts.length; i += 1) {
    const a = c.pts[i - 1] as Pt;
    const b = c.pts[i] as Pt;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-6) continue;
    n += Math.max(1, Math.ceil(len / PIECE_MOST));
  }
  return n;
}

/**
 * A tree's curve as parts from part `i` of `out`: a piece a part, each knowing its widths and where it lies along the
 * whole, so the pen draws the curve end to end. It thins from the idea it leaves to the one it reaches. Two pieces that
 * meet are cut along one line, the way the curve runs there, so no pixel is drawn by both: a lap would show as a bead
 * at every joint. Answers the next free part.
 */
export function putCurve(
  out: Float32Array,
  i: number,
  c: Curve,
  ink: StrokeInk,
  at: StrokeMoment,
): number {
  const pts = c.pts;
  const lens = [0];
  for (let k = 1; k < pts.length; k += 1) {
    const a = pts[k - 1] as Pt;
    const b = pts[k] as Pt;
    lens.push((lens[k - 1] as number) + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = Math.max(lens[lens.length - 1] as number, 1e-3);
  const [w0, w1] = curveEnds(c);
  const hw = (u: number): number => w0 + (w1 - w0) * u;
  const col = inkOf(ink);
  /** The way the curve runs into each of its points, radians; at a joint, the middle of the two. */
  const dirs: number[] = [];
  for (let k = 1; k < pts.length; k += 1) {
    const a = pts[k - 1] as Pt;
    const b = pts[k] as Pt;
    dirs.push(
      (lens[k] as number) - (lens[k - 1] as number) < 1e-6
        ? (dirs[dirs.length - 1] ?? 0)
        : Math.atan2(b[1] - a[1], b[0] - a[0]),
    );
  }
  const joint = (k: number): number => {
    if (k <= 0 || k >= pts.length - 1) return WHOLE_END;
    const a = dirs[k - 1] as number;
    const b = dirs[k] as number;
    return Math.atan2(Math.sin(a) + Math.sin(b), Math.cos(a) + Math.cos(b));
  };
  let n = i;
  for (let k = 1; k < pts.length; k += 1) {
    const a = pts[k - 1] as Pt;
    const b = pts[k] as Pt;
    const len = (lens[k] as number) - (lens[k - 1] as number);
    if (len < 1e-6) continue;
    const cuts = Math.max(1, Math.ceil(len / PIECE_MOST));
    for (let q = 0; q < cuts; q += 1) {
      const f0 = q / cuts;
      const f1 = (q + 1) / cuts;
      const u0 = ((lens[k - 1] as number) + len * f0) / total;
      const u1 = ((lens[k - 1] as number) + len * f1) / total;
      putPart(
        out,
        n,
        PART.piece,
        [
          a[0] + (b[0] - a[0]) * f0,
          a[1] + (b[1] - a[1]) * f0,
          a[0] + (b[0] - a[0]) * f1,
          a[1] + (b[1] - a[1]) * f1,
        ],
        [hw(u0), hw(u1), u0, u1],
        col,
        [
          TREE.press,
          total,
          q === 0 ? joint(k - 1) : (dirs[k - 1] as number),
          q === cuts - 1 ? joint(k) : (dirs[k - 1] as number),
        ],
        at.start,
        at.dur,
      );
      n += 1;
    }
  }
  return n;
}

/**
 * A stroke FOLLOWS the two words it joins while they glide: each of its points moves with the word it is nearer to,
 * by how far along it lies. `was` and `now`: the idea it leaves and the idea it reaches, as laid and as shown.
 */
export function follow(
  p: Pt,
  f: number,
  from: { readonly was: Pt; readonly now: Pt },
  to: { readonly was: Pt; readonly now: Pt },
): Pt {
  return [
    p[0] + (from.now[0] - from.was[0]) * (1 - f) + (to.now[0] - to.was[0]) * f,
    p[1] + (from.now[1] - from.was[1]) * (1 - f) + (to.now[1] - to.was[1]) * f,
  ];
}
