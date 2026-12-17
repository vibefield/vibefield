// An idea's words LAID — the kit's `layoutText` under the map's hand, at the size its place in the map gives it — and
// what a layout answers (`Laid`). Pure.

import {
  type HandLayout,
  type HandMetrics,
  type InkValue,
  layoutText,
} from "@vibefield/plugin-sdk/desk";
import type { Pt, Tick } from "./geometry";
import { EM, type Extent, MAP_HAND, WRAP } from "./law";
import type { Idea } from "./model";

/**
 * The ROAD an idea's words take to the paper: the PEN (the kit's glyph run, read from the face's atlas at any zoom,
 * written letter by letter), or the RASTER (the host's text raster — for a letter the pen's face lacks, and where no
 * face is lent).
 */
export type Road = "pen" | "raster";

/** The face an idea's words are laid in: its metrics, and the road they are for. */
export interface Face {
  readonly metrics: HandMetrics;
  readonly road: Road;
}
/** Which face an idea's words are laid in (one face for every idea: its metrics alone). */
export type FaceFor = HandMetrics | ((idea: Idea) => Face);

/** An idea's words as laid: the layout (its own units, y down from its box's top-left), its size, and its box. */
export interface Measured {
  /** The ink it was laid from, in this face: an idea whose ink is this very object, in this face, is not laid again. */
  readonly ink: InkValue;
  readonly metrics: HandMetrics;
  readonly road: Road;
  readonly L: HandLayout;
  /** The size it is written at, × the hand's. */
  readonly k: number;
  /** Its box: the widest line, and from the first line's top to the last line's foot. */
  readonly w: number;
  readonly h: number;
  /** The box's centre in the layout's units: an idea centred at (x, y) has its layout's origin at (x − cx, y − cy). */
  readonly cx: number;
  readonly cy: number;
}

/** What a map keeps between two layouts of it: each idea's words as laid. */
export interface LayoutCache {
  readonly measured: Map<string, Measured>;
}
export const layoutCache = (): LayoutCache => ({ measured: new Map() });

/** An idea's words laid at `k` × the hand's size, wrapped at `k` × `wrap` (found again while its ink is the same object, in the same face). */
export function measure(
  idea: Idea,
  face: FaceFor,
  k: number,
  cache?: LayoutCache,
  wrap: number = WRAP,
): Measured {
  const { metrics, road } =
    typeof face === "function" ? face(idea) : { metrics: face, road: "pen" as const };
  const key = `${idea.id}|${k}|${wrap}`;
  const had = cache?.measured.get(key);
  if (had !== undefined && had.ink === idea.ink && had.metrics === metrics && had.road === road)
    return had;
  const law = k === 1 ? MAP_HAND : { ...MAP_HAND, size: EM * k };
  const L = layoutText(
    idea.ink.text,
    { w: wrap * k, h: 1e7 },
    law,
    metrics,
    idea.seed,
    idea.ink.seeds,
  );
  let w = 0;
  for (const ln of L.lines) w = Math.max(w, ln.width);
  if (idea.ink.text.length === 0) w = 0.55 * EM * k;
  const first = L.lines[0]?.y ?? 0.76 * EM * k;
  const last = L.lines[L.lines.length - 1]?.y ?? first;
  const top = first - 0.76 * EM * k;
  const bottom = last + 0.24 * EM * k;
  const m: Measured = {
    ink: idea.ink,
    metrics,
    road,
    L,
    k,
    w,
    h: bottom - top,
    cx: w / 2,
    cy: (top + bottom) / 2,
  };
  cache?.measured.set(key, m);
  return m;
}

/** A tree's curve from the idea `from` to the idea `id`: its points, flattened, the idea it leaves first. */
export interface Curve {
  readonly id: number;
  readonly from: number;
  /** The depth of the idea it leaves (its width thins from there). */
  readonly level: number;
  readonly pts: Pt[];
}

/** A map laid: every shown idea's centre about the centre's word, its words, the strokes between, the box of it all. */
export interface Laid {
  readonly at: Map<number, Pt>;
  readonly measured: Map<number, Measured>;
  /** A web's joins (none on a tree). */
  readonly ticks: Tick[];
  /** A tree's curves (none on a web). */
  readonly curves: Curve[];
  readonly box: Extent;
}

/** A blank sheet's layout: nothing, round the origin. */
export const NOTHING_LAID: Laid = {
  at: new Map(),
  measured: new Map(),
  ticks: [],
  curves: [],
  box: { x0: -EM, y0: -EM, x1: EM, y1: EM },
};

/** How the map is to be laid. */
export interface LayoutOptions {
  /** Where an idea's last words go: a list off one stroke, or a stroke each (WW-D3). */
  readonly lists: "list" | "each";
  /** A web's joins (WW-D2): a line across the gap, a short tick in it, or nothing. */
  readonly joins?: "line" | "tick" | "none";
  /** An idea longer than this wraps, in sheet units at the hand's own size (absent, the map's own `WRAP`). */
  readonly wrap?: number;
  /** How far down a tree's two columns its centre stands: 0 level with the first idea of each, 1 with the last (absent, half way). */
  readonly stand?: number;
}
