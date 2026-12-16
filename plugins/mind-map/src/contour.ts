// THE CONTOUR — what is selected, as ONE shape. Pure: which ideas and which branches the contour goes round. The shape
// itself is the shader's (sheet.wgsl): every piece here lays a soft field, the fields are summed, and the contour is
// drawn where the sum crosses a half — so pieces that touch are one shape, with no seam between them.
//
// The pieces are the ideas selected and what JOINS them: the stroke from an idea to the idea it stands under, when both
// are selected; the strokes of ideas side by side, back to where they part, when the idea over them is not, and what
// lies between two of those whose words are gone round as one, so no hole is left there; and where no stroke is drawn
// (a leaf in a list), a neck to the one before it in the list that is selected, or to the idea over them, down the
// list's margin when others lie between: the contour goes round no word that is not selected. While ideas are carried,
// the pieces are everything carried, and the place they would drop.
//
// It stands well clear of the words it goes round (2026-12-16): up and down as far as their size asks, and where a word
// that is not selected is nearer than that, short of it (`roomOf`).

import type { RGB } from "@vibefield/plugin-sdk/desk";
import type { SessionLook } from "./editor";
import type { Pt } from "./geometry";
import { CONTOUR, EM, type Extent, LINE, TREE } from "./law";
import type { Laid } from "./measure";
import { countOf, isCount, type MapView } from "./model";

/** A piece's colour: one of its own, the centre's run of them, or the pencil's (undefined). */
export type ContourInk = RGB | "centre" | undefined;

/** A piece round an idea's words: its box with the room round it (sheet units). */
export interface WordPiece {
  readonly key: string;
  readonly kind: "words";
  readonly box: Extent;
  /** Clear of the words across, and up and down, sheet units. */
  readonly pad: Pt;
  readonly ink: ContourInk;
}
/** A piece along a stroke, or a neck between two words: its points, and how far it stands off them. */
export interface LinePiece {
  readonly key: string;
  readonly kind: "line";
  readonly pts: readonly Pt[];
  readonly radius: number;
  readonly ink: ContourInk;
}
export type ContourPiece = WordPiece | LinePiece;

/** What a contour is made from: the map as laid and as shown now. */
export interface ContourFrom {
  readonly view: MapView;
  readonly laid: Laid;
  /** An idea's words as shown now, with the size they are written at. */
  readonly boxOf: (id: number) => (Extent & { readonly k: number }) | undefined;
  /** The stroke that reaches an idea, as shown now (its points from the idea it leaves). */
  readonly strokeOf: (id: number) => readonly Pt[] | undefined;
  readonly inkOf: (id: number) => ContourInk;
}

/** The ideas a session's contour goes round. */
export function heldIdeas(s: SessionLook): ReadonlySet<number> {
  if (s.drag !== undefined) return s.drag.moving;
  if (s.box !== undefined) return new Set(s.box.ids);
  return s.picked;
}

/** The nearest points of two boxes (their middle, where they face each other). */
export function neck(a: Extent, b: Extent): readonly [Pt, Pt] {
  const along = (a0: number, a1: number, b0: number, b1: number): readonly [number, number] => {
    if (a1 < b0) return [a1, b0];
    if (b1 < a0) return [a0, b1];
    const mid = (Math.max(a0, b0) + Math.min(a1, b1)) / 2;
    return [mid, mid];
  };
  const [ax, bx] = along(a.x0, a.x1, b.x0, b.x1);
  const [ay, by] = along(a.y0, a.y1, b.y0, b.y1);
  return [
    [ax, ay],
    [bx, by],
  ];
}

/**
 * The way from a word to one further down its list, past the words between that are not selected: down the list's margin,
 * on the side its words line up on.
 */
export function margin(
  a: Extent,
  b: Extent,
  between: readonly Extent[],
  off: number,
): readonly Pt[] {
  const all = [b, ...between];
  const lefts = all.map((x) => x.x0);
  const rights = all.map((x) => x.x1);
  const spread = (v: readonly number[]): number => Math.max(...v) - Math.min(...v);
  const left = spread(lefts) <= spread(rights);
  const x = left ? Math.min(...lefts) - off : Math.max(...rights) + off;
  const mid = (b.y0 + b.y1) / 2;
  const down = b.y0 > a.y0;
  // it leaves the first word at its near foot, inside it, and reaches the second at its middle, from the side
  const from: Pt = [Math.min(a.x1, Math.max(a.x0, x)), down ? a.y1 : a.y0];
  const turn = Math.min(2 * off, Math.abs(mid - from[1]) / 2);
  return [
    from,
    [x, from[1] + (down ? turn : -turn)],
    [x, mid - (down ? turn : -turn)],
    [left ? b.x0 : b.x1, mid],
  ];
}

const gapOf = (a: Extent, b: Extent): number => {
  const [p, q] = neck(a, b);
  return Math.hypot(p[0] - q[0], p[1] - q[1]);
};

type Shown = Extent & { readonly k: number };

/**
 * How much further off the contour may stand above and below a word than its own clearance `pad`: as far as the word's
 * size asks, and short of the nearest of `others` (down the sheet by their tops, the tallest of them `tall`).
 */
export function roomOf(b: Shown, pad: Pt, others: readonly Extent[], tall: number): Pt {
  const want = CONTOUR.room.own * EM * b.k;
  const clear = pad[1] + CONTOUR.room.short * EM * b.k;
  const reach = want + clear;
  let lo = 0;
  for (let hi = others.length; lo < hi; ) {
    const mid = (lo + hi) >> 1;
    if ((others[mid] as Extent).y0 < b.y0 - reach - tall) lo = mid + 1;
    else hi = mid;
  }
  let up = want;
  let down = want;
  for (let i = lo; i < others.length; i += 1) {
    const o = others[i] as Extent;
    if (o.y0 > b.y1 + reach) break;
    if (o.x1 < b.x0 - pad[0] || o.x0 > b.x1 + pad[0]) continue;
    if (o.y0 + o.y1 < b.y0 + b.y1) up = Math.min(up, b.y0 - o.y1 - clear);
    else down = Math.min(down, o.y0 - b.y1 - clear);
  }
  return [Math.max(0, up), Math.max(0, down)];
}

/** How far the contour stands off a stroke that reaches an idea of size `k`, sheet units. */
const along = (k: number): number =>
  (CONTOUR.line + Math.min(LINE.hw, TREE.hw[2])) * EM * Math.max(0.8, Math.min(1.4, k));

/**
 * What lies between two strokes side by side, the one to `a` and the one to `b`: the line half way between them, from
 * where they are too far apart to be one by themselves. Undefined where nothing need be filled: they leave from two
 * places, or their words stand so far apart that the contour goes round each.
 */
function webOf(
  p: readonly Pt[],
  q: readonly Pt[],
  a: Shown,
  b: Shown,
): { readonly pts: readonly Pt[]; readonly radius: number } | undefined {
  const [p0, q0] = [p[0], q[0]];
  if (p0 === undefined || q0 === undefined || p.length !== q.length) return undefined;
  if (Math.hypot(p0[0] - q0[0], p0[1] - q0[1]) >= CONTOUR.meet * EM) return undefined;
  const k = Math.min(a.k, b.k);
  if (gapOf(a, b) > 2 * (CONTOUR.words.y + CONTOUR.room.own) * EM * k) return undefined;
  // (siblings' curves are flattened in the same steps: their points pair up)
  const pts: Pt[] = [];
  let apart = 0;
  p.forEach((u, i) => {
    const v = q[i] as Pt;
    apart = Math.hypot(u[0] - v[0], u[1] - v[1]);
    if (apart >= CONTOUR.fill.from * along(k)) pts.push([(u[0] + v[0]) / 2, (u[1] + v[1]) / 2]);
  });
  return pts.length < 2 ? undefined : { pts, radius: CONTOUR.fill.of * apart };
}

/** The pieces of a session's contour. */
export function contourOf(from: ContourFrom, s: SessionLook): ContourPiece[] {
  const ideas = from.view.ideas;
  const held = heldIdeas(s);
  const out: ContourPiece[] = [];
  const parentOf = (id: number): number =>
    isCount(id) ? countOf(id) : (ideas.get(id)?.parent ?? 0);
  // the words the contour must stand short of (what is carried is lifted over them all)
  const others: Shown[] = [];
  let tall = 0;
  if (s.drag === undefined && held.size > 0)
    for (const id of from.laid.at.keys()) {
      const b = held.has(id) ? undefined : from.boxOf(id);
      if (b === undefined) continue;
      others.push(b);
      tall = Math.max(tall, b.y1 - b.y0);
    }
  others.sort((a, b) => a.y0 - b.y0);
  const words = (key: string, id: number, ink: ContourInk): void => {
    const b = from.boxOf(id);
    if (b === undefined) return;
    const ring = ideas.get(id)?.ring === true ? CONTOUR.ring : 0;
    const pad: Pt = [(CONTOUR.words.x + ring) * EM * b.k, (CONTOUR.words.y + ring) * EM * b.k];
    const [up, down] = roomOf(b, pad, others, tall);
    const box: Extent = { x0: b.x0, y0: b.y0 - up, x1: b.x1, y1: b.y1 + down };
    out.push({ key, kind: "words", box, pad, ink });
  };
  // the ideas side by side that are held, by the idea over them
  const families = new Map<number, number[]>();
  for (const id of held) {
    if (from.boxOf(id) === undefined) continue;
    const p = parentOf(id);
    const f = families.get(p);
    if (f === undefined) families.set(p, [id]);
    else f.push(id);
  }
  for (const id of held) {
    const box = from.boxOf(id);
    if (box === undefined) continue;
    words(`w:${id}`, id, from.inkOf(id));
    const p = parentOf(id);
    if (p === 0) continue;
    const under = held.has(p) ? from.boxOf(p) : undefined;
    const stroke = from.strokeOf(id);
    if (stroke !== undefined) {
      // with the idea over it; or, that one not held, back to where its stroke parts from another's beside it
      const root = stroke[0];
      const meets = (x: number): boolean => {
        const o = x === id ? undefined : from.strokeOf(x)?.[0];
        return (
          o !== undefined &&
          root !== undefined &&
          Math.hypot(o[0] - root[0], o[1] - root[1]) < CONTOUR.meet * EM
        );
      };
      if (under !== undefined || (s.drag === undefined && (families.get(p) ?? []).some(meets)))
        out.push({
          key: `l:${id}`,
          kind: "line",
          pts: stroke,
          radius: along(box.k),
          ink: from.inkOf(id),
        });
      const kids = ideas.get(p)?.kids ?? [];
      const next = kids[kids.indexOf(id) + 1];
      const beside = next === undefined || !held.has(next) ? undefined : from.boxOf(next);
      const far = next === undefined ? undefined : from.strokeOf(next);
      const web =
        beside === undefined || far === undefined ? undefined : webOf(stroke, far, box, beside);
      if (web !== undefined)
        out.push({ key: `f:${id}`, kind: "line", ...web, ink: from.inkOf(id) });
      continue;
    }
    // no stroke reaches it (a leaf in a list): a neck to the one before it in the list that is held, or to the idea over
    // them — straight when they are next to each other, down the list's margin past the ones between that are not
    const list = (ideas.get(p)?.kids ?? []).filter((x) => from.strokeOf(x) === undefined);
    const at = list.indexOf(id);
    let before = at - 1;
    while (before >= 0 && !held.has(list[before] as number)) before -= 1;
    const near = before >= 0 ? from.boxOf(list[before] as number) : under;
    if (near === undefined) continue;
    const passed = at < 0 ? [] : list.slice(before + 1, at);
    const between = passed
      .map(from.boxOf)
      .filter((b): b is Extent & { k: number } => b !== undefined);
    const next = between.length === 0;
    const radius = along(box.k) * (next ? CONTOUR.neck : CONTOUR.lane);
    out.push({
      key: `l:${id}`,
      kind: "line",
      pts: next ? neck(near, box) : margin(near, box, between, 1.6 * radius),
      radius,
      ink: from.inkOf(id),
    });
  }
  // where what is carried would drop: round the idea it would go under, reaching to what is carried; or a bead between
  const d = s.drag;
  const over = d?.over;
  const target = over === undefined ? undefined : from.boxOf(over.id);
  const lead = d?.ids[0];
  if (d !== undefined && over !== undefined && target !== undefined && lead !== undefined) {
    const carried = from.boxOf(lead);
    let place: Extent = target;
    if (over.where === "under") words("w:over", over.id, from.inkOf(over.id));
    else {
      const h = CONTOUR.bead * EM * target.k;
      // the lines of a list lie close: the bead is on the edge between two of them
      const y = over.where === "before" ? target.y0 : target.y1;
      place = { x0: target.x0, x1: target.x1, y0: y - h / 2, y1: y + h / 2 };
      out.push({
        key: "w:over",
        kind: "words",
        box: place,
        pad: [h / 2, h / 2],
        ink: from.inkOf(over.id),
      });
    }
    if (carried !== undefined)
      out.push({
        key: "l:over",
        kind: "line",
        pts: neck(place, carried),
        radius: along(target.k) * CONTOUR.neck,
        ink: from.inkOf(over.id),
      });
  }
  return out;
}

/** What joins two ideas: the stroke between them, or a neck when they lie close: the way the contour takes from one to the other. */
export function joinOf(from: ContourFrom, a: number, b: number): LinePiece | undefined {
  const ideas = from.view.ideas;
  const parentOf = (id: number): number =>
    isCount(id) ? countOf(id) : (ideas.get(id)?.parent ?? 0);
  const child = parentOf(b) === a ? b : parentOf(a) === b ? a : 0;
  const boxA = from.boxOf(a);
  const boxB = from.boxOf(b);
  if (boxA === undefined || boxB === undefined) return undefined;
  const k = Math.min(boxA.k, boxB.k);
  const ink = from.inkOf(child === 0 ? b : child);
  const pts = child === 0 ? undefined : from.strokeOf(child);
  if (pts === undefined && gapOf(boxA, boxB) > CONTOUR.leap * EM * Math.max(boxA.k, boxB.k))
    return undefined;
  return {
    key: `way:${a}:${b}`,
    kind: "line",
    pts: pts ?? neck(boxA, boxB),
    radius: along(k) * (pts === undefined ? CONTOUR.neck : 1),
    ink,
  };
}

/** The box a contour's pieces cover, sheet units. */
export function contourBox(pieces: readonly ContourPiece[]): Extent | undefined {
  if (pieces.length === 0) return undefined;
  const box = {
    x0: Number.POSITIVE_INFINITY,
    y0: Number.POSITIVE_INFINITY,
    x1: Number.NEGATIVE_INFINITY,
    y1: Number.NEGATIVE_INFINITY,
  };
  const take = (x0: number, y0: number, x1: number, y1: number): void => {
    box.x0 = Math.min(box.x0, x0);
    box.y0 = Math.min(box.y0, y0);
    box.x1 = Math.max(box.x1, x1);
    box.y1 = Math.max(box.y1, y1);
  };
  for (const p of pieces) {
    if (p.kind === "words")
      take(
        p.box.x0 - 2 * p.pad[0],
        p.box.y0 - 2 * p.pad[0],
        p.box.x1 + 2 * p.pad[0],
        p.box.y1 + 2 * p.pad[0],
      );
    else
      for (const [x, y] of p.pts)
        take(x - 2 * p.radius, y - 2 * p.radius, x + 2 * p.radius, y + 2 * p.radius);
  }
  return box;
}
