import { createContext, useContext } from "react";
import type { SparkRgb } from "../engine";
import type { SparkMood } from "../statuses";
import { type StillFace, stillKey } from "../stills";
import {
  readFromWorker,
  STAGE_MAX,
  type StageFace,
  type StageFromWorker,
  type StageToWorker,
  stageRatio,
  transfersOf,
} from "./stage-protocol";

// GP-5b (2026-12-03) — THE PAGE'S SIDE OF THE FACES' WORKER (DESIGN.md §2.10). One client a window, made when the
// first face asks for it (never at import: the kit stays pure, docs/UI_SYSTEM.md), and through it ONE worker, made on
// the first face that needs one. A live face hands it its canvas (`mountFace`) and says what changes; a still is asked
// for (`still`) and comes back as a picture, an object URL, kept by the key it always had (`stillKey`), the last 256,
// a URL revoked when its picture leaves. Stills asked for in one task go to the worker in one message.
//
// Never a blank, in this order: WebGPU in the worker draws the star; where there is no WebGPU, no canvas that can be
// handed to a worker, or the worker or its pipeline refused, the client says `flat` and the faces are the flat star,
// said once in the log. A lost device counts a new GENERATION: the faces mount again (a fresh canvas each, for a
// canvas handed over is never handed again) on a new worker and device, and every still not yet answered is asked of
// it. A second loss within ten seconds: flat until the window reloads, said once.
//
// What it reaches of the window (the worker's maker, the clock, the pixel ratio, the preference, the object URLs) is
// its `SparkStageEnv`, so a test hands it a fake worker.

/** waiting: no worker yet, or it is starting; ready: the faces draw; flat: they are the flat star. */
export type SparkStagePhase = "waiting" | "ready" | "flat";

export interface SparkStageState {
  readonly phase: SparkStagePhase;
  /** counts the lost devices: a face mounts again, on a fresh canvas, at each */
  readonly generation: number;
}

/** A live face, mounted. Every word after `leave`, or after its device was lost, is nothing. */
export interface LiveFaceHandle {
  /** a new status: the face moves to it by the engine's springs */
  feel(status: SparkMood): void;
  /** the ground behind a framed face, as its own render just read it */
  ground(cut: SparkRgb): void;
  /** its box, CSS px */
  size(size: number): void;
  /** its canvas is on screen, or not */
  show(): void;
  hide(): void;
  leave(): void;
}

export interface SparkStageClient {
  state(): SparkStageState;
  subscribe(listener: () => void): () => void;
  /** The face's canvas handed to the worker: its handle, or null where the faces are flat, 64 are live already or
   * the canvas cannot be handed over. The face is then a still. `drew` is called once, when the face's first frame is
   * on its canvas: until then the canvas holds nothing. */
  mountFace(
    canvas: Pick<HTMLCanvasElement, "transferControlToOffscreen">,
    face: StageFace,
    drew?: () => void,
  ): LiveFaceHandle | null;
  /** The face's still, an object URL; null where none can be made (the face is then the flat star). */
  still(face: StillFace): Promise<string | null>;
  /** The same still's PNG bytes, for a host that draws only a `data:` picture (`picture.ts`). */
  picture(face: StillFace): Promise<Blob | null>;
  /** The still already kept for the face, at once; undefined where there is none yet. */
  kept(face: StillFace): string | undefined;
}

/** The worker as the client uses it: a `Worker`, or a test's stand-in. */
export interface SparkStageWorker {
  postMessage(message: StageToWorker, transfer: Transferable[]): void;
  terminate(): void;
  onmessage: ((event: MessageEvent) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
}

/** A preference the client watches: the window's `(prefers-reduced-motion: reduce)` query. */
interface Preference {
  readonly matches: boolean;
  addEventListener(type: "change", listener: () => void): void;
}

export interface SparkStageEnv {
  /** whether this window can hand a canvas to a worker that draws with WebGPU */
  readonly supported: () => boolean;
  readonly worker: () => SparkStageWorker;
  readonly log: (event: string, message: string) => void;
  /** ms, for the ten seconds between two losses */
  readonly now: () => number;
  /** the pixel ratio a face is drawn at (`stageRatio`) */
  readonly ratio: () => number;
  /** calls `turned` each time the window's pixel ratio changes */
  readonly onRatio: (turned: () => void) => void;
  readonly reducedMotion: () => Preference | null;
  readonly pictures: { create(picture: Blob): string; revoke(url: string): void };
  /** runs `run` once the task that asked is done: the stills it asked for go together */
  readonly later: (run: () => void) => void;
}

/** The stills kept, by their key. */
const KEEP = 256;
/** Two losses closer than this: the faces are flat until the window reloads. */
const LOSSES_MS = 10_000;

/** A still kept: its PNG and the object URL the page shows it by. */
interface Kept {
  readonly url: string;
  readonly picture: Blob;
}

interface Asked {
  readonly face: StillFace;
  readonly ratio: number;
  readonly kept: Promise<Kept | null>;
  /** its URL, once: every face that asks for the same key waits on the same promise */
  readonly url: Promise<string | null>;
  readonly answer: (kept: Kept | null) => void;
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export function createSparkStageClient(env: SparkStageEnv): SparkStageClient {
  const listeners = new Set<() => void>();
  let snapshot: SparkStageState = { phase: "waiting", generation: 0 };
  let worker: SparkStageWorker | null = null;
  let watching = false;
  let lastLoss: number | null = null;
  let ids = 0;
  /** this generation's live faces, by id: their box, and who waits for their first frame */
  const live = new Map<number, { size: number; readonly drew: (() => void) | undefined }>();
  /** the stills by key, the oldest first */
  const pictures = new Map<string, Kept>();
  /** the stills asked for and not yet answered, by key */
  const asked = new Map<string, Asked>();
  /** a still sent to this generation's worker: its key, by id */
  const sent = new Map<number, string>();
  /** the keys to send once this task is done */
  let queued: string[] = [];
  let flushing = false;

  const set = (next: SparkStageState): void => {
    snapshot = next;
    for (const listener of listeners) listener();
  };
  const send = (message: StageToWorker): void => {
    worker?.postMessage(message, transfersOf(message));
  };

  function flat(why: string): void {
    if (snapshot.phase === "flat") return;
    worker?.terminate();
    worker = null;
    live.clear();
    sent.clear();
    queued = [];
    for (const still of asked.values()) still.answer(null);
    asked.clear();
    env.log("renderer.spark_face.flat", `Spark faces are drawn as the flat star: ${why}`);
    set({ ...snapshot, phase: "flat" });
  }

  function lost(why: string): void {
    worker?.terminate();
    worker = null;
    live.clear();
    sent.clear();
    const at = env.now();
    if (lastLoss !== null && at - lastLoss < LOSSES_MS) {
      flat(`the GPU device was lost twice within ten seconds (${why})`);
      return;
    }
    lastLoss = at;
    // every still not yet answered is asked of the next worker
    queued = [...asked.keys()];
    set({ phase: "waiting", generation: snapshot.generation + 1 });
    if (queued.length > 0) schedule();
  }

  function heard(message: StageFromWorker | null): void {
    switch (message?.type) {
      case "ready":
        set({ ...snapshot, phase: "ready" });
        return;
      case "refused":
        flat(message.why);
        return;
      case "lost":
        lost(message.why);
        return;
      case "drawn":
        live.get(message.id)?.drew?.();
        return;
      case "still":
        answered(message.id, message.picture);
        return;
    }
  }

  /** The window's one worker, made now if there is none: null where the faces are flat. */
  function started(): SparkStageWorker | null {
    if (worker || snapshot.phase === "flat") return worker;
    let made: SparkStageWorker;
    try {
      made = env.worker();
    } catch (error) {
      flat(`the faces' worker could not be made (${messageOf(error)})`);
      return null;
    }
    worker = made;
    made.onmessage = ({ data }) => {
      if (worker === made) heard(readFromWorker(data));
    };
    made.onerror = (event) => {
      if (worker === made) flat(`the faces' worker failed (${event.message || "it said nothing"})`);
    };
    const reduced = env.reducedMotion();
    send({ type: "reduced", reduced: reduced?.matches ?? false });
    if (!watching) {
      watching = true;
      reduced?.addEventListener("change", () =>
        send({ type: "reduced", reduced: reduced.matches }),
      );
      env.onRatio(() => {
        const ratio = env.ratio();
        for (const [id, face] of live) send({ type: "size", id, size: face.size, ratio });
      });
    }
    return made;
  }

  function keep(key: string, still: Kept): void {
    pictures.delete(key);
    pictures.set(key, still);
    for (const [oldest, gone] of pictures) {
      if (pictures.size <= KEEP) break;
      pictures.delete(oldest);
      env.pictures.revoke(gone.url);
    }
  }

  /** The still kept by `key`, now the newest kept. */
  function touch(key: string): Kept | undefined {
    const still = pictures.get(key);
    if (still !== undefined) keep(key, still);
    return still;
  }

  function answered(id: number, picture: Blob | null): void {
    const key = sent.get(id);
    if (key === undefined) return;
    sent.delete(id);
    const still = asked.get(key);
    if (!still) return;
    asked.delete(key);
    if (picture === null) {
      still.answer(null);
      return;
    }
    const kept: Kept = { url: env.pictures.create(picture), picture };
    keep(key, kept);
    still.answer(kept);
  }

  function schedule(): void {
    if (flushing) return;
    flushing = true;
    env.later(() => {
      flushing = false;
      const keys = queued;
      queued = [];
      if (keys.length === 0 || !started()) return;
      const stills = keys.flatMap((key) => {
        const still = asked.get(key);
        if (!still) return [];
        ids += 1;
        sent.set(ids, key);
        return [{ id: ids, face: still.face, ratio: still.ratio }];
      });
      if (stills.length > 0) send({ type: "stills", stills });
    });
  }

  /** The face's still: kept, waiting, or asked for now and sent with the rest of this task's. */
  function ask(face: StillFace): Pick<Asked, "kept" | "url"> {
    const ratio = env.ratio();
    const key = stillKey(face, ratio);
    const kept = touch(key);
    if (kept !== undefined) return { kept: Promise.resolve(kept), url: Promise.resolve(kept.url) };
    if (snapshot.phase === "flat")
      return { kept: Promise.resolve(null), url: Promise.resolve(null) };
    const waiting = asked.get(key);
    if (waiting) return waiting;
    let answer: (kept: Kept | null) => void = () => {};
    const promise = new Promise<Kept | null>((resolve) => {
      answer = resolve;
    });
    const still: Asked = {
      face,
      ratio,
      kept: promise,
      url: promise.then((made) => made?.url ?? null),
      answer,
    };
    asked.set(key, still);
    queued.push(key);
    schedule();
    return still;
  }

  if (!env.supported()) flat("this window cannot hand a canvas to a worker that draws with WebGPU");

  return {
    state: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    mountFace(canvas, face, drew) {
      if (snapshot.phase === "flat" || live.size >= STAGE_MAX) return null;
      const made = started();
      if (!made) return null;
      let offscreen: OffscreenCanvas;
      try {
        offscreen = canvas.transferControlToOffscreen();
      } catch {
        // a canvas already handed over: the face is a still
        return null;
      }
      ids += 1;
      const id = ids;
      const entry = { size: face.size, drew };
      live.set(id, entry);
      send({ type: "mount", id, canvas: offscreen, face, ratio: env.ratio() });
      const ours = (): boolean => worker === made && live.get(id) === entry;
      const say = (message: StageToWorker): void => {
        if (ours()) send(message);
      };
      return {
        feel: (status) => say({ type: "feel", id, status }),
        ground: (cut) => say({ type: "ground", id, cut }),
        size(size) {
          if (!ours()) return;
          entry.size = size;
          send({ type: "size", id, size, ratio: env.ratio() });
        },
        show: () => say({ type: "show", id }),
        hide: () => say({ type: "hide", id }),
        leave() {
          if (!ours()) return;
          live.delete(id);
          send({ type: "unmount", id });
        },
      };
    },

    still: (face) => ask(face).url,
    picture: (face) => ask(face).kept.then((kept) => kept?.picture ?? null),
    kept: (face) => touch(stillKey(face, env.ratio()))?.url,
  };
}

// ---------------------------------------------------------------- the window's one client

/** Where the faces say, once, why they are the flat star (no WebGPU; the worker or its pipeline refused; the device
 * lost twice within ten seconds): the host's log, set once (`setSparkFaceLog`). */
export type SparkFaceLog = (event: string, message: string) => void;

let faceLog: SparkFaceLog | null = null;

/** The host's log for the faces (its renderer's logger); until it is set, nothing is said. */
export function setSparkFaceLog(log: SparkFaceLog | null): void {
  faceLog = log;
}

/** Calls `turned` each time the window's pixel ratio moves off the one it was read at. */
function watchRatio(turned: () => void): void {
  if (typeof matchMedia !== "function") return;
  const arm = (): void => {
    const query = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    query.addEventListener(
      "change",
      () => {
        arm();
        turned();
      },
      { once: true },
    );
  };
  arm();
}

/** What the window's one client reaches of the window. The parity check's worker run takes it whole but for the
 * worker's maker, which a bundle of its own cannot name by `import.meta.url`. */
export function sparkStageWindowEnv(): SparkStageEnv {
  return {
    supported: () =>
      typeof navigator === "object" &&
      "gpu" in navigator &&
      typeof Worker === "function" &&
      typeof OffscreenCanvas === "function" &&
      typeof HTMLCanvasElement === "function" &&
      "transferControlToOffscreen" in HTMLCanvasElement.prototype,
    worker: () => new Worker(new URL("./stage-worker.ts", import.meta.url), { type: "module" }),
    log: (event, message) => faceLog?.(event, message),
    now: () => performance.now(),
    ratio: () => stageRatio(window.devicePixelRatio),
    onRatio: watchRatio,
    reducedMotion: () =>
      typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null,
    pictures: {
      create: (picture) => URL.createObjectURL(picture),
      revoke: (url) => URL.revokeObjectURL(url),
    },
    later: (run) => queueMicrotask(run),
  };
}

let windowClient: SparkStageClient | undefined;

/** The window's one client, made the first time a face asks. */
export function sparkStageClient(): SparkStageClient {
  windowClient ??= createSparkStageClient(sparkStageWindowEnv());
  return windowClient;
}

const ClientContext = createContext<SparkStageClient | null>(null);

/** A client for the faces inside, in place of the window's: a test's or a catalog fixture's. The product never sets
 * it. */
export const SparkStageClientProvider = ClientContext.Provider;

/** The client a face draws through: its provider's, else the window's one. */
export function useSparkStageClient(): SparkStageClient {
  return useContext(ClientContext) ?? sparkStageClient();
}
