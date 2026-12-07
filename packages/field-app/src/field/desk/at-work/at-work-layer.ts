import { HOLD, type HostPassDoor, type HostPassState } from "@vibecook/ice/desk";
import type { SparkId } from "@vibefield/contracts";
import {
  createDrivenStage,
  type DrivenStage,
  loadSparklings,
  type Sparklings,
  type SparkStatus,
} from "@vibefield/design-kit/spark-face";
import { type DeskGlassItems, deskGlassItems } from "../glass/desk-glass-items";
import type { PeersHidden } from "../peers/peers-model";
import { type AtWorkAtlas, type AtWorkPrintedStar, createAtWorkAtlas } from "./at-work-atlas";
import { atWorkCovers } from "./at-work-hand";
import {
  type AtWorkInk,
  type AtWorkInks,
  type InkTone,
  type Rgb01,
  readAtWorkInks,
} from "./at-work-ink";
import {
  AT_WORK,
  AT_WORK_EASE,
  AT_WORK_STAR_PROPS,
  type AtWorkMarks,
  type AtWorkObjectState,
  type AtWorkStar,
  atWorkBoardGesture,
  atWorkBoardWake,
  type ScreenFrame,
  stepAtWork,
} from "./at-work-model";
import { AT_WORK_ROWS, type AtWorkShaderColours, atWorkShaderColours } from "./at-work-shader";
import {
  AT_WORK_DOM_INKS,
  type AtWorkBox,
  type AtWorkDrawnObject,
  type AtWorkForm,
  type AtWorkShape,
  atWorkIds,
  atWorkPlacementsOf,
  atWorkShapeOf,
} from "./at-work-shape";
import type { AtWorkBoard } from "./at-work-store";

// THE AT-WORK LAYER (item 550, 2026-11-18; GP-6e, 2026-12-04; DESIGN.md §8 "At work on the mat", §6 "At work on the
// mat", §2.10 "the desk is a stage"). What the marks are and keep between frames, and everything of them that is not
// drawn in the desk's own frame. The marks themselves are drawn by their host pass inside ICE's frame
// (`at-work-pass.ts`, ICE petition I63): each frame it places every marked object from the frame ICE drew it in, steps
// it over this layer's `memory` (`stepAtWorkPlaced`, the one step), packs its rows (`packAtWork`, the table in
// `at-work-shader.ts`) and hands the frame back (`present`), so the layer writes the DOM's elements' places — a spark's
// star still and each chip on the line's glass — and drives the live star's stage in that same frame. Nothing of the
// mark is a frame apart from the camera, and the layer keeps no canvas, context, loop or timer of the marks' own.
//
// THE FORMS (`form`). The pass draws (`"pass"`) once its door on the desk says `ready`, the root spells the marks'
// tokens and the window can bake a sticker (`canBake`); else THE DOM FORM stands (`"dom"`): a still CSS stroke in the
// ink and each sticker a chip with `AgentIcon` — never a blank. It stands while the pass is made (its pipeline compiles
// at the first mark), refused, struck or ended, while the tokens are unspelled, and where nothing can bake. The forms
// switch on the door's word (`onStatus`), never a poll. The DOM form is stepped on the desk's own step (`stepDom`, the
// mount's hook) and is still: stepped as under reduced motion, it asks the desk only for the frames its fades need
// (`due`, the mount's registered wake).
//
// SLEEP AND WAKE (DESIGN.md §6 M5). The marks ask the desk for its frames (`atWorkDue`: the pass's `due`, the DOM form's
// registered wake): none at rest, about 60 a second while a mark on screen moves, one at a ring's or a chip's time.
// Whatever moves outside a frame — the sparks read, a spark's status in Chat's list, a bake landing, the tokens read, a
// theme's turn, reduced motion turned, the verdict lifted — is a `touch`: the pass's door wakes the desk, or the desk is
// woken for the DOM form's step. While the layer stands hidden (the desk not drawing, a cover, the board out) the pass
// draws nothing, the DOM form is not placed, and nothing is asked. Doors: `atWorkDraws()`, `atWorkStageFrames()`,
// `atWorkStageContexts()`, `atWorkRecord()`.
//
// A SPARK'S LIVE STAR is drawn on this desk's own stage (DESIGN.md §2.10 "the desk is a stage"): the kit's driven stage
// (`createDrivenStage`) on a canvas of its own in the layer's box, over the desk's canvas and below the stills and the
// chips, made for the first live star and let go once none is live (each star is live while its work moves or its
// status changes, and for the desk's ambient after). It wears its spark's status as Chat's list holds it
// (`sparkStatus`, the one status on every surface), and with none it is its still; its props are on or off by
// `AT_WORK_STAR_PROPS`. The pass places each face and renders the stage from its own frame (`present`), so a star and
// its line land together; while the stage draws a star its still stands aside, and the pass keeps asking for frames.
// The stage is made, and sized, OUTSIDE the desk's frame — after the frame that wants it, and on its box's resize — for
// its engine measures its canvas; in the frame it is only drawn. Where the stage cannot be had (no engine, no WebGL2,
// its context lost) the star is its still until no star is live.
//
// THE HAND'S COVER (2026-11-24; DESIGN.md §8 When not). While something is in hand, or flying home after the put-down,
// the scene carries its silhouette (`hand`); every object but the held one (`held`) is drawn as lying under it, the
// cover outlasting the dim while the desk comes back: its row says so and the shader masks its band and its seats (a
// sticker, a count) out of the silhouette by the pixel, a live star or a still or a chip whose centre it covers stands
// at none, and the DOM form hides such an object's frame whole where its reach meets the silhouette
// (`atWorkPlacementsOf`). A hand that moves is a new frame, as a camera move is.
//
// WHAT IT PLACES OVER THE CANVAS (LG-2b, 2026-12-06). Each frame that shows the marks reports the boxes its elements
// stand in at an opacity — the live stars, the stills, the chips and, in the DOM form, the frames and stickers — to the
// window's registry (`deskGlassItems`); hidden or dropped, it reports none.
//
// NO COLOUR IS WRITTEN HERE: every colour is a root token (the shader's `atWorkShaderColours`, the ink's
// `readAtWorkInks`), the toolkit's colour for a project, or a printed star's palette (the atlas). The tokens are read
// OUTSIDE the desk's frame, which never reads style: when the layer is attached, after the theme turns (`setTheme`),
// when its owner says so (`setTokens`), and on a timer while a read finds the root not yet spelled.

// ———————————————————————————————————————————————————————————————— the numbers

const MOST_OBJECTS = 64;

/** Item 550 (2026-11-18): the layer's own numbers. */
export const AT_WORK_LAYER = {
  /** at most this many objects in one draw (a board with more draws the first, in the feed's order) */
  mostObjects: MOST_OBJECTS,
  /** the rows' storage, made once: every object's row and its strokes' and seats', at the most objects */
  rows: MOST_OBJECTS * (1 + AT_WORK_ROWS.strokes + AT_WORK.seat.most),
  /** a token read that found the root not yet spelled (the stylesheet still arriving) is tried again this often, at
   * most this many times */
  tokenRetryMs: 250,
  tokenTries: 8,
  /** GP-6c (2026-12-03): a moving mark asks the desk for about this many frames a second (GP-1's pace)… */
  perSecond: 60,
  /** …the next at this share of the period after the last, so a 120 Hz display draws every second vsync */
  lead: 0.75,
  /** GP-8 (2026-12-04; DESIGN.md §6 "At rest"): while all that moves is long (the ink at work, a ring out), about
   * this many a second… */
  inkPerSecond: 30,
  /** …the next at this share of ITS period. Three quarters of a thirtieth is exactly a 120 Hz display's third vsync,
   * and the pace would fall between 30 and 40; seven eighths lies between its third and its fourth, and under a 60 Hz
   * display's second */
  inkLead: 0.875,
} as const;

/** GP-6c: how long after a frame a mark making a GESTURE asks for the next, ms: `0.75 × (1000 / 60)`, 12.5. */
export const AT_WORK_PACE = AT_WORK_LAYER.lead * (1000 / AT_WORK_LAYER.perSecond);

/** GP-8: how long after a frame the long motions (the ink at work, a ring out) ask for the next, ms:
 * `0.875 × (1000 / 30)`, about 29.17. */
export const AT_WORK_INK_PACE = AT_WORK_LAYER.inkLead * (1000 / AT_WORK_LAYER.inkPerSecond);

/** Item 550 (2026-11-18): while anything is in hand every other object's marks dim with the out-of-focus desk, at the
 * hand's own pace as the desk's blur and dim go (ICE's `HOLD`): over 560 ms as it is picked up and back over 440 ms as
 * it is put back, both on the island curve (DESIGN.md §6 "At work on the mat", Something in hand; §8 "At work on the
 * mat", When not). */
export const AT_WORK_FOCUS = {
  /** the level the other objects' marks dim to */
  dimmed: 0.35,
  /** the pickup's time and the put-back's: the hand's own (`HOLD.inMs`, `HOLD.outMs`) */
  inMs: HOLD.inMs,
  outMs: HOLD.outMs,
} as const;

// ———————————————————————————————————————————————————————————————— the scene a frame is stepped from

/** One marked object as its frame placed it. */
export interface AtWorkPlaced {
  /** the object's durable key */
  readonly key: string;
  /** its silhouette on screen, CSS px of the desk's box (lift, tilt, corner in; the hand's pose when in hand) */
  readonly frame: ScreenFrame;
  /** the person's hand is on it (in hand, dragged, a note being written) */
  readonly heldByYou: boolean;
  /** the desk's own fade of it (a delete's ghost), 0–1 */
  readonly fade: number;
  /** something else is in hand: its marks fade with the out-of-focus desk */
  readonly dimmed: boolean;
  /** it is the object the hand draws, in hand or flying home: the hand's cover never covers its own marks
   * (2026-11-24); every other object lies under the cover while a hand stands */
  readonly held: boolean;
}

/** What one frame is stepped from: the board, every marked object placed, the zoom, and the hand's silhouette. */
export interface AtWorkScene {
  readonly board: AtWorkBoard;
  readonly placed: readonly AtWorkPlaced[];
  readonly zoom: number;
  /** the silhouette of the object the hand draws on screen, in hand or flying home, which covers the marks of every
   * other object (2026-11-24, DESIGN.md §8 When not); null or absent with nothing in hand */
  readonly hand?: ScreenFrame | null;
}

/** A view's size, CSS px. */
export interface AtWorkViewSize {
  readonly width: number;
  readonly height: number;
}

/** One presented frame of the pass, as it hands it back (`present`). */
export interface AtWorkPresented {
  /** every object it stepped, on screen or not */
  readonly drawn: readonly AtWorkDrawnObject[];
  readonly hand: ScreenFrame | null;
  /** its view, CSS px */
  readonly view: AtWorkViewSize;
  /** the frame's clock */
  readonly now: number;
}

// ———————————————————————————————————————————————————————————————— packing (PURE)

/** What the packing looks up: the atlas's cells, a crew run's printed star (by its spark), and whether a spark's own
 * star has a face to wear. */
export interface AtWorkCells {
  mark(agent: string): number | null;
  count(n: number): number | null;
  /** the spark's printed star; undefined while it is still to come (baking, or its seed not read yet) */
  star(spark: SparkId): AtWorkPrintedStar | null | undefined;
  crewSeat(markCell: number, starCell: number): readonly [number, number];
  /** whether the spark's face is dealt (its seed read): a star seat with none has no star over it, so it throws no
   * shadow (DESIGN.md §2.10) */
  face(spark: SparkId): boolean;
}

export interface AtWorkPacked {
  /** the rows, `width` texels a row from the first; the caller's buffer when it handed one */
  readonly data: Float32Array<ArrayBuffer>;
  /** texels a row (`AT_WORK_ROWS.texels`) and rows */
  readonly width: number;
  readonly height: number;
  readonly objects: number;
  readonly seats: number;
  readonly firstSeat: number;
  readonly instances: number;
}

/** The rows for one draw, as `at-work-shader.ts`'s table lays them: the objects' rows first (in the band instances'
 * order), then their strokes', then the seats' (in the seat instances' order). Written into `into` when it is large
 * enough (the rows it holds cleared first; the pass's one buffer, so a frame allocates none), else into a new array.
 * PURE but for `cells` and `into`. */
export function packAtWork(
  drawn: readonly Pick<AtWorkDrawnObject, "frame" | "marks" | "under">[],
  cells: AtWorkCells,
  into?: Float32Array<ArrayBuffer>,
): AtWorkPacked {
  const R = AT_WORK_ROWS;
  const objects = Math.min(drawn.length, AT_WORK_LAYER.mostObjects);
  let strokeRows = 0;
  let seatRows = 0;
  for (let i = 0; i < objects; i += 1) {
    const marks = drawn[i]?.marks;
    if (marks === undefined) continue;
    strokeRows += Math.min(marks.strokes.length, R.strokes);
    seatRows += Math.min(marks.seats.length, AT_WORK.seat.most);
  }
  const firstStroke = objects;
  const firstSeat = objects + strokeRows;
  const height = Math.max(firstSeat + seatRows, 1);
  const size = R.texels * height * 4;
  const data = into !== undefined && into.length >= size ? into : new Float32Array(size);
  if (data === into) data.fill(0, 0, size);
  const put = (row: number, texel: number, a: number, b: number, c: number, d: number): void => {
    const at = (row * R.texels + texel) * 4;
    data[at] = a;
    data[at + 1] = b;
    data[at + 2] = c;
    data[at + 3] = d;
  };
  const tone = (row: number, texel: number, rgb: Rgb01, w: number): void =>
    put(row, texel, rgb[0], rgb[1], rgb[2], w);
  /** an ink as it eases from another: its tones mixed here, in the encoded space, so the shader reads one ink */
  const mixed = (
    from: AtWorkInk,
    to: AtWorkInk,
    k: number,
    pick: (ink: AtWorkInk) => InkTone,
  ): Rgb01 => {
    const a = pick(from).encoded;
    const b = pick(to).encoded;
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  };
  let stroke = firstStroke;
  let seat = firstSeat;
  for (let i = 0; i < objects; i += 1) {
    const one = drawn[i];
    if (one === undefined) continue;
    const { frame, marks, under } = one;
    const strokes = marks.strokes.slice(0, R.strokes);
    const O = R.object;
    put(i, O.frame, frame.cx, frame.cy, frame.hx, frame.hy);
    put(i, O.turn, Math.cos(frame.angle), Math.sin(frame.angle), frame.r, marks.inkScale);
    put(i, O.strokes, strokes.length, stroke, marks.clock / 1_000, under === true ? 1 : 0);
    for (const s of strokes) {
      const S = R.stroke;
      const ink = (pick: (ink: AtWorkInk) => InkTone): Rgb01 =>
        mixed(s.inkFrom, s.ink, s.inkMix, pick);
      put(stroke, S.motion, s.drawn, s.gap, s.travel, s.wet);
      tone(
        stroke,
        S.ink,
        ink((t) => t.base),
        s.glow,
      );
      tone(
        stroke,
        S.deep,
        ink((t) => t.deep),
        s.seam,
      );
      tone(
        stroke,
        S.leanA,
        ink((t) => t.leanA),
        s.quiet,
      );
      tone(
        stroke,
        S.leanB,
        ink((t) => t.leanB),
        s.close,
      );
      put(stroke, S.hand, s.seed, s.shiver, R.form[s.form], s.opacity);
      put(stroke, S.width, s.hw, 0, 0, 0);
      stroke += 1;
    }
    for (const s of marks.seats.slice(0, AT_WORK.seat.most)) {
      const E = R.seat;
      // a spark's star throws its shadow where the star is (riding its line's head as it arrives); its shiver is in
      // its place already
      const star = s.star;
      put(seat, E.place, star?.x ?? s.x, star?.y ?? s.y, i, R.seatForm[s.form]);
      tone(seat, E.ink, s.ink.base.encoded, s.seal);
      tone(seat, E.leanA, s.ink.leanA.encoded, s.lift);
      tone(seat, E.leanB, s.ink.leanB.encoded, s.sweep);
      // a sticker's and a count's cell is the atlas's: the pass draws only where the window can bake one
      // (`canBake`), else the DOM form stands
      const cell =
        s.form === "sticker" ? cells.mark(s.agent) : s.form === "count" ? cells.count(s.count) : 0;
      put(seat, E.hand, s.seed, cell ?? 0, star === null ? s.shiver : 0, s.quiet);
      // a spark's star is seated (its shadow on the mat) once its line has run round: the model says how far; a star
      // seat whose face is not dealt yet has no star over it, so it packs no opacity and throws no shadow
      const faced = s.form !== "star" || (s.spark !== null && cells.face(s.spark));
      put(
        seat,
        E.ring,
        s.ring?.phase ?? 0,
        s.ring?.strength ?? 0,
        faced ? s.opacity : 0,
        star?.seated ?? 1,
      );
      const printed = s.form === "sticker" && s.crewSpark !== null ? cells.star(s.crewSpark) : null;
      if (printed !== null && printed !== undefined && cell !== null) {
        const [x, y] = cells.crewSeat(cell, printed.cell);
        put(seat, E.crew, printed.cell, s.crew, x, y);
        tone(seat, E.crewInk, printed.tone.c, 0);
        tone(seat, E.crewLeanA, printed.tone.a, 0);
        tone(seat, E.crewLeanB, printed.tone.b, 0);
      } else {
        put(seat, E.crew, R.noStar, 0, 0, 0);
      }
      seat += 1;
    }
  }
  return {
    data,
    width: R.texels,
    height,
    objects,
    seats: seatRows,
    firstSeat,
    instances: objects * R.pieces + seatRows,
  };
}

/** Whether any of an object's ink reaches into the view (its frame grown by the band's quads and a seat's). PURE. */
export function atWorkOnScreen(
  frame: ScreenFrame,
  marks: AtWorkMarks,
  view: AtWorkViewSize,
): boolean {
  if (marks.strokes.length === 0 && marks.seats.length === 0) return false;
  const c = Math.abs(Math.cos(frame.angle));
  const s = Math.abs(Math.sin(frame.angle));
  // the band's quads reach the outermost gap and 48 past it; a seat's quad stands 46 round a seat past the band
  const out = (marks.reach + 48 + 2 * 46) * marks.inkScale;
  const ex = c * frame.hx + s * frame.hy + out;
  const ey = s * frame.hx + c * frame.hy + out;
  const across = frame.cx + ex > 0 && frame.cx - ex < view.width;
  return across && frame.cy + ey > 0 && frame.cy - ey < view.height;
}

// ———————————————————————————————————————————————————————————————— the window's atlas, and the smokes' doors

let windowAtlas: AtWorkAtlas | null = null;

/** The window's sticker atlas, made on the first ask: the first mark's (GP-6e, 2026-12-04; baked on the CPU, uploaded
 * by the pass whenever its revision moves). */
export function atWorkAtlas(): AtWorkAtlas {
  windowAtlas ??= createAtWorkAtlas();
  return windowAtlas;
}

/** A smoke's stand-in for what Chat's list would hold of a spark: its face seed and its status. */
export interface AtWorkLentSpark {
  readonly seed: number;
  readonly status: SparkStatus;
}

let passDeclined = false;
let lentSparks: ReadonlyMap<string, AtWorkLentSpark> = new Map();

/** GP-6e (2026-12-04): the smokes' DOM-form switch. The desk door throws it on a page a smoke loaded with
 * `?atWorkPass=0` (its other doors' gate); from then on the mount asks no desk for the marks' pass, so the DOM form is
 * witnessed over a drawing desk. Nothing in the product throws it. */
export function declineAtWorkPass(): void {
  passDeclined = true;
}

/** Whether the smokes' switch stands (`declineAtWorkPass`). */
export function atWorkPassDeclined(): boolean {
  return passDeclined;
}

/** Item 550 (2026-11-18): the smokes' sparks. The desk door's fixture lends them on a page a smoke loaded with
 * `?atWorkFixture=1`: a smoke's window reads no spark of its own, so a fixture's spark is dealt its face and its status
 * here, as Chat's list would hold them, and its live star is drawn on the stage. A spark Chat has read keeps its own
 * seed and its own status. Nothing in the product lends any. */
export function lendAtWorkSparks(sparks: ReadonlyMap<string, AtWorkLentSpark>): void {
  lentSparks = sparks;
}

/** Item 550 (2026-11-18): a smoke's lent spark's face seed (`lendAtWorkSparks`), or null. The mount's seed door falls
 * back to it where Chat's list holds no seed, so the view's still of a lent spark stands once its stage is let go, as
 * the layer's own stage and shadow read it. Nothing in the product lends any: there it is always null. */
export function lentAtWorkSeed(spark: SparkId): number | null {
  return lentSparks.get(spark)?.seed ?? null;
}

// ———————————————————————————————————————————————————————————————— the live star's stage

/** How the layer draws a spark's live star: the kit's driven stage over a canvas of its own (a test's stand-ins). */
export interface AtWorkStageSeams {
  /** the spark engine (the kit's `loadSparklings`) */
  readonly load: () => Promise<Sparklings>;
  /** a driven stage over `canvas`, or null where it gives no WebGL2 (the kit's `createDrivenStage`) */
  readonly create: (canvas: HTMLCanvasElement, engines: Sparklings) => DrivenStage | null;
  /** a canvas for it, or null where there is no document */
  readonly canvas: () => HTMLCanvasElement | null;
}

const KIT_STAGE: AtWorkStageSeams = {
  load: loadSparklings,
  create: createDrivenStage,
  canvas: () => (typeof document === "undefined" ? null : document.createElement("canvas")),
};

/** This desk's stage while a live star is on it. */
interface OpenStage {
  readonly canvas: HTMLCanvasElement;
  readonly driven: DrivenStage;
  /** the ids its faces stand under (`atWorkIds.seat`) */
  faces: ReadonlySet<string>;
  /** the view it was last sized for */
  size: string;
  readonly lost: () => void;
}

// ———————————————————————————————————————————————————————————————— the step (shared by the pass and the DOM form)

/** One object's focus: whether it stands dimmed, the level it faded from and when (−∞: it stands where it is). */
export interface AtWorkFocus {
  readonly dimmed: boolean;
  readonly from: number;
  readonly at: number;
}

const focusTarget = (dimmed: boolean): number => (dimmed ? AT_WORK_FOCUS.dimmed : 1);

/** How long a focus takes to its target: the pickup's 560 ms toward the dimmed level, the put-back's 440 back. */
const focusMs = (dimmed: boolean): number => (dimmed ? AT_WORK_FOCUS.inMs : AT_WORK_FOCUS.outMs);

/** A focus's level at `now`: from where it was toward its target over the hand's time, on the island curve. */
function focusLevel(f: AtWorkFocus, now: number): number {
  const to = focusTarget(f.dimmed);
  const p = Math.min(Math.max((now - f.at) / focusMs(f.dimmed), 0), 1);
  return f.from + (to - f.from) * AT_WORK_EASE.island(p);
}

/** Item 550: the focus of object `key` at `now`, as the hand's pickup and put-back dim it (at once when `still`, the
 * still DOM form), kept in `focus`. */
export function atWorkFocusAt(
  focus: Map<string, AtWorkFocus>,
  key: string,
  dimmed: boolean,
  now: number,
  still: boolean,
): number {
  const was = focus.get(key);
  if (was === undefined || still) {
    focus.set(key, { dimmed, from: focusTarget(dimmed), at: Number.NEGATIVE_INFINITY });
    return focusTarget(dimmed);
  }
  if (was.dimmed !== dimmed) {
    const next: AtWorkFocus = { dimmed, from: focusLevel(was, now), at: now };
    focus.set(key, next);
    return focusLevel(next, now);
  }
  return focusLevel(was, now);
}

/** Item 550: whether object `key`'s focus still moves at `now` (a frame must follow). */
export function atWorkFocusFading(
  focus: ReadonlyMap<string, AtWorkFocus>,
  key: string,
  now: number,
): boolean {
  const f = focus.get(key);
  return f !== undefined && now - f.at < focusMs(f.dimmed);
}

/** A view's size as the stage was last sized for it. */
const sizeKey = (view: AtWorkViewSize): string => `${view.width}x${view.height}`;

/** A state whose live star asks for no frame: no stage draws it, so it is a still. */
export const atWorkWithoutStage = (state: AtWorkObjectState): AtWorkObjectState =>
  state.marks.stageLive ? { ...state, marks: { ...state.marks, stageLive: false } } : state;

/** What the marks keep between frames: each object's model state, its focus, its focus level as last drawn (a frame
 * whose level moved draws), and the board's epoch they were stepped under. ONE memory a desk's layer, which the pass
 * and the DOM form step alike (GP-6e, 2026-12-04). */
export interface AtWorkMemory {
  readonly states: Map<string, AtWorkObjectState>;
  readonly focus: Map<string, AtWorkFocus>;
  readonly levels: Map<string, number>;
  /** the store's `epoch` the states were stepped under: a new one (a clear) drops them at once, with no leaving */
  epoch: number;
}

/** An empty memory (GP-6e). */
export function atWorkMemory(): AtWorkMemory {
  return { states: new Map(), focus: new Map(), levels: new Map(), epoch: -1 };
}

/** What one frame's step hands back: each object drawn, whether anything of the marks or their focus moved, and how
 * many objects were stepped. */
export interface AtWorkStepped {
  readonly drawn: AtWorkDrawnObject[];
  readonly moved: boolean;
  readonly steps: number;
}

/** How a frame is stepped. */
export interface AtWorkStepHow {
  /** stepped as under reduced motion (the DOM form is still too): it asks for no frame it cannot show */
  readonly still: boolean;
  /** the focus stands at its level at once rather than easing to it (the still DOM form) */
  readonly focusStill: boolean;
  readonly inks: AtWorkInks;
  readonly sparkStatus: (spark: SparkId) => SparkStatus | null;
}

/** Item 550: one frame's step of every placed object at `now` — a new epoch first drops what was kept, then each
 * object's focus as the hand dims it, its model stepped (`stepAtWork`), whether it lies under the hand; a mark that has
 * left let go, and an object the frame no longer places taken with its marks. The pass's step and the DOM form's (GP-6c,
 * GP-6e). PURE but for `memory`. */
export function stepAtWorkPlaced(
  memory: AtWorkMemory,
  scene: AtWorkScene,
  now: number,
  how: AtWorkStepHow,
): AtWorkStepped {
  const { states, focus, levels } = memory;
  if (scene.board.epoch !== memory.epoch) {
    memory.epoch = scene.board.epoch;
    states.clear();
    focus.clear();
    levels.clear();
  }
  const hand = scene.hand ?? null;
  const drawn: AtWorkDrawnObject[] = [];
  const placedKeys = new Set<string>();
  let moved = false;
  let steps = 0;
  for (const p of scene.placed) {
    placedKeys.add(p.key);
    const object = scene.board.objects.get(p.key);
    const prev = states.get(p.key);
    if (object === undefined && prev === undefined) continue;
    const f = atWorkFocusAt(focus, p.key, p.dimmed, now, how.focusStill);
    if (levels.get(p.key) !== f) moved = true;
    levels.set(p.key, f);
    const landed = scene.board.landed.get(p.key);
    const next = stepAtWork(prev, {
      rows: object?.agents ?? [],
      frame: p.frame,
      zoom: scene.zoom,
      now,
      reducedMotion: how.still,
      heldByYou: p.heldByYou,
      inks: how.inks,
      sparkStatus: how.sparkStatus,
      ...(landed === undefined ? {} : { landed }),
      fade: p.fade * f,
    });
    steps += 1;
    if (prev === undefined || prev.moving || next.moving) moved = true;
    const left = next.marks.strokes.length === 0 && next.marks.seats.length === 0;
    if (object === undefined && left) {
      states.delete(p.key);
      focus.delete(p.key);
      levels.delete(p.key);
      continue;
    }
    states.set(p.key, next);
    // the hand stands over it (in hand or flying home, the cover outlasting the dim as the desk comes back): its
    // marks are covered where the hand's silhouette lies (2026-11-24)
    drawn.push({
      key: p.key,
      frame: p.frame,
      marks: next.marks,
      under: hand !== null && !p.held,
    });
  }
  // an object the frame no longer places (deleted, in another canvas) takes its marks with it
  for (const key of [...states.keys()]) {
    if (placedKeys.has(key)) continue;
    states.delete(key);
    focus.delete(key);
    levels.delete(key);
  }
  return { drawn, moved, steps };
}

/** GP-6c, GP-6e (2026-12-04): when the marks on screen next ask the desk for a frame after one drawn at `now` — the
 * next at `AT_WORK_PACE` while one makes a gesture or a dim eases (a live star moves only while a stage draws it,
 * `staged`), at `AT_WORK_INK_PACE` while all that moves is long (the ink at work, a ring out: GP-8), else the next timed change (a
 * ring, a chip's end, a bud), else Infinity: a still mark, or none on screen, costs no frame. The pass's `due` and the
 * DOM form's registered wake. PURE but for `memory`. */
export function atWorkDue(
  memory: AtWorkMemory,
  shown: readonly AtWorkDrawnObject[],
  now: number,
  staged: boolean,
): number {
  if (shown.length === 0) return Number.POSITIVE_INFINITY;
  const on = shown.flatMap((d) => {
    const state = memory.states.get(d.key);
    if (state === undefined) return [];
    return [staged ? state : atWorkWithoutStage(state)];
  });
  const wake = atWorkBoardWake(on, now);
  const dimming = shown.some((d) => atWorkFocusFading(memory.focus, d.key, now));
  if (dimming || (wake.raf && atWorkBoardGesture(on, now))) return now + AT_WORK_PACE;
  if (wake.raf) return now + AT_WORK_INK_PACE;
  return wake.at ?? Number.POSITIVE_INFINITY;
}

/** Item 550: the atlas's cells as the packing looks them up — a seed not read yet is a star still to come, never "no
 * star" (the view touches the layer once it is read). */
export function atWorkCellsOf(
  atlas: AtWorkAtlas,
  seedOf: (spark: SparkId) => number | null,
): AtWorkCells {
  return {
    mark: (agent) => atlas.mark(agent),
    count: (n) => atlas.count(n),
    star: (spark) => {
      const seed = seedOf(spark);
      return seed === null ? undefined : atlas.star(spark, seed);
    },
    crewSeat: (mark, star) => atlas.crewSeat(mark, star),
    face: (spark) => seedOf(spark) !== null,
  };
}

// ———————————————————————————————————————————————————————————————— the layer seams and doors

export interface AtWorkLayerSeams {
  readonly now: () => number;
  readonly setTimer: (fn: () => void, ms: number) => unknown;
  readonly clearTimer: (timer: unknown) => void;
  /** a root token as the root spells it now: read outside the desk's frame only */
  readonly token: (name: string) => string;
  /** a spark's face seed (Chat's reading of its record), or null while it is not read */
  readonly sparkSeed: (spark: SparkId) => number | null;
  /** a spark's status as Chat's list holds it now, or null while it holds no entry for it (DESIGN.md §2.10): the face
   * its own star wears, read as the marks step */
  readonly sparkStatus: (spark: SparkId) => SparkStatus | null;
  /** the window's sticker atlas (`atWorkAtlas`; a test's stand-in) */
  readonly atlas?: () => AtWorkAtlas;
  /** the live star's stage (a test's stand-ins) */
  readonly stage?: AtWorkStageSeams;
  /** where the layer reports the boxes of what it places over the canvas (LG-2b, 2026-12-06): the window's registry
   * (`deskGlassItems`), a test's own */
  readonly items?: Pick<DeskGlassItems, "report" | "clear">;
}

/** The desk the layer is on (GP-6e): the marks' pass asked of it, and the desk's own wake. */
export interface AtWorkLink {
  /** the pass's door on this desk; null where none is asked (the smokes' DOM row) */
  readonly door: HostPassDoor | null;
  /** wake the desk for one step: the DOM form is stepped after it */
  readonly wake: () => void;
}

/** What the layer did — the door's read (`__vfDesk.atWork()`). */
export interface AtWorkLayerRecord {
  readonly form: AtWorkForm;
  readonly why: string | null;
  /** the pass's door on the desk: its status, or `unasked` before the first mark asks for it */
  readonly pass: HostPassState | "unasked";
  readonly hidden: PeersHidden;
  readonly objects: number;
  /** marks on screen at the last frame */
  readonly onScreen: number;
  /** this desk's live-star stage: 1 while a spark's live star is drawn on it, else 0 */
  readonly stageContexts: number;
  /** the pass's draws and the stage's frames, window-wide */
  readonly draws: number;
  readonly stageFrames: number;
  /** frames presented here (the pass's and the DOM form's), and the objects they held */
  readonly frames: number;
  readonly steps: number;
  /** wakes asked of the desk from outside a frame */
  readonly touches: number;
  /** when the DOM form next asks the desk for a step, or null */
  readonly wakeAt: number | null;
  readonly writes: number;
  readonly renders: number;
}

export interface AtWorkLayer {
  /** Take this mount's `.vf-atwork` stage box as the stage's home, and read the tokens. Returns the undo. */
  attach(host: HTMLElement): () => void;
  /** The desk the layer is on now, or null: its door's word decides the form from now on. */
  link(desk: AtWorkLink | null): void;
  /** One frame of the pass, presented in the desk's frame: its marks' DOM elements placed and the stage driven in that
   * same frame. Returns whether a live star is on the stage, so the pass keeps asking for frames. */
  present(frame: AtWorkPresented): boolean;
  /** One step of the DOM form at `now` in the desk's `view`, placed by the mount from the desk's reads on the desk's own
   * step: stepped still, its elements placed. Nothing while hidden or in the pass's form. */
  stepDom(scene: AtWorkScene, view: AtWorkViewSize, now: number): void;
  /** When the DOM form next asks the desk for a step (the mount's registered wake): Infinity in the pass's form, hidden
   * or at rest. */
  due(): number;
  /** Something the marks show moved outside a frame (the sparks read at last, a spark's status changed in Chat's list,
   * a bake landed, the tokens read, a board's rows): the desk is woken for it. */
  touch(): void;
  /** Read the root's tokens now, outside any frame: through `read`, or the seam's `token`. */
  setTokens(read?: (name: string) => string): void;
  /** The app's theme: when it turns, the tokens are read again, after the turn has reached the root. */
  setTheme(theme: string): void;
  /** The layer's verdict moved (the desk, a cover, the board): hidden, nothing draws and nothing is asked. */
  setHidden(hidden: PeersHidden): void;
  setReducedMotion(reduced: boolean): void;
  /** What draws the marks now. */
  form(): AtWorkForm;
  /** The verdict standing now (null: shown). */
  verdict(): PeersHidden;
  reduced(): boolean;
  /** The inks and the shader's colours as last read; null while the root does not spell them. */
  inks(): AtWorkInks | null;
  colours(): AtWorkShaderColours | null;
  /** The window's sticker atlas, made on the first ask (the first mark's), its bakes followed from then on. */
  atlas(): AtWorkAtlas;
  /** A spark's face seed and status: as Chat's list holds them, else a smoke's lent ones, else null. */
  seedOf(spark: SparkId): number | null;
  statusOf(spark: SparkId): SparkStatus | null;
  /** What the marks keep between frames: the pass steps it as the DOM form does. */
  readonly memory: AtWorkMemory;
  /** The keys the layer still draws (a leaving mark's object stays placed until it has left). */
  drawing(): readonly string[];
  /** Whether a mark is on the board or still leaving. */
  busy(): boolean;
  /** The desk went: every mark goes with it at once, with no leaving, and nothing is drawn. */
  drop(): void;
  /** The element React made for `id` (`atWorkIds`), placed by the layer from now on. Returns the unbind. */
  bind(id: string, el: HTMLElement): () => void;
  /** A ref for `id`'s element, the same function for the layer's life (React 19's ref with its cleanup). */
  ref(id: string): (el: HTMLElement | null) => (() => void) | undefined;
  /** The ref of the stage's box (`attach`). */
  readonly host: (el: HTMLElement | null) => (() => void) | undefined;
  /** What React renders; the same object until it changes. */
  shape(): AtWorkShape;
  subscribe(fn: () => void): () => void;
  record(): AtWorkLayerRecord;
  dispose(): void;
}

let draws = 0;
let stageFrames = 0;
let renders = 0;
let stagesOpen = 0;
let latest: AtWorkLayer | null = null;

/** How many times the marks' pass has drawn in a presented frame, window-wide: the smokes' witness of zero at rest and
 * under a cover (GP-6e: the pass's draws, where it counted the overlay's). */
export function atWorkDraws(): number {
  return draws;
}

/** Counts one draw of the marks' pass in a presented frame (the pass calls it as it draws). */
export function countAtWorkDraw(): void {
  draws += 1;
}

/** How many frames a spark's live star has been drawn on a desk's stage, window-wide: the smoke's "no stage frame 8 s
 * after the last touch". */
export function atWorkStageFrames(): number {
  return stageFrames;
}

/** The live-star stages open now, window-wide (each one WebGL2 context, while a spark's live star is on its desk). */
export function atWorkStageContexts(): number {
  return stagesOpen;
}

/** How often the at-work view has rendered — the door's witness that a frame is never a render. */
export function atWorkRenders(): number {
  return renders;
}

/** Counts one render of the at-work view (its mount on the desk calls it as it renders). */
export function countAtWorkRender(): void {
  renders += 1;
}

/** The record of the at-work layer mounted now, or null. */
export function atWorkRecord(): AtWorkLayerRecord | null {
  return latest?.record() ?? null;
}

const NO_SHAPE: AtWorkShape = { form: "dom", hidden: null, objects: [] };
const NONE_STAGED: ReadonlySet<string> = new Set();

/** Why the DOM form stands: the record's words (never shown to a person, who sees the DOM form). */
const WHY = {
  unasked: "no mark has asked this desk for the marks' pass",
  pending: "the marks' pass is being made",
  refused: "the desk refused the marks' pass",
  struck: "the marks' pass was struck",
  ended: "the marks' pass ended",
  tokens: "the root does not spell the marks' tokens yet",
  bake: "this window can bake no sticker",
} as const;

export function createAtWorkLayer(seams: AtWorkLayerSeams): AtWorkLayer {
  const kit = seams.stage ?? KIT_STAGE;
  const memory = atWorkMemory();
  const els = new Map<string, HTMLElement>();
  const written = new Map<string, string>();
  const widths = new Map<string, number>();
  /** a chip's whole width, its border box: the box it stands in (LG-2b) */
  const outers = new Map<string, number>();
  const items = seams.items ?? deskGlassItems;
  const refs = new Map<string, (el: HTMLElement | null) => (() => void) | undefined>();
  const listeners = new Set<() => void>();
  let host: HTMLElement | null = null;
  let hostSize: AtWorkViewSize = { width: 0, height: 0 };
  let observer: ResizeObserver | null = null;
  let hidden: PeersHidden = null;
  let reduced = false;
  // the desk, the pass's door on it and its word
  let desk: AtWorkLink | null = null;
  let offDoor: (() => void) | null = null;
  let passState: HostPassState | "unasked" = "unasked";
  let passReason: string | null = null;
  // the window's atlas once the first mark asked for it, and its bakes followed
  let atlasNow: AtWorkAtlas | null = null;
  let offAtlas: (() => void) | null = null;
  // the root's tokens, read outside the frame; `tokensFor` is the theme they were last asked for
  let tokenReader = seams.token;
  let tokensFor: string | null = null;
  let tokenTimer: unknown = null;
  let tokenTries = 0;
  let inks: AtWorkInks | null = null;
  let colours: AtWorkShaderColours | null = null;
  let shape: AtWorkShape = NO_SHAPE;
  let shapeKey = "";
  let onScreen = 0;
  let domDue = Number.POSITIVE_INFINITY;
  let counts = { frames: 0, steps: 0, touches: 0, writes: 0, renders: 0 };
  // the live star's stage
  let stage: OpenStage | null = null;
  /** the stage's making or sizing, asked from a frame and run after it (it measures its canvas) */
  let stageTimer: unknown = null;
  let engines: Sparklings | null = null;
  let loading = false;
  /** the stage cannot be had (no engine, no WebGL2, its context lost): the stars are stills until none is live */
  let stageRefused = false;
  /** a live star on screen is drawn on the stage, or will be once the engine is here: its frames are asked for */
  let stageWanted = false;

  /** a spark's face seed: as Chat reads its record, else a smoke's lent one, else null (not read yet) */
  const seedOf = (spark: SparkId): number | null =>
    seams.sparkSeed(spark) ?? lentSparks.get(spark)?.seed ?? null;

  /** a spark's status: as Chat's list holds it, else a smoke's lent one, else null (no entry: its still, no word) */
  const statusOf = (spark: SparkId): SparkStatus | null =>
    seams.sparkStatus(spark) ?? lentSparks.get(spark)?.status ?? null;

  /** why the DOM form stands, or null while the pass draws */
  const whyNow = (): string | null => {
    if (passState !== "ready") {
      const why = WHY[passState];
      return passReason === null ? why : `${why}: ${passReason}`;
    }
    if (inks === null || colours === null) return WHY.tokens;
    if (atlasNow?.canBake() !== true) return WHY.bake;
    return null;
  };

  const formNow = (): AtWorkForm => (whyNow() === null ? "pass" : "dom");

  const tell = (): void => {
    for (const fn of [...listeners]) fn();
  };

  /** Wake the desk for what moved outside a frame: the pass's door in its form, else the desk's own step. */
  const touch = (): void => {
    if (hidden !== null || desk === null) return;
    counts.touches += 1;
    if (formNow() === "pass" && desk.door !== null) desk.door.wake();
    else desk.wake();
  };

  /** The tokens, read now (never inside a frame): again a little later while the root does not spell them yet. */
  const readTokens = (): void => {
    if (tokenTimer !== null) seams.clearTimer(tokenTimer);
    tokenTimer = null;
    const nextInks = readAtWorkInks(tokenReader);
    const nextColours = atWorkShaderColours(tokenReader);
    const was = JSON.stringify([inks, colours]);
    const changed = JSON.stringify([nextInks, nextColours]) !== was;
    inks = nextInks;
    colours = nextColours;
    if (inks !== null && colours !== null) tokenTries = 0;
    else if (tokenTries < AT_WORK_LAYER.tokenTries) {
      tokenTries += 1;
      tokenTimer = seams.setTimer(readTokens, AT_WORK_LAYER.tokenRetryMs);
    }
    if (changed) touch();
  };

  /** the DOM's elements placed, each property written only when it changed */
  const placeDom = (
    drawn: readonly AtWorkDrawnObject[],
    form: AtWorkForm,
    viewWidth: number,
    staged: ReadonlySet<string>,
    hand: ScreenFrame | null,
    placed: AtWorkBox[],
  ): void => {
    const widthOf = (id: string): number => widths.get(id) ?? 0;
    const outerOf = (id: string): number => outers.get(id) ?? widthOf(id);
    for (const place of atWorkPlacementsOf(
      drawn,
      form,
      widthOf,
      viewWidth,
      staged,
      hand,
      outerOf,
    )) {
      if (place.box !== null) placed.push(place.box);
      const el = els.get(place.id);
      if (el === undefined) continue;
      const said = `${place.transform}|${place.opacity ?? ""}|${JSON.stringify(place.vars)}`;
      if (written.get(place.id) === said) continue;
      el.style.transform = place.transform;
      if (place.opacity !== null) el.style.opacity = place.opacity;
      if (place.vars !== null)
        for (const [name, value] of Object.entries(place.vars)) el.style.setProperty(name, value);
      written.set(place.id, said);
      counts.writes += 1;
    }
  };

  /** the shape React renders: it moves only when an element comes or goes, never with a position */
  const reshape = (drawn: readonly AtWorkDrawnObject[], form: AtWorkForm): void => {
    const next = atWorkShapeOf(drawn, form, hidden);
    const key = JSON.stringify(next);
    if (key === shapeKey) return;
    shapeKey = key;
    shape = next;
    counts.renders += 1;
    tell();
  };

  const releaseStage = (): void => {
    if (stageTimer !== null) seams.clearTimer(stageTimer);
    stageTimer = null;
    const open = stage;
    if (open === null) return;
    stage = null;
    stagesOpen -= 1;
    open.canvas.removeEventListener("webglcontextlost", open.lost);
    open.driven.release();
    open.canvas.remove();
  };

  const loadEngines = (): void => {
    if (loading || engines !== null) return;
    loading = true;
    kit.load().then(
      (loaded) => {
        loading = false;
        engines = loaded;
        touch();
      },
      () => {
        loading = false;
        stageRefused = true;
        touch();
      },
    );
  };

  /** This desk's stage, made now for the first live star (in this mount's box), for a view of `size`; null where it
   * cannot be had. Never in the desk's frame: the engine measures its canvas as it is made. */
  const openStage = (size: string): OpenStage | null => {
    if (host === null || engines === null) return null;
    const canvas = kit.canvas();
    if (canvas === null) {
      stageRefused = true;
      return null;
    }
    canvas.className = "vf-atwork__canvas";
    canvas.setAttribute("aria-hidden", "true");
    canvas.setAttribute("data-atwork-stage", "");
    // in the box before the stage measures it: over the desk's canvas, below the stills and the chips
    host.append(canvas);
    const driven = kit.create(canvas, engines);
    if (driven === null) {
      canvas.remove();
      stageRefused = true;
      return null;
    }
    const lost = (): void => {
      // its context lost: the stars are their stills until none is live
      stageRefused = true;
      releaseStage();
      touch();
    };
    canvas.addEventListener("webglcontextlost", lost);
    stagesOpen += 1;
    stage = { canvas, driven, faces: NONE_STAGED, size, lost };
    return stage;
  };

  /** The view a frame was last presented at: the stage is sized to it. */
  let lastView: AtWorkViewSize | null = null;

  /** The stage's chores that measure layout, run after the frame that asked, outside any frame: made for the first live
   * star, or sized to a view that moved; then a frame asked at once (a stage refused is drawn as the stills it
   * leaves). */
  const tendStage = (): void => {
    stageTimer = null;
    if (hidden !== null || !stageWanted) return;
    const size = sizeKey(lastView ?? hostSize);
    if (stage !== null && stage.size === size) return;
    if (stage === null) {
      openStage(size);
    } else {
      stage.size = size;
      stage.driven.resize();
    }
    touch();
  };

  const askStage = (): void => {
    if (stageTimer === null) stageTimer = seams.setTimer(tendStage, 0);
  };

  /** Each live star on screen placed on the stage, in the status Chat reads for it and its props by the switch, drawn
   * in this frame; the ids it drew (their stills stand aside). With none live (or none whose face is dealt yet) the
   * stage is let go. The stage is made, and sized to a new view, after the frame (`tendStage`), never here. */
  const driveStage = (
    shown: readonly AtWorkDrawnObject[],
    view: AtWorkViewSize,
    now: number,
    hand: ScreenFrame | null,
    placed: AtWorkBox[],
  ): ReadonlySet<string> => {
    const live: {
      readonly id: string;
      readonly seed: number;
      readonly status: SparkStatus;
      readonly star: AtWorkStar;
    }[] = [];
    for (const d of shown) {
      for (const seat of d.marks.seats) {
        const star = seat.star;
        // a star with no status is its still, with no face to wear (the model never makes one live)
        if (star === null || !star.live || star.status === null || seat.spark === null) continue;
        const seed = seedOf(seat.spark);
        if (seed === null) continue;
        live.push({
          id: atWorkIds.seat(d.key, seat.run, seat.form),
          seed,
          status: star.status,
          // under the hand, a star whose centre it covers stands at none (2026-11-24, DESIGN.md §8 When not)
          star:
            d.under === true && atWorkCovers(hand, star.x, star.y) ? { ...star, alpha: 0 } : star,
        });
      }
    }
    if (live.length === 0) {
      stageWanted = false;
      releaseStage();
      stageRefused = false;
      return NONE_STAGED;
    }
    if (stageRefused || host === null) {
      stageWanted = false;
      return NONE_STAGED;
    }
    stageWanted = true;
    if (engines === null) {
      loadEngines();
      return NONE_STAGED;
    }
    const open = stage;
    // made, or sized to a view that moved, after this frame: the engine measures its canvas
    if (open === null || open.size !== sizeKey(view)) askStage();
    if (open === null) return NONE_STAGED;
    const staged = new Set<string>();
    for (const one of live) {
      const { size, x, y, alpha } = one.star;
      const props = AT_WORK_STAR_PROPS;
      open.driven.place(one.id, { seed: one.seed, status: one.status, size, x, y, alpha, props });
      staged.add(one.id);
      if (alpha > 0) placed.push({ x: x - size / 2, y: y - size / 2, width: size, height: size });
    }
    for (const id of open.faces) if (!staged.has(id)) open.driven.drop(id);
    open.faces = staged;
    // the star moves on the frame's clock, in the frame that draws its line
    open.driven.render(now / 1_000);
    stageFrames += 1;
    return staged;
  };

  /** One frame's marks shown: the stage driven, the shape, the DOM's places. The objects on screen. */
  const show = (
    drawn: readonly AtWorkDrawnObject[],
    hand: ScreenFrame | null,
    view: AtWorkViewSize,
    now: number,
    form: AtWorkForm,
  ): AtWorkDrawnObject[] => {
    lastView = view;
    const shown = drawn.filter((d) => atWorkOnScreen(d.frame, d.marks, view));
    onScreen = shown.length;
    counts.frames += 1;
    counts.steps += drawn.length;
    // what this frame places over the canvas: the live stars, then each element at an opacity (LG-2b)
    const placed: AtWorkBox[] = [];
    const staged = driveStage(shown, view, now, hand, placed);
    reshape(drawn, form);
    placeDom(drawn, form, view.width, staged, hand, placed);
    items.report(layer, placed);
    return shown;
  };

  /** Follow the door's word: each move decides the form, and the desk is woken to draw in it. */
  const followDoor = (door: HostPassDoor | null): void => {
    offDoor?.();
    offDoor = null;
    passState = door === null ? "unasked" : door.status();
    passReason = null;
    if (door === null) return;
    offDoor = door.onStatus((state, reason) => {
      passState = state;
      passReason = reason ?? null;
      touch();
    });
  };

  const layer: AtWorkLayer = {
    attach(next) {
      latest = layer;
      // this mount's own stage box (an element React renders empty, so React never meets a node it did not make)
      host = next;
      readTokens();
      if (typeof ResizeObserver !== "undefined") {
        observer?.disconnect();
        observer = new ResizeObserver((entries) => {
          const box = entries[0]?.contentRect;
          if (box === undefined) return;
          hostSize = { width: box.width, height: box.height };
          // the stage measures its canvas here, where the layout is fresh, never in the desk's frame
          if (stage !== null) {
            stage.size = sizeKey(lastView ?? hostSize);
            stage.driven.resize();
          }
          touch();
        });
        observer.observe(next);
      }
      return () => {
        observer?.disconnect();
        observer = null;
        releaseStage();
        if (tokenTimer !== null) seams.clearTimer(tokenTimer);
        tokenTimer = null;
        if (host === next) host = null;
        if (latest === layer) latest = null;
      };
    },
    link(next) {
      if (desk === next) return;
      desk = next;
      followDoor(next?.door ?? null);
    },
    present(frame) {
      if (hidden !== null) return false;
      show(frame.drawn, frame.hand, frame.view, frame.now, "pass");
      domDue = Number.POSITIVE_INFINITY;
      return stageWanted;
    },
    stepDom(scene, view, now) {
      if (hidden !== null || formNow() !== "dom") {
        domDue = Number.POSITIVE_INFINITY;
        return;
      }
      // the DOM form is still: stepped as under reduced motion, its focus at its level at once
      const { drawn } = stepAtWorkPlaced(memory, scene, now, {
        still: true,
        focusStill: true,
        inks: inks ?? AT_WORK_DOM_INKS,
        sparkStatus: statusOf,
      });
      const shown = show(drawn, scene.hand ?? null, view, now, "dom");
      domDue = atWorkDue(memory, shown, now, false);
    },
    due: () => (hidden === null && formNow() === "dom" ? domDue : Number.POSITIVE_INFINITY),
    touch,
    setTokens(read) {
      if (read !== undefined) tokenReader = read;
      tokenTries = 0;
      readTokens();
    },
    setTheme(theme) {
      if (theme === tokensFor) return;
      tokensFor = theme;
      // read after this turn has reached the root (its class is set by the theme's own effect, after ours)
      if (tokenTimer !== null) seams.clearTimer(tokenTimer);
      tokenTries = 0;
      tokenTimer = seams.setTimer(readTokens, 0);
    },
    setHidden(verdict) {
      if (hidden === verdict) return;
      hidden = verdict;
      if (hidden === null) {
        touch();
        return;
      }
      // under a cover, the pegboard, or a desk that does not draw, no star is live: its stage goes too
      domDue = Number.POSITIVE_INFINITY;
      releaseStage();
      reshape([], formNow());
      items.clear(layer);
      // the pass's next frame draws none of the marks
      const door = desk?.door ?? null;
      if (door !== null && formNow() === "pass") door.wake();
    },
    setReducedMotion(next) {
      if (reduced === next) return;
      reduced = next;
      // drawn again now: a flip at rest is never left for the next frame, nor a ring's wake kept under it
      touch();
    },
    form: formNow,
    verdict: () => hidden,
    reduced: () => reduced,
    inks: () => inks,
    colours: () => colours,
    atlas() {
      if (atlasNow === null) {
        atlasNow = (seams.atlas ?? atWorkAtlas)();
        // a printed star's bake landing is drawn at once
        offAtlas = atlasNow.subscribe(() => touch());
      }
      return atlasNow;
    },
    seedOf,
    statusOf,
    memory,
    drawing: () => [...memory.states.keys()],
    busy: () => memory.states.size > 0,
    drop() {
      releaseStage();
      memory.states.clear();
      memory.focus.clear();
      memory.levels.clear();
      onScreen = 0;
      domDue = Number.POSITIVE_INFINITY;
      reshape([], formNow());
      items.clear(layer);
    },
    bind(id, el) {
      els.set(id, el);
      // a new element for a placed id: its place is written to it afresh
      written.delete(id);
      let watch: ResizeObserver | null = null;
      if (id.startsWith("chip:") && typeof ResizeObserver !== "undefined") {
        // a chip's width, for its flip at the window's edge: observed, never read in a frame
        watch = new ResizeObserver((entries) => {
          const width = entries[0]?.contentRect.width;
          if (width !== undefined) widths.set(id, width);
          const outer = entries[0]?.borderBoxSize?.[0]?.inlineSize;
          if (outer !== undefined) outers.set(id, outer);
        });
        watch.observe(el);
      }
      return () => {
        watch?.disconnect();
        if (els.get(id) !== el) return;
        els.delete(id);
        widths.delete(id);
        outers.delete(id);
      };
    },
    ref(id) {
      let ref = refs.get(id);
      if (ref === undefined) {
        ref = (el) => (el === null ? undefined : layer.bind(id, el));
        refs.set(id, ref);
      }
      return ref;
    },
    host: (el) => (el === null ? undefined : layer.attach(el)),
    shape: () => shape,
    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    record: () => ({
      form: formNow(),
      why: whyNow(),
      pass: passState,
      hidden,
      objects: memory.states.size,
      onScreen,
      stageContexts: stage === null ? 0 : 1,
      draws,
      stageFrames,
      frames: counts.frames,
      steps: counts.steps,
      touches: counts.touches,
      wakeAt: Number.isFinite(layer.due()) ? layer.due() : null,
      writes: counts.writes,
      renders: counts.renders,
    }),
    dispose() {
      releaseStage();
      items.clear(layer);
      followDoor(null);
      desk = null;
      offAtlas?.();
      offAtlas = null;
      observer?.disconnect();
      observer = null;
      if (tokenTimer !== null) seams.clearTimer(tokenTimer);
      tokenTimer = null;
      listeners.clear();
      memory.states.clear();
      memory.focus.clear();
      memory.levels.clear();
      if (latest === layer) latest = null;
      counts = { frames: 0, steps: 0, touches: 0, writes: 0, renders: 0 };
    },
  };
  return layer;
}
