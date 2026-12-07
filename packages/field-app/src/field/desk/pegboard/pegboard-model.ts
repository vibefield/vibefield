import type { TrayCategory } from "@vibecook/ice";
import { specimenFit } from "@vibecook/ice/kernel";

// THE PEGBOARD'S MODEL (DK-13; DESIGN.md §8 "The pegboard — Objects, behind the line"; R14, R19, P3c) — pure: what the
// filters offer and where they stand in the board's clear header band, and where the specimens hang (the listbox's
// options, and the row above or below for ↑ ↓). The keyboard's focus, its ← → walk, its scroll into view and its ring are
// ICE's since desk.6 (I37 — `handle.tray.focus`, `anchor().focused`; DK-17b). No DOM, no engine: the controller hands it
// the desk's facts (the tray's anchor, the specimens core laid) and writes what it answers. MK-4d: where More in
// Plugins… stands at the board's foot (MK-D1), and what a showing of a set after an install does next (MK-D8's fallback
// B, MK-E14).

/** The canon's numbers (§8; §10 "The mat's places"). */
export const PEGBOARD = {
  /** The filters stand this far in from the header band's sides. */
  inset: 12,
  /** The track: segments 30 tall in a padding of 3 — 36 in all, centred in the band's 48. */
  track: 36,
  /** The filters fade in over the slide's last 40 % (ICE's own bar: `smoothstep(0.6, 1, p)`). */
  fadeFrom: 0.6,
  /**
   * MORE IN PLUGINS… (MK-D1): 32 tall, its foot `foot` above the view's — a held object's reserve there, the line's 88
   * and 12 (`DESK_HOLD.band`, `desk-layer.ts`; the model suite holds the two spellings together).
   */
  pill: { height: 32, foot: 100 },
} as const;

/** One filter: its id (`tray.category(id)`; `""` is All) and what it shows. */
export interface FilterOption {
  readonly id: string;
  readonly label: string;
}

/** A type the board hangs and its category (`""`: its entry names none — under All alone). */
export interface HungType {
  readonly type: string;
  readonly category: string;
}

/**
 * P3c — the board hangs only the kinds whose plugin is on: of the categories `tray.categories()` offers, those whose
 * every hung type is one the desk was mounted WITHOUT (a plugin off — its kind not drawn) are not offered.
 */
export function offeredCategories(
  categories: readonly TrayCategory[],
  hung: readonly HungType[],
  off: ReadonlySet<string>,
): TrayCategory[] {
  return categories.filter((c) => hung.some((h) => h.category === c.id && !off.has(h.type)));
}

/** All first, then the offered categories in the lay's order — their labels as ICE gives them (no counts). */
export function filterOptions(offered: readonly TrayCategory[]): FilterOption[] {
  return [{ id: "", label: "All" }, ...offered.map((c) => ({ id: c.id, label: c.label }))];
}

/** The filters' opacity over the slide `p` (0 shut … 1 out): nothing until 60 %, whole at 100 %, eased. */
export function filtersOpacity(p: number): number {
  const t = Math.min(Math.max((p - PEGBOARD.fadeFrom) / (1 - PEGBOARD.fadeFrom), 0), 1);
  return t * t * (3 - 2 * t);
}

/** The drawer as the anchor says it was drawn (`TrayAnchor.drawer`). */
export interface DrawnDrawer {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly p: number;
  readonly header: { readonly y: number; readonly h: number };
}

/** Where the filters stand: their centre's x, their top, the widest they may be, and their opacity. */
export interface FiltersPlace {
  readonly cx: number;
  readonly y: number;
  readonly maxWidth: number;
  readonly opacity: number;
}

/**
 * The filters centred in the board's clear header band, 12 in from its sides, following the drawer every frame of its
 * slide (its `y` moves with it) and fading in over the last 40 %; null with no drawer drawn.
 */
export function placeFilters(drawer: DrawnDrawer | null): FiltersPlace | null {
  if (drawer === null) return null;
  return {
    cx: drawer.x + drawer.w / 2,
    y: drawer.header.y + (drawer.header.h - PEGBOARD.track) / 2,
    maxWidth: Math.max(0, drawer.w - 2 * PEGBOARD.inset),
    opacity: filtersOpacity(drawer.p),
  };
}

/**
 * The drawer's slide as the controller has read it from the frames it saw (MK-4d): the view's height it was read in,
 * the last frame's top and slide, and the TRAVEL — how far the drawer's top moves between shut and out — once two
 * frames at different slides gave it. The anchor carries the drawer's top and its slide, never its resting top, and its
 * top runs straight with its slide (ICE 0.17.0's `drawerRect`), so two frames of any slide say the travel exactly. It
 * holds for one view height: a resize starts it again.
 */
export interface SlideRead {
  readonly height: number;
  readonly last: { readonly y: number; readonly p: number } | null;
  readonly travel: number | null;
}

export const NO_SLIDE: SlideRead = { height: -1, last: null, travel: null };

/** Two slides this close say nothing of the travel (a frame at rest, or the rubber band's, moves no slide). */
const SLIDE_APART = 0.01;

/** The read after one more frame of the drawer (`drawer`) in a view `height` tall. */
export function readSlide(
  was: SlideRead,
  drawer: { readonly y: number; readonly p: number },
  height: number,
): SlideRead {
  const same = was.height === height;
  const last = same ? was.last : null;
  const travel = same ? was.travel : null;
  const now = { y: drawer.y, p: drawer.p };
  if (last === null || Math.abs(now.p - last.p) < SLIDE_APART) {
    return { height, last: now, travel };
  }
  const read = (last.y - now.y) / (now.p - last.p);
  return { height, last: now, travel: read > 0 ? read : travel };
}

/** Where More in Plugins… stands: its centre's x, its top, and its opacity. */
export interface PillPlace {
  readonly cx: number;
  readonly y: number;
  readonly opacity: number;
}

/**
 * MORE IN PLUGINS… (MK-D1; §8 "The pegboard"): once the board is out its foot stands 100 above the view's foot,
 * centred on the drawer's centre line, as the filters are; it rides the drawer every frame of its slide — below its
 * place by the part of the travel still to go — and fades in with the filters over the slide's last 40 %. Before a
 * travel is read (the first frame of a view's first slide, which the fade keeps unseen) it stands at its place. Null
 * with no drawer drawn: it is drawn only while the drawer is.
 */
export function placePill(
  drawer: DrawnDrawer | null,
  view: { readonly height: number },
  travel: number | null,
): PillPlace | null {
  if (drawer === null) return null;
  const rest = view.height - PEGBOARD.pill.foot - PEGBOARD.pill.height;
  const left = 1 - Math.min(Math.max(drawer.p, 0), 1);
  return {
    cx: drawer.x + drawer.w / 2,
    y: rest + (travel ?? 0) * left,
    opacity: filtersOpacity(drawer.p),
  };
}

/** A box over the desk's canvas, its CSS px. */
export interface PegboardBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** What the controller placed last: the filters, More in Plugins… and the ring's focused rect (null: not placed). */
export interface PegboardPlaced {
  filters: FiltersPlace | null;
  pill: PillPlace | null;
  ring: {
    readonly x0: number;
    readonly y0: number;
    readonly x1: number;
    readonly y1: number;
  } | null;
}

/** The filters' and the pill's border boxes as observed (0 before the first observation). */
export interface PegboardSizes {
  filters: { width: number; height: number };
  pill: { width: number; height: number };
}

/**
 * LG-2b (2026-12-06; DESIGN.md §5 "The glass in the desk's frame"): the boxes the board's chrome stands in over the
 * canvas, each only while it is seen — the filters centred on their place (their observed size; before one, their
 * band's whole width and the track's height), More in Plugins… centred on its (its observed size), the ring 2 out from
 * the focused object and its 2 px of ring past that. PURE.
 */
export function pegboardPlacedBoxes(placed: PegboardPlaced, sizes: PegboardSizes): PegboardBox[] {
  const out: PegboardBox[] = [];
  const { filters, pill, ring } = placed;
  if (filters !== null && filters.opacity > 0) {
    const width = sizes.filters.width > 0 ? sizes.filters.width : filters.maxWidth;
    const height = sizes.filters.height > 0 ? sizes.filters.height : PEGBOARD.track;
    out.push({ x: filters.cx - width / 2, y: filters.y, width, height });
  }
  if (pill !== null && pill.opacity > 0 && sizes.pill.width > 0) {
    const { width, height } = sizes.pill;
    out.push({ x: pill.cx - width / 2, y: pill.y, width, height });
  }
  if (ring !== null)
    out.push({
      x: ring.x0 - 4,
      y: ring.y0 - 4,
      width: ring.x1 - ring.x0 + 8,
      height: ring.y1 - ring.y0 + 8,
    });
  return out;
}

/** The pill steps aside as ICE's own bar does: while an object is in hand, and while the board hangs nothing. */
export function pillAside(anchor: { readonly held: boolean; readonly entries: number }): boolean {
  return anchor.held || anchor.entries === 0;
}

/** Where a showing of a set lands (MK-D8's fallback B): the category the board shows, and the object focused there. */
export interface RevealPlan {
  readonly category: string;
  readonly type: string;
}

/**
 * MK-D8's fallback B (§8 "The pegboard", "After an install"): the set's first category in the BOARD's order — of the
 * categories the filters offer (`offered`, the lay's order, P3c) the first any of the set's objects hangs under — and
 * there the set's first object, in the set's own order. A set none of whose objects hangs under an offered category
 * (its entries name none) shows under All, its first that hangs focused. Null while none of the set hangs yet — a
 * kind the desk was mounted without (`off`), or one an install brings by a remount still to come — so the board waits.
 */
export function revealPlan(
  set: readonly string[],
  offered: readonly TrayCategory[],
  hung: readonly HungType[],
  off: ReadonlySet<string>,
): RevealPlan | null {
  const under = new Map<string, string>();
  for (const h of hung) {
    if (!off.has(h.type)) under.set(h.type, h.category);
  }
  const hangs = set.filter((type) => under.has(type));
  const first = hangs[0];
  if (first === undefined) return null;
  for (const category of offered) {
    const type = hangs.find((t) => under.get(t) === category.id);
    if (type !== undefined) return { category: category.id, type };
  }
  return { category: "", type: first };
}

/** What a showing asks next of the frame: Canvas first, the board raised, the board out (its lay follows on the
 * desk's publish), nothing yet, or nothing ever (the person moved on). */
export type RevealStep = "canvas" | "raise" | "out" | "wait" | "drop";

/** The facts a showing's next step is read from. */
export interface RevealFacts {
  /** A view covers the desk (every view but Canvas). */
  readonly covered: boolean;
  /** Canvas was asked for this showing. */
  readonly askedCanvas: boolean;
  /** The showing has stood on Canvas (no view covering the desk) since it was asked. */
  readonly onCanvas: boolean;
  /** The frame's open surface, as its owner holds it (`null`: none). */
  readonly surface: string | null;
  /** The board is out (the tray's `open`). */
  readonly open: boolean;
  /** An object is in hand: the desk refuses the board (R14). */
  readonly held: boolean;
  /** The desk mounted now, and the one this showing last saw the board out on (`null`: none yet). */
  readonly desk: string;
  readonly shownOn: string | null;
}

/**
 * A showing's next step (MK-4d; MK-D8's fallback B, MK-E14). Over a covered view it asks for Canvas once, where the
 * board is, and waits; if the popup folds there while the view stays covered (the person closed it, or the frame did
 * not move) it is dropped, so no board rises on a later visit to Canvas. A cover that comes once the showing stood on
 * Canvas is the person's own move (⌘2, ⌘3): it is dropped, and Canvas is never asked back. On Canvas it raises the
 * board, unless the desk refuses it (in hand). Once out, the lay follows on the desk's publish. A board folded on the
 * desk it was out on (Esc, a click on the dimmed desk, a lay, another surface) drops it; a new desk (the remount an
 * install brings) raises it again, unless the person opened another surface meanwhile.
 */
export function revealStep(f: RevealFacts): RevealStep {
  if (f.covered) {
    if (f.onCanvas) return "drop";
    if (!f.askedCanvas) return "canvas";
    return f.surface === null ? "drop" : "wait";
  }
  if (f.open) return "out";
  if (f.shownOn === f.desk || f.held) return "drop";
  if (f.shownOn !== null && f.surface !== null && f.surface !== "objects") return "drop";
  return "raise";
}

/** A rect on screen, CSS px. */
export interface ScreenRect {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** A specimen as core laid it: its type, its hang on the board (board px — x from the drawer's left edge, y down from
 * the board's top at scroll 0) and its object's natural size (the fit's other half). */
export interface LaidSpecimen {
  readonly type: string;
  readonly label: string;
  readonly hang: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
  readonly natural: { readonly w: number; readonly h: number };
}

/** A specimen where the board draws it: its object (the kernel's fit in its hang) on screen. */
export interface BoardSpecimen {
  readonly type: string;
  readonly label: string;
  /** The lay's line it hangs on (0 the first) — the row ↑ ↓ step between. */
  readonly row: number;
  readonly rect: ScreenRect;
}

/**
 * Each specimen's OBJECT on screen as the board draws it — the kernel's fit inside its hang (`specimenFit`, the law
 * core's grab point reads), offset by the drawer as drawn and the board's scroll — in the LAY'S order (`order`, core's
 * `trayHung`: line by line, each line left to right — the order ← → walk), a type the lay does not name left out.
 * Its row is the lay's line. The kernel writes no line into the world, so it is read back from that order: a line
 * starts wherever a hang's x falls back (`layTray` starts each line at the margin). It is never the hang's top: a line
 * hangs its specimens' tops together only as near as their holes allow, and a shelf's sits below a hook's (item 119:
 * the phone's 132.52 under the pad's 130).
 */
export function boardSpecimens(
  laid: readonly LaidSpecimen[],
  order: readonly string[],
  drawer: { readonly x: number; readonly y: number },
  scroll: number,
): BoardSpecimen[] {
  const byType = new Map(laid.map((s) => [s.type, s]));
  const out: BoardSpecimen[] = [];
  let line = -1;
  let lastX = Number.POSITIVE_INFINITY;
  for (const type of order) {
    const s = byType.get(type);
    if (s === undefined) continue;
    if (s.hang.x <= lastX) line += 1;
    lastX = s.hang.x;
    const fit = specimenFit(s.hang, s.natural);
    out.push({
      type: s.type,
      label: s.label,
      row: line,
      rect: {
        x0: drawer.x + fit.x,
        y0: drawer.y + fit.y - scroll,
        x1: drawer.x + fit.x + fit.w,
        y1: drawer.y + fit.y + fit.h - scroll,
      },
    });
  }
  return out;
}

/**
 * ↑ ↓ on the board (R14): the specimen nearest by its centre in the row above or below the one at `index` — never
 * wrapping (at the top or the bottom row it stays). Null with nothing focused (`index` −1) or nothing hung. ← → are
 * ICE's own walk in the lay's order (`tray.focus("prev" | "next")`, I37).
 */
export function rowStep(
  specimens: readonly BoardSpecimen[],
  index: number,
  key: "ArrowUp" | "ArrowDown",
): number | null {
  const at = specimens[index];
  if (at === undefined) return null;
  const rows = [...new Set(specimens.map((s) => s.row))].sort((a, b) => a - b);
  const to = rows[rows.indexOf(at.row) + (key === "ArrowDown" ? 1 : -1)];
  if (to === undefined) return index;
  const cx = (at.rect.x0 + at.rect.x1) / 2;
  let best = index;
  let bestD = Number.POSITIVE_INFINITY;
  specimens.forEach((s, i) => {
    if (s.row !== to) return;
    const d = Math.abs((s.rect.x0 + s.rect.x1) / 2 - cx);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}
