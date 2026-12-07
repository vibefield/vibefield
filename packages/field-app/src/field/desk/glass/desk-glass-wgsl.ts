import {
  GLASS_INDEX,
  GLASS_LAMP,
  GLASS_LUMINANCE,
  GLASS_RIM,
  GUARD_STRENGTH,
} from "@vibefield/design-kit/glass";
import { DESK_GLASS } from "./desk-glass-model";

// THE GLASS IN THE DESK'S FRAME, ITS SHADER (LG-2b, 2026-12-06; DESIGN.md §5 "The glass in the desk's frame"). The lens's
// model (the kit's `glass-optics.ts`) in WGSL, its sums in the lens's own order, its numbers the kit's own constants
// written in below — never copied — so the two say the same picture. Three pipelines over one block (`Glass`, packed by
// `packDeskGlass`), each a 4-vertex strip an instance (a piece):
//   across  (`cellVs`) a quad a piece over its cell of the atlas: the frame beneath read at the cell's place on the
//           canvas, each tap guarded (the guard reads the backdrop before the frost, as the lens's does), along x;
//   down    (`cellVs`) the same cells, softened along y, never past their own cell;
//   pieceFs (`pieceVs`) into ICE's over pass, a quad a piece covering it and its shadow's reach, premultiplied over the
//           frame ICE laid: outside the piece its shadow's layers (a rounded box's Gaussian, exact across x and sampled
//           down y, after Evan Wallace's "Fast Rounded Rectangle Shadows"), inside it the glass — the softened desk
//           read where the slab bends the ray (inward, by Snell's law over the squircle bezel), the ONE colour matrix
//           (saturate with the brightness folded in), the tint, and the rim's light over the tint.
// The frost is a Gaussian of σ `--vf-glass-blur` taken in 2 × 6 + 1 taps 0.4 σ apart, at half the device pixels.
// There is no colour fringe: one read a pixel, as the lens bends once.

/** The bindings every entry reads: the block, a linear sampler, and the texture it softens or reads. */
export const DESK_GLASS_BINDING = { block: 0, sampler: 1, texture: 2 } as const;

/** A number as WGSL spells a float. */
const f = (value: number): string => {
  const text = String(value);
  return /[.e]/u.test(text) ? text : `${text}.0`;
};

/** The shader's text. */
export const DESK_GLASS_WGSL = /* wgsl */ `
const SHADOWS: i32 = ${DESK_GLASS.shadows};
// the model's own constants (the kit's glass-optics.ts and lens-registry.ts)
const IOR: f32 = ${f(GLASS_INDEX)};
const LAMP: vec2f = vec2f(${f(GLASS_LAMP.x)}, ${f(GLASS_LAMP.y)});
const GUARD: f32 = ${f(GUARD_STRENGTH)};
const LUMA: vec3f = vec3f(${GLASS_LUMINANCE.map(f).join(", ")});
const RIM_TOWARD: f32 = ${f(GLASS_RIM.toward)};
const RIM_AWAY: f32 = ${f(GLASS_RIM.away)};
const RIM_AWAY_SHARE: f32 = ${f(GLASS_RIM.awayShare)};
const RIM_LINE: f32 = ${f(GLASS_RIM.line)};
const RIM_LINE_WEIGHT: f32 = ${f(GLASS_RIM.lineWeight)};
const RIM_GLOW_REACH: f32 = ${f(GLASS_RIM.glowReach)};
const RIM_GLOW_WEIGHT: f32 = ${f(GLASS_RIM.glowWeight)};
const RIM_EVEN: f32 = ${f(GLASS_RIM.even)};
const RIM_SHADE_REACH: f32 = ${f(GLASS_RIM.shadeReach)};
const RIM_SHADE_BASE: f32 = ${f(GLASS_RIM.shadeBase)};
const RIM_SHADE_AWAY: f32 = ${f(GLASS_RIM.shadeAway)};
// the frost's taps each side, and their spacing in σ
const TAPS: i32 = 6;
const TAP: f32 = 0.4;

struct Piece {
  box: vec4f,     // centre x, y and half width, height: CSS px of the desk's canvas
  cell: vec4f,    // its cell of the atlas: x, y, width, height (texels)
  shape: vec4f,   // the corner, the bezel it wears, the slab's thickness, the frost's σ (CSS px)
  tone: vec4f,    // saturate, brightness, highlight, shade
  guard: vec4f,   // the floor and the ceiling (-1: none), the quad's reach (CSS px), the shadows' count
  tint: vec4f,    // --vf-chrome-solid, its alpha times --vf-glass-tint
  fall: array<vec4f, ${DESK_GLASS.shadows}>,  // each shadow's fall: offset x, y, sigma, spread (CSS px)
  ink: array<vec4f, ${DESK_GLASS.shadows}>,   // each shadow's colour, straight alpha
};
struct Glass {
  view: vec4f,    // the canvas (CSS px), device px per CSS px each way
  atlas: vec4f,   // the atlas (texels), texels per CSS px, the margin kept round a piece (CSS px)
  count: vec4f,   // pieces
  pieces: array<Piece, ${DESK_GLASS.most}>,
};

@group(0) @binding(${DESK_GLASS_BINDING.block}) var<uniform> g: Glass;
@group(0) @binding(${DESK_GLASS_BINDING.sampler}) var lin: sampler;
@group(0) @binding(${DESK_GLASS_BINDING.texture}) var source: texture_2d<f32>;

// ── the atlas ──────────────────────────────────────────────────────────────────────────────────────────────────────
struct Cell {
  @builtin(position) at: vec4f,
  @location(0) @interpolate(flat) piece: u32,
};

@vertex
fn cellVs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> Cell {
  let corner = vec2f(f32(v & 1u), f32((v >> 1u) & 1u));
  let cell = g.pieces[i].cell;
  let texel = cell.xy + corner * cell.zw;
  return Cell(vec4f(texel.x / g.atlas.x * 2.0 - 1.0, 1.0 - texel.y / g.atlas.y * 2.0, 0.0, 1.0), i);
}

/** Where a piece's cell begins on the canvas, CSS px: its box less the margin. */
fn cellOrigin(box: vec4f) -> vec2f {
  return box.xy - box.zw - vec2f(g.atlas.w);
}

fn weight(k: i32) -> f32 {
  let x = f32(k) * TAP;
  return exp(-0.5 * x * x);
}

/** The guard (DESIGN.md §5): by day what is darker than the floor lifted 85% of the way to it, the lift added to each
 * channel; by night each channel multiplied by one less 85% of the luminance's excess over the ceiling. Each reads the
 * backdrop's own luminance; below 0 is none. */
fn guarded(c: vec3f, lift: f32, dim: f32) -> vec3f {
  let lum = dot(c, LUMA);
  var shown = c;
  if (lift >= 0.0) {
    shown = clamp(shown + vec3f(clamp(GUARD * (lift - lum), 0.0, 1.0)), vec3f(0.0), vec3f(1.0));
  }
  if (dim >= 0.0) {
    shown = shown * clamp(1.0 - GUARD * (lum - dim), 0.0, 1.0);
  }
  return shown;
}

@fragment
fn across(c: Cell) -> @location(0) vec4f {
  let box = g.pieces[c.piece].box;
  let cell = g.pieces[c.piece].cell;
  let guard = g.pieces[c.piece].guard;
  let at = cellOrigin(box) + (c.at.xy - cell.xy) / g.atlas.z;
  let size = vec2f(textureDimensions(source));
  let spacing = max(g.pieces[c.piece].shape.w, 0.01) * TAP;
  var sum = vec3f(0.0);
  var total = 0.0;
  for (var k = -TAPS; k <= TAPS; k++) {
    let w = weight(k);
    let uv = (at + vec2f(f32(k) * spacing, 0.0)) * g.view.zw / size;
    sum += guarded(textureSampleLevel(source, lin, uv, 0.0).rgb, guard.x, guard.y) * w;
    total += w;
  }
  return vec4f(sum / total, 1.0);
}

@fragment
fn down(c: Cell) -> @location(0) vec4f {
  let cell = g.pieces[c.piece].cell;
  let size = vec2f(textureDimensions(source));
  let spacing = max(g.pieces[c.piece].shape.w, 0.01) * TAP * g.atlas.z;
  var sum = vec3f(0.0);
  var total = 0.0;
  for (var k = -TAPS; k <= TAPS; k++) {
    let w = weight(k);
    let y = clamp(c.at.y + f32(k) * spacing, cell.y + 0.5, cell.y + cell.w - 0.5);
    sum += textureSampleLevel(source, lin, vec2f(c.at.x, y) / size, 0.0).rgb * w;
    total += w;
  }
  return vec4f(sum / total, 1.0);
}

// ── the pieces ─────────────────────────────────────────────────────────────────────────────────────────────────────
struct Quad {
  @builtin(position) at: vec4f,
  @location(0) @interpolate(flat) piece: u32,
};

@vertex
fn pieceVs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> Quad {
  let box = g.pieces[i].box;
  let corner = vec2f(f32(v & 1u), f32((v >> 1u) & 1u)) * 2.0 - 1.0;
  let at = box.xy + corner * (box.zw + vec2f(g.pieces[i].guard.z));
  return Quad(vec4f(at.x / g.view.x * 2.0 - 1.0, 1.0 - at.y / g.view.y * 2.0, 0.0, 1.0), i);
}

/** Where a point stands to a rounded box centred on the origin: its signed distance from the rim (negative inside) and
 * the rim's outward normal nearest it (the kit's roundRectEdge). */
struct Edge {
  d: f32,
  n: vec2f,
};
fn edgeOf(c: vec2f, ext: vec2f, r: f32) -> Edge {
  let q = abs(c) - (ext - vec2f(r));
  let a = max(q, vec2f(0.0));
  let outside = length(a);
  let d = outside + min(max(q.x, q.y), 0.0) - r;
  var n = vec2f(0.0, 1.0);
  if (q.x > 0.0 && q.y > 0.0) {
    n = a / max(outside, 1e-6);
  } else if (q.x > q.y) {
    n = vec2f(1.0, 0.0);
  }
  return Edge(d, n * vec2f(select(-1.0, 1.0, c.x >= 0.0), select(-1.0, 1.0, c.y >= 0.0)));
}

/** How far further in (CSS px) the desk is read at depth d: Snell's law at the squircle bezel's slope, through the
 * slab's height there (the kit's refractShift). */
fn shift(d: f32, bezel: f32, thick: f32) -> f32 {
  if (d <= 0.0 || d >= bezel) {
    return 0.0;
  }
  let t = max(d / bezel, 1e-4);
  let u = 1.0 - t;
  let u4 = u * u * u * u;
  let height = pow(max(1.0 - u4, 0.0), 0.25);
  let slope = u * u * u * pow(max(1.0 - u4, 1e-6), -0.75);
  let incidence = atan((thick / bezel) * slope);
  let refracted = asin(sin(incidence) / IOR);
  return thick * height * tan(incidence - refracted);
}

/** The rim's light at depth d with outward normal n (the kit's rimLight): how lit, how shaded. */
fn rimLight(d: f32, n: vec2f, bezel: f32, highlight: f32, shade: f32) -> vec2f {
  let facing = dot(n, LAMP);
  let toward = pow(max(facing, 0.0), RIM_TOWARD);
  let away = pow(max(-facing, 0.0), RIM_AWAY);
  let line = 1.0 - smoothstep(0.0, RIM_LINE, d);
  var glow = 0.0;
  var wide = 0.0;
  if (bezel > 0.0) {
    glow = pow(1.0 - clamp(d / (bezel * RIM_GLOW_REACH), 0.0, 1.0), 2.0);
    wide = pow(1.0 - clamp(d / (bezel * RIM_SHADE_REACH), 0.0, 1.0), 2.0);
  }
  let lit = highlight * ((toward + RIM_AWAY_SHARE * away) * (RIM_LINE_WEIGHT * line + RIM_GLOW_WEIGHT * glow) + RIM_EVEN * line);
  let shaded = shade * wide * (RIM_SHADE_BASE + RIM_SHADE_AWAY * max(-facing, 0.0));
  return vec2f(clamp(lit, 0.0, 1.0), clamp(shaded, 0.0, 1.0));
}

/** The softened desk under a piece at canvas point q (CSS px), held inside its cell. */
fn frosted(box: vec4f, cell: vec4f, q: vec2f) -> vec3f {
  let size = vec2f(textureDimensions(source));
  let t = clamp((q - cellOrigin(box)) * g.atlas.z, vec2f(0.5), cell.zw - vec2f(0.5));
  return textureSampleLevel(source, lin, (cell.xy + t) / size, 0.0).rgb;
}

/** The glass at canvas point q inside piece i, in the lens's order: the frost (already guarded) read where the slab
 * bends the ray, the one colour matrix, the tint, the rim's light over the tint. */
fn glassAt(i: u32, q: vec2f, e: Edge) -> vec3f {
  let shape = g.pieces[i].shape;
  let tone = g.pieces[i].tone;
  let tint = g.pieces[i].tint;
  let depth = max(-e.d, 0.0);
  var c = frosted(g.pieces[i].box, g.pieces[i].cell, q - e.n * shift(depth, shape.y, shape.z));
  c = clamp(mix(vec3f(dot(c, LUMA)), c, tone.x) * tone.y, vec3f(0.0), vec3f(1.0));
  c = mix(c, tint.rgb, tint.a);
  let l = rimLight(depth, e.n, shape.y, tone.z, tone.w);
  let alpha = l.x + l.y * (1.0 - l.x);
  return c * (1.0 - alpha) + vec3f(l.x);
}

fn erf2(x: vec2f) -> vec2f {
  let s = sign(x);
  let a = abs(x);
  var y = 1.0 + (0.278393 + (0.230389 + 0.078108 * (a * a)) * a) * a;
  y = y * y;
  return s - s / (y * y);
}
/** One row of a rounded box blurred by sigma: exact across x. */
fn shadowRow(x: f32, y: f32, sigma: f32, r: f32, ext: vec2f) -> f32 {
  let delta = min(ext.y - r - abs(y), 0.0);
  let curved = ext.x - r + sqrt(max(0.0, r * r - delta * delta));
  let span = 0.5 + 0.5 * erf2((x + vec2f(-curved, curved)) * (0.70710678 / sigma));
  return span.y - span.x;
}
/** A rounded box (centred on the origin) blurred by sigma at point c: four rows down y within three sigma. */
fn boxShadow(c: vec2f, ext: vec2f, sigma: f32, r: f32) -> f32 {
  let low = c.y - ext.y;
  let high = c.y + ext.y;
  let start = clamp(-3.0 * sigma, low, high);
  let end = clamp(3.0 * sigma, low, high);
  let dy = (end - start) / 4.0;
  var y = start + dy * 0.5;
  var v = 0.0;
  for (var k = 0; k < 4; k++) {
    v += shadowRow(c.x, c.y - y, sigma, r, ext) * exp(-(y * y) / (2.0 * sigma * sigma)) / (2.5066283 * sigma) * dy;
    y += dy;
  }
  return v;
}

@fragment
fn pieceFs(q: Quad) -> @location(0) vec4f {
  let i = q.piece;
  let box = g.pieces[i].box;
  let corner = g.pieces[i].shape.x;
  let at = q.at.xy / g.view.zw;
  let c = at - box.xy;
  let e = edgeOf(c, box.zw, corner);
  // a device pixel's ramp at the rim, as the page clips the piece's corners
  let cover = clamp(0.5 - e.d * g.view.z, 0.0, 1.0);
  // CSS's box-shadow: each layer outside the box, the last listed under the first, its sigma at least half a device px
  var shadow = vec4f(0.0);
  let least = 0.5 / g.view.z;
  for (var k = min(i32(g.pieces[i].guard.w), SHADOWS) - 1; k >= 0; k--) {
    let s = g.pieces[i].fall[k];
    let ink = g.pieces[i].ink[k];
    let a = ink.a * boxShadow(c - s.xy, max(box.zw + vec2f(s.w), vec2f(0.0)), max(s.z, least), max(corner + s.w, 0.0));
    shadow = vec4f(ink.rgb * a, a) + shadow * (1.0 - a);
  }
  var drawn = shadow * (1.0 - cover);
  if (cover > 0.0) {
    drawn += vec4f(glassAt(i, at, e), 1.0) * cover;
  }
  return drawn;
}
`;
