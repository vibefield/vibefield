// A map LAID by its shape (WW-D10: a tree of long curves, or a web of words round the centre), and what a test and
// the README's numbers ask of a layout (`checkLaid`). Pure.

import { crosses, meets, type Pt } from "./geometry";
import type { MapShape } from "./ids";
import { EM, type Extent } from "./law";
import { layoutTree } from "./layout-tree";
import { layoutWeb } from "./layout-web";
import type { FaceFor, Laid, LayoutCache, LayoutOptions } from "./measure";
import type { MindMap } from "./model";

/** Lay `map` (a view: `viewOf`) as `shape`. */
export function layoutMap(
  map: MindMap,
  metrics: FaceFor,
  shape: MapShape,
  opts: LayoutOptions,
  cache?: LayoutCache,
): Laid {
  return shape === "web"
    ? layoutWeb(map, metrics, opts, cache)
    : layoutTree(map, metrics, opts, cache);
}

/** A curve's length along its points. */
export function curveLength(pts: readonly Pt[]): number {
  let n = 0;
  for (let i = 1; i < pts.length; i += 1) {
    const p = pts[i - 1] as Pt;
    const q = pts[i] as Pt;
    n += Math.hypot(q[0] - p[0], q[1] - p[1]);
  }
  return n;
}

/** What is wrong with a laid map: words laid on words, strokes through a word (but the two they join), strokes that cross. */
export interface LaidCheck {
  readonly over: number;
  readonly through: number;
  readonly cross: number;
  readonly strokes: number;
}

/** Count a laid map's faults, on a grid of 4 em cells (a map of thousands is checked in a few ms). */
export function checkLaid(map: MindMap, laid: Laid): LaidCheck {
  const CELL = 4 * EM;
  const key = (c: number, r: number): number => (c + 32768) * 65536 + (r + 32768);
  const boxes: (Extent & { id: number })[] = [];
  for (const [id, c] of laid.at) {
    const m = laid.measured.get(id);
    if (m !== undefined)
      boxes.push({
        id,
        x0: c[0] - m.w / 2,
        y0: c[1] - m.h / 2,
        x1: c[0] + m.w / 2,
        y1: c[1] + m.h / 2,
      });
  }
  const file = (g: Map<number, number[]>, i: number, e: Extent): void => {
    for (let c = Math.floor(e.x0 / CELL); c <= Math.floor(e.x1 / CELL); c += 1)
      for (let r = Math.floor(e.y0 / CELL); r <= Math.floor(e.y1 / CELL); r += 1) {
        const k = key(c, r);
        let list = g.get(k);
        if (list === undefined) {
          list = [];
          g.set(k, list);
        }
        list.push(i);
      }
  };
  const grid = new Map<number, number[]>();
  boxes.forEach((b, i) => {
    file(grid, i, b);
  });
  let over = 0;
  let through = 0;
  let cross = 0;
  const pairs = new Set<number>();
  for (const list of grid.values())
    for (let a = 0; a < list.length; a += 1)
      for (let b = a + 1; b < list.length; b += 1) {
        const ia = list[a] as number;
        const ib = list[b] as number;
        const k = ia * 1e6 + ib;
        if (pairs.has(k)) continue;
        pairs.add(k);
        const p = boxes[ia] as Extent;
        const q = boxes[ib] as Extent;
        if (p.x0 < q.x1 && q.x0 < p.x1 && p.y0 < q.y1 && q.y0 < p.y1) over += 1;
      }
  interface Seg {
    readonly ci: number;
    readonly id: number;
    readonly from: number;
    readonly a: Pt;
    readonly b: Pt;
  }
  const segs: Seg[] = [];
  laid.curves.forEach((c, ci) => {
    for (let i = 1; i < c.pts.length; i += 1)
      segs.push({ ci, id: c.id, from: c.from, a: c.pts[i - 1] as Pt, b: c.pts[i] as Pt });
  });
  laid.ticks.forEach((t, ti) => {
    const parent = map.ideas.get(t.id)?.parent ?? 0;
    segs.push({ ci: laid.curves.length + ti, id: t.id, from: parent, a: t.a, b: t.b });
  });
  const sgrid = new Map<number, number[]>();
  segs.forEach((g, i) => {
    const e: Extent = {
      x0: Math.min(g.a[0], g.b[0]),
      y0: Math.min(g.a[1], g.b[1]),
      x1: Math.max(g.a[0], g.b[0]),
      y1: Math.max(g.a[1], g.b[1]),
    };
    file(sgrid, i, e);
    const hit = new Set<number>();
    for (let c = Math.floor(e.x0 / CELL); c <= Math.floor(e.x1 / CELL); c += 1)
      for (let r = Math.floor(e.y0 / CELL); r <= Math.floor(e.y1 / CELL); r += 1)
        for (const j of grid.get(key(c, r)) ?? []) {
          const o = boxes[j] as Extent & { id: number };
          if (hit.has(j) || o.id === g.id || o.id === g.from) continue;
          hit.add(j);
          if (crosses(g.a, g.b, o)) through += 1;
        }
  });
  const seen = new Set<number>();
  for (const list of sgrid.values())
    for (let a = 0; a < list.length; a += 1)
      for (let b = a + 1; b < list.length; b += 1) {
        const ia = list[a] as number;
        const ib = list[b] as number;
        const p = segs[ia] as Seg;
        const q = segs[ib] as Seg;
        if (p.ci === q.ci) continue;
        const k = Math.min(ia, ib) * 1e7 + Math.max(ia, ib);
        if (seen.has(k)) continue;
        seen.add(k);
        if (meets(p.a, p.b, q.a, q.b)) cross += 1;
      }
  return { over, through, cross, strokes: laid.curves.length + laid.ticks.length };
}
