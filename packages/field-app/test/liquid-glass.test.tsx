// @vitest-environment happy-dom
/**
 * The liquid glass (DESIGN.md §5 "The liquid glass"; LG-1, 2026-12-03): the design kit's `/glass` leaf. The rows: the
 * lens's map, pure (the flat middle at 128, the rim's push and its band, the corners, the symmetry); the registry (one
 * `<svg>` per document, one `<filter>` per size kept with its count of wearers and removed with its last, the probe's
 * four primitives); the wearer's rules with a fake ResizeObserver (a moving piece is not bent, a settled one is, no
 * glass on glass, nothing where the lens cannot be worn, a wearer that leaves lets its lens go); and the material's
 * sheet and tokens, held to DESIGN.md's numbers.
 *
 * happy-dom draws no 2D canvas and computes no tokens, so the rows hand the registry a canvas that encodes nothing
 * and stand the tokens on the wearer's own style, as the root's cascade stands them in the app.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  acquireLens,
  bezelOf,
  GLASS_CLASS,
  GLASS_INDEX,
  GLASS_LAMP,
  GLASS_LENS_ATTRIBUTE,
  GLASS_LENS_PROPERTY,
  GLASS_SETTLE_MS,
  LENS_DENSITY,
  LENS_FLAT,
  LENS_SVG_CLASS,
  type LensSpec,
  LIGHT_DENSITY,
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

/** The tokens' numbers (DESIGN.md §5), as a wearer reads them. */
const NUMBERS = { band: 14, blur: 3, scale: 40, saturate: 1.4 } as const;
const spec = (width: number, height: number, radius: number): LensSpec => ({
  width,
  height,
  radius,
  ...NUMBERS,
});

/** A 2D canvas that encodes nothing: the map's bytes are put and a data URL comes back. */
let encoded = 0;
function standInCanvas(): void {
  encoded = 0;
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
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/png;base64,AA");
}

const lensSvgs = (): NodeListOf<SVGSVGElement> =>
  document.querySelectorAll<SVGSVGElement>(`svg.${LENS_SVG_CLASS}`);
const filters = (): string[] =>
  [...document.querySelectorAll(`svg.${LENS_SVG_CLASS} filter`)].map((filter) => filter.id);

describe("the lenses (lens-registry.ts): one <svg> per document, one <filter> per size, counted", () => {
  beforeEach(standInCanvas);
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("makes the probe's filter for a size — image, blur, displacement, saturation — in the page's pixels", () => {
    const lens = acquireLens(document, spec(300, 52, 26));
    expect(lens?.id).toBe("vf-glass-lens-300x52r26-14-3-40-1_4");
    expect(lensSvgs()).toHaveLength(1);
    const svg = lensSvgs()[0];
    expect(svg?.getAttribute("width")).toBe("0");
    expect(svg?.getAttribute("aria-hidden")).toBe("true");
    const filter = svg?.querySelector("filter");
    expect(filter?.getAttribute("primitiveUnits")).toBe("userSpaceOnUse");
    expect(filter?.getAttribute("color-interpolation-filters")).toBe("sRGB");
    expect([filter?.getAttribute("width"), filter?.getAttribute("height")]).toEqual([
      "100%",
      "100%",
    ]);
    const steps = [...(filter?.children ?? [])];
    expect(steps.map((step) => step.tagName.toLowerCase())).toEqual([
      "feimage",
      "fegaussianblur",
      "fedisplacementmap",
      "fecolormatrix",
    ]);
    const [image, blur, bend, saturate] = steps;
    expect(image?.getAttribute("href")).toBe("data:image/png;base64,AA");
    expect([image?.getAttribute("width"), image?.getAttribute("height")]).toEqual(["300", "52"]);
    expect(image?.getAttribute("preserveAspectRatio")).toBe("none");
    expect(blur?.getAttribute("in")).toBe("SourceGraphic");
    expect(blur?.getAttribute("stdDeviation")).toBe("3");
    expect(bend?.getAttribute("in")).toBe(blur?.getAttribute("result"));
    expect(bend?.getAttribute("in2")).toBe(image?.getAttribute("result"));
    expect(bend?.getAttribute("scale")).toBe("40");
    expect([
      bend?.getAttribute("xChannelSelector"),
      bend?.getAttribute("yChannelSelector"),
    ]).toEqual(["R", "G"]);
    expect(saturate?.getAttribute("in")).toBe(bend?.getAttribute("result"));
    expect([saturate?.getAttribute("type"), saturate?.getAttribute("values")]).toEqual([
      "saturate",
      "1.4",
    ]);
    lens?.release();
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

  it("makes a lens per set of numbers, so a size made under other tokens is never mistaken for it", () => {
    const one = acquireLens(document, spec(40, 40, 20));
    const other = acquireLens(document, { ...spec(40, 40, 20), saturate: 1.2 });
    expect(other?.id).not.toBe(one?.id);
    one?.release();
    other?.release();
  });

  it("makes nothing for a box under a pixel, or where the document has no 2D canvas", () => {
    expect(acquireLens(document, spec(0.4, 40, 20))).toBeNull();
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null);
    expect(acquireLens(document, spec(40, 40, 20))).toBeNull();
    expect(lensSvgs()).toHaveLength(0);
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

/** The tokens and the corner as the cascade stands them on a wearer. */
const WEARER_STYLE = {
  borderRadius: "20px",
  "--vf-glass-band": "14px",
  "--vf-glass-lens-blur": "3px",
  "--vf-glass-scale": "40px",
  "--vf-glass-saturate": "1.4",
} as CSSProperties;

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
const wait = (ms: number): void => {
  act(() => vi.advanceTimersByTime(ms));
};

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

describe("a wearer (use-glass-lens.ts): bent only while it stands still", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    standInCanvas();
    supports = true;
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    vi.stubGlobal("CSS", {
      supports: (property: string, value?: string) =>
        supports && property === "backdrop-filter" && value === "url(#a)",
    });
    standLayout();
    host = document.createElement("div");
    document.body.append(host);
  });

  afterEach(() => {
    act(() => root?.unmount());
    root = null;
    observed.clear();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("holds the plain glass while its size moves, and puts the lens for the settled size on once it has held still", () => {
    mount(<Wearer id="line" />);
    resize($("line"), 300, 52);
    wait(GLASS_SETTLE_MS - 1);
    expect(lensOn("line")).toBeNull();
    // still moving: each change puts the settle off again
    resize($("line"), 301, 52);
    wait(GLASS_SETTLE_MS - 1);
    expect(lensOn("line")).toBeNull();
    resize($("line"), 300, 52);
    wait(GLASS_SETTLE_MS);
    expect(lensOn("line")).toBe("url(#vf-glass-lens-300x52r20-14-3-40-1_4)");
    expect(filters()).toEqual(["vf-glass-lens-300x52r20-14-3-40-1_4"]);
  });

  it("takes the lens off the moment the size moves again, letting the old size go, and settles on the new one", () => {
    mount(<Wearer id="pill" />);
    resize($("pill"), 120, 40);
    wait(GLASS_SETTLE_MS);
    expect(lensOn("pill")).toBe("url(#vf-glass-lens-120x40r20-14-3-40-1_4)");
    resize($("pill"), 140, 40);
    expect(lensOn("pill")).toBeNull();
    expect($("pill").style.getPropertyValue(GLASS_LENS_PROPERTY)).toBe("");
    expect(filters()).toEqual([]);
    wait(GLASS_SETTLE_MS);
    expect(lensOn("pill")).toBe("url(#vf-glass-lens-140x40r20-14-3-40-1_4)");
    expect(filters()).toEqual(["vf-glass-lens-140x40r20-14-3-40-1_4"]);
  });

  // LG-1g — a piece that mounts at a size is not moving: it wears its lens from its first frame, and the settle is
  // for a size that has moved since
  it("wears the lens for the size it mounts at from its first frame, before any timer runs", () => {
    laidOut.set("line", [300, 52]);
    mount(<Wearer id="line" />);
    expect(lensOn("line")).toBe("url(#vf-glass-lens-300x52r20-14-3-40-1_4)");
    expect(filters()).toEqual(["vf-glass-lens-300x52r20-14-3-40-1_4"]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("leaves that lens on when the observer first reports the size it was just given, and arms no timer", () => {
    laidOut.set("line", [300, 52]);
    mount(<Wearer id="line" />);
    resize($("line"), 300, 52);
    expect(lensOn("line")).toBe("url(#vf-glass-lens-300x52r20-14-3-40-1_4)");
    expect(vi.getTimerCount()).toBe(0);
    // a fractional border box that rounds to the lens's size is that size
    resize($("line"), 300.4, 51.6);
    expect(lensOn("line")).toBe("url(#vf-glass-lens-300x52r20-14-3-40-1_4)");
    expect(vi.getTimerCount()).toBe(0);
    expect(encoded).toBe(1);
  });

  it("still takes a mounted lens off at once on a real change of size, and puts the new one on after the settle", () => {
    laidOut.set("pill", [120, 40]);
    mount(<Wearer id="pill" />);
    resize($("pill"), 120, 40);
    expect(lensOn("pill")).toBe("url(#vf-glass-lens-120x40r20-14-3-40-1_4)");
    resize($("pill"), 140, 40);
    expect(lensOn("pill")).toBeNull();
    expect(filters()).toEqual([]);
    expect(vi.getTimerCount()).toBe(1);
    wait(GLASS_SETTLE_MS - 1);
    expect(lensOn("pill")).toBeNull();
    wait(1);
    expect(lensOn("pill")).toBe("url(#vf-glass-lens-140x40r20-14-3-40-1_4)");
  });

  it("gives a piece mounted at no size its lens by the settle, once it has one", () => {
    mount(<Wearer id="line" />);
    expect(lensOn("line")).toBeNull();
    expect(lensSvgs()).toHaveLength(0);
    // the observer's first report: still no size, so nothing to wear after the settle either
    resize($("line"), 0, 0);
    wait(GLASS_SETTLE_MS);
    expect(lensOn("line")).toBeNull();
    resize($("line"), 300, 52);
    expect(lensOn("line")).toBeNull();
    wait(GLASS_SETTLE_MS);
    expect(lensOn("line")).toBe("url(#vf-glass-lens-300x52r20-14-3-40-1_4)");
  });

  it("shares one lens between wearers of one size", () => {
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
    expect(filters()).toHaveLength(1);
    expect(encoded).toBe(1);
  });

  it("gives no lens to a wearer inside another wearer — no glass on glass", () => {
    mount(
      <Wearer id="outer">
        <Wearer id="inner" />
      </Wearer>,
    );
    resize($("outer"), 300, 52);
    resize($("inner"), 40, 40);
    wait(GLASS_SETTLE_MS);
    expect(lensOn("outer")).not.toBeNull();
    expect(lensOn("inner")).toBeNull();
    expect(filters()).toHaveLength(1);
  });

  it("does nothing where the browser cannot take an SVG filter as a backdrop filter", () => {
    supports = false;
    mount(<Wearer id="line" />);
    expect(observed.size).toBe(0);
    wait(GLASS_SETTLE_MS * 4);
    expect(lensOn("line")).toBeNull();
    expect(lensSvgs()).toHaveLength(0);
  });

  it("lets its lens go when it stops wearing the class, and when it unmounts", async () => {
    mount(<Wearer id="circle" />);
    resize($("circle"), 40, 40);
    wait(GLASS_SETTLE_MS);
    expect(lensOn("circle")).not.toBeNull();
    // the class goes (a piece folded into a bar wears none): the lens goes with it and does not come back
    $("circle").classList.remove(GLASS_CLASS);
    await act(async () => {
      await Promise.resolve();
    });
    expect(lensOn("circle")).toBeNull();
    wait(GLASS_SETTLE_MS);
    expect(lensOn("circle")).toBeNull();
    expect(filters()).toEqual([]);
    // worn again, it settles again
    $("circle").classList.add(GLASS_CLASS);
    await act(async () => {
      await Promise.resolve();
    });
    wait(GLASS_SETTLE_MS);
    expect(lensOn("circle")).not.toBeNull();
    act(() => root?.unmount());
    root = null;
    expect(lensSvgs()).toHaveLength(0);
    expect(observed.size).toBe(0);
  });

  it("makes no lens where a token cannot be read, and the Line tier stands", () => {
    mount(<Wearer id="line" />);
    $("line").style.removeProperty("--vf-glass-scale");
    resize($("line"), 300, 52);
    wait(GLASS_SETTLE_MS);
    expect(lensOn("line")).toBeNull();
    expect(lensSvgs()).toHaveLength(0);
  });
});

// ── the material's sheet and tokens ──────────────────────────────────────────────────────────────────────────────

const escaped = (selector: string): string => selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** One rule's declarations in a sheet, by its exact selector at a line's start, whitespace folded. */
const ruleIn = (sheet: string, selector: string): string =>
  (sheet.match(new RegExp(`^${escaped(selector)} \\{([^}]*)\\}`, "m"))?.[1] ?? "").replace(
    /\s+/g,
    " ",
  );
/** A token's value in a block of tokens.css (`:root` or `.dark`). */
const token = (block: ":root" | ".dark", name: string): string => {
  const at = TOKENS.indexOf(`\n${block} {`);
  const body = TOKENS.slice(at, TOKENS.indexOf("\n}", at));
  return (body.match(new RegExp(`${name}:\\s*([^;]*);`))?.[1] ?? "").replace(/\s+/g, " ");
};

describe("the material's sheet (glass.css) and its tokens, held to DESIGN.md §5", () => {
  it("is the Line tier at its base, by day and by night", () => {
    expect(ruleIn(GLASS_CSS, ".vf-glass")).toBe(
      " background: color-mix(in srgb, var(--vf-chrome-solid) 88%, transparent); backdrop-filter: blur(24px); box-shadow: 0 0 0 1px var(--vf-hairline), var(--vf-shadow-island); ",
    );
    expect(ruleIn(GLASS_CSS, ".dark .vf-glass")).toBe(
      " background: color-mix(in srgb, var(--vf-chrome-solid) 94%, transparent); box-shadow: 0 0 0 1px var(--vf-hairline-strong), var(--vf-shadow-island), inset 0 1px 0 var(--vf-glass-top-light); ",
    );
  });

  it("wears the lens it is given under the thin tint, the hairline, the island shadow and the lit rim", () => {
    const lens = ruleIn(GLASS_CSS, `.vf-glass[${GLASS_LENS_ATTRIBUTE}]`);
    expect(lens).toContain(
      "background: color-mix(in srgb, var(--vf-chrome-solid) var(--vf-glass-tint), transparent);",
    );
    expect(lens).toContain(`backdrop-filter: var(${GLASS_LENS_PROPERTY}, blur(24px));`);
    expect(lens).toContain(
      "box-shadow: 0 0 0 1px var(--vf-hairline), var(--vf-shadow-island), var(--vf-glass-rim);",
    );
    expect(ruleIn(GLASS_CSS, `.dark .vf-glass[${GLASS_LENS_ATTRIBUTE}]`)).toContain(
      "box-shadow: 0 0 0 1px var(--vf-hairline-strong), var(--vf-shadow-island), var(--vf-glass-rim);",
    );
  });

  it("is the solid chrome with no backdrop filter at all under reduced transparency, lens or not", () => {
    const at = GLASS_CSS.indexOf("@media (prefers-reduced-transparency: reduce) {");
    expect(at).toBeGreaterThan(-1);
    const reduced = GLASS_CSS.slice(at);
    const day = reduced.match(/\.vf-glass,\s*\.vf-glass\[data-glass-lens\] \{([^}]*)\}/)?.[1];
    expect(day?.replace(/\s+/g, " ")).toContain("background: var(--vf-chrome-solid);");
    expect(day).toContain("backdrop-filter: none;");
    const night = reduced.match(
      /\.dark \.vf-glass,\s*\.dark \.vf-glass\[data-glass-lens\] \{([^}]*)\}/,
    )?.[1];
    expect(night).toContain("background: var(--vf-chrome-solid);");
    expect(night).not.toContain("--vf-glass-rim");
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

  it("projects DESIGN.md's numbers: the tint and the rim by theme, the lens's four in both lights", () => {
    expect(token(":root", "--vf-glass-tint")).toBe("46%");
    expect(token(".dark", "--vf-glass-tint")).toBe("52%");
    expect(token(":root", "--vf-glass-lens-blur")).toBe("3px");
    expect(token(":root", "--vf-glass-saturate")).toBe("1.4");
    expect(token(":root", "--vf-glass-scale")).toBe("40px");
    expect(token(":root", "--vf-glass-band")).toBe("14px");
    expect(token(":root", "--vf-glass-top-light")).toBe("rgb(255 255 255 / 6%)");
    // the lens's numbers are one set: no theme states its own, so a change of theme never remakes a lens
    for (const name of ["lens-blur", "saturate", "scale", "band"]) {
      expect(token(".dark", `--vf-glass-${name}`), name).toBe("");
    }
    // the rim's three lights, white at 90 / 35 / 30% by day and 28 / 10 / 8% by night
    const alphas = (value: string): string[] =>
      [...value.matchAll(/rgb\(255 255 255 \/ (\d+)%\)/g)].map((match) => match[1] ?? "");
    expect(alphas(token(":root", "--vf-glass-rim"))).toEqual(["90", "35", "30"]);
    expect(alphas(token(".dark", "--vf-glass-rim"))).toEqual(["28", "10", "8"]);
    const doc = DESIGN.replace(/\s+/g, " ");
    for (const words of [
      "`--vf-glass-band` (14)",
      "`--vf-glass-lens-blur`, a standard deviation of 3",
      "`--vf-glass-scale`, 40",
      "`--vf-glass-saturate`, 1.4",
      "`--vf-glass-tint` (46% by day, 52% by night)",
      "white at 90% along the top, 35% along the foot and 30% all round by day; 28, 10 and 8% by night",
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
