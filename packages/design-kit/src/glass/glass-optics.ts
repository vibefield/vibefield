// The liquid glass's optics (DESIGN.md §5 "The liquid glass"; LG-2a, 2026-12-06): ONE model of a piece of glass, from
// which both the lens's displacement map and the rim's light are drawn. Pure — no DOM — so a unit row pins every number,
// and the registry (lens-registry.ts) only encodes what this returns.
//
// A piece is a slab of glass `thickness` high whose top falls to nothing across a `bezel` along its rim, on a convex
// squircle: at depth d in from the rim the bezel stands (1 − (1 − t)⁴)^¼ of the slab's height, t = d / bezel. Seen from
// straight above, a ray entering the bezel bends at its slope by Snell's law and lands `refractShift(d)` further IN. So
// the rim shows, folded and magnified, what lies deeper under the piece; the flat middle shows what is under it
// unmoved; and nothing outside the piece is ever read, where a backdrop filter has no pixels. The rim's light is the
// same geometry lit by a lamp at the upper left.

/** Glass's index of refraction (DESIGN.md §5). */
export const GLASS_INDEX = 1.5;

/** The direction TO the lamp, a unit vector in the page's axes (y down): the upper left (DESIGN.md §5). */
export const GLASS_LAMP: { readonly x: number; readonly y: number } = (() => {
  const length = Math.hypot(-0.55, -0.84);
  return { x: -0.55 / length, y: -0.84 / length };
})();

/** The middle of a map's channel: no displacement. */
export const LENS_FLAT = 128;

/** The pixels a map is drawn at per CSS pixel: the lens's map at one, the light's picture at two (DESIGN.md §5). */
export const LENS_DENSITY = 1;
export const LIGHT_DENSITY = 2;

/** How finely the bezel is sampled for its largest shift. */
const SHIFT_SAMPLES = 400;

/** The bezel's height at t = depth / bezel, 0 at the rim to 1 at its inner edge: the convex squircle. */
function bezelHeight(t: number): number {
  const u = 1 - t;
  return Math.max(0, 1 - u ** 4) ** 0.25;
}

/** The bezel's slope, d(height)/dt. */
function bezelSlope(t: number): number {
  const u = 1 - t;
  return u ** 3 * Math.max(1e-6, 1 - u ** 4) ** -0.75;
}

/** The bezel a piece wears: the token's, or its corner's radius where that is smaller (never less than nothing). */
export function bezelOf(radius: number, bezel: number): number {
  return Math.max(0, Math.min(bezel, radius));
}

/** How far further in (CSS px) the backdrop is read at `depth` px in from the rim: nothing at or outside the rim,
 * nothing from the bezel's inner edge in, and the refracted shift between. */
export function refractShift(depth: number, bezel: number, thickness: number): number {
  if (depth <= 0 || depth >= bezel) return 0;
  const t = Math.max(depth / bezel, 1e-4);
  const incidence = Math.atan((thickness / bezel) * bezelSlope(t));
  const refracted = Math.asin(Math.sin(incidence) / GLASS_INDEX);
  return thickness * bezelHeight(t) * Math.tan(incidence - refracted);
}

/** The largest shift across the bezel, sampled finely (0 for a bezel of nothing). */
export function largestShift(bezel: number, thickness: number): number {
  let most = 0;
  for (let i = 1; i <= SHIFT_SAMPLES; i++) {
    most = Math.max(most, refractShift((i / SHIFT_SAMPLES) * bezel, bezel, thickness));
  }
  return most;
}

/** Where a point stands to a rounded rectangle centred on the origin: its signed distance from the rim (negative
 * inside) and the rim's outward unit normal nearest it. `x`, `y` from the centre; the half sizes and the corner in
 * CSS px. */
export function roundRectEdge(
  x: number,
  y: number,
  halfWidth: number,
  halfHeight: number,
  radius: number,
): { readonly distance: number; readonly nx: number; readonly ny: number } {
  const qx = Math.abs(x) - (halfWidth - radius);
  const qy = Math.abs(y) - (halfHeight - radius);
  const ax = Math.max(qx, 0);
  const ay = Math.max(qy, 0);
  const outside = Math.hypot(ax, ay);
  const distance = outside + Math.min(Math.max(qx, qy), 0) - radius;
  let nx: number;
  let ny: number;
  if (qx > 0 && qy > 0) {
    // in a corner's square: along the corner's own normal
    nx = ax / outside;
    ny = ay / outside;
  } else if (qx > qy) {
    nx = 1;
    ny = 0;
  } else {
    nx = 0;
    ny = 1;
  }
  return { distance, nx: x >= 0 ? nx : -nx, ny: y >= 0 ? ny : -ny };
}

/** The corner a box of this size is drawn with: held to half its shorter side, as CSS draws it. */
const cornerOf = (width: number, height: number, radius: number): number =>
  Math.max(0, Math.min(radius, width / 2, height / 2));

/** A displacement map for `feDisplacementMap`: RGBA bytes, row by row, and the filter's `scale`. */
export interface LensMap {
  readonly bytes: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
  /** Twice the largest shift: the map's channels span it (red and green 0…255 read −shift…+shift). */
  readonly scale: number;
}

/** The lens's map for a piece of `width × height` (whole CSS px) with corners of `radius`, at one pixel to the CSS
 * pixel: red the x read and green the y read, 128 none, every read pointing in along the rim's normal by the refracted
 * shift; blue 128 and alpha full throughout. */
export function lensMap(
  width: number,
  height: number,
  radius: number,
  bezel: number,
  thickness: number,
): LensMap {
  const w = Math.max(0, Math.round(width * LENS_DENSITY));
  const h = Math.max(0, Math.round(height * LENS_DENSITY));
  const r = cornerOf(width, height, radius);
  const worn = bezelOf(r, bezel);
  const most = largestShift(worn, thickness);
  const bytes = new Uint8ClampedArray(w * h * 4);
  for (let row = 0; row < h; row++) {
    for (let column = 0; column < w; column++) {
      const edge = roundRectEdge(
        (column + 0.5) / LENS_DENSITY - width / 2,
        (row + 0.5) / LENS_DENSITY - height / 2,
        width / 2,
        height / 2,
        r,
      );
      const push = most > 0 ? refractShift(-edge.distance, worn, thickness) / most : 0;
      const at = (row * w + column) * 4;
      // the read moves against the outward normal: inward
      bytes[at] = LENS_FLAT - edge.nx * push * 127;
      bytes[at + 1] = LENS_FLAT - edge.ny * push * 127;
      bytes[at + 2] = LENS_FLAT;
      bytes[at + 3] = 255;
    }
  }
  return { bytes, width: w, height: h, scale: 2 * most };
}

/** The light's two strengths (DESIGN.md §5: `--vf-glass-highlight`, `--vf-glass-shade`). */
export interface LightStrengths {
  readonly highlight: number;
  readonly shade: number;
}

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));
const smoothstep = (from: number, to: number, value: number): number => {
  const t = clamp01((value - from) / (to - from));
  return t * t * (3 - 2 * t);
};

/** The rim's light's own numbers (DESIGN.md §5 "The light"), named so the desk's frame draws the same light from them
 * (LG-2b, 2026-12-06: its WGSL is written from these): how sharply the rim's facing gathers the light toward the lamp
 * and away from it, the share away, the hairline's width (CSS px), the glow's and the shade's reach (shares of the
 * bezel), their weights, and the faint even line under them. */
export const GLASS_RIM = {
  toward: 2.2,
  away: 2.6,
  awayShare: 0.55,
  line: 1.5,
  lineWeight: 0.95,
  glowReach: 0.45,
  glowWeight: 0.3,
  even: 0.22,
  shadeReach: 0.9,
  shadeBase: 0.45,
  shadeAway: 0.55,
} as const;

/** The rim's light at `depth` px in from the rim, where the rim's outward normal is (nx, ny): how lit (0…1) and how
 * shaded (0…1). A highlight where the rim faces the lamp and one 55% as strong where it faces away, each a hairline
 * at the very rim with a soft glow inside it across 45% of the bezel; under them a faint even line; and a soft inner
 * shade across 90% of the bezel, heavier facing away. */
export function rimLight(
  depth: number,
  nx: number,
  ny: number,
  bezel: number,
  strengths: LightStrengths,
): { readonly lit: number; readonly shaded: number } {
  const R = GLASS_RIM;
  const facing = nx * GLASS_LAMP.x + ny * GLASS_LAMP.y;
  const toward = Math.max(facing, 0) ** R.toward;
  const away = Math.max(-facing, 0) ** R.away;
  const line = 1 - smoothstep(0, R.line, depth);
  const glow = bezel > 0 ? (1 - clamp01(depth / (bezel * R.glowReach))) ** 2 : 0;
  const lit =
    strengths.highlight *
    ((toward + R.awayShare * away) * (R.lineWeight * line + R.glowWeight * glow) + R.even * line);
  const wide = bezel > 0 ? (1 - clamp01(depth / (bezel * R.shadeReach))) ** 2 : 0;
  const shaded = strengths.shade * wide * (R.shadeBase + R.shadeAway * Math.max(-facing, 0));
  return { lit: clamp01(lit), shaded: clamp01(shaded) };
}

/** A picture of the rim's light: RGBA bytes, row by row, straight alpha. */
export interface LightMap {
  readonly bytes: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
}

/** The rim's light for a piece of `width × height` with corners of `radius`, at two pixels to the CSS pixel, to lay
 * over the tint: white where lit, black where shaded, nothing in the flat middle or past the rim (a pixel's centre
 * more than ¾ of a CSS px outside it, which the piece's own corners clip). */
export function lightMap(
  width: number,
  height: number,
  radius: number,
  bezel: number,
  strengths: LightStrengths,
): LightMap {
  const w = Math.max(0, Math.round(width * LIGHT_DENSITY));
  const h = Math.max(0, Math.round(height * LIGHT_DENSITY));
  const r = cornerOf(width, height, radius);
  const worn = bezelOf(r, bezel);
  const bytes = new Uint8ClampedArray(w * h * 4);
  for (let row = 0; row < h; row++) {
    for (let column = 0; column < w; column++) {
      const edge = roundRectEdge(
        (column + 0.5) / LIGHT_DENSITY - width / 2,
        (row + 0.5) / LIGHT_DENSITY - height / 2,
        width / 2,
        height / 2,
        r,
      );
      if (edge.distance > 0.75) continue;
      const { lit, shaded } = rimLight(
        Math.max(-edge.distance, 0),
        edge.nx,
        edge.ny,
        worn,
        strengths,
      );
      // the shade under the light: alpha composes the two, and the colour is the light's share of it
      const alpha = lit + shaded * (1 - lit);
      const value = alpha > 0 ? (lit / alpha) * 255 : 0;
      const at = (row * w + column) * 4;
      bytes[at] = value;
      bytes[at + 1] = value;
      bytes[at + 2] = value;
      bytes[at + 3] = alpha * 255;
    }
  }
  return { bytes, width: w, height: h };
}
