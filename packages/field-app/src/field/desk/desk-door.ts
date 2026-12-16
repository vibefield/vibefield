import {
  Camera,
  type CanvasEngine,
  defineQuery,
  type Entity,
  heldEntity,
  Not,
  Position,
  PrefabId,
  PresenceCursor,
  Size,
  Specimen,
  setWidgetProps,
  specimensOf,
  trayEntity,
} from "@vibecook/ice";
import type {
  AmbientMode,
  CaptureOptions,
  DeskLayerHandle,
  DeskLayerPerf,
  DeskLayerStatus,
  GpuMemory,
  PickResult,
  SelectionAnchor,
  ThemeName,
  TrayAnchor,
} from "@vibecook/ice/desk";
import { ObjectsPresenceSnapshot } from "@vibefield/contracts";
import { SPARK_STATUSES } from "@vibefield/design-kit/spark-face";
import { type BoardPersistenceState, getBoardStatus } from "../../board-status";
import { type SaidNotice, statusLineSaid } from "../../frame/status-line";
import { getRendererLogger } from "../../logging";
import type {
  DeskLiveFaceRow,
  DeskLiveSources,
  DeskLiveStats,
} from "../../surfaces/live/desk-live";
import { pageStills } from "../../surfaces/live/page-stills";
import type {
  DeskSimulatorDevices,
  DeskSimulatorDevicesStats,
} from "../../surfaces/live/simulator-devices";
import { setSurfaceGraceForTest, surfaceGraceMs } from "../../surfaces/pool";
import {
  type AtWorkLayerRecord,
  type AtWorkLentSpark,
  atWorkDraws,
  atWorkRecord,
  atWorkRenders,
  atWorkStageContexts,
  atWorkStageFrames,
  declineAtWorkPass,
  lendAtWorkSparks,
} from "./at-work/at-work-layer";
import { type AtWorkStore, atWorkStore } from "./at-work/at-work-store";
import { type BarStats, readBarStats } from "./bar/bar-stats";
import { type CopyRecord, lastCopy } from "./copy/copy-record";
import { type CoverRecord, coverCaptures, coverRecords } from "./cover-still";
import { DESK_FACE_URLS, deskText } from "./desk-assets";
import type { ObjectWords } from "./desk-object-words";
import { whereMadeOfTypes } from "./homes/home-cell";
import { importPeer } from "./homes/home-guard";
import { propsHere, splitForMaking } from "./homes/home-props";
import { homesFor } from "./homes/homes";
import { peersRenders } from "./peers/PeersOnTheMat";
import { type PeersRecord, peersRecord } from "./peers/peers-reflector";
import { type BoardStats, readBoardStats } from "./pegboard/board-stats";

// THE DESK MOUNTED NOW, and its DOOR (DK-3). One desk draws in the Canvas stage at a time — one layer
// per committed engine generation, remounted by Reload (ruling 1) — and two readers want it outside
// the stage: Settings → Advanced → Developer (its numbers — ruling 2: `status()`, `perf()`'s boot and
// frames, `submits()`, the memory ledger; no panel of ICE's) and the smokes and rigs, through
// `window.__vfDesk` (the shape of ICE's own `window.__desk`, narrowed to what a harness reads). The
// CANVAS_READY bargain (development-console.ts), extended one door: reads, plus the ambient switch a
// freeze witness needs to make the desk busy before it covers it. DK-8 adds two reads: an object type's props (what a
// kind's own write landed) and the board's persistence row.
// IT WRITES, said plainly (WO mend C, 2026-11-30; this header said "No document authority" while PT-2's `writeProps`
// stood under it): `writeProps` merges a patch into an object's props, the document relay applies a peer's commits,
// and a kind's own desk state (`local(name)`) is handed out whole, its writes with it. Since mend C `writeProps` sends
// a where-made object's staying props to this desktop's store (`homes.keep`) and never to the board: that adds no
// reach the door did not already hand out through `local(name).keep`. The door is installed on every mount of every
// build, with no condition, and nothing holds product or plugin code off it: known, older than this line, and not
// mended here.

export interface MountedDesk {
  readonly engine: CanvasEngine;
  readonly handle: DeskLayerHandle;
  /** The document generation the stage was mounted for (FieldView's key). */
  readonly generation: number;
  /** The desk's own remounts within that generation (Reload). */
  readonly mount: number;
  /** The theme the bridge last dressed the desk in. */
  theme: ThemeName;
  /** DK-9/DK-11 — the chrome's words for an object of a type on THIS mount (desk-object-words.ts): its human
   * name, and why the desk draws it as missing — read by the bar, its grown menu and the status line. */
  readonly words?: (type: string) => ObjectWords;
  /** DK-13 — the types this mount was made WITHOUT (DK-9's off set, as read at its mount): their kinds are not drawn,
   * so the pegboard offers neither them nor a category of nothing else (P3c). */
  readonly off?: ReadonlySet<string>;
  /** DK-16 — the layer's OWN device once it arrived (null before, and with none): what the smokes' GPU faults reach. */
  readonly device?: () => GPUDevice | null;
  /** PT-2 — the mount's live pages (the service lent under ICE's `LIVE`); absent where none is lent. */
  readonly live?: DeskLiveSources;
  /** PT-S3 (D5) — the mount's Simulator devices (the service lent under the SDK's `SIMULATOR_DEVICES`, a phone's attach
   * reads it); absent where none is lent. */
  readonly devices?: DeskSimulatorDevices;
  /** PT-5b — the document the mount shows (a page's last still is kept under it); absent: none is kept. */
  readonly docId?: string;
}

/** What the chrome says of a type when the mount names no words: the type, drawn. */
export const plainWords = (type: string): ObjectWords => ({
  type,
  title: type,
  state: null,
  label: type,
});

let current: MountedDesk | null = null;
const listeners = new Set<() => void>();
/** How many desks this renderer has mounted (DK-9: a launch mounts ONE — no transient generation). */
let mounted = 0;

export function publishDesk(desk: MountedDesk): () => void {
  mounted += 1;
  current = desk;
  for (const fn of listeners) fn();
  return () => {
    if (current !== desk) return;
    current = null;
    for (const fn of listeners) fn();
  };
}

export function currentDesk(): MountedDesk | null {
  return current;
}

/** The desks this renderer has mounted, this one included — a launch's is 1 (DK-9). */
export function desksMounted(): number {
  return mounted;
}

export function subscribeDesk(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** A still read back as numbers — a harness cannot carry an ImageBitmap across `executeJavaScript`. */
export interface DeskSample {
  readonly width: number;
  readonly height: number;
  /** Distinct colours, each channel quantized to 32 levels: 1 is a uniform frame. */
  readonly colors: number;
  /** Rec. 709 luma over the still, 0–255. */
  readonly lumaMin: number;
  readonly lumaMax: number;
  readonly lumaMean: number;
}

/** Read a captured still back through a 2D canvas. */
export async function sampleBitmap(bitmap: ImageBitmap): Promise<DeskSample> {
  const { width, height } = bitmap;
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d");
  if (ctx === null) throw new Error("desk sample: no 2d context");
  ctx.drawImage(bitmap, 0, 0);
  const data = ctx.getImageData(0, 0, width, height).data;
  const colors = new Set<number>();
  let min = 255;
  let max = 0;
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i] as number;
    const g = data[i + 1] as number;
    const b = data[i + 2] as number;
    colors.add(((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3));
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    if (luma < min) min = luma;
    if (luma > max) max = luma;
    sum += luma;
  }
  const n = Math.max(1, width * height);
  return {
    width,
    height,
    colors: colors.size,
    lumaMin: Math.round(min),
    lumaMax: Math.round(max),
    lumaMean: Math.round(sum / n),
  };
}

// not the pegboard's specimens: runtime entities of each kind, hung by the desk, never in the document
const objectsQ = defineQuery([Position, Size, PrefabId, Not(Specimen)]);

/** The document's objects by type — what the seed laid, a census a harness can hold. */
export function deskCensus(engine: CanvasEngine): Record<string, number> {
  const out: Record<string, number> = {};
  engine.world.query(objectsQ).each((batch) => {
    for (const row of batch) {
      const type = engine.world.get(batch.entity(row), PrefabId)?.id;
      if (typeof type === "string" && engine.catalog.retiredWidget(type) === undefined)
        out[type] = (out[type] ?? 0) + 1;
    }
  });
  return out;
}

/** An object as the door reads it: its entity, its props (the cells of its groups, merged) and its rect on its desk. */
export interface DeskObjectRow {
  readonly entity: number;
  /** PT-2 — its DURABLE key in the open document (strata's `store.keyOf` — what `KindHost.keyOf` gives a kind, a live face's
   * key): the same object across a reload, where its entity may be another; null for an object the document does not hold. */
  readonly key: string | null;
  /** Its props AS THIS DESKTOP READS THEM (WO mend C, 2026-11-30; homes/home-props.ts `propsHere`): for a kind that
   * lives where it is made, what stays (a pane's address, a phone's binding) is what this desktop keeps for it, or its
   * kind's default where it does not live here; every other prop, and every prop of a kind that lives everywhere, is
   * the board's. */
  readonly props: Readonly<Record<string, unknown>>;
  /** The BOARD's own cells of its groups, merged: what the document holds and sends. For a where-made kind a prop that
   * stays reads its kind's default here, whatever this desktop keeps: a row that holds the address off the board reads
   * this. */
  readonly board: Readonly<Record<string, unknown>>;
  /** The VERSION of what this desktop's fieldd last said it keeps for the object: 0 until it has said anything, one more
   * with each write it acknowledged. A write still on its way already shows in `props` and not here, so a row that needs
   * the store to HOLD a value (a run that reopens on it) waits for this to pass what it read before its write. It is
   * THIS desktop's store's own count: nothing a row compares across desktops, or across boards. null: a kind that lives
   * everywhere, an object with no key, or a desk with no homes. */
  readonly kept: number | null;
  /** PT-1 — its `Position` (the top-left) and `Size`, world units: what a resize or a re-cut wrote. */
  readonly rect: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
}

/**
 * Each object of `type` on the open board with its props — the cells of its groups, merged, and (WO mend C) what stays
 * read where this desktop keeps it — and its rect, what a smoke
 * reads to know what a kind's own write landed (DK-8: the comment pad's typed line; PT-1: the browser pane's size, written by
 * a resize and re-cut by its device switch). Never the pegboard's specimens.
 */
/** `DeskObjectRow.kept` for the `type` object `key`. */
function keptVersion(engine: CanvasEngine, type: string, key: string | undefined): number | null {
  const homes = homesFor(engine);
  if (homes === null || key === undefined || whereMadeOfTypes(type) === undefined) return null;
  return homes.kept(key)?.version ?? 0;
}

export function deskObjects(engine: CanvasEngine, type: string): DeskObjectRow[] {
  const widget = engine.catalog.widget(type);
  if (widget === undefined) return [];
  const out: DeskObjectRow[] = [];
  const store = engine.docs.current()?.store;
  engine.world.query(objectsQ).each((batch) => {
    for (const row of batch) {
      const e = batch.entity(row);
      if (engine.world.get(e, PrefabId)?.id !== type) continue;
      const board: Record<string, unknown> = {};
      for (const g of widget.groups)
        Object.assign(board, (engine.world.get(e, g.component) as object | undefined) ?? {});
      const at = engine.world.get(e, Position);
      const size = engine.world.get(e, Size);
      out.push({
        entity: e as number,
        key: (store?.keyOf(e) as string | undefined) ?? null,
        props: propsHere(engine, e, board),
        board,
        kept: keptVersion(engine, type, store?.keyOf(e) as string | undefined),
        rect: { x: at?.x ?? 0, y: at?.y ?? 0, w: size?.w ?? 0, h: size?.h ?? 0 },
      });
    }
  });
  return out;
}

export interface VfDeskDoor {
  readonly generation: number;
  readonly mount: number;
  /** The desks this renderer has mounted, this one included (DK-9: a launch mounts ONE — the stage
   * waits for the board, so no device is acquired and dropped for a transient generation 0). */
  mounts(): number;
  status(): DeskLayerStatus;
  perf(): DeskLayerPerf;
  /** Every queue submit since the mount (the instrument installs at the mount); null before the device. */
  submits(): { readonly total: number; readonly buffers: number } | null;
  /** smoke:canvas's IDLE evidence (2026-10-26): from the first call on, this desk device's queue submits are kept, the
   * last {@link SUBMITS_KEPT}, each with its time and its command buffers' labels — the submitter's own tag (the
   * still-taker's `desk-live/still`, comment-pad's `comment-pad/ink grow`); an unlabelled one is ICE's or the desk's.
   * Installed only when a smoke asks. False, and null from `submitsSeen`, before the device. */
  watchSubmits(): boolean;
  submitsSeen(): ReadonlyArray<SubmitSeen> | null;
  /** ICE's upload tally by label (`writeBuffer`, `writeTexture`, `copyExternalImageToTexture`); null before the device. */
  uploads(): Readonly<Record<string, { readonly writes: number; readonly bytes: number }>> | null;
  /** The engine's loop at rest (K7a): asleep — the idle a still waits for and the idle-zero row reads (DK-4) —
   * or parked under a freeze, where the desk costs nothing and no still is taken (DK-10b; the cover's edges take it). */
  /** The engine's frame loop at rest or not (DK-5), and — DK-9 — WHY it is awake: its outside wakes counted by
   * reason (`world`, `input`, `doc`, `presence`, `desk:…`), the steps its own timer started, and the desk's
   * registered wake taken apart (ICE's `due`: when each part is next due, `Infinity` never on its own). */
  rest(): {
    readonly asleep: boolean;
    readonly parked: boolean;
    readonly sleeps: number;
    readonly wakes: Readonly<Record<string, number>>;
    readonly timed: number;
    readonly steps: number;
    readonly due: ReturnType<DeskLayerHandle["due"]>;
  };
  /** DK-17b (ICE I41) — the PARK as the gate ANNOUNCES it (`frame.onParked`): resolves when the loop has parked (`at`, the
   * page's clock), at once when it already is (`already` — the announcement is not replayed on subscribe), or not parked
   * after `timeoutMs`. What the smokes' waits for a park ask — never a poll of `rest().parked`. */
  whenParked(
    timeoutMs: number,
  ): Promise<{ readonly parked: boolean; readonly already: boolean; readonly at: number }>;
  pick(point: { readonly x: number; readonly y: number }): {
    readonly entity: number;
    readonly type: string;
    readonly canvas: number;
    readonly part: string;
  } | null;
  capture(opts?: CaptureOptions): Promise<ImageBitmap | undefined>;
  /** A capture read back as numbers (DESK_READY's pixel witness); null while the desk has none. */
  sample(opts?: CaptureOptions): Promise<DeskSample | null>;
  theme(): ThemeName;
  census(): Record<string, number>;
  /** Each object of a type with its props as this desktop reads them, the board's own, and its rect (`deskObjects`) —
   * what a kind's own write landed. */
  objects(type: string): readonly DeskObjectRow[];
  /**
   * PT-1 — the CAMERA as the engine holds it (core's `Camera`): the view's top-left in world units and its zoom — a desk point
   * on screen is `(world − at) · zoom` (kernel `worldToScreen`). A read: a smoke that lays an object on clear ground finds the
   * ground in world units (each object's rect) and pans the view to it.
   */
  camera(): { readonly x: number; readonly y: number; readonly zoom: number };
  /**
   * PT-2 — a SMOKE's write, the door's one: `patch` merged into the object's props in ONE transaction (one undo step; ICE's
   * `setWidgetProps` — validated against the type's schema first), as the object's own UI writes them — the pane's address field
   * is PT-3's — so a smoke can point a pane at its fixture page. False on a board this window may not write or an object gone.
   * WO mend C (2026-11-30): written WHERE EACH PROP LIVES, as the host's own writers write (the applier's act). What
   * travels goes to the board as before. What stays of a where-made kind goes to this desktop's store (`homes.keep`),
   * never the board, where the homes would put it back to its default. False, and nothing written, where a staying prop
   * is asked of an object that does not live on this desktop, or one its kind's schema refuses. It is a PROP write: a
   * pane whose page is already live does not follow a new address (the kind follows none since WO-5); the address act
   * is the kind's own (`local(type).navigate`).
   */
  writeProps(entity: number, patch: Readonly<Record<string, unknown>>): boolean;
  /**
   * PT-2 — the mount's LIVE pages as its service counts them (surfaces/live/desk-live.ts): its totals (faces opened, frames
   * presented and dropped, demands, writers made) and each open face's row — its key (the object's durable key), the kind's
   * last ask, the demand the pool last wrote for its page, its state and words, its arrivals, presents and texture. Null where
   * no live service is lent. A read: the live-pane smoke's witness.
   */
  live(): { readonly stats: DeskLiveStats; readonly faces: readonly DeskLiveFaceRow[] } | null;
  /**
   * PT-S3 (D5) — this Mac's Simulator devices as the mount's service has read them for a phone's attach
   * (surfaces/live/simulator-devices.ts): the looks it took, the lists it read and those that failed, and how many rows the
   * last read held — null: none read yet, so `attachable` answers nothing. COUNTS, never a row. Null where no device list is
   * lent. A read: the phone smoke's wait for a warm list before it presses Attach.
   */
  simulatorDevices(): DeskSimulatorDevicesStats | null;
  /**
   * PT-5b — the TEST door on the live pages' cap (ruling 3: six pages alive at most): read it, or set it — the plan is
   * made again (lowered: pages are put to rest, the unseen first; raised: waiting pages come alive). Null where no live
   * service is lent.
   */
  liveCap(next?: number): number | null;
  /**
   * PT-5b — the TEST door on the grace a page nobody holds is kept for (the window's pool's own: 60 s — a deleted pane's
   * page, and its still, go when it lapses): a shorter one from now on, or — null — the pool's own again. Answers the
   * grace in force.
   */
  liveGrace(ms?: number | null): number;
  /** PT-5b — whatever the live service has in flight (a still being taken, kept or laid; a page being put to rest) is done. */
  liveSettled(): Promise<void>;
  /**
   * PT-5b — a pane's LAST STILL as this device's shelf keeps it, by the object's durable key: the address it is a
   * photograph of, its page's logical size, its own size, its type and how many bytes, when it was taken and when the
   * shelf last wrote it. NEVER its pixels — a page's pixels may be private: a still is said to no log, no diagnostic and
   * no door. Null: none kept (or no document). And what the shelf keeps of page stills in all.
   */
  pageStill(key: string): Promise<{
    readonly address: string;
    readonly logical: readonly [number, number];
    readonly size: readonly [number, number];
    readonly type: string;
    readonly bytes: number;
    readonly takenAt: number;
    readonly keptAt: number | null;
  } | null>;
  pageStills(): Promise<{ readonly bytes: number; readonly stills: number }>;
  /**
   * PT-5b (ruling 4) — the desk's RASTER BUDGET as its ledger counts it (ICE's `memory()`): the cap, what is charged, the
   * evictions so far, and by OWNER — a kind's name — its bytes and its rows. A live pane's face is a row of it under its
   * kind's name (`live <key>`), a failed pane's notice another. Null on a handle with no ledger (a test's).
   */
  budget(): {
    readonly cap: number;
    readonly used: number;
    readonly entries: number;
    readonly evictions: number;
    readonly byOwner: Readonly<
      Record<string, { readonly bytes: number; readonly entries: number }>
    >;
  } | null;
  /**
   * PT-1 — a kind's DESK STATE on this desk (`handle.local(name)` — what its `ObjectKind.local` made), or undefined: no such
   * kind, or none kept. A read: a smoke asks a kind's own witness of it (the browser pane's `said(e)` — what its head says).
   */
  local(name: string): unknown;
  /** The board's persistence as its status row reads it — `live` with the last acknowledged save's time once a save lands. */
  board(): { readonly state: BoardPersistenceState; readonly lastSavedAt: number | null };
  /** What the desk was fed, by the routes the packaged CSP admits (ruling 8): the plates set, each
   * face loaded through `FontFace(url)`. */
  assets(): Promise<{
    readonly plates: boolean;
    readonly faces: Readonly<Record<string, boolean>>;
  }>;
  /** The wind's policy: read, or set (a freeze witness makes the desk busy before covering it). */
  ambient(mode?: AmbientMode): AmbientMode;
  memory(): GpuMemory | null;
  /** DK-9, DK-11 — what the selection bar prints for an object of `type`: its human name, and why the desk
   * draws it as missing ("plugin off", "plugin gone", "can't draw here", "reload to draw it", "can't draw"), the
   * label "Clock · plugin off". */
  words(type: string): ObjectWords;
  /** DK-11 — every notice the status line has said this session, in order (each said ONCE). */
  notices(): readonly SaidNotice[];
  /** DK-11 — the selection bar's counters: the anchor's publishes it heard, its placements (imperative writes) and
   * its view's renders — renderer-wide (a row reads its deltas: placements ≤ publishes, never a render per frame). */
  bar(): BarStats;
  /** DK-12 — the object IN HAND and where the desk drew it this frame: the held pose seam's frame (core's
   * `HeldScreenFrame` — the shown extent's centre and half extents, CSS px, its scale, whether the pickup settled), the
   * reading fit's witness; null with nothing held. A read. */
  held(): { readonly entity: number; readonly frame: HeldFrame | null } | null;
  /** HN-D3 — the last Copy as it went (`copy/copy-record.ts`): where it was pressed, the objects and the words the
   * system clipboard was given, the box the card flew from, the capture's rect and the still's size, the still asked
   * without the selection's marks and the selection observed standing (ICE I40, DK-17b), the card dealt — its id, kind
   * and title — or why none was, and each step's time; null before any. A read. */
  copied(): CopyRecord | null;
  /** DK-15 — the covers this renderer has stood, oldest first (the last 8; `cover-still.ts`): each step in the order taken —
   * capture, blur, swap, hide, freeze, park; a re-capture's thaw and one frame; the lowering's thaw, show, drop — with its
   * time, the still's size and px per CSS px, the blur's px, the face (a still or the mat's ground) and what was said. A read. */
  covers(): readonly CoverRecord[];
  /** DK-15 — what the cover's OWN capture answers: "nothing" stands in for a lost device (the fallback's row); "desk" the
   * desk's. Read, or set — a witness's switch, like `ambient`. */
  coverCaptures(answer?: "desk" | "nothing"): "desk" | "nothing";
  /** DK-16 — the peers on the mat: whether the layer was mounted with ICE's remote cursors (`handle.cursors` — false: none
   * of ICE's are drawn), the peers as this window last placed them (each one's cursor — x/y, away, canvas — its verdict
   * and box; the layer's verdict; the canvas and camera they were placed by; the reflector's flushes, the element writes,
   * the idle timers fired), how often the layer has rendered (never per frame), and — DK-17b, ICE's I42 — what this
   * window says of its own pointer: the host's away reason and the cursor as its presence last wrote it. A read. */
  peers(): {
    readonly cursors: boolean;
    readonly record: PeersRecord | null;
    readonly renders: number;
    readonly said: PresenceSaid | null;
  };
  /** Item 550 (2026-11-18) — at work on the mat, a read: the layer's record as it last presented (its form, the pass's
   * or the DOM's, and why; the pass's door's word; its verdict; the objects it keeps and those on screen; its frames,
   * steps and touches; the DOM form's next wake; its element writes and renders), the pass's draws window-wide (none at
   * rest or under a cover), the frames a spark's live star was drawn on its stage (none 8 s after the last touch), the
   * view's renders (never per frame), the live-star stages' WebGL2 contexts, and the applier's writes a smoke's fixture
   * held back. GP-6e (2026-12-04): the marks hold no context of their own — they are drawn in the desk's frame — so the
   * overlay's context count retired. */
  atWork(): {
    readonly record: AtWorkLayerRecord | null;
    readonly draws: number;
    readonly stageFrames: number;
    readonly renders: number;
    readonly stageContexts: number;
    /** the applier's writes held back from the at-work store while a smoke's fixture stood (`atWorkFixture`),
     * window-wide: none in the packaged app */
    readonly held: number;
  };
  /** DK-16 — the smokes' presence relay, installed only on a page loaded with `?presenceRelay=1` (two windows of one shell
   * share no presence room — fieldd's rooms are other desktops' — so the smoke plays the mesh): the presence payloads this
   * window sent since the last ask (base64), and payloads handed in as its lane hands a room's (each through
   * `presence().wire.apply`). */
  presenceTap?(): readonly string[];
  presenceApply?(payloads: readonly string[]): number;
  /** DK-17b (ICE I45) — the point this window's presence FIRST sent out: its `PresenceCursor` x/y as the first outbound
   * payload that carried one left, or null before — installed with the relay. Since desk.7 a spawned pointer's first
   * world point is its own, so a peer's first cursor is never the origin a frame-late world point left behind. */
  presenceFirst?(): { readonly x: number; readonly y: number } | null;
  /** Item 550 (2026-11-18) — the smokes' at-work fixture, installed only on a page loaded with `?atWorkFixture=1`
   * (no agent feeds a smoke's applier): the objects agents are at work on, each by its durable key with its rows as
   * the presence feed spells them, published for the board this mount shows as the applier publishes a feed's
   * (null clears it, as a feed that ends). While a fixture stands the store takes no write of the applier's own
   * (each one held back and counted in `atWork().held`), so a row is never judged on a board the applier
   * replaced. `sparks` lends a fixture's spark its face seed and its status (one of the kit's), as Chat's list
   * would hold them, since a smoke's window reads no spark of its own. Answers whether the board took it. */
  atWorkFixture?(
    objects: readonly { readonly key: string; readonly agents: readonly unknown[] }[] | null,
    sparks?: Readonly<Record<string, { readonly seed: number; readonly status: string }>>,
  ): boolean;
  /**
   * PT-5b (ruling 6) — the smokes' DOCUMENT relay, installed only on a page loaded with `?docRelay=1` (two windows of one
   * shell hold no board together — fieldd's rooms are other desktops' — so the smoke plays the mesh, as it does for
   * presence): the document WHOLE (`docSnapshot` — what a peer joining takes; null with none open), the LOCAL commits
   * since the last ask (`docTap` — strata's outbound: a local commit each, so nothing applied is ever handed back), and
   * updates handed in as the lane hands a peer's (`docApply` → `session.applyRemote`; answers how many it took). Base64.
   */
  docSnapshot?(): string | null;
  docTap?(): readonly string[];
  docApply?(payloads: readonly string[]): number;
  /** DK-16 — the smokes' GPU faults, installed only on a page loaded with `?deskFaults=1`, on the layer's OWN device:
   * "lose" destroys it, as a GPU reset loses it — the desk goes `failed` ("the device was lost: …") and the stage's card
   * offers its Reload; "error" raises one uncaptured validation error — the desk goes `degraded` and draws on, the status
   * line holding ICE's message and a Reload. Answers whether a device was there to fault. */
  gpuFault?(kind: "lose" | "error"): boolean;
  /** DK-11 — the selection's anchor as the desk last published it (`handle.selection.anchor()`) — what the bar is
   * placed from; null on a handle without the door. A read. */
  anchor(): SelectionAnchor | null;
  /** DK-13 — the pegboard: the tray's anchor as the desk last published it (`handle.tray.anchor()` — the drawer as
   * drawn, its header band, the hand, the categories), the board's scroll and its foot, the specimens as the desk DREW them in its
   * last frame (ICE's own witness — each one's object on screen), and the pegboard chrome's counters; null on a handle
   * without the door. A read. */
  pegboard(): {
    readonly anchor: TrayAnchor;
    readonly scroll: number;
    /** the board's foot inset as the desk drew it (I21 — the layer's `tray.foot`) */
    readonly foot: number | null;
    /** the types core's tray lay HANGS now (the shown category's), in sibling order — since desk.5 (ICE I38) only the
     * kinds the desk was mounted with: a kind it cannot draw is never laid */
    readonly laid: readonly string[];
    readonly specimens: readonly {
      readonly type: string;
      readonly label: string;
      readonly object: {
        readonly x0: number;
        readonly y0: number;
        readonly x1: number;
        readonly y1: number;
      };
    }[];
    readonly stats: BoardStats;
  } | null;
}

/** Where the desk drew a held frame (core's `HeldScreenFrame`, CSS px of the view). */
export interface HeldFrame {
  readonly cx: number;
  readonly cy: number;
  readonly hx: number;
  readonly hy: number;
  readonly s: number;
  readonly settled: boolean;
}

/** The object IN HAND and where the desk drew it this frame — the held pose seam's frame (DK-12) — or null with
 * nothing held. A read. */
export function heldNow(
  engine: CanvasEngine,
): { readonly entity: number; readonly frame: HeldFrame | null } | null {
  const entity = heldEntity(engine.world);
  if (entity === undefined) return null;
  const frame = engine.stack.heldPose.current?.frame(entity);
  return {
    entity: entity as number,
    frame:
      frame === undefined
        ? null
        : {
            cx: frame.cx,
            cy: frame.cy,
            hx: frame.hx,
            hy: frame.hy,
            s: frame.s,
            settled: frame.settled,
          },
  };
}

const pickOf = (
  hit: PickResult | null,
): { entity: number; type: string; canvas: number; part: string } | null =>
  hit === null
    ? null
    : {
        entity: hit.entity as number,
        type: hit.type,
        canvas: hit.canvas as number,
        part: hit.part,
      };

/** Install `window.__vfDesk` for one mount; the returned undo removes it if it is still this one's. */
export function installDeskDoor(desk: MountedDesk, platesSet: () => boolean): () => void {
  // GP-6e (2026-12-04): a smoke's page loaded with `?atWorkPass=0` witnesses the at-work marks' DOM form over a
  // drawing desk (no desk asked for the marks' pass)
  if (atWorkPassRefused()) declineAtWorkPass();
  const words = desk.words ?? plainWords;
  const { handle, engine } = desk;
  let ambient: AmbientMode = "idle";
  const door: VfDeskDoor = {
    generation: desk.generation,
    mount: desk.mount,
    mounts: desksMounted,
    status: () => handle.status(),
    perf: () => handle.perf(),
    submits: () => {
      const s = handle.submits();
      return s === undefined ? null : { total: s.total(), buffers: s.buffers() };
    },
    watchSubmits: () => {
      const device = desk.device?.() ?? null;
      if (device === null) return false;
      watchSubmits(device.queue);
      return true;
    },
    submitsSeen: () => {
      const device = desk.device?.() ?? null;
      return device === null ? null : (submitsSeenOn(device.queue) ?? null);
    },
    uploads: () => handle.submits()?.uploadsByLabel() ?? null,
    rest: () => {
      const stats = engine.frame.sleepStats();
      return {
        asleep: stats.asleep,
        parked: engine.frame.isParked(),
        sleeps: stats.sleeps,
        wakes: stats.wakes,
        timed: stats.timed,
        steps: stats.steps,
        due: handle.due(performance.now()),
      };
    },
    whenParked: (timeoutMs) =>
      new Promise((resolve) => {
        const frame = engine.frame;
        if (frame.isParked()) {
          resolve({ parked: true, already: true, at: performance.now() });
          return;
        }
        const off = frame.onParked((parked) => {
          if (!parked) return;
          off();
          clearTimeout(timer);
          resolve({ parked: true, already: false, at: performance.now() });
        });
        const timer = setTimeout(() => {
          off();
          resolve({ parked: false, already: false, at: performance.now() });
        }, timeoutMs);
      }),
    pick: (point) => pickOf(handle.pick(point)),
    capture: (opts) => handle.capture(opts),
    async sample(opts) {
      const still = await handle.capture(opts);
      if (still === undefined) return null;
      try {
        return await sampleBitmap(still);
      } finally {
        still.close();
      }
    },
    theme: () => desk.theme,
    census: () => deskCensus(engine),
    objects: (type) => deskObjects(engine, type),
    live: () =>
      desk.live === undefined ? null : { stats: desk.live.stats(), faces: desk.live.faces() },
    simulatorDevices: () => {
      if (desk.devices === undefined) return null;
      // the four counts by name — whatever else the service may count one day is not the door's
      const { looks, reads, failures, rows } = desk.devices.stats();
      return { looks, reads, failures, rows };
    },
    liveCap: (next) => desk.live?.cap(next) ?? null,
    liveGrace: (ms) => (ms === undefined ? surfaceGraceMs() : setSurfaceGraceForTest(ms)),
    liveSettled: async () => {
      await desk.live?.settled();
    },
    async pageStill(key) {
      if (desk.docId === undefined) return null;
      const kept = await pageStills().kept(desk.docId, key);
      if (kept === undefined) return null;
      return {
        address: kept.address,
        logical: kept.logical,
        size: kept.size,
        type: kept.type,
        bytes: kept.image.byteLength,
        takenAt: kept.takenAt,
        keptAt: (await pageStills().keptAt(desk.docId, key)) ?? null,
      };
    },
    pageStills: () => pageStills().usage(),
    budget: () => {
      const said = (handle as Partial<DeskLayerHandle>).memory?.();
      return said === undefined
        ? null
        : {
            cap: said.cap,
            used: said.used,
            entries: said.entries,
            evictions: said.evictions,
            byOwner: said.byOwner,
          };
    },
    writeProps: (entity, patch) => {
      const session = engine.docs.current();
      const e = entity as Entity;
      if (session === undefined || session.readOnly || !engine.world.isAlive(e)) return false;
      const type = engine.world.get(e, PrefabId)?.id;
      if (typeof type !== "string") return false;
      const { board, stays, bad } = splitForMaking(engine, type, patch);
      const key = session.store.keyOf(e) as string | undefined;
      const homes = homesFor(engine);
      const staying = Object.keys(stays).length > 0;
      if (bad.length > 0) return false;
      if (staying && (homes === null || key === undefined || homes.stateOf(key) !== "here"))
        return false;
      if (Object.keys(board).length > 0 || !staying)
        setWidgetProps(session.store, engine.world, e, board);
      if (staying && homes !== null && key !== undefined)
        void homes.keep(key, stays).catch((cause: unknown) =>
          getRendererLogger()
            .child({ component: "desk.door" })
            .warn(
              "renderer.desk.door_kept_refused",
              "What the door's write keeps here was not kept",
              {
                reason: cause instanceof Error ? cause.message : "unknown",
              },
            ),
        );
      return true;
    },
    camera: () => {
      const c = engine.world.getResource(Camera);
      return { x: c?.x ?? 0, y: c?.y ?? 0, zoom: c?.zoom ?? 1 };
    },
    local: (name) => (handle as Partial<DeskLayerHandle>).local?.(name),
    board: () => {
      const s = getBoardStatus();
      return { state: s.state, lastSavedAt: s.lastSavedAt ?? null };
    },
    async assets() {
      const text = deskText();
      const names = Object.keys(DESK_FACE_URLS);
      const loaded = await Promise.all(names.map((name) => text.load(name)));
      return {
        plates: platesSet(),
        faces: Object.fromEntries(names.map((name, i) => [name, loaded[i] === true])),
      };
    },
    ambient(mode) {
      if (mode !== undefined) {
        ambient = mode;
        handle.setAmbient(mode);
      }
      return ambient;
    },
    memory: () => handle.gpuMemory()?.read() ?? null,
    words,
    notices: statusLineSaid,
    bar: readBarStats,
    anchor: () => (handle as Partial<DeskLayerHandle>).selection?.anchor() ?? null,
    pegboard: () => {
      const tray = (handle as Partial<DeskLayerHandle>).tray;
      if (tray === undefined) return null;
      const state = tray.state();
      return {
        anchor: tray.anchor(),
        scroll: state.frame?.scroll ?? tray.scroll(),
        foot: state.frame?.foot ?? null,
        laid: (() => {
          const at = trayEntity(engine.world);
          return at === undefined
            ? []
            : specimensOf(engine.world, at).map((e) => String(engine.world.get(e, PrefabId)?.id));
        })(),
        specimens: state.specimens.map((s) => ({ type: s.type, label: s.label, object: s.object })),
        stats: readBoardStats(),
      };
    },
    held: () => heldNow(engine),
    copied: lastCopy,
    covers: coverRecords,
    coverCaptures,
    peers: () => ({
      cursors: (handle as Partial<DeskLayerHandle>).cursors !== false,
      record: peersRecord(),
      renders: peersRenders(),
      said: presenceSaid(engine),
    }),
    atWork: () => ({
      record: atWorkRecord(),
      draws: atWorkDraws(),
      stageFrames: atWorkStageFrames(),
      renders: atWorkRenders(),
      stageContexts: atWorkStageContexts(),
      held: atWorkHeld,
    }),
    ...(presenceRelayAsked() ? presenceRelay(engine) : {}),
    ...(docRelayAsked() ? docRelay(engine) : {}),
    ...(deskFaultsAsked() ? { gpuFault: (kind) => gpuFault(desk.device?.() ?? null, kind) } : {}),
    ...(atWorkFixtureAsked() ? { atWorkFixture: atWorkFixture(desk) } : {}),
  };
  const scope = globalThis as Record<string, unknown>;
  scope["__vfDesk"] = door;
  return () => {
    if (scope["__vfDesk"] === door) delete scope["__vfDesk"];
    // item 550 (2026-11-18): a smoke's at-work fixture holds the store no longer than the door that took it
    if (door.atWorkFixture !== undefined) letGoAtWorkStore();
  };
}

/** The smokes' URL door for the presence relay (`?presenceRelay=1`). */
export const PRESENCE_RELAY = "presenceRelay";

function presenceRelayAsked(): boolean {
  return (
    typeof location !== "undefined" &&
    new URLSearchParams(location.search).get(PRESENCE_RELAY) === "1"
  );
}

const toBase64 = (bytes: Uint8Array): string => {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
};

const fromBase64 = (text: string): Uint8Array =>
  Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

/** What this window says of its own pointer (ICE's presence, I42): the host's away reason (`presence().away()` — "cover"
 * while a view covers the canvas, `document-presence.ts`) and its `PresenceCursor` as the publish last wrote it — away
 * (the reason held, or the pointer out of the desk's host) and the canvas its x/y lie in — or null before the first. */
export interface PresenceSaid {
  readonly reason: string | null;
  readonly cursor: { readonly away: boolean; readonly canvas: string } | null;
}

function presenceSaid(engine: CanvasEngine): PresenceSaid | null {
  const session = engine.docs.presence();
  if (session === undefined) return null;
  const peer = session.localPeer;
  const cursor = engine.world.isAlive(peer) ? engine.world.get(peer, PresenceCursor) : undefined;
  return {
    reason: session.away(),
    cursor: cursor === undefined ? null : { away: cursor.away, canvas: cursor.canvas ?? "" },
  };
}

/** The relay's two doors over this engine's presence session — the session followed as it attaches and re-attaches. */
function presenceRelay(
  engine: CanvasEngine,
): Pick<VfDeskDoor, "presenceTap" | "presenceApply" | "presenceFirst"> {
  let tapped: ReturnType<CanvasEngine["docs"]["presence"]>;
  let off: (() => void) | null = null;
  const sent: string[] = [];
  let first: { readonly x: number; readonly y: number } | null = null;
  const follow = (): void => {
    const session = engine.docs.presence();
    if (session === tapped) return;
    off?.();
    tapped = session;
    off =
      session?.onOutbound((payload) => {
        sent.push(toBase64(payload));
        // the cursor the throttle just encoded: the first one that went out is the one a peer first draws (I45)
        if (first !== null) return;
        const peer = session.localPeer;
        const cursor = engine.world.isAlive(peer)
          ? engine.world.get(peer, PresenceCursor)
          : undefined;
        if (cursor !== undefined) first = { x: cursor.x, y: cursor.y };
      }) ?? null;
  };
  follow();
  return {
    presenceTap() {
      follow();
      return sent.splice(0, sent.length);
    },
    presenceApply(payloads) {
      follow();
      const session = engine.docs.presence();
      if (session === undefined) return 0;
      for (const payload of payloads) session.wire.apply(fromBase64(payload));
      return payloads.length;
    },
    presenceFirst() {
      follow();
      return first;
    },
  };
}

/** The smokes' URL door for the document relay (`?docRelay=1`). */
export const DOC_RELAY = "docRelay";

function docRelayAsked(): boolean {
  return (
    typeof location !== "undefined" && new URLSearchParams(location.search).get(DOC_RELAY) === "1"
  );
}

/** The relay's three doors over this engine's document — the session followed as it opens and re-opens. */
function docRelay(engine: CanvasEngine): Pick<VfDeskDoor, "docSnapshot" | "docTap" | "docApply"> {
  let tapped: ReturnType<CanvasEngine["docs"]["current"]>;
  let off: (() => void) | null = null;
  const sent: string[] = [];
  const follow = (): void => {
    const session = engine.docs.current();
    if (session === tapped) return;
    off?.();
    tapped = session;
    // strata's outbound: one payload a sealed LOCAL commit — an applied remote update fires nothing here
    off = session?.store.subscribeOutbound((payload) => sent.push(toBase64(payload))) ?? null;
  };
  follow();
  return {
    docSnapshot() {
      follow();
      const session = engine.docs.current();
      return session === undefined ? null : toBase64(session.exportSnapshot());
    },
    docTap() {
      follow();
      return sent.splice(0, sent.length);
    },
    docApply(payloads) {
      follow();
      const session = engine.docs.current();
      if (session === undefined) return 0;
      // WO mend A5 (2026-11-28, b): as the lane hands a peer's, through the host's one import door (home-guard.ts)
      for (const payload of payloads) importPeer(session, fromBase64(payload));
      return payloads.length;
    },
  };
}

/** One queue submit as {@link watchSubmits} keeps it: when (`performance.now()`) and its command buffers' labels. */
export interface SubmitSeen {
  readonly t: number;
  readonly labels: readonly string[];
}

/** How many submits {@link watchSubmits} keeps, the newest. */
export const SUBMITS_KEPT = 64;

const submitsSeenBy = new WeakMap<GPUQueue, SubmitSeen[]>();

/** Keep `queue`'s submits from now on (once per queue): each one's time and its buffers' labels, the newest
 * {@link SUBMITS_KEPT}. smoke:canvas's IDLE row reads them to say WHO submitted for a still page in hand — a count alone
 * could not (2026-10-26: "submitted 3 times" on two runs of the EL8 to ghosttea 0.13.5, never on two runs that kept
 * them). The queue's own submit still runs, after ICE's instrument, exactly as before. */
export function watchSubmits(queue: GPUQueue): void {
  if (submitsSeenBy.has(queue)) return;
  const seen: SubmitSeen[] = [];
  submitsSeenBy.set(queue, seen);
  const submit = queue.submit.bind(queue);
  queue.submit = (buffers: Iterable<GPUCommandBuffer>) => {
    const list = [...buffers];
    seen.push({ t: performance.now(), labels: list.map((b) => b.label) });
    if (seen.length > SUBMITS_KEPT) seen.splice(0, seen.length - SUBMITS_KEPT);
    submit(list);
  };
}

/** The submits {@link watchSubmits} kept on `queue`, oldest first; undefined when it was never watched. */
export const submitsSeenOn = (queue: GPUQueue): readonly SubmitSeen[] | undefined =>
  submitsSeenBy.get(queue);

/** The smokes' URL door for the GPU faults (`?deskFaults=1`). */
export const DESK_FAULTS = "deskFaults";

function deskFaultsAsked(): boolean {
  return (
    typeof location !== "undefined" && new URLSearchParams(location.search).get(DESK_FAULTS) === "1"
  );
}

/** Item 550 (2026-11-18): the smokes' URL door for the at-work fixture (`?atWorkFixture=1`). */
export const AT_WORK_FIXTURE = "atWorkFixture";

function atWorkFixtureAsked(): boolean {
  return (
    typeof location !== "undefined" &&
    new URLSearchParams(location.search).get(AT_WORK_FIXTURE) === "1"
  );
}

/** GP-6e (2026-12-04): the smokes' URL door for the at-work marks' DOM form (`?atWorkPass=0`): no desk of the window is
 * asked for the marks' pass, as a desk whose pass was refused. */
export const AT_WORK_PASS_SWITCH = "atWorkPass";

function atWorkPassRefused(): boolean {
  return (
    typeof location !== "undefined" &&
    new URLSearchParams(location.search).get(AT_WORK_PASS_SWITCH) === "0"
  );
}

/** A fixture object's address as the feed spells one (`vf:obj/` and eight lowercase letters or digits). */
const fixtureRef = (i: number): string => `vf:obj/fixt${String(i).padStart(4, "0")}`;

/** The window's at-work store's own writes (WO-4, 2026-11-27: another desktop's rows, `elsewhere`, among them). */
type AtWorkStoreWrites = Pick<AtWorkStore, "publish" | "clear" | "elsewhere">;

/** The store's own writes while a smoke's fixture holds it (null: none holds it), and the applier's writes held
 * back meanwhile, window-wide. */
let atWorkHold: AtWorkStoreWrites | null = null;
let atWorkHeld = 0;

/** Item 550 (2026-11-18): while a smoke's fixture stands, the window's at-work store takes the fixture's writes
 * alone. The applier's own (a feed's snapshot, its end or refusal, a reconnect's clear) are held back and counted,
 * so a row is never judged on a board the applier replaced mid-row. Only the fixture's door holds it, on a page
 * loaded with `?atWorkFixture=1`; it is let go when the fixture is cleared or the door goes. Returns the store's
 * own writes. */
function holdAtWorkStore(): AtWorkStoreWrites {
  if (atWorkHold !== null) return atWorkHold;
  const own: AtWorkStoreWrites = {
    publish: atWorkStore.publish,
    clear: atWorkStore.clear,
    elsewhere: atWorkStore.elsewhere,
  };
  const held = (): void => {
    atWorkHeld += 1;
  };
  atWorkStore.publish = held;
  atWorkStore.clear = held;
  atWorkStore.elsewhere = held;
  atWorkHold = own;
  return own;
}

/** The store's own writes given back: the applier's reach it again. */
function letGoAtWorkStore(): void {
  if (atWorkHold === null) return;
  atWorkStore.publish = atWorkHold.publish;
  atWorkStore.clear = atWorkHold.clear;
  atWorkStore.elsewhere = atWorkHold.elsewhere;
  atWorkHold = null;
}

/** A fixture's sparks as a smoke hands them — each one's face seed and its status, one of the kit's — or null
 * where one is not. */
function lentSparksOf(
  sparks: Readonly<Record<string, { readonly seed: number; readonly status: string }>>,
): ReadonlyMap<string, AtWorkLentSpark> | null {
  const lent = new Map<string, AtWorkLentSpark>();
  for (const [spark, { seed, status }] of Object.entries(sparks)) {
    const known = SPARK_STATUSES.find((one) => one.id === status)?.id;
    if (known === undefined || !Number.isFinite(seed)) return null;
    lent.set(spark, { seed, status: known });
  }
  return lent;
}

/** The smokes' at-work fixture over this mount's board: read as the feed's own snapshot is (contracts'
 * `ObjectsPresenceSnapshot`), then published into the window's at-work store as the applier publishes, the store
 * held against the applier's own writes while it stands; its sparks lent as Chat's list would hold them. */
function atWorkFixture(desk: MountedDesk): NonNullable<VfDeskDoor["atWorkFixture"]> {
  return (objects, sparks) => {
    const docId = desk.docId;
    if (docId === undefined) return false;
    if (objects === null) {
      lendAtWorkSparks(new Map());
      letGoAtWorkStore();
      atWorkStore.clear();
      return true;
    }
    const read = ObjectsPresenceSnapshot.safeParse({
      objects: objects.map((object, i) => ({
        ref: fixtureRef(i),
        docId,
        key: object.key,
        agents: object.agents,
      })),
    });
    const lent = lentSparksOf(sparks ?? {});
    if (!read.success || lent === null) return false;
    lendAtWorkSparks(lent);
    holdAtWorkStore().publish(docId, read.data);
    return true;
  };
}

/** Fault the layer's own device: lose it (destroyed, as a reset loses it), or raise ONE uncaptured validation error (a
 * buffer of no usage, made outside any error scope). Then ask its queue when its work is done: the browser hands a
 * device's errors back as it polls the device, and a desk asleep submits nothing to poll for — unasked, the fault is told
 * at the desk's next frame, whenever that is (a smoke's banner row once timed out at 10 s with the error logged after). */
export function gpuFault(device: GPUDevice | null, kind: "lose" | "error"): boolean {
  if (device === null) return false;
  if (kind === "lose") device.destroy();
  else device.createBuffer({ size: 4, usage: 0 });
  void device.queue.onSubmittedWorkDone().catch(() => undefined);
  return true;
}
