// The map pass's GPU records, declared once.
//
// A map is drawn as PARTS, each its own small quad: the paper (and its shadow), each idea's words (the pen's glyph run,
// read by the kit's `hand_ink` and `ink_marks`), each stroke between words (a web's tick or line, a tree's curve in
// pieces, a keeper's ring), and what the session on it draws (the caret, the contour round what is selected, the box).
// So a map of a thousand ideas shades each pixel for the one idea under it, an idea that glides moves by its part alone,
// and every idea has a colour of its own. Every part but the paper is cut at the sheet's edge: the map runs on past it.
//
// - `MapSheet`: one a map, a slot's own (the record store's): where the sheet lies as drawn and how high, the lamp's
//   slope its shadow falls along, its colours (the look's — never a literal in the shader), the epoch its strokes'
//   moments are kept from. The camera, the light, the gobo and the portal chain arrive in the slot's view block.
// - `MapPart`: five vec4s a part, in SHEET UNITS — world units measured from the centre's word — so a map moved, lifted
//   or drawn in another slot rewrites none of them. Every map's parts live in one store the slots share (parts.ts).

import { defineStruct, type RGB } from "@vibefield/plugin-sdk/desk";

// vec2s first, then scalars, then vec4s: tight under the alignment rules.
export const MapSheet = defineStruct("MapSheet", [
  ["centre", "vec2f"], // the sheet's centre as drawn, world units
  ["half", "vec2f"], // its half extents as drawn (the lift's scale in), world units
  ["slope", "vec2f"], // the shadow's ground offset per unit of height, world axes — away from the lamp, capped
  ["origin", "vec2f"], // the centre's word as drawn — the sheet units' origin — world units
  ["radius", "f32"], // the sheet's corner as drawn, world units
  ["lift", "f32"], // the hold's rise, world units
  ["alpha", "f32"], // its presence (a delete ghost fades)
  ["scale", "f32"], // world units per sheet unit (the lift's scale)
  ["shadow", "vec4f"], // σ at contact, alpha, σ per unit of height, the sheet's thickness
  ["paper", "vec4f"], // the paper (sRGB), its grain
  ["ink", "vec4f"], // the sheet's own pen (sRGB)
  ["pencil", "vec4f"], // the desk's pencil (sRGB), its presence
  ["wash", "vec4f"], // the wash's presence, a highlighter's, then the strokes' epoch: whole seconds, the ms past them
  ["span", "vec4f"], // the centre's words' left and right (sheet units): its letters run through `stops` across them
  ["pens", "array<vec4f, 4>"], // the kit's PENS in order (n: PENS[n − 1]), sRGB
  ["highlighters", "array<vec4f, 5>"], // the kit's HIGHLIGHTERS in order, sRGB, w 1 where the host named it
  ["stops", "array<vec4f, 4>"], // the centre's four colours, left to right (a map coloured by branch)
] as const);

/** The pass's own knobs (one block a slot): the pen's clock, `penNow(ms)` — whole seconds and the ms past them. */
export const MapKnobs = defineStruct("MapKnobs", [["pen", "vec4f"]] as const);

/** A part, as the shader reads it: four vec4s of its own and one that says what it is and when it is drawn. */
export const MapPart = defineStruct("MapPart", [
  ["a", "vec4f"],
  ["b", "vec4f"],
  ["c", "vec4f"],
  ["d", "vec4f"],
  ["m", "vec4f"],
] as const);

/** Floats a part: five vec4s. */
export const PART_FLOATS = 20;

/** What a part is (`m.x`; sheet.wgsl's `MAP_*` constants are the same numbers). */
export const PART = {
  /** The paper and its shadow: the map's first part, always. */
  paper: 0,
  /** An idea's words: a = its box (centre, half), b = its run's base, its layout's origin, its em, c = its colour. */
  words: 1,
  /** A web's tick or line: a = its ends, b = half width, bow, presence. */
  tick: 2,
  /** A keeper's ring: a = its centre and radii, b = half width, turn, where the pen sets off, presence. */
  ring: 3,
  /**
   * A piece of a tree's curve: a = its ends, b = half widths at them and where they lie along the curve, d = presence, the
   * curve's length, and the way the curve runs at its two ends (radians; past ±π: the curve's own end).
   */
  piece: 4,
  /** The caret: a = its left, top, width and height. */
  caret: 5,
  /**
   * The contour round what is selected, read from the field its pieces laid (`holdWords`, `holdLine`): a = the box it
   * covers (centre, half), b = its line's half width (CSS px) and presence, its wash's presence and the wash's where it
   * pools at the line.
   */
  contour: 6,
  /** A soft wash under the idea that leads several, inside the contour: a = its box (centre, half), b = its pad and presence, c = its colour. */
  lead: 7,
  /** The box drawn on the paper: a = its corners, b = the pencil's half width and the corner (CSS px), the wash's presence. */
  box: 8,
  /**
   * An idea's words on the RASTER's road: a = its bitmap's box (centre, half), b = the bitmap's texels in the raster
   * atlas (x, y, w, h), c = its colour, d = texels a sheet unit, then the bitmap's top-left (sheet units).
   */
  raster: 9,
  /** A wash under words the pen does not draw (the raster's road): a = its corners. */
  wash: 10,
  /**
   * THE CONTOUR'S FIELD, drawn into a target of its own before the frame's pass (pass.ts), never on the paper. A piece
   * round an idea's words: a = their box (centre, half), b = how far it stands off them across (sheet units; and the least,
   * CSS px), and its weight as it begins and as it ends (its moment runs it from the one to the other), c = its colour,
   * d = how far it stands off them up and down.
   */
  holdWords: 11,
  /** A piece along a branch: a = its ends, b = as the words' (its radius), c = its colour. */
  holdLine: 12,
} as const;

/** How a part is coloured (`c.w`): the sheet's own pen, the colour it carries, or the centre's run through its stops. */
export const INK = { own: 0, colour: 1, centre: 2 } as const;

/** A stroke already on the paper: its start long before any clock (finite: WGSL may assume no infinities). */
export const BEFORE = -1.0e30;

/** The most maps one slot's pass draws (the record store grows to it). */
export const MAX_MAPS = 256;

/** A map's sheet as resolved (kind.ts `resolveSheet`) — what the pass draws and the pick reads. */
export interface SheetGeometry {
  /** The sheet as drawn: its centre and half extents (the hold's scale in), world units. */
  readonly centre: readonly [number, number];
  readonly half: readonly [number, number];
  /** The centre's word as drawn, world units — the sheet units' origin. */
  readonly origin: readonly [number, number];
  readonly scale: number;
  readonly lift: number;
  readonly radius: number;
  readonly slope: readonly [number, number];
  readonly shadow: {
    readonly sigma: number;
    readonly alpha: number;
    readonly sigmaPerUnit: number;
  };
  readonly thickness: number;
  readonly alpha: number;
  /** The object is in a hand, opened: a press names its parts (an idea, the paper), not the object. */
  readonly held: boolean;
}

/** One map for the pass: its sheet, its colours, and whose parts it draws. */
export interface SheetInstance {
  readonly geometry: SheetGeometry;
  /** The key its parts are kept under in the parts store. */
  readonly key: number | string;
  readonly paper: RGB;
  readonly grain: number;
  readonly ink: RGB;
  readonly pencil: RGB;
  readonly pencilAlpha: number;
  readonly washAlpha: number;
  readonly highlight: number;
  /** The strokes' epoch, ms on the desk's clock. */
  readonly epoch: number;
  /** The centre's words' left and right, sheet units. */
  readonly span: readonly [number, number];
  readonly pens: readonly RGB[];
  readonly highlighters: readonly (RGB | undefined)[];
  readonly stops: readonly RGB[];
}

const flat = (colours: readonly (RGB | undefined)[], n: number): number[] => {
  const out: number[] = [];
  for (let i = 0; i < n; i += 1) {
    const c = colours[i];
    out.push(...(c === undefined ? [0, 0, 0, 0] : [c[0], c[1], c[2], 1]));
  }
  return out;
};

export function sheetValues(r: SheetInstance) {
  const G = r.geometry;
  const whole = Math.floor(r.epoch / 1000);
  return {
    centre: G.centre,
    half: G.half,
    slope: G.slope,
    origin: G.origin,
    radius: G.radius,
    lift: G.lift,
    alpha: G.alpha,
    scale: G.scale,
    shadow: [G.shadow.sigma, G.shadow.alpha, G.shadow.sigmaPerUnit, G.thickness],
    paper: [r.paper[0], r.paper[1], r.paper[2], r.grain],
    ink: [r.ink[0], r.ink[1], r.ink[2], 0],
    pencil: [r.pencil[0], r.pencil[1], r.pencil[2], r.pencilAlpha],
    wash: [r.washAlpha, r.highlight, whole, r.epoch - whole * 1000],
    span: [r.span[0], r.span[1], 0, 0],
    pens: flat(r.pens, 4),
    highlighters: flat(r.highlighters, 5),
    stops: flat(r.stops, 4),
  };
}

/** A part's twenty floats, written into `out` at part `i`. */
export function putPart(
  out: Float32Array,
  i: number,
  kind: number,
  a: readonly number[],
  b: readonly number[] = [],
  c: readonly number[] = [],
  d: readonly number[] = [],
  start = BEFORE,
  dur = 0,
): void {
  const o = i * PART_FLOATS;
  for (let k = 0; k < 4; k += 1) {
    out[o + k] = a[k] ?? 0;
    out[o + 4 + k] = b[k] ?? 0;
    out[o + 8 + k] = c[k] ?? 0;
    out[o + 12 + k] = d[k] ?? 0;
  }
  out[o + 16] = kind;
  out[o + 17] = start;
  out[o + 18] = dur;
  out[o + 19] = 0;
}
