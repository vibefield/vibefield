// THE TREE (WW-D10 a) — every idea at the end of a long curve from its own. Pure.
//
// The centre's ideas stand in two columns beside it: they grow to the RIGHT first (`rightOf` says how many), the rest to
// the left, each column in their order from the top (2026-12-16). An idea's ideas leave it together along one stem, part
// like a tree's branches and stand in a column beyond it, away from the centre: a curve each — or, where a map says so,
// its LEAVES (ideas with none of their own) are written as a list under it (WW-D3 a). Sizes go by depth, steeply
// (`TREE_RANK`), and siblings stand as far apart as their size asks, so the contour has room round each (law.ts). No
// curve crosses a word or another curve, by construction: the ideas an idea's curves reach all start on one line, so the
// curves keep to the clear lane before it, in order; and siblings are stacked so that no part of one comes into
// another's lane. Siblings' curves are flattened in the same even steps, so their points pair up and the polylines keep
// the curves' order.

import { type Box, boxAt, type Pt, shift, type Word } from "./geometry";
import { EM, type Extent, TREE, treeRank } from "./law";
import {
  type Curve,
  type FaceFor,
  type Laid,
  type LayoutCache,
  type LayoutOptions,
  type Measured,
  measure,
  NOTHING_LAID,
} from "./measure";
import { ideaOf, type MindMap } from "./model";

type Cubic = readonly [Pt, Pt, Pt, Pt];

/** How many even steps flatten a cubic to within the tree's tolerance (its second difference bounds how far a chord strays). */
export function cubicSteps([p0, p1, p2, p3]: Cubic): number {
  const m = Math.max(
    Math.hypot(p0[0] - 2 * p1[0] + p2[0], p0[1] - 2 * p1[1] + p2[1]),
    Math.hypot(p1[0] - 2 * p2[0] + p3[0], p1[1] - 2 * p2[1] + p3[1]),
  );
  return Math.max(2, Math.min(96, Math.ceil(Math.sqrt((6 * m) / (8 * TREE.tol * EM)))));
}
/** A cubic in `steps` even steps of its parameter: its points after p0, pushed onto `out`. */
export function cubicEven([p0, p1, p2, p3]: Cubic, steps: number, out: Pt[]): Pt[] {
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    const u = 1 - t;
    const a = u * u * u;
    const b = 3 * u * u * t;
    const c = 3 * u * t * t;
    const d = t * t * t;
    out.push([
      a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0],
      a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1],
    ]);
  }
  return out;
}

/** A part of the tree in its own frame: its words, their boxes, its curves, and the word a curve to it reaches. */
interface Block {
  readonly words: Word[];
  readonly boxes: Box[];
  readonly curves: Curve[];
  label: Box;
}
type Sky = Map<number, number>;

const noExtent = (): Extent => ({
  x0: Number.POSITIVE_INFINITY,
  y0: Number.POSITIVE_INFINITY,
  x1: Number.NEGATIVE_INFINITY,
  y1: Number.NEGATIVE_INFINITY,
});

/**
 * How many of the centre's `n` ideas stand right of it: the first few, and half of them when there are more. Their number
 * alone says it, so no word written and no idea under them sends a branch to the other side.
 */
export const rightOf = (n: number): number => Math.min(n, Math.max(TREE.right, Math.ceil(n / 2)));

/** Lay the tree: each idea's centre and its laid words, the curves, and the box of everything, about the centre's word. */
export function layoutTree(
  map: MindMap,
  metrics: FaceFor,
  opts: LayoutOptions,
  cache?: LayoutCache,
): Laid {
  const root = map.root;
  if (root === 0 || !map.ideas.has(root)) return NOTHING_LAID;
  const idea = (id: number) => ideaOf(map, id);
  const level = new Map<number, number>();
  const walk = (id: number, l: number): void => {
    level.set(id, l);
    for (const k of idea(id).kids) walk(k, l + 1);
  };
  walk(root, 0);
  const sizeOf = (id: number): number => {
    const k = treeRank(level.get(id) ?? 0);
    // a fold's count is written a little smaller than the idea it stands under would write its own
    return idea(id).count !== undefined ? k * 0.9 : k;
  };
  const mOf = (id: number): Measured => measure(idea(id), metrics, sizeOf(id), cache, opts.wrap);
  const each = opts.lists === "each";
  const C = TREE.col * EM;
  const CX = TREE.cx * EM;
  /** A gap at a word of depth `lv`: of its size, and never less than the least. */
  const gapAt = (gap: { readonly own: number; readonly least: number }, lv: number): number =>
    EM * Math.max(gap.least, gap.own * treeRank(lv));

  const block = (id: number): Block => {
    const b = boxAt(mOf(id), 0, 0, id);
    return { words: [{ id, cx: 0, cy: 0 }], boxes: [b], curves: [], label: b };
  };
  const merge = (
    into: { readonly words: Word[]; readonly boxes: Box[]; readonly curves: Curve[] },
    b: Block,
    dx: number,
    dy: number,
  ): void => {
    for (const w of b.words) into.words.push({ id: w.id, cx: w.cx + dx, cy: w.cy + dy });
    for (const x of b.boxes) into.boxes.push(shift(x, dx, dy));
    for (const c of b.curves)
      into.curves.push({
        id: c.id,
        from: c.from,
        level: c.level,
        pts: c.pts.map((p): Pt => [p[0] + dx, p[1] + dy]),
      });
  };
  // each word's box and each curve's pieces' boxes: what a sibling must keep clear of
  const parts = (b: Block, fn: (x0: number, y0: number, x1: number, y1: number) => void): void => {
    for (const x of b.boxes) fn(x.x0, x.y0, x.x1, x.y1);
    for (const c of b.curves)
      for (let i = 1; i < c.pts.length; i += 1) {
        const p = c.pts[i - 1] as Pt;
        const q = c.pts[i] as Pt;
        fn(Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1]));
      }
  };
  // THE STACKING: a skyline in columns half an em wide, each holding the lowest point of what is stacked. A block moved
  // by dx goes the least way down past it that keeps `gap` clear in every column it reaches (CX either side), so a
  // sibling tucks under the last one's overhang but never into its lane
  const past = (sky: Sky, b: Block, dx: number, gap: number): number => {
    let need = Number.NEGATIVE_INFINITY;
    parts(b, (x0, y0, x1) => {
      for (
        let c = Math.floor((x0 + dx - CX) / C), e = Math.floor((x1 + dx + CX) / C);
        c <= e;
        c += 1
      ) {
        const v = sky.get(c);
        if (v !== undefined) need = Math.max(need, v + gap - y0);
      }
    });
    return Number.isFinite(need) ? need : 0;
  };
  const stack = (sky: Sky, b: Block, dx: number, dy: number): void => {
    parts(b, (x0, _y0, x1, y1) => {
      for (let c = Math.floor((x0 + dx) / C), e = Math.floor((x1 + dx) / C); c <= e; c += 1) {
        const v = sky.get(c);
        if (v === undefined || y1 + dy > v) sky.set(c, y1 + dy);
      }
    });
  };
  /** Siblings down one column, in their order, their words' near ends on one line: where each goes. */
  const column = (subs: readonly Block[], s: number, gap: number): [number, number][] => {
    const sky: Sky = new Map();
    return subs.map((sub): [number, number] => {
      const dx = s > 0 ? -sub.label.x0 : -sub.label.x1;
      const dy = past(sky, sub, dx, gap);
      stack(sky, sub, dx, dy);
      return [dx, dy];
    });
  };
  const split = (id: number): { leaves: number[]; branches: number[] } => {
    const leaves: number[] = [];
    const branches: number[] = [];
    for (const k of idea(id).kids) (each || idea(k).kids.length > 0 ? branches : leaves).push(k);
    return { leaves, branches };
  };

  /**
   * Ideas in a column BEYOND the idea `id` (s: 1 to the right, −1 left), which stands `stand` of the way down it (half way
   * unless it says), each at the end of its curve: the curves leave the word `lb` together, run `stem` past `outer`, and part over the lane `lane`
   * says (longer for a taller column, so its curves sweep).
   */
  const beyond = (
    b: { readonly words: Word[]; readonly boxes: Box[]; readonly curves: Curve[] },
    id: number,
    lb: Box,
    outer: number,
    kids: readonly number[],
    s: number,
    lv: number,
    run: {
      readonly stem: number;
      readonly lane: (tall: number) => number;
      readonly stand?: number | undefined;
    },
  ): void => {
    if (kids.length === 0) return;
    const subs = kids.map((k) => fan(k, s, lv + 1));
    const at = column(subs, s, gapAt(TREE.gap, lv + 1));
    const top = (at[0] as [number, number])[1];
    const foot = (at[at.length - 1] as [number, number])[1];
    const mid = top + (foot - top) * (run.stand ?? 0.5);
    const lane = run.lane(foot - top);
    const stem = outer + s * run.stem * EM;
    const line = stem + s * lane;
    const from: Pt = [(s > 0 ? lb.x1 : lb.x0) + s * gapAt(TREE.from, lv), 0];
    const end = line - s * gapAt(TREE.end, lv + 1);
    const ctl = (dy: number): Cubic => [
      [stem, 0],
      [stem + s * lane * 0.5, 0],
      [end - s * lane * 0.5, dy],
      [end, dy],
    ];
    let steps = 2;
    for (const a of at) steps = Math.max(steps, cubicSteps(ctl(a[1] - mid)));
    subs.forEach((sub, i) => {
      const a = at[i] as [number, number];
      const dy = a[1] - mid;
      merge(b, sub, line + a[0], dy);
      const pts: Pt[] = [from];
      if (Math.abs(stem - from[0]) > 0.05 * EM) pts.push([stem, 0]);
      cubicEven(ctl(dy), steps, pts);
      b.curves.push({ id: kids[i] as number, from: id, level: lv, pts });
    });
  };

  // A FAN: an idea, its leaves listed under it, its other ideas in a column beyond it
  const fan = (id: number, s: number, lv: number): Block => {
    const b = block(id);
    const lb = b.label;
    const { leaves, branches } = split(id);
    let outer = s > 0 ? lb.x1 : lb.x0;
    if (leaves.length > 0) {
      const ms = leaves.map(mOf);
      let maxW = 0;
      for (const m of ms) maxW = Math.max(maxW, m.w);
      // left-aligned under the word, never reaching back past its near end (the lane the curve to it comes down)
      const indent = 0.3 * EM * Math.min(1.3, mOf(id).k);
      const xs = s > 0 ? lb.x0 + indent : Math.min(lb.x0 + indent, lb.x1 - maxW);
      let y = lb.y1 + TREE.list * EM;
      leaves.forEach((k, i) => {
        const m = ms[i] as Measured;
        if (i > 0 && idea(k).brk) y += 0.34 * EM * m.k;
        const cx = xs + m.w / 2;
        const cy = y + m.h / 2;
        b.words.push({ id: k, cx, cy });
        b.boxes.push(boxAt(m, cx, cy, k));
        y += m.h + TREE.list * EM;
        outer = s > 0 ? Math.max(outer, xs + m.w) : Math.min(outer, xs);
      });
    }
    beyond(b, id, lb, outer, branches, s, lv, {
      stem: TREE.stem,
      lane: (tall) => Math.min(14 * EM, Math.max(2.4 * EM, 1.4 * EM + 0.16 * tall)),
    });
    return b;
  };

  // THE CENTRE: its word, its first ideas down the right of it and the rest down the left
  const out = block(root);
  const ideas = idea(root).kids;
  const right = rightOf(ideas.length);
  const ring = {
    stem: 0.5,
    lane: (tall: number): number => Math.min(30 * EM, Math.max(4 * EM, 0.2 * tall)),
    stand: opts.stand,
  };
  beyond(out, root, out.label, out.label.x1, ideas.slice(0, right), 1, 0, ring);
  beyond(out, root, out.label, out.label.x0, ideas.slice(right), -1, 0, ring);
  const measured = new Map<number, Measured>();
  const at = new Map<number, Pt>();
  for (const w of out.words) {
    at.set(w.id, [w.cx, w.cy]);
    measured.set(w.id, mOf(w.id));
  }
  const box = noExtent();
  for (const x of out.boxes) {
    box.x0 = Math.min(box.x0, x.x0);
    box.y0 = Math.min(box.y0, x.y0);
    box.x1 = Math.max(box.x1, x.x1);
    box.y1 = Math.max(box.y1, x.y1);
  }
  for (const c of out.curves)
    for (const p of c.pts) {
      box.x0 = Math.min(box.x0, p[0]);
      box.y0 = Math.min(box.y0, p[1]);
      box.x1 = Math.max(box.x1, p[0]);
      box.y1 = Math.max(box.y1, p[1]);
    }
  return { at, measured, ticks: [], curves: out.curves, box };
}
