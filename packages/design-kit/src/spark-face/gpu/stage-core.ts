/// <reference types="@webgpu/types" />
import {
  motionSwitch,
  placeSparkBuddy,
  type SparkBuddy,
  type SparkBuddyOptions,
  type Sparklings,
  sparkBuddyOptions,
  sparkStillPose,
} from "../engine";
import { FREE_FACE_ROOM, stillBox, stillSignals } from "../stills";
import { SPARK_FACE_FLOATS, type SparkFaceGpu, type SparkFaceTarget } from "./face-renderer";
import { stageDraws } from "./frame-limit";
import type { StageFace, StageFromWorker, StageStill, StageToWorker } from "./stage-protocol";

// GP-5b (2026-12-03) — THE FACES' STAGE, IN THE WORKER (DESIGN.md §2.10). Every live face of a window has a canvas of
// its own, handed to the window's one worker, and ONE WebGPU device draws them all: a frame steps each face on screen
// (`update(t, dt)`, dt clamped to 0.05 as `Engine.render` clamps it), writes its rows (`Buddy.write`), uploads every
// face's rows in ONE `SparkFaceGpu.write`, then draws each face in a pass of its own on its canvas's current texture,
// cleared transparent, and submits ONCE. The display's frames come through `stageDraws`, about 60 a second, and there
// is no frame while no live face is on screen. A still is the face frozen as it was made (no update, as
// `Engine.render(t, { frozen: true })`), free at 0 and framed in its still pose (`sparkStillPose`, SF-D1, 2026-12-16),
// drawn at its box times the pixel ratio on a canvas of its own; the stills
// asked for together are drawn in one encoder and one submit, and each is answered as a PNG, in the order asked.
//
// This is the stage's logic with NO worker global in it: the worker (`stage-worker.ts`) hands it the engine, the
// renderer, the device, a maker of still canvases, its `postMessage` and its frame, so a test drives it with fakes.

/** The members of the vendored Buddy the stage drives beyond a face's (sparks.js `Buddy`), typed once here. */
interface StageBuddy extends SparkBuddy {
  update(t: number, dt: number): void;
  write(rows: Float32Array, offset: number): void;
}

/** The vendored Buddy takes `props` beside a face's options (sparks.js `Buddy`), which `SparkBuddyOptions` leaves
 * out. */
type StillOptions = SparkBuddyOptions & { readonly props?: boolean };

/** The engine's own cut (`Engine.cut`, sparks.js :1156): a face names its own in row 31. */
const ENGINE_CUT = [1, 1, 1] as const;

/** `Engine.render`'s longest step (sparks.js :1172). */
const LONGEST_STEP = 0.05;

export interface StageCoreOptions {
  /** the engine's CPU side, as the worker loaded it (its WebGL2 `Engine` is never made) */
  readonly engine: Pick<Sparklings, "Buddy" | "agentDNA" | "makeBody" | "MOTION">;
  readonly gpu: SparkFaceGpu;
  readonly device: GPUDevice;
  /** the format every canvas is configured in: the one `gpu`'s pipeline was built for */
  readonly format: GPUTextureFormat;
  /** a still's own target, `width` × `height` px */
  readonly canvas: (width: number, height: number) => OffscreenCanvas;
  readonly post: (message: StageFromWorker) => void;
  /** asks for the display's next frame, which calls `frame` */
  readonly wake: () => void;
}

export interface SparkStageCore {
  receive(message: StageToWorker): void;
  /** The display's frame at `now` (ms): the faces on screen drawn if one is due. True while another frame is wanted:
   * while any live face is on screen. */
  frame(now: number): boolean;
}

interface LiveFace {
  readonly buddy: StageBuddy;
  readonly canvas: OffscreenCanvas;
  readonly context: GPUCanvasContext;
  readonly framed: boolean;
  /** its canvas's side in CSS px: FREE_FACE_ROOM times its box */
  side: number;
  ratio: number;
  visible: boolean;
  /** its frames so far, counted to two: the page is told at the second */
  frames: number;
}

export function createStageCore(options: StageCoreOptions): SparkStageCore {
  const { engine, gpu, device, format, post, wake } = options;
  const faces = new Map<number, LiveFace>();
  const reduce = motionSwitch(engine);
  let rows = new Float32Array(SPARK_FACE_FLOATS);
  /** the last frame drawn, on the display's clock (ms); before the first, long ago */
  let last = Number.NEGATIVE_INFINITY;
  /** the last frame's time in seconds, for its step */
  let lastT: number | null = null;
  /** the stills' answers, in the order they were asked */
  let answered: Promise<void> = Promise.resolve();

  const rowsFor = (count: number): Float32Array => {
    if (rows.length < count * SPARK_FACE_FLOATS)
      rows = new Float32Array(
        Math.max(count, (rows.length / SPARK_FACE_FLOATS) * 2) * SPARK_FACE_FLOATS,
      );
    return rows;
  };
  const targetOf = (side: number, ratio: number, time: number): SparkFaceTarget => ({
    width: side,
    height: side,
    ratio,
    time,
    cut: ENGINE_CUT,
    shadow: false,
  });
  const configured = (canvas: OffscreenCanvas): GPUCanvasContext | null => {
    const context = canvas.getContext("webgpu");
    context?.configure({ device, format, alphaMode: "premultiplied" });
    return context;
  };
  const pass = (encoder: GPUCommandEncoder, context: GPUCanvasContext): GPURenderPassEncoder =>
    encoder.beginRenderPass({
      colorAttachments: [
        {
          view: context.getCurrentTexture().createView(),
          loadOp: "clear",
          clearValue: [0, 0, 0, 0],
          storeOp: "store",
        },
      ],
    });
  /** The face on its canvas: centred, the canvas FREE_FACE_ROOM times its box, its backing store that times the
   * pixel ratio (`Engine.resize` rounds it so). */
  const place = (face: LiveFace, size: number): void => {
    face.side = size * FREE_FACE_ROOM;
    const pixels = Math.max(1, Math.round(face.side * face.ratio));
    face.canvas.width = pixels;
    face.canvas.height = pixels;
    placeSparkBuddy(face.buddy, face.side / 2, face.side / 2, size, face.framed);
  };

  function mount(id: number, canvas: OffscreenCanvas, face: StageFace, ratio: number): void {
    const context = configured(canvas);
    if (!context) {
      post({ type: "refused", why: "a face's canvas gave no WebGPU context" });
      return;
    }
    const buddy = new engine.Buddy(sparkBuddyOptions(engine, face, face.cut)) as StageBuddy;
    const live: LiveFace = {
      buddy,
      canvas,
      context,
      framed: face.framed,
      side: 0,
      ratio,
      visible: false,
      frames: 0,
    };
    place(live, face.size);
    faces.set(id, live);
  }

  function drawStills(stills: readonly StageStill[]): void {
    if (stills.length === 0) return;
    const written = rowsFor(stills.length);
    const made = stills.map(({ id, face, ratio }, index) => {
      const box = stillBox(face);
      const { motionScale, time } = sparkStillPose(face.framed);
      const dealt: StillOptions = {
        ...sparkBuddyOptions(engine, face, face.cut),
        motionScale,
        signals: stillSignals(face),
        ...(face.props === undefined ? {} : { props: face.props }),
      };
      const buddy = new engine.Buddy(dealt) as StageBuddy;
      placeSparkBuddy(buddy, box / 2, box / 2, face.size, face.framed);
      // frozen: written as it was made, never updated
      buddy.write(written, index * SPARK_FACE_FLOATS);
      const pixels = Math.max(1, Math.round(box * ratio));
      const canvas = options.canvas(pixels, pixels);
      return { id, box, ratio, time, canvas, context: configured(canvas) };
    });
    gpu.write(written, stills.length);
    const encoder = device.createCommandEncoder({ label: "spark stills" });
    made.forEach((still, index) => {
      if (!still.context) return;
      const drawn = pass(encoder, still.context);
      gpu.draw(drawn, targetOf(still.box, still.ratio, still.time), index, 1);
      drawn.end();
    });
    device.queue.submit([encoder.finish()]);
    // each picture is taken now, behind the submit, and made a PNG off the page's thread
    const taken = made.map((still) => ({
      ...still,
      picture: still.context
        ? still.canvas.convertToBlob({ type: "image/png" }).catch(() => null)
        : Promise.resolve(null),
    }));
    answered = answered.then(async () => {
      for (const still of taken) {
        const picture = await still.picture;
        still.context?.unconfigure();
        post({ type: "still", id: still.id, picture });
      }
    });
  }

  return {
    receive(message) {
      switch (message.type) {
        case "mount":
          mount(message.id, message.canvas, message.face, message.ratio);
          return;
        case "stills":
          drawStills(message.stills);
          return;
        case "reduced":
          reduce(message.reduced);
          return;
      }
      const face = faces.get(message.id);
      if (!face) return;
      switch (message.type) {
        case "feel":
          face.buddy.rest = message.status;
          face.buddy.feel(message.status);
          return;
        case "ground":
          face.buddy.cut = message.cut;
          return;
        case "size":
          face.ratio = message.ratio;
          place(face, message.size);
          return;
        case "show":
          face.visible = true;
          wake();
          return;
        case "hide":
          face.visible = false;
          return;
        case "unmount":
          faces.delete(message.id);
          face.context.unconfigure();
          return;
      }
    },

    frame(now) {
      const shown = [...faces.values()].filter((face) => face.visible);
      if (shown.length === 0) return false;
      // the display's frame, not the faces': passed over
      if (!stageDraws(last, now)) return true;
      last = now;
      const t = now / 1000;
      const dt = lastT === null ? 0 : Math.min(Math.max(t - lastT, 0), LONGEST_STEP);
      lastT = t;
      const written = rowsFor(shown.length);
      shown.forEach((face, index) => {
        face.buddy.update(t, dt);
        face.buddy.write(written, index * SPARK_FACE_FLOATS);
      });
      gpu.write(written, shown.length);
      const encoder = device.createCommandEncoder({ label: "spark faces" });
      shown.forEach((face, index) => {
        const drawn = pass(encoder, face.context);
        gpu.draw(drawn, targetOf(face.side, face.ratio, t), index, 1);
        drawn.end();
      });
      device.queue.submit([encoder.finish()]);
      // a face's canvas shows its first frame a little after it is drawn, and a word can reach the page sooner: at the
      // next frame it is there for certain (SA-2, 2026-12-25: measured in WebKit)
      for (const [id, face] of faces) {
        if (!face.visible || face.frames === 2) continue;
        face.frames += 1;
        if (face.frames === 2) post({ type: "drawn", id });
      }
      return true;
    },
  };
}
