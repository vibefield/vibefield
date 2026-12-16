// @vitest-environment happy-dom

import {
  FREE_FACE_ROOM,
  flatStar,
  loadSparklings,
  SPARK_FRAME,
  SparkFace,
  SparkFaceRenderer,
  type Sparklings,
  type StillFace,
  sparkFaceScale,
  sparkPicture,
  stillKey,
} from "@vibefield/design-kit/spark-face";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { StageToWorker } from "../../design-kit/src/spark-face/gpu/stage-protocol";

// DESIGN.md §2.10 — a face as a picture a host draws (TH-3, 2026-11-19): Godview's views draw a host's
// picture inside their own box, and only from a `data:image/…` URL, so the face reaches them as its still,
// or as the flat star where the faces cannot draw (this window has no WebGPU), free faces edge to edge with
// no room for their props. Never a blank, its palette's colours alone, one drawing with the face the window
// draws, and every still's key in use before TH-3 kept. Since GP-5b (2026-12-03) the still is made by the
// window's faces' worker, so the picture is a promise.

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SVG = "data:image/svg+xml;charset=utf-8,";

let engines: Sparklings;
beforeAll(async () => {
  engines = await loadSparklings();
});

let root: Root | null = null;
let container: HTMLDivElement | null = null;
afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  container?.remove();
  container = null;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const face = (fields: Partial<StillFace> & { readonly seed: number }): StillFace => ({
  status: "ready",
  size: 20,
  framed: true,
  cut: [0, 0, 0],
  ...fields,
});

/** The picture's SVG document, held to be one. */
function svgOf(image: string | undefined): string {
  expect(image?.startsWith(SVG), "an SVG picture").toBe(true);
  return decodeURIComponent((image ?? "").slice(SVG.length));
}

const valuesOf = (svg: string, name: string): string[] =>
  [...svg.matchAll(new RegExp(` ${name}="([^"]*)"`, "gu"))].map((match) => match[1] ?? "");

/** A fresh kit in a window whose faces draw on WebGPU in a worker: the worker a stand-in that hears what the page asks
 * and says what the test tells it. */
async function drawingKit() {
  vi.resetModules();
  const posted: StageToWorker[] = [];
  const workers: { onmessage: ((event: MessageEvent) => void) | null }[] = [];
  vi.stubGlobal(
    "Worker",
    class {
      onmessage: ((event: MessageEvent) => void) | null = null;
      onerror: ((event: ErrorEvent) => void) | null = null;
      constructor() {
        workers.push(this);
      }
      postMessage(message: StageToWorker): void {
        posted.push(message);
      }
      terminate(): void {}
    },
  );
  vi.stubGlobal("OffscreenCanvas", class {});
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { gpu: {} }));
  vi.spyOn(HTMLCanvasElement.prototype, "transferControlToOffscreen").mockImplementation(
    () => ({}) as OffscreenCanvas,
  );
  const kit = await import("@vibefield/design-kit/spark-face");
  return {
    kit,
    /** the stills the page has asked of the worker */
    asked: () => posted.flatMap((message) => (message.type === "stills" ? message.stills : [])),
    say: (data: unknown) => workers[0]?.onmessage?.({ data } as MessageEvent),
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** The face's picture, held to be one. */
async function pictureOf(fields: Partial<StillFace> & { readonly seed: number }) {
  const picture = await sparkPicture(engines, face(fields));
  if (!picture) throw new Error(`no picture for seed ${fields.seed}`);
  return picture;
}

describe("DESIGN.md §2.10 — a face as a picture (TH-3)", () => {
  it("is the flat star where the window has no WebGPU: its disc, its points, two pill eyes", async () => {
    const svg = svgOf((await pictureOf({ seed: 7 })).image);
    const dna = engines.agentDNA(7);
    const shape = flatStar(
      engines.makeBody(dna.seed, dna.body),
      engines.makeEyes(dna.seed, dna.eyes),
      sparkFaceScale(20),
    );
    expect(valuesOf(svg, "d")).toEqual([shape.outline]);
    expect(svg.match(/<circle /gu)).toHaveLength(1);
    expect(valuesOf(svg, "width").slice(1)).toEqual(shape.eyes.map((eye) => String(eye.width)));
  });

  it("wears its palette's colours and nothing else (S-2)", async () => {
    const dna = engines.agentDNA(4211);
    const palette = engines.PALETTES[dna.palette];
    const svg = svgOf((await pictureOf({ seed: 4211, status: "thinking" })).image);
    expect(valuesOf(svg, "stop-color")).toEqual([
      palette?.c[1],
      palette?.c[2],
      palette?.c[3],
      ...(palette?.deep ?? []),
    ]);
    expect(valuesOf(svg, "fill")).toEqual([
      "url(#disc)",
      "url(#body)",
      palette?.c[3],
      palette?.c[3],
    ]);
  });

  it("is the star alone when free, edge to edge in its own box, with no room for its props", async () => {
    const svg = svgOf((await pictureOf({ seed: 7, size: 14, framed: false })).image);
    expect(svg).not.toContain("<circle");
    expect(valuesOf(svg, "width")[0]).toBe("14");
    expect(valuesOf(svg, "viewBox")).toEqual([
      [
        -SPARK_FRAME.frameH,
        -SPARK_FRAME.frameH,
        SPARK_FRAME.frameH * 2,
        SPARK_FRAME.frameH * 2,
      ].join(" "),
    ]);
  });

  it("is a data:image URL that fetches nothing: no reference but the picture's own gradients", async () => {
    const { image } = await pictureOf({ seed: 7 });
    expect(typeof image).toBe("string");
    expect(image).toMatch(/^data:image\//iu);
    const svg = svgOf(image);
    expect(svg).not.toMatch(/href/iu);
    expect(svg.match(/url\(/gu)).toHaveLength(svg.match(/url\(#(?:body|disc)\)/gu)?.length ?? -1);
  });

  it("is the still the faces' worker made where the window can draw, a free face's edge to edge, as a data: URL (GP-5b)", async () => {
    const { kit, asked, say } = await drawingKit();
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    const framed = kit.sparkPicture(engines, face({ seed: 7 }));
    const free = kit.sparkPicture(engines, face({ seed: 7, size: 14, framed: false }));
    await settle();
    // both asked of the worker in one message, edge to edge: no room for a free face's props or a framed one's ring
    expect(
      asked().map(({ face: still, ratio }) => [still.seed, still.size, still.room, ratio]),
    ).toEqual([
      [7, 20, 1, pixelRatio],
      [7, 14, 1, pixelRatio],
    ]);
    for (const { id } of asked())
      say({
        type: "still",
        id,
        picture: new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" }),
      });
    const still = "data:image/png;base64,iVBORw==";
    expect((await framed)?.image).toBe(still);
    expect((await framed)?.key).toBe(
      `still|${["7", "ready", "20", "framed", "0,0,0", pixelRatio, "room=1"].join("|")}`,
    );
    expect((await free)?.image).toBe(still);
    expect((await free)?.key).toBe(
      `still|${["7", "ready", "14", "free", "0,0,0", pixelRatio, "room=1"].join("|")}`,
    );
  });

  it("keeps every still's key in use before TH-3: a face that names no room keys as it did", () => {
    expect(stillKey(face({ seed: 7, size: 40 }), 1)).toBe("7|ready|40|framed|0,0,0|1");
    expect(stillKey(face({ seed: 7, size: 104, framed: false, cut: [1, 1, 1] }), 2)).toBe(
      "7|ready|104|free|255,255,255|2",
    );
    // the default said keys as nothing said; another room keys apart, framed or free (SF-D1: a framed face has one too)
    expect(stillKey(face({ seed: 7, framed: false, room: FREE_FACE_ROOM }), 1)).toBe(
      stillKey(face({ seed: 7, framed: false }), 1),
    );
    expect(stillKey(face({ seed: 7, room: 1 }), 1)).toBe("7|ready|20|framed|0,0,0|1|room=1");
    expect(stillKey(face({ seed: 7, framed: false, room: 1 }), 1)).toBe(
      "7|ready|20|free|0,0,0|1|room=1",
    );
  });

  it("promises the same picture by its key; a new seed, size or frame is a new one, a status not (flat)", async () => {
    const first = await pictureOf({ seed: 7 });
    expect(await pictureOf({ seed: 7 })).toEqual(first);
    const keys = [
      first,
      await pictureOf({ seed: 8 }),
      await pictureOf({ seed: 7, size: 14 }),
      await pictureOf({ seed: 7, framed: false }),
    ].map((picture) => picture.key);
    expect(new Set(keys).size).toBe(4);
    // the flat star draws no status, so a status change re-makes no flat picture
    expect((await pictureOf({ seed: 7, status: "asking" })).key).toBe(first.key);
  });

  it("is the face's own flat drawing: one figure for the face in the window and for its picture", async () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () =>
      root?.render(
        createElement(SparkFaceRenderer, {
          renderer: "flat",
          children: createElement(SparkFace, { seed: 7, status: "ready", size: 20 }),
        }),
      ),
    );
    const drawn = container.querySelector("svg.vf-spark-face-flat");
    const svg = svgOf((await pictureOf({ seed: 7 })).image);
    expect(valuesOf(svg, "d")).toEqual([
      drawn?.querySelector("path.vf-spark-face-star")?.getAttribute("d"),
    ]);
    expect(valuesOf(svg, "viewBox")).toEqual([drawn?.getAttribute("viewBox")]);
    expect(valuesOf(svg, "width").slice(1)).toEqual(
      [...(drawn?.querySelectorAll("rect.vf-spark-face-eye") ?? [])].map((eye) =>
        eye.getAttribute("width"),
      ),
    );
  });
});
