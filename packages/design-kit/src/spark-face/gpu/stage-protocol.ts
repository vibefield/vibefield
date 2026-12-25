import type { SparkRgb } from "../engine";
import type { SparkMood } from "../statuses";
import type { StillFace } from "../stills";

// GP-5b (2026-12-03) — WHAT THE PAGE AND THE FACES' WORKER SAY TO EACH OTHER (DESIGN.md §2.10). One worker a window
// draws every live face, each on a canvas of its own, and makes the stills (`stage-worker.ts`, `stage-core.ts`); the
// page's side is `stage-client.ts`. Both import this module, so it holds the messages' shapes and nothing that runs on
// one side alone: no DOM, no worker global, no GPU.
//
// The page → the worker:
//   mount    a live face's canvas, handed over (`transferControlToOffscreen`), with the face and the pixel ratio
//   feel     the face's new status: it moves to it by the engine's springs
//   ground   the ground behind a framed face, for its cut ring, as its own render read it
//   size     its box (CSS px) or the window's pixel ratio changed
//   show     its canvas is on screen (its own observer says so); hide, it is not
//   unmount  the face left
//   stills   every still asked for in one task: each drawn frozen at 0 and answered as a picture
//   reduced  the person's reduced motion turned on or off
// The worker → the page:
//   ready    the device and the face's pipeline are built: the faces draw
//   refused  they cannot be (no WebGPU in the worker, no adapter, the pipeline refused): the window's faces are flat
//   lost     the device was lost; the worker ends, and the page makes the faces again on a new one
//   drawn    a live face's first frame shows on its canvas, which held nothing until then
//   still    a still's PNG, or null where none could be made

/** A live face as the worker draws it: the face's box in CSS px and the ground behind it. */
export interface StageFace {
  readonly seed: number;
  readonly status: SparkMood;
  readonly size: number;
  readonly framed: boolean;
  readonly cut: SparkRgb;
}

/** One still asked for: its id (the answer names it), the face, and the pixel ratio it is drawn at. */
export interface StageStill {
  readonly id: number;
  readonly face: StillFace;
  readonly ratio: number;
}

export type StageToWorker =
  | {
      readonly type: "mount";
      readonly id: number;
      readonly canvas: OffscreenCanvas;
      readonly face: StageFace;
      readonly ratio: number;
    }
  | { readonly type: "feel"; readonly id: number; readonly status: SparkMood }
  | { readonly type: "ground"; readonly id: number; readonly cut: SparkRgb }
  | { readonly type: "size"; readonly id: number; readonly size: number; readonly ratio: number }
  | { readonly type: "show"; readonly id: number }
  | { readonly type: "hide"; readonly id: number }
  | { readonly type: "unmount"; readonly id: number }
  | { readonly type: "stills"; readonly stills: readonly StageStill[] }
  | { readonly type: "reduced"; readonly reduced: boolean };

export type StageFromWorker =
  | { readonly type: "ready" }
  | { readonly type: "refused"; readonly why: string }
  | { readonly type: "lost"; readonly why: string }
  | { readonly type: "drawn"; readonly id: number }
  | { readonly type: "still"; readonly id: number; readonly picture: Blob | null };

/** The most faces live in a window at once; one more is a still (DESIGN.md §2.10). */
export const STAGE_MAX = 64;

/** The most device px a CSS px a face is drawn at, as the engine caps its canvas (sparks.js `dprCap`). */
export const STAGE_RATIO_CAP = 2;

/** The pixel ratio a face is drawn at: the window's, at most `STAGE_RATIO_CAP`. */
export function stageRatio(devicePixelRatio: number): number {
  return Math.min(devicePixelRatio || 1, STAGE_RATIO_CAP);
}

/** What a message hands over with it: a mount's canvas, which the page can never draw on again. */
export function transfersOf(message: StageToWorker): Transferable[] {
  return message.type === "mount" ? [message.canvas] : [];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/** The worker's word as the page reads it, or null for anything else: a message it does not know is passed over. */
export function readFromWorker(data: unknown): StageFromWorker | null {
  if (!isRecord(data)) return null;
  switch (data["type"]) {
    case "ready":
      return { type: "ready" };
    case "refused":
    case "lost":
      return typeof data["why"] === "string" ? { type: data["type"], why: data["why"] } : null;
    case "drawn":
      return typeof data["id"] === "number" ? { type: "drawn", id: data["id"] } : null;
    case "still": {
      const { id, picture } = data;
      if (typeof id !== "number") return null;
      if (picture !== null && !(typeof Blob === "function" && picture instanceof Blob)) return null;
      return { type: "still", id, picture };
    }
    default:
      return null;
  }
}
