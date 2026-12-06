// THE TREE (WW-D10 a) — every idea at the end of a long curve from its own. Pure.
//
// An idea's ideas leave it together along one stem and part like a tree's branches. Right or left of the centre an
// idea's ideas stand in a column beyond it, and its LEAVES (ideas with none of their own) are written as a list under
// it (WW-D3 a). Above and below the centre a branch is a TRUNK: its ideas peel off it to either side. The centre's
// ideas go round it clockwise from the upper left, each pushed out until nothing it holds meets what is down. Sizes
// go by depth, steeply (`TREE_RANK`). No curve crosses a word or another curve, by construction: the ideas an idea's
// curves reach all start on one line, so the curves keep to the clear lane before it, in order; and siblings are
// stacked so that no part of one comes into another's lane. Siblings' curves are flattened in the same even steps, so
// their points pair up and the polylines keep the curves' order.

import { type Box, boxAt, type Pt, shift, type Word } from "./geometry";
import { EM, type Extent, TREE, TREE_LONE, treeRank } from "./law";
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
interface Plan {
  readonly score: number;
  readonly N: number[];
  readonly E: number[];
  readonly S: number[];
  readonly W: number[];
  readonly key: string;
}

const noExtent = (): Extent => ({
  x0: Number.POSITIVE_INFINITY,
  y0: Number.POSITIVE_INFINITY,
  x1: Number.NEGATIVE_INFINITY,
  y1: Number.NEGATIVE_INFINITY,
});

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
  const rootKids = idea(root).kids;
  // a centre with ONE idea under it is written with that idea as its second line, and that idea's ideas make the ring:
  // a lone first idea is the map's subject, not a branch
  const first = rootKids[0];
  const lone =
    rootKids.length === 1 &&
    first !== undefined &&
    idea(first).kids.length > 0 &&
    idea(first).count === undefined
      ? first
      : 0;
  const level = new Map<number, number>([[root, 0]]);
  const walk = (id: number, l: number): void => {
    level.set(id, l);
    for (const k of idea(id).kids) walk(k, l + 1);
  };
  if (lone !== 0) {
    level.set(lone, 0);
    for (const k of idea(lone).kids) walk(k, 1);
  } else for (const k of rootKids) walk(k, 1);
  const sizeOf = (id: number): number => {
    if (id === lone) return TREE_LONE;
    const k = treeRank(level.get(id) ?? 0);
    // a fold's count is written a little smaller than the idea it stands under would write its own
    return idea(id).count !== undefined ? k * 0.9 : k;
  };
  const mOf = (id: number): Measured => measure(idea(id), metrics, sizeOf(id), cache);
  const each = opts.lists === "each";
  const C = TREE.col * EM;
  const CX = TREE.cx * EM;
  const G = TREE.gap * EM;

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
  const extent = (b: Block): Extent => {
    const e = noExtent();
    parts(b, (x0, y0, x1, y1) => {
      e.x0 = Math.min(e.x0, x0);
      e.y0 = Math.min(e.y0, y0);
      e.x1 = Math.max(e.x1, x1);
      e.y1 = Math.max(e.y1, y1);
    });
    return e;
  };
  // THE STACKING: a skyline in columns half an em wide, each holding the lowest (down) or highest (up) point of what is
  // stacked. A block moved by dx goes the least way past it that keeps G clear in every column it reaches (CX either
  // side), so a sibling tucks under the last one's overhang but never into its lane
  const past = (sky: Sky, b: Block, dx: number, down: boolean): number => {
    let need = down ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY;
    parts(b, (x0, y0, x1, y1) => {
      for (
        let c = Math.floor((x0 + dx - CX) / C), e = Math.floor((x1 + dx + CX) / C);
        c <= e;
        c += 1
      ) {
        const v = sky.get(c);
        if (v === undefined) continue;
        if (down) need = Math.max(need, v + G - y0);
        else need = Math.min(need, v - G - y1);
      }
    });
    return need;
  };
  const stack = (sky: Sky, b: Block, dx: number, dy: number, down: boolean): void => {
    parts(b, (x0, y0, x1, y1) => {
      for (let c = Math.floor((x0 + dx) / C), e = Math.floor((x1 + dx) / C); c <= e; c += 1) {
        const v = sky.get(c);
        if (down) {
          if (v === undefined || y1 + dy > v) sky.set(c, y1 + dy);
        } else if (v === undefined || y0 + dy < v) sky.set(c, y0 + dy);
      }
    });
  };
  const split = (id: number): { leaves: number[]; branches: number[] } => {
    const leaves: number[] = [];
    const branches: number[] = [];
    for (const k of idea(id).kids) (each || idea(k).kids.length > 0 ? branches : leaves).push(k);
    return { leaves, branches };
  };

  // A FAN: an idea, its leaves listed under it, its other ideas in a column beyond it (s: 1 to the right, −1 left)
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
      let y = lb.y1 + 0.08 * EM;
      leaves.forEach((k, i) => {
        const m = ms[i] as Measured;
        if (i > 0 && idea(k).brk) y += 0.34 * EM * m.k;
        const cx = xs + m.w / 2;
        const cy = y + m.h / 2;
        b.words.push({ id: k, cx, cy });
        b.boxes.push(boxAt(m, cx, cy, k));
        y += m.h + 0.03 * EM;
        outer = s > 0 ? Math.max(outer, xs + m.w) : Math.min(outer, xs);
      });
    }
    if (branches.length === 0) return b;
    const subs = branches.map((k) => fan(k, s, lv + 1));
    const sky: Sky = new Map();
    const at = subs.map((sub): [number, number] => {
      const dx = s > 0 ? -sub.label.x0 : -sub.label.x1; // its word's near end on the fan's line
      let dy = past(sky, sub, dx, true);
      if (!Number.isFinite(dy)) dy = 0;
      stack(sky, sub, dx, dy, true);
      return [dx, dy];
    });
    const top = (at[0] as [number, number])[1];
    const foot = (at[at.length - 1] as [number, number])[1];
    const mid = (top + foot) / 2;
    // the lane: longer for a taller fan, so its curves sweep
    const lane = Math.min(14 * EM, Math.max(2.4 * EM, 1.4 * EM + 0.16 * (foot - top)));
    const stem = outer + s * TREE.stem * EM;
    const line = stem + s * lane;
    const from: Pt = [(s > 0 ? lb.x1 : lb.x0) + s * TREE.from * EM, 0];
    const ctl = (dy: number): Cubic => [
      [stem, 0],
      [stem + s * lane * 0.5, 0],
      [line - s * TREE.end * EM - s * lane * 0.5, dy],
      [line - s * TREE.end * EM, dy],
    ];
    let steps = 2;
    for (const a of at) steps = Math.max(steps, cubicSteps(ctl(a[1] - mid)));
    subs.forEach((sub, i) => {
      const a = at[i] as [number, number];
      const dx = line + a[0];
      const dy = a[1] - mid;
      merge(b, sub, dx, dy);
      const pts: Pt[] = [from];
      if (Math.abs(stem - from[0]) > 0.05 * EM) pts.push([stem, 0]);
      cubicEven(ctl(dy), steps, pts);
      b.curves.push({ id: branches[i] as number, from: id, level: lv, pts });
    });
    return b;
  };

  // A LIST standing on a trunk's side: its words one under another, their near ends on one line (left-aligned on the
  // right, right-aligned on the left), the curve reaching its first
  const list = (ids: readonly number[], s: number): Block => {
    const words: Word[] = [];
    const boxes: Box[] = [];
    let y = 0;
    ids.forEach((k, i) => {
      const m = mOf(k);
      if (i > 0 && idea(k).brk) y += 0.34 * EM * m.k;
      const cx = s > 0 ? m.w / 2 : -m.w / 2;
      const cy = i === 0 ? 0 : y + m.h / 2;
      words.push({ id: k, cx, cy });
      boxes.push(boxAt(m, cx, cy, k));
      y = cy + m.h / 2 + 0.03 * EM;
    });
    return { words, boxes, curves: [], label: boxes[0] as Box };
  };
  // A TRUNK: an idea above (v −1) or below (v 1) the centre, its ideas peeling off it to the right and the left, each a
  // fan; the nearer the trunk's foot, the earlier in the outline. The shorter side takes the next idea. An idea whose
  // ideas are all leaves is a CARD: its list stands straight beyond it, away from the centre; with ideas of their own
  // beside them, its leaves are a list on the trunk's side
  const trunk = (id: number, v: number, lv: number): Block => {
    const b = block(id);
    const lb = b.label;
    if (idea(id).kids.length === 0) return b;
    const { leaves, branches } = split(id);
    if (branches.length === 0) {
      let y = v < 0 ? lb.y0 - 0.08 * EM : lb.y1 + 0.08 * EM;
      leaves.forEach((k, i) => {
        const m = mOf(k);
        if (i > 0 && idea(k).brk) y += v * 0.34 * EM * m.k;
        const cy = y + (v * m.h) / 2;
        b.words.push({ id: k, cx: 0, cy });
        b.boxes.push(boxAt(m, 0, cy, k));
        y = cy + (v * m.h) / 2 + v * 0.03 * EM;
      });
      return b;
    }
    const foot = v < 0 ? lb.y0 - 0.9 * EM : lb.y1 + 0.9 * EM; // nothing of a side comes nearer the centre than this
    interface Side {
      readonly sky: Sky;
      readonly items: { k: number; sub: Block; dx: number; dy: number }[];
      reach: number;
    }
    const right: Side = { sky: new Map(), items: [], reach: 0 };
    const left: Side = { sky: new Map(), items: [], reach: 0 };
    const items: { k: number; make: (s: number) => Block }[] = branches.map((k) => ({
      k,
      make: (s: number) => fan(k, s, lv + 1),
    }));
    if (leaves.length > 0)
      items.unshift({ k: leaves[0] as number, make: (s: number) => list(leaves, s) });
    for (const item of items) {
      const s = right.reach <= left.reach ? 1 : -1;
      const side = s > 0 ? right : left;
      const sub = item.make(s);
      const dx = s > 0 ? -sub.label.x0 : -sub.label.x1;
      const e = extent(sub);
      let dy = past(side.sky, sub, dx, v > 0);
      if (v < 0) {
        dy = Math.min(Number.isFinite(dy) ? dy : Number.POSITIVE_INFINITY, foot - e.y1);
        side.reach = Math.max(side.reach, foot - (e.y0 + dy));
      } else {
        dy = Math.max(Number.isFinite(dy) ? dy : Number.NEGATIVE_INFINITY, foot - e.y0);
        side.reach = Math.max(side.reach, e.y1 + dy - foot);
      }
      stack(side.sky, sub, dx, dy, v > 0);
      side.items.push({ k: item.k, sub, dx, dy });
    }
    const sides: readonly (readonly [number, Side])[] = [
      [1, right],
      [-1, left],
    ];
    let tall = 0;
    for (const [, side] of sides)
      for (const it of side.items) tall = Math.max(tall, Math.abs(it.dy - foot));
    const lane = Math.min(5 * EM, Math.max(1.6 * EM, 1.2 * EM + 0.05 * tall));
    const base: Pt = [0, v < 0 ? lb.y0 - TREE.from * EM : lb.y1 + TREE.from * EM];
    const ctl = (s: number, y: number): Cubic => {
      const end: Pt = [s * (lane - TREE.end * EM), y];
      return [base, [0, base[1] + (y - base[1]) * 0.55], [end[0] - s * lane * 0.55, y], end];
    };
    let steps = 2;
    for (const [s, side] of sides)
      for (const it of side.items) steps = Math.max(steps, cubicSteps(ctl(s, it.dy)));
    for (const [s, side] of sides)
      for (const it of side.items) {
        merge(b, it.sub, s * lane + it.dx, it.dy);
        b.curves.push({
          id: it.k,
          from: id,
          level: lv,
          pts: cubicEven(ctl(s, it.dy), steps, [base]),
        });
      }
    return b;
  };

  // THE CENTRE: its word (and a lone first idea's under it), then the ring
  const rb = block(root);
  const out = { words: rb.words.slice(), boxes: rb.boxes.slice(), curves: [] as Curve[] };
  if (lone !== 0) {
    const m = mOf(lone);
    const cy = rb.label.y1 + 0.22 * EM + m.h / 2;
    out.words.push({ id: lone, cx: 0, cy });
    out.boxes.push(boxAt(m, 0, cy, lone));
  }
  const cb = noExtent();
  for (const x of out.boxes) {
    cb.x0 = Math.min(cb.x0, x.x0);
    cb.y0 = Math.min(cb.y0, x.y0);
    cb.x1 = Math.max(cb.x1, x.x1);
    cb.y1 = Math.max(cb.y1, x.y1);
  }
  const hub = lone !== 0 ? lone : root;
  const ring = lone !== 0 ? idea(lone).kids : rootKids;
  const n = ring.length;

  // THE RING, a plus: above the centre its first ideas stand as trunks, left to right; then down the right as fans,
  // back along the bottom as trunks hanging down, and up the left as fans: clockwise. The right and left columns stand
  // past everything above and below, so the centre's curves keep to lanes of their own: up and down they part in the
  // gap over and under the centre; right and left they run out level, between what stands above and below, and part
  // past it. How many go each way is whatever shows the map biggest on a screen's shape
  const fans = new Map<string, Block>();
  const trunks = new Map<string, Block>();
  const fanOf = (id: number, s: number): Block => {
    const k = `${id}|${s}`;
    let b = fans.get(k);
    if (b === undefined) {
      b = fan(id, s, 1);
      fans.set(k, b);
    }
    return b;
  };
  const trunkOf = (id: number, v: number): Block => {
    const k = `${id}|${v}`;
    let b = trunks.get(k);
    if (b === undefined) {
      b = trunk(id, v, 1);
      trunks.set(k, b);
    }
    return b;
  };
  const dims = new Map<number, { fw: number; fh: number; tw: number; th: number }>();
  for (const id of ring) {
    const f = extent(fanOf(id, 1));
    const t = extent(trunkOf(id, -1));
    dims.set(id, { fw: f.x1 - f.x0, fh: f.y1 - f.y0, tw: t.x1 - t.x0, th: t.y1 - t.y0 });
  }
  const dim = (id: number) => dims.get(id) as { fw: number; fh: number; tw: number; th: number };
  const GX = 2 * EM;
  const GY = 1.2 * EM;
  const cw = cb.x1 - cb.x0;
  const ch = cb.y1 - cb.y0;
  let plan: Plan = { score: Number.POSITIVE_INFINITY, N: [], E: [], S: [], W: [], key: "" };
  const scored: Plan[] = [];
  for (let rot = 0; rot < Math.max(1, n); rot += 1) {
    const seq = ring.map((_, i) => ring[(i + rot) % n] as number);
    for (let a = 0; a <= n; a += 1)
      for (let b = 0; a + b <= n; b += 1)
        for (let c = 0; a + b + c <= n; c += 1) {
          const N = seq.slice(0, a);
          const E = seq.slice(a, a + b);
          const S = seq.slice(a + b, a + b + c);
          const Wg = seq.slice(a + b + c);
          // a lone idea round a centre goes right; two face each other
          if (n <= 2 && (N.length > 0 || S.length > 0)) continue;
          const row = (g: number[]): number =>
            g.reduce((w, id) => w + dim(id).tw, 0) + Math.max(0, g.length - 1) * GX;
          const col = (g: number[]): number =>
            g.reduce((h, id) => h + dim(id).fh, 0) + Math.max(0, g.length - 1) * GY;
          const tall = (g: number[]): number => g.reduce((h, id) => Math.max(h, dim(id).th), 0);
          const wide = (g: number[]): number => g.reduce((w, id) => Math.max(w, dim(id).fw), 0);
          const mid = Math.max(row(N), row(S), cw);
          const turnE = E.length > 0 ? Math.min(30 * EM, Math.max(4 * EM, 0.2 * col(E))) : 0;
          const turnW = Wg.length > 0 ? Math.min(30 * EM, Math.max(4 * EM, 0.2 * col(Wg))) : 0;
          const eastW = E.length > 0 ? turnE + wide(E) + EM : 0;
          const westW = Wg.length > 0 ? turnW + wide(Wg) + EM : 0;
          const w = mid + eastW + westW;
          const northH = N.length > 0 ? 4 * EM : 0;
          const southH = S.length > 0 ? 4 * EM : 0;
          const h = Math.max(col(E), col(Wg), tall(N) + tall(S) + ch + northH + southH);
          // and the centre near the sheet's middle: what stands left of it against what stands right, above against below
          const left = westW + mid / 2;
          const right = eastW + mid / 2;
          const side = Math.max(col(E), col(Wg)) / 2;
          const above = Math.max(side, tall(N) + northH + ch / 2);
          const below = Math.max(side, tall(S) + southH + ch / 2);
          const lop =
            Math.abs(left - right) / (left + right) + Math.abs(above - below) / (above + below);
          // the plan that shows the map biggest at a screen's shape (its width over that shape, or its height), the
          // centre near the middle
          const score = Math.max(w / TREE.target, h) * (1 + lop);
          const it: Plan = { score, N, E, S, W: Wg, key: `${rot}|${a}|${b}|${c}` };
          scored.push(it);
          if (score < plan.score - 1e-6) plan = it;
        }
  }
  // the plan holds while the map is written: the last one stands unless another shows the map a fifth bigger, so a word
  // typed never sends a branch to the other side
  const ringKey = ring.join(",");
  const prev = cache?.plan;
  if (prev !== undefined && prev.ring === ringKey) {
    const kept = scored.find((x) => x.key === prev.key);
    if (kept !== undefined && kept.score <= plan.score * 1.2) plan = kept;
  }
  if (cache !== undefined) cache.plan = { ring: ringKey, key: plan.key };
  const cmx = (cb.x0 + cb.x1) / 2;
  const cmy = (cb.y0 + cb.y1) / 2;
  // up and down: trunks side by side, their feet on one line, the centre's curves parting in the gap to them
  const rowOf = (g: readonly number[], v: number): { x0: number; x1: number } => {
    if (g.length === 0) return { x0: 0, x1: 0 };
    const bs = g.map((id) => trunkOf(id, v));
    const es = bs.map(extent);
    const total = es.reduce((w, e) => w + (e.x1 - e.x0), 0) + (g.length - 1) * GX;
    let x = cmx - total / 2;
    const order = v < 0 ? g.map((_, i) => i) : g.map((_, i) => i).reverse(); // below, the ring runs right to left
    const xs = new Array<number>(g.length).fill(0);
    for (const i of order) {
      const e = es[i] as Extent;
      xs[i] = x - e.x0;
      x += e.x1 - e.x0 + GX;
    }
    let reach = 0;
    for (const i of order) reach = Math.max(reach, Math.abs((xs[i] as number) - cmx));
    const lane = Math.min(12 * EM, Math.max(2.8 * EM, 2.2 * EM + 0.08 * reach));
    const line = v < 0 ? cb.y0 - lane : cb.y1 + lane; // the feet's line
    const from: Pt = [cmx, v < 0 ? cb.y0 - TREE.from * EM : cb.y1 + TREE.from * EM];
    const endY = line - v * TREE.end * EM;
    const midY = (from[1] + endY) / 2;
    const ctl = (px: number): Cubic => [from, [from[0], midY], [px, midY], [px, endY]];
    let steps = 2;
    for (const px of xs) steps = Math.max(steps, cubicSteps(ctl(px)));
    g.forEach((id, i) => {
      const b = bs[i] as Block;
      const dy = v < 0 ? line - b.label.y1 : line - b.label.y0;
      merge(out, b, xs[i] as number, dy);
      out.curves.push({
        id,
        from: hub,
        level: 0,
        pts: cubicEven(ctl(xs[i] as number), steps, [from]),
      });
    });
    return { x0: cmx - total / 2, x1: cmx + total / 2 };
  };
  const up = rowOf(plan.N, -1);
  const down = rowOf(plan.S, 1);
  // right and left: fans stacked down the column, their words' near ends on one line past everything above and below
  const colOf = (g: readonly number[], s: number): void => {
    if (g.length === 0) return;
    const bs = g.map((id) => fanOf(id, s));
    const order = s > 0 ? g.map((_, i) => i) : g.map((_, i) => i).reverse(); // up the left, the ring runs bottom to top
    const sky: Sky = new Map();
    const ys = new Array<number>(g.length).fill(0);
    const dxs = new Array<number>(g.length).fill(0);
    for (const i of order) {
      const b = bs[i] as Block;
      const dx = s > 0 ? -b.label.x0 : -b.label.x1;
      let dy = past(sky, b, dx, true);
      if (!Number.isFinite(dy)) dy = 0;
      stack(sky, b, dx, dy, true);
      ys[i] = dy;
      dxs[i] = dx;
    }
    const lo = Math.min(...ys);
    const hi = Math.max(...ys);
    const shiftY = cmy - (lo + hi) / 2;
    const clearX =
      s > 0
        ? Math.max(cb.x1 + 0.5 * EM, up.x1 + 1.2 * EM, down.x1 + 1.2 * EM)
        : Math.min(cb.x0 - 0.5 * EM, up.x0 - 1.2 * EM, down.x0 - 1.2 * EM);
    const turn = Math.min(30 * EM, Math.max(4 * EM, 0.2 * (hi - lo)));
    const line = clearX + s * turn;
    const from: Pt = [s > 0 ? cb.x1 + TREE.from * EM : cb.x0 - TREE.from * EM, cmy];
    const endX = line - s * TREE.end * EM;
    const ctl = (y: number): Cubic => [
      [clearX, cmy],
      [clearX + s * turn * 0.5, cmy],
      [endX - s * turn * 0.5, y],
      [endX, y],
    ];
    let steps = 2;
    for (const y of ys) steps = Math.max(steps, cubicSteps(ctl(y + shiftY)));
    g.forEach((id, i) => {
      const b = bs[i] as Block;
      const dy = (ys[i] as number) + shiftY;
      merge(out, b, line + (dxs[i] as number), dy);
      const pts: Pt[] = [from];
      if (Math.abs(clearX - from[0]) > 0.05 * EM) pts.push([clearX, cmy]);
      out.curves.push({ id, from: hub, level: 0, pts: cubicEven(ctl(dy), steps, pts) });
    });
  };
  colOf(plan.E, 1);
  colOf(plan.W, -1);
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
  return { at, measured, ticks: [], curves: out.curves, box, lone };
}
