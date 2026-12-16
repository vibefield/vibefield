// The map's WRITING — the kind's own state on ONE desk (`ObjectKind.local`): every map as it is read, laid and
// drawn. Flux, never a world fact: the fact is the map's cell (its `map` prop); what is drawn from it is kept here,
// per map, keyed so that nothing is redone on a frame.
//
// For each map: its cell READ into ideas (model.ts — an idea whose row did not change keeps its ink object); the map
// LAID by its shape (layout.ts) when its ideas, its options or the face move; each idea's place as SHOWN, gliding to
// where the layout puts it; each idea's words as a GLYPH RUN in the kind's run store (the kit's `handRun`, built from
// the idea's ink — its marks with it), its glyphs' moments asked of the desk's pen clock: a glyph typed here is written
// at the hand's pace, one that arrived — a paste, an agent, an undo, another desktop — as words arrive, and nothing at
// all at first sight; and its PARTS (record.ts) — the paper, the words, the strokes between and round them, and the
// pencil of the session on it — written to the pass's parts store only when one of them moves.
//
// TWO ROADS an idea's words take (measure.ts `Road`), each idea its own: THE PEN, when the desk lends its hand's faces
// (`HAND_FACES`) and the face holds every letter of the idea; THE RASTER — the host's text raster (`TEXT_RASTER`), its
// bitmap packed into the pass's raster atlas at the density the zoom asks — for an idea with a letter the face lacks
// (Chinese, an emoji), and for every idea where no face is lent or it has not landed. The raster draws the words in
// their ink; the marks on them (a highlighter, a line) and the letters' arrival are the pen's alone. A desk with
// neither lays nothing: a map draws its paper, honestly.
//
// THE VIEW (view.ts): the sheet is one size and the map is endless. Lying on the desk a map shows whole; opened, the
// hand's view pans and comes closer, and an idea worked by keys is brought onto the sheet; put down, the view goes back
// to the whole as the sheet flies home. A view moves the geometry alone: no part and no run is written for it.
//
// The EDITOR (editor.ts) works a map through this state: it is the editor's view of the map as drawn, and it draws
// the editor's session — the draft, the caret, a drag, the box, and THE CONTOUR round what is selected (contour.ts: its
// pieces, each coming and going by its weight, so the one shape flows from what was selected to what is).

import {
  caretAt,
  createPenClock,
  type Entity,
  glyphOf,
  HAND_FACES,
  HAND_WEIGHT,
  type HandAtlas,
  type HandFaces,
  type HandMetrics,
  type HandRun,
  type HeldEvent,
  handMetricsOf,
  handRun,
  type InkSpan,
  indexIn,
  inkWash,
  type KindHost,
  type KindLocal,
  numberProp,
  type PenClock,
  type PenHow,
  type RGB,
  spansOf,
  stringProp,
  strokesOf,
  TEXT_RASTER,
  type TextRaster,
  washRun,
} from "@vibefield/plugin-sdk/desk";
import { type BranchColours, branchColours } from "./colours";
import {
  type ContourFrom,
  type ContourInk,
  type ContourPiece,
  contourBox,
  contourOf,
  joinOf,
} from "./contour";
import {
  type EditorView,
  MapEditor,
  type Mods,
  NO_MODS,
  type PointerAt,
  type SessionLook,
} from "./editor";
import type { Pt, Tick } from "./geometry";
import { MAP_LEAVES, MAP_SHAPES, MAP_SIZE, type MapLeaves, type MapShape } from "./ids";
import { BOX, CONTOUR, EM, type Extent, MAP_BLEED, MAP_FACE, SHEET, VIEW } from "./law";
import { layoutMap } from "./layout";
import {
  type Curve,
  type Face,
  type Laid,
  type LayoutCache,
  layoutCache,
  type Measured,
  NOTHING_LAID,
} from "./measure";
import {
  countOf,
  decodeMap,
  type Idea,
  isCount,
  type MapView,
  type MindMap,
  order,
  viewOf,
} from "./model";
import type { MapRoom, RasterAt } from "./pass";
import { INK, PART, PART_FLOATS, putPart } from "./record";
import {
  curveMs,
  curvePieces,
  DRAWN,
  follow,
  lengthOf,
  putCurve,
  putRing,
  putTick,
  ringMs,
  type StrokeMoment,
  tickMs,
} from "./strokes";
import type { MapLook } from "./theme";
import {
  between,
  broughtIn,
  edgePush,
  openView,
  panned,
  type SheetSize,
  toMap,
  toSheet,
  type View,
  wholeView,
  zoomed,
} from "./view";

/** What `draw` answers for one map's record. */
export interface MapDrawn {
  /** The strokes' epoch, ms on the desk's clock. */
  readonly epoch: number;
  /** The centre's words' left and right, sheet units, and its four colours (a map coloured by branch). */
  readonly span: readonly [number, number];
  readonly stops: readonly RGB[];
}

export interface MapWritingStats {
  /** Maps laid, glyph runs built, washes rewritten alone, parts' writes, bitmaps laid on the raster's road. */
  readonly layouts: number;
  readonly runs: number;
  readonly washes: number;
  readonly parts: number;
  readonly rasters: number;
}

export interface MapWriting extends KindLocal {
  /** The editor working the maps of this desk, and the map as it reads it. */
  readonly editor: MapEditor;
  readonly view: EditorView;
  /**
   * How a map lies on its sheet now (its cell read and laid if it moved): the whole of it on the desk; in a hand, the
   * hand's view, reached as the sheet is carried up (`held`: how far, 0 on the desk … 1 in the hand).
   */
  viewOf(e: Entity, props: Readonly<Record<string, unknown>>, rect: SheetSize, held?: number): View;
  /** One map's drawing for its record: its runs and its parts written if they moved. */
  draw(
    e: Entity,
    props: Readonly<Record<string, unknown>>,
    rect: { readonly w: number; readonly h: number },
    look: MapLook,
    zoomDpr?: number,
  ): MapDrawn;
  /**
   * The rung a zoom × dpr puts map `e` at (the kind's `rung`): the raster's density's exponent for a map with words on
   * the raster's road — and one rung for every zoom for a map the pen writes whole, whose record reads no zoom.
   */
  rungOf(e: Entity, zoomDpr: number): number;
  /** The part of map `e` at a point of its sheet (sheet units): an idea's words, or the paper. */
  partAt(e: Entity, x: number, y: number): "idea" | "sheet";
  /** Map `e`'s sheet's size, as it was last resolved. */
  sizeOf(e: Entity): SheetSize | undefined;
  /** A point of map `e` on its sheet (the open extent's units, centred), and back. */
  toSheet(e: Entity, x: number, y: number): Pt | undefined;
  toMap(e: Entity, x: number, y: number): Pt | undefined;
  /** The sheet slides over the map in the hand by (dx, dy), CSS px: a wheel's way. */
  pan(e: Entity, dx: number, dy: number): void;
  /** The map in the hand comes closer (`by` > 1) about a point of the sheet, or goes further. */
  zoom(e: Entity, x: number, y: number, by: number): void;
  /** The hand's commit landed: `map` is the document's from now, its cell `cell` (no read of it is owed). */
  adopt(e: Entity, cell: string, map: MindMap): void;
  /** The keys held with a press. */
  setMods(mods: Mods): void;
  /** The sheet's units a CSS px, at the size it is read at in the hand. */
  setPx(px: number): void;
  /**
   * The pointer slides the map for now — with a press of its own the desk will tell (`press`: Space held; the one told
   * next is not the map's), or with none (`point`: the middle button) — or no more (undefined).
   */
  setCarried(how: "press" | "point" | undefined): void;
  /** Is the pointer sliding the map? */
  carried(): boolean;
  /** The pen's time the slots draw at, ms. */
  penTime(): number;
  stats(): MapWritingStats;
}

/** An idea's words as written: what its run was built from, and where it lies. */
interface Written {
  m: Measured;
  atlas: HandAtlas;
  run: HandRun | undefined;
  /** The run's base in the store; undefined while nothing is inked (an empty idea), or the store is full. */
  base: number | undefined;
  wash: string;
  /** When its last letter is whole, ms on the desk's clock (a ring is drawn after it). */
  end: number;
}

/** An idea's words on the raster's road: what its bitmap was drawn from, and where it lies in the raster atlas. */
interface Rastered {
  m: Measured;
  band: number;
  version: number;
  at: RasterAt;
}

interface Glide {
  from: Pt;
  to: Pt;
  t0: number;
}

/** A view on its way to another. */
interface ViewGlide {
  readonly from: View;
  readonly to: View;
  readonly t0: number;
}

/** A piece of the contour as it comes or goes: its weight runs `from` → `to` from `start` over `dur`, ms. */
interface Held {
  piece: ContourPiece;
  from: number;
  to: number;
  start: number;
  dur: number;
}

interface State {
  cell: string;
  seed: number;
  map: MindMap;
  draft: MindMap | undefined;
  typed: number;
  /** Bumped whenever the map drawn moves (a read, a draft's change, a landing). */
  rev: number;
  /** Bumped whenever the session's look on it moves. */
  mark: number;
  shape: MapShape;
  lists: MapLeaves;
  laidRev: number;
  laidKey: string;
  view: MapView;
  laid: Laid;
  readonly cache: LayoutCache;
  rect: { w: number; h: number };
  /** The whole map on the sheet, and the same as it is shown (it glides when the map changes). */
  whole: View;
  resting: View;
  restGlide: ViewGlide | undefined;
  /** The hand's view while the map is in a hand, its glide, and the idea it is to bring onto the sheet (0: none). */
  hand: View | undefined;
  handGlide: ViewGlide | undefined;
  reveal: number;
  /** The view drawn now. */
  at: View;
  readonly shown: Map<number, Pt>;
  readonly glides: Map<number, Glide>;
  seeds: ReadonlyMap<number, Pt> | undefined;
  readonly inks: Map<number, Written>;
  readonly rasters: Map<number, Rastered>;
  readonly strokes: Map<string, StrokeMoment>;
  /** The contour's pieces, when the last of them going is gone (0: none is), and the idea last selected alone. */
  readonly contour: Map<string, Held>;
  contourUntil: number;
  led: number;
  epoch: number;
  /** Nothing of it was drawn yet: everything on it is shown, not written. */
  first: boolean;
  colours: BranchColours | undefined;
  coloursRev: number;
  drawn: string;
  /** A run moved in the store, or was made: the words' parts name its base again. */
  stale: boolean;
  parts: Float32Array;
}

/** The raster's density, texels a sheet unit: the rungs a zoom picks among (a power of two each). */
const BAND = { min: 0.25, max: 4 } as const;
/** A map not laid yet: its centre's word in the middle of its sheet. */
const NO_VIEW: View = { x: 0, y: 0, k: VIEW.own };
/** The rung of a map the pen writes whole: its record reads no zoom (a power of two's exponent is never this). */
const PEN_RUNG = 1_000;
const GLIDE_MS = VIEW.glideMs;
/** The desk's plain ease (the pen's own): cubic-bezier(.25, .1, .25, 1), near enough for a glide. */
const ease = (t: number): number => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};
const enumOf = <T extends string>(v: unknown, among: readonly T[], fallback: T): T =>
  typeof v === "string" && (among as readonly string[]).includes(v) ? (v as T) : fallback;

/** A colour of the contour as a part carries it: its own, the centre's run, or the pencil. */
const tint = (ink: ContourInk, pencil: RGB): number[] => {
  if (ink === "centre") return [0, 0, 0, INK.centre];
  const c = ink ?? pencil;
  return [c[0], c[1], c[2], INK.colour];
};

/** A piece of the contour as parts from part `i`: its words' box, or its line piece by piece. Answers the next free part. */
function putHeld(out: Float32Array, i: number, h: Held, pencil: RGB, epoch: number): number {
  const p = h.piece;
  const ink = tint(p.ink, pencil);
  const start = h.start - epoch;
  if (p.kind === "words") {
    const { x0, y0, x1, y1 } = p.box;
    const box = [(x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2];
    putPart(
      out,
      i,
      PART.holdWords,
      box,
      [p.pad[0], CONTOUR.least.words, h.from, h.to],
      ink,
      [p.pad[1]],
      start,
      h.dur,
    );
    return i + 1;
  }
  // its points no closer than its own breadth: the field is blurred by more than they would add
  let n = i;
  let a = p.pts[0];
  if (a === undefined) return n;
  for (let k = 1; k < p.pts.length; k += 1) {
    const b = p.pts[k] as Pt;
    if (k < p.pts.length - 1 && Math.hypot(b[0] - a[0], b[1] - a[1]) < p.radius) continue;
    putPart(
      out,
      n,
      PART.holdLine,
      [a[0], a[1], b[0], b[1]],
      [p.radius, CONTOUR.least.line, h.from, h.to],
      ink,
      [],
      start,
      h.dur,
    );
    n += 1;
    a = b;
  }
  return n;
}

type PassDoors = { room?: () => MapRoom };
const roomOf = (host: KindHost | undefined): MapRoom | undefined => {
  const pass = host?.pass() as PassDoors | undefined;
  return typeof pass?.room === "function" ? pass.room() : undefined;
};

export function createMapWriting(host: KindHost | undefined): MapWriting {
  const faces = (): HandFaces | undefined => host?.use?.(HAND_FACES);
  const text = (): TextRaster | undefined => host?.use?.(TEXT_RASTER);
  const clock: PenClock = createPenClock();
  const states = new Map<Entity, State>();
  const metricsOf = new WeakMap<HandAtlas, HandMetrics>();
  const atlasIds = new WeakMap<HandAtlas, number>();
  let nextAtlas = 1;
  let now = 0;
  let horizon = 0;
  let restless = false;
  let seenFaces = faces()?.version() ?? 0;
  let mods: Mods = NO_MODS;
  /** The sheet's units a CSS px in the hand. */
  let px = 1;
  /** The pointer slides the map, and the press that does is not the map's (until the desk has told its end). */
  let carried = false;
  let notMine = false;
  /** Where the press on the map in hand is (the sheet's units), for what it carries at the sheet's edge. */
  let pointer: { readonly e: Entity; x: number; y: number } | undefined;
  let counts = { layouts: 0, runs: 0, washes: 0, parts: 0, rasters: 0 };
  /** The densest the raster's road draws: halved when the raster atlas, at its most, could not hold a look. */
  let bandCap: number = BAND.max;
  // a face that lands between frames lays every map again: the desk is woken for it (never polled)
  const landed = (): void => {
    restless = true;
    host?.wake?.();
  };
  const unsubscribe = faces()?.onVersion?.(landed);
  const unsubscribeText = text()?.onVersion?.(landed);
  let seenText = text()?.version() ?? 0;

  const remake = (e: Entity): void => {
    host?.remake?.(e);
    host?.wake?.();
  };
  const metricsFor = (atlas: HandAtlas): HandMetrics => {
    let m = metricsOf.get(atlas);
    if (m === undefined) {
      m = handMetricsOf(atlas);
      metricsOf.set(atlas, m);
    }
    return m;
  };
  const lookIds = new WeakMap<MapLook, number>();
  let nextLook = 1;
  /** A look's number (a theme made another: the parts that carry its colours are made again). */
  const lookId = (look: MapLook): number => {
    let id = lookIds.get(look);
    if (id === undefined) {
      id = nextLook;
      nextLook += 1;
      lookIds.set(look, id);
    }
    return id;
  };
  const idOf = (atlas: HandAtlas): number => {
    let id = atlasIds.get(atlas);
    if (id === undefined) {
      id = nextAtlas;
      nextAtlas += 1;
      atlasIds.set(atlas, id);
    }
    return id;
  };
  const face = (): HandAtlas | undefined => faces()?.face(MAP_FACE);
  /** Does the face lack a letter of these words (a break and a space are no glyph's)? Asked once an ink a face. */
  const lacking = new WeakMap<object, { atlas: HandAtlas; lacks: boolean }>();
  const lacks = (idea: Idea, atlas: HandAtlas): boolean => {
    const had = lacking.get(idea.ink);
    if (had !== undefined && had.atlas === atlas) return had.lacks;
    let miss = false;
    for (const ch of idea.ink.text) {
      if (ch === " " || ch === "\n") continue;
      if (glyphOf(atlas, ch.codePointAt(0) ?? 0) === undefined) {
        miss = true;
        break;
      }
    }
    lacking.set(idea.ink, { atlas, lacks: miss });
    return miss;
  };
  /**
   * The face each idea is laid in, by its road — or undefined: this desk lends neither a hand nor a text raster, neither
   * has landed, or the hand's face is still loading, and nothing is laid yet.
   */
  const faceFor = (): ((idea: Idea) => Face) | undefined => {
    const lender = faces();
    const atlas = lender?.face(MAP_FACE);
    // the hand's face is on its way: the sheet waits blank, as a sheet waits for its font — never written by the raster
    // and written again by the pen a moment later
    if (atlas === undefined && lender?.loading?.(MAP_FACE) === true) return undefined;
    const raster = text()?.metrics(MAP_FACE);
    if (atlas === undefined && raster === undefined) return undefined;
    const pen: Face | undefined =
      atlas === undefined ? undefined : { metrics: metricsFor(atlas), road: "pen" };
    const drawn: Face | undefined =
      raster === undefined ? undefined : { metrics: raster, road: "raster" };
    return (idea) => {
      if (pen !== undefined && atlas !== undefined && (drawn === undefined || !lacks(idea, atlas)))
        return pen;
      return (drawn ?? pen) as Face;
    };
  };
  /** The raster's density for a zoom × dpr: the smallest power of two at or past the screen's, within the rungs and the cap. */
  const bandFor = (zoomDpr: number): number => {
    if (!(zoomDpr > 0) || !Number.isFinite(zoomDpr)) return BAND.min;
    return Math.min(bandCap, BAND.max, Math.max(BAND.min, 2 ** Math.ceil(Math.log2(zoomDpr))));
  };
  const penTime = (): number => Math.min(now, horizon);
  const keyOf = (e: Entity, id: number): string => `${e}:${id}`;

  const stateOf = (e: Entity): State | undefined => states.get(e);
  const blank = (e: Entity, seed: number): State => {
    const map = decodeMap("", seed);
    const st: State = {
      cell: "",
      seed,
      map,
      draft: undefined,
      typed: 0,
      rev: 1,
      mark: 0,
      shape: "tree",
      lists: "list",
      laidRev: 0,
      laidKey: "",
      view: viewOf(map),
      laid: NOTHING_LAID,
      cache: layoutCache(),
      rect: { w: MAP_SIZE.w, h: MAP_SIZE.h },
      whole: NO_VIEW,
      resting: NO_VIEW,
      restGlide: undefined,
      hand: undefined,
      handGlide: undefined,
      reveal: 0,
      at: NO_VIEW,
      shown: new Map(),
      glides: new Map(),
      seeds: undefined,
      inks: new Map(),
      rasters: new Map(),
      strokes: new Map(),
      contour: new Map(),
      contourUntil: 0,
      led: 0,
      epoch: now,
      first: true,
      colours: undefined,
      coloursRev: 0,
      drawn: "",
      stale: true,
      parts: new Float32Array(PART_FLOATS * 64),
    };
    states.set(e, st);
    return st;
  };

  const session = (e: Entity): SessionLook | undefined => {
    const s = editor.look();
    return s !== undefined && s.e === e ? s : undefined;
  };

  /** Where idea `id` is drawn now: carried by a drag, gliding, or at rest. */
  const placeOf = (st: State, id: number, s: SessionLook | undefined): Pt | undefined => {
    const d = s?.drag;
    if (d?.moving.has(id) === true) {
      const f = d.from.get(id);
      if (f !== undefined) return [f[0] + d.delta[0], f[1] + d.delta[1]];
    }
    return st.shown.get(id);
  };

  /** The glides stepped to `now`; a glide that ended is let go. */
  const advance = (st: State): void => {
    for (const [id, g] of st.glides) {
      const t = (now - g.t0) / GLIDE_MS;
      if (t >= 1) {
        st.shown.set(id, g.to);
        st.glides.delete(id);
        continue;
      }
      const k = ease(t);
      st.shown.set(id, [
        g.from[0] + (g.to[0] - g.from[0]) * k,
        g.from[1] + (g.to[1] - g.from[1]) * k,
      ]);
    }
  };

  /** A view's glide stepped to `now`: the view there, and the glide while it runs. */
  const glided = (
    at: View,
    g: ViewGlide | undefined,
  ): { readonly at: View; readonly glide: ViewGlide | undefined } => {
    if (g === undefined) return { at, glide: undefined };
    const t = (now - g.t0) / GLIDE_MS;
    return t >= 1
      ? { at: g.to, glide: undefined }
      : { at: between(g.from, g.to, ease(t)), glide: g };
  };
  const sameView = (a: View, b: View): boolean =>
    Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01 && Math.abs(a.k - b.k) < 1e-5;
  /** The hand's view set to glide to another. */
  const glideTo = (e: Entity, st: State, to: View): void => {
    if (st.hand === undefined || sameView(st.hand, to)) return;
    st.handGlide = { from: st.hand, to, t0: now };
    remake(e);
  };
  /** The hand's view moved at once (a wheel, a pinch, a drag at the edge): a glide under way stops where it is. */
  const moveHand = (e: Entity, st: State, to: View): void => {
    st.hand = to;
    st.handGlide = undefined;
    st.reveal = 0;
    remake(e);
  };
  /** The map's view on its sheet now: whole on the desk, the hand's in a hand, between the two as the sheet is carried. */
  const viewNow = (st: State, held: number | undefined): View => {
    const rest = glided(st.resting, st.restGlide);
    st.resting = rest.at;
    st.restGlide = rest.glide;
    if (held === undefined) {
      st.hand = undefined;
      st.handGlide = undefined;
      st.reveal = 0;
      st.at = st.resting;
      return st.at;
    }
    if (st.hand === undefined) {
      const c = st.laid.at.get(st.view.root) ?? [0, 0];
      st.hand = openView(st.whole, c);
    }
    const mine = glided(st.hand, st.handGlide);
    st.hand = mine.at;
    st.handGlide = mine.glide;
    // the idea the keys work is brought onto the sheet, from where the view is going
    if (st.reveal !== 0 && st.laid !== NOTHING_LAID) {
      const c = st.laid.at.get(st.reveal);
      const m = st.laid.measured.get(st.reveal);
      st.reveal = 0;
      if (c !== undefined && m !== undefined) {
        const to = st.handGlide?.to ?? st.hand;
        const box = {
          x0: c[0] - m.w / 2,
          y0: c[1] - m.h / 2,
          x1: c[0] + m.w / 2,
          y1: c[1] + m.h / 2,
        };
        const next = broughtIn(to, box, st.rect);
        if (!sameView(next, to)) {
          st.handGlide = { from: st.hand, to: next, t0: now };
          host?.wake?.();
        }
      }
    }
    st.at = between(st.resting, st.hand, held);
    return st.at;
  };

  /** The map READ and LAID for these props, if its cell, its options or the face moved since. */
  const lay = (
    e: Entity,
    props: Readonly<Record<string, unknown>>,
    rect: { readonly w: number; readonly h: number },
  ): State => {
    const cell = stringProp(props, "map", "");
    const seed = numberProp(props, "seed", 0);
    let st = states.get(e);
    if (st === undefined) st = blank(e, seed);
    st.rect = { w: rect.w, h: rect.h };
    if (cell !== st.cell || seed !== st.seed) {
      st.map = decodeMap(cell, seed, st.draft ?? st.map);
      st.cell = cell;
      st.seed = seed;
      st.rev += 1;
      // the document's map moved under a session on it (an undo, an agent, another desktop)
      if (editor.on() === e) editor.outside(e);
    }
    st.shape = enumOf(props["shape"], MAP_SHAPES, "tree");
    st.lists = enumOf(props["leaves"], MAP_LEAVES, "list");
    const atlas = face();
    const by = faceFor();
    const key = `${st.shape}|${st.lists}|${atlas === undefined ? 0 : idOf(atlas)}|${text()?.version() ?? 0}`;
    if (st.laidRev !== st.rev || st.laidKey !== key) {
      st.laidRev = st.rev;
      st.laidKey = key;
      const active = st.draft ?? st.map;
      st.view = viewOf(active);
      if (by === undefined) {
        st.laid = NOTHING_LAID;
      } else {
        counts = { ...counts, layouts: counts.layouts + 1 };
        st.laid = layoutMap(st.view, by, st.shape, { lists: st.lists, joins: "line" }, st.cache);
      }
      // each idea glides from where it is shown to where it is laid; a new one is written where it stands
      for (const [id, to] of st.laid.at) {
        const from = st.seeds?.get(id) ?? st.shown.get(id);
        if (from === undefined || st.first || Math.hypot(from[0] - to[0], from[1] - to[1]) < 0.5) {
          st.shown.set(id, to);
          st.glides.delete(id);
        } else {
          st.shown.set(id, from);
          st.glides.set(id, { from, to, t0: now });
        }
      }
      st.seeds = undefined;
      for (const id of [...st.shown.keys()])
        if (!st.laid.at.has(id)) {
          st.shown.delete(id);
          st.glides.delete(id);
        }
    }
    // the whole map on the sheet: it glides there when the map changed, as its ideas do
    if (by !== undefined) {
      const whole = wholeView(st.laid.box, st.rect);
      if (!sameView(whole, st.whole)) {
        st.whole = whole;
        if (st.first) {
          st.resting = whole;
          st.restGlide = undefined;
        } else st.restGlide = { from: st.resting, to: whole, t0: now };
      }
    }
    return st;
  };

  /** An idea's wash now: the letters selected in it while it is written (what is selected whole wears the contour). */
  const washOf = (
    s: SessionLook | undefined,
    id: number,
    m: Measured,
  ): [number, number] | undefined => {
    if (s === undefined) return undefined;
    const n = m.ink.text.length;
    if (n === 0) return undefined;
    return s.writing && s.lead === id && s.sel[1] > s.sel[0] ? [s.sel[0], s.sel[1]] : undefined;
  };
  const spansFor = (m: Measured, w: [number, number] | undefined): InkSpan[] =>
    w === undefined ? [] : spansOf(m.L, w[0], w[1]);

  const reach = (end: number): void => {
    if (Number.isFinite(end)) horizon = Math.max(horizon, end);
  };

  /** Each shown idea's run built and written if its words, its marks or the face moved; its wash rewritten alone. */
  const write = (
    e: Entity,
    st: State,
    atlas: HandAtlas | undefined,
    room: MapRoom,
    s: SessionLook | undefined,
  ): void => {
    // the ideas whose words arrive in this look, in the map's order: each sets off a little after the one before
    const arriving: number[] = [];
    if (!st.first)
      for (const [id] of st.laid.at) {
        const m = st.laid.measured.get(id);
        const had = st.inks.get(id);
        if (
          m !== undefined &&
          m.road === "pen" &&
          (had === undefined || had.m !== m || had.atlas !== atlas) &&
          id !== st.typed
        )
          arriving.push(id);
      }
    const slot = Math.max(90, Math.min(420, 2400 / Math.max(1, arriving.length)));
    for (const [id] of st.laid.at) {
      const m = st.laid.measured.get(id);
      if (m === undefined) continue;
      const key = keyOf(e, id);
      if (m.road !== "pen" || atlas === undefined) {
        // the raster's road (below): the pen lets go of what it wrote of it
        const was = st.inks.get(id);
        if (was !== undefined) {
          if (was.base !== undefined) room.free(key);
          clock.forget(key);
          st.inks.delete(id);
          st.stale = true;
        }
        if (st.first) st.strokes.set(`t:${id}`, DRAWN);
        else if (!st.strokes.has(`t:${id}`) && !isRootLike(st, id)) {
          const dur = strokeDur(st, id);
          st.strokes.set(`t:${id}`, { start: now - st.epoch, dur });
          reach(now + dur);
        }
        continue;
      }
      const wash = washOf(s, id, m);
      const washKey = wash === undefined ? "" : `${wash[0]}:${wash[1]}`;
      const had = st.inks.get(id);
      if (had !== undefined && had.m === m && had.atlas === atlas) {
        if (had.wash !== washKey && had.run !== undefined && had.base !== undefined) {
          const w = inkWash(had.run, spansFor(m, wash));
          if (room.wash(key, w)) {
            had.run = washRun(had.run, w);
            had.wash = washKey;
            counts = { ...counts, washes: counts.washes + 1 };
            continue;
          }
          // a wash its room cannot hold: the run is built again, with it (below)
        } else {
          had.wash = had.base === undefined ? washKey : had.wash;
          continue;
        }
      }
      const order = arriving.indexOf(id);
      const how: PenHow = st.first ? "shown" : id === st.typed ? "typed" : "arrived";
      // the stroke that reaches an idea is drawn just before its words: the words wait for it
      const strokeKey = `t:${id}`;
      let at = now;
      if (st.first) st.strokes.set(strokeKey, DRAWN);
      if (!st.first && order >= 0) at = now + order * slot;
      if (!st.first && !st.strokes.has(strokeKey) && !isRootLike(st, id)) {
        const dur = strokeDur(st, id);
        st.strokes.set(strokeKey, { start: at - st.epoch, dur });
        reach(at + dur);
        if (how === "arrived") at += Math.min(dur, slot * 0.6);
      }
      const seen = had !== undefined;
      const moments = clock.look(key, {
        layout: m.L,
        seeds: m.ink.seeds,
        atlas,
        now: at,
        how,
        ...(st.first || seen ? {} : { first: how }),
      });
      const strokes = strokesOf(m.L, m.ink);
      const marked = clock.marks(key, {
        layout: m.L,
        ink: m.ink,
        strokes,
        atlas,
        now: at,
        ...(st.first || seen ? {} : { first: "arrived" as const }),
      });
      let end = at;
      for (const mo of [...moments, ...marked.reinks, ...marked.strokes])
        if (mo.start > Number.NEGATIVE_INFINITY) end = Math.max(end, mo.start + mo.dur);
      reach(end);
      const run = handRun(m.L, atlas, {
        moments,
        epoch: at,
        bleed: MAP_BLEED * m.k,
        weight: HAND_WEIGHT,
        ink: m.ink,
        strokes,
        marked,
        wash: spansFor(m, wash),
      });
      counts = { ...counts, runs: counts.runs + 1 };
      let base: number | undefined;
      if (run.glyphs === 0 && strokes.length === 0) {
        if (had?.base !== undefined) room.free(key);
      } else {
        const b = room.write(key, run);
        base = b < 0 ? undefined : b;
      }
      st.inks.set(id, { m, atlas, run, base, wash: washKey, end });
      st.stale = true;
    }
    for (const key of [...st.strokes.keys()])
      if (!st.laid.at.has(Number(key.slice(2)))) st.strokes.delete(key);
    for (const [id, w] of st.inks)
      if (!st.laid.at.has(id)) {
        if (w.base !== undefined) room.free(keyOf(e, id));
        clock.forget(keyOf(e, id));
        st.inks.delete(id);
        st.strokes.delete(`t:${id}`);
        st.strokes.delete(`r:${id}`);
      }
  };
  /**
   * THE RASTER's road: each idea on it drawn by the host's text raster at the density the zoom asks, its bitmap laid in
   * the pass's raster atlas — again only when its words, the density or the atlas moved. False: the atlas turned over
   * under this look (it grew, or was emptied): every bitmap is laid again at the next step.
   */
  const rasterise = (e: Entity, st: State, room: MapRoom, zoomDpr: number): boolean => {
    const raster = text();
    let whole = true;
    for (const [id] of st.laid.at) {
      const m = st.laid.measured.get(id);
      const key = keyOf(e, id);
      if (
        m === undefined ||
        m.road !== "raster" ||
        raster === undefined ||
        m.ink.text.length === 0
      ) {
        if (st.rasters.delete(id)) {
          room.freeRaster(key);
          st.stale = true;
        }
        continue;
      }
      // the idea's own size is in its layout: the density is texels a SHEET unit, at the size its view draws it
      const band = bandFor(zoomDpr * st.at.k);
      const had = st.rasters.get(id);
      if (
        had !== undefined &&
        had.m === m &&
        had.band === band &&
        had.version === room.rasterVersion()
      )
        continue;
      // the box its words can ink: from the layout's own origin to past its widest line and its last line's foot
      const box = { w: m.w + 0.4 * EM * m.k, h: m.cy + m.h / 2 + 0.2 * EM * m.k };
      const bitmap = raster.raster(m.L, MAP_FACE, box, band, MAP_BLEED * m.k);
      const at = room.raster(key, bitmap);
      st.stale = true;
      if (at === undefined) {
        // no room: at its most the atlas was emptied, and this look is too much for it at this density
        if (room.rasterFull() && bandCap > BAND.min) bandCap /= 2;
        st.rasters.delete(id);
        whole = false;
        break;
      }
      counts = { ...counts, rasters: counts.rasters + 1 };
      st.rasters.set(id, { m, band, version: room.rasterVersion(), at });
    }
    for (const id of [...st.rasters.keys()])
      if (!st.laid.at.has(id)) {
        st.rasters.delete(id);
        room.freeRaster(keyOf(e, id));
      }
    return whole;
  };
  /** The centre, and a lone first idea written as its second line: no stroke reaches them. */
  const isRootLike = (st: State, id: number): boolean => id === st.view.root || id === st.laid.lone;
  /** How long the pen takes over the stroke that reaches idea `id`, ms. */
  const strokeDur = (st: State, id: number): number => {
    const c = st.laid.curves.find((x) => x.id === id);
    if (c !== undefined) return curveMs(c);
    const t = st.laid.ticks.find((x) => x.id === id);
    return t === undefined ? 0 : tickMs(t);
  };

  /** How much of a piece of the contour is there now (the shader's own run from one weight to the other). */
  const weightOf = (h: Held): number => {
    const t = Math.min(1, Math.max(0, (now - h.start) / Math.max(h.dur, 1e-3)));
    return h.from + (h.to - h.from) * (h.to >= h.from ? 1 - (1 - t) ** 3 : t * t);
  };
  /**
   * THE CONTOUR kept to what is selected now: a piece that joins comes, one that leaves goes, each over its moment; the
   * ones further from the idea that leads come a little later, so the contour runs out along the branches.
   */
  const keepContour = (st: State, from: ContourFrom, s: SessionLook | undefined): void => {
    const pieces = s === undefined ? [] : contourOf(from, s);
    const middle = (p: ContourPiece): Pt => {
      if (p.kind === "words") return [(p.box.x0 + p.box.x1) / 2, (p.box.y0 + p.box.y1) / 2];
      const a = p.pts[0] ?? [0, 0];
      const b = p.pts[p.pts.length - 1] ?? a;
      return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    };
    const lead = s === undefined || s.box !== undefined ? undefined : st.shown.get(s.lead);
    const alone = s !== undefined && s.picked.size === 1 && s.drag === undefined && !s.box;
    // from one idea to the next: the contour runs along what joins them, and lets go of it as it arrives
    const way =
      alone && st.led !== 0 && st.led !== s.lead ? joinOf(from, st.led, s.lead) : undefined;
    st.led = alone ? s.lead : 0;
    const held = new Set<string>();
    for (const piece of pieces) {
      held.add(piece.key);
      const had = st.contour.get(piece.key);
      if (had !== undefined) {
        had.piece = piece;
        if (had.to === 1) continue;
        had.from = weightOf(had);
        had.to = 1;
        had.start = now;
        had.dur = CONTOUR.inMs;
        reach(now + had.dur);
        continue;
      }
      const c = middle(piece);
      const off = lead === undefined ? 0 : Math.hypot(c[0] - lead[0], c[1] - lead[1]);
      const start = now + Math.min(CONTOUR.flowMost, off * CONTOUR.flow);
      st.contour.set(piece.key, { piece, from: 0, to: 1, start, dur: CONTOUR.inMs });
      reach(start + CONTOUR.inMs);
    }
    const going = (h: Held, from0: number): void => {
      h.from = from0;
      h.to = 0;
      h.start = now;
      h.dur = CONTOUR.outMs;
      reach(now + h.dur);
      st.contourUntil = Math.max(st.contourUntil, now + h.dur);
    };
    for (const [key, h] of st.contour) {
      if (held.has(key)) continue;
      if (h.to === 1) going(h, weightOf(h));
      else if (now >= h.start + h.dur) st.contour.delete(key);
    }
    if (way !== undefined && !held.has(way.key)) {
      const h: Held = { piece: way, from: 0, to: 0, start: now, dur: 0 };
      st.contour.set(way.key, h);
      going(h, 1);
    }
  };

  /** A map's parts made for what is shown now, and written when they moved. */
  const parts = (
    e: Entity,
    st: State,
    look: MapLook,
    ink: RGB,
    coloured: boolean,
    room: MapRoom,
    s: SessionLook | undefined,
  ): void => {
    const laid = st.laid;
    const ideas = st.view.ideas;
    if (coloured && (st.colours === undefined || st.coloursRev !== st.rev)) {
      st.colours = branchColours(st.view.full);
      st.coloursRev = st.rev;
    }
    const colours = coloured ? st.colours : undefined;
    const red = look.pens["red"] ?? ink;
    let n = 1;
    for (const w of st.inks.values()) if (w.base !== undefined) n += 1;
    // an idea on the raster's road: its bitmap, and a wash a laid line when it is selected
    for (const r of st.rasters.values()) n += 1 + r.m.L.lines.length;
    n += laid.ticks.length;
    for (const c of laid.curves) n += curvePieces(c);
    for (const [id] of laid.at) if (ideas.get(id)?.ring === true) n += 1;
    const at = (id: number): Pt | undefined => placeOf(st, id, s);
    const boxOf = (id: number): (Extent & { k: number }) | undefined => {
      const m = laid.measured.get(id);
      const c = at(id);
      return m === undefined || c === undefined
        ? undefined
        : {
            x0: c[0] - m.w / 2,
            y0: c[1] - m.h / 2,
            x1: c[0] + m.w / 2,
            y1: c[1] + m.h / 2,
            k: m.k,
          };
    };
    const moving = (id: number): { was: Pt; now: Pt } | undefined => {
      const was = laid.at.get(id);
      const here = at(id);
      return was === undefined || here === undefined ? undefined : { was, now: here };
    };
    // the strokes between the words: each follows the two words it joins while they glide
    const tickNow = (t: Tick): Tick => {
      const from = moving(ideas.get(t.id)?.parent ?? 0);
      const to = moving(t.id);
      if (from === undefined || to === undefined) return t;
      const nearer = (p: Pt): number => {
        const da = Math.hypot(p[0] - from.was[0], p[1] - from.was[1]);
        const db = Math.hypot(p[0] - to.was[0], p[1] - to.was[1]);
        return da / Math.max(da + db, 1e-6);
      };
      return {
        id: t.id,
        a: follow(t.a, nearer(t.a), from, to),
        b: follow(t.b, nearer(t.b), from, to),
      };
    };
    const curveNow = (c: Curve): Curve => {
      const from = moving(c.from);
      const to = moving(c.id);
      if (from === undefined || to === undefined || (from.was === from.now && to.was === to.now))
        return c;
      const total = Math.max(lengthOf(c.pts), 1e-6);
      let run = 0;
      return {
        ...c,
        pts: c.pts.map((p, k) => {
          if (k > 0) {
            const q = c.pts[k - 1] as Pt;
            run += Math.hypot(p[0] - q[0], p[1] - q[1]);
          }
          return follow(p, run / total, from, to);
        }),
      };
    };
    const curves = laid.curves.map(curveNow);
    const ticks = laid.ticks.map(tickNow);
    const strokes = new Map<number, readonly Pt[]>();
    for (const c of curves) strokes.set(c.id, c.pts);
    for (const t of ticks) strokes.set(t.id, [t.a, t.b]);
    // the contour round what is selected: the colour of each idea's branch on it, or the pencil
    const tintOf = (id: number): ContourInk =>
      colours === undefined
        ? undefined
        : id === st.view.root || id === laid.lone
          ? "centre"
          : colours.line.get(isCount(id) ? countOf(id) : id);
    if (s !== undefined || st.contour.size > 0 || st.led !== 0)
      keepContour(
        st,
        {
          view: st.view,
          laid,
          boxOf,
          inkOf: tintOf,
          strokeOf: (id) => strokes.get(id),
        },
        s,
      );
    const held = [...st.contour.values()];
    for (const h of held) n += h.piece.kind === "words" ? 1 : Math.max(0, h.piece.pts.length - 1);
    n += 5; // the session's own: the contour, the idea that leads, a caret, the box, the place of a drop
    if (st.parts.length < n * PART_FLOATS)
      st.parts = new Float32Array(Math.ceil(n * 1.25) * PART_FLOATS);
    const out = st.parts;
    let i = 0;
    putPart(out, i, PART.paper, []);
    i += 1;
    // under the words: the contour's own quad over all its pieces, and a little more wash under the idea that leads several
    const round = contourBox(held.map((h) => h.piece));
    if (round !== undefined) {
      const writing = s?.writing === true && s.picked.size === 1;
      const [line, wash] = writing ? CONTOUR.writing : [1, 1];
      putPart(
        out,
        i,
        PART.contour,
        [
          (round.x0 + round.x1) / 2,
          (round.y0 + round.y1) / 2,
          (round.x1 - round.x0) / 2,
          (round.y1 - round.y0) / 2,
        ],
        [CONTOUR.hw, CONTOUR.alpha * line, CONTOUR.wash * wash, CONTOUR.pool * wash],
      );
      i += 1;
    }
    const led =
      s === undefined || s.picked.size < 2 || s.drag !== undefined ? undefined : boxOf(s.lead);
    if (s !== undefined && led !== undefined && s.box === undefined) {
      putPart(
        out,
        i,
        PART.lead,
        [
          (led.x0 + led.x1) / 2,
          (led.y0 + led.y1) / 2,
          (led.x1 - led.x0) / 2,
          (led.y1 - led.y0) / 2,
        ],
        [CONTOUR.words.x * EM * led.k, CONTOUR.lead],
        tint(tintOf(s.lead), look.pencil),
      );
      i += 1;
    }
    const wordInk = (id: number): number[] => {
      if (colours === undefined) return [0, 0, 0, INK.own];
      if (id === st.view.root || id === laid.lone) return [0, 0, 0, INK.centre];
      const c = colours.word.get(isCount(id) ? (ideas.get(id)?.parent ?? 0) : id);
      return c === undefined ? [0, 0, 0, INK.own] : [c[0], c[1], c[2], INK.colour];
    };
    // the words
    for (const [id, w] of st.inks) {
      if (w.base === undefined) continue;
      const c = at(id);
      if (c === undefined) continue;
      const m = w.m;
      putPart(
        out,
        i,
        PART.words,
        [c[0], c[1], m.w / 2 + 0.6 * EM * m.k, m.h / 2 + 0.5 * EM * m.k],
        [w.base, c[0] - m.cx, c[1] - m.cy, EM * m.k],
        wordInk(id),
      );
      i += 1;
    }
    for (const [id, r] of st.rasters) {
      const c = at(id);
      if (c === undefined || r.version !== room.rasterVersion()) continue;
      const m = r.m;
      const ox = c[0] - m.cx;
      const oy = c[1] - m.cy;
      // the wash under it first (the pen's wash is its run's own; the raster has none)
      for (const span of spansFor(m, washOf(s, id, m))) {
        putPart(out, i, PART.wash, [ox + span.x0, oy + span.y0, ox + span.x1, oy + span.y1]);
        i += 1;
      }
      const bw = r.at.w / r.band;
      const bh = r.at.h / r.band;
      putPart(
        out,
        i,
        PART.raster,
        [ox + bw / 2, oy + bh / 2, bw / 2, bh / 2],
        [r.at.x, r.at.y, r.at.w, r.at.h],
        wordInk(id),
        [r.band, ox, oy, 0],
      );
      i += 1;
    }
    const lineInk = (id: number): RGB | undefined => colours?.line.get(id);
    // an idea carried is lifted off its stroke: what it would hang from is the contour's to say
    const lifted = new Set(s?.drag?.ids ?? []);
    for (const t of ticks) {
      if (lifted.has(t.id)) continue;
      putTick(out, i, t, true, lineInk(t.id), st.strokes.get(`t:${t.id}`) ?? DRAWN);
      i += 1;
    }
    for (const c of curves)
      if (!lifted.has(c.id))
        i = putCurve(out, i, c, lineInk(c.id), st.strokes.get(`t:${c.id}`) ?? DRAWN);
    // the keepers' rings, in the red pen, each drawn after its word
    for (const [id] of laid.at) {
      const idea = ideas.get(id);
      const m = laid.measured.get(id);
      const c = at(id);
      const key = `r:${id}`;
      if (idea?.ring !== true || m === undefined || c === undefined || m.ink.text.length === 0) {
        st.strokes.delete(key);
        continue;
      }
      let when = st.strokes.get(key);
      if (when === undefined) {
        if (st.first) when = DRAWN;
        else {
          const start = Math.max(now, st.inks.get(id)?.end ?? now);
          when = { start: start - st.epoch, dur: ringMs(m) };
          reach(start + when.dur);
        }
        st.strokes.set(key, when);
      }
      putRing(out, i, id, m, c, red, when);
      i += 1;
    }
    // where what is carried would land between two ideas: a pen's line, over the words
    const bead = held.find((h) => h.piece.key === "w:over" && h.to === 1)?.piece;
    const over = s?.drag?.over;
    if (bead?.kind === "words" && over !== undefined && over.where !== "under") {
      const y = (bead.box.y0 + bead.box.y1) / 2;
      const k = laid.measured.get(over.id)?.k ?? 1;
      const c = colours?.line.get(over.id);
      putPart(
        out,
        i,
        PART.tick,
        [bead.box.x0, y, bead.box.x1, y],
        [CONTOUR.beadLine * EM * k, 0, 1, 0],
        c === undefined ? [0, 0, 0, INK.own] : [c[0], c[1], c[2], INK.colour],
      );
      i += 1;
    }
    // the caret, and the box drawn to select
    if (s !== undefined) {
      const m = laid.measured.get(s.lead);
      const c = at(s.lead);
      if (
        s.writing &&
        s.drag === undefined &&
        m !== undefined &&
        c !== undefined &&
        s.sel[0] === s.sel[1]
      ) {
        const ca = caretAt(m.L, Math.min(s.sel[0], m.ink.text.length));
        const w = SHEET.caret * EM * m.k;
        putPart(
          out,
          i,
          PART.caret,
          [c[0] - m.cx + ca.x - w / 2, c[1] - m.cy + ca.y - ca.above, w, ca.above + ca.below],
          [],
          wordInk(s.lead),
        );
        i += 1;
      }
      if (s.box !== undefined) {
        putPart(
          out,
          i,
          PART.box,
          [s.box.x0, s.box.y0, s.box.x1, s.box.y1],
          [BOX.hw, BOX.radius, BOX.wash],
        );
        i += 1;
      }
    }
    // last, the contour's pieces: drawn into its field, never on the paper
    const pieces0 = i;
    for (const h of held) i = putHeld(out, i, h, look.pencil, st.epoch);
    if (room.parts(e, out, i, i - pieces0)) counts = { ...counts, parts: counts.parts + 1 };
  };

  const view: EditorView = {
    committed: (e) => stateOf(e)?.map,
    setDraft(e, map, typed) {
      const st = stateOf(e);
      if (st === undefined) return;
      st.draft = map;
      st.typed = typed ?? 0;
      st.rev += 1;
      remake(e);
    },
    touch(e) {
      const st = stateOf(e);
      if (st === undefined) return;
      st.mark += 1;
      remake(e);
    },
    ideaAt(e, x, y) {
      const st = stateOf(e);
      if (st === undefined) return 0;
      const s = session(e);
      let best = 0;
      let area = Number.POSITIVE_INFINITY;
      for (const [id] of st.laid.at) {
        const m = st.laid.measured.get(id);
        const c = placeOf(st, id, s);
        if (m === undefined || c === undefined) continue;
        if (
          Math.abs(x - c[0]) <= m.w / 2 + 6 &&
          Math.abs(y - c[1]) <= m.h / 2 + 4 &&
          m.w * m.h < area
        ) {
          best = id;
          area = m.w * m.h;
        }
      }
      return best;
    },
    boxOf(e, id) {
      const st = stateOf(e);
      const m = st?.laid.measured.get(id);
      const c = st === undefined ? undefined : placeOf(st, id, session(e));
      if (m === undefined || c === undefined) return undefined;
      return {
        x0: c[0] - m.w / 2,
        y0: c[1] - m.h / 2,
        x1: c[0] + m.w / 2,
        y1: c[1] + m.h / 2,
        k: m.k,
      };
    },
    indexAt(e, id, x, y) {
      const st = stateOf(e);
      const m = st?.laid.measured.get(id);
      const c = st?.shown.get(id);
      if (m === undefined || c === undefined) return 0;
      return indexIn(m.L, x - (c[0] - m.cx), y - (c[1] - m.cy), m.ink.text.length);
    },
    shown(e) {
      const st = stateOf(e);
      return st === undefined ? [] : order(st.view).filter((id) => st.laid.at.has(id));
    },
    seed(e, from) {
      const st = stateOf(e);
      if (st !== undefined) st.seeds = from;
    },
    lists: (e) => stateOf(e)?.lists !== "each",
    reveal(e, id) {
      const st = stateOf(e);
      if (st === undefined || st.hand === undefined) return;
      st.reveal = id;
      remake(e);
    },
    whole(e) {
      const st = stateOf(e);
      if (st !== undefined) glideTo(e, st, st.whole);
    },
  };
  const editor: MapEditor = new MapEditor(view);
  /** Does anything on the map move on its own: its ideas to their places, its view? */
  const gliding = (st: State): boolean =>
    st.glides.size > 0 || st.restGlide !== undefined || st.handGlide !== undefined;

  /** The pointer at (x, y) of the sheet, as the editor reads it. */
  const pointerAt = (st: State, x: number, y: number, count: number): PointerAt => {
    const [mx, my] = toMap(st.at, x, y);
    return { x: mx, y: my, count, slop: (4 * px) / st.at.k, ...mods };
  };
  /** What is carried (or a box being drawn) at the sheet's edge slides the map, `dt` ms of it: true while it does. */
  const pushEdge = (dt: number): boolean => {
    const p = pointer;
    const st = p === undefined ? undefined : stateOf(p.e);
    if (p === undefined || st?.hand === undefined) return false;
    const s = session(p.e);
    if (s === undefined || (s.drag === undefined && s.box === undefined)) return false;
    const [fx, fy] = edgePush([p.x, p.y], st.rect, VIEW.edge.zone * px);
    if (fx === 0 && fy === 0) return false;
    const step = ((VIEW.edge.speed * Math.min(dt, 50)) / 1000) * px;
    moveHand(p.e, st, panned(st.hand, fx * step, fy * step));
    st.at = st.hand ?? st.at;
    editor.move(pointerAt(st, p.x, p.y, 0));
    return true;
  };

  /** Is what is carried at the sheet's edge now? */
  const pushing = (): boolean => {
    const p = pointer;
    const st = p === undefined ? undefined : stateOf(p.e);
    const s = p === undefined ? undefined : session(p.e);
    if (p === undefined || st?.hand === undefined || s === undefined) return false;
    if (s.drag === undefined && s.box === undefined) return false;
    const [fx, fy] = edgePush([p.x, p.y], st.rect, VIEW.edge.zone * px);
    return fx !== 0 || fy !== 0;
  };

  return {
    editor,
    view,
    viewOf: (e, props, rect, held) => viewNow(lay(e, props, rect), held),
    draw(e, props, rect, look, zoomDpr = 1) {
      const st = lay(e, props, rect);
      advance(st);
      const atlas = face();
      const room = roomOf(host);
      const s = session(e);
      const ink = look.pens[stringProp(props, "pen", "ball")] ??
        Object.values(look.pens)[0] ?? [0, 0, 0];
      const coloured = stringProp(props, "colour", "branch") !== "ink";
      if (st.laid === NOTHING_LAID) {
        // neither a hand nor a text raster lent, or neither landed: the paper alone (asked again when one lands)
        if (room !== undefined) room.freeParts(e);
      } else if (room === undefined) {
        restless = true; // the pass is not made yet: nothing to write into — the next step writes it
      } else {
        if (atlas !== undefined) room.face(atlas);
        write(e, st, atlas, room, s);
        // a look the raster atlas turned over under is laid again at the next step
        if (!rasterise(e, st, room, zoomDpr)) {
          restless = true;
          host?.wake?.();
        }
        const washed =
          st.rasters.size === 0 ? "" : `${s?.writing === true}|${s?.sel.join(":") ?? ""}`;
        const key = `${st.rev}|${st.mark}|${coloured ? 1 : 0}|${stringProp(props, "pen", "ball")}|${lookId(look)}|${washed}`;
        if (key !== st.drawn || st.stale || st.glides.size > 0 || s?.drag !== undefined) {
          parts(e, st, look, ink, coloured, room, s);
          st.drawn = key;
          st.stale = false;
        }
        room.at(penTime());
        st.first = false;
      }
      const root = st.laid.measured.get(st.view.root);
      const c = st.shown.get(st.view.root) ?? [0, 0];
      const half = root === undefined ? EM : root.w / 2;
      const plain: RGB[] = [ink, ink, ink, ink];
      return {
        epoch: st.epoch,
        span: [c[0] - half, c[0] + half],
        stops: coloured && st.colours !== undefined ? [...st.colours.centre] : plain,
      };
    },
    rungOf(e, zoomDpr) {
      const st = stateOf(e);
      if (st === undefined || st.rasters.size === 0) {
        // not drawn yet, or the pen's alone: a map with an idea on the raster's road is asked again once it is laid
        let any = false;
        if (st !== undefined)
          for (const m of st.laid.measured.values()) any ||= m.road === "raster";
        if (!any) return PEN_RUNG;
      }
      return Math.round(Math.log2(bandFor(zoomDpr * (st?.at.k ?? 1))));
    },
    partAt: (e, x, y) => (view.ideaAt(e, x, y) !== 0 ? "idea" : "sheet"),
    sizeOf: (e) => stateOf(e)?.rect,
    toSheet(e, x, y) {
      const st = stateOf(e);
      return st === undefined ? undefined : toSheet(st.at, x, y);
    },
    toMap(e, x, y) {
      const st = stateOf(e);
      return st === undefined ? undefined : toMap(st.at, x, y);
    },
    pan(e, dx, dy) {
      const st = stateOf(e);
      if (st?.hand !== undefined) moveHand(e, st, panned(st.hand, dx * px, dy * px));
    },
    zoom(e, x, y, by) {
      const st = stateOf(e);
      if (st?.hand !== undefined) moveHand(e, st, zoomed(st.hand, [x, y], by));
    },
    adopt(e, cell, map) {
      const st = stateOf(e);
      if (st === undefined) return;
      st.cell = cell;
      st.map = map;
      st.rev += 1;
      remake(e);
    },
    setMods(m) {
      mods = m;
    },
    setPx(p) {
      if (p > 0 && Number.isFinite(p)) px = p;
    },
    setCarried(how) {
      carried = how !== undefined;
      if (how === "press") notMine = true;
    },
    carried: () => carried,
    penTime,
    stats: () => ({ ...counts }),
    held(e, events: readonly HeldEvent[]) {
      const st = stateOf(e);
      if (st === undefined) return;
      for (const ev of events) {
        if (ev.type === "wheel") {
          // a plain wheel slides the sheet over the map: two fingers, or a mouse's wheel
          if (st.hand !== undefined) moveHand(e, st, panned(st.hand, ev.dx * px, ev.dy * px));
          continue;
        }
        if (notMine) {
          // the press that slides the map (Space held), and its end
          if (ev.phase === "up") notMine = false;
          continue;
        }
        const p = pointerAt(st, ev.x, ev.y, ev.count);
        if (ev.phase === "down") {
          if (ev.button !== 0) continue;
          if (editor.on() !== e && !editor.begin(e, view.ideaAt(e, p.x, p.y) || undefined))
            continue;
          pointer = { e, x: ev.x, y: ev.y };
          editor.down(p);
        } else if (ev.phase === "move") {
          if (pointer !== undefined) pointer = { e, x: ev.x, y: ev.y };
          editor.move(p);
        } else {
          pointer = undefined;
          editor.up(p);
        }
      }
    },
    tick(t) {
      const dt = Math.max(0, t - now);
      now = t;
      let want = restless;
      restless = false;
      // a face landed (or was found missing): every map is laid and written again
      const v = faces()?.version() ?? seenFaces;
      const tv = text()?.version() ?? seenText;
      if (v !== seenFaces || tv !== seenText) {
        seenFaces = v;
        seenText = tv;
        want = true;
      }
      pushEdge(dt);
      for (const [e, st] of states) {
        // a piece of the contour is gone: the map's parts are made again without it
        if (st.contourUntil !== 0 && t >= st.contourUntil) {
          st.contourUntil = 0;
          st.mark += 1;
          host?.remake?.(e);
        } else if (gliding(st)) {
          // a glide runs: the map is made again each frame until it lands. It is stepped here, by the clock, so one on a map
          // the desk is not drawing ends too, and the desk sleeps
          advance(st);
          ({ at: st.resting, glide: st.restGlide } = glided(st.resting, st.restGlide));
          if (st.hand !== undefined)
            ({ at: st.hand, glide: st.handGlide } = glided(st.hand, st.handGlide));
          host?.remake?.(e);
        }
      }
      // THE PEN moved since the last tick, or a stroke is being drawn: only its time moves — the frame drawn again with
      // no record remade (`KindHost.redraw`); a host without the door has the records remade instead
      const moved = clock.tick(t);
      if (moved || t < horizon + 34) {
        if (host?.redraw !== undefined) host.redraw();
        else want = true;
      }
      roomOf(host)?.at(penTime());
      return want;
    },
    due(t) {
      if (restless || (faces()?.version() ?? seenFaces) !== seenFaces) return t;
      if ((text()?.version() ?? seenText) !== seenText) return t;
      for (const st of states.values())
        if (gliding(st) || (st.contourUntil !== 0 && t >= st.contourUntil)) return t;
      if (pushing()) return t;
      if (t < horizon) return t;
      return clock.due(t);
    },
    forget(e) {
      const st = states.get(e);
      if (st === undefined) return;
      const room = roomOf(host);
      for (const [id, w] of st.inks) {
        if (w.base !== undefined) room?.free(keyOf(e, id));
        clock.forget(keyOf(e, id));
      }
      for (const id of st.rasters.keys()) room?.freeRaster(keyOf(e, id));
      room?.freeParts(e);
      states.delete(e);
      if (editor.on() === e) editor.outside(e);
    },
    dispose() {
      unsubscribe?.();
      unsubscribeText?.();
      editor.attach(undefined);
      const room = roomOf(host);
      for (const [e, st] of states) {
        for (const [id, w] of st.inks) if (w.base !== undefined) room?.free(keyOf(e, id));
        room?.freeParts(e);
      }
      states.clear();
      clock.clear();
    },
  };
}
