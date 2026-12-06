// THE COMPASS WEB (WW-D8 a) — a pure function of the ideas and the face: each idea's words laid by the kit's
// `layoutText`, then placed. The centre's ideas go round it (east, west, north, south, then the diagonals), and keep
// their places: a fifth idea never moves the first four. Every other idea's arms point on, away from where it came
// from: one straight on, two at ±45°, three at ±90° and on. An idea whose ideas are leaves writes them as a COLUMN
// off one stroke (WW-D3 a), and a block that would meet one already placed leans a little or moves out along its arm.
// A place is clear when its words meet no word and no stroke already down, and its own strokes cross no word; no word
// is ever laid on another.

import {
  addBox,
  addTick,
  alongBoxes,
  alongTicks,
  type Box,
  boxAt,
  crosses,
  exitOf,
  type Frame,
  frameOf,
  grow,
  hits,
  meets,
  nearBoxes,
  nearTicks,
  type Pt,
  shift,
  span,
} from "./geometry";
import { CLEAR, COUNT_SIZE, EM, GAP, LINE, PITCH, RING, STEP, TICK } from "./law";
import {
  type FaceFor,
  type Laid,
  type LayoutCache,
  type LayoutOptions,
  type Measured,
  measure,
  NOTHING_LAID,
} from "./measure";
import { ideaOf, type MindMap } from "./model";

const rad = (deg: number): number => (deg * Math.PI) / 180;
// screen angles, y down: E 0, S 90, W 180, N 270
/** The centre's ideas take these in order, and keep them (E W N S, then the diagonals, each opposite the last). */
const ROOT_SLOTS = [0, 180, 270, 90, 315, 135, 225, 45] as const;
const SPREAD: Readonly<Record<number, readonly number[]>> = {
  1: [0],
  2: [-45, 45],
  3: [-90, 0, 90],
  4: [-90, -45, 45, 90],
  5: [-90, -45, 0, 45, 90],
  6: [-135, -90, -45, 45, 90, 135],
  7: [-135, -90, -45, 0, 45, 90, 135],
};

/** The directions `n` arms take: round the centre (`inDeg` undefined), or on from the way the idea was reached. */
export function spread(n: number, inDeg: number | undefined): number[] {
  if (inDeg === undefined)
    return Array.from({ length: n }, (_, i) =>
      i < ROOT_SLOTS.length
        ? (ROOT_SLOTS[i] as number)
        : (ROOT_SLOTS[i % 8] as number) + 22.5 * Math.ceil((i - 7) / 8),
    );
  const rel = SPREAD[n] ?? Array.from({ length: n }, (_, i) => -150 + (300 * i) / (n - 1));
  const out = rel.map((r) => inDeg + r);
  // read top to bottom, then left to right (an arm list sorted the way a person reads the page)
  return out.sort((a, b) => {
    const ya = Math.sin(rad(a));
    const yb = Math.sin(rad(b));
    if (Math.abs(ya - yb) > 1e-6) return ya - yb;
    return Math.cos(rad(a)) - Math.cos(rad(b));
  });
}

interface Arm {
  readonly ids: number[];
  readonly branch: boolean;
}
interface Pick {
  readonly dd: Pt;
  readonly r: number;
  readonly strict: boolean;
}

/** Lay the web: each idea's centre and its laid words, the joins, and the box of everything, about the centre's word. */
export function layoutWeb(
  map: MindMap,
  metrics: FaceFor,
  opts: LayoutOptions,
  cache?: LayoutCache,
): Laid {
  if (map.root === 0 || !map.ideas.has(map.root)) return NOTHING_LAID;
  const joins = opts.joins ?? "line";
  const sizeOf = (id: number): number => (ideaOf(map, id).count !== undefined ? COUNT_SIZE : 1);
  const mOf = (id: number): Measured => measure(ideaOf(map, id), metrics, sizeOf(id), cache);
  const boxOf = (id: number, cx: number, cy: number): Box => {
    const m = mOf(id);
    const b = boxAt(m, cx, cy, id);
    if (!ideaOf(map, id).ring) return b;
    // the ring's own reach sideways (strokes.ts `ringStroke`: rx × 1.12 and the pen's width), so no word is laid under
    // it; above and below it may touch a column's neighbours, as rings do on paper
    const sx = ((b.x1 - b.x0) / 2) * 0.12 + RING.padX * EM * m.k * 1.12 + RING.hw * EM;
    return {
      id,
      x0: b.x0 - sx,
      y0: b.y0 - RING.padY * EM * m.k * 0.6,
      x1: b.x1 + sx,
      y1: b.y1 + RING.padY * EM * m.k * 0.6,
    };
  };
  const loose = joins === "none" ? 1.2 : 1;
  const gap = GAP.x * EM * loose;
  const gapY = GAP.y * EM * loose;
  const mx = CLEAR.x * EM;
  const my = CLEAR.y * EM;
  const gr = 0.06 * EM;

  // the arms of an idea: an idea with ideas of its own is its own arm; leaves run in lists (a `brk` starts another),
  // unless every idea is to have its own (WW-D3 b); the centre's ideas are always each their own
  const armsOf = (id: number, depth: number): Arm[] => {
    const arms: Arm[] = [];
    let list: Arm | undefined;
    for (const k of ideaOf(map, id).kids) {
      const kid = ideaOf(map, k);
      const own = depth === 0 || opts.lists === "each" || kid.kids.length > 0;
      if (own) {
        arms.push({ ids: [k], branch: true });
        list = undefined;
        continue;
      }
      if (list === undefined || kid.brk) {
        list = { ids: [], branch: false };
        arms.push(list);
      }
      list.ids.push(k);
    }
    return arms;
  };

  // a list's column in its own frame, its anchor word (the one the stroke meets) at 0, 0; an idea that wraps to more
  // lines takes their room, so a long one never runs into the next
  const column = (ids: readonly number[], deg: number): Frame => {
    const d: Pt = [Math.cos(rad(deg)), Math.sin(rad(deg))];
    const sideways = Math.abs(d[0]) > 0.9;
    const ms = ids.map(mOf);
    const anchor = sideways ? Math.floor((ids.length - 1) / 2) : 0;
    const dir = sideways ? 1 : d[1] < 0 ? -1 : 1;
    const ys = [0];
    for (let i = 1; i < ids.length; i += 1)
      ys.push(
        (ys[i - 1] as number) +
          Math.max(PITCH * EM, ((ms[i - 1] as Measured).h + (ms[i] as Measured).h) / 2 + 0.1 * EM),
      );
    const words = ids.map((id, i) => ({
      id,
      cx: 0,
      cy: ((ys[i] as number) - (ys[anchor] as number)) * dir,
    }));
    return frameOf(
      words,
      words.map((w) => boxOf(w.id, 0, w.cy)),
      [],
      ids[anchor] as number,
    );
  };

  // an idea and everything under it, in its own frame: its word at 0, 0
  const subtree = (id: number, inDeg: number | undefined, depth: number): Frame => {
    const mine = boxOf(id, 0, 0);
    const out = frameOf([{ id, cx: 0, cy: 0 }], [mine], [], id);
    const arms = armsOf(id, depth);
    const angles = spread(arms.length, inDeg);
    arms.forEach((arm, i) => {
      const deg = angles[i] as number;
      const laidAt = new Map<number, { block: Frame; ab: Box }>();
      const lay = (dg: number): { block: Frame; ab: Box } => {
        const key = Math.round((((dg % 360) + 360) % 360) * 8);
        let had = laidAt.get(key);
        if (had === undefined) {
          const b = arm.branch ? subtree(arm.ids[0] as number, dg, depth + 1) : column(arm.ids, dg);
          had = { block: b, ab: b.boxes[b.words.findIndex((w) => w.id === b.anchor)] as Box };
          laidAt.set(key, had);
        }
        return had;
      };
      let { block, ab } = lay(deg);
      // the push's step: a quarter em, longer for a big block (a branch of hundreds moves a little more a step)
      const ext = Math.max(block.bbox.x1 - block.bbox.x0, block.bbox.y1 - block.bbox.y0);
      const step = Math.max(STEP * EM, ext / 48);
      // the least distance that clears my word along the arm by the gap, then out until nothing placed is met
      const wA = mine.x1 - mine.x0;
      const hA = mine.y1 - mine.y0;
      const reachAt = (dd: Pt): number => {
        const wB = ab.x1 - ab.x0;
        const hB = ab.y1 - ab.y0;
        const rx =
          Math.abs(dd[0]) > 1e-6
            ? (gap + (wA + wB) / 2) / Math.abs(dd[0])
            : Number.POSITIVE_INFINITY;
        const ry =
          Math.abs(dd[1]) > 1e-6
            ? (gapY + (hA + hB) / 2) / Math.abs(dd[1])
            : Number.POSITIVE_INFINITY;
        return Math.min(rx, ry);
      };
      // the least push along dd that parts box s from o with the clearance (no smaller push parts them)
      const pushOut = (s: Box, o: Box, dd: Pt): number => {
        let t = Number.POSITIVE_INFINITY;
        if (dd[0] > 1e-6) t = Math.min(t, (o.x1 + mx - s.x0) / dd[0]);
        if (dd[0] < -1e-6) t = Math.min(t, (s.x1 - o.x0 + mx) / -dd[0]);
        if (dd[1] > 1e-6) t = Math.min(t, (o.y1 + my - s.y0) / dd[1]);
        if (dd[1] < -1e-6) t = Math.min(t, (s.y1 - o.y0 + my) / -dd[1]);
        return Number.isFinite(t) && t > 0 ? t : 0;
      };
      // a place is clear when the block meets no word and no stroke already down, its own strokes cross no word, and
      // (strict) the gap's line, from my word's edge to the anchor's, crosses no word and no stroke. Answers true, or
      // how much further out along dd the first word it met would be cleared (0: a step)
      const clearAt = (dd: Pt, r: number, strict: boolean): true | number => {
        const dx = dd[0] * r;
        const dy = dd[1] * r;
        const bb = block.bbox;
        const ob = out.bbox;
        // only the block's words and strokes where its box meets the frame's can meet anything
        const ix0 = Math.max(bb.x0 + dx, ob.x0) - mx - gr;
        const ix1 = Math.min(bb.x1 + dx, ob.x1) + mx + gr;
        const iy0 = Math.max(bb.y0 + dy, ob.y0) - my - gr;
        const iy1 = Math.min(bb.y1 + dy, ob.y1) + my + gr;
        if (ix0 <= ix1 && iy0 <= iy1) {
          let push = -1;
          const test = (b: Box): boolean => {
            const sb: Box = {
              id: b.id,
              x0: b.x0 + dx,
              y0: b.y0 + dy,
              x1: b.x1 + dx,
              y1: b.y1 + dy,
            };
            let met: Box | undefined;
            if (
              nearBoxes(out.space, sb.x0, sb.y0, sb.x1, sb.y1, (o) => {
                if (hits(sb, o)) {
                  met = o;
                  return true;
                }
                return false;
              })
            ) {
              push = pushOut(sb, met as unknown as Box, dd);
              block.lastMet = b;
              return true;
            }
            const sg = grow(sb, gr);
            if (nearTicks(out.space, sb.x0, sb.y0, sb.x1, sb.y1, (t) => crosses(t.a, t.b, sg))) {
              push = 0;
              block.lastMet = b;
              return true;
            }
            return false;
          };
          // the word met last time first: a block moving out meets the same word for a few steps
          if (block.lastMet !== undefined && test(block.lastMet)) return push;
          if (nearBoxes(block.space, ix0 - dx, iy0 - dy, ix1 - dx, iy1 - dy, test)) return push;
          if (
            nearTicks(block.space, ix0 - dx, iy0 - dy, ix1 - dx, iy1 - dy, (t) => {
              const a: Pt = [t.a[0] + dx, t.a[1] + dy];
              const b: Pt = [t.b[0] + dx, t.b[1] + dy];
              return alongBoxes(out.space, a, b, (o) => crosses(a, b, o));
            })
          )
            return 0;
        }
        if (!strict || joins === "none") return true;
        const s0 = exitOf(mine, dd) + 0.08 * EM;
        const s1 = r - exitOf(ab, dd) - 0.08 * EM;
        if (s1 <= s0) return true;
        const A: Pt = [dd[0] * s0, dd[1] * s0];
        const B: Pt = [dd[0] * s1, dd[1] * s1];
        if (alongBoxes(out.space, A, B, (o) => o.id !== id && crosses(A, B, o))) return 0;
        const A2: Pt = [A[0] - dx, A[1] - dy];
        const B2: Pt = [B[0] - dx, B[1] - dy];
        if (alongBoxes(block.space, A2, B2, (o) => o.id !== block.anchor && crosses(A2, B2, o)))
          return 0;
        if (alongTicks(out.space, A, B, (t) => meets(A, B, t.a, t.b))) return 0;
        return true;
      };
      // where it goes, in widening searches: straight on with a short push; then leaning up to 32° (the nearest clear
      // place in the cone, the least lean first at each distance). The centre's own ideas may go anywhere round it:
      // past a short cone they take the nearest clear place in any direction, each direction laid for itself. Then the
      // cone again with its stroke allowed across a word (the stroke then keeps to the clear stretch), then leaning up
      // to 64°. A word is never laid on another: past all of these, it goes straight out until clear.
      const r0 = reachAt([Math.cos(rad(deg)), Math.sin(rad(deg))]);
      const dirOf = (lean: number): Pt => [Math.cos(rad(deg + lean)), Math.sin(rad(deg + lean))];
      const baseOf = (dd: Pt): number => Math.max(reachAt(dd), r0);
      /** The first clear step along dd from `base`, before step `most` (a met word skips the steps it still covers), or -1. */
      const firstClear = (dd: Pt, base: number, most: number, strict: boolean): number => {
        for (let n = 0; n < most; ) {
          const res = clearAt(dd, base + n * step, strict);
          if (res === true) return n;
          n += Math.max(1, Math.ceil(res / step - 1e-9));
        }
        return -1;
      };
      /** The nearest clear place over `leans` within `most` steps: the least step, then the earliest lean. */
      const search = (
        leans: readonly number[],
        most: number,
        strict: boolean,
      ): Pick | undefined => {
        let best: (Pick & { readonly n: number }) | undefined;
        for (const lean of leans) {
          const dd = dirOf(lean);
          const n = firstClear(dd, baseOf(dd), best === undefined ? most : best.n, strict);
          if (n >= 0 && (best === undefined || n < best.n))
            best = { n, dd, r: baseOf(dd) + n * step, strict };
        }
        return best;
      };
      const cone = [0, 16, -16, 32, -32];
      let pick = search([0], 6, true) ?? search(cone, depth === 0 ? 12 : 120, true);
      if (pick === undefined && depth === 0) {
        // every direction round the centre, the least turn first, scored by its nearest clear place plus the turn. The
        // block as laid for its slot answers first, for all 24; the best few are then laid for themselves and scored
        // again (a branch of hundreds is laid four times, not twenty-four)
        const slot = { block, ab };
        const scored: { dg: number; dd: Pt; cost: number; score: number }[] = [];
        for (let k = 0; k < 24; k += 1) {
          const dg = deg + 15 * k;
          const dd: Pt = [Math.cos(rad(dg)), Math.sin(rad(dg))];
          const cost = (Math.min(15 * k, 360 - 15 * k) / 45) * 0.5 * EM;
          const rr = reachAt(dd);
          const n = firstClear(dd, rr, 60, true);
          if (n >= 0) scored.push({ dg, dd, cost, score: rr + n * step + cost });
        }
        scored.sort((p, q) => p.score - q.score);
        let best: (Pick & { block: Frame; ab: Box; score: number }) | undefined;
        for (const c of scored.slice(0, 4)) {
          ({ block, ab } = lay(c.dg));
          const rr = reachAt(c.dd);
          const most =
            best === undefined ? 60 : Math.min(60, Math.ceil((best.score - c.cost - rr) / step));
          const n = most > 0 ? firstClear(c.dd, rr, most, true) : -1;
          if (n >= 0)
            best = {
              dd: c.dd,
              r: rr + n * step,
              block,
              ab,
              score: rr + n * step + c.cost,
              strict: true,
            };
        }
        if (best !== undefined) {
          pick = best;
          block = best.block;
          ab = best.ab;
        } else ({ block, ab } = slot);
      }
      if (pick === undefined)
        pick =
          search(cone, 160, false) ?? search([0, 16, -16, 32, -32, 48, -48, 64, -64], 240, false);
      if (pick === undefined) {
        // straight out until clear: past every word the frame holds it always is
        const dd = dirOf(0);
        const base = baseOf(dd);
        const n = firstClear(dd, base, 1e7, false);
        pick = { dd, r: base + Math.max(0, n) * step, strict: false };
      }
      const d = pick.dd;
      const r = pick.r;
      const dx = d[0] * r;
      const dy = d[1] * r;
      for (const w of block.words) out.words.push({ id: w.id, cx: w.cx + dx, cy: w.cy + dy });
      for (const b of block.boxes) addBox(out, shift(b, dx, dy), true);
      for (const t of block.ticks)
        addTick(
          out,
          { id: t.id, a: [t.a[0] + dx, t.a[1] + dy], b: [t.b[0] + dx, t.b[1] + dy] },
          true,
        );
      // the join: in the gap between my word and the anchor's, along the line between their centres
      const ex = exitOf(mine, d);
      const en = exitOf(ab, d);
      const free = r - ex - en;
      if (joins !== "none" && free > 0) {
        const m = (joins === "line" ? LINE.margin : TICK.margin) * EM;
        let s0 = ex + m;
        let s1 = r - en - m;
        if (!pick.strict && s1 > s0) {
          // a crowded web's last resort, a word across the line: the stroke keeps to the clear stretch nearest the new word
          const A: Pt = [d[0] * s0, d[1] * s0];
          const B: Pt = [d[0] * s1, d[1] * s1];
          const blocked: [number, number][] = [];
          alongBoxes(out.space, A, B, (o) => {
            if (o.id === id || o.id === block.anchor) return false;
            const sp = span(A, B, grow(o, 0.1 * EM));
            if (sp !== null) blocked.push(sp);
            return false;
          });
          blocked.sort((p, q) => p[0] - q[0]);
          const clear: [number, number][] = [];
          let t = 0;
          for (const [b0, b1] of blocked) {
            if (b0 > t) clear.push([t, b0]);
            t = Math.max(t, b1);
          }
          if (t < 1) clear.push([t, 1]);
          const len = s1 - s0;
          const ok = clear.filter(([c0, c1]) => (c1 - c0) * len >= 0.35 * EM);
          const last = ok[ok.length - 1];
          if (last !== undefined) {
            const n0 = s0 + last[0] * len;
            s1 = s0 + last[1] * len;
            s0 = n0;
          }
        }
        // a tick is short; in a longer gap (a pushed block) it grows a little, so it still reaches across
        const room = s1 - s0;
        const want = Math.min(room, Math.max(TICK.len * EM, Math.min(room * 0.6, 1.5 * EM)));
        if (joins !== "line" && room > want) {
          const mid = (s0 + s1) / 2;
          s0 = mid - want / 2;
          s1 = mid + want / 2;
        }
        if (s1 - s0 > 2)
          addTick(
            out,
            { id: block.anchor, a: [d[0] * s0, d[1] * s0], b: [d[0] * s1, d[1] * s1] },
            true,
          );
      }
    });
    return out;
  };

  const laid = subtree(map.root, undefined, 0);
  const measured = new Map<number, Measured>();
  const at = new Map<number, Pt>();
  for (const w of laid.words) {
    at.set(w.id, [w.cx, w.cy]);
    measured.set(w.id, mOf(w.id));
  }
  let x0 = Number.POSITIVE_INFINITY;
  let y0 = Number.POSITIVE_INFINITY;
  let x1 = Number.NEGATIVE_INFINITY;
  let y1 = Number.NEGATIVE_INFINITY;
  for (const b of laid.boxes) {
    x0 = Math.min(x0, b.x0);
    y0 = Math.min(y0, b.y0);
    x1 = Math.max(x1, b.x1);
    y1 = Math.max(y1, b.y1);
  }
  return { at, measured, ticks: laid.ticks, curves: [], box: { x0, y0, x1, y1 }, lone: 0 };
}
