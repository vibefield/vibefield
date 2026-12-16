// THE VIEW — how a map lies on its sheet. Pure. The sheet is ONE size (ids.ts `MAP_SIZE`) and the map is endless: what
// joins them is a view, the map's point that stands at the sheet's centre and the size the map is drawn at there.
//
// Lying on the desk a map shows WHOLE (`wholeView`). Opened, the sheet keeps its size and the view is the hand's: it
// pans without end and comes closer about a point, and an idea worked by keys is brought onto the sheet when it is off
// it (`broughtIn`). Points of the sheet are the open extent's units, from its centre (as the desk tells a kind its
// hand's input); points of the map are sheet units, from the centre's word.

import type { Pt } from "./geometry";
import { type Extent, VIEW } from "./law";

/** The map's point at the sheet's centre, and the world units a sheet unit is drawn at. */
export interface View {
  readonly x: number;
  readonly y: number;
  readonly k: number;
}
/** The sheet a view is for, world units. */
export interface SheetSize {
  readonly w: number;
  readonly h: number;
}

const clampK = (k: number): number => Math.min(VIEW.most, Math.max(VIEW.least, k));

/** The whole map on its sheet, its margin kept: never larger than a map's own size. */
export function wholeView(box: Extent, sheet: SheetSize): View {
  const w = Math.max(1, box.x1 - box.x0);
  const h = Math.max(1, box.y1 - box.y0);
  const room = (side: number): number => Math.max(1, side - 2 * VIEW.margin);
  return {
    x: (box.x0 + box.x1) / 2,
    y: (box.y0 + box.y1) / 2,
    k: Math.min(VIEW.own, room(sheet.w) / w, room(sheet.h) / h),
  };
}

/** The view a map opens in: the whole of it — or, when its words would be too small to read, its centre's word at a size they are. */
export const openView = (whole: View, centre: Pt): View =>
  whole.k >= VIEW.legible ? whole : { x: centre[0], y: centre[1], k: VIEW.legible };

/** Between two views: the place along the way, the size in log scale (a map comes closer evenly). */
export function between(a: View, b: View, t: number): View {
  if (t <= 0) return a;
  if (t >= 1) return b;
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    k: Math.exp(Math.log(a.k) + (Math.log(b.k) - Math.log(a.k)) * t),
  };
}

/** The map slid under the sheet by (dx, dy), the sheet's units: a wheel's way (down shows what lies below). */
export const panned = (v: View, dx: number, dy: number): View => ({
  x: v.x + dx / v.k,
  y: v.y + dy / v.k,
  k: v.k,
});

/** Closer (`by` > 1) or further about a point of the sheet: what lies under the point stays under it. */
export function zoomed(v: View, at: Pt, by: number): View {
  const k = clampK(v.k * by);
  return { x: v.x + at[0] / v.k - at[0] / k, y: v.y + at[1] / v.k - at[1] / k, k };
}

/** A point of the sheet in the map, and back. */
export const toMap = (v: View, x: number, y: number): Pt => [v.x + x / v.k, v.y + y / v.k];
export const toSheet = (v: View, x: number, y: number): Pt => [(x - v.x) * v.k, (y - v.y) * v.k];

/** The least slide that puts `box` on the sheet with room round it (one too big for the sheet: its middle). */
export function broughtIn(v: View, box: Extent, sheet: SheetSize): View {
  const along = (lo: number, hi: number, side: number): number => {
    const half = Math.max(0, side / 2 - VIEW.clear);
    if (hi - lo > 2 * half) return (lo + hi) / 2;
    return lo < -half ? lo + half : hi > half ? hi - half : 0;
  };
  const a = toSheet(v, box.x0, box.y0);
  const b = toSheet(v, box.x1, box.y1);
  const dx = along(a[0], b[0], sheet.w);
  const dy = along(a[1], b[1], sheet.h);
  return dx === 0 && dy === 0 ? v : panned(v, dx, dy);
}

/**
 * How a pointer carrying ideas (or drawing the box) at the sheet's edge slides the map: −1 … 1 each way, 0 within the
 * sheet; `zone`: how deep the edge is, the sheet's units.
 */
export function edgePush(at: Pt, sheet: SheetSize, zone: number): Pt {
  const along = (p: number, side: number): number => {
    const past = Math.abs(p) - (side / 2 - zone);
    return past <= 0 ? 0 : Math.sign(p) * Math.min(1, past / zone);
  };
  return [along(at[0], sheet.w), along(at[1], sheet.h)];
}
