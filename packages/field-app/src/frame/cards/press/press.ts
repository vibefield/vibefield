import type { SparkPalette } from "@vibefield/design-kit/spark-face";
import { type CardStock, isLitGround, stockKey } from "../card-maker";
import { brightnessOf, groundInks, layGround } from "../lamp/ground";
import { frameOf, NO_TURN } from "../lamp/turn";
import { type BackPrints, paintBack } from "./back-print";
import { drawQuad, quadProgram, setBack, setLight } from "./gl-kit";
import { paintNight } from "./night-print";
import { type PressColours, paperOf, pressColours, rootToken } from "./press-colours";
import { sizeAt } from "./press-numbers";
import { PRESS_FS } from "./press-shader";
import { loadPalette } from "./spark-palette";

/**
 * THE PRESS (CS-D5 A, CS-D6 C; DESIGN.md §5 "The stock is printed, once — the press"; one front a stock since CF,
 * 2026-12-16). It prints a stock's front, or the one back, at a size, for a light: a WebGL2 context on an OffscreenCanvas
 * draws it, it is read out as an image, and the hand then asks nothing of the GPU: the browser moves the printed cards as
 * layers. It starts when the window is idle and prints what is asked for one after the other on ONE context, the last
 * asked first (a card just picked up or dealt is the one that is looked at); with nothing left to print the context is let
 * go. Where WebGL2 is refused the answer is null, and a card keeps its flat stock. Its colours are the root's tokens, read
 * when it prints (§5 "Its colours are tokens"); where one cannot be read the answer is null too. It keeps no print:
 * `prints.ts` does.
 */

export interface PrintSpec {
  /** a stock's front, or the back */
  readonly of: CardStock | "back";
  /** device px a design unit: the window's pixel density, times 2.4 for a card picked up */
  readonly density: number;
  readonly night: boolean;
}

/** The surface the press draws on, as the press uses it. */
export interface PressCanvas {
  width: number;
  height: number;
  getContext(kind: "webgl2", options?: WebGLContextAttributes): WebGL2RenderingContext | null;
  convertToBlob(options?: ImageEncodeOptions): Promise<Blob>;
}

export interface PressDeps {
  /** a surface of this many device px, or null where there is none */
  readonly canvas: (width: number, height: number) => PressCanvas | null;
  /** the back's prints at this many px a design unit, in the press's colours */
  readonly paintBack: (scale: number, colours: PressColours) => BackPrints;
  /** a night's prints at this many px a design unit */
  readonly paintNight: typeof paintNight;
  /** an address for a printed image, once the image behind it is ready to be drawn */
  readonly url: (blob: Blob) => Promise<string>;
  /** a token's value as the root holds it now */
  readonly token: (name: string) => string;
  /** a spark's palette, once it can be read */
  readonly palette: typeof loadPalette;
  /** the window is idle: the press may start */
  readonly idle: () => Promise<void>;
}

/** An image is decoded before its address is given out, so a card changes from one print to the next with nothing
 * between them. One that cannot be decoded ahead is drawn when the card asks. */
async function readyUrl(blob: Blob): Promise<string> {
  const url = URL.createObjectURL(blob);
  const image = new Image();
  image.src = url;
  await image.decode().catch(() => undefined);
  return url;
}

const whenIdle = (): Promise<void> =>
  new Promise((resolve) => {
    if (typeof requestIdleCallback === "function")
      requestIdleCallback(() => resolve(), { timeout: 500 });
    else setTimeout(resolve, 200);
  });

const DEFAULT_DEPS: PressDeps = {
  canvas: (w, h) =>
    typeof OffscreenCanvas === "undefined"
      ? null
      : (new OffscreenCanvas(w, h) as unknown as PressCanvas),
  paintBack: (scale, colours) => paintBack(scale, colours),
  paintNight: (scale, seed, inks) => paintNight(scale, seed, inks),
  url: readyUrl,
  token: rootToken,
  palette: loadPalette,
  idle: whenIdle,
};

/** What a print is of, whatever its size and its light. PURE. */
export const printedOf = ({ of }: PrintSpec): string => (of === "back" ? of : stockKey(of));

/** A print's key: what it is of, its size and its light. PURE. */
export const pressKey = (spec: PrintSpec): string =>
  `${printedOf(spec)}@${spec.density}:${spec.night ? "night" : "day"}`;

interface Job {
  readonly spec: PrintSpec;
  /** a night's, read before it is asked for, so no print waits on the engine's load */
  readonly palette: SparkPalette | null;
  readonly done: (url: string | null) => void;
}

/** Draws a print on a context. */
type Draw = (gl: WebGL2RenderingContext) => void;

/** What draws a lit ground at no turn, which is its print; null where its inks are not there. */
function groundOf(stock: CardStock, { spec, palette }: Job, deps: PressDeps): Draw | null {
  const { density, night } = spec;
  const inks = groundInks(stock, deps.token, palette);
  if (inks === null) return null;
  const brightness = brightnessOf(deps.token);
  const ground = { inks, night, density, ...sizeAt(density), brightness };
  return (gl) => layGround(gl, ground, deps.paintNight).draw(frameOf(NO_TURN));
}

/** What draws a paper's front, or the back; null where a colour of it is not there. */
function paperOrBack({ of, density, night }: PrintSpec, deps: PressDeps): Draw | null {
  const back = of === "back" ? pressColours(deps.token) : null;
  const paper = of === "back" ? (back?.paper ?? null) : paperOf(deps.token, of);
  if (paper === null) return null;
  const size = sizeAt(density);
  const glossy = of !== "back" && of.name === "photo";
  return (gl) => {
    const u = setLight(gl, quadProgram(gl, PRESS_FS), { night, paper, glossy, ...size });
    setBack(gl, u, back === null ? null : deps.paintBack(density, back), size);
    gl.uniform1i(u("uSide"), back === null ? 0 : 1);
    drawQuad(gl);
  };
}

/** The one context the press prints on, on a surface that takes each print's size. */
interface Bed {
  readonly canvas: PressCanvas;
  readonly gl: WebGL2RenderingContext;
}

function openBed(deps: PressDeps): Bed | null {
  const canvas = deps.canvas(1, 1);
  const gl = canvas?.getContext("webgl2", {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    preserveDrawingBuffer: true,
  });
  return canvas && gl ? { canvas, gl } : null;
}

async function printOn(
  { canvas, gl }: Bed,
  density: number,
  draw: Draw,
  deps: PressDeps,
): Promise<string | null> {
  const { width, height } = sizeAt(density);
  canvas.width = width;
  canvas.height = height;
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  draw(gl);
  const blob = await canvas.convertToBlob({ type: "image/png" });
  // a context lost under it (the GPU's process went) reads out as nothing: no print, rather than an empty one
  return gl.isContextLost() ? null : deps.url(blob);
}

export interface Press {
  /** `spec` printed, as an image's address, or null where it cannot be. */
  print(spec: PrintSpec): Promise<string | null>;
}

export function createPress(deps: PressDeps = DEFAULT_DEPS): Press {
  const jobs: Job[] = [];
  let printing = false;

  async function printAll(): Promise<void> {
    printing = true;
    await deps.idle();
    let bed: Bed | null = null;
    while (jobs.length > 0) {
      const job = jobs.pop() as Job;
      const { of, density } = job.spec;
      // its colours are read before any context is asked for
      const lit = of !== "back" && isLitGround(of);
      const draw = lit ? groundOf(of, job, deps) : paperOrBack(job.spec, deps);
      if (draw !== null) bed ??= openBed(deps);
      const url = draw && bed ? printOn(bed, density, draw, deps).catch(() => null) : null;
      job.done(await url);
      if (bed?.gl.isContextLost()) bed = null;
    }
    bed?.gl.getExtension("WEBGL_lose_context")?.loseContext();
    printing = false;
  }

  return {
    async print(spec) {
      const { of } = spec;
      const palette = of !== "back" && of.name === "night" ? await deps.palette(of.seed) : null;
      return new Promise((done) => {
        jobs.push({ spec, palette, done });
        if (!printing) void printAll();
      });
    },
  };
}
