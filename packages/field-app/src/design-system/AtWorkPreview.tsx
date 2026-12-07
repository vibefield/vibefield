import type { Entity } from "@vibecook/ice";
import { NOTE_TYPE } from "@vibecook/ice/desk/objects";
import { AGENT_CATALOG, type SparkId } from "@vibefield/contracts";
import { SegmentedControl } from "@vibefield/design-kit/primitives";
import type { SparkStatus } from "@vibefield/design-kit/spark-face";
import {
  type ReactElement,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { AtWorkView } from "../field/desk/at-work/AtWorkView";
import { createAtWorkDesk } from "../field/desk/at-work/at-work-desk";
import { type AtWorkInks, readAtWorkInks } from "../field/desk/at-work/at-work-ink";
import { AT_WORK_FOCUS, atWorkDraws, createAtWorkLayer } from "../field/desk/at-work/at-work-layer";
import {
  type AtWorkCamera,
  type AtWorkObjectState,
  type ScreenFrame,
  screenFrameOf,
  stepAtWork,
} from "../field/desk/at-work/at-work-model";
import { atWorkHostPass } from "../field/desk/at-work/at-work-pass";
import type { AtWorkProject, AtWorkRow } from "../field/desk/at-work/at-work-rows";
import {
  AT_WORK_DOM_INKS,
  type AtWorkDrawnObject,
  atWorkPlacementsOf,
  atWorkShapeOf,
} from "../field/desk/at-work/at-work-shape";
import type { AtWorkBoard, AtWorkStore } from "../field/desk/at-work/at-work-store";
import {
  type AtWorkChipParts,
  type AtWorkChipState,
  type AtWorkWordSources,
  atWorkChipOf,
  atWorkNamesOf,
} from "../field/desk/at-work/at-work-words";
import { makeHere } from "../field/desk/homes/host-make";
import { rootToken } from "../frame/cards/press/press-colours";
import { DeskPreview, type PreviewDesk } from "./DeskPreview";

// AT WORK ON THE MAT IN THE CATALOG (item 550, 2026-11-18; GP-6e, 2026-12-04; DESIGN.md §8 "At work on the mat", its
// witnesses). The SHIPPING view (`AtWorkView`) over fixture rows, its marks made by the product's own model
// (`stepAtWork`) and its elements placed by the product's own placements (`atWorkShapeOf`, `atWorkPlacementsOf`),
// through a fixture camera (`screenFrameOf`), on a stand-in for the LIT MAT (`--vf-mat-ground`): the desk draws the mat
// on the GPU, so each plate lays its ground where it lies, as the peers' plates do. The plates are the DOM form —
// every state, a crew sticker, the LOD bands — still. THE LIVE DESK (GP-6e) is the shipping marks on a desk of the
// catalog's own (`DeskPreview`, ICE's desk on a fixture engine): notes laid on its board, a fixture board of their rows,
// and the product's layer, its keeper and its pass (`createAtWorkLayer`, `createAtWorkDesk`, `atWorkHostPass`) drawing
// the marks in the desk's own frame, moving, with reduced motion and both lights — and the one plate of a selection,
// ICE's own brackets, which the pass keeps clear. The names and the chips are the product's words (`atWorkNamesOf`,
// `atWorkChipOf`). A spark's status is Chat's (DESIGN.md §2.10), so each fixture says what Chat's list holds of its
// sparks at each moment, and the model, the layer and the words read it there, as the mount reads Chat's list. The
// GPU lab's desk scene is the same live desk at the window's size (`AtWorkDeskScene`).
// A LIVE PAGE AT WORK (item 550b, 2026-11-24): an agent's browser pane wears the mark round its own silhouette, head
// included (the pane kind's `frame`), so two plates stand a pane's frame in for the note's, named as the bar names the
// kind, reading and acting; the page itself is the desk's to draw, so the plate lays only its mat, as every plate does.
// A PAGE IN YOUR HAND (item 550, 2026-11-24; DESIGN.md §8 When not): a pane lifted to browse, its own mark grey and
// still, and a Simulator behind it, dimmed, its marks covered where the pane lies: the DOM form hides its frame whole
// and keeps its sticker, which stands past the pane's edge. The pane is not drawn here either: the cover's edge is the
// held pane's silhouette, where its own stroke runs. The live desk lays notes alone, and a hand is the person's own
// (drag its note): the pane's plates and the hand's are the stills'.

/** The plate's size and the fixture object, world units = CSS px at zoom 1. */
const PLATE = { width: 420, height: 230 } as const;
const OBJECT: ScreenFrame = { cx: 176, cy: 112, hx: 84, hy: 56, angle: -0.035, r: 8 };
const KEY = "fixture-note";
/** A browser pane's silhouette at the plate's scale (item 550b, 2026-11-24): wider than the note, square to the mat,
 * its corner the pane's. */
const PAGE: ScreenFrame = { cx: 170, cy: 115, hx: 112, hy: 72, angle: 0, r: 12 };
/** Item 550 (2026-11-24): a pane in the hand, at the plate's middle (its camera the world's own, zoom 1), and a
 * Simulator behind it, its right side past the pane's edge. */
const HELD_PAGE: ScreenFrame = { cx: 186, cy: 115, hx: 130, hy: 80, angle: 0, r: 14 };
const BEHIND: ScreenFrame = { cx: 322, cy: 124, hx: 34, hy: 66, angle: 0, r: 16 };
const BEHIND_KEY = "fixture-simulator";
/** The out-of-focus desk's level behind the hand, as the layer dims it once the pickup is over. */
const DIMMED = AT_WORK_FOCUS.dimmed;

/** The fixture camera, centred on the object at `zoom`. */
const cameraAt = (zoom: number, object: ScreenFrame = OBJECT): AtWorkCamera => ({
  x: object.cx - PLATE.width / 2 / zoom + 24 / zoom,
  y: object.cy - PLATE.height / 2 / zoom,
  zoom,
});

/** Agents from the catalog by place (a fixture never spells an id), and two sparks. */
const AGENT = AGENT_CATALOG.map((row) => row.id);
const agentAt = (at: number): string => AGENT[at % AGENT.length] ?? "agent";
const VELA: SparkId = "sp-vela01";
const LYRA: SparkId = "sp-lyra02";
const SPARKS: ReadonlyMap<SparkId, { readonly name: string; readonly seed: number }> = new Map([
  [VELA, { name: "Vela", seed: 212 }],
  [LYRA, { name: "Lyra", seed: 138 }],
]);

/** What Chat's list holds of the fixture's sparks at a moment: each one's status (DESIGN.md §2.10). */
type Statuses = ReadonlyMap<SparkId, SparkStatus>;
const NO_STATUSES: Statuses = new Map();
/** Chat's list holding each spark at its status. */
const holding = (...held: readonly (readonly [SparkId, SparkStatus])[]): Statuses => new Map(held);

/** A fixture row: in vibe-field (Godview's deal 3) unless it says another project, or none (`null`). */
function row(
  run: string,
  agent: string,
  state: AtWorkRow["state"],
  extra: {
    readonly project?: AtWorkProject | null;
    readonly spark?: SparkId;
    readonly startedBy?: SparkId;
  } = {},
): AtWorkRow {
  const project = extra.project === undefined ? { name: "vibe-field", seq: 3 } : extra.project;
  return {
    run,
    handle: run,
    agent,
    state,
    since: 1,
    ...(project === null ? {} : { project }),
    ...(extra.spark === undefined ? {} : { spark: extra.spark }),
    ...(extra.startedBy === undefined ? {} : { startedBy: extra.startedBy }),
  };
}

/** One change of a fixture: its rows, and Chat's statuses when they move (none said: as they stood). */
interface AtWorkChange {
  readonly afterMs: number;
  readonly rows: readonly AtWorkRow[];
  readonly statuses?: Statuses;
}

/** One plate's fixture: the rows the object begins with (landed: already at work) and Chat's statuses then; `next`,
 * each later change. */
interface AtWorkFixture {
  readonly rows: readonly AtWorkRow[];
  readonly statuses?: Statuses;
  readonly next?: readonly AtWorkChange[];
  /** how long after the last change the plate is drawn, ms */
  readonly holdMs?: number;
  readonly zoom?: number;
  readonly heldByYou?: boolean;
  readonly reduced?: boolean;
  readonly selected?: boolean;
  /** the object's silhouette, world units: the note's unless said (a page's, item 550b) */
  readonly object?: ScreenFrame;
  /** the object's name as the bar says it: the note's "Q3 plan" unless said */
  readonly thing?: string;
  /** item 550 (2026-11-24): the object is in hand, and this one lies behind it: its silhouette, its rows, its name */
  readonly behind?: {
    readonly object: ScreenFrame;
    readonly rows: readonly AtWorkRow[];
    readonly thing: string;
  };
}

const one = (state: AtWorkRow["state"]): AtWorkFixture => ({
  rows: [row("run-a", agentAt(0), state)],
});

/** The DOM form's plates, each a still. */
export const AT_WORK_PLATES = [
  "Open",
  "Reading",
  "Acting",
  "Needs you",
  "Paused — your hand on it",
  "Failed",
  "Released — leaving",
  "Three agents",
  "Five agents — +N",
  "A spark at work",
  "A spark needs you",
  "A crew run",
  "An unknown agent",
  "No project",
  "Zoomed out — merged",
  "Far — a line",
  "Reduced motion",
  "A page at work — reading",
  "A page at work — acting",
  "A page in your hand — another behind it",
] as const;
export type AtWorkPlateState = (typeof AT_WORK_PLATES)[number];

/** The stills a live desk cannot lay: a pane (its notes are notes) and a hand (the person's own, by a drag). */
const STILLS_ALONE = [
  "Paused — your hand on it",
  "A page at work — reading",
  "A page at work — acting",
  "A page in your hand — another behind it",
] as const;
type StillAlone = (typeof STILLS_ALONE)[number];

/** The live desk's picks: every still's fixture it can lay, and the selection, ICE's own brackets, which the pass keeps
 * clear. */
const SELECTED = "Selected — the band ICE's pencil lies in";
export const AT_WORK_LIVE_PLATES = [
  ...AT_WORK_PLATES.filter(
    (state): state is Exclude<AtWorkPlateState, StillAlone> =>
      !(STILLS_ALONE as readonly string[]).includes(state),
  ),
  SELECTED,
] as const;
export type AtWorkLivePlateState = Exclude<AtWorkPlateState, StillAlone> | typeof SELECTED;

const three = [
  row("run-a", agentAt(0), "acting"),
  row("run-b", agentAt(1), "reading", { project: { name: "garden", seq: 7 } }),
  row("run-c", agentAt(2), "open", { project: { name: "ledger", seq: 11 } }),
];

const FIXTURES: Readonly<Record<AtWorkPlateState | typeof SELECTED, AtWorkFixture>> = {
  Open: one("open"),
  Reading: one("reading"),
  Acting: one("acting"),
  "Needs you": one("needs-you"),
  "Paused — your hand on it": { rows: [row("run-a", agentAt(0), "acting")], heldByYou: true },
  Failed: {
    rows: [row("run-a", agentAt(0), "acting")],
    next: [{ afterMs: 100, rows: [row("run-a", agentAt(0), "failed")] }],
    holdMs: 700,
  },
  "Released — leaving": {
    rows: [row("run-a", agentAt(0), "open")],
    next: [{ afterMs: 100, rows: [row("run-a", agentAt(0), "released")] }],
    holdMs: 230,
  },
  "Three agents": { rows: three },
  "Five agents — +N": {
    rows: [
      ...three,
      row("run-d", agentAt(3), "open", { project: { name: "tides", seq: 2 } }),
      row("run-e", agentAt(4), "open", { project: { name: "atlas", seq: 5 } }),
    ],
  },
  "A spark at work": {
    rows: [row("run-s", agentAt(0), "reading", { spark: VELA })],
    statuses: holding([VELA, "reviewing"]),
  },
  // its status turns Asking you in Chat's list: its star and its words follow, and its chip stands
  "A spark needs you": {
    rows: [row("run-s", agentAt(0), "reading", { spark: VELA })],
    statuses: holding([VELA, "reviewing"]),
    next: [
      {
        afterMs: 100,
        rows: [row("run-s", agentAt(0), "needs-you", { spark: VELA })],
        statuses: holding([VELA, "asking"]),
      },
    ],
  },
  "A crew run": {
    rows: [row("run-a", agentAt(1), "needs-you", { startedBy: LYRA })],
    statuses: holding([LYRA, "running"]),
  },
  // an id no catalog row holds: the sticker wears its letter (the toolkit's `agentMark`), the words its id itself, as
  // the window names it elsewhere (`agentLabel`)
  "An unknown agent": { rows: [row("run-a", "zephyr", "needs-you")] },
  "No project": { rows: [row("run-a", agentAt(0), "reading", { project: null })] },
  "Zoomed out — merged": { rows: three, zoom: 0.4 },
  "Far — a line": { rows: three, zoom: 0.12 },
  "Reduced motion": { rows: [row("run-a", agentAt(0), "acting")], reduced: true },
  // item 550b (2026-11-24): an agent's browser pane, its page read, then acted on
  "A page at work — reading": {
    rows: [row("run-a", agentAt(0), "reading")],
    object: PAGE,
    thing: "Browser",
  },
  "A page at work — acting": {
    rows: [row("run-a", agentAt(0), "acting")],
    object: PAGE,
    thing: "Browser",
  },
  // item 550 (2026-11-24): the pane in your hand (its mark grey and still), and the Simulator the same agent placed,
  // behind it
  "A page in your hand — another behind it": {
    rows: [row("run-a", agentAt(0), "reading")],
    object: HELD_PAGE,
    thing: "Browser",
    heldByYou: true,
    behind: { object: BEHIND, rows: [row("run-a", agentAt(0), "open")], thing: "iOS Simulator" },
  },
  [SELECTED]: { rows: three, selected: true },
};

/** The fixture as a board, as the store would hold it: its rows on one object (and the one behind the hand, when
 * there is one), landed or arriving. */
function boardOf(
  rows: readonly AtWorkRow[],
  epoch: number,
  landed: boolean,
  behind?: AtWorkFixture["behind"],
): AtWorkBoard {
  const objects: [string, readonly AtWorkRow[]][] = [[KEY, rows]];
  if (behind !== undefined) objects.push([BEHIND_KEY, behind.rows]);
  return {
    docId: "fixture",
    objects: new Map(objects.map(([key, agents]) => [key, { ref: "fixture", key, agents }])),
    landed: landed
      ? new Map(objects.map(([key, agents]) => [key, new Set(agents.map((r) => r.run))]))
      : new Map(),
    epoch,
  };
}

/** The fixture's rows as they stand at its last change. */
const lastRowsOf = (fixture: AtWorkFixture): readonly AtWorkRow[] =>
  fixture.next?.at(-1)?.rows ?? fixture.rows;

/** Chat's statuses at the fixture's last change: each change's own, else those that stood. */
const lastStatusesOf = (fixture: AtWorkFixture): Statuses =>
  (fixture.next ?? []).reduce<Statuses>(
    (stood, change) => change.statuses ?? stood,
    fixture.statuses ?? NO_STATUSES,
  );

const seedOf = (spark: SparkId): number | null => SPARKS.get(spark)?.seed ?? null;

/** A spark's status in `statuses`, or null where Chat's list holds none, as the product's `sparkStatus` reads it. */
const statusIn =
  (statuses: Statuses) =>
  (spark: SparkId): SparkStatus | null =>
    statuses.get(spark) ?? null;

/** The words' sources over the fixture: its sparks' names and statuses, each object's name. */
const sourcesOf = (statuses: Statuses, fixture?: AtWorkFixture): AtWorkWordSources => ({
  sparkName: (spark) => SPARKS.get(spark)?.name ?? null,
  thingOf: (key) =>
    key === BEHIND_KEY && fixture?.behind !== undefined
      ? fixture.behind.thing
      : (fixture?.thing ?? "Q3 plan"),
  sparkStatus: statusIn(statuses),
});

/** A chip's parts over one board, by the product's words. */
const chipsOver =
  (board: AtWorkBoard, sources: AtWorkWordSources) =>
  (key: string, run: string, state: AtWorkChipState): AtWorkChipParts | null => {
    const at = board.objects.get(key)?.agents.find((agent) => agent.run === run);
    return at === undefined ? null : atWorkChipOf(at, state, sources);
  };

/** The fixture's frames on screen: its object's, and the one behind the hand's, through the object's camera. */
function framesOf(fixture: AtWorkFixture): {
  readonly frame: ScreenFrame;
  readonly behind: ScreenFrame | null;
} {
  const zoom = fixture.zoom ?? 1;
  const object = fixture.object ?? OBJECT;
  const camera = cameraAt(zoom, object);
  const behind = fixture.behind === undefined ? null : screenFrameOf(fixture.behind.object, camera);
  return { frame: screenFrameOf(object, camera), behind };
}

/** One fixture's drawn objects at its last moment: its object's, and the one behind the hand's — dimmed with the
 * out-of-focus desk and lying under the hand (2026-11-24). */
function drawnOf(fixture: AtWorkFixture, inks: AtWorkInks): AtWorkDrawnObject[] {
  const own = marksOf(fixture, inks);
  const { behind } = framesOf(fixture);
  if (fixture.behind === undefined || behind === null) return [own];
  const under = marksOf(
    { rows: fixture.behind.rows, object: fixture.behind.object, holdMs: fixture.holdMs ?? 1_200 },
    inks,
    { frame: behind, fade: DIMMED },
  );
  return [own, { key: BEHIND_KEY, frame: behind, marks: under.marks, under: true }];
}

/** One fixture's marks as the model leaves them at its last moment: the product's own steps, in its own time; `at`, a
 * frame and a fade of its own (the object behind the hand's). */
function marksOf(
  fixture: AtWorkFixture,
  inks: AtWorkInks,
  at?: { readonly frame: ScreenFrame; readonly fade: number },
): AtWorkDrawnObject {
  const zoom = fixture.zoom ?? 1;
  const frame = at?.frame ?? framesOf(fixture).frame;
  const landed = new Set(fixture.rows.map((r) => r.run));
  let statuses = fixture.statuses ?? NO_STATUSES;
  const step = (prev: AtWorkObjectState | undefined, rows: readonly AtWorkRow[], now: number) =>
    stepAtWork(prev, {
      rows,
      frame,
      zoom,
      now,
      reducedMotion: fixture.reduced === true,
      heldByYou: fixture.heldByYou === true,
      inks,
      landed,
      sparkStatus: statusIn(statuses),
      ...(at === undefined ? {} : { fade: at.fade }),
    });
  let now = 10_000;
  let state = step(undefined, fixture.rows, now);
  let rows = fixture.rows;
  for (const change of fixture.next ?? []) {
    now += change.afterMs;
    rows = change.rows;
    statuses = change.statuses ?? statuses;
    state = step(state, rows, now);
  }
  // the frames between: the eased values approach as they do on screen
  const until = now + (fixture.holdMs ?? 1_200);
  while (now < until) {
    now = Math.min(now + 16, until);
    state = step(state, rows, now);
  }
  return { key: KEY, frame, marks: state.marks };
}

/** The inks as the root spells them now (the catalog's theme), or the DOM form's own. */
const inksNow = (): AtWorkInks => readAtWorkInks(rootToken) ?? AT_WORK_DOM_INKS;

/** One still plate: the DOM form of one state over the lit mat. */
export function AtWorkPlate({
  state,
  dark,
}: {
  state: AtWorkPlateState;
  dark: boolean;
}): ReactElement {
  const fixture = FIXTURES[state];
  const drawn = drawnOf(fixture, inksNow());
  const shape = atWorkShapeOf(drawn, "dom", null);
  const hand = fixture.behind === undefined ? null : framesOf(fixture).frame;
  const placed = new Map(
    atWorkPlacementsOf(drawn, "dom", () => 150, PLATE.width, undefined, hand).map(
      (p) => [p.id, p] as const,
    ),
  );
  const board = boardOf(lastRowsOf(fixture), 0, true, fixture.behind);
  const sources = sourcesOf(lastStatusesOf(fixture), fixture);
  return (
    <div className="vf-ds-atwork-plate" data-state={state} style={PLATE}>
      <AtWorkView
        shape={shape}
        names={atWorkNamesOf(board, sources)}
        chipOf={chipsOver(board, sources)}
        seedOf={seedOf}
        theme={dark ? "dark" : "light"}
        placed={placed}
      />
      <span className="vf-ds-board-caption">{state}</span>
    </div>
  );
}

const MOTIONS = ["Full motion", "Reduced motion"] as const;

/** The fixture desk's board, as the store's own door is read: its board now, and told when it changes. */
function fixtureBoards(): {
  readonly boards: Pick<AtWorkStore, "current" | "subscribe">;
  readonly publish: (board: AtWorkBoard) => void;
} {
  let now: AtWorkBoard = boardOf([], 0, false);
  const listeners = new Set<() => void>();
  return {
    boards: {
      current: () => now,
      subscribe(fn) {
        listeners.add(fn);
        return () => {
          listeners.delete(fn);
        };
      },
    },
    publish(board) {
      now = board;
      for (const fn of [...listeners]) fn();
    },
  };
}

/** One note on the live desk: its fixture key, its rect in world units (CSS px at zoom 1, the camera at the origin)
 * and the rows it begins with. */
interface LiveNote {
  readonly key: string;
  readonly at: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
  readonly rows: readonly AtWorkRow[];
}

/** The fixture note's rect: the plates' note, its centre and its size, laid square on the desk's board. */
const NOTE_AT = {
  x: OBJECT.cx - OBJECT.hx,
  y: OBJECT.cy - OBJECT.hy,
  w: OBJECT.hx * 2,
  h: OBJECT.hy * 2,
} as const;

/** GP-9 (2026-12-04): what the lab reads of a live desk beside its cost: the desk's frames since its mount (ICE's
 * `perf().frames`), those of them drawn from its kept copy (null on an engine that keeps none), the marks' draws,
 * and the loop's steps. */
export interface AtWorkDeskCounts {
  readonly deskFrames: number;
  readonly keptFrames: number | null;
  readonly marksDraws: number;
  readonly loopSteps: number;
  /** more of the same, by name, for the run's own lines: the loop's wakes by their reason (`wake.<reason>`), its
   * sleeps and the steps its timer started, and the marks' layer's own record (`marks.<count>`) */
  readonly detail: Readonly<Record<string, number>>;
}

/** GP-9 (2026-12-04): where the lab's further notes lie, world units: 20 a row, 66 by 44, across a 1440-wide window
 * from under its head down. At the most (400) they fill twenty rows. */
const LOAD_GRID = { columns: 20, x: 24, y: 96, dx: 70, dy: 38, w: 66, h: 44 } as const;

/** The live desk: the shipping layer, its keeper and its pass over notes laid on a desk of the catalog's own, each
 * pick a fresh desk whose marks arrive. `changes` move the first note's rows (and Chat's statuses) in time. */
function AtWorkLiveDesk({
  notes,
  statuses,
  changes = [],
  zoom,
  reduced,
  selected,
  dark,
  label,
  onForm,
  bare = false,
  passDeclined = false,
  load = 0,
  onCounts,
  onLaid,
}: {
  readonly notes: readonly LiveNote[];
  readonly statuses: Statuses;
  readonly changes?: readonly AtWorkChange[];
  readonly zoom?: number | undefined;
  readonly reduced: boolean;
  readonly selected?: boolean | undefined;
  readonly dark: boolean;
  readonly label: string;
  readonly onForm?: (form: "pass" | "dom") => void;
  /** the lab's (GP-6g): the notes laid and no board published: the desk with no mark on it */
  readonly bare?: boolean;
  /** the lab's (GP-6g): no desk asked for the pass, as the product's `?atWorkPass=0`: the marks in their DOM form */
  readonly passDeclined?: boolean;
  /** the lab's (GP-9): this many more notes laid on the desk, unmarked, under and around the marked ones */
  readonly load?: number;
  /** the lab's (GP-9): handed the desk's counts' reader while the desk stands, null when it goes */
  readonly onCounts?: ((read: (() => AtWorkDeskCounts) | null) => void) | undefined;
  /** the lab's (LG-2b, 2026-12-06): handed the desk once its notes are laid; what it returns is undone with the desk */
  readonly onLaid?: ((desk: PreviewDesk) => () => void) | undefined;
}): ReactElement {
  /** Chat's statuses as the fixture holds them now: the layer reads them as the marks step */
  const statusesNow = useRef(statuses);
  const layer = useMemo(
    () =>
      createAtWorkLayer({
        now: () => performance.now(),
        setTimer: (fn, ms) => setTimeout(fn, ms),
        clearTimer: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
        token: rootToken,
        sparkSeed: seedOf,
        sparkStatus: (spark) => statusesNow.current.get(spark) ?? null,
      }),
    [],
  );
  const shape = useSyncExternalStore(layer.subscribe, layer.shape, layer.shape);
  /** the board as the desk keys it (each note's durable key), once the notes are laid */
  const [board, setBoard] = useState<AtWorkBoard>(() => boardOf([], 0, false));
  useEffect(() => () => layer.dispose(), [layer]);
  useEffect(() => layer.setReducedMotion(reduced), [layer, reduced]);
  useEffect(() => layer.setTheme(dark ? "dark" : "light"), [layer, dark]);
  useEffect(() => onForm?.(shape.form), [onForm, shape.form]);
  const onDesk = useCallback(
    ({ engine, handle }: PreviewDesk): (() => void) => {
      const store = engine.docs.current()?.store;
      const laid: { readonly note: LiveNote; readonly e: Entity; readonly key: string }[] = [];
      for (const note of notes) {
        // through the host's one maker, as every host door that makes an object (desk-homes-host-make.test.ts)
        const made = makeHere(engine, NOTE_TYPE, { ...note.at, undoable: false });
        if (!made.ok) continue;
        const key = store?.keyOf(made.e);
        if (typeof key === "string") laid.push({ note, e: made.e, key });
      }
      // the lab's heavier desk: small notes in rows across the window, on no board
      for (let at = 0; at < load; at += 1) {
        const column = at % LOAD_GRID.columns;
        const line = Math.floor(at / LOAD_GRID.columns);
        makeHere(engine, NOTE_TYPE, {
          x: LOAD_GRID.x + column * LOAD_GRID.dx,
          y: LOAD_GRID.y + line * LOAD_GRID.dy,
          w: LOAD_GRID.w,
          h: LOAD_GRID.h,
          undoable: false,
        });
      }
      const first = laid[0];
      if (first !== undefined && selected === true) engine.ops.setSelection([first.e]);
      if (first !== undefined && zoom !== undefined) {
        // about the first note's centre, where the camera at the origin shows it
        const { x, y, w, h } = first.note.at;
        engine.ops.zoomTo(zoom, { x: x + w / 2, y: y + h / 2 });
      }
      const fixture = fixtureBoards();
      const publish = (rows: readonly AtWorkRow[]): void => {
        const objects = bare
          ? []
          : laid
              .map(({ note, key }, at) => ({
                ref: "fixture",
                key,
                agents: at === 0 ? rows : note.rows,
              }))
              // a further note with no row is on no board (the first keeps its place: its rows change in time)
              .filter((object, at) => at === 0 || object.agents.length > 0);
        const next: AtWorkBoard = {
          docId: "fixture",
          objects: new Map(objects.map((object) => [object.key, object])),
          // each pick is a fresh feed: the marks arrive
          landed: new Map(),
          epoch: 0,
        };
        setBoard(next);
        fixture.publish(next);
      };
      statusesNow.current = statuses;
      publish(first?.note.rows ?? []);
      const mounted = { engine, handle, docId: "fixture" };
      const desk = createAtWorkDesk({
        layer,
        now: () => performance.now(),
        program: atWorkHostPass,
        store: fixture.boards,
        current: () => mounted,
        subscribe: () => () => {},
        declined: () => passDeclined,
      });
      const off = desk.attach();
      onCounts?.(() => {
        const perf: { readonly frames: number; readonly kept?: number } = handle.perf();
        const loop = engine.engine.frame.sleepStats();
        const marks = layer.record();
        const detail: Record<string, number> = {
          "loop.sleeps": loop.sleeps,
          "loop.timed": loop.timed,
          "marks.frames": marks.frames,
          "marks.steps": marks.steps,
          "marks.touches": marks.touches,
          "marks.writes": marks.writes,
          "marks.renders": marks.renders,
        };
        for (const [reason, count] of Object.entries(loop.wakes)) detail[`wake.${reason}`] = count;
        return {
          deskFrames: perf.frames,
          keptFrames: perf.kept ?? null,
          marksDraws: atWorkDraws(),
          loopSteps: loop.steps,
          detail,
        };
      });
      const timers = changes.map((change, index, all) =>
        setTimeout(
          () => {
            statusesNow.current = change.statuses ?? statusesNow.current;
            publish(change.rows);
          },
          900 + all.slice(0, index + 1).reduce((sum, c) => sum + c.afterMs, 0),
        ),
      );
      const undoLaid = onLaid?.({ engine, handle });
      return () => {
        undoLaid?.();
        onCounts?.(null);
        for (const timer of timers) clearTimeout(timer);
        off();
      };
    },
    [layer, notes, statuses, changes, zoom, selected, bare, passDeclined, load, onCounts, onLaid],
  );
  const sources = sourcesOf(statuses);
  return (
    <DeskPreview dark={dark} background="var(--vf-canvas-bg)" label={label} onDesk={onDesk}>
      <AtWorkView
        shape={shape}
        names={atWorkNamesOf(board, sources)}
        chipOf={chipsOver(board, sources)}
        seedOf={seedOf}
        theme={dark ? "dark" : "light"}
        refOf={layer.ref}
        stageRef={layer.host}
      />
    </DeskPreview>
  );
}

/** The live plate: the shipping marks on a desk of the catalog's own, one fixture at a time, arriving afresh at each
 * pick. */
export function AtWorkLivePlate({ dark }: { dark: boolean }): ReactElement {
  const [state, setState] = useState<AtWorkLivePlateState>("Reading");
  const [motion, setMotion] = useState<(typeof MOTIONS)[number]>("Full motion");
  const [form, setForm] = useState<"pass" | "dom">("dom");
  const fixture = FIXTURES[state];
  const notes = useMemo(() => [{ key: KEY, at: NOTE_AT, rows: fixture.rows }], [fixture]);
  return (
    <div className="vf-ds-atwork-live">
      <div className="vf-ds-atwork-live__controls">
        <SegmentedControl
          options={AT_WORK_LIVE_PLATES}
          value={state}
          onChange={setState}
          label="At-work state"
          size="small"
        />
        <SegmentedControl
          options={MOTIONS}
          value={motion}
          onChange={setMotion}
          label="Motion"
          size="small"
        />
      </div>
      <div className="vf-ds-atwork-plate" data-state={state} style={PLATE}>
        <AtWorkLiveDesk
          key={`${state}-${motion}`}
          notes={notes}
          statuses={fixture.statuses ?? NO_STATUSES}
          {...(fixture.next === undefined ? {} : { changes: fixture.next })}
          zoom={fixture.zoom}
          reduced={motion === "Reduced motion" || fixture.reduced === true}
          selected={fixture.selected}
          dark={dark}
          label={`At work: ${state}`}
          onForm={setForm}
        />
        <span className="vf-ds-board-caption">{`${state} · ${form === "pass" ? "the pass" : "DOM form"}`}</span>
      </div>
    </div>
  );
}

/** GP-6e (2026-12-04): the GPU lab's desk — three notes across the window, one an agent reads on, one whose agent needs
 * you, and one a spark works on, its live star on the desk's stage. */
const LAB_NOTES: readonly LiveNote[] = [
  {
    key: "lab-reading",
    at: { x: 120, y: 140, w: 260, h: 180 },
    rows: [row("run-a", agentAt(0), "reading")],
  },
  {
    key: "lab-needs-you",
    at: { x: 500, y: 220, w: 260, h: 180 },
    rows: [row("run-b", agentAt(1), "needs-you", { project: { name: "garden", seq: 7 } })],
  },
  {
    key: "lab-spark",
    at: { x: 880, y: 140, w: 260, h: 180 },
    rows: [row("run-s", agentAt(0), "reading", { spark: VELA })],
  },
];
const LAB_STATUSES = holding([VELA, "reviewing"]);

/** One note's mark alone, the others laid with no row (GP-6g; GP-8): the note is laid first, where the board's rows
 * are published from. */
const labNotesOnly = (only: number): readonly LiveNote[] => {
  const marked = LAB_NOTES[only];
  if (marked === undefined) return LAB_NOTES;
  return [
    marked,
    ...LAB_NOTES.filter((_, at) => at !== only).map((note) => ({ ...note, rows: [] })),
  ];
};
const LAB_NOTES_ALONE = {
  one: labNotesOnly(0),
  ring: labNotesOnly(1),
  spark: labNotesOnly(2),
} as const;

/** GP-6e (2026-12-04): the GPU lab's `desk` scene: the live desk at the window's size, its marks moving. `marks`
 * (GP-6g) reads their cost apart: `none` the same desk and notes with no mark, `one` the reading mark alone, `ring`
 * the mark that needs you alone, `spark` the spark's own alone (GP-8), `dom` all three in their DOM form. */
export function AtWorkDeskScene({
  dark,
  marks = "all",
  load = 0,
  onCounts,
  onLaid,
}: {
  dark: boolean;
  marks?: "all" | "one" | "ring" | "spark" | "none" | "dom";
  /** GP-9: this many more notes on the desk, unmarked */
  load?: number;
  /** GP-9: the desk's counts' reader while it stands */
  onCounts?: (read: (() => AtWorkDeskCounts) | null) => void;
  /** LG-2b: the desk, once its notes are laid (the glass scene's carrier and pan); its undo goes with the desk */
  onLaid?: (desk: PreviewDesk) => () => void;
}): ReactElement {
  const alone = marks === "one" || marks === "ring" || marks === "spark";
  return (
    <AtWorkLiveDesk
      notes={alone ? LAB_NOTES_ALONE[marks] : LAB_NOTES}
      statuses={LAB_STATUSES}
      reduced={false}
      dark={dark}
      label="At work on a desk"
      bare={marks === "none"}
      passDeclined={marks === "dom"}
      load={load}
      onCounts={onCounts}
      onLaid={onLaid}
    />
  );
}
