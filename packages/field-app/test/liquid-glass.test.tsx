// @vitest-environment happy-dom
/**
 * The liquid glass (DESIGN.md §5 "The liquid glass"; LG-1, 2026-12-03, rebuilt on a lens model at LG-2a, 2026-12-06):
 * the design kit's `/glass` leaf. The rows: the optics, pure (the slab's shift, every map read inward and inside the
 * piece, the scale, the light's picture lit from the upper left); the registry (one `<svg>` per document, one
 * `<filter>` per size and numbers — the guard, the map, the frost, ONE displacement, ONE colour — and the cost law's
 * walk; the lights, shared and counted); the wearer's rules with a fake ResizeObserver (the plain glass while it moves,
 * the lens and the light once still or from its first frame, a theme's turn re-worn from one watcher, no glass on
 * glass, nothing where the lens cannot be worn, a wearer that leaves lets both go); the document's carrier (LG-2b,
 * 2026-12-06: a carried wearer wears the carried attribute and nothing of the lens's, let go it wears its lens in that
 * task, a carrier taken lets every wearer go, a nested wearer is never offered, a theme's turn reaches the carrier);
 * and the material's sheet and tokens, held to DESIGN.md's numbers.
 *
 * happy-dom draws no 2D canvas and computes no tokens, so the rows hand the registry a canvas that encodes nothing
 * and stand the tokens on the wearer's own style, as the root's cascade stands them in the app.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  acquireLens,
  acquireLight,
  bezelOf,
  GLASS_CARRIED_ATTRIBUTE,
  GLASS_CLASS,
  GLASS_INDEX,
  GLASS_LAMP,
  GLASS_LENS_ATTRIBUTE,
  GLASS_LENS_PROPERTY,
  GLASS_LIGHT_PROPERTY,
  GLASS_PLAIN_ATTRIBUTE,
  GLASS_SETTLE_MS,
  type GlassCarrier,
  type GlassWearer,
  giveGlassCarrier,
  LENS_DENSITY,
  LENS_FLAT,
  LENS_SVG_CLASS,
  type LensSpec,
  LIGHT_DENSITY,
  type LightSpec,
  type LightStrengths,
  largestShift,
  lensMap,
  lightMap,
  refractShift,
  rimLight,
  useGlassLens,
} from "@vibefield/design-kit/glass";
import { act, type CSSProperties, type ReactElement, type ReactNode, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GlassFramePlate, GlassTierPlate } from "../src/design-system/GlassPreview";
import { HeadPlaceView } from "../src/frame/HeadView";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HERE = dirname(fileURLToPath(import.meta.url));
const KIT = join(HERE, "..", "..", "design-kit", "src");
const GLASS_CSS = readFileSync(join(KIT, "glass", "glass.css"), "utf8");
const TOKENS = readFileSync(join(KIT, "tokens.css"), "utf8");
const DESIGN = readFileSync(join(HERE, "..", "..", "..", "DESIGN.md"), "utf8");

/** One pixel of a map: [red, green, blue, alpha]. */
const pixel = (map: Uint8ClampedArray, width: number, x: number, y: number): number[] => {
  const at = (y * width + x) * 4;
  return [map[at] ?? -1, map[at + 1] ?? -1, map[at + 2] ?? -1, map[at + 3] ?? -1];
};

/** The starting numbers (DESIGN.md §5): the slab and its bezel, and the light's two strengths by day. */
const SLAB = { thickness: 22, bezel: 16 } as const;
const DAY_LIGHT: LightStrengths = { highlight: 1, shade: 0.12 };

/** A rounded rectangle's signed distance (negative inside), written apart from the kit's, p from its top left. */
const outside = (w: number, h: number, r: number, x: number, y: number): number => {
  const qx = Math.abs(x - w / 2) - (w / 2 - r);
  const qy = Math.abs(y - h / 2) - (h / 2 - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
};
/** Its outward normal by central differences. */
const normal = (w: number, h: number, r: number, x: number, y: number): [number, number] => {
  const e = 1e-3;
  const gx = (outside(w, h, r, x + e, y) - outside(w, h, r, x - e, y)) / (2 * e);
  const gy = (outside(w, h, r, x, y + e) - outside(w, h, r, x, y - e)) / (2 * e);
  const length = Math.hypot(gx, gy) || 1;
  return [gx / length, gy / length];
};

/** The four pieces' shapes, and a rounded rectangle: [width, height, radius]. */
const SHAPES = [
  ["circle", 40, 40, 20],
  ["pill", 132, 40, 20],
  ["line", 300, 52, 26],
  ["rounded rectangle", 200, 100, 22],
] as const;

describe("the optics (glass-optics.ts, pure): one slab of glass, read only inward", () => {
  it("shifts nothing at or outside the rim, nothing from the bezel's inner edge in, and something between", () => {
    const { thickness, bezel } = SLAB;
    for (const depth of [-20, -1, -0.01, 0]) expect(refractShift(depth, bezel, thickness)).toBe(0);
    for (const depth of [bezel, bezel + 0.01, bezel + 5, 400]) {
      expect(refractShift(depth, bezel, thickness)).toBe(0);
    }
    for (let depth = 0.25; depth < bezel; depth += 0.25) {
      expect(refractShift(depth, bezel, thickness), String(depth)).toBeGreaterThan(0);
    }
    // the most is half a pixel in, 10.7 at the starting numbers (DESIGN.md §5)
    expect(largestShift(bezel, thickness)).toBeCloseTo(10.71, 2);
    expect(refractShift(0.5, bezel, thickness)).toBeGreaterThan(refractShift(4, bezel, thickness));
    expect(refractShift(4, bezel, thickness)).toBeGreaterThan(refractShift(12, bezel, thickness));
    // glass's index and the lamp are the model's
    expect(GLASS_INDEX).toBe(1.5);
    expect(Math.hypot(GLASS_LAMP.x, GLASS_LAMP.y)).toBeCloseTo(1, 12);
    expect(GLASS_LAMP.x).toBeLessThan(0);
    expect(GLASS_LAMP.y).toBeLessThan(0);
  });

  for (const [name, w, h, r] of SHAPES) {
    it(`maps a ${name} (${w} × ${h}, corners ${r}) at a pixel to the CSS pixel, every read inward and inside it`, () => {
      const map = lensMap(w, h, r, SLAB.bezel, SLAB.thickness);
      expect([map.width, map.height, map.bytes.length]).toEqual([w, h, w * h * 4]);
      const bezel = Math.min(SLAB.bezel, r);
      // scale is twice the largest shift, and the channels span it
      expect(map.scale).toBeCloseTo(2 * largestShift(bezel, SLAB.thickness), 12);
      let widest = 0;
      let bent = 0;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const [red = 0, green = 0, blue, alpha] = pixel(map.bytes, w, x, y);
          expect([blue, alpha]).toEqual([LENS_FLAT, 255]);
          const vx = red - LENS_FLAT;
          const vy = green - LENS_FLAT;
          widest = Math.max(widest, Math.abs(vx), Math.abs(vy));
          const px = x + 0.5;
          const py = y + 0.5;
          const depth = -outside(w, h, r, px, py);
          // outside the piece, and from the bezel's inner edge in, nothing is read
          if (depth <= 0 || depth >= bezel) {
            expect([vx, vy], `${x},${y}`).toEqual([0, 0]);
            continue;
          }
          if (vx === 0 && vy === 0) continue;
          bent += 1;
          // inward: against the rim's outward normal
          const [nx, ny] = normal(w, h, r, px, py);
          expect(vx * nx + vy * ny, `${x},${y}`).toBeLessThanOrEqual(0);
          // and what is read lies inside the piece, where the backdrop has pixels
          const readX = px + (vx / 255) * map.scale;
          const readY = py + (vy / 255) * map.scale;
          expect(outside(w, h, r, readX, readY), `${x},${y}`).toBeLessThan(0);
        }
      }
      expect(widest).toBe(127);
      expect(bent).toBeGreaterThan(0);
      // the flat middle reads nothing
      expect(pixel(map.bytes, w, Math.floor(w / 2), Math.floor(h / 2))).toEqual([
        128, 128, 128, 255,
      ]);
    });
  }

  it("is symmetric: left against right and top against foot, to the rounding of a byte", () => {
    for (const [, w, h, r] of SHAPES) {
      const { bytes } = lensMap(w, h, r, SLAB.bezel, SLAB.thickness);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const [red = 0, green = 0] = pixel(bytes, w, x, y);
          const [mirrorRed = 0, sameGreen = 0] = pixel(bytes, w, w - 1 - x, y);
          expect(Math.abs(red - 128 + (mirrorRed - 128))).toBeLessThanOrEqual(1);
          expect(Math.abs(green - sameGreen)).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it("takes the bezel as the corner's radius where that is smaller, holds the radius to half the shorter side, and bends nothing with square corners", () => {
    const corner = (radius: number, bezel: number) =>
      lensMap(80, 40, radius, bezel, SLAB.thickness);
    expect(corner(8, 16)).toEqual(corner(8, 8));
    expect(corner(8, 16).scale).toBeCloseTo(2 * largestShift(8, SLAB.thickness), 12);
    expect(bezelOf(8, 16)).toBe(8);
    expect(bezelOf(26, 16)).toBe(16);
    expect(lensMap(40, 40, 99, 16, 22)).toEqual(lensMap(40, 40, 20, 16, 22));
    const square = corner(0, 16);
    expect(square.scale).toBe(0);
    expect(square.bytes.every((byte, at) => byte === (at % 4 === 3 ? 255 : 128))).toBe(true);
    expect(lensMap(0, 40, 20, 16, 22).bytes).toHaveLength(0);
  });
});

/** How lit a pixel of the light's picture is: its white share of its alpha (straight alpha). */
const litAt = (map: Uint8ClampedArray, width: number, x: number, y: number): number => {
  const [value = 0, , , alpha = 0] = pixel(map, width, x, y);
  return (value / 255) * (alpha / 255);
};

describe("the light's picture (glass-optics.ts, pure): the same slab, lit from the upper left", () => {
  it("is drawn at two pixels to the CSS pixel, white where lit and black where shaded", () => {
    const light = lightMap(300, 52, 26, SLAB.bezel, DAY_LIGHT);
    expect(LIGHT_DENSITY).toBe(2);
    expect(LENS_DENSITY).toBe(1);
    expect([light.width, light.height, light.bytes.length]).toEqual([600, 104, 600 * 104 * 4]);
    for (let at = 0; at < light.bytes.length; at += 4) {
      expect(light.bytes[at]).toBe(light.bytes[at + 1]);
      expect(light.bytes[at + 1]).toBe(light.bytes[at + 2]);
    }
  });

  it("is lit most where the rim faces the lamp, less where it faces away, least side-on", () => {
    // a 40 circle at 2 px to the CSS px: the rim's pixels a quarter of a CSS px in, toward, away from and across the lamp
    const light = lightMap(40, 40, 20, SLAB.bezel, DAY_LIGHT);
    const at = (dx: number, dy: number): number =>
      litAt(light.bytes, 80, Math.floor(40 + dx * 39.5), Math.floor(40 + dy * 39.5));
    const toward = at(GLASS_LAMP.x, GLASS_LAMP.y);
    const away = at(-GLASS_LAMP.x, -GLASS_LAMP.y);
    const across = at(-GLASS_LAMP.y, GLASS_LAMP.x);
    expect(toward).toBeGreaterThan(0.9);
    expect(away).toBeLessThan(toward);
    expect(away).toBeGreaterThan(0.3);
    expect(across).toBeLessThan(away);
    expect(across).toBeGreaterThan(0);
    // the same at the light's own sums: a hairline toward the lamp at full strength, a weaker one away
    const rim = (nx: number, ny: number) => rimLight(0, nx, ny, 16, DAY_LIGHT).lit;
    expect(rim(GLASS_LAMP.x, GLASS_LAMP.y)).toBe(1);
    expect(rim(-GLASS_LAMP.x, -GLASS_LAMP.y)).toBeLessThan(1);
    expect(rim(-GLASS_LAMP.x, -GLASS_LAMP.y)).toBeGreaterThan(rim(-GLASS_LAMP.y, GLASS_LAMP.x));
  });

  it("shades softly inside the rim, more facing away, and scales with its two strengths", () => {
    const inside = (nx: number, ny: number, strengths = DAY_LIGHT) =>
      rimLight(8, nx, ny, 16, strengths);
    expect(inside(GLASS_LAMP.x, GLASS_LAMP.y).shaded).toBeGreaterThan(0);
    expect(inside(-GLASS_LAMP.x, -GLASS_LAMP.y).shaded).toBeGreaterThan(
      inside(GLASS_LAMP.x, GLASS_LAMP.y).shaded,
    );
    expect(inside(-1, 0, { highlight: 1, shade: 0.24 }).shaded).toBeCloseTo(
      2 * inside(-1, 0).shaded,
      12,
    );
    expect(rimLight(3, 0, -1, 16, { highlight: 0.5, shade: 0 }).lit).toBeCloseTo(
      rimLight(3, 0, -1, 16, { highlight: 1, shade: 0 }).lit / 2,
      12,
    );
  });

  for (const [name, w, h, r] of SHAPES) {
    it(`leaves the flat middle of a ${name} and everything past its rim untouched`, () => {
      const light = lightMap(w, h, r, SLAB.bezel, DAY_LIGHT);
      const bezel = Math.min(SLAB.bezel, r);
      let drawn = 0;
      for (let y = 0; y < light.height; y++) {
        for (let x = 0; x < light.width; x++) {
          const alpha = pixel(light.bytes, light.width, x, y)[3] ?? -1;
          const depth = -outside(w, h, r, (x + 0.5) / 2, (y + 0.5) / 2);
          // past the rim by more than ¾ of a CSS px, or in from 90% of the bezel: nothing
          if (depth < -0.75 || depth >= 0.9 * bezel) expect(alpha, `${x},${y}`).toBe(0);
          if (alpha > 0) drawn += 1;
        }
      }
      expect(drawn).toBeGreaterThan(0);
      // the very corner of the box lies outside every rounded shape
      expect(pixel(light.bytes, light.width, 0, 0)[3]).toBe(0);
      expect(pixel(light.bytes, light.width, light.width >> 1, light.height >> 1)[3]).toBe(0);
    });
  }
});

/** DESIGN.md §5's lens numbers by day and by night, as a wearer reads them off its tokens. */
const DAY_NUMBERS = {
  thickness: 22,
  bezel: 16,
  blur: 4,
  saturate: 1.5,
  brightness: 1.04,
  floor: 0.38,
  ceiling: null,
} as const;
const NIGHT_NUMBERS = { ...DAY_NUMBERS, brightness: 0.9, floor: null, ceiling: 0.4 } as const;
const spec = (
  width: number,
  height: number,
  radius: number,
  numbers: Omit<LensSpec, "width" | "height" | "radius"> = DAY_NUMBERS,
): LensSpec => ({ width, height, radius, ...numbers });
const lightSpec = (
  width: number,
  height: number,
  radius: number,
  strengths: LightStrengths = DAY_LIGHT,
): LightSpec => ({ width, height, radius, bezel: 16, ...strengths });

/** The ids the registry gives those numbers, as the rows below expect them. */
const DAY_ID = "22-16-4-1_5-1_04-0_38-n";
const NIGHT_ID = "22-16-4-1_5-0_9-n-0_4";
const lensId = (size: string, numbers = DAY_ID): string => `vf-glass-lens-${size}-${numbers}`;

/** A 2D canvas that encodes nothing: the bytes are put, and a data URL that names the canvas's size comes back. */
let encoded = 0;
let encodedSizes: string[] = [];
function standInCanvas(): void {
  encoded = 0;
  encodedSizes = [];
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    return {
      createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
      putImageData: () => {
        encoded += 1;
      },
    } as unknown as CanvasRenderingContext2D;
  } as unknown as HTMLCanvasElement["getContext"]);
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    encodedSizes.push(`${this.width}x${this.height}`);
    return `data:image/png;base64,${this.width}x${this.height}`;
  });
}

const lensSvgs = (): NodeListOf<SVGSVGElement> =>
  document.querySelectorAll<SVGSVGElement>(`svg.${LENS_SVG_CLASS}`);
const filters = (): string[] =>
  [...document.querySelectorAll(`svg.${LENS_SVG_CLASS} filter`)].map((filter) => filter.id);
const filterOf = (id: string | undefined): Element[] => [
  ...(document.getElementById(id ?? "")?.children ?? []),
];
const tags = (steps: Element[]): string[] => steps.map((step) => step.tagName.toLowerCase());
const attributes = (step: Element | undefined, ...names: string[]): (string | null)[] =>
  names.map((name) => step?.getAttribute(name) ?? null);

/** The colour's matrix (DESIGN.md §5): the saturation with the brightness folded in, as `feColorMatrix` spells it. */
const colourMatrix = (saturate: number, brightness: number): string => {
  const c = saturate;
  const rows = [
    [0.213 + 0.787 * c, 0.715 - 0.715 * c, 0.072 - 0.072 * c],
    [0.213 - 0.213 * c, 0.715 + 0.285 * c, 0.072 - 0.072 * c],
    [0.213 - 0.213 * c, 0.715 - 0.715 * c, 0.072 + 0.928 * c],
  ];
  return `${rows.map((row) => `${row.map((v) => (v * brightness).toFixed(4)).join(" ")} 0 0`).join(" ")} 0 0 0 1 0`;
};

/** The primitives that read no input of their own. */
const SOURCES = new Set(["feimage", "feflood", "feturbulence"]);
/** The primitives that read a second input. */
const TWO_INPUTS = new Set(["fecomposite", "fedisplacementmap", "feblend"]);

/** Rule 4's walk (DESIGN.md §5 "The cost law"): how many primitives read each result. A primitive with no `in` reads
 * the one before it (the backdrop for the first), as SVG says; a result is the primitive's own name, or its place. */
function readers(steps: Element[]): Map<string, number> {
  const counts = new Map<string, number>();
  const read = (name: string): void => {
    counts.set(name, (counts.get(name) ?? 0) + 1);
  };
  const named = (step: Element, at: number): string => step.getAttribute("result") ?? `#${at}`;
  for (const [at, step] of steps.entries()) {
    const tag = step.tagName.toLowerCase();
    if (SOURCES.has(tag)) continue;
    const before = steps[at - 1];
    read(
      step.getAttribute("in") ?? (before === undefined ? "SourceGraphic" : named(before, at - 1)),
    );
    if (TWO_INPUTS.has(tag)) {
      const second = step.getAttribute("in2");
      expect(second, `${tag} at ${at} names its second input`).not.toBeNull();
      read(second ?? "");
    }
  }
  return counts;
}

describe("the lenses (lens-registry.ts): one <svg> per document, one <filter> per size and numbers, counted", () => {
  beforeEach(standInCanvas);
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("makes ONE chain by day — the guard's floor, the map's image, the frost, one displacement, one colour — in the page's pixels", () => {
    const lens = acquireLens(document, spec(300, 52, 26));
    expect(lens?.id).toBe(lensId("300x52r26"));
    expect(lensSvgs()).toHaveLength(1);
    const svg = lensSvgs()[0];
    expect(attributes(svg, "width", "height", "aria-hidden")).toEqual(["0", "0", "true"]);
    const filter = svg?.querySelector("filter");
    expect(
      attributes(filter ?? undefined, "primitiveUnits", "color-interpolation-filters", "width"),
    ).toEqual(["userSpaceOnUse", "sRGB", "100%"]);
    const steps = filterOf(lens?.id);
    expect(tags(steps)).toEqual([
      "fecolormatrix",
      "fecomponenttransfer",
      "fecomposite",
      "feimage",
      "fegaussianblur",
      "fedisplacementmap",
      "fecolormatrix",
    ]);
    const [luminance, lift, lifted, image, frost, bend, colour] = steps;
    // the guard reads the backdrop: its luminance, lifted 85% of the way to the floor where darker, added back
    expect(attributes(luminance, "in", "type")).toEqual(["SourceGraphic", "matrix"]);
    expect(luminance?.getAttribute("values")).toBe(
      "0.213 0.715 0.072 0 0 0.213 0.715 0.072 0 0 0.213 0.715 0.072 0 0 0 0 0 1 0",
    );
    expect(lift?.getAttribute("in")).toBe(luminance?.getAttribute("result"));
    const funcs = [...(lift?.children ?? [])];
    expect(tags(funcs)).toEqual(["fefuncr", "fefuncg", "fefuncb"]);
    for (const func of funcs) {
      expect(attributes(func, "type", "slope")).toEqual(["linear", "-0.85"]);
      expect(Number(func.getAttribute("intercept"))).toBeCloseTo(0.85 * 0.38, 10);
    }
    expect(attributes(lifted, "in", "in2", "operator", "k1", "k2", "k3", "k4")).toEqual([
      "SourceGraphic",
      lift?.getAttribute("result") ?? "",
      "arithmetic",
      "0",
      "1",
      "1",
      "0",
    ]);
    // the map at one pixel to the CSS pixel, the frost of the guarded backdrop, one bending at twice the most shift
    expect(image?.getAttribute("href")).toBe("data:image/png;base64,300x52");
    expect(attributes(image, "x", "y", "width", "height", "preserveAspectRatio")).toEqual([
      "0",
      "0",
      "300",
      "52",
      "none",
    ]);
    expect(attributes(frost, "in", "stdDeviation")).toEqual([
      lifted?.getAttribute("result") ?? "",
      "4",
    ]);
    expect(attributes(bend, "in", "in2", "xChannelSelector", "yChannelSelector")).toEqual([
      frost?.getAttribute("result") ?? "",
      image?.getAttribute("result") ?? "",
      "R",
      "G",
    ]);
    expect(Number(bend?.getAttribute("scale"))).toBeCloseTo(lensMap(300, 52, 26, 16, 22).scale, 10);
    // one colour matrix: the saturation with the brightness folded in
    expect(attributes(colour, "in", "type", "values")).toEqual([
      bend?.getAttribute("result") ?? "",
      "matrix",
      colourMatrix(1.5, 1.04),
    ]);
    lens?.release();
  });

  it("guards by night with the ceiling instead — what is brighter dimmed by 85% of its excess, multiplied", () => {
    const lens = acquireLens(document, spec(40, 40, 20, NIGHT_NUMBERS));
    expect(lens?.id).toBe(lensId("40x40r20", NIGHT_ID));
    const steps = filterOf(lens?.id);
    expect(tags(steps).slice(0, 3)).toEqual([
      "fecolormatrix",
      "fecomponenttransfer",
      "fecomposite",
    ]);
    const [, dim, dimmed, , , , colour] = steps;
    for (const func of dim?.children ?? []) {
      expect(attributes(func, "type", "slope")).toEqual(["linear", "-0.85"]);
      expect(Number(func.getAttribute("intercept"))).toBeCloseTo(1 + 0.85 * 0.4, 10);
    }
    expect(attributes(dimmed, "in", "operator", "k1", "k2", "k3", "k4")).toEqual([
      "SourceGraphic",
      "arithmetic",
      "1",
      "0",
      "0",
      "0",
    ]);
    expect(colour?.getAttribute("values")).toBe(colourMatrix(1.5, 0.9));
    lens?.release();
  });

  it("has no guard at all when both its tokens are none, and lifts then dims when both are set", () => {
    const bare = acquireLens(document, spec(40, 40, 20, { ...DAY_NUMBERS, floor: null }));
    expect(bare?.id).toBe(lensId("40x40r20", "22-16-4-1_5-1_04-n-n"));
    const steps = filterOf(bare?.id);
    expect(tags(steps)).toEqual([
      "feimage",
      "fegaussianblur",
      "fedisplacementmap",
      "fecolormatrix",
    ]);
    expect(steps[1]?.getAttribute("in")).toBe("SourceGraphic");
    const both = acquireLens(document, spec(40, 40, 20, { ...DAY_NUMBERS, ceiling: 0.9 }));
    const guarded = filterOf(both?.id);
    expect(tags(guarded).slice(0, 6)).toEqual([
      "fecolormatrix",
      "fecomponenttransfer",
      "fecomposite",
      "fecolormatrix",
      "fecomponenttransfer",
      "fecomposite",
    ]);
    // the dimming reads the lifted backdrop, and the frost the dimmed
    expect(guarded[5]?.getAttribute("in")).toBe(guarded[2]?.getAttribute("result"));
    expect(guarded[3]?.getAttribute("in")).toBe("SourceGraphic");
    expect(guarded[7]?.getAttribute("in")).toBe(guarded[5]?.getAttribute("result"));
    bare?.release();
    both?.release();
  });

  // DESIGN.md §5 "The cost law": a filter reaches the compositor as a tree, so a result read twice is worked twice
  it("holds the cost law: no result but the backdrop is read by two primitives, and a lens bends once", () => {
    const sets = [
      DAY_NUMBERS,
      NIGHT_NUMBERS,
      { ...DAY_NUMBERS, floor: null },
      { ...DAY_NUMBERS, ceiling: 0.9 },
    ];
    for (const numbers of sets) {
      for (const [w, h, r] of [
        [300, 52, 26],
        [40, 40, 20],
        [132, 40, 20],
      ] as const) {
        const lens = acquireLens(document, spec(w, h, r, numbers));
        const steps = filterOf(lens?.id);
        for (const [result, count] of readers(steps)) {
          if (result !== "SourceGraphic") expect(count, `${lens?.id}: ${result}`).toBe(1);
        }
        expect(tags(steps).filter((tag) => tag === "fedisplacementmap")).toHaveLength(1);
        expect(tags(steps).at(-1)).toBe("fecolormatrix");
        lens?.release();
      }
    }
    // the walk itself catches a second reader
    const step = (name: string, attributes: Record<string, string>): Element => {
      const made = document.createElementNS("http://www.w3.org/2000/svg", name);
      for (const [key, value] of Object.entries(attributes)) made.setAttribute(key, value);
      return made;
    };
    const twice = [
      step("feGaussianBlur", { in: "SourceGraphic", result: "soft" }),
      step("feOffset", {}),
      step("feBlend", { in: "soft", in2: "SourceGraphic" }),
    ];
    expect(readers(twice).get("soft")).toBe(2);
  });

  it("makes a size once and shares it, counting its wearers; the last to let go removes it, and the <svg> with the last lens", () => {
    const first = acquireLens(document, spec(40, 40, 20));
    const second = acquireLens(document, spec(40.2, 39.8, 20));
    expect(second?.id).toBe(first?.id);
    expect(encoded).toBe(1);
    expect(filters()).toEqual([first?.id]);
    const pill = acquireLens(document, spec(221, 40, 20));
    expect(filters()).toEqual([first?.id, pill?.id]);
    first?.release();
    first?.release(); // a second call does nothing: the circle's other wearer still holds it
    expect(filters()).toEqual([first?.id, pill?.id]);
    second?.release();
    expect(filters()).toEqual([pill?.id]);
    expect(lensSvgs()).toHaveLength(1);
    pill?.release();
    expect(filters()).toEqual([]);
    expect(lensSvgs()).toHaveLength(0);
    // made again from nothing when a wearer comes back
    const again = acquireLens(document, spec(40, 40, 20));
    expect(filters()).toEqual([again?.id]);
    expect(encoded).toBe(3);
    again?.release();
  });

  it("leaves a pill that passed through many sizes no pile", () => {
    let held = acquireLens(document, spec(100, 40, 20));
    for (let width = 101; width < 160; width++) {
      const next = acquireLens(document, spec(width, 40, 20));
      held?.release();
      held = next;
    }
    expect(filters()).toEqual([held?.id]);
    held?.release();
    expect(lensSvgs()).toHaveLength(0);
  });

  it("makes a lens per set of numbers, so a size made under the other theme's tokens is never mistaken for it", () => {
    const day = acquireLens(document, spec(40, 40, 20));
    const night = acquireLens(document, spec(40, 40, 20, NIGHT_NUMBERS));
    const other = acquireLens(document, spec(40, 40, 20, { ...DAY_NUMBERS, thickness: 30 }));
    expect(new Set([day?.id, night?.id, other?.id]).size).toBe(3);
    expect(filters()).toHaveLength(3);
    day?.release();
    night?.release();
    other?.release();
  });

  it("makes nothing for a box under a pixel, or where the document has no 2D canvas", () => {
    expect(acquireLens(document, spec(0.4, 40, 20))).toBeNull();
    expect(acquireLight(document, lightSpec(40, 0.4, 20))).toBeNull();
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null);
    expect(acquireLens(document, spec(40, 40, 20))).toBeNull();
    expect(acquireLight(document, lightSpec(40, 40, 20))).toBeNull();
    expect(lensSvgs()).toHaveLength(0);
  });
});

describe("the lights (lens-registry.ts): the rim's picture per size and numbers, shared and counted", () => {
  beforeEach(standInCanvas);
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("draws the picture at two pixels to the CSS pixel, once per size and numbers, and shares it", () => {
    const first = acquireLight(document, lightSpec(300, 52, 26));
    expect(first?.url).toBe("data:image/png;base64,600x104");
    expect(encodedSizes).toEqual(["600x104"]);
    const second = acquireLight(document, lightSpec(300.3, 51.8, 26));
    expect(second?.url).toBe(first?.url);
    expect(encoded).toBe(1);
    // the night's numbers are another picture
    const night = acquireLight(document, lightSpec(300, 52, 26, { highlight: 0.55, shade: 0.28 }));
    expect(encoded).toBe(2);
    // lights live in no <svg>: a light is a picture, not a filter
    expect(lensSvgs()).toHaveLength(0);
    first?.release();
    first?.release();
    second?.release();
    night?.release();
    // let go with its last wearer: the next asks draw it again
    acquireLight(document, lightSpec(300, 52, 26))?.release();
    expect(encoded).toBe(3);
  });
});

// ── the wearer's rules ────────────────────────────────────────────────────────────────────────────────────────────

const observed = new Map<Element, ResizeObserverCallback>();
class FakeResizeObserver {
  readonly callback: ResizeObserverCallback;
  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
  }
  observe(element: Element): void {
    observed.set(element, this.callback);
  }
  unobserve(element: Element): void {
    observed.delete(element);
  }
  disconnect(): void {
    for (const [element, callback] of observed)
      if (callback === this.callback) observed.delete(element);
  }
}

/** The MutationObservers made on the document's root, and how many of them still watch it. */
let rootWatchers = 0;
let rootWatching = 0;
const RealMutationObserver = globalThis.MutationObserver;
class CountingMutationObserver extends RealMutationObserver {
  #onRoot = false;
  override observe(target: Node, options?: MutationObserverInit): void {
    if (target === document.documentElement && !this.#onRoot) {
      this.#onRoot = true;
      rootWatchers += 1;
      rootWatching += 1;
    }
    super.observe(target, options);
  }
  override disconnect(): void {
    if (this.#onRoot) rootWatching -= 1;
    this.#onRoot = false;
    super.disconnect();
  }
}

/** The browser says the element's border box is now `width × height`. */
function resize(element: Element, width: number, height: number): void {
  const callback = observed.get(element);
  if (callback === undefined) throw new Error("not observed");
  act(() => {
    callback(
      [{ target: element, borderBoxSize: [{ inlineSize: width, blockSize: height }] }] as never,
      {} as ResizeObserver,
    );
  });
}

let supports = true;
let root: Root | null = null;
let host: HTMLElement;

/** The tokens and the corner as the cascade stands them on a wearer, by day and by night (tokens.css). */
const DAY_TOKENS = {
  "--vf-glass-blur": "4px",
  "--vf-glass-thickness": "22px",
  "--vf-glass-bezel": "16px",
  "--vf-glass-saturate": "1.5",
  "--vf-glass-brightness": "1.04",
  "--vf-glass-guard-floor": "0.38",
  "--vf-glass-guard-ceiling": "none",
  "--vf-glass-highlight": "1",
  "--vf-glass-shade": "0.12",
} as const;
const NIGHT_TOKENS = {
  ...DAY_TOKENS,
  "--vf-glass-brightness": "0.9",
  "--vf-glass-guard-floor": "none",
  "--vf-glass-guard-ceiling": "0.4",
  "--vf-glass-highlight": "0.55",
  "--vf-glass-shade": "0.28",
} as const;
const WEARER_STYLE = { borderRadius: "20px", ...DAY_TOKENS } as CSSProperties;

/** The theme turns as the app turns it (theme.ts: the root's `dark` class), the cascade standing the new tokens. */
async function turnTheme(night: boolean, ...ids: string[]): Promise<void> {
  await act(async () => {
    for (const id of ids) {
      for (const [name, value] of Object.entries(night ? NIGHT_TOKENS : DAY_TOKENS)) {
        $(id).style.setProperty(name, value);
      }
    }
    document.documentElement.classList.toggle("dark", night);
    await Promise.resolve();
  });
}

function Wearer({ id, children }: { id: string; children?: ReactNode }): ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  useGlassLens(ref);
  return (
    <div ref={ref} id={id} className={GLASS_CLASS} style={WEARER_STYLE}>
      {children}
    </div>
  );
}

function mount(node: ReactElement): void {
  root = createRoot(host);
  act(() => root?.render(node));
}

const $ = (id: string): HTMLElement => {
  const element = document.getElementById(id);
  if (element === null) throw new Error(`no #${id}`);
  return element;
};
const lensOn = (id: string): string | null =>
  $(id).hasAttribute(GLASS_LENS_ATTRIBUTE)
    ? $(id).style.getPropertyValue(GLASS_LENS_PROPERTY)
    : null;
const lightOn = (id: string): string | null =>
  $(id).hasAttribute(GLASS_LENS_ATTRIBUTE)
    ? $(id).style.getPropertyValue(GLASS_LIGHT_PROPERTY)
    : null;
const plainOn = (id: string): boolean => $(id).hasAttribute(GLASS_PLAIN_ATTRIBUTE);
const wait = (ms: number): void => {
  act(() => vi.advanceTimersByTime(ms));
};
const lensUrl = (size: string, numbers = DAY_ID): string => `url(#${lensId(size, numbers)})`;
const lightUrl = (w: number, h: number): string => `url("data:image/png;base64,${2 * w}x${2 * h}")`;

/** The border box the layout gives each element at mount, by id, as a browser answers `offsetWidth`/`offsetHeight`
 * (happy-dom lays nothing out, so an element not named here is 0 × 0). */
const laidOut = new Map<string, readonly [number, number]>();
function standLayout(): void {
  laidOut.clear();
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return laidOut.get(this.id)?.[0] ?? 0;
  });
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return laidOut.get(this.id)?.[1] ?? 0;
  });
}

/** A window a wearer stands in: fake timers and observers, the browser's support, the layout the rows give. */
function standWearerWindow(): void {
  vi.useFakeTimers();
  standInCanvas();
  supports = true;
  rootWatchers = 0;
  rootWatching = 0;
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  vi.stubGlobal("MutationObserver", CountingMutationObserver);
  vi.stubGlobal("CSS", {
    supports: (property: string, value?: string) =>
      supports && property === "backdrop-filter" && value === "url(#a)",
  });
  standLayout();
  host = document.createElement("div");
  document.body.append(host);
}

function clearWearerWindow(): void {
  act(() => root?.unmount());
  root = null;
  observed.clear();
  document.documentElement.classList.remove("dark");
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
}

describe("a wearer (use-glass-lens.ts): the plain glass while it moves, the lens and the light once still", () => {
  beforeEach(standWearerWindow);
  afterEach(clearWearerWindow);

  // LG-1g — a piece that mounts at a size is not moving: it wears its lens from its first frame
  it("wears the lens and the light for the size it mounts at from its first frame, before any timer runs", () => {
    laidOut.set("line", [300, 52]);
    mount(<Wearer id="line" />);
    expect(lensOn("line")).toBe(lensUrl("300x52r20"));
    expect(lightOn("line")).toBe(lightUrl(300, 52));
    expect(plainOn("line")).toBe(false);
    expect(filters()).toEqual([lensId("300x52r20")]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("leaves that lens on when the observer first reports the size it was just given, and arms no timer", () => {
    laidOut.set("line", [300, 52]);
    mount(<Wearer id="line" />);
    resize($("line"), 300, 52);
    expect(lensOn("line")).toBe(lensUrl("300x52r20"));
    expect(vi.getTimerCount()).toBe(0);
    // a fractional border box that rounds to the lens's size is that size
    resize($("line"), 300.4, 51.6);
    expect(lensOn("line")).toBe(lensUrl("300x52r20"));
    expect(vi.getTimerCount()).toBe(0);
    // the map and the light, each drawn once
    expect(encodedSizes).toEqual(["300x52", "600x104"]);
  });

  it("wears the plain glass the moment its size moves — no lens, no light — and the new size's once it has held still", () => {
    laidOut.set("pill", [120, 40]);
    mount(<Wearer id="pill" />);
    resize($("pill"), 140, 40);
    expect(lensOn("pill")).toBeNull();
    expect(plainOn("pill")).toBe(true);
    expect($("pill").style.getPropertyValue(GLASS_LENS_PROPERTY)).toBe("");
    expect($("pill").style.getPropertyValue(GLASS_LIGHT_PROPERTY)).toBe("");
    expect(filters()).toEqual([]);
    // still moving: each change puts the settle off again
    wait(GLASS_SETTLE_MS - 1);
    resize($("pill"), 150, 40);
    wait(GLASS_SETTLE_MS - 1);
    expect(plainOn("pill")).toBe(true);
    expect(lensOn("pill")).toBeNull();
    wait(1);
    expect(lensOn("pill")).toBe(lensUrl("150x40r20"));
    expect(lightOn("pill")).toBe(lightUrl(150, 40));
    expect(plainOn("pill")).toBe(false);
    expect(filters()).toEqual([lensId("150x40r20")]);
  });

  it("gives a piece mounted at no size its lens by the settle, once it has one", () => {
    mount(<Wearer id="line" />);
    expect(lensOn("line")).toBeNull();
    expect(plainOn("line")).toBe(false);
    expect(lensSvgs()).toHaveLength(0);
    resize($("line"), 0, 0);
    wait(GLASS_SETTLE_MS);
    expect(lensOn("line")).toBeNull();
    resize($("line"), 300, 52);
    expect(plainOn("line")).toBe(true);
    wait(GLASS_SETTLE_MS);
    expect(lensOn("line")).toBe(lensUrl("300x52r20"));
    expect(plainOn("line")).toBe(false);
  });

  it("re-wears every wearer when the theme turns: the new theme's lens and light in the same frame, from ONE watcher per document", async () => {
    laidOut.set("left", [40, 40]);
    laidOut.set("right", [40, 40]);
    laidOut.set("line", [300, 52]);
    mount(
      <>
        <Wearer id="left" />
        <Wearer id="right" />
        <Wearer id="line" />
      </>,
    );
    expect(rootWatchers).toBe(1);
    expect(filters()).toEqual([lensId("40x40r20"), lensId("300x52r20")]);
    const dayLight = lightOn("left");
    await turnTheme(true, "left", "right", "line");
    // no settle: the turn is worn before the next frame, and the day's lenses are let go
    expect(vi.getTimerCount()).toBe(0);
    expect(lensOn("left")).toBe(lensUrl("40x40r20", NIGHT_ID));
    expect(lensOn("right")).toBe(lensOn("left"));
    expect(lensOn("line")).toBe(lensUrl("300x52r20", NIGHT_ID));
    expect(filters()).toEqual([lensId("40x40r20", NIGHT_ID), lensId("300x52r20", NIGHT_ID)]);
    expect(lightOn("left")).toBe(lightUrl(40, 40));
    expect(plainOn("left")).toBe(false);
    // the night's light is another picture: two sizes, drawn again
    expect(encoded).toBe(8);
    expect(dayLight).not.toBeNull();
    await turnTheme(false, "left", "right", "line");
    expect(lensOn("line")).toBe(lensUrl("300x52r20"));
    expect(rootWatchers).toBe(1);
    act(() => root?.unmount());
    root = null;
    expect(rootWatching).toBe(0);
    expect(lensSvgs()).toHaveLength(0);
  });

  it("leaves a moving wearer plain through a turn, and settles it on the new theme's lens", async () => {
    laidOut.set("pill", [120, 40]);
    mount(<Wearer id="pill" />);
    resize($("pill"), 140, 40);
    await turnTheme(true, "pill");
    expect(plainOn("pill")).toBe(true);
    expect(lensOn("pill")).toBeNull();
    wait(GLASS_SETTLE_MS);
    expect(lensOn("pill")).toBe(lensUrl("140x40r20", NIGHT_ID));
  });

  it("shares one lens and one light between wearers of one size", () => {
    mount(
      <>
        <Wearer id="left" />
        <Wearer id="right" />
      </>,
    );
    resize($("left"), 40, 40);
    resize($("right"), 40, 40);
    wait(GLASS_SETTLE_MS);
    expect(lensOn("left")).toBe(lensOn("right"));
    expect(lightOn("left")).toBe(lightOn("right"));
    expect(filters()).toHaveLength(1);
    expect(encoded).toBe(2);
  });

  it("gives no glass to a wearer inside another wearer — no glass on glass: it keeps the Line tier", () => {
    mount(
      <Wearer id="outer">
        <Wearer id="inner" />
      </Wearer>,
    );
    resize($("outer"), 300, 52);
    resize($("inner"), 40, 40);
    expect(plainOn("inner")).toBe(false);
    wait(GLASS_SETTLE_MS);
    expect(lensOn("outer")).not.toBeNull();
    expect(lensOn("inner")).toBeNull();
    expect(plainOn("inner")).toBe(false);
    expect(filters()).toHaveLength(1);
  });

  it("sets nothing where the browser cannot take an SVG filter as a backdrop filter", () => {
    supports = false;
    laidOut.set("line", [300, 52]);
    mount(<Wearer id="line" />);
    expect(observed.size).toBe(0);
    expect(rootWatchers).toBe(0);
    wait(GLASS_SETTLE_MS * 4);
    expect(lensOn("line")).toBeNull();
    expect(plainOn("line")).toBe(false);
    expect(
      $("line")
        .getAttributeNames()
        .filter((name) => name.startsWith("data-")),
    ).toEqual([]);
    expect(lensSvgs()).toHaveLength(0);
  });

  it("lets its lens and its light go when it stops wearing the class, and when it unmounts", async () => {
    mount(<Wearer id="circle" />);
    resize($("circle"), 40, 40);
    wait(GLASS_SETTLE_MS);
    expect(lensOn("circle")).not.toBeNull();
    // the class goes (a piece folded into a bar wears none): the glass goes with it and does not come back
    $("circle").classList.remove(GLASS_CLASS);
    await act(async () => {
      await Promise.resolve();
    });
    expect(lensOn("circle")).toBeNull();
    expect(plainOn("circle")).toBe(false);
    wait(GLASS_SETTLE_MS);
    expect(lensOn("circle")).toBeNull();
    expect(filters()).toEqual([]);
    // worn again, it settles again
    $("circle").classList.add(GLASS_CLASS);
    await act(async () => {
      await Promise.resolve();
    });
    expect(plainOn("circle")).toBe(true);
    wait(GLASS_SETTLE_MS);
    expect(lensOn("circle")).not.toBeNull();
    const drawn = encoded;
    act(() => root?.unmount());
    root = null;
    expect(lensSvgs()).toHaveLength(0);
    expect(observed.size).toBe(0);
    // its light was let go too: asked again, it is drawn again
    acquireLight(document, lightSpec(40, 40, 20))?.release();
    expect(encoded).toBe(drawn + 1);
  });

  it("makes no lens where a token cannot be read, and the plain glass stands", () => {
    mount(<Wearer id="line" />);
    $("line").style.removeProperty("--vf-glass-thickness");
    resize($("line"), 300, 52);
    wait(GLASS_SETTLE_MS);
    expect(lensOn("line")).toBeNull();
    expect(plainOn("line")).toBe(true);
    expect(lensSvgs()).toHaveLength(0);
  });
});

// ── the carrier ───────────────────────────────────────────────────────────────────────────────────────────────────

/** A carrier that records what it is offered, withdrawn and told, and carries a wearer at its offer when `takes` says
 * so; the row moves a wearer in or out by the calls it was handed. */
function fakeCarrier(takes: (element: HTMLElement) => boolean = () => true) {
  const offered = new Map<string, GlassWearer>();
  const record = { offers: [] as string[], withdrawn: [] as string[], turns: 0 };
  const carrier: GlassCarrier = {
    offer(wearer) {
      record.offers.push(wearer.element.id);
      offered.set(wearer.element.id, wearer);
      if (takes(wearer.element)) wearer.carry();
      return () => {
        offered.delete(wearer.element.id);
        record.withdrawn.push(wearer.element.id);
      };
    },
    themeTurned() {
      record.turns += 1;
    },
  };
  return { carrier, offered, record };
}

const carriedOn = (id: string): boolean => $(id).hasAttribute(GLASS_CARRIED_ATTRIBUTE);
/** Nothing of the lens, the light or the plain glass on the element: no attribute, no property. */
const bare = (id: string): boolean =>
  !$(id).hasAttribute(GLASS_LENS_ATTRIBUTE) &&
  !plainOn(id) &&
  $(id).style.getPropertyValue(GLASS_LENS_PROPERTY) === "" &&
  $(id).style.getPropertyValue(GLASS_LIGHT_PROPERTY) === "";

describe("the carrier (glass-carrier.ts, LG-2b): a document's one carrier draws a wearer's glass in a frame of its own", () => {
  let takeAway: (() => void) | null = null;
  beforeEach(standWearerWindow);
  afterEach(() => {
    takeAway?.();
    takeAway = null;
    clearWearerWindow();
  });

  it("carries a wearer it is offered: the carried attribute on, nothing of the lens, the light or the plain glass, and no lens made", () => {
    const { carrier, record } = fakeCarrier();
    takeAway = giveGlassCarrier(document, carrier);
    laidOut.set("line", [300, 52]);
    mount(<Wearer id="line" />);
    expect(record.offers).toEqual(["line"]);
    expect(carriedOn("line")).toBe(true);
    expect(bare("line")).toBe(true);
    expect(filters()).toEqual([]);
    expect(encodedSizes).toEqual([]);
    // its size moving puts on no plain glass and arms no settle: the carrier reads its box itself
    resize($("line"), 320, 52);
    expect(carriedOn("line")).toBe(true);
    expect(bare("line")).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("lets a carried wearer go into the lens for the size it stands at, in the same task: no settle, no timer", () => {
    const { carrier, offered } = fakeCarrier();
    takeAway = giveGlassCarrier(document, carrier);
    laidOut.set("pill", [120, 40]);
    mount(<Wearer id="pill" />);
    // it grew while carried; the layout says so before any observer has
    laidOut.set("pill", [150, 40]);
    act(() => offered.get("pill")?.release());
    expect(carriedOn("pill")).toBe(false);
    expect(lensOn("pill")).toBe(lensUrl("150x40r20"));
    expect(lightOn("pill")).toBe(lightUrl(150, 40));
    expect(plainOn("pill")).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    // let go twice is once; carried again, the lens it wore is let go
    act(() => offered.get("pill")?.release());
    act(() => offered.get("pill")?.carry());
    expect(carriedOn("pill")).toBe(true);
    expect(bare("pill")).toBe(true);
    expect(filters()).toEqual([]);
    act(() => offered.get("pill")?.carry());
    expect(carriedOn("pill")).toBe(true);
  });

  it("is offered every wearer that stands when it is given, and lets every one go into its lens when it is taken", () => {
    laidOut.set("left", [40, 40]);
    laidOut.set("line", [300, 52]);
    mount(
      <>
        <Wearer id="left" />
        <Wearer id="line" />
      </>,
    );
    expect(lensOn("left")).toBe(lensUrl("40x40r20"));
    const { carrier, record } = fakeCarrier();
    let take: () => void = () => undefined;
    act(() => {
      take = giveGlassCarrier(document, carrier);
    });
    expect(record.offers).toEqual(["left", "line"]);
    expect([carriedOn("left"), carriedOn("line")]).toEqual([true, true]);
    expect([bare("left"), bare("line")]).toEqual([true, true]);
    // the lenses they wore are let go
    expect(filters()).toEqual([]);
    act(() => take());
    expect(record.withdrawn).toEqual(["left", "line"]);
    expect([carriedOn("left"), carriedOn("line")]).toEqual([false, false]);
    expect(lensOn("left")).toBe(lensUrl("40x40r20"));
    expect(lensOn("line")).toBe(lensUrl("300x52r20"));
    expect(vi.getTimerCount()).toBe(0);
    // taken twice is once; a new carrier may then be given
    act(() => take());
    const next = fakeCarrier();
    takeAway = giveGlassCarrier(document, next.carrier);
    expect(next.record.offers).toEqual(["left", "line"]);
  });

  it("is one a document: a second carrier while one stands throws", () => {
    takeAway = giveGlassCarrier(document, fakeCarrier().carrier);
    expect(() => giveGlassCarrier(document, fakeCarrier().carrier)).toThrow(/carrier already/u);
  });

  it("is never offered a wearer inside another wearer — no glass on glass", () => {
    const { carrier, record } = fakeCarrier();
    takeAway = giveGlassCarrier(document, carrier);
    laidOut.set("outer", [300, 52]);
    laidOut.set("inner", [40, 40]);
    mount(
      <Wearer id="outer">
        <Wearer id="inner" />
      </Wearer>,
    );
    expect(record.offers).toEqual(["outer"]);
    expect(carriedOn("inner")).toBe(false);
    expect(bare("inner")).toBe(true);
  });

  it("is offered nothing where the browser cannot take an SVG filter as a backdrop filter: as today, nothing is done", () => {
    supports = false;
    const { carrier, record } = fakeCarrier();
    takeAway = giveGlassCarrier(document, carrier);
    laidOut.set("line", [300, 52]);
    mount(<Wearer id="line" />);
    expect(record.offers).toEqual([]);
    expect(
      $("line")
        .getAttributeNames()
        .filter((name) => name.startsWith("data-")),
    ).toEqual([]);
  });

  it("hears a theme's turn once, after the wearers' own: a wearer it carries stays carried, one it does not wears the night's lens", async () => {
    const { carrier, record } = fakeCarrier((element) => element.id === "line");
    takeAway = giveGlassCarrier(document, carrier);
    laidOut.set("left", [40, 40]);
    laidOut.set("line", [300, 52]);
    mount(
      <>
        <Wearer id="left" />
        <Wearer id="line" />
      </>,
    );
    expect(record.turns).toBe(0);
    await turnTheme(true, "left", "line");
    expect(record.turns).toBe(1);
    expect(lensOn("left")).toBe(lensUrl("40x40r20", NIGHT_ID));
    expect(carriedOn("line")).toBe(true);
    expect(bare("line")).toBe(true);
  });

  it("is withdrawn from by a wearer that stops being one, which leaves the carried state; worn again, it is offered again", async () => {
    const { carrier, record } = fakeCarrier();
    takeAway = giveGlassCarrier(document, carrier);
    laidOut.set("circle", [40, 40]);
    mount(<Wearer id="circle" />);
    expect(carriedOn("circle")).toBe(true);
    $("circle").classList.remove(GLASS_CLASS);
    await act(async () => {
      await Promise.resolve();
    });
    expect(record.withdrawn).toEqual(["circle"]);
    expect(carriedOn("circle")).toBe(false);
    wait(GLASS_SETTLE_MS);
    expect(bare("circle")).toBe(true);
    $("circle").classList.add(GLASS_CLASS);
    await act(async () => {
      await Promise.resolve();
    });
    expect(record.offers).toEqual(["circle", "circle"]);
    expect(carriedOn("circle")).toBe(true);
    expect(bare("circle")).toBe(true);
    // unmounted, it withdraws again
    act(() => root?.unmount());
    root = null;
    expect(record.withdrawn).toEqual(["circle", "circle"]);
  });
});

// ── the material's sheet and tokens ──────────────────────────────────────────────────────────────────────────────

const escaped = (selector: string): string => selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** One rule's declarations in a sheet, by its exact selector alone at a line's start (never the last of a list),
 * whitespace folded. */
const ruleIn = (sheet: string, selector: string): string =>
  (sheet.match(new RegExp(`(?<!,\\n)^${escaped(selector)} \\{([^}]*)\\}`, "m"))?.[1] ?? "").replace(
    /\s+/g,
    " ",
  );
/** A token's value in a block of tokens.css (`:root` or `.dark`). */
const token = (block: ":root" | ".dark", name: string): string => {
  const at = TOKENS.indexOf(`\n${block} {`);
  const body = TOKENS.slice(at, TOKENS.indexOf("\n}", at));
  return (body.match(new RegExp(`${name}:\\s*([^;]*);`))?.[1] ?? "").replace(/\s+/g, " ");
};

/** The liquid glass's tokens (DESIGN.md §5 "The numbers"). */
const GLASS_TOKENS = [
  "--vf-glass-tint",
  "--vf-glass-blur",
  "--vf-glass-thickness",
  "--vf-glass-bezel",
  "--vf-glass-saturate",
  "--vf-glass-brightness",
  "--vf-glass-guard-floor",
  "--vf-glass-guard-ceiling",
  "--vf-glass-highlight",
  "--vf-glass-shade",
  "--vf-glass-shadow",
  "--vf-glass-top-light",
] as const;

describe("the material's sheet (glass.css) and its tokens, held to DESIGN.md §5", () => {
  it("is the Line tier at its base, by day and by night", () => {
    expect(ruleIn(GLASS_CSS, ".vf-glass")).toBe(
      " background: color-mix(in srgb, var(--vf-chrome-solid) 88%, transparent); backdrop-filter: blur(24px); box-shadow: 0 0 0 1px var(--vf-hairline), var(--vf-shadow-island); ",
    );
    expect(ruleIn(GLASS_CSS, ".dark .vf-glass")).toBe(
      " background: color-mix(in srgb, var(--vf-chrome-solid) 94%, transparent); box-shadow: 0 0 0 1px var(--vf-hairline-strong), var(--vf-shadow-island), inset 0 1px 0 var(--vf-glass-top-light); ",
    );
  });

  it("wears the thin tint and the glass's shadow, moving or bent, after the base's rules", () => {
    const glass = GLASS_CSS.match(
      /^\.vf-glass\[data-glass-plain\],\n\.vf-glass\[data-glass-lens\] \{([^}]*)\}/mu,
    )?.[1];
    expect(glass?.replace(/\s+/g, " ")).toBe(
      " background: color-mix(in srgb, var(--vf-chrome-solid) var(--vf-glass-tint), transparent); box-shadow: var(--vf-glass-shadow); ",
    );
    // the same specificity as `.dark .vf-glass`, so they stand after it
    expect(GLASS_CSS.indexOf(".vf-glass[data-glass-plain],")).toBeGreaterThan(
      GLASS_CSS.indexOf(".dark .vf-glass {"),
    );
  });

  it("while it moves: a plain backdrop blur, colour and brightness at the lens's numbers — no map, no light", () => {
    expect(ruleIn(GLASS_CSS, `.vf-glass[${GLASS_PLAIN_ATTRIBUTE}]`)).toBe(
      " backdrop-filter: blur(var(--vf-glass-blur)) saturate(var(--vf-glass-saturate)) brightness(var(--vf-glass-brightness)); ",
    );
  });

  it("settled: the lens it is given, and the light's picture laid over the tint as its own background", () => {
    const lens = ruleIn(GLASS_CSS, `.vf-glass[${GLASS_LENS_ATTRIBUTE}]`);
    expect(lens).toBe(
      ` background: var(${GLASS_LIGHT_PROPERTY}, none) 0 0 / 100% 100% no-repeat, color-mix(in srgb, var(--vf-chrome-solid) var(--vf-glass-tint), transparent); backdrop-filter: var(${GLASS_LENS_PROPERTY}, blur(var(--vf-glass-blur))); `,
    );
  });

  it("is the solid chrome with no backdrop filter at all under reduced transparency, moving, bent, carried or neither", () => {
    const at = GLASS_CSS.indexOf("@media (prefers-reduced-transparency: reduce) {");
    expect(at).toBeGreaterThan(-1);
    const reduced = GLASS_CSS.slice(at);
    const day = reduced.match(
      /\.vf-glass,\s*\.vf-glass\[data-glass-plain\],\s*\.vf-glass\[data-glass-lens\],\s*\.vf-glass\[data-glass-carried\] \{([^}]*)\}/,
    )?.[1];
    expect(day?.replace(/\s+/g, " ")).toBe(
      " background: var(--vf-chrome-solid); backdrop-filter: none; box-shadow: 0 0 0 1px var(--vf-hairline), var(--vf-shadow-island); ",
    );
    const night = reduced.match(
      /\.dark \.vf-glass,\s*\.dark \.vf-glass\[data-glass-plain\],\s*\.dark \.vf-glass\[data-glass-lens\],\s*\.dark \.vf-glass\[data-glass-carried\] \{([^}]*)\}/,
    )?.[1];
    expect(night).toContain("background: var(--vf-chrome-solid);");
    expect(night).not.toContain("--vf-glass-shadow");
  });

  it("carried: no ground, no backdrop filter and no shadow — the frame draws all three (LG-2b)", () => {
    expect(ruleIn(GLASS_CSS, `.vf-glass[${GLASS_CARRIED_ATTRIBUTE}]`)).toBe(
      " background: none; backdrop-filter: none; box-shadow: none; ",
    );
    // the same specificity as `.dark .vf-glass` and the lens's rule, so it stands after them
    expect(GLASS_CSS.indexOf(`.vf-glass[${GLASS_CARRIED_ATTRIBUTE}] {`)).toBeGreaterThan(
      GLASS_CSS.indexOf(`.vf-glass[${GLASS_LENS_ATTRIBUTE}] {`),
    );
  });

  it("travels with its class: the module that defines GLASS_CLASS imports the sheet, and the leaf's index imports nothing", () => {
    // under the kit's `sideEffects` a bundler reaches a re-exported name past the index, so a sheet imported there was
    // dropped from the catalog's bundle (LG-1's first capture: every wearer transparent, no backdrop filter)
    const hook = readFileSync(join(KIT, "glass", "use-glass-lens.ts"), "utf8");
    expect(hook).toMatch(/^import "\.\/glass\.css";$/mu);
    expect(hook).toContain(`export const GLASS_CLASS = "${GLASS_CLASS}";`);
    const index = readFileSync(join(KIT, "glass", "index.ts"), "utf8");
    expect(index).not.toMatch(/^import /mu);
  });

  it("draws every colour from a token", () => {
    expect(GLASS_CSS).not.toMatch(/#[\da-f]{3,8}\b|rgba?\(|hsla?\(|\bwhite\b|\bblack\b/i);
  });

  it("projects DESIGN.md's numbers by day and by night, and keeps no token that no rule reads", () => {
    const table = (name: string): [string, string] => {
      const row = DESIGN.match(new RegExp(`^ *\\| \`${name}\` \\| ([^|]*) \\| ([^|]*) \\|`, "mu"));
      return [row?.[1]?.trim() ?? "", row?.[2]?.trim() ?? ""];
    };
    const plain = (cell: string): string => cell.replaceAll("`", "");
    for (const name of GLASS_TOKENS.filter(
      (each) => each !== "--vf-glass-shadow" && each !== "--vf-glass-top-light",
    )) {
      const [day, night] = table(name);
      expect(token(":root", name), name).toBe(plain(day));
      // a token the night does not restate is the day's in both lights
      expect(token(".dark", name) || token(":root", name), name).toBe(plain(night));
    }
    expect(token(":root", "--vf-glass-shadow")).toBe(
      "0 8px 30px rgb(0 0 0 / 10%), 0 1.5px 4px rgb(0 0 0 / 10%), 0 0 0 0.5px rgb(0 0 0 / 7%)",
    );
    expect(token(".dark", "--vf-glass-shadow")).toBe(
      "0 8px 30px rgb(0 0 0 / 42%), 0 1.5px 4px rgb(0 0 0 / 30%), 0 0 0 0.5px rgb(0 0 0 / 30%)",
    );
    expect(token(":root", "--vf-glass-top-light")).toBe("rgb(255 255 255 / 6%)");
    // the slab's, the frost's and the colour's numbers are one set in both lights
    for (const name of ["blur", "thickness", "bezel", "saturate"]) {
      expect(token(".dark", `--vf-glass-${name}`), name).toBe("");
    }
    // every token is read: by the sheet, or by the hook as it makes a lens and a light
    const hook = readFileSync(join(KIT, "glass", "use-glass-lens.ts"), "utf8");
    for (const name of GLASS_TOKENS) {
      expect(GLASS_CSS.includes(`var(${name}`) || hook.includes(`"${name}"`), name).toBe(true);
    }
    // LG-1's retired: none left in the tokens, the sheet or the hook
    for (const retired of [
      "--vf-glass-band",
      "--vf-glass-scale",
      "--vf-glass-rim",
      "--vf-glass-lens-blur",
    ]) {
      expect(TOKENS + GLASS_CSS + hook, retired).not.toContain(retired);
    }
    const doc = DESIGN.replace(/\s+/g, " ");
    for (const words of [
      "lifted 85% of the way to it",
      "multiplied by one less 85% of its excess",
      "+15.6 points of a core in the GPU process where one costs +9.4",
      "held still for 120ms",
    ]) {
      expect(doc).toContain(words);
    }
    expect(GLASS_SETTLE_MS).toBe(120);
  });
});

// ── the catalog's plates ─────────────────────────────────────────────────────────────────────────────────────────

const CATALOG = join(HERE, "..", "src", "design-system");

describe("the catalog's liquid glass (docs/UI_SYSTEM.md: the shipping pieces and the kit's own primitive)", () => {
  afterEach(() => {
    act(() => root?.unmount());
    root = null;
    document.body.innerHTML = "";
  });

  it("stands the four shipping pieces over its busy ground, each wearing the kit's class — never a copy of their markup or CSS", () => {
    host = document.createElement("div");
    document.body.append(host);
    mount(
      <>
        <GlassTierPlate />
        <GlassFramePlate view="canvas" />
        <GlassFramePlate view="covered" />
      </>,
    );
    for (const piece of [".vf-line", ".vf-head-place", ".vf-package-circle", ".vf-peek-find"]) {
      const worn = [...document.querySelectorAll(piece)];
      expect(worn.length, piece).toBeGreaterThan(0);
      for (const element of worn) expect(element.classList.contains(GLASS_CLASS), piece).toBe(true);
    }
    // the tier plate's own specimens wear the kit's class at the four sizes
    const sizes = [...document.querySelectorAll(".vf-ds-glass-piece")].map((piece) => [
      piece.classList.contains(GLASS_CLASS),
      piece.getAttribute("data-size"),
    ]);
    expect(sizes).toEqual([
      [true, "circle"],
      [true, "pill"],
      [true, "circle"],
      [true, "line"],
    ]);
    const fixture = readFileSync(join(CATALOG, "GlassPreview.tsx"), "utf8");
    expect(fixture).toContain("useGlassLens(ref)");
    expect(fixture).not.toMatch(/className="vf-(?:line|head|package|peek|glass)/u);
    expect(fixture).not.toContain("<style");
    const sheet = readFileSync(join(CATALOG, "styles", "foundations.css"), "utf8");
    expect(sheet).not.toMatch(/\.vf-(?:glass|line|head-place|package-circle|peek-find)\b/u);
    // mounted on the page, in Foundations, beside §4–5's elevation
    const page = readFileSync(join(CATALOG, "sections", "FoundationsSection.tsx"), "utf8");
    expect(page).toMatch(/<GlassTierPlate \/>/u);
    expect(page).toMatch(/<GlassFramePlate view="canvas" \/>/u);
    expect(page).toMatch(/<GlassFramePlate view="covered" \/>/u);
  });
});

describe("where the four pieces wear it (DESIGN.md §5: the name pill closed only, never a bar form)", () => {
  afterEach(() => {
    act(() => root?.unmount());
    root = null;
    document.body.innerHTML = "";
  });

  it("puts the glass on the name pill while it is closed and takes it off while it is the open sheet", () => {
    host = document.createElement("div");
    document.body.append(host);
    const pill = (): Element | null => document.querySelector(".vf-head-place");
    mount(<HeadPlaceView name="Studio desk" />);
    expect(pill()?.classList.contains(GLASS_CLASS)).toBe(true);
    act(() => root?.render(<HeadPlaceView name="Studio desk" shelf="fields" />));
    expect(pill()?.getAttribute("data-open")).toBe("true");
    expect(pill()?.classList.contains(GLASS_CLASS)).toBe(false);
    act(() => root?.render(<HeadPlaceView name="Studio desk" />));
    expect(pill()?.classList.contains(GLASS_CLASS)).toBe(true);
  });
});
