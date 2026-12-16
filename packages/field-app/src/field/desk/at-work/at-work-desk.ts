import {
  Active,
  Camera,
  type CanvasEngine,
  type Entity,
  heldEntity,
  makeDefaultMayDiverge,
  Position,
  PrefabId,
  Size,
  Viewport,
} from "@vibecook/ice";
import {
  type DeskLayerHandle,
  type HostPassDoor,
  type HostPassProgram,
  objectKindOf,
  rectFrame,
  rectOf,
} from "@vibecook/ice/desk";
import { currentDesk, type MountedDesk, subscribeDesk } from "../desk-door";
import { type AtWorkExtent, atWorkCarriedOf, atWorkHeldFrame, atWorkPoseOf } from "./at-work-hand";
import type {
  AtWorkLayer,
  AtWorkLink,
  AtWorkPlaced,
  AtWorkScene,
  AtWorkViewSize,
} from "./at-work-layer";
import { type AtWorkCamera, type ScreenFrame, screenFrameOf } from "./at-work-model";
import type { AtWorkPassSeams } from "./at-work-pass";
import { type AtWorkBoard, type AtWorkStore, atWorkStore } from "./at-work-store";

// THE AT-WORK MARKS ON THE MOUNTED DESK (item 550, 2026-11-18; GP-6e, 2026-12-04; DESIGN.md §8 "At work on the mat",
// "Where"). Two things: what placement reads of a desk, and the keeper that puts the marks on it.
//
// THE READS (`deskReadsOf`, `placeAtWork`). Per object: key → entity as the applier resolves it (`store.resolve`, alive,
// in the canvas shown); its type's kind (`objectKindOf(ce.catalog.widget(type))`); its frame `kind.frame(geometryOf(e))`
// when both exist, else `rectFrame(rectOf(pos, size))` (a missing kind: the marks go round its rect); then through the
// camera (`screenFrameOf`, ICE's `frameOnScreen`). The pass reads each frame from ICE's frame itself (`HostFrame.frameOf`
// through `HostFrame.view`) and these reads only for what the frame does not carry. The object IN HAND follows the
// hand's pose (`heldPose`, or the hand build's own frame while it flies home): its kind's silhouette carried by the
// pose, never the open extent the pose publishes (2026-11-24, `atWorkHeldFrame`); while anything is in hand every other
// object's marks fade with the out-of-focus desk, and the silhouette of the object the hand draws, marked or not,
// through the pickup and the put-back, is the scene's `hand`: it covers the marks behind it (DESIGN.md §8 When not).
//
// THE KEEPER (`createAtWorkDesk`). It follows the mounted desk (the desk door's publish) and the window's at-work store.
// At a desk's FIRST MARK — never at its mount — it asks the desk for the marks' pass (`handle.hostPass`, ICE petition
// I63) and hands the layer the door (`link`); a desk remounted is a new desk, asked again, the old door let go with it.
// While a mark stands on the board (or still leaves), it hooks the desk's own step for the DOM form (`afterStep`, after
// every reflector, so it reads this frame's geometry: no registration order to keep) and registers the DOM form's wake
// (`frame.wakeWhen`, the layer's `due`); with none, nothing of it is hooked or registered. A board's change is a touch
// of the layer: the pass's door wakes the desk, or the desk steps for the DOM form. The overlay's reflector, its
// placement in the desk's flush and its registration order retired with the overlay (GP-6e).

/** What placement reads of the desk, one door per fact, so a test stands one in. */
export interface AtWorkDeskReads {
  /** the object's entity: alive, and in the canvas shown (core's `Active`), else undefined */
  resolve(key: string): Entity | undefined;
  /** its silhouette as the desk drew it, world units: its kind's frame, else its rect; null without a rect */
  worldFrame(e: Entity): ScreenFrame | null;
  /** where the hand draws it while it is in hand, CSS px, or null */
  heldFrame(e: Entity, world: ScreenFrame): ScreenFrame | null;
  /** the person's hand is on it: in hand, or a gesture's divergence (a drag, a fly-back, a note being written) */
  handOn(e: Entity): boolean;
  /** the object in hand, if any (the fact: it goes the moment the put-down starts) */
  inHand(): Entity | undefined;
  /** the object the hand draws: in hand, or still flying home after the put-down (2026-11-24) */
  carried(): Entity | undefined;
  /** the desk's own fade of it (a delete's ghost), 0–1 */
  fade(e: Entity): number;
  camera(): AtWorkCamera;
  /** the desk's view, CSS px (its viewport) */
  view(): AtWorkViewSize;
}

/** Every key's placement this frame, in the order given (the board's, then the marks still leaving). PURE but for
 * `reads`. */
export function placeAtWork(keys: Iterable<string>, reads: AtWorkDeskReads): AtWorkPlaced[] {
  const camera = reads.camera();
  // the desk dims behind the fact; the hand's place and its cover follow the object it draws, home included
  const inHand = reads.inHand();
  const carried = reads.carried();
  const out: AtWorkPlaced[] = [];
  for (const key of keys) {
    const e = reads.resolve(key);
    if (e === undefined) continue;
    const frame = atWorkScreenFrame(e, reads, camera, carried);
    if (frame === null) continue;
    out.push({
      key,
      frame,
      heldByYou: reads.handOn(e),
      fade: Math.min(Math.max(reads.fade(e), 0), 1),
      dimmed: inHand !== undefined && e !== inHand,
      held: carried !== undefined && e === carried,
    });
  }
  return out;
}

/** Item 550 (2026-11-24): the silhouette of the object the hand draws on screen, marked or not — the cover of every
 * other object's marks through the pickup and the put-back (DESIGN.md §8 When not) — or null with nothing in hand or
 * flying home. PURE but for `reads`. */
export function atWorkHandFrame(reads: AtWorkDeskReads): ScreenFrame | null {
  const held = reads.carried();
  if (held === undefined) return null;
  return atWorkScreenFrame(held, reads, reads.camera(), held);
}

/** One object's silhouette on screen: at the hand's pose while it is in hand, else through the camera. PURE but for
 * `reads`. */
export function atWorkScreenFrame(
  e: Entity,
  reads: AtWorkDeskReads,
  camera: AtWorkCamera,
  held: Entity | undefined,
): ScreenFrame | null {
  const world = reads.worldFrame(e);
  if (world === null) return null;
  const pose = held !== undefined && e === held ? reads.heldFrame(e, world) : null;
  return pose ?? screenFrameOf(world, camera);
}

/** GP-6e (2026-12-04): one frame's scene over `reads` — every key of `board` and every mark still leaving (`drawing`),
 * placed, and the hand's silhouette: what the pass and the DOM form step. PURE but for `reads`. */
export function atWorkSceneOf(
  board: AtWorkBoard,
  drawing: Iterable<string>,
  reads: AtWorkDeskReads,
): AtWorkScene {
  const keys = new Set<string>(board.objects.keys());
  for (const key of drawing) keys.add(key);
  return {
    board,
    placed: placeAtWork(keys, reads),
    zoom: reads.camera().zoom,
    hand: atWorkHandFrame(reads),
  };
}

/** The part of ICE's `ObjectKind` placement reads: the silhouette its marks go round. */
export interface AtWorkFramedKind {
  frame?(geometry: never): ScreenFrame;
}

/** An object's silhouette in world units: `kind.frame` over the geometry the desk drew, when both exist, else the rect
 * square to the mat. So too where the kind cannot read that geometry (2026-12-16): an object drawn as the missing face, its
 * plugin off or its kind faulted, keeps ICE's record and not the kind's, while the catalog still has the kind. PURE but
 * for its arguments. */
export function atWorkWorldFrame(
  kind: AtWorkFramedKind | undefined,
  geometry: unknown,
  pos: { readonly x: number; readonly y: number } | undefined,
  size: { readonly w: number; readonly h: number } | undefined,
): ScreenFrame | null {
  if (kind?.frame !== undefined && geometry !== undefined) {
    try {
      return kind.frame(geometry as never);
    } catch {
      // a kind's strike is ICE's to tell; the missing face is the object's rect
    }
  }
  if (pos === undefined || size === undefined) return null;
  return rectFrame(rectOf(pos, size));
}

/** The desk's own reads for placement, over one mounted desk. */
export function deskReadsOf(desk: Pick<MountedDesk, "engine" | "handle">): AtWorkDeskReads {
  const ce: CanvasEngine = desk.engine;
  const { world } = ce;
  const handle = desk.handle as Partial<DeskLayerHandle>;
  const mayDiverge = divergeOf(ce);
  return {
    resolve(key) {
      const e = ce.docs.current()?.store.resolve(key as never) as Entity | undefined;
      return e !== undefined && world.isAlive(e) && world.hasTag(e, Active) ? e : undefined;
    },
    worldFrame(e) {
      const type = world.get(e, PrefabId)?.id;
      const kind = typeof type === "string" ? objectKindOf(ce.catalog.widget(type)) : undefined;
      return atWorkWorldFrame(
        kind,
        handle.geometryOf?.(e),
        world.get(e, Position),
        world.get(e, Size),
      );
    },
    heldFrame(e, w) {
      // the hand's pose is its OPEN EXTENT on screen; the marks go round the kind's silhouette, carried by that pose
      // (2026-11-24, DESIGN.md §8 Where): a pane's extent leaves out its border. While it flies home the pose seam
      // answers none, so the hand build's own frame is read, landing included
      const pose = atWorkPoseOf(e, handle.hand?.(), () => ce.stack.heldPose.current?.frame(e));
      if (pose === undefined) return null;
      const pos = world.get(e, Position);
      const size = world.get(e, Size);
      const rect = pos === undefined || size === undefined ? null : rectOf(pos, size);
      return atWorkHeldFrame(pose, w, rect, rect === null ? null : openExtentOf(ce, e, rect));
    },
    handOn: (e) => heldEntity(world) === e || mayDiverge(e),
    inHand: () => heldEntity(world),
    carried: () => atWorkCarriedOf(handle.hand?.(), heldEntity(world)),
    fade: (e) => handle.fluxOf?.(e)?.fade ?? 1,
    camera() {
      const c = world.getResource(Camera);
      return { x: c?.x ?? 0, y: c?.y ?? 0, zoom: c?.zoom ?? 1 };
    },
    view() {
      const v = world.getResource(Viewport);
      return { width: v?.w ?? 0, height: v?.h ?? 0 };
    },
  };
}

/** Item 550 (2026-11-24): an object's open extent as its kind declares it (ICE's `OpenBinding.extent`, over its rect and
 * its props read as ICE reads them: each of its widget type's groups), or null where it has none or the kind throws. */
function openExtentOf(
  ce: CanvasEngine,
  e: Entity,
  rect: ReturnType<typeof rectOf>,
): AtWorkExtent | null {
  const type = ce.world.get(e, PrefabId)?.id;
  if (typeof type !== "string") return null;
  const widget = ce.catalog.widget(type);
  const open = objectKindOf(widget)?.open;
  if (widget === undefined || open === undefined) return null;
  const props: Record<string, unknown> = {};
  for (const group of widget.groups) {
    const value = ce.world.get(e, group.component) as Record<string, unknown> | undefined;
    if (value !== undefined)
      for (const name of Object.keys(group.fields)) props[name] = value[name];
  }
  try {
    return open.extent({ rect, props });
  } catch {
    // a kind's strike is ICE's to tell; the marks keep the pose's own frame
    return null;
  }
}

/** One divergence check per engine (ICE's own, as the applier asks it). */
const diverges = new WeakMap<CanvasEngine, (e: Entity) => boolean>();
function divergeOf(ce: CanvasEngine): (e: Entity) => boolean {
  const known = diverges.get(ce);
  if (known !== undefined) return known;
  const made = makeDefaultMayDiverge(ce.world);
  diverges.set(ce, made);
  return made;
}

// ———————————————————————————————————————————————————————————————— the keeper

/** The desk as the keeper reads it: its engine, its handle (the pass's door), the board it shows. */
export type AtWorkMountedDesk = Pick<MountedDesk, "engine" | "handle" | "docId">;

export interface AtWorkDeskSeams {
  readonly layer: AtWorkLayer;
  readonly now: () => number;
  /** the marks' pass over its seams (`atWorkHostPass`; a test's stand-in) */
  readonly program: (seams: AtWorkPassSeams) => HostPassProgram;
  /** the boards (the window's at-work store; the catalog's fixture) */
  readonly store?: Pick<AtWorkStore, "current" | "subscribe">;
  /** the desk mounted now, and told when it changes (the desk door's; a test's, the catalog's) */
  readonly current?: () => AtWorkMountedDesk | null;
  readonly subscribe?: (fn: () => void) => () => void;
  /** the reads over a desk (the desk's own, a test's) */
  readonly readsOf?: (desk: AtWorkMountedDesk) => AtWorkDeskReads;
  /** the smokes' DOM row: no desk is asked for the pass (the layer's switch, which the mount reads) */
  readonly declined?: () => boolean;
  /** a task after this step (the step's hooks are mid-walk when the last mark leaves) */
  readonly later?: (fn: () => void) => void;
}

/** What the keeper did — a test's read. */
export interface AtWorkDeskRecord {
  /** the desks asked for the marks' pass */
  readonly asked: number;
  /** the DOM form's step hook and its wake stand on the desk mounted now */
  readonly hooked: boolean;
  /** the desk's steps the hook ran on */
  readonly steps: number;
}

export interface AtWorkDesk {
  /** Follow the mounted desk and the store. Returns the undo. */
  attach(): () => void;
  record(): AtWorkDeskRecord;
}

/** The DOM form's wake's name on the desk's frame control ("why is the loop awake?"). */
export const AT_WORK_WAKE = "vibefield.at-work";

export function createAtWorkDesk(seams: AtWorkDeskSeams): AtWorkDesk {
  const { layer } = seams;
  const store = seams.store ?? atWorkStore;
  const current = seams.current ?? currentDesk;
  const subscribe = seams.subscribe ?? subscribeDesk;
  const readsOf = seams.readsOf ?? deskReadsOf;
  const declined = seams.declined ?? (() => false);
  const later = seams.later ?? ((fn: () => void) => queueMicrotask(fn));
  let on: AtWorkMountedDesk | null = null;
  let reads: AtWorkDeskReads | null = null;
  let door: HostPassDoor | null = null;
  let linked: AtWorkLink | null = null;
  let unhook: (() => void) | null = null;
  let board: AtWorkBoard | null = null;
  const counts = { asked: 0, steps: 0 };

  const boardOf = (desk: AtWorkMountedDesk): AtWorkBoard | null =>
    desk.docId === undefined ? null : store.current(desk.docId);

  /** The pass's seams over `desk`: the board it shows, its reads, and the layer's tokens, atlas, sparks, memory,
   * verdict and DOM. */
  const passSeams = (desk: AtWorkMountedDesk, docId: string): AtWorkPassSeams => ({
    board: () => store.current(docId),
    reads: readsOf(desk),
    inks: () => layer.inks(),
    colours: () => layer.colours(),
    atlas: layer.atlas(),
    sparkSeed: (spark) => layer.seedOf(spark),
    sparkStatus: (spark) => layer.statusOf(spark),
    reducedMotion: () => layer.reduced(),
    memory: layer.memory,
    hidden: () => layer.verdict() !== null,
    present: (frame) => layer.present(frame),
  });

  /** The DOM form's step, on the desk's own step: placed from the desk's reads, stepped still. */
  const stepDom = (desk: AtWorkMountedDesk): void => {
    const shown = boardOf(desk);
    if (shown === null) return;
    counts.steps += 1;
    if (layer.verdict() === null && layer.form() === "dom") {
      reads ??= readsOf(desk);
      layer.stepDom(atWorkSceneOf(shown, layer.drawing(), reads), reads.view(), seams.now());
    }
    // the last mark has left: let go after this step, never inside the step's own walk of its hooks
    if (shown.objects.size === 0 && !layer.busy()) later(sync);
  };

  const hook = (desk: AtWorkMountedDesk): void => {
    const engine = desk.engine.engine;
    const offStep = engine.afterStep(() => stepDom(desk));
    const offWake = engine.frame.wakeWhen(AT_WORK_WAKE, () => layer.due());
    unhook = () => {
      offStep();
      offWake();
    };
  };

  /** Let go of the desk followed: its door and its hooks. */
  const leave = (): void => {
    unhook?.();
    unhook = null;
    door?.remove();
    door = null;
    linked = null;
    reads = null;
    layer.link(null);
  };

  /** Follow the desk mounted now: asked for the pass at its first mark, hooked while a mark stands. */
  const sync = (): void => {
    const desk = current();
    if (desk !== on) {
      const had = on !== null;
      leave();
      on = desk;
      // the desk went: what the layer drew goes with it, at once
      if (desk === null && (had || layer.busy())) layer.drop();
    }
    if (desk === null) return;
    const shown = boardOf(desk);
    const docId = desk.docId;
    if (shown === null || docId === undefined || (shown.objects.size === 0 && !layer.busy())) {
      unhook?.();
      unhook = null;
      return;
    }
    if (unhook === null) hook(desk);
    if (door === null && !declined()) {
      // the first mark asks for the pass: never a desk's mount, never a read of the door
      door = desk.handle.hostPass(seams.program(passSeams(desk, docId)));
      counts.asked += 1;
    }
    if (linked === null || linked.door !== door) {
      linked = { door, wake: () => desk.engine.engine.frame.wake(AT_WORK_WAKE) };
      layer.link(linked);
    }
  };

  /** A board moved: followed (or let go), and the marks woken for it when it is the board this desk shows. */
  const onBoard = (): void => {
    sync();
    const shown = on === null ? null : boardOf(on);
    if (shown === board) return;
    board = shown;
    layer.touch();
  };

  return {
    attach() {
      // every publish: a remount is a new desk, asked again at its first mark
      const offDesk = subscribe(sync);
      const offStore = store.subscribe(onBoard);
      sync();
      board = on === null ? null : boardOf(on);
      layer.touch();
      return () => {
        offDesk();
        offStore();
        leave();
        on = null;
      };
    },
    record: () => ({ asked: counts.asked, hooked: unhook !== null, steps: counts.steps }),
  };
}
