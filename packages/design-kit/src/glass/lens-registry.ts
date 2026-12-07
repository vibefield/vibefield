import { lensMap, lightMap } from "./glass-optics";

// The liquid glass's lenses and lights (DESIGN.md §5 "The liquid glass"; LG-1, 2026-12-03, rebuilt on a lens model at
// LG-2a, 2026-12-06). ONE hidden `<svg>` of filters per document and one `<filter>` per lens — a size (width × height ×
// corner) and the numbers it was made with — kept with a count of its wearers; beside them one picture of the rim's
// light per size and its numbers, kept the same way. Each is made once, the first time a wearer asks for it, shared by
// every wearer that asks for the same, and let go when its last wearer lets go (the `<svg>` with the last lens), so a
// pill that passes through many sizes leaves no pile. Nothing here runs at import: the first lens makes the `<svg>`.
//
// A lens is ONE chain (DESIGN.md §5 "The cost law": a filter reaches the compositor as a tree, so a result read twice
// is worked twice): the guard reading the backdrop, the map's image, the frost of the guarded backdrop, ONE
// displacement, ONE colour matrix. No result but `SourceGraphic` is read by more than one primitive. Its units are the
// page's pixels (`primitiveUnits="userSpaceOnUse"`), its region the piece's border box.

/** What a lens is made for: the piece's border box and corner, and DESIGN.md §5's numbers as the wearer read them
 * (`--vf-glass-thickness`, `--vf-glass-bezel`, `--vf-glass-blur`, `--vf-glass-saturate`, `--vf-glass-brightness`, and
 * the guard's `--vf-glass-guard-floor` and `--vf-glass-guard-ceiling`, each a luminance or null for `none`). */
export interface LensSpec {
  readonly width: number;
  readonly height: number;
  readonly radius: number;
  readonly thickness: number;
  readonly bezel: number;
  readonly blur: number;
  readonly saturate: number;
  readonly brightness: number;
  readonly floor: number | null;
  readonly ceiling: number | null;
}

/** What a light is made for: the piece's border box and corner, its bezel, and the light's two strengths
 * (`--vf-glass-highlight`, `--vf-glass-shade`). */
export interface LightSpec {
  readonly width: number;
  readonly height: number;
  readonly radius: number;
  readonly bezel: number;
  readonly highlight: number;
  readonly shade: number;
}

/** A wearer's hold on a lens: its filter's id, for `url(#id)`, and the one call that lets it go. */
export interface LensHandle {
  readonly id: string;
  /** Lets this hold go; the lens goes with its last hold. A second call does nothing. */
  release(): void;
}

/** A wearer's hold on a light: its picture as a data URL, for `url("…")`, and the one call that lets it go. */
export interface LightHandle {
  readonly url: string;
  /** Lets this hold go; the light goes with its last hold. A second call does nothing. */
  release(): void;
}

/** The class of the document's one `<svg>` of lenses (glass.css keeps it out of the layout). */
export const LENS_SVG_CLASS = "vf-glass-lenses";

/** How far the guard moves what crosses its floor or ceiling (DESIGN.md §5: 85%). */
export const GUARD_STRENGTH = 0.85;

const SVG_NS = "http://www.w3.org/2000/svg";

/** A colour's luminance, as the saturation's matrix weighs it (the CSS filter's Rec. 709 weights); the guard and the
 * colour weigh by these, in the lens and in the desk's frame (LG-2b). */
export const GLASS_LUMINANCE = [0.213, 0.715, 0.072] as const;
const LUMINANCE = GLASS_LUMINANCE;

interface Kept<T> {
  readonly made: T;
  wearers: number;
}

interface Glass {
  svg: SVGSVGElement | null;
  readonly lenses: Map<string, Kept<SVGFilterElement>>;
  readonly lights: Map<string, Kept<string>>;
}

const byDocument = new WeakMap<Document, Glass>();

function glassOf(document: Document): Glass {
  const glass = byDocument.get(document) ?? { svg: null, lenses: new Map(), lights: new Map() };
  byDocument.set(document, glass);
  return glass;
}

/** The size a lens or light is made at: whole pixels, the radius held to half the shorter side, as CSS draws it. */
function settled<T extends { width: number; height: number; radius: number }>(spec: T): T {
  const width = Math.round(spec.width);
  const height = Math.round(spec.height);
  const radius = Math.round(Math.max(0, Math.min(spec.radius, width / 2, height / 2)));
  return { ...spec, width, height, radius };
}

/** Numbers spelled for an id: a `.` is written `_`, and `none` is `n`. */
const spelled = (numbers: readonly (number | null)[]): string =>
  numbers
    .map((number) => (number === null ? "n" : String(number)))
    .join("-")
    .replaceAll(".", "_");

/** The lens's id: its size and its numbers. */
function lensId(spec: LensSpec): string {
  const { thickness, bezel, blur, saturate, brightness, floor, ceiling } = spec;
  return `vf-glass-lens-${spec.width}x${spec.height}r${spec.radius}-${spelled([thickness, bezel, blur, saturate, brightness, floor, ceiling])}`;
}

/** The light's key: its size and its numbers. */
function lightKey(spec: LightSpec): string {
  return `${spec.width}x${spec.height}r${spec.radius}-${spelled([spec.bezel, spec.highlight, spec.shade])}`;
}

/** RGBA bytes as a PNG data URL, drawn once on a 2D canvas; null where the document has no 2D canvas. */
function encode(
  document: Document,
  picture: { readonly bytes: Uint8ClampedArray; readonly width: number; readonly height: number },
): string | null {
  const canvas = document.createElement("canvas");
  canvas.width = picture.width;
  canvas.height = picture.height;
  const context = canvas.getContext("2d");
  if (context === null) return null;
  const image = context.createImageData(picture.width, picture.height);
  image.data.set(picture.bytes);
  context.putImageData(image, 0, 0);
  return canvas.toDataURL();
}

function svgElement<K extends keyof SVGElementTagNameMap>(
  document: Document,
  name: K,
  attributes: Readonly<Record<string, string | number>>,
  children: readonly Element[] = [],
): SVGElementTagNameMap[K] {
  const element = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  element.append(...children);
  return element;
}

/** The colour's one matrix: the saturation `saturate` (the filter spec's `saturate` matrix) with the brightness
 * `brightness` folded in. */
function colourMatrix(saturate: number, brightness: number): string {
  const c = saturate;
  const rows = [
    [0.213 + 0.787 * c, 0.715 - 0.715 * c, 0.072 - 0.072 * c],
    [0.213 - 0.213 * c, 0.715 + 0.285 * c, 0.072 - 0.072 * c],
    [0.213 - 0.213 * c, 0.715 - 0.715 * c, 0.072 + 0.928 * c],
  ];
  const scaled = rows.map((row) => `${row.map((v) => (v * brightness).toFixed(4)).join(" ")} 0 0`);
  return `${scaled.join(" ")} 0 0 0 1 0`;
}

/** The guard (DESIGN.md §5): what crosses a floor or a ceiling of luminance, moved 85% of the way back. Each form
 * reads the backdrop for its luminance and composes with what came before it, so no result is read twice. By day the
 * floor's lift (`GUARD_STRENGTH × (floor − luminance)`, clamped at nothing) is ADDED to each channel; by night each
 * channel is MULTIPLIED by one less `GUARD_STRENGTH ×` the excess over the ceiling (clamped at one). The two forms
 * come from the two tokens alone: no theme is asked. Returns the primitives and the result the frost reads. */
function guard(document: Document, spec: LensSpec): { steps: Element[]; result: string } {
  const luminance = `${`${LUMINANCE.join(" ")} 0 0 `.repeat(3)}0 0 0 1 0`;
  const forms = [
    spec.floor === null
      ? null
      : {
          name: "floor",
          intercept: GUARD_STRENGTH * spec.floor,
          composite: { k1: 0, k2: 1, k3: 1, k4: 0 },
          result: "lifted",
        },
    spec.ceiling === null
      ? null
      : {
          name: "ceiling",
          intercept: 1 + GUARD_STRENGTH * spec.ceiling,
          composite: { k1: 1, k2: 0, k3: 0, k4: 0 },
          result: "dimmed",
        },
  ];
  const steps: Element[] = [];
  let result = "SourceGraphic";
  for (const form of forms) {
    if (form === null) continue;
    const curve = { type: "linear", slope: -GUARD_STRENGTH, intercept: form.intercept };
    steps.push(
      svgElement(document, "feColorMatrix", {
        in: "SourceGraphic",
        type: "matrix",
        values: luminance,
        result: `${form.name}-luminance`,
      }),
      svgElement(
        document,
        "feComponentTransfer",
        { in: `${form.name}-luminance`, result: `${form.name}-curve` },
        [
          svgElement(document, "feFuncR", curve),
          svgElement(document, "feFuncG", curve),
          svgElement(document, "feFuncB", curve),
        ],
      ),
      svgElement(document, "feComposite", {
        in: result,
        in2: `${form.name}-curve`,
        operator: "arithmetic",
        ...form.composite,
        result: form.result,
      }),
    );
    result = form.result;
  }
  return { steps, result };
}

/** The lens's chain: the guard, the map's image, the frost, one displacement, one colour matrix. */
function makeFilter(document: Document, id: string, spec: LensSpec): SVGFilterElement | null {
  const map = lensMap(spec.width, spec.height, spec.radius, spec.bezel, spec.thickness);
  const href = encode(document, map);
  if (href === null) return null;
  const guarded = guard(document, spec);
  return svgElement(
    document,
    "filter",
    {
      id,
      x: 0,
      y: 0,
      width: "100%",
      height: "100%",
      "color-interpolation-filters": "sRGB",
      primitiveUnits: "userSpaceOnUse",
    },
    [
      ...guarded.steps,
      svgElement(document, "feImage", {
        href,
        x: 0,
        y: 0,
        width: spec.width,
        height: spec.height,
        result: "map",
        preserveAspectRatio: "none",
      }),
      svgElement(document, "feGaussianBlur", {
        in: guarded.result,
        stdDeviation: spec.blur,
        result: "frosted",
      }),
      svgElement(document, "feDisplacementMap", {
        in: "frosted",
        in2: "map",
        scale: map.scale,
        xChannelSelector: "R",
        yChannelSelector: "G",
        result: "bent",
      }),
      svgElement(document, "feColorMatrix", {
        in: "bent",
        type: "matrix",
        values: colourMatrix(spec.saturate, spec.brightness),
      }),
    ],
  );
}

/** The document's `<svg>` of lenses, made on the first lens: hidden, sized nothing, out of the layout. */
function svgOf(document: Document, glass: Glass): SVGSVGElement {
  if (glass.svg !== null) return glass.svg;
  const svg = svgElement(document, "svg", {
    class: LENS_SVG_CLASS,
    width: 0,
    height: 0,
    "aria-hidden": "true",
    focusable: "false",
  });
  (document.body ?? document.documentElement).append(svg);
  glass.svg = svg;
  return svg;
}

/** One hold on a kept thing, counted; the last hold's release calls `drop`. */
function hold<T>(kept: Kept<T>, drop: () => void): () => void {
  kept.wearers += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    kept.wearers -= 1;
    if (kept.wearers <= 0) drop();
  };
}

/** A hold on the lens for this spec in this document, made now if none is kept; null where no lens can be made
 * (a box under a pixel, or no 2D canvas to draw its map). */
export function acquireLens(document: Document, wanted: LensSpec): LensHandle | null {
  const spec = settled(wanted);
  if (spec.width < 1 || spec.height < 1) return null;
  const glass = glassOf(document);
  const id = lensId(spec);
  let kept = glass.lenses.get(id);
  if (kept === undefined) {
    const filter = makeFilter(document, id, spec);
    if (filter === null) return null;
    svgOf(document, glass).append(filter);
    kept = { made: filter, wearers: 0 };
    glass.lenses.set(id, kept);
  }
  const made = kept.made;
  const release = hold(kept, () => {
    made.remove();
    glass.lenses.delete(id);
    if (glass.lenses.size > 0) return;
    glass.svg?.remove();
    glass.svg = null;
  });
  return { id, release };
}

/** A hold on the rim's light for this spec in this document, its picture drawn now if none is kept; null where none
 * can be made (a box under a pixel, or no 2D canvas to draw it). */
export function acquireLight(document: Document, wanted: LightSpec): LightHandle | null {
  const spec = settled(wanted);
  if (spec.width < 1 || spec.height < 1) return null;
  const glass = glassOf(document);
  const key = lightKey(spec);
  let kept = glass.lights.get(key);
  if (kept === undefined) {
    const url = encode(
      document,
      lightMap(spec.width, spec.height, spec.radius, spec.bezel, {
        highlight: spec.highlight,
        shade: spec.shade,
      }),
    );
    if (url === null) return null;
    kept = { made: url, wearers: 0 };
    glass.lights.set(key, kept);
  }
  const release = hold(kept, () => glass.lights.delete(key));
  return { url: kept.made, release };
}
