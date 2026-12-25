// @vitest-environment node

import { describe, expect, it } from "vitest";
import {
  createSparkStageClient,
  type SparkStageEnv,
  type SparkStageWorker,
} from "../../design-kit/src/spark-face/gpu/stage-client";
import type {
  StageFace,
  StageFromWorker,
  StageToWorker,
} from "../../design-kit/src/spark-face/gpu/stage-protocol";
import type { StillFace } from "../../design-kit/src/spark-face/stills";

// GP-5b (2026-12-03) — the page's side of the faces' worker (DESIGN.md §2.10), over a stand-in worker: one worker a
// window however many faces, made on the first face that needs it; a face's canvas handed over and its words passed
// on; at most 64 live; stills asked in one task sent in one message, kept by their key, a kept one answered without
// the worker and the oldest revoked past 256; never a blank (refused → flat), and a lost device a new generation on a
// new worker, twice in ten seconds flat. The log has one line, once: why the faces are flat.

class FakeWorker implements SparkStageWorker {
  readonly sent: { message: StageToWorker; transfer: Transferable[] }[] = [];
  terminated = false;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  postMessage(message: StageToWorker, transfer: Transferable[]): void {
    this.sent.push({ message, transfer });
  }
  terminate(): void {
    this.terminated = true;
  }
  /** what the worker says */
  say(message: StageFromWorker): void {
    this.onmessage?.({ data: message } as MessageEvent);
  }
  types(): string[] {
    return this.sent.map(({ message }) => message.type);
  }
}

function client(overrides: Partial<SparkStageEnv> = {}) {
  const workers: FakeWorker[] = [];
  const logs: string[] = [];
  const later: (() => void)[] = [];
  const reduced = { matches: false, listeners: [] as (() => void)[] };
  const turns: (() => void)[] = [];
  const revoked: string[] = [];
  let clock = 0;
  let ratio = 2;
  let made = 0;
  const env: SparkStageEnv = {
    supported: () => true,
    worker: () => {
      const worker = new FakeWorker();
      workers.push(worker);
      return worker;
    },
    log: (event) => logs.push(event),
    now: () => clock,
    ratio: () => ratio,
    onRatio: (turned) => turns.push(turned),
    reducedMotion: () => ({
      get matches() {
        return reduced.matches;
      },
      addEventListener: (_type: "change", listener: () => void) => reduced.listeners.push(listener),
    }),
    pictures: {
      create: () => {
        made += 1;
        return `blob:still-${made}`;
      },
      revoke: (url) => revoked.push(url),
    },
    later: (run) => later.push(run),
    ...overrides,
  };
  return {
    stage: createSparkStageClient(env),
    workers,
    logs,
    revoked,
    /** the task that asked is done */
    flush: () => {
      for (const run of later.splice(0)) run();
    },
    tick: (ms: number) => {
      clock += ms;
    },
    reduce(matches: boolean) {
      reduced.matches = matches;
      for (const listener of reduced.listeners) listener();
    },
    turnRatio(next: number) {
      ratio = next;
      for (const turned of turns) turned();
    },
  };
}

let handed = 0;
/** A canvas that can be handed over once, as a page's. */
const canvas = () => {
  let gone = false;
  handed += 1;
  const offscreen = { handed } as unknown as OffscreenCanvas;
  return {
    offscreen,
    transferControlToOffscreen(): OffscreenCanvas {
      if (gone) throw new Error("InvalidStateError: the canvas was handed over");
      gone = true;
      return offscreen;
    },
  };
};
const FACE: StageFace = { seed: 7, status: "running", size: 40, framed: true, cut: [1, 1, 1] };
const still = (seed: number, fields: Partial<StillFace> = {}): StillFace => ({
  seed,
  status: "ready",
  size: 28,
  framed: true,
  cut: [1, 1, 1],
  ...fields,
});
const picture = () => new Blob(["png"]);

describe("the faces' client (GP-5b; DESIGN.md §2.10)", () => {
  it("makes no worker until a face needs one, then ONE however many faces", () => {
    const c = client();
    expect(c.workers).toHaveLength(0);
    expect(c.stage.state()).toEqual({ phase: "waiting", generation: 0 });
    const faces = [canvas(), canvas(), canvas()];
    for (const each of faces) c.stage.mountFace(each, FACE);
    c.stage.still(still(1));
    c.flush();
    expect(c.workers).toHaveLength(1);
    // the preference first, then each face's canvas handed over with it
    const [worker] = c.workers;
    expect(worker?.types()).toEqual(["reduced", "mount", "mount", "mount", "stills"]);
    const mounts = worker?.sent.filter(({ message }) => message.type === "mount") ?? [];
    expect(mounts.map(({ transfer }) => transfer)).toEqual(
      faces.map(({ offscreen }) => [offscreen]),
    );
    expect(mounts[0]?.message).toMatchObject({ type: "mount", face: FACE, ratio: 2 });
  });

  it("passes a face's words on, and nothing after it leaves", () => {
    const c = client();
    const face = c.stage.mountFace(canvas(), FACE);
    if (!face) throw new Error("no face");
    face.show();
    face.feel("success");
    face.ground([0.5, 0.5, 0.5]);
    face.size(48);
    face.hide();
    face.leave();
    face.show();
    face.leave();
    const [worker] = c.workers;
    expect(worker?.sent.slice(2).map(({ message }) => message)).toEqual([
      { type: "show", id: 1 },
      { type: "feel", id: 1, status: "success" },
      { type: "ground", id: 1, cut: [0.5, 0.5, 0.5] },
      { type: "size", id: 1, size: 48, ratio: 2 },
      { type: "hide", id: 1 },
      { type: "unmount", id: 1 },
    ]);
  });

  it("tells a face that its first frame is on its canvas, and none that has left", () => {
    const c = client();
    const told: string[] = [];
    c.stage.mountFace(canvas(), FACE, () => told.push("one"));
    const two = c.stage.mountFace(canvas(), FACE, () => told.push("two"));
    // a face that asks for no word gets none
    c.stage.mountFace(canvas(), FACE);
    const [worker] = c.workers;
    two?.leave();
    for (const id of [1, 2, 3, 9]) worker?.say({ type: "drawn", id });
    expect(told).toEqual(["one"]);
  });

  it("moves at most 64 faces: one more is a still, until one leaves", () => {
    const c = client();
    const faces = Array.from({ length: 64 }, () => c.stage.mountFace(canvas(), FACE));
    expect(faces.every((face) => face !== null)).toBe(true);
    expect(c.stage.mountFace(canvas(), FACE)).toBeNull();
    faces[0]?.leave();
    expect(c.stage.mountFace(canvas(), FACE)).not.toBeNull();
  });

  it("makes a canvas already handed over a still, never a second mount", () => {
    const c = client();
    const once = canvas();
    expect(c.stage.mountFace(once, FACE)).not.toBeNull();
    expect(c.stage.mountFace(once, FACE)).toBeNull();
    expect(c.workers[0]?.types().filter((type) => type === "mount")).toHaveLength(1);
  });

  it("sends the stills asked in one task in ONE message, one request a key", async () => {
    const c = client();
    const a = c.stage.still(still(1));
    const again = c.stage.still(still(1));
    c.stage.still(still(2));
    c.stage.still(still(3, { framed: false, size: 104, props: false }));
    expect(again).toBe(a);
    expect(c.workers).toHaveLength(0);
    c.flush();
    const [worker] = c.workers;
    const stills = worker?.sent.filter(({ message }) => message.type === "stills") ?? [];
    expect(stills).toHaveLength(1);
    const [{ message } = { message: null }] = stills;
    expect(
      message?.type === "stills" &&
        message.stills.map(({ id, face, ratio }) => [id, face.seed, ratio]),
    ).toEqual([
      [1, 1, 2],
      [2, 2, 2],
      [3, 3, 2],
    ]);
  });

  it("keeps each picture by its key: a kept still is answered at once, without the worker", async () => {
    const c = client();
    const asked = c.stage.still(still(1));
    c.flush();
    const [worker] = c.workers;
    worker?.say({ type: "still", id: 1, picture: picture() });
    await expect(asked).resolves.toBe("blob:still-1");
    expect(c.stage.kept(still(1))).toBe("blob:still-1");
    await expect(c.stage.still(still(1))).resolves.toBe("blob:still-1");
    c.flush();
    expect(worker?.types().filter((type) => type === "stills")).toHaveLength(1);
    // another status, ground or ratio is another key
    expect(c.stage.kept(still(1, { status: "asking" }))).toBeUndefined();
    expect(c.stage.kept(still(1, { cut: [0, 0, 0] }))).toBeUndefined();
  });

  it("answers null where no picture could be made, and keeps nothing for it", async () => {
    const c = client();
    const asked = c.stage.still(still(1));
    c.flush();
    c.workers[0]?.say({ type: "still", id: 1, picture: null });
    await expect(asked).resolves.toBeNull();
    expect(c.stage.kept(still(1))).toBeUndefined();
  });

  it("keeps the last 256, revoking the oldest picture's URL as it leaves; a still shown again is kept as new", async () => {
    const c = client();
    const ask = async (seed: number, id: number) => {
      const asked = c.stage.still(still(seed));
      c.flush();
      c.workers[0]?.say({ type: "still", id, picture: picture() });
      return asked;
    };
    for (let seed = 1; seed <= 256; seed += 1) await ask(seed, seed);
    expect(c.revoked).toEqual([]);
    // the first is shown again: the second is now the oldest
    expect(c.stage.kept(still(1))).toBe("blob:still-1");
    await ask(257, 257);
    expect(c.revoked).toEqual(["blob:still-2"]);
    expect(c.stage.kept(still(2))).toBeUndefined();
    expect(c.stage.kept(still(1))).toBe("blob:still-1");
  });

  it("says ready once the worker's device and pipeline are built", () => {
    const c = client();
    const seen: string[] = [];
    c.stage.subscribe(() => seen.push(c.stage.state().phase));
    c.stage.mountFace(canvas(), FACE);
    c.workers[0]?.say({ type: "ready" });
    expect(c.stage.state()).toEqual({ phase: "ready", generation: 0 });
    expect(seen).toEqual(["ready"]);
  });

  it("is flat where the worker refuses: every still asked answered null, no worker after, said once", async () => {
    const c = client();
    const asked = c.stage.still(still(1));
    c.flush();
    const [worker] = c.workers;
    worker?.say({ type: "refused", why: "WebGPU gave no adapter" });
    expect(c.stage.state().phase).toBe("flat");
    expect(worker?.terminated).toBe(true);
    await expect(asked).resolves.toBeNull();
    expect(c.stage.mountFace(canvas(), FACE)).toBeNull();
    await expect(c.stage.still(still(2))).resolves.toBeNull();
    c.flush();
    expect(c.workers).toHaveLength(1);
    worker?.say({ type: "refused", why: "again" });
    expect(c.logs).toEqual(["renderer.spark_face.flat"]);
  });

  it("is flat from the start where the window cannot hand a canvas to a WebGPU worker", async () => {
    const c = client({ supported: () => false });
    expect(c.stage.state().phase).toBe("flat");
    expect(c.stage.mountFace(canvas(), FACE)).toBeNull();
    await expect(c.stage.still(still(1))).resolves.toBeNull();
    c.flush();
    expect(c.workers).toHaveLength(0);
    expect(c.logs).toEqual(["renderer.spark_face.flat"]);
  });

  it("is flat where the worker fails to run at all", () => {
    const c = client();
    c.stage.mountFace(canvas(), FACE);
    c.workers[0]?.onerror?.({ message: "SyntaxError" } as ErrorEvent);
    expect(c.stage.state().phase).toBe("flat");
    expect(c.logs).toEqual(["renderer.spark_face.flat"]);
  });

  it("makes the faces again on a new worker when the device is lost: a new generation, its stills asked again", async () => {
    const c = client();
    const face = c.stage.mountFace(canvas(), FACE);
    const asked = c.stage.still(still(1));
    c.flush();
    const [first] = c.workers;
    first?.say({ type: "ready" });
    first?.say({ type: "lost", why: "the GPU process went away" });
    expect(first?.terminated).toBe(true);
    expect(c.stage.state()).toEqual({ phase: "waiting", generation: 1 });
    // a loss the faces come back from is not a line: the log says only why they are flat
    expect(c.logs).toEqual([]);
    // the old handle is nothing now; the old worker's answers are not heard
    face?.show();
    first?.say({ type: "still", id: 2, picture: picture() });
    expect(first?.types().filter((type) => type === "show")).toHaveLength(0);
    // the still not yet answered is asked of the new worker, and the face mounts there on a fresh canvas
    c.flush();
    const second = c.workers[1];
    expect(second?.types()).toEqual(["reduced", "stills"]);
    expect(c.stage.mountFace(canvas(), FACE)).not.toBeNull();
    const resent = second?.sent.find(({ message }) => message.type === "stills")?.message;
    const id = resent?.type === "stills" ? resent.stills[0]?.id : undefined;
    second?.say({ type: "still", id: id ?? -1, picture: picture() });
    await expect(asked).resolves.toBe("blob:still-1");
  });

  it("is flat after a second loss within ten seconds, said once; losses further apart are each a new generation", () => {
    const apart = client();
    apart.stage.mountFace(canvas(), FACE);
    apart.workers[0]?.say({ type: "lost", why: "one" });
    apart.tick(10_000);
    apart.stage.mountFace(canvas(), FACE);
    apart.workers[1]?.say({ type: "lost", why: "two" });
    expect(apart.stage.state()).toEqual({ phase: "waiting", generation: 2 });

    const close = client();
    close.stage.mountFace(canvas(), FACE);
    close.workers[0]?.say({ type: "lost", why: "one" });
    close.tick(9_999);
    close.stage.mountFace(canvas(), FACE);
    close.workers[1]?.say({ type: "lost", why: "two" });
    expect(close.stage.state().phase).toBe("flat");
    expect(close.logs).toEqual(["renderer.spark_face.flat"]);
    expect(close.stage.mountFace(canvas(), FACE)).toBeNull();
    expect(close.workers).toHaveLength(2);
  });

  it("tells the worker when reduced motion turns, and every live face when the pixel ratio does", () => {
    const c = client();
    const face = c.stage.mountFace(canvas(), FACE);
    face?.size(48);
    c.reduce(true);
    c.turnRatio(1);
    const [worker] = c.workers;
    expect(worker?.sent.map(({ message }) => message).slice(-2)).toEqual([
      { type: "reduced", reduced: true },
      { type: "size", id: 1, size: 48, ratio: 1 },
    ]);
    expect(worker?.sent[0]?.message).toEqual({ type: "reduced", reduced: false });
  });
});
