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
// The EDITOR (editor.ts) works a map through this state: it is the editor's view of the map as drawn, and it draws
// the editor's session — the draft, the caret, the selected ideas' wash, the brackets, a drag, the box.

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
import { type EditorView, MapEditor, type Mods, NO_MODS, type SessionLook } from "./editor";
import type { Pt } from "./geometry";
import { MAP_ANCHOR, MAP_LEAVES, MAP_SHAPES, MAP_SIZE, type MapLeaves, type MapShape } from "./ids";
import { EM, type Extent, fitRect, MAP_BLEED, MAP_FACE, SHEET, type SheetRect } from "./law";
import { layoutMap } from "./layout";
import {
  type Face,
  type Laid,
  type LayoutCache,
  layoutCache,
  type Measured,
  NOTHING_LAID,
} from "./measure";
import { decodeMap, type Idea, isCount, type MapView, type MindMap, order, viewOf } from "./model";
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

/** What `draw` answers for one map's record. */
export interface MapDrawn {
  /** The sheet as drawn, sheet units about the centre's word. */
  readonly sheet: SheetRect;
  /** The strokes' epoch, ms on the desk's clock. */
  readonly epoch: number;
  /** The centre's words' left and right, sheet units, and its four colours (a map coloured by branch). */
  readonly span: readonly [number, number];
  readonly stops: readonly RGB[];
}

/** A map's sheet as it should be written: its size, and where the centre's word stands in it. */
export interface Fit {
  readonly w: number;
  readonly h: number;
  readonly ax: number;
  readonly ay: number;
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
   * A map's sheet for its geometry: its cell read and laid if it moved. `rect`: the object's size; the sheet as drawn
   * (sheet units about the centre's word) and where that word stands from the rect's top-left.
   */
  sheetOf(
    e: Entity,
    props: Readonly<Record<string, unknown>>,
    rect: { readonly w: number; readonly h: number },
  ): { readonly sheet: SheetRect; readonly anchor: Pt; readonly scale: number };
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
  /** A point of the hand (the open extent's units, centred) in map `e`'s sheet units; undefined for a map not drawn. */
  heldPoint(e: Entity, x: number, y: number): Pt | undefined;
  /** A point of map `e`'s sheet in the open extent's units, centred (the object's rect: what the hand frames). */
  toExtent(e: Entity, x: number, y: number): Pt | undefined;
  /** The object's size as map `e` was last resolved. */
  rectOf(e: Entity): { readonly w: number; readonly h: number } | undefined;
  /**
   * The sheet as map `e` is DRAWN now, in the open extent's units, centred as its rect is: the rect itself at rest, and
   * while an idea is written the paper grown past it (its size lands with the words).
   */
  drawnBox(e: Entity): Extent | undefined;
  /** The hand's commit landed: `map` is the document's from now, its cell `cell` (no read of it is owed). */
  adopt(e: Entity, cell: string, map: MindMap): void;
  /** The sheet a map would take, laid as map `e` is (the hand writes it with the map); undefined with no face. */
  fitOf(e: Entity, map: MindMap): Fit | undefined;
  /** The maps whose written size is not their sheet's (an agent's change, another desktop's): the hand writes it. */
  misfits(): ReadonlyMap<Entity, Fit>;
  /** The keys held, and how far a press may move and still be a click (the hand's word, for the presses the desk tells). */
  setMods(mods: Mods, slop?: number): void;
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
  fit: SheetRect;
  sheet: SheetRect;
  rect: { w: number; h: number };
  anchor: Pt;
  /**
   * World units a sheet unit: 1 on a map whose written size is its sheet's. A map drawn in a rect that is not its
   * sheet's yet (an agent's change not sized, a specimen) is drawn smaller about its centre's word, inside the rect.
   */
  scale: number;
  readonly shown: Map<number, Pt>;
  readonly glides: Map<number, Glide>;
  seeds: ReadonlyMap<number, Pt> | undefined;
  readonly inks: Map<number, Written>;
  readonly rasters: Map<number, Rastered>;
  readonly strokes: Map<string, StrokeMoment>;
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
/** The rung of a map the pen writes whole: its record reads no zoom (a power of two's exponent is never this). */
const PEN_RUNG = 1_000;
const GLIDE_MS = 240;
/** The desk's plain ease (the pen's own): cubic-bezier(.25, .1, .25, 1), near enough for a glide. */
const ease = (t: number): number => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};
const enumOf = <T extends string>(v: unknown, among: readonly T[], fallback: T): T =>
  typeof v === "string" && (among as readonly string[]).includes(v) ? (v as T) : fallback;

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
  const misfit = new Map<Entity, Fit>();
  const metricsOf = new WeakMap<HandAtlas, HandMetrics>();
  const atlasIds = new WeakMap<HandAtlas, number>();
  let nextAtlas = 1;
  let now = 0;
  let horizon = 0;
  let restless = false;
  let seenFaces = faces()?.version() ?? 0;
  let mods: Mods = NO_MODS;
  let slop = 4;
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
      fit: { x: -MAP_ANCHOR.x, y: -MAP_ANCHOR.y, w: MAP_SIZE.w, h: MAP_SIZE.h },
      sheet: { x: -MAP_ANCHOR.x, y: -MAP_ANCHOR.y, w: MAP_SIZE.w, h: MAP_SIZE.h },
      rect: { w: MAP_SIZE.w, h: MAP_SIZE.h },
      anchor: [MAP_ANCHOR.x, MAP_ANCHOR.y],
      scale: 1,
      shown: new Map(),
      glides: new Map(),
      seeds: undefined,
      inks: new Map(),
      rasters: new Map(),
      strokes: new Map(),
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
    st.anchor = [numberProp(props, "ax", MAP_ANCHOR.x), numberProp(props, "ay", MAP_ANCHOR.y)];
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
    const s = session(e);
    if (st.laidRev !== st.rev || st.laidKey !== key) {
      st.laidRev = st.rev;
      st.laidKey = key;
      const active = st.draft ?? st.map;
      st.view = viewOf(active);
      if (by === undefined) {
        st.laid = NOTHING_LAID;
        st.fit = { x: -st.anchor[0], y: -st.anchor[1], w: st.rect.w, h: st.rect.h };
      } else {
        counts = { ...counts, layouts: counts.layouts + 1 };
        st.laid = layoutMap(st.view, by, st.shape, { lists: st.lists, joins: "line" }, st.cache);
        st.fit = fitRect(st.laid.box);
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
    // the sheet as drawn: it grows under the pen and is trimmed when the pen is put down (WW-D6 a)
    if (s === undefined) st.sheet = st.fit;
    else {
      const x0 = Math.min(st.sheet.x, st.fit.x);
      const y0 = Math.min(st.sheet.y, st.fit.y);
      const x1 = Math.max(st.sheet.x + st.sheet.w, st.fit.x + st.fit.w);
      const y1 = Math.max(st.sheet.y + st.sheet.h, st.fit.y + st.fit.h);
      st.sheet = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    // inside the rect it has: while no draft is open, a sheet bigger than the object's size is drawn smaller about the
    // centre's word until its size is written; a draft's sheet grows under the pen at its own size
    if (st.draft !== undefined || by === undefined) st.scale = 1;
    else {
      const [ax, ay] = st.anchor;
      const f = st.sheet;
      const room = (have: number, need: number): number =>
        need > 0.5 ? Math.max(0, have) / need : 1;
      st.scale = Math.max(
        0.01,
        Math.min(
          1,
          room(ax, -f.x),
          room(st.rect.w - ax, f.x + f.w),
          room(ay, -f.y),
          room(st.rect.h - ay, f.y + f.h),
        ),
      );
    }
    // a size that is not the sheet's is the hand's to write (not while a draft is open: its landing writes it)
    const want: Fit = { w: st.fit.w, h: st.fit.h, ax: -st.fit.x, ay: -st.fit.y };
    const off =
      by !== undefined &&
      st.draft === undefined &&
      (Math.abs(want.w - st.rect.w) > 0.5 ||
        Math.abs(want.h - st.rect.h) > 0.5 ||
        Math.abs(want.ax - st.anchor[0]) > 0.5 ||
        Math.abs(want.ay - st.anchor[1]) > 0.5);
    if (off) {
      if (!misfit.has(e)) host?.wake?.();
      misfit.set(e, want);
    } else misfit.delete(e);
    return st;
  };

  /** An idea's wash now: the letters selected in it, or the whole of it when it is one of several selected, or in the box. */
  const washOf = (
    s: SessionLook | undefined,
    id: number,
    m: Measured,
  ): [number, number] | undefined => {
    if (s === undefined) return undefined;
    const n = m.ink.text.length;
    if (n === 0) return undefined;
    if (s.box?.ids.includes(id) === true) return [0, n];
    if (s.drag !== undefined) return undefined;
    if (s.writing) return s.lead === id && s.sel[1] > s.sel[0] ? [s.sel[0], s.sel[1]] : undefined;
    return s.picked.size > 1 && s.picked.has(id) ? [0, n] : undefined;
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
      // the idea's own size is in its layout: the density is texels a SHEET unit, at the size the map is drawn
      const band = bandFor(zoomDpr * st.scale);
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
    n += 8; // the session's pencil: a caret, brackets, a slot, a box
    if (st.parts.length < n * PART_FLOATS)
      st.parts = new Float32Array(Math.ceil(n * 1.25) * PART_FLOATS);
    const out = st.parts;
    let i = 0;
    putPart(out, i, PART.paper, []);
    i += 1;
    const at = (id: number): Pt | undefined => placeOf(st, id, s);
    const moving = (id: number): { was: Pt; now: Pt } | undefined => {
      const was = laid.at.get(id);
      const here = at(id);
      return was === undefined || here === undefined ? undefined : { was, now: here };
    };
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
    // the strokes between the words: each follows the two words it joins while they glide
    const lineInk = (id: number): RGB | undefined => colours?.line.get(id);
    for (const t of laid.ticks) {
      const from = moving(ideas.get(t.id)?.parent ?? 0);
      const to = moving(t.id);
      let tick = t;
      if (from !== undefined && to !== undefined) {
        const nearer = (p: Pt): number => {
          const da = Math.hypot(p[0] - from.was[0], p[1] - from.was[1]);
          const db = Math.hypot(p[0] - to.was[0], p[1] - to.was[1]);
          return da / Math.max(da + db, 1e-6);
        };
        tick = {
          id: t.id,
          a: follow(t.a, nearer(t.a), from, to),
          b: follow(t.b, nearer(t.b), from, to),
        };
      }
      putTick(out, i, tick, true, lineInk(t.id), st.strokes.get(`t:${t.id}`) ?? DRAWN);
      i += 1;
    }
    for (const c of laid.curves) {
      const from = moving(c.from);
      const to = moving(c.id);
      let curve = c;
      if (from !== undefined && to !== undefined && (from.was !== from.now || to.was !== to.now)) {
        const total = Math.max(lengthOf(c.pts), 1e-6);
        let run = 0;
        curve = {
          ...c,
          pts: c.pts.map((p, k) => {
            if (k > 0) {
              const q = c.pts[k - 1] as Pt;
              run += Math.hypot(p[0] - q[0], p[1] - q[1]);
            }
            return follow(p, run / total, from, to);
          }),
        };
      }
      i = putCurve(out, i, curve, lineInk(c.id), st.strokes.get(`t:${c.id}`) ?? DRAWN);
    }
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
    // the session's pencil
    if (s !== undefined) {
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
      const frame = (b: Extent & { k: number }): number[] => {
        const pad = SHEET.bracket.pad * EM * b.k;
        return [
          (b.x0 + b.x1) / 2,
          (b.y0 + b.y1) / 2,
          (b.x1 - b.x0) / 2 + pad,
          (b.y1 - b.y0) / 2 + pad * 0.4,
        ];
      };
      const pencil = (b: Extent & { k: number }): number[] => [
        SHEET.bracket.arm * EM * Math.min(1.6, b.k),
        SHEET.bracket.hw * EM,
        0.1 * EM,
        0,
      ];
      const lead = boxOf(s.lead);
      if (s.drag === undefined && lead !== undefined) {
        if (s.writing) {
          const m = laid.measured.get(s.lead);
          const c = at(s.lead);
          if (m !== undefined && c !== undefined && s.sel[0] === s.sel[1]) {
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
        } else {
          putPart(out, i, PART.brackets, frame(lead), pencil(lead));
          i += 1;
        }
      }
      const over = s.drag?.over;
      const target = over === undefined ? undefined : boxOf(over.id);
      if (over !== undefined && target !== undefined) {
        if (over.where === "under") {
          putPart(out, i, PART.brackets, frame(target), pencil(target));
        } else {
          const h = SHEET.slot.h * EM * target.k;
          const y = over.where === "before" ? target.y0 - h * 0.6 : target.y1 + h * 0.6;
          putPart(
            out,
            i,
            PART.slot,
            [
              (target.x0 + target.x1) / 2,
              y,
              (target.x1 - target.x0) / 2 + SHEET.slot.pad * EM,
              h / 2,
            ],
            [SHEET.slot.hw * EM],
          );
        }
        i += 1;
      }
      if (s.box !== undefined) {
        putPart(out, i, PART.box, [s.box.x0, s.box.y0, s.box.x1, s.box.y1], [SHEET.box.hw]);
        i += 1;
      }
    }
    if (room.parts(e, out, i)) counts = { ...counts, parts: counts.parts + 1 };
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
  };
  const editor: MapEditor = new MapEditor(view);

  /** A point of the hand (the open extent's units, centred) in a map's sheet units. */
  const heldPoint = (st: State, x: number, y: number): Pt => [
    (x + st.rect.w / 2 - st.anchor[0]) / st.scale,
    (y + st.rect.h / 2 - st.anchor[1]) / st.scale,
  ];

  return {
    editor,
    view,
    sheetOf(e, props, rect) {
      const st = lay(e, props, rect);
      return { sheet: st.sheet, anchor: st.anchor, scale: st.scale };
    },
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
          st.rasters.size === 0 ? "" : `${s?.picked.size ?? 0}|${s?.sel.join(":") ?? ""}`;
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
        sheet: st.sheet,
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
      return Math.round(Math.log2(bandFor(zoomDpr * (st?.scale ?? 1))));
    },
    partAt: (e, x, y) => (view.ideaAt(e, x, y) !== 0 ? "idea" : "sheet"),
    heldPoint(e, x, y) {
      const st = stateOf(e);
      return st === undefined ? undefined : heldPoint(st, x, y);
    },
    toExtent(e, x, y) {
      const st = stateOf(e);
      return st === undefined
        ? undefined
        : [
            x * st.scale + st.anchor[0] - st.rect.w / 2,
            y * st.scale + st.anchor[1] - st.rect.h / 2,
          ];
    },
    rectOf: (e) => stateOf(e)?.rect,
    drawnBox: (e) => {
      const st = stateOf(e);
      if (st === undefined) return undefined;
      // the centre's word stands at the anchor in the rect; the sheet is drawn about it, at its scale
      const x0 = st.anchor[0] + st.sheet.x * st.scale - st.rect.w / 2;
      const y0 = st.anchor[1] + st.sheet.y * st.scale - st.rect.h / 2;
      return { x0, y0, x1: x0 + st.sheet.w * st.scale, y1: y0 + st.sheet.h * st.scale };
    },
    adopt(e, cell, map) {
      const st = stateOf(e);
      if (st === undefined) return;
      st.cell = cell;
      st.map = map;
      st.rev += 1;
      remake(e);
    },
    fitOf(e, map) {
      const st = stateOf(e);
      const by = faceFor();
      if (st === undefined || by === undefined) return undefined;
      const laid = layoutMap(
        viewOf(map),
        by,
        st.shape,
        { lists: st.lists, joins: "line" },
        st.cache,
      );
      const fit = fitRect(laid.box);
      return { w: fit.w, h: fit.h, ax: -fit.x, ay: -fit.y };
    },
    misfits: () => misfit,
    setMods(m, s) {
      mods = m;
      if (s !== undefined && s > 0) slop = s;
    },
    penTime,
    stats: () => ({ ...counts }),
    held(e, events: readonly HeldEvent[]) {
      const st = stateOf(e);
      if (st === undefined) return;
      for (const ev of events) {
        if (ev.type !== "pointer") continue;
        const [x, y] = heldPoint(st, ev.x, ev.y);
        const p = { x, y, count: ev.count, slop, ...mods };
        if (ev.phase === "down") {
          if (ev.button !== 0) continue;
          if (editor.on() !== e && !editor.begin(e, view.ideaAt(e, x, y) || undefined)) continue;
          editor.down(p);
        } else if (ev.phase === "move") editor.move(p);
        else editor.up(p);
      }
    },
    tick(t) {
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
      // a glide runs: its map's parts are made again each frame until it lands
      for (const [e, st] of states) if (st.glides.size > 0) host?.remake?.(e);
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
      for (const st of states.values()) if (st.glides.size > 0) return t;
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
      misfit.delete(e);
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
      misfit.clear();
      clock.clear();
    },
  };
}
