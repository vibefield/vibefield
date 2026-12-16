import {
  Active,
  BoardRoot,
  Camera,
  type CanvasEngine,
  ChildOf,
  currentNavFrame,
  defineQuery,
  type Entity,
  guardedTransaction,
  heldEntity,
  makeDefaultMayDiverge,
  Not,
  Position,
  PrefabId,
  Size,
  Specimen,
  setWidgetProps,
  Viewport,
} from "@vibecook/ice";
import { inkTypingOn } from "@vibecook/ice/desk/kit";
import {
  AGENT_PLACEABLE_LIVE,
  BROWSER_PANE_TYPE,
  BROWSER_PROFILE_PROP,
  DeskInverse,
  type IntentListValue,
  type IntentOpenValue,
  type IntentPlaceValue,
  OBJECT_LIMITS,
  type ObjectFact,
  ObjectIntent,
  type ObjectIntentAnswer,
  type ObjectLivesOn,
  ObjectsPresenceSnapshot,
  PAGES_PANE_ADDRESS_PROP,
  SIMULATOR_BINDING_PROP,
  SIMULATOR_OBJECT,
  SimulatorConfiguration,
  simulatorBindingOf,
} from "@vibefield/contracts";
import { type FielddClient, reaskDelayMs, refusedForRoom } from "@vibefield/fieldd-client";
import {
  type AgentHalf,
  agentActStillHolds,
  agentReadApi,
  isAgentToolRefusal,
  recordAgentAct,
} from "@vibefield/plugin-sdk/desk";
import { getActiveView } from "../../../frame/view-state";
import { getRendererLogger } from "../../../logging";
import { typeDefinition } from "../../../plugin-host/build-widget";
import { askAgain } from "../../../reconnect";
import { atWorkStore } from "../at-work/at-work-store";
import { currentDesk, type MountedDesk, plainWords, subscribeDesk } from "../desk-door";
import { homeOf, whereMadeOfTypes, writeHome } from "../homes/home-cell";
import { asHost } from "../homes/home-guard";
import {
  propsHere,
  type StayPut,
  type StayRefused,
  splitForMaking,
  stayRefusedWords,
} from "../homes/home-props";
import { desktopOf, type HomeRoster, windowRoster } from "../homes/home-roster";
import { type DeskHomes, homesFor } from "../homes/homes";
import { type Made, spawnSplit } from "../homes/host-make";
import { agentHalfOf } from "./agent-half";
import { publishPresence } from "./presence-store";

// THE WINDOW'S APPLIER (OB-3c; thinking-objects-at-work.md §5.5, CP-D13, OB-L4, OB-L5). fieldd records an intent and this
// window, which alone knows a board's meaning and where the person's hand is, carries it out: one window, the desk it has
// mounted, one intent at a time and every one answered. Reads run a kind's handler over a read API with nothing to write
// with. Acts run over a recording API and commit as ONE transaction `{ undoable: false, meta: { run, intent } }`, so ⌘Z
// skips an agent's change (OB-D11 A) and the answer carries its inverse for fieldd to keep.
//
// PROVENANCE. An act, a remove, and the undo of an act or a place commit with `meta: { run, intent }`. A place and a remove's
// undo go through ICE's `ops.spawnWidget`, which takes `undoable` and drops `meta`, so those two commits carry none in the
// document. They are still `undoable: false`, and fieldd's audit and undo shelf name the run.
//
// THE COVER. Other views freeze the desk (`cover-still.ts`): the loop parks, and with it the frame's `world.sync()`. A
// value write lands in the world at once, so an act on an existing object needs nothing here. A spawn does not: strata
// mints its handle and writes the document at the commit, but the object's structure reaches the world only at a sync, so
// it could not be read, written or removed. `place` and a remove's undo therefore call `world.sync()` once themselves. That
// is the frame's first step alone, no systems and no draw, so a parked desk still costs no frames; strata's guards hold,
// because an intent arrives on a socket message, outside any step or observer. The object is real at once; its first draw
// waits for the desk to come back, and the answer says so (`onScreen: false`).

const log = () => getRendererLogger().child({ component: "desk.agent" });

/** The space, in world units, between a mat and an object placed beside it. */
const PLACE_GAP = 24;

const objects = defineQuery([Position, Size, PrefabId, Not(Specimen)]);

/** What the window's half of the door needs. A feed's `onEnded`: the client ended it for good (a replay refused). */
export interface DeskAgentDoor {
  intents(
    docId: string,
    onIntent: (payload: unknown) => void,
    onEnded?: (error: unknown) => void,
  ): Promise<() => void>;
  answer(answer: ObjectIntentAnswer): Promise<unknown>;
  /** The objects agents are at work on, whole, on every change. */
  presence(
    onSnapshot: (payload: unknown) => void,
    onEnded?: (error: unknown) => void,
  ): Promise<() => void>;
  held(params: {
    readonly docId: string;
    readonly key: string;
    readonly held: boolean;
  }): Promise<unknown>;
  /** Item 550 (2026-11-18): whether the client is ready, told at each change of its status (absent: never told) */
  ready?(onChange: (ready: boolean) => void): () => void;
}

/** What the door reads of the client: its two calls, and its status where it says one (item 550, 2026-11-18). */
type DoorClient = Pick<FielddClient, "request" | "subscribe"> &
  Partial<Pick<FielddClient, "status" | "onStatusChange">>;

/** The door's `ready`, where the client says its status: ready, or not (connecting, reconnecting, closed, failed). */
function readyOver(client: DoorClient): Pick<DeskAgentDoor, "ready"> {
  const listen = client.onStatusChange?.bind(client);
  if (listen === undefined) return {};
  return { ready: (onChange) => listen(() => onChange(client.status === "ready")) };
}

export function deskAgentDoorOver(client: DoorClient): DeskAgentDoor {
  const stream = async (
    method: string,
    params: unknown,
    onEvent: (payload: unknown) => void,
    onEnded?: (error: unknown) => void,
  ): Promise<() => void> => {
    const subscription = await client.subscribe(
      method,
      params,
      (payload, kind) => {
        if (kind !== "snapshot") onEvent(payload);
      },
      onEnded === undefined ? undefined : { onEnded },
    );
    return () => subscription.unsubscribe();
  };
  return {
    intents: (docId, onIntent, onEnded) =>
      stream("objects.intents.subscribe", { docId }, onIntent, onEnded),
    answer: (answer) => client.request("objects.intent.answer", answer),
    presence: async (onSnapshot, onEnded) => {
      // whole values: one that arrives before the first answer must not be overwritten by it
      let ready = false;
      const early: unknown[] = [];
      const subscription = await client.subscribe(
        "objects.presence.subscribe",
        {},
        (payload) => {
          if (ready) onSnapshot(payload);
          else early.push(payload);
        },
        onEnded === undefined ? undefined : { onEnded },
      );
      onSnapshot(subscription.snapshot);
      ready = true;
      for (const payload of early) onSnapshot(payload);
      return () => subscription.unsubscribe();
    },
    held: (params) => client.request("objects.held", params),
    ...readyOver(client),
  };
}

export interface ApplierDeps {
  /** a kind's handlers (undefined: each type's pack's, `agentHalfOf`) */
  readonly halves?: (type: string) => AgentHalf | undefined;
  /** the person's hand on an object (undefined: the desk's own answer) */
  readonly handOn?: (e: Entity) => boolean;
  /** whether Canvas is the view (undefined: the window's) */
  readonly onCanvas?: () => boolean;
  /** the clock an intent's deadline is read against (undefined: the window's) */
  readonly now?: () => number;
  /** the desktops a home names (undefined: the window's roster; WO-4) */
  readonly roster?: HomeRoster;
}

type Fact = ObjectFact | "bad-input" | "failed" | "unavailable";

const WORDS = {
  gone: "That object is no longer on the desk.",
  held: "The user is holding that object. Try again later.",
  conflict: "That object has changed since. It was left as it is.",
  noTool: (tool: string): string => `This object has no tool called ${tool}.`,
  readOnly: "This board is read-only in this window.",
  // MK-S3 (2026-12-16): a print is called an image
  noImage: "An image is made from a picture. The user has to place it.",
  holds: "That object holds things the user put there. The user has to remove it.",
  noContainer: "What that object lay in is no longer on the desk, so it was not put back.",
  late: "That request came too late, so nothing was changed.",
  noTitle: (name: string): string =>
    `A ${name} has no title. Leave out \`title\`, and put what it should say in \`props\`.`,
  twoTitles: (prop: string): string =>
    `\`title\` and \`props.${prop}\` name it differently. Give one.`,
  off: (label: string): string => `The desk cannot draw this kind right now (${label}).`,
  tooBig: "That answer is larger than an agent can be told.",
  summaryTooBig: "This object's summary is too large to show here. Use its read tools.",
  notOwnDevice:
    "An iOS Simulator you place shows a device of its own, never one of the user's. Leave out its binding, or give it `dedicated: true`.",
  // EY-1 (1f, 2026-11-19): the agent's words for a full desk (the room's own, as the pages tools say them)
  deskFull:
    "The desk has no room for another live page right now. Close a page you no longer need, or carry on in this one.",
  noLive: "This window cannot show live pages right now.",
  roomPlaces: (name: string, room: string): string =>
    `${name} is placed by the ${room} room's own tools, with the page they open, never with canvas_place.`,
  // WO mend A (2026-11-28, A7; DESIGN.md §9 ‹draft›): where a where-made object lives is not settled on this desktop yet
  // (or cannot be known here): nothing of it is read or worked until it is, never its kind's defaults in its place
  settling:
    "Where that object lives is not settled on this desktop yet, so it is not worked here now. Try it again in a moment.",
  // WO mend B (2026-11-28): props that stay on this desktop which the kind's schema refuses, named, never their values.
  // WO mend B3 (2026-11-28): each says why, the bound named for one past it (home-props.ts `stayRefusedWords`)
  badStays: (refused: readonly StayRefused[]): string =>
    `The desk refused it: ${stayRefusedWords(refused)}.`,
  // BP-S4 (2026-11-28; EL7, DESIGN.md §8 "A pane's browser profile": "Only the person switches"): a pane's browser profile
  // is never an agent's to set, at a place or in an act
  profile:
    "A page's browser profile is the user's to choose, never an agent's. Leave out `profile`.",
  // WO-4 (2026-11-27): an object that lives on another of the user's desktops is worked there alone (DESIGN.md §8)
  elsewhere: (livesOn: ObjectLivesOn): string =>
    `That object lives on ${livesOn.name}${livesOn.online ? "" : ", which is offline now"}, and only that desktop works it. Place one of your own instead: it lives on this desktop.`,
  // WO mend B2 (2026-11-28): an agent's undo of a change to an object that lives on another desktop: what it keeps is
  // kept there alone, so it would come back here without it (a run's pane as a person's). The person's ⌘Z is named so
  // nobody is sent to it: an agent's change is written outside the board's undo (`undoable: false`, OB-D11), so ⌘Z
  // reaches it on no desktop.
  // WO mend B3, the words by cause (2026-11-28): an act's undo there brings nothing back, so it says only that it was left
  undoActElsewhere: (livesOn: ObjectLivesOn): string =>
    `That object lives on ${livesOn.name}${livesOn.online ? "" : ", which is offline now"}, and only that desktop works it, so this change to it was left as it is. The user's ⌘Z does not undo an agent's change, on this desktop or that one.`,
  // WO mend B3, the words by cause: fieldd says where objects live cannot be known (A4: its data cannot be kept), so
  // trying again changes nothing until that is mended; mend A's UNAVAILABLE words, as the homes say them
  unavailable: (u: { readonly service: string; readonly state: string }): string =>
    `UNAVAILABLE ${u.service}: ${u.state} — where the object lives cannot be known on this desktop`,
  undoElsewhere: (livesOn: ObjectLivesOn): string =>
    `That object lives on ${livesOn.name}${livesOn.online ? "" : ", which is offline now"}, and what it keeps is kept on that desktop alone. Undone from this desktop, it would come back without it, so it was left as it is. The user's ⌘Z does not undo an agent's change, on this desktop or that one.`,
} as const;

const refused = (intent: ObjectIntent, fact: Fact, text: string): ObjectIntentAnswer => ({
  intent: intent.intent,
  ok: false,
  fact,
  text: text || "The desk could not do that.",
});

const answered = (
  intent: ObjectIntent,
  value: unknown,
  extra: { readonly inverse?: DeskInverse; readonly changed?: string | undefined } = {},
): ObjectIntentAnswer => ({
  intent: intent.intent,
  ok: true,
  value,
  ...(extra.inverse === undefined ? {} : { inverse: extra.inverse }),
  ...(extra.changed === undefined ? {} : { changed: extra.changed }),
});

const bytesOf = (value: unknown): number =>
  new TextEncoder().encode(JSON.stringify(value) ?? "").byteLength;

const metaOf = (intent: ObjectIntent) => ({ run: intent.run, intent: intent.intent });

/** An object's durable props as its manifest declares them: a `json` prop is parsed, as `setWidgetProps` takes it. */
export function declaredProps(engine: CanvasEngine, e: Entity): Record<string, unknown> {
  const type = engine.world.get(e, PrefabId)?.id;
  const widget = typeof type === "string" ? engine.catalog.widget(type) : undefined;
  const props: Record<string, unknown> = {};
  for (const group of widget?.groups ?? []) {
    const cell = engine.world.get(e, group.component) as Record<string, unknown> | undefined;
    for (const [name, field] of Object.entries(group.fields)) {
      const value = cell?.[name];
      props[name] = field.kind === "json" && typeof value === "string" ? JSON.parse(value) : value;
    }
  }
  return props;
}

function isOnScreen(engine: CanvasEngine, e: Entity, onCanvas: () => boolean): boolean {
  // in a frame the person is not in (a mat they are not inside, the board while they are): not on the screen
  if (!onCanvas() || !engine.world.hasTag(e, Active)) return false;
  const at = engine.world.get(e, Position);
  const size = engine.world.get(e, Size);
  const camera = engine.world.getResource(Camera);
  const view = engine.world.getResource(Viewport);
  if (at === undefined || size === undefined || camera === undefined || view === undefined)
    return false;
  const right = camera.x + view.w / camera.zoom;
  const bottom = camera.y + view.h / camera.zoom;
  return at.x + size.w > camera.x && at.x < right && at.y + size.h > camera.y && at.y < bottom;
}

/** L8 (2026-11-24): how far from its first spot, in its own sizes, a free place is looked for; and the most of the board's
 * objects near that spot whose edges make the places looked at (the nearest first). Bounds on the search, not looks. */
const FREE_REACH = 4;
const FREE_EDGES_MAX = 64;

interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** The objects lying on the board itself (never inside a mat, never a pegboard's specimen), as rects in the world. */
function boardRects(engine: CanvasEngine): Rect[] {
  const { world } = engine;
  const board = world.getResource(BoardRoot)?.root;
  const rects: Rect[] = [];
  world.query(objects).each((batch) => {
    for (const row of batch) {
      const e = batch.entity(row);
      if (board !== undefined && world.getRelation(e, ChildOf) !== board) continue;
      const at = world.get(e, Position);
      const size = world.get(e, Size);
      if (at === undefined || size === undefined) continue;
      rects.push({ x: at.x, y: at.y, w: size.w, h: size.h });
    }
  });
  return rects;
}

/**
 * L8 (2026-11-24; DESIGN.md §8, "where an agent's object lands") — THE FREE PLACE nearest `start` for an object of `size`:
 * over no object on the board, PLACE_GAP clear of each. The places looked at are `start` and those that put the object
 * one gap beside an edge of a nearby object, on either axis; the free one nearest `start` wins. Undefined: none within
 * FREE_REACH of its own sizes.
 */
function freeSpot(
  rects: readonly Rect[],
  start: { readonly x: number; readonly y: number },
  size: { readonly w: number; readonly h: number },
): { x: number; y: number } | undefined {
  const clear = (x: number, y: number): boolean =>
    rects.every(
      (r) =>
        x >= r.x + r.w + PLACE_GAP ||
        r.x >= x + size.w + PLACE_GAP ||
        y >= r.y + r.h + PLACE_GAP ||
        r.y >= y + size.h + PLACE_GAP,
    );
  if (clear(start.x, start.y)) return start;
  const reachX = FREE_REACH * size.w;
  const reachY = FREE_REACH * size.h;
  const cx = start.x + size.w / 2;
  const cy = start.y + size.h / 2;
  const near = rects
    .filter(
      (r) =>
        r.x + r.w >= start.x - reachX &&
        r.x <= start.x + size.w + reachX &&
        r.y + r.h >= start.y - reachY &&
        r.y <= start.y + size.h + reachY,
    )
    .sort(
      (a, b) =>
        Math.hypot(a.x + a.w / 2 - cx, a.y + a.h / 2 - cy) -
        Math.hypot(b.x + b.w / 2 - cx, b.y + b.h / 2 - cy),
    )
    .slice(0, FREE_EDGES_MAX);
  const xs = [start.x];
  const ys = [start.y];
  for (const r of near) {
    xs.push(r.x + r.w + PLACE_GAP, r.x - PLACE_GAP - size.w, r.x);
    ys.push(r.y + r.h + PLACE_GAP, r.y - PLACE_GAP - size.h, r.y);
  }
  let best: { x: number; y: number; d: number } | undefined;
  for (const x of xs) {
    if (Math.abs(x - start.x) > reachX) continue;
    for (const y of ys) {
      if (Math.abs(y - start.y) > reachY) continue;
      const d = Math.hypot(x - start.x, y - start.y);
      if (best !== undefined && d >= best.d) continue;
      if (clear(x, y)) best = { x, y, d };
    }
  }
  return best === undefined ? undefined : { x: best.x, y: best.y };
}

/** Where an object an agent places lands on the board: the middle of the view, or, while the person is inside a mat (whose
 * camera says nothing of the board), beside the object on the board they went in through. L8 (2026-11-24): in the free
 * place nearest there, over no object already on the board (`freeSpot`). Where none is near, it lands there as before,
 * a little down and across from the last, so a run placing several does not stack them exactly. */
function spotFor(
  engine: CanvasEngine,
  size: { readonly w: number; readonly h: number },
  nth: number,
): { x: number; y: number } {
  const { world } = engine;
  const cascade = (nth % 8) * 24;
  const frame = currentNavFrame(world);
  let start: { x: number; y: number };
  if (frame !== undefined) {
    const board = world.getResource(BoardRoot)?.root;
    let top = frame;
    for (
      let up = world.getRelation(top, ChildOf);
      up !== undefined && up !== board;
      up = world.getRelation(top, ChildOf)
    )
      top = up;
    const at = world.get(top, Position);
    const across = world.get(top, Size);
    start = { x: (at?.x ?? 0) + (across?.w ?? 0) + PLACE_GAP, y: at?.y ?? 0 };
  } else {
    const camera = world.getResource(Camera);
    const view = world.getResource(Viewport);
    const zoom = camera?.zoom ?? 1;
    start = {
      x: (camera?.x ?? 0) + ((view?.w ?? 0) / zoom - size.w) / 2,
      y: (camera?.y ?? 0) + ((view?.h ?? 0) / zoom - size.h) / 2,
    };
  }
  return (
    freeSpot(boardRects(engine), start, size) ?? {
      x: start.x + cascade,
      y: start.y + cascade,
    }
  );
}

export interface DeskApplier {
  apply(intent: ObjectIntent): ObjectIntentAnswer;
  handOn(e: Entity): boolean;
}

/** The applier over one mounted desk. Every intent is answered synchronously and never throws. */
export function createDeskApplier(desk: MountedDesk, deps: ApplierDeps = {}): DeskApplier {
  const { engine } = desk;
  const { world } = engine;
  const halves = deps.halves ?? agentHalfOf;
  const mayDiverge = makeDefaultMayDiverge(world);
  const handOn = deps.handOn ?? ((e: Entity) => heldEntity(world) === e || mayDiverge(e));
  const words = desk.words ?? plainWords;
  const onCanvas = deps.onCanvas ?? (() => getActiveView() === "canvas");
  const now = deps.now ?? Date.now;
  const roster = deps.roster ?? windowRoster;
  let placed = 0;

  /** WO-4 (2026-11-27): where the object `key` lives, when that is another of the user's desktops (the desk's homes say
   * it lives elsewhere), as the roster names it; undefined for one that lives here, or where no homes run. */
  const livesOnOf = (key: string): ObjectLivesOn | undefined => {
    const homes = homesFor(engine);
    if (homes?.stateOf(key) !== "elsewhere") return undefined;
    const home = homes.homeOf(key);
    return home === undefined ? undefined : desktopOf(roster, home.device);
  };

  const typeOf = (e: Entity): string | undefined => {
    const id = world.get(e, PrefabId)?.id;
    return typeof id === "string" ? id : undefined;
  };

  /** WO mend B3, the words by cause (2026-11-28): why a where-made object is not worked here yet: fieldd's UNAVAILABLE
   * where the homes say it, else settling (it will be known) */
  const waitWords = (): string => {
    const unavailable = homesFor(engine)?.unavailable();
    return unavailable === undefined ? WORDS.settling : WORDS.unavailable(unavailable);
  };

  /** WO mend A (2026-11-28, A7, A8): whether the object `e` is of a where-made kind that is not run here yet: where it
   * lives is settling, its home is one this build cannot read, or no homes run for the desk. */
  const notSettled = (key: string, e: Entity): boolean => {
    const homes = homesFor(engine);
    if (homes === null) {
      const type = typeOf(e);
      return type !== undefined && whereMadeOfTypes(type) !== undefined;
    }
    const state = homes.stateOf(key);
    return state === "settling" || state === "unhomed" || state === "unreadable";
  };

  const resolve = (key: string): Entity | undefined => {
    const e = engine.docs.current()?.store.resolve(key as never) as Entity | undefined;
    return e !== undefined && world.isAlive(e) ? e : undefined;
  };

  /** WO-5 (2026-11-27): `e`'s props as this desktop reads them: what a where-made object keeps here read from this
   * desktop's store, never the board (homes/home-props.ts) */
  const propsOf = (e: Entity): Record<string, unknown> =>
    propsHere(engine, e, declaredProps(engine, e));

  /** WO-5: an act's or an undo's props written where they live: what travels to the board (one transaction, no undo's),
   * what stays to this desktop's store (a where-made object here; the dispatch refused one living elsewhere) */
  const writeProps = (
    e: Entity,
    type: string,
    values: Readonly<Record<string, unknown>>,
    meta: ReturnType<typeof metaOf>,
    put: StayPut = "new",
  ): void => {
    const session = engine.docs.current();
    if (session === undefined) return;
    const {
      board,
      stays,
      refused: bad,
    } = splitForMaking(engine, type, values, whereMadeOfTypes, put);
    // WO mend B (2026-11-28): nothing is written, to the board or the store, of a change whose staying props fail the
    // kind's schema (the act or the undo is answered failed, its words naming them)
    if (bad.length > 0) throw new Error(WORDS.badStays(bad));
    if (Object.keys(board).length > 0)
      setWidgetProps(session.store, world, e, board, { undoable: false, meta });
    const key = session.store.keyOf(e) as string | undefined;
    if (Object.keys(stays).length > 0 && key !== undefined)
      void homesFor(engine)
        ?.keep(key, stays)
        .catch((cause: unknown) =>
          log().warn("renderer.desk.agent_kept_refused", "What an object keeps here was not kept", {
            reason: cause instanceof Error ? cause.message : "unknown",
          }),
        );
  };

  const summaryOf = (
    type: string,
    e: Entity,
    props: Record<string, unknown> = propsOf(e),
  ): unknown => {
    const half = halves(type);
    if (half === undefined) return null;
    const now = half.summary(agentReadApi(props));
    return bytesOf(now) > OBJECT_LIMITS.NOW_BYTES ? { note: WORDS.summaryTooBig } : now;
  };

  const opened = (
    type: string,
    e: Entity,
    livesOn: ObjectLivesOn | undefined,
    props: Record<string, unknown> = propsOf(e),
  ): IntentOpenValue => {
    // Read the effective local binding independently of the plugin's free-form summary.
    const device =
      type === SIMULATOR_OBJECT && livesOn === undefined
        ? simulatorBindingOf(props[SIMULATOR_BINDING_PROP])
        : undefined;
    const config =
      device?.device === "own" ? SimulatorConfiguration.safeParse(device.binding) : undefined;
    return {
      ...(config?.success ? { simulator: config.data } : {}),
      kind: type,
      title: words(type).title,
      now: summaryOf(type, e, props),
      heldByUser: handOn(e),
      onScreen: isOnScreen(engine, e, onCanvas),
      // WO-4: said so fieldd refuses the open here, with the desktop it lives on
      ...(livesOn === undefined ? {} : { livesOn }),
    };
  };

  const list = (intent: ObjectIntent): ObjectIntentAnswer => {
    const store = engine.docs.current()?.store;
    const rows: IntentListValue["objects"][number][] = [];
    let truncated = false;
    world.query(objects).each((batch) => {
      for (const row of batch) {
        const e = batch.entity(row);
        const type = typeOf(e);
        const key = store?.keyOf(e) as string | undefined;
        if (type === undefined || key === undefined || engine.catalog.retiredWidget(type)) continue;
        if (rows.length >= OBJECT_LIMITS.LIST_OBJECTS) {
          truncated = true;
          continue;
        }
        const at = world.get(e, Position);
        const size = world.get(e, Size);
        const livesOn = livesOnOf(key);
        rows.push({
          key,
          kind: type,
          // the kind's name, never the words on it: the contents of an object that is not yours stay closed
          title: words(type).title,
          // the place of one on the board itself; one inside a mini mat has none on the desk
          ...(at !== undefined && size !== undefined && world.hasTag(e, Active)
            ? { place: { x: at.x, y: at.y, width: size.w, height: size.h } }
            : {}),
          // WO-4: one that lives on another of the user's desktops says which
          ...(livesOn === undefined ? {} : { livesOn }),
        });
      }
    });
    return answered(intent, { objects: rows, ...(truncated ? { truncated } : {}) });
  };

  /** Make it real now, covered or not: a spawn reaches the world only at a sync (the note at the head of this file). */
  const project = (e: Entity): void => {
    if (world.get(e, PrefabId) === undefined) world.sync();
  };

  const place = (intent: Extract<ObjectIntent, { op: "place" }>): ObjectIntentAnswer => {
    const session = engine.docs.current();
    const widget = engine.catalog.widget(intent.kind);
    if (session === undefined || session.readOnly)
      return refused(intent, "needs-you", WORDS.readOnly);
    if (widget === undefined || engine.catalog.retiredWidget(intent.kind) !== undefined)
      return refused(intent, "bad-input", `The desk has no kind called ${intent.kind}.`);
    const said = words(intent.kind);
    if (said.state !== null) return refused(intent, "needs-you", WORDS.off(said.label));
    // MK-S1 (2026-12-16): whether an agent may lay one, and where its title is kept, are its row's (the type's agent half)
    const agentRow = typeDefinition(intent.kind)?.agent;
    if (agentRow?.placeable === false) return refused(intent, "needs-you", WORDS.noImage);
    // item 581 overturned (2026-11-24): an iOS Simulator an agent places shows a device of its own, never one of the
    // person's. fieldd's desk door holds its binding so; the window refuses one that would still bind the person's
    if (
      AGENT_PLACEABLE_LIVE["ios-simulator"].includes(intent.kind) &&
      simulatorBindingOf(intent.props?.["binding"]).device === "person"
    )
      return refused(intent, "bad-input", WORDS.notOwnDevice);
    // EY-1 (1f, 2026-11-24): the pages room places a browser pane with the page main made for
    // the run (`made`). This prevents a bare place from adding
    // a pane on the desk that would open in the person's own signed-in profile: its face mints into its run's session only
    const room = agentRow?.room;
    if (room === "pages" && intent.made === undefined)
      return refused(intent, "no-tool", WORDS.roomPlaces(said.title, room));
    const props: Record<string, unknown> = { ...intent.props };
    // BP-S4 (2026-11-28; EL7): an agent never names a pane's browser profile — the person's alone (its kept value is
    // written by this desktop's making: the profile used last). BP mend 4 (2026-11-29): the Browser's own kind's alone;
    // another kind's own `profile` is its own prop
    if (intent.kind === BROWSER_PANE_TYPE && Object.hasOwn(props, BROWSER_PROFILE_PROP)) {
      // (a page main made for it is let go at once, as for any place refused)
      if (intent.made !== undefined) desk.live?.declineMade(intent.made);
      return refused(intent, "bad-input", WORDS.profile);
    }
    if (intent.title !== undefined) {
      const titleProp = agentRow?.titleProp;
      if (titleProp === undefined) return refused(intent, "bad-input", WORDS.noTitle(said.title));
      if (props[titleProp] !== undefined && props[titleProp] !== intent.title)
        return refused(intent, "bad-input", WORDS.twoTitles(titleProp));
      props[titleProp] = intent.title;
    }
    // EY-1 (1f, 2026-11-19) — A PAGE A RUN MADE (`made`): placed only where the desk has room for one more agent's page
    // without resting one of the person's (item 581: `agentRoom`, the plan's own count). No room: nothing is placed and
    // main lets the page go at once; a window that shows no live pages places none (main's grace lets it go).
    const made = intent.made;
    const live = desk.live;
    // PI-1 (2026-11-24): a run's address never rides `url`, which a reader that does not know the run opens live in the
    // person's signed-in profile. On a made pane of a kind that declares the address prop, the address the room opened
    // (its own prop, else its `url`) is written there, `url` is left at the kind's default (no page), and a pane the room
    // placed with no address is at about:blank
    if (
      made !== undefined &&
      widget.groups.some((group) => PAGES_PANE_ADDRESS_PROP in group.fields)
    ) {
      const asked = props[PAGES_PANE_ADDRESS_PROP] ?? props["url"];
      delete props["url"];
      props[PAGES_PANE_ADDRESS_PROP] =
        typeof asked === "string" && asked !== "" ? asked : "about:blank";
    }
    if (made !== undefined) {
      if (live === undefined) return refused(intent, "failed", WORDS.noLive);
      if (live.agentRoom() < 1) {
        live.declineMade(made);
        return refused(intent, "desk-full", WORDS.deskFull);
      }
    }
    // WO-5 (2026-11-27): a where-made kind's props that stay (a run's address, its run, a phone's binding) never reach the
    // board: the spawn takes what travels, and this desktop's store what stays, once its home is stamped
    const size = widget.defaultSize;
    const spot = spotFor(engine, size, placed);
    // always the board: "on the user's desk", never inside a mat the person happens to be in
    const board = world.getResource(BoardRoot)?.root;
    // WO mend C (2026-11-30): through the host's one maker (homes/host-make.ts), which splits as this did
    let making: Made;
    try {
      making = spawnSplit(engine, intent.kind, {
        x: spot.x,
        y: spot.y,
        w: size.w,
        h: size.h,
        ...(board === undefined ? {} : { parent: board }),
        props,
        undoable: false,
      });
    } catch (cause) {
      if (made !== undefined) live?.declineMade(made);
      return refused(
        intent,
        "bad-input",
        cause instanceof Error ? cause.message : "The desk refused those props.",
      );
    }
    // WO mend B (2026-11-28): what stays is held to the kind's schema as the spawn holds what travels; nothing is placed
    if (!making.ok) {
      if (made !== undefined) live?.declineMade(made);
      return refused(intent, "bad-input", WORDS.badStays(making.refused));
    }
    const e = making.e;
    placed += 1;
    project(e);
    // WO-2 (2026-11-27): an object of a kind that lives where it is made lives on THIS desktop, the one whose window
    // placed it (an agent's place, the pages room's pane): stamped at once. WO-5: what stays goes to its store
    homesFor(engine)?.madeHere(e, making.stays);
    const key = session.store.keyOf(e) as string | undefined;
    if (key === undefined || typeOf(e) === undefined) {
      if (made !== undefined) live?.declineMade(made);
      return refused(intent, "failed", "The object did not reach the desk.");
    }
    // its face's first mint adopts the made page (its spawn opens the face later in this tick: the mint reads it then)
    if (made !== undefined) live?.adoptMade(key, made);
    // WO mend C (2026-11-30): what it was placed with, said in the place's own answer. Until this desktop's fieldd has
    // named it the object reads as settling, its staying props at their defaults (`propsHere`), and a phone placed with
    // a binding answered that it had none; the inverse under it already added what stays by hand
    const after = { ...propsOf(e), ...making.stays };
    const value: IntentPlaceValue = {
      key,
      // placed by this desktop's window, it lives here (WO-4)
      ...opened(intent.kind, e, undefined, after),
      ...(intent.title === undefined ? {} : { title: intent.title }),
    };
    return answered(intent, value, {
      inverse: { op: "place", after },
      changed: `Placed a ${words(intent.kind).title}`,
    });
  };

  const remove = (
    intent: Extract<ObjectIntent, { op: "remove" }>,
    e: Entity,
  ): ObjectIntentAnswer => {
    const session = engine.docs.current();
    if (session === undefined || session.readOnly)
      return refused(intent, "needs-you", WORDS.readOnly);
    if (world.getReverse(e, ChildOf).length > 0) return refused(intent, "needs-you", WORDS.holds);
    const type = typeOf(e);
    const at = world.get(e, Position);
    const size = world.get(e, Size);
    if (type === undefined || at === undefined || size === undefined)
      return refused(intent, "gone", WORDS.gone);
    const container = world.getRelation(e, ChildOf);
    const parent =
      container === undefined ? undefined : (session.store.keyOf(container) as string | undefined);
    // WO mend B (2026-11-28): and the home it carries (a where-made kind's), which its undo puts back as the person's ⌘Z does
    const home = homeOf(world, e);
    const inverse: DeskInverse = {
      op: "remove",
      type,
      ...(parent === undefined ? {} : { parent }),
      rect: { x: at.x, y: at.y, w: size.w, h: size.h },
      props: propsOf(e),
      ...(home === undefined ? {} : { home: { device: home.device, at: home.at, how: home.how } }),
    };
    // A run's own close (2026-11-24): a pane a room placed for a run (the pages room's browser pane) leaves by the
    // host's one path where this mount has one (the live service's leaveMade). It waits out the pane's at-work mark
    // (DESIGN.md §8, "At work on the mat"), which fieldd releases as this answer reaches it, and never takes the pane
    // from under the person's hand. The answer says removed: fieldd closes the pane's page on it
    const key = session.store.keyOf(e) as string | undefined;
    if (
      key !== undefined &&
      typeDefinition(type)?.agent?.room === "pages" &&
      desk.live?.leaveMade?.(key) === true
    )
      return answered(
        intent,
        { removed: true },
        { inverse, changed: `Removed a ${words(type).title}` },
      );
    guardedTransaction(session.store, world, (tx) => tx.destroy(e), {
      undoable: false,
      meta: metaOf(intent),
    });
    world.sync();
    return answered(
      intent,
      { removed: true },
      {
        inverse,
        changed: `Removed a ${words(type).title}`,
      },
    );
  };

  /** IK (2026-11-25): the words a person is typing into an object are its typing's DRAFT, not yet its cell's. They land
   * first, as the person's own step (undone as theirs), so an act reads, and quotes, the words the person sees, and the
   * draft's later landing cannot write over the act. A kind with no written part has no typing to find. */
  const landDrafts = (type: string, e: Entity): void => {
    for (const group of engine.catalog.widget(type)?.groups ?? []) {
      const typing = inkTypingOn(world, e, group.name);
      if (typing?.open() === true) typing.commit();
    }
  };

  /** A handler run: its honest no (`AgentToolRefusal`) is the agent's bad input, in its words; any other throw is the
   * desk's failure (`apply`'s). */
  const run = <T>(
    intent: ObjectIntent,
    handler: () => T,
  ): { readonly said: T } | { readonly refusal: ObjectIntentAnswer } => {
    try {
      return { said: handler() };
    } catch (cause) {
      if (isAgentToolRefusal(cause))
        return { refusal: refused(intent, "bad-input", cause.message) };
      throw cause;
    }
  };

  const act = (intent: Extract<ObjectIntent, { op: "act" }>, e: Entity): ObjectIntentAnswer => {
    const type = typeOf(e);
    const handler = type === undefined ? undefined : halves(type)?.act?.[intent.tool];
    if (type === undefined || handler === undefined)
      return refused(intent, "no-tool", WORDS.noTool(intent.tool));
    const session = engine.docs.current();
    if (session === undefined || session.readOnly)
      return refused(intent, "needs-you", WORDS.readOnly);
    landDrafts(type, e);
    const recording = recordAgentAct(propsOf(e));
    const ran = run(intent, () => handler(recording.api, intent.input));
    if ("refusal" in ran) return ran.refusal;
    const result = ran.said;
    if (bytesOf(result?.value) > OBJECT_LIMITS.TOOL_BYTES)
      return refused(intent, "failed", WORDS.tooBig);
    const change = recording.inverse();
    if (change === undefined) return answered(intent, result?.value ?? null);
    // BP-S4 (2026-11-28; EL7): nor through a kind's own act — nothing of the act is written (BP mend 4: the Browser's)
    if (type === BROWSER_PANE_TYPE && Object.hasOwn(change.after, BROWSER_PROFILE_PROP))
      return refused(intent, "bad-input", WORDS.profile);
    writeProps(e, type, change.after, metaOf(intent));
    return answered(intent, result?.value ?? null, {
      inverse: { op: "props", ...change },
      changed: result?.changed ?? intent.doing,
    });
  };

  const read = (intent: Extract<ObjectIntent, { op: "read" }>, e: Entity): ObjectIntentAnswer => {
    const type = typeOf(e);
    const handler = type === undefined ? undefined : halves(type)?.read?.[intent.tool];
    if (handler === undefined) return refused(intent, "no-tool", WORDS.noTool(intent.tool));
    // a read writes nothing, so an open draft stays the person's: the read is of the words the board holds
    const ran = run(intent, () => handler(agentReadApi(propsOf(e)), intent.input));
    if ("refusal" in ran) return ran.refusal;
    const value = ran.said;
    if (bytesOf(value) > OBJECT_LIMITS.TOOL_BYTES) return refused(intent, "failed", WORDS.tooBig);
    return answered(intent, value ?? null);
  };

  const undo = (intent: Extract<ObjectIntent, { op: "undo" }>): ObjectIntentAnswer => {
    const parsed = DeskInverse.safeParse(intent.inverse);
    if (!parsed.success) return refused(intent, "conflict", WORDS.conflict);
    const inverse = parsed.data;
    const session = engine.docs.current();
    if (session === undefined || session.readOnly)
      return refused(intent, "needs-you", WORDS.readOnly);

    if (inverse.op === "remove") {
      // WO mend B2 (2026-11-28): an object of a kind that lives where it is made comes back only where this desktop
      // knows where it lives: never while the desk's homes have not started or this desktop is not known (what it keeps
      // would land on the board), and never on a desktop that is not its home (what it keeps is kept there alone)
      const homesNow = homesFor(engine);
      if (whereMadeOfTypes(inverse.type) !== undefined) {
        const device = homesNow?.device();
        if (homesNow === null || device === undefined)
          return refused(intent, "unavailable", waitWords());
        if (inverse.home !== undefined && inverse.home.device !== device) {
          const livesOn = desktopOf(roster, inverse.home.device);
          return { ...refused(intent, "elsewhere", WORDS.undoElsewhere(livesOn)), livesOn };
        }
      }
      // it goes back where it lay, never where the person happens to be looking
      const parent = inverse.parent === undefined ? undefined : resolve(inverse.parent);
      if (inverse.parent !== undefined && parent === undefined)
        return refused(intent, "conflict", WORDS.noContainer);
      // the object is gone; it comes back under a new key, and fieldd moves its ref there
      // WO-5 (2026-11-27): what it kept here goes back to this desktop's store, never to the board
      // WO mend B3 (2026-11-28, U3 again): put back from what this desktop kept, so never held to the bound (a run's custody
      // alone is), as an act's undo is not. WO mend C (2026-11-30): through the host's one maker (homes/host-make.ts)
      let back: Made;
      try {
        back = spawnSplit(
          engine,
          inverse.type,
          {
            x: inverse.rect.x,
            y: inverse.rect.y,
            w: inverse.rect.w,
            h: inverse.rect.h,
            ...(parent === undefined ? {} : { parent }),
            props: inverse.props,
            undoable: false,
          },
          { put: "back" },
        );
      } catch {
        return refused(intent, "gone", WORDS.gone);
      }
      // WO mend B2: what stays that its kind's schema refuses is refused, as an act's undo refuses it (`writeProps`)
      if (!back.ok) return refused(intent, "failed", WORDS.badStays(back.refused));
      const e = back.e;
      const stays = back.stays;
      project(e);
      const key = session.store.keyOf(e) as string | undefined;
      const homes = homesNow;
      if (inverse.home === undefined)
        // WO-2 (2026-11-27): put back by this desktop's window, with the props it had: stamped here at once (a kind that
        // lives everywhere stamps nothing; an object removed with no home is one made here now)
        homes?.madeHere(e, stays);
      else {
        // WO mend B (2026-11-28): the home it carried, put back whole in the same task as the spawn, before the homes'
        // scan can take it for a making here. Where it lived here, what it kept follows its ref to the new key (fieldd's
        // remap, OB-D11), and what this window recorded is kept again once the homes read it as here. *Corrected WO mend
        // B2, 2026-11-28:* this put back an object that lived on another desktop too, which came back there without what
        // it kept (that desktop's store has it under the old key): that undo is refused above.
        const recorded = inverse.home;
        // WO mend A4, 2026-11-28 (U2): the host's own write of its cells (homes/home-guard.ts)
        asHost(() =>
          guardedTransaction(session.store, world, (tx) => writeHome(tx, world, e, recorded), {
            undoable: false,
            meta: metaOf(intent),
          }),
        );
        world.sync();
        if (homes !== null && key !== undefined && recorded.device === homes.device())
          keepOnceHere(homes, key, stays);
      }
      return key === undefined
        ? refused(intent, "failed", "The object did not reach the desk.")
        : answered(intent, { key });
    }

    const e = resolve(intent.key);
    if (e === undefined) return refused(intent, "gone", WORDS.gone);
    // WO mend B2 (2026-11-28): never read against its kind's defaults while where it lives settles (its undo would be
    // dropped as a conflict, or write what stays to the board), and never undone on a desktop it does not live on
    if (notSettled(intent.key, e)) return refused(intent, "unavailable", waitWords());
    const livesOn = livesOnOf(intent.key);
    if (livesOn !== undefined)
      return { ...refused(intent, "elsewhere", WORDS.undoActElsewhere(livesOn)), livesOn };
    if (handOn(e)) return refused(intent, "held", WORDS.held);
    const props = propsOf(e);
    if (!agentActStillHolds(props, inverse)) return refused(intent, "conflict", WORDS.conflict);

    if (inverse.op === "place") {
      if (world.getReverse(e, ChildOf).length > 0)
        return refused(intent, "conflict", WORDS.conflict);
      guardedTransaction(session.store, world, (tx) => tx.destroy(e), {
        undoable: false,
        meta: metaOf(intent),
      });
      world.sync();
      return answered(intent, {});
    }
    const type = typeOf(e);
    if (type === undefined) return refused(intent, "gone", WORDS.gone);
    // WO mend B3 (U3 again): what the act moved from, put back from what this desktop kept
    writeProps(e, type, inverse.before, metaOf(intent), "back");
    return answered(intent, {});
  };

  const dispatch = (intent: ObjectIntent): ObjectIntentAnswer => {
    if (intent.op === "list") return list(intent);
    if (intent.op === "place") return place(intent);
    if (intent.op === "undo") return undo(intent);
    const e = resolve(intent.key);
    if (e === undefined) return refused(intent, "gone", WORDS.gone);
    const type = typeOf(e);
    const livesOn = livesOnOf(intent.key);
    // WO mend A (A7): never read, opened or worked against its kind's defaults while where it lives settles; the board's
    // act (remove) stays anyone's
    if (intent.op !== "remove" && notSettled(intent.key, e))
      return refused(intent, "unavailable", waitWords());
    if (intent.op === "open")
      return type === undefined
        ? refused(intent, "gone", WORDS.gone)
        : answered(intent, opened(type, e, livesOn));
    // WO-4: its own tools run only on the desktop it lives on; the board's acts (remove) stay anyone's
    // WO mend B (2026-11-28): the refusal names the desktop (`livesOn`, as the list and the open do), so a fieldd that had
    // not heard where it lives learns it and refuses the next call itself, with no mark shown at work on it
    if (livesOn !== undefined && (intent.op === "read" || intent.op === "act"))
      return { ...refused(intent, "elsewhere", WORDS.elsewhere(livesOn)), livesOn };
    if (intent.op === "read") return read(intent, e);
    // your hand wins (OB-L5): an object in the person's hand is read as it stands, and changed by nobody else
    if (handOn(e)) return refused(intent, "held", WORDS.held);
    return intent.op === "act" ? act(intent, e) : remove(intent, e);
  };

  return {
    handOn,
    apply(intent) {
      // fieldd has stopped waiting: a change made now would land with no answer to carry its undo
      const deadline = intent["expiresAt"];
      if (typeof deadline === "number" && now() >= deadline)
        return refused(intent, "failed", WORDS.late);
      try {
        return dispatch(intent);
      } catch (cause) {
        log().error("renderer.desk.agent_intent_failed", "A desk intent failed", cause, {
          op: intent.op,
        });
        return refused(
          intent,
          "failed",
          cause instanceof Error ? cause.message : "The desk could not do that.",
        );
      }
    },
  };
}

/** WO mend B (2026-11-28): keep `stays` for `key` once the homes read it as living here (a re-spawn's home is read at their
 * next scan); dropped, never written, if they read it as anything but here or settling first. Logged by name when fieldd
 * refuses it. */
function keepOnceHere(
  homes: DeskHomes,
  key: string,
  stays: Readonly<Record<string, unknown>>,
): void {
  if (Object.keys(stays).length === 0) return;
  let done = false;
  const tryKeep = (): void => {
    const state = homes.stateOf(key);
    if (done || state === "settling") return;
    done = true;
    off();
    if (state !== "here") return;
    void homes.keep(key, stays).catch((cause: unknown) =>
      log().warn("renderer.desk.agent_kept_refused", "What an object keeps here was not kept", {
        reason: cause instanceof Error ? cause.message : "unknown",
      }),
    );
  };
  const off = homes.subscribe(tryKeep);
  tryKeep();
}

const FEED_REFUSED = {
  door: "The desk's agent door did not open",
  presence: "The desk's presence feed did not open",
} as const;
const FEED_ENDED = {
  door: "The desk's agent door was ended for good",
  presence: "The desk's presence feed was ended for good",
} as const;

/** A refusal as the log keeps it: its kind, never its words. */
const kindOf = (error: unknown): string =>
  typeof error === "object" &&
  error !== null &&
  typeof (error as { kind?: unknown }).kind === "string"
    ? (error as { kind: string }).kind
    : error instanceof Error
      ? error.name
      : typeof error;

/** One mounted desk's door: its intents carried out and answered, and the hand reported onto objects agents have open. */
function startApplier(
  desk: MountedDesk,
  docId: string,
  door: DeskAgentDoor,
  deps: ApplierDeps,
): () => void {
  const applier = createDeskApplier(desk, deps);
  const { engine } = desk;
  let disposed = false;
  const offs: (() => void)[] = [];
  const keep = (off: () => void): void => {
    if (disposed) off();
    else offs.push(off);
  };
  // Item 521 (2026-11-18): a feed refused on its way is asked again while its desk stays mounted, so an open desk is
  // never "not open" to an agent for want of one more ask. A refusal as the socket closed under the ask (`askAgain`) or
  // for room (item 476) is asked again on the client's re-ask steps, and the ask waits for the client to be ready. One
  // refused for good, or ended by the client, stands, and the log says it by its kind, never in fieldd's words.
  const waits = new Set<ReturnType<typeof setTimeout>>();
  const feed = (
    name: "door" | "presence",
    open: (onEnded: (error: unknown) => void) => Promise<() => void>,
  ): void => {
    let step = 0;
    // item 550 (2026-11-18): while the presence feed is down nothing on the desk claims work
    const down = (): void => {
      if (name === "presence" && !disposed) atWorkStore.clear();
    };
    const ask = (): void => {
      if (disposed) return;
      void open((error) => {
        log().warn(`renderer.desk.agent_${name}_ended`, FEED_ENDED[name], { kind: kindOf(error) });
        down();
      }).then(
        (off) => {
          step = 0;
          keep(off);
        },
        (cause: unknown) => {
          const again = askAgain(cause) || refusedForRoom(cause);
          log().warn(`renderer.desk.agent_${name}_refused`, FEED_REFUSED[name], {
            kind: kindOf(cause),
            again,
          });
          down();
          if (!again || disposed) return;
          const wait = setTimeout(() => {
            waits.delete(wait);
            ask();
          }, reaskDelayMs(step));
          waits.add(wait);
          step += 1;
        },
      );
    };
    ask();
  };

  feed("door", (onEnded) =>
    door.intents(
      docId,
      (payload) => {
        const intent = ObjectIntent.safeParse(payload);
        if (!intent.success) {
          log().warn("renderer.desk.agent_intent_unread", "A desk intent could not be read");
          return;
        }
        void door.answer(applier.apply(intent.data)).catch((cause: unknown) => {
          log().warn("renderer.desk.agent_answer_failed", "A desk intent's answer was not taken", {
            cause: String(cause),
          });
        });
      },
      onEnded,
    ),
  );

  // the objects a run has open on this board, and which of those the person's hand is on; item 550 (2026-11-18): the
  // same feed publishes who is at work on them to the at-work store, cleared when it ends, is refused or stops
  let open: readonly string[] = [];
  const reported = new Set<string>();
  const say = (key: string, held: boolean): void => {
    void door.held({ docId, key, held }).catch((cause: unknown) => {
      log().warn("renderer.desk.agent_held_failed", "The hand on an object was not reported", {
        cause: String(cause),
      });
    });
  };
  const look = (): void => {
    const store = engine.docs.current()?.store;
    for (const key of open) {
      const e = store?.resolve(key as never) as Entity | undefined;
      const on = e !== undefined && engine.world.isAlive(e) && applier.handOn(e);
      if (on && !reported.has(key)) {
        reported.add(key);
        say(key, true);
      } else if (!on && reported.has(key)) {
        reported.delete(key);
        say(key, false);
      }
    }
  };
  let guest: (() => void) | null = null;
  feed("presence", (onEnded) =>
    door.presence((payload) => {
      const snapshot = ObjectsPresenceSnapshot.safeParse(payload);
      if (!snapshot.success) return;
      // OB-D16 — the window's copy, whole, for Godview's panes (this is the window's one subscription)
      publishPresence(snapshot.data.objects);
      open = snapshot.data.objects
        .filter((object) => object.docId === docId && object.agents.length > 0)
        .map((object) => object.key);
      for (const key of [...reported]) {
        if (open.includes(key)) continue;
        reported.delete(key);
        say(key, false);
      }
      if (disposed) return;
      atWorkStore.publish(docId, snapshot.data);
      if (open.length > 0 && guest === null)
        guest = engine.engine.guests.add({ id: "objects.held", make: () => look });
      else if (open.length === 0 && guest !== null) {
        guest();
        guest = null;
      }
    }, onEnded),
  );
  // a client that leaves ready holds no feed until its replay, so nothing on the desk claims work meanwhile
  const offReady = door.ready?.((ready) => {
    if (!ready && !disposed) atWorkStore.clear();
  });
  if (offReady !== undefined) keep(offReady);

  return () => {
    disposed = true;
    publishPresence([]);
    for (const wait of waits) clearTimeout(wait);
    waits.clear();
    guest?.();
    guest = null;
    for (const off of offs) off();
    offs.length = 0;
    atWorkStore.clear();
  };
}

/** The window's applier, following the desk mounted now (a new generation, a reload, another board). */
export function followDeskAgent(door: DeskAgentDoor, deps: ApplierDeps = {}): () => void {
  let live: { readonly desk: MountedDesk; readonly stop: () => void } | null = null;
  const follow = (): void => {
    const desk = currentDesk();
    const docId = desk?.docId;
    const mounted = docId === undefined ? null : desk;
    if (mounted === (live?.desk ?? null)) return;
    live?.stop();
    live =
      mounted === null || docId === undefined
        ? null
        : { desk: mounted, stop: startApplier(mounted, docId, door, deps) };
  };
  const off = subscribeDesk(follow);
  follow();
  return () => {
    off();
    live?.stop();
    live = null;
  };
}
