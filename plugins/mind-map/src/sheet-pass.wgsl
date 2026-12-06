// The slot is lit from elsewhere (a mini mat's inside): the pass's second pipeline — a pipeline constant, never a uniform flag.
override LIT_ELSEWHERE: bool = false;

@group(0) @binding(0) var<uniform> u: MatUniforms;
@group(0) @binding(1) var<storage, read> sheets: array<MapSheet>;
@group(0) @binding(2) var gobo_tex: texture_2d<f32>;      // the slot's animated gobo silhouette
@group(0) @binding(3) var gobo_samp: sampler;
@group(0) @binding(4) var noise_tex: texture_2d<f32>;
@group(0) @binding(5) var noise_samp: sampler;
@group(0) @binding(6) var<storage, read> order: array<u32>;   // the record store's draw list: a map's paint index → its record's slot
@group(0) @binding(7) var<storage, read> draws: array<vec2u>; // the parts' draw list: instance → (its map's paint index, its part)
@group(0) @binding(8) var<storage, read> parts: array<MapPart>; // every map's parts, in sheet units (one store, every slot's)
@group(0) @binding(9) var map_hand_runs: texture_2d<f32>;     // THE PEN: the kind's run store — rgba32float, read texel by texel
@group(0) @binding(10) var map_hand_atlas: texture_2d<f32>;   // …the face's atlas, every level
@group(0) @binding(11) var map_hand_samp: sampler;            // …its sampler
@group(0) @binding(12) var<uniform> map_k: MapKnobs;          // the slot's knobs: the pen's clock
@group(0) @binding(13) var raster_tex: texture_2d<f32>;       // the raster's road: ideas' bitmaps, packed (r8 coverage)
@group(0) @binding(14) var raster_samp: sampler;

struct VSOut {
  @builtin(position) clip: vec4f,
  @location(0) @interpolate(flat) sheet: u32,
  @location(1) @interpolate(flat) part: u32,
}

const CORNERS = array<vec2f, 6>(
  vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0),
  vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0),
);

@vertex
fn vs(@builtin(vertex_index) vid: u32, @builtin(instance_index) iid: u32) -> VSOut {
  var out: VSOut;
  out.clip = vec4f(2.0, 2.0, 2.0, 1.0);   // degenerate: a culled instance collapses
  let draw = draws[iid];
  let slot = order[draw.x];
  out.sheet = slot;
  out.part = draw.y;
  let S = sheets[slot];
  let P = parts[draw.y];
  let zoom = mat_zoom(u);
  let px = 1.0 / (zoom * mat_dpr(u));
  let kind = u32(P.m.x + 0.5);
  // the part's box in the world, grown by what its fragment paints past it and the AA
  var lo = vec2f(0.0);
  var hi = vec2f(0.0);
  if (kind == MAP_PAPER) {
    let hb = S.shadow.w + S.lift;
    let reach = length(S.slope) * hb + 2.5 * (S.shadow.x + S.shadow.z * hb) + 3.0 * px;
    lo = S.centre - S.half - vec2f(reach);
    hi = S.centre + S.half + vec2f(reach);
  } else {
    var c = P.a.xy;
    var h = P.a.zw;
    if (kind == MAP_TICK || kind == MAP_PIECE) {
      c = 0.5 * (P.a.xy + P.a.zw);
      // a tick's bow and width (b.y, b.x); a piece's widths (b.x, b.y)
      h = 0.5 * abs(P.a.zw - P.a.xy) + vec2f(abs(P.b.x) + abs(P.b.y));
    } else if (kind == MAP_RING) {
      h = P.a.zw * 1.25 + vec2f(P.b.x);
    } else if (kind == MAP_CARET) {
      c = P.a.xy + 0.5 * P.a.zw;
      h = 0.5 * P.a.zw;
    } else if (kind == MAP_BOX || kind == MAP_WASH) {
      c = 0.5 * (P.a.xy + P.a.zw);
      h = 0.5 * abs(P.a.zw - P.a.xy) + vec2f(P.b.x);
    } else if (kind == MAP_BRACKETS) {
      h = P.a.zw + vec2f(P.b.y);
    } else if (kind == MAP_SLOT) {
      h = P.a.zw + vec2f(P.b.x);
    }
    let grow = vec2f(2.0 * px / max(S.scale, 1.0e-4));
    lo = S.origin + (c - h - grow) * S.scale;
    hi = S.origin + (c + h + grow) * S.scale;
  }
  let lo_css = (lo - u.cam.xy) * zoom;
  let hi_css = (hi - u.cam.xy) * zoom;
  if (hi_css.x < u.box.x || hi_css.y < u.box.y || lo_css.x > u.box.x + u.box.z || lo_css.y > u.box.y + u.box.w) { return out; }
  let pos = mix(lo_css, hi_css, CORNERS[vid] * 0.5 + 0.5);
  out.clip = vec4f(pos.x / u.view.x * 2.0 - 1.0, 1.0 - pos.y / u.view.y * 2.0, 0.0, 1.0);
  return out;
}

@fragment
fn fs(in: VSOut) -> @location(0) vec4f {
  let S = sheets[in.sheet];
  let P = parts[in.part];
  let dpr = mat_dpr(u);
  let px = 1.0 / (mat_zoom(u) * dpr);
  let p = in.clip.xy * px + u.cam.xy;   // device px → world
  let c = shade_part(S, P, u, p, px, in.clip.xy, map_hand_runs, map_hand_atlas, map_hand_samp, map_k.pen.xy,
                     raster_tex, raster_samp, gobo_tex, gobo_samp, noise_tex, noise_samp, LIT_ELSEWHERE);
  if (c.a < 0.002) { discard; }
  return c * (S.alpha * u.view.w * portal_cover(in.clip.xy / dpr, u.portals, u.clips, dpr));
}
