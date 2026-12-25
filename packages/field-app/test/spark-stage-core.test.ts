// @vitest-environment node

import { describe, expect, it } from "vitest";
import { type SparkBody, sparkDisc } from "../../design-kit/src/spark-face/engine";
import type {
  SparkFaceGpu,
  SparkFaceTarget,
} from "../../design-kit/src/spark-face/gpu/face-renderer";
import { stageDraws } from "../../design-kit/src/spark-face/gpu/frame-limit";
import { createStageCore } from "../../design-kit/src/spark-face/gpu/stage-core";
import {
  readFromWorker,
  type StageFace,
  type StageFromWorker,
  type StageToWorker,
  stageRatio,
  transfersOf,
} from "../../design-kit/src/spark-face/gpu/stage-protocol";

// GP-5b (2026-12-03) — the faces' stage in its worker, held without a GPU (DESIGN.md §2.10): the messages the page and
// the worker trade, and the stage's logic (`stage-core.ts`) over a stand-in engine, renderer, device and canvases. A
// frame steps and draws every live face on screen once and submits once; a face off screen is neither stepped nor
// drawn, and with none on screen there is no frame; a still is drawn frozen, free at 0 and framed in its still pose
// (SF-D1), in one encoder with the stills asked beside it, and answered in the order asked. The draw's pixels are held by the parity check's worker run
// (`packages/design-kit/scripts/spark-gpu-stills-check.mjs --worker`).

/** How many of a display's frames are drawn: `count` frames, `hz` a second, each landing `jitter(n)` ms off. */
const drawnOf = (hz: number, count: number, jitter: (frame: number) => number = () => 0) => {
  let last = Number.NEGATIVE_INFINITY;
  let drawn = 0;
  for (let frame = 0; frame < count; frame += 1) {
    const now = (frame * 1000) / hz + jitter(frame);
    if (!stageDraws(last, now)) continue;
    last = now;
    drawn += 1;
  }
  return drawn;
};

describe("how often the faces are drawn (DESIGN.md §2.10; GP-1, moved for GP-5b)", () => {
  it("draws 60 times a second on a display at 120: every other frame is passed over", () => {
    expect(drawnOf(120, 240)).toBe(120);
  });

  it("draws every frame of a display at 60, a frame that lands early or late included", () => {
    expect(drawnOf(60, 120, (frame) => (frame % 2 === 0 ? -1.5 : 1.5))).toBe(120);
    // a display whose own clock runs a little fast never loses a frame to the limit
    expect(drawnOf(60.5, 600)).toBe(600);
  });

  it("holds a faster display near 60, never to its own rate", () => {
    expect(drawnOf(144, 288)).toBe(144);
    expect(drawnOf(240, 480)).toBe(160);
  });

  it("draws at once after a rest, and passes over the frame right behind it", () => {
    expect(stageDraws(Number.NEGATIVE_INFINITY, 0)).toBe(true);
    expect(stageDraws(1_000, 12_000)).toBe(true);
    expect(stageDraws(12_000, 12_000 + 1000 / 120)).toBe(false);
  });
});

describe("what the page and the worker say (GP-5b)", () => {
  it("reads the worker's five words and passes over anything else", () => {
    const picture = new Blob([new Uint8Array([1])], { type: "image/png" });
    expect(readFromWorker({ type: "ready" })).toEqual({ type: "ready" });
    expect(readFromWorker({ type: "refused", why: "no adapter" })).toEqual({
      type: "refused",
      why: "no adapter",
    });
    expect(readFromWorker({ type: "lost", why: "destroyed" })).toEqual({
      type: "lost",
      why: "destroyed",
    });
    expect(readFromWorker({ type: "drawn", id: 2 })).toEqual({ type: "drawn", id: 2 });
    expect(readFromWorker({ type: "still", id: 3, picture })).toEqual({
      type: "still",
      id: 3,
      picture,
    });
    expect(readFromWorker({ type: "still", id: 4, picture: null })).toEqual({
      type: "still",
      id: 4,
      picture: null,
    });
    for (const data of [
      null,
      "ready",
      { type: "frame" },
      { type: "refused" },
      { type: "drawn" },
      { type: "still", id: "3", picture: null },
      { type: "still", id: 3, picture: "data:image/png;base64," },
    ])
      expect(readFromWorker(data), JSON.stringify(data)).toBeNull();
  });

  it("hands over a mount's canvas and nothing else; every other message is plain data", () => {
    const canvas = {} as OffscreenCanvas;
    const face: StageFace = { seed: 7, status: "running", size: 40, framed: true, cut: [1, 1, 1] };
    expect(transfersOf({ type: "mount", id: 1, canvas, face, ratio: 2 })).toEqual([canvas]);
    const plain: StageToWorker[] = [
      { type: "feel", id: 1, status: "success" },
      { type: "ground", id: 1, cut: [0.5, 0.5, 0.5] },
      { type: "size", id: 1, size: 48, ratio: 1 },
      { type: "show", id: 1 },
      { type: "hide", id: 1 },
      { type: "unmount", id: 1 },
      { type: "stills", stills: [{ id: 2, face: { ...face, props: false }, ratio: 2 }] },
      { type: "reduced", reduced: true },
    ];
    for (const message of plain) {
      expect(transfersOf(message)).toEqual([]);
      expect(structuredClone(message)).toEqual(message);
    }
  });

  it("draws at the window's pixel ratio, at most 2, as the engine caps it", () => {
    expect(stageRatio(1)).toBe(1);
    expect(stageRatio(1.5)).toBe(1.5);
    expect(stageRatio(3)).toBe(2);
    expect(stageRatio(0)).toBe(1);
  });
});

// ---------------------------------------------------------------- the stand-ins

const FLOATS = 128;

/** The star every stand-in face is dealt: four points, one of them long, so its disc is off its centre (SF-D1). */
const STAR: SparkBody = {
  n: 4,
  core: 0.6,
  k: 0.15,
  tip: 0.5,
  pts: [0.5, 0, 1, 1.5].map((turn) => [turn * Math.PI, turn === 1 ? 1.2 : 1, 0.4, 0] as const),
};

/** A stand-in for the vendored Buddy: what it was made with and told, and a write that lays its seed, its place and
 * the time it was last stepped to, so a frame's rows say which face is where. */
class FakeBuddy {
  static made: FakeBuddy[] = [];
  x = 0;
  y = 0;
  R = 0;
  faceScale = 1;
  rest: string;
  cut: unknown;
  clip: unknown = null;
  hidden = false;
  readonly felt: string[] = [];
  readonly steps: [number, number][] = [];
  readonly frameC: readonly [number, number];
  readonly frameH: number;
  constructor(
    readonly options: {
      seed: number;
      rest: string;
      props?: boolean;
      motionScale?: number;
      signals?: boolean;
      cut: unknown;
      frameC: readonly [number, number];
      frameH: number;
    },
  ) {
    this.rest = options.rest;
    this.cut = options.cut;
    this.frameC = options.frameC;
    this.frameH = options.frameH;
    FakeBuddy.made.push(this);
  }
  feel(status: string): this {
    this.felt.push(status);
    return this;
  }
  update(t: number, dt: number): void {
    this.steps.push([t, dt]);
  }
  write(rows: Float32Array, offset: number): void {
    rows.set([this.x, this.y, this.R, this.options.seed, this.steps.at(-1)?.[0] ?? 0], offset);
  }
}

function fakeEngine() {
  FakeBuddy.made = [];
  const hop = () => ({ y: 0.2 });
  return {
    Buddy: FakeBuddy,
    agentDNA: (seed: number) => ({ seed, palette: 0, body: {}, eyes: {} }),
    makeBody: () => STAR,
    MOTION: { hop } as Record<string, (...args: number[]) => object>,
    hop,
  };
}

interface Draw {
  readonly pass: FakePass;
  readonly target: SparkFaceTarget;
  readonly first: number;
  readonly count: number;
}

function fakeGpu() {
  const writes: { count: number; rows: number[][] }[] = [];
  const draws: Draw[] = [];
  const gpu: SparkFaceGpu = {
    write(rows, count) {
      writes.push({
        count,
        rows: Array.from({ length: count }, (_, face) =>
          Array.from(rows.subarray(face * FLOATS, face * FLOATS + 5)),
        ),
      });
    },
    draw(pass, target, first, count) {
      draws.push({ pass: pass as unknown as FakePass, target, first, count });
    },
    destroy() {},
  };
  return { gpu, writes, draws };
}

interface FakePass {
  readonly view: { readonly canvas: FakeCanvas };
  readonly clear: unknown;
  ended: boolean;
}

function fakeDevice() {
  const passes: FakePass[] = [];
  let submits = 0;
  const device = {
    createCommandEncoder: () => ({
      beginRenderPass(descriptor: GPURenderPassDescriptor) {
        const [attachment] = [...descriptor.colorAttachments];
        const pass: FakePass = {
          view: attachment?.view as unknown as { canvas: FakeCanvas },
          clear: [attachment?.loadOp, attachment?.clearValue],
          ended: false,
        };
        passes.push(pass);
        return {
          end() {
            pass.ended = true;
          },
        };
      },
      finish: () => ({}),
    }),
    queue: {
      submit() {
        submits += 1;
      },
    },
  } as unknown as GPUDevice;
  return { device, passes, submits: () => submits };
}

class FakeCanvas {
  static made: FakeCanvas[] = [];
  /** the pictures the next canvases make, in turn; past them, a picture at once */
  static pictures: (() => Promise<Blob>)[] = [];
  configured: GPUCanvasConfiguration | null = null;
  unconfigured = 0;
  readonly picture = FakeCanvas.pictures.shift() ?? (() => Promise.resolve(new Blob(["picture"])));
  constructor(
    public width = 0,
    public height = 0,
    readonly refuses = false,
  ) {
    FakeCanvas.made.push(this);
  }
  getContext(kind: string) {
    if (kind !== "webgpu" || this.refuses) return null;
    return {
      configure: (configuration: GPUCanvasConfiguration) => {
        this.configured = configuration;
      },
      unconfigure: () => {
        this.unconfigured += 1;
      },
      getCurrentTexture: () => ({ createView: () => ({ canvas: this }) }),
    };
  }
  convertToBlob(): Promise<Blob> {
    return this.picture();
  }
}

function stage() {
  FakeCanvas.made = [];
  FakeCanvas.pictures = [];
  const engine = fakeEngine();
  const { gpu, writes, draws } = fakeGpu();
  const { device, passes, submits } = fakeDevice();
  const posted: StageFromWorker[] = [];
  let wakes = 0;
  const core = createStageCore({
    engine: engine as never,
    gpu,
    device,
    format: "bgra8unorm",
    canvas: (width, height) => new FakeCanvas(width, height) as unknown as OffscreenCanvas,
    post: (message) => posted.push(message),
    wake: () => {
      wakes += 1;
    },
  });
  const mount = (
    id: number,
    face: Partial<StageFace> = {},
    ratio = 2,
    canvas = new FakeCanvas(),
  ) => {
    core.receive({
      type: "mount",
      id,
      canvas: canvas as unknown as OffscreenCanvas,
      face: { seed: id, status: "running", size: 40, framed: true, cut: [1, 1, 1], ...face },
      ratio,
    });
    return canvas;
  };
  return {
    core,
    engine,
    writes,
    draws,
    passes,
    submits,
    posted,
    wakes: () => wakes,
    mount,
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("the faces' stage in its worker (GP-5b; DESIGN.md §2.10)", () => {
  it("draws every face on screen once a frame: one upload of their rows, a pass each on its own canvas, one submit", () => {
    const s = stage();
    const canvases = [s.mount(1), s.mount(2), s.mount(3)];
    for (const id of [1, 2, 3]) s.core.receive({ type: "show", id });
    expect(s.core.frame(1_000)).toBe(true);
    expect(s.writes).toHaveLength(1);
    expect(s.writes[0]?.count).toBe(3);
    // each face's rows, in the order they were drawn
    expect(s.writes[0]?.rows.map((row) => row[3])).toEqual([1, 2, 3]);
    expect(s.draws.map(({ first, count }) => [first, count])).toEqual([
      [0, 1],
      [1, 1],
      [2, 1],
    ]);
    // each on its own canvas's current texture, cleared transparent, its pass ended
    expect(s.passes.map((pass) => pass.view.canvas)).toEqual(canvases);
    for (const pass of s.passes) {
      expect(pass.clear).toEqual(["clear", [0, 0, 0, 0]]);
      expect(pass.ended).toBe(true);
    }
    expect(s.submits()).toBe(1);
  });

  it("steps each face on screen by the frame's time, its step clamped to 0.05 s as Engine.render clamps it", () => {
    const s = stage();
    s.mount(1);
    s.core.receive({ type: "show", id: 1 });
    s.core.frame(1_000);
    s.core.frame(1_020);
    s.core.frame(4_000);
    const [buddy] = FakeBuddy.made;
    expect(buddy?.steps.map(([t, dt]) => [t, Number(dt.toFixed(3))])).toEqual([
      [1, 0],
      [1.02, 0.02],
      [4, 0.05],
    ]);
    // the target says the frame's time, the canvas's box (half again the face's) and the pixel ratio
    expect(s.draws.at(-1)?.target).toEqual({
      width: 60,
      height: 60,
      ratio: 2,
      time: 4,
      cut: [1, 1, 1],
      shadow: false,
    });
  });

  it("neither steps nor draws a face off screen, and draws no frame while no face is on screen", () => {
    const s = stage();
    s.mount(1);
    s.mount(2);
    // mounted, never shown: no frame
    expect(s.core.frame(1_000)).toBe(false);
    expect(s.writes).toHaveLength(0);
    expect(s.submits()).toBe(0);
    s.core.receive({ type: "show", id: 1 });
    s.core.receive({ type: "show", id: 2 });
    s.core.receive({ type: "hide", id: 1 });
    s.core.frame(2_000);
    expect(s.writes.at(-1)?.rows.map((row) => row[3])).toEqual([2]);
    expect(FakeBuddy.made[0]?.steps).toEqual([]);
    s.core.receive({ type: "hide", id: 2 });
    expect(s.core.frame(3_000)).toBe(false);
    expect(s.submits()).toBe(1);
  });

  it("says once that a face is on its canvas, a frame behind the first that draws it: the page may hear sooner than its canvas shows", () => {
    const { core, mount, posted, submits } = stage();
    mount(1);
    mount(2);
    core.receive({ type: "show", id: 1 });
    core.frame(0);
    expect(submits()).toBe(1);
    expect(posted).toEqual([]);
    core.frame(17);
    expect(posted).toEqual([{ type: "drawn", id: 1 }]);
    // one that leaves the screen after its first frame waits: nothing is said of a face no frame draws
    core.receive({ type: "show", id: 2 });
    core.frame(34);
    core.receive({ type: "hide", id: 2 });
    core.frame(51);
    expect(posted).toEqual([{ type: "drawn", id: 1 }]);
    core.receive({ type: "show", id: 2 });
    // seen again, or drawn again, is no first frame
    core.receive({ type: "hide", id: 1 });
    core.receive({ type: "show", id: 1 });
    core.frame(68);
    core.frame(85);
    expect(submits()).toBe(6);
    expect(posted).toEqual([
      { type: "drawn", id: 1 },
      { type: "drawn", id: 2 },
    ]);
  });

  it("asks for a frame when a face comes on screen, and keeps asking while one is", () => {
    const s = stage();
    s.mount(1);
    expect(s.wakes()).toBe(0);
    s.core.receive({ type: "show", id: 1 });
    expect(s.wakes()).toBe(1);
    // a frame passed over by the limit still wants the next one
    expect(s.core.frame(1_000)).toBe(true);
    expect(s.core.frame(1_004)).toBe(true);
    expect(s.submits()).toBe(1);
  });

  it("draws about 60 times a second on a display at 120", () => {
    const s = stage();
    s.mount(1);
    s.core.receive({ type: "show", id: 1 });
    for (let frame = 0; frame < 240; frame += 1) s.core.frame((frame * 1000) / 120);
    expect(s.submits()).toBe(120);
  });

  it("places a face at the centre of its canvas, the canvas half again its box at the pixel ratio", () => {
    const s = stage();
    const canvas = s.mount(1, { size: 40, framed: true }, 2);
    expect([canvas.width, canvas.height]).toEqual([120, 120]);
    expect(canvas.configured).toEqual({
      device: expect.anything(),
      format: "bgra8unorm",
      alphaMode: "premultiplied",
    });
    const [buddy] = FakeBuddy.made;
    // the kit's placement: the star's own disc fills the box, so the star sits off its centre (SF-D1)
    const { frameC, frameH } = sparkDisc(STAR);
    const R = 40 / 2 / frameH;
    expect(frameC[0]).toBeLessThan(-0.05);
    expect([buddy?.frameC, buddy?.frameH]).toEqual([frameC, frameH]);
    expect(buddy?.R).toBeCloseTo(R, 6);
    expect(buddy?.x).toBeCloseTo(30 - frameC[0] * R, 6);
    expect(buddy?.y).toBeCloseTo(30 + frameC[1] * R, 6);
    // free at 104, at a ratio of 1.5
    const free = s.mount(2, { size: 104, framed: false }, 1.5);
    expect([free.width, free.height]).toEqual([234, 234]);
    expect(FakeBuddy.made[1]?.R).toBeCloseTo(104 / 2 / 1.26, 6);
    expect(FakeBuddy.made[1]?.y).toBeCloseTo(78, 6);
  });

  it("feels a new status by the engine's springs, takes a new ground, and a new size or pixel ratio", () => {
    const s = stage();
    const canvas = s.mount(1);
    const [buddy] = FakeBuddy.made;
    s.core.receive({ type: "feel", id: 1, status: "success" });
    expect(buddy?.felt).toEqual(["success"]);
    expect(buddy?.rest).toBe("success");
    s.core.receive({ type: "ground", id: 1, cut: [0.2, 0.3, 0.4] });
    expect(buddy?.cut).toEqual([0.2, 0.3, 0.4]);
    s.core.receive({ type: "size", id: 1, size: 48, ratio: 1 });
    expect([canvas.width, canvas.height]).toEqual([72, 72]);
    expect(buddy?.R).toBeCloseTo(48 / 2 / sparkDisc(STAR).frameH, 6);
    s.core.receive({ type: "show", id: 1 });
    s.core.frame(1_000);
    expect(s.draws.at(-1)?.target).toMatchObject({ width: 72, height: 72, ratio: 1 });
    // a word for a face that left, or never came, is passed over
    s.core.receive({ type: "feel", id: 9, status: "success" });
    expect(FakeBuddy.made).toHaveLength(1);
  });

  it("lets a face go: its canvas unconfigured, never drawn again", () => {
    const s = stage();
    const canvas = s.mount(1);
    s.core.receive({ type: "show", id: 1 });
    s.core.receive({ type: "unmount", id: 1 });
    expect(canvas.unconfigured).toBe(1);
    expect(s.core.frame(1_000)).toBe(false);
    expect(s.submits()).toBe(0);
  });

  it("says it cannot draw a face whose canvas gives no WebGPU context", () => {
    const s = stage();
    s.mount(1, {}, 2, new FakeCanvas(0, 0, true));
    expect(s.posted).toEqual([{ type: "refused", why: "a face's canvas gave no WebGPU context" }]);
  });

  it("draws the stills asked together frozen, in one upload and one submit, each on a canvas of its own", async () => {
    const s = stage();
    s.core.receive({
      type: "stills",
      stills: [
        {
          id: 10,
          face: { seed: 7, status: "ready", size: 28, framed: true, cut: [1, 1, 1] },
          ratio: 2,
        },
        {
          id: 11,
          face: { seed: 8, status: "hello", size: 104, framed: false, cut: [0, 0, 0] },
          ratio: 2,
        },
        // a room said: Godview's picture, edge to edge
        {
          id: 12,
          face: { seed: 9, status: "ready", size: 20, framed: false, cut: [0, 0, 0], room: 1 },
          ratio: 1,
        },
      ],
    });
    // never stepped: the still is the face as it was made. Framed, it stands still, its waving arm up and straight;
    // free, it is the engine's face at 0 (SF-D1)
    expect(FakeBuddy.made.every((buddy) => buddy.steps.length === 0)).toBe(true);
    expect(FakeBuddy.made.map(({ options }) => options.motionScale)).toEqual([0, 1, 1]);
    const pose = Math.PI / 18;
    expect([Math.sin(9 * pose), Math.cos(9 * pose)]).toEqual([1, expect.closeTo(0, 12)]);
    expect(s.writes).toHaveLength(1);
    expect(s.writes[0]?.count).toBe(3);
    expect(s.submits()).toBe(1);
    expect(
      s.draws.map(({ target, first, count }) => [target.width, target.time, first, count]),
    ).toEqual([
      [42, pose, 0, 1],
      [156, 0, 1, 1],
      [20, 0, 2, 1],
    ]);
    // each at its box times its pixel ratio, centred on it
    expect(FakeCanvas.made.map((canvas) => [canvas.width, canvas.height])).toEqual([
      [84, 84],
      [312, 312],
      [20, 20],
    ]);
    expect(FakeBuddy.made[1]?.x).toBeCloseTo(78, 6);
    await settle();
    expect(
      s.posted.map((message) => (message.type === "still" ? message.id : message.type)),
    ).toEqual([10, 11, 12]);
    for (const message of s.posted)
      expect(message.type === "still" && message.picture instanceof Blob).toBe(true);
    // each still's canvas let go once its picture is made
    expect(FakeCanvas.made.map((canvas) => canvas.unconfigured)).toEqual([1, 1, 1]);
  });

  it("answers the stills in the order asked, across messages, and a picture that cannot be made as null", async () => {
    const s = stage();
    let late: (picture: Blob) => void = () => {};
    const face = { seed: 7, status: "ready", size: 28, framed: true, cut: [1, 1, 1] } as const;
    // the first message's picture is slow; the second's cannot be made
    FakeCanvas.pictures = [
      () =>
        new Promise<Blob>((resolve) => {
          late = resolve;
        }),
      () => Promise.reject(new Error("no encoder")),
    ];
    s.core.receive({ type: "stills", stills: [{ id: 1, face, ratio: 1 }] });
    s.core.receive({ type: "stills", stills: [{ id: 2, face, ratio: 1 }] });
    await settle();
    expect(s.posted).toEqual([]);
    late(new Blob(["late"]));
    await settle();
    expect(
      s.posted.map((message) => message.type === "still" && [message.id, message.picture !== null]),
    ).toEqual([
      [1, true],
      [2, false],
    ]);
  });

  it("draws a framed face edge to edge with neither its ring nor its badge, which stand outside its disc (SF-D1)", () => {
    const s = stage();
    const face = { seed: 7, status: "asking", size: 20, framed: true, cut: [1, 1, 1] } as const;
    s.core.receive({
      type: "stills",
      stills: [
        { id: 1, face, ratio: 1 },
        { id: 2, face: { ...face, room: 1 }, ratio: 1 },
      ],
    });
    expect(FakeBuddy.made.map(({ options }) => options.signals)).toEqual([true, false]);
    expect(s.draws.map(({ target }) => target.width)).toEqual([30, 20]);
  });

  it("wears its props on a still only where the face says, as the engine's own way where it says nothing", () => {
    const s = stage();
    const face = { seed: 7, status: "asking", size: 34, framed: false, cut: [0, 0, 0] } as const;
    s.core.receive({
      type: "stills",
      stills: [
        { id: 1, face: { ...face, props: false }, ratio: 1 },
        { id: 2, face: { ...face, props: true }, ratio: 1 },
        { id: 3, face, ratio: 1 },
      ],
    });
    expect(FakeBuddy.made.map((buddy) => buddy.options.props)).toEqual([false, true, undefined]);
  });

  it("sets the engine's motions aside while the page says reduced motion, and gives them back when it lifts", () => {
    const s = stage();
    s.core.receive({ type: "reduced", reduced: true });
    expect(s.engine.MOTION.hop?.(0.4, 0.4, 0)).toEqual({});
    s.core.receive({ type: "reduced", reduced: false });
    expect(s.engine.MOTION.hop).toBe(s.engine.hop);
  });
});
