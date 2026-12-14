import { setImmediate as nextTurn } from "node:timers/promises";
import {
  type CanvasEngine,
  type DocSession,
  defineQuery,
  type Entity,
  Not,
  Position,
  PrefabId,
  Size,
  Specimen,
} from "@vibecook/ice";
import type {
  ObjectHome,
  ObjectHomeEntry,
  ObjectsHomeSetParams,
  ObjectsHomeSnapshot,
} from "@vibefield/contracts";
import { homeOf, type WhereMadeOf } from "../src/field/desk/homes/home-cell";
import type { HomeDoor } from "../src/field/desk/homes/home-door";
import { endGuard, guardCells, importPeer } from "../src/field/desk/homes/home-guard";
import type { Settle, SettleOutcome } from "../src/field/desk/homes/home-settle";
import { type DeskHomes, type DeskHomesDeps, startDeskHomes } from "../src/field/desk/homes/homes";
import { createFieldEngine } from "../src/field-engine";
import { bothKinds } from "./desk-kinds-bundled";

// WO-2, WO-3 (2026-11-27) — desktops on one board, for the homes' rows: real engines and real documents, each desktop's
// per-Mac store a fake of fieldd's doors, its settle in the row's hand, and the transport between desktops a TIMER's, as
// the window's autosave and fieldd's lane are (so a desktop never holds part of what another did in one task). WO mend A5
// (2026-11-28): each desktop's board guard is made as it opens, and a peer's update is imported as the window imports
// one (`peerImport`); an import made any other way is a forge, as in the window.

export const DOC = "doc-homes";
export const PANE = "vibefield.browser-pane";
export const PHONE = "vibefield.simulator";

/** The two shipping kinds as WO-D2 A splits what travels from what stays; neither declares it until WO-5. */
export const WHERE_MADE: WhereMadeOf = (type) =>
  type === PANE
    ? { travels: ["device", "deviceScaleFactor", "finish", "scheme"] }
    : type === PHONE
      ? { travels: ["model", "finish"] }
      : undefined;

// IT ANSWERS INSIDE THE CALL (2026-11-30): `subscribe` hands its first frame, and `set` its frame, before the call's
// first await, so a desktop on this door is named and a write is acknowledged with no task between. A row that needs
// the time BEFORE fieldd's word (a desktop not yet named, a write still on its way) has to make it: wrap the door so
// the call awaits first (desk-agent-applier.test.ts does, for a place before the desktop is named).
/** fieldd's three doors over a map, as one desktop's fieldd keeps them. */
export function fakeDoor(device: string) {
  const entries = new Map<string, ObjectHomeEntry>();
  const sets: ObjectsHomeSetParams[] = [];
  const frames = new Set<(frame: ObjectsHomeSnapshot) => void>();
  const frame = (): ObjectsHomeSnapshot => ({
    docId: DOC,
    device,
    entries: [...entries.values()].sort((a, b) => (a.key < b.key ? -1 : 1)),
  });
  /** a door that fails the next set (the row's interruption), or after it lands */
  const fail = { beforeNext: false };
  const door: HomeDoor = {
    get: async (_docId, key) => ({ device, entry: entries.get(key) ?? null }),
    set: async (params) => {
      if (fail.beforeNext) {
        fail.beforeNext = false;
        throw new Error("fieldd went away before the set landed");
      }
      sets.push(params);
      if (params.drop === true) entries.delete(params.key);
      else if (
        params.patch === undefined &&
        params.moved === undefined &&
        params.gone !== undefined
      ) {
        // WO mend A (A11): the gone mark alone, as fieldd's door takes it (refused for an object kept nothing for)
        const was = entries.get(params.key);
        if (was === undefined) throw new Error("this desktop keeps nothing for that object");
        const { gone: _was, ...rest } = was;
        entries.set(params.key, {
          ...rest,
          version: was.version + 1,
          ...(params.gone ? { gone: true as const } : {}),
        });
      } else {
        const was = entries.get(params.key);
        const props: Record<string, unknown> = { ...(was?.props ?? {}) };
        for (const [name, value] of Object.entries(params.patch ?? {})) {
          if (value === null) delete props[name];
          else props[name] = value;
        }
        entries.set(params.key, {
          key: params.key,
          version: (was?.version ?? 0) + 1,
          props,
          ...(params.moved === true || was?.moved === true ? { moved: true } : {}),
          // WO mend A: what a move took, kept once with its mark (fieldd's registry)
          ...(was?.took !== undefined
            ? { took: was.took }
            : params.moved === true && params.took !== undefined
              ? { took: { ...params.took } }
              : {}),
        });
      }
      for (const fn of frames) fn(frame());
      return { entry: entries.get(params.key) ?? null };
    },
    subscribe: async (_docId, onFrame) => {
      frames.add(onFrame);
      onFrame(frame());
      return () => frames.delete(onFrame);
    },
  };
  return { door, entries, sets, fail };
}

/** A settle the row resolves: every claim's wait, by key order of asking. */
export function heldSettle() {
  const waits: { since: number; saved: boolean; resolve: (how: SettleOutcome) => void }[] = [];
  const settle: Settle = (_docId, since, how) =>
    new Promise((resolve) => waits.push({ since, saved: how?.saved === true, resolve }));
  return {
    settle,
    waits,
    standAll: () => {
      for (const wait of waits.splice(0)) wait.resolve("stood");
    },
  };
}

export interface Desktop {
  readonly name: string;
  readonly device: string;
  readonly ce: CanvasEngine;
  readonly session: DocSession;
  homes: DeskHomes;
  readonly store: ReturnType<typeof fakeDoor>;
  readonly settles: ReturnType<typeof heldSettle>;
  readonly stood: string[];
  readonly lost: string[];
  /** the local commits this desktop sent, as the transport carries them */
  readonly sent: Uint8Array[];
  clock: number;
  start(): DeskHomes;
  entity(key: string): Entity | undefined;
  homeOf(key: string): ObjectHome | undefined;
  keyOf(e: Entity): string;
  dispose(): void;
}

/** One desktop on the board: its engine opens `bytes` (another desktop's envelope), or makes a new board. Its homes are
 * started by `start()` (a row may lay objects before homes were). */
export function desktop(
  name: string,
  bytes?: Uint8Array,
  over: {
    readonly onStood?: (d: Desktop, key: string, e: Entity) => void;
    /** WO mend A5 (2026-11-28): a later window of the same desktop: its fieldd's store, as an earlier window left it */
    readonly store?: ReturnType<typeof fakeDoor>;
    /** BP-S4 (2026-11-28): what this desktop adds to an object made here (a new pane's browser profile) */
    readonly madeStays?: (ce: CanvasEngine) => NonNullable<DeskHomesDeps["madeStays"]>;
  } = {},
): Desktop {
  const ce = createFieldEngine(bothKinds());
  let session: DocSession;
  if (bytes === undefined) session = ce.docs.create();
  else {
    const opened = ce.docs.open(bytes);
    if (!opened.ok) throw new Error(`the board would not open: ${opened.reason}`);
    session = opened.session;
  }
  ce.step(1);
  // WO mend A5 (2026-11-28): the board's guard over the host's cells, made at its load, as the window makes it
  guardCells(ce, session);
  const device = `local-${name}`;
  const store = over.store ?? fakeDoor(device);
  const settles = heldSettle();
  const sent: Uint8Array[] = [];
  session.store.subscribeOutbound((payload) => sent.push(payload));
  const me: Desktop = {
    name,
    device,
    ce,
    session,
    homes: undefined as unknown as DeskHomes,
    store,
    settles,
    stood: [],
    lost: [],
    sent,
    clock: Date.UTC(2026, 10, 27, 6, 0, 0),
    start: () => {
      me.homes = startDeskHomes({
        engine: ce,
        docId: DOC,
        door: store.door,
        settle: settles.settle,
        whereMade: WHERE_MADE,
        now: () => me.clock,
        onStood: (key, e) => {
          me.stood.push(key);
          over.onStood?.(me, key, e);
        },
        onLost: (key) => me.lost.push(key),
        ...(over.madeStays === undefined ? {} : { madeStays: over.madeStays(ce) }),
      });
      return me.homes;
    },
    entity: (key) => session.store.resolve(key as never) as Entity | undefined,
    homeOf: (key) => {
      ce.world.sync();
      const e = me.entity(key);
      return e === undefined ? undefined : homeOf(ce.world, e);
    },
    keyOf: (e) => {
      ce.world.sync();
      const key = session.store.keyOf(e) as string | undefined;
      if (key === undefined) throw new Error("no durable key");
      return key;
    },
    dispose: () => {
      me.homes?.dispose();
      endGuard(session);
      ce.dispose();
    },
  };
  return me;
}

/** Each desktop's local commits carried to the others at the next timer, while connected; held while not. */
export function link(desktops: readonly Desktop[]) {
  let connected = true;
  const carried = new Map<Desktop, number>(desktops.map((d) => [d, d.sent.length]));
  /** carry what each desktop sent since the last carry to every other desktop */
  const carry = (): void => {
    for (const from of desktops) {
      const at = carried.get(from) ?? 0;
      const fresh = from.sent.slice(at);
      carried.set(from, from.sent.length);
      for (const to of desktops)
        if (to !== from) for (const payload of fresh) importPeer(to.session, payload);
    }
  };
  return {
    /** carry now what each desktop sent so far (a save that fires now) */
    carryNow: (): void => {
      if (connected) carry();
    },
    /** let every timer and microtask due now run, carrying between desktops on a timer while connected */
    settleDown: async (rounds = 4): Promise<void> => {
      for (let i = 0; i < rounds; i += 1) {
        await microtasks();
        await new Promise((r) => setTimeout(r, 0));
        if (connected) carry();
        await microtasks();
      }
    },
    disconnect: () => {
      connected = false;
    },
    connect: () => {
      connected = true;
    },
  };
}

/** WO mend A5 (2026-11-28): `bytes` imported into `d`'s board as a peer's update reaches it (the lane's push): the
 * rows' one helper for a peer's import, flagged as the window's own importers flag theirs (home-guard.ts `importPeer`). */
export function peerImport(d: Desktop, bytes: Uint8Array): void {
  importPeer(d.session, bytes);
}

/** Give peer changes a full event-loop turn. The store emits
 * committed updates synchronously and peer clocks are manual, so waiting
 * for the OS timer tick adds no synchronization to these schedules. */
export async function peerTurn(): Promise<void> {
  await microtasks();
  await nextTurn();
}

/** Deliver each peer batch on its own turn. */
export async function rounds(
  carry: (group: Desktop[]) => void,
  group: Desktop[],
  n = 6,
): Promise<void> {
  for (let i = 0; i < n; i += 1) {
    await peerTurn();
    carry(group);
    await microtasks();
  }
}

/** Let the microtasks queued now (and those they queue) run. */
export async function microtasks(): Promise<void> {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
}

/** An object an ICE maker made (as the tray's take, the commit sink's create, or an op does), never through the host. */
export function iceMakes(
  d: Desktop,
  type: string,
  props: Record<string, unknown> = {},
  at = { x: 40, y: 40 },
): void {
  const widget = d.ce.catalog.widget(type);
  if (widget === undefined) throw new Error(`no ${type}`);
  // as a gesture lands one: in a frame (an import leaves ICE's diagnostics to the next one), in the canvas session's
  // epoch, into its frame (ICE's commit guard holds all three)
  d.ce.step(1);
  const canvas = d.ce.canvas.current();
  const committed = d.session.sink.commit({
    kind: "create",
    gesture: 0 as Entity,
    writes: [],
    scope: { documentEpoch: canvas.documentEpoch, canvasEpoch: canvas.epoch },
    creates: [
      {
        type,
        x: at.x,
        y: at.y,
        w: widget.defaultSize.w,
        h: widget.defaultSize.h,
        props,
        parent: canvas.frame,
        select: true,
      },
    ],
  });
  if (committed === false) throw new Error("the commit sink refused the create");
}

/** The keys of each object of `type` on `d`'s board. */
export function keysOf(d: Desktop, type: string): string[] {
  d.ce.world.sync();
  return keysOnBoard(d).filter((key) => {
    const e = d.entity(key);
    return e !== undefined && typeOfKey(d, e) === type;
  });
}

const boardQ = defineQuery([Position, Size, PrefabId, Not(Specimen)]);

function keysOnBoard(d: Desktop): string[] {
  const out: string[] = [];
  d.ce.world.query(boardQ).each((batch) => {
    for (const row of batch) {
      const key = d.session.store.keyOf(batch.entity(row)) as string | undefined;
      if (key !== undefined) out.push(key);
    }
  });
  return out.sort();
}

const typeOfKey = (d: Desktop, e: Entity): string | undefined => {
  const id = d.ce.world.get(e, PrefabId)?.id;
  return typeof id === "string" ? id : undefined;
};

/** A group cell of `key`'s object as the board holds it, raw. */
export function cellOf(d: Desktop, key: string, group: string): Record<string, unknown> {
  d.ce.world.sync();
  const e = d.entity(key);
  const type = e === undefined ? undefined : typeOfKey(d, e);
  const widget = type === undefined ? undefined : d.ce.catalog.widget(type);
  const g = widget?.groups.find((each) => each.name === group);
  if (e === undefined || g === undefined) throw new Error(`no ${group} cell on ${key}`);
  return { ...((d.ce.world.get(e, g.component) as Record<string, unknown> | undefined) ?? {}) };
}
