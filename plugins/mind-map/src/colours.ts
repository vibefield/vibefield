// A COLOUR A BRANCH (WW-D9 a) — pure. The centre's ideas take hues spread round the wheel, the first a teal and the
// next ones on round it. Each idea's ideas share the middle of its own range, so a branch's sub-branches differ a
// little from each other and never reach a neighbour's hue. A lone first idea (one under the centre, with ideas of its
// own) is the centre's, and its ideas share the wheel. In OKLCH, so every hue is as light as every other: a yellow is
// an ochre, readable on the paper. The centre's letters run through the branches' hues.

import type { RGB } from "@vibefield/plugin-sdk/desk";
import { HUE } from "./law";
import { ideaOf, type MindMap } from "./model";

/** OKLCH to sRGB (0..1), its chroma lowered until sRGB has the colour. */
export function fromOklch(L: number, chroma: number, deg: number): RGB {
  const h = (deg * Math.PI) / 180;
  const enc = (x: number): number => {
    const v = Math.min(1, Math.max(0, x));
    return v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
  };
  for (let c = chroma; ; c = Math.max(0, c - 0.004)) {
    const a = c * Math.cos(h);
    const b = c * Math.sin(h);
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
    const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
    const bl = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
    const inside = [r, g, bl].every((v) => v >= -1e-4 && v <= 1 + 1e-4);
    if (inside || c <= 0) return [enc(r), enc(g), enc(bl)];
  }
}

/** A map's colours: each idea's words and the stroke that reaches it, and the centre's four stops, left to right. */
export interface BranchColours {
  readonly word: Map<number, RGB>;
  readonly line: Map<number, RGB>;
  readonly centre: readonly [RGB, RGB, RGB, RGB];
}

const pair = (p: readonly number[]): readonly [number, number] => [p[0] as number, p[1] as number];

/** The colours of a map's branches (the whole map's: a folded idea's ideas keep theirs). */
export function branchColours(map: MindMap): BranchColours {
  const word = new Map<number, RGB>();
  const line = new Map<number, RGB>();
  const root = map.root;
  const [cl, cc] = pair(HUE.centre);
  const plain = fromOklch(cl, cc, HUE.start);
  if (root === 0 || !map.ideas.has(root))
    return { word, line, centre: [plain, plain, plain, plain] };
  const kids = ideaOf(map, root).kids;
  const first = kids[0];
  const lone =
    kids.length === 1 && first !== undefined && ideaOf(map, first).kids.length > 0 ? first : 0;
  const ring = lone !== 0 ? ideaOf(map, lone).kids : kids;
  const step = 360 / Math.max(1, ring.length);
  const hues: number[] = [];
  const give = (id: number, lo: number, hi: number, depth: number): void => {
    const h = (lo + hi) / 2;
    const ks = ideaOf(map, id).kids;
    const [bl, bc] = pair(HUE.word[Math.min(3, depth - 1)] as readonly number[]);
    const [ll, lc] = pair(HUE.leaf);
    word.set(id, ks.length === 0 && depth > 1 ? fromOklch(ll, lc, h) : fromOklch(bl, bc, h));
    line.set(id, fromOklch(bl, bc, h));
    if (depth === 1) hues.push(h);
    const w = (hi - lo) * HUE.inner;
    const a = h - w / 2;
    ks.forEach((k, j) => {
      give(k, a + (w * j) / ks.length, a + (w * (j + 1)) / ks.length, depth + 1);
    });
  };
  ring.forEach((id, i) => {
    const c = HUE.start - i * step;
    give(id, c - step / 2, c + step / 2, 1);
  });
  const h0 = hues[0] ?? HUE.start;
  const h1 = hues[hues.length - 1] ?? h0;
  const stop = (t: number): RGB => fromOklch(cl, cc, h0 + (h1 - h0) * t);
  return { word, line, centre: [stop(0), stop(1 / 3), stop(2 / 3), stop(1)] };
}
