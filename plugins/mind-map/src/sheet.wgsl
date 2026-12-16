// THE MIND MAP as a material — a PURE module: the records `MapSheet` and `MapPart`, the view block `MatUniforms` and
// the textures arrive as parameters; it names no colour (the paper's, the pens' and the pencil's are the record's,
// from the look). A sheet of writing paper lying square on the desk, its shadow cast along the lamp's slope by its
// height, lit by the mat's own light (the kit's `light` piece: the gobo's dapple, the day's chain, the night's); and
// on it, a part each: an idea's words by the PEN (the kit's `hand_ink` over the idea's glyph run, with `ink_marks`'s
// highlighters, wash and lines in the paper's order) — or, for a letter the pen's face lacks, by the RASTER's road
// (their coverage from the raster atlas) — the strokes between and round the words, and what is selected: one contour
// round it all, read from a field its pieces lay (below). Composed after the kit's view · portal · sdf · light · hand · marks pieces (shaders.ts); y runs down.

const MAP_PAPER: u32 = 0u;
const MAP_WORDS: u32 = 1u;
const MAP_TICK: u32 = 2u;
const MAP_RING: u32 = 3u;
const MAP_PIECE: u32 = 4u;
const MAP_CARET: u32 = 5u;
const MAP_CONTOUR: u32 = 6u;
const MAP_LEAD: u32 = 7u;
const MAP_BOX: u32 = 8u;
const MAP_RASTER: u32 = 9u;
const MAP_WASH: u32 = 10u;
const MAP_HOLD_WORDS: u32 = 11u;
const MAP_HOLD_LINE: u32 = 12u;

// A ring overlaps itself where it closes, by this much of a turn (radians).
const MAP_RING_OVER: f32 = 0.6;
const MAP_TAU: f32 = 6.2831853;

fn map_cov(d: f32, px: f32) -> f32 { return clamp(0.5 - d / max(px, 1.0e-5), 0.0, 1.0); }

fn map_erf(x: f32) -> f32 {
  let s = sign(x);
  let a = abs(x);
  let t = 1.0 / (1.0 + 0.3275911 * a);
  let y = 1.0 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * exp(-a * a);
  return s * y;
}
// Gaussian-blurred coverage: 1 well inside (d < 0), 0 well outside.
fn map_blur(d: f32, sigma: f32) -> f32 { return 0.5 - 0.5 * map_erf(d / max(sigma * 1.4142136, 1.0e-4)); }

fn map_over(src: vec4f, dst: vec4f) -> vec4f { return src + dst * (1.0 - src.a); }

// A world point raised h off the desk, in the projector's frame (mat.wgsl desk_of with a height).
fn map_desk_at(u: MatUniforms, world: vec2f, h: f32) -> vec3f {
  return vec3f(u.plane.x + world.x * u.plane.z, u.plane.w + h * u.plane.z, u.plane.y + world.y * u.plane.z);
}

// The day's chain, the night, or a cross-fade of the two (the mat's own colour law on an object's albedo).
fn map_colour(u: MatUniforms, albedo: vec3f, gobo: f32, noise: f32) -> vec3f {
  let a = clamp(albedo, vec3f(0.0), vec3f(1.0));
  let day = shade_mat(u, a, gobo);
  if (u.night.x <= 0.0) { return day; }
  let night = night_mat(u, srgb_to_linear(a), gobo, noise);
  if (u.night.x >= 1.0) { return night; }
  return mix(day, night, u.night.x);
}

// A part's own ink (`c`): the sheet's pen, the colour it carries, or the centre's run through its four stops across
// the centre's words (`x`: the point's place across them, sheet units).
fn map_ink(S: MapSheet, c: vec4f, x: f32) -> vec3f {
  if (c.w < 0.5) { return S.ink.xyz; }
  if (c.w < 1.5) { return c.xyz; }
  let t = clamp((x - S.span.x) / max(S.span.y - S.span.x, 1.0e-3), 0.0, 1.0) * 3.0;
  if (t < 1.0) { return mix(S.stops[0].xyz, S.stops[1].xyz, t); }
  if (t < 2.0) { return mix(S.stops[1].xyz, S.stops[2].xyz, t - 1.0); }
  return mix(S.stops[2].xyz, S.stops[3].xyz, t - 2.0);
}

// A pen's ink by its number as the kit numbers it (`HandInk.pen`, `InkMarks.pen`): 0 the words' own, n `PENS[n − 1]`.
fn map_pen(S: MapSheet, n: u32, own: vec3f) -> vec3f {
  switch n {
    case 1u: { return S.pens[0].xyz; }
    case 2u: { return S.pens[1].xyz; }
    case 3u: { return S.pens[2].xyz; }
    case 4u: { return S.pens[3].xyz; }
    default: { return own; }
  }
}

// A highlighter by its number (`InkMarks.tint`): n `HIGHLIGHTERS[n − 1]` — its colour, and 1 where the host named it.
fn map_highlighter(S: MapSheet, n: u32) -> vec4f {
  switch n {
    case 1u: { return S.highlighters[0]; }
    case 2u: { return S.highlighters[1]; }
    case 3u: { return S.highlighters[2]; }
    case 4u: { return S.highlighters[3]; }
    case 5u: { return S.highlighters[4]; }
    default: { return vec4f(0.0); }
  }
}

// The paper's albedo at a fragment: its colour and its fibre.
fn map_paper(S: MapSheet, bn: vec3f) -> vec3f {
  return S.paper.xyz + vec3f((bn.x - 0.5) * 2.0 * S.paper.w);
}

// A stroke as it is read at a point: x its coverage (its presence in it), y how far along it the point lies (0 … 1),
// z its length — what the pen's progress is measured against.

// A tick: from a.xy to a.zw, bowed, thinning a little toward its end.
fn map_tick(a: vec4f, b: vec4f, p: vec2f, aa: f32) -> vec3f {
  let ab = a.zw - a.xy;
  let len = max(length(ab), 1.0e-4);
  let dir = ab / len;
  let nrm = vec2f(-dir.y, dir.x);
  let t = clamp(dot(p - a.xy, dir) / len, 0.0, 1.0);
  let c = a.xy + ab * t + nrm * (b.y * 4.0 * t * (1.0 - t));
  let hw = b.x * (1.0 - 0.3 * t * t);
  let d = length(p - c) - hw;
  return vec3f(map_cov(d, aa) * b.z, t, len);
}

// A ring: a wobbling loop about a.xy with radii a.zw, turned by b.y, set off at b.z, overlapping where it closes.
fn map_ring(a: vec4f, b: vec4f, p: vec2f, aa: f32) -> vec3f {
  let R = max(a.zw, vec2f(1.0e-3));
  let cs = cos(b.y);
  let sn = sin(b.y);
  let d = p - a.xy;
  let q = vec2f(cs * d.x + sn * d.y, -sn * d.x + cs * d.y);
  let qn = q / R;
  let rho = length(qn);
  let grad = length(q / (R * R)) / max(rho, 1.0e-5);
  let phi = atan2(qn.y, qn.x + 1.0e-30);
  let total = MAP_TAU + MAP_RING_OVER;
  var rel = phi - b.z;
  rel = rel - floor(rel / MAP_TAU) * MAP_TAU;
  var best = 0.0;
  var along = 0.0;
  for (var k = 0; k < 2; k = k + 1) {
    let th = rel + MAP_TAU * f32(k);
    if (th > total) { break; }
    let w = th / total;
    let s = 1.0 + 0.045 * sin(1.6 * th + 3.0 * b.z) + 0.085 * w;
    let dist = (rho - s) / max(grad, 1.0e-5);
    let hw = b.x * (0.8 + 0.2 * sin(0.9 * th + b.z));
    let cov = map_cov(abs(dist) - hw, aa);
    if (cov > best) { best = cov; along = w; }
  }
  return vec3f(best * b.w, along, total * 0.5 * (R.x + R.y));
}

// A piece of a curve: from a.xy to a.zw, its half width b.x … b.y, lying b.z … b.w along the whole curve (d.y long). Where
// it meets the next it is cut across the way the curve runs there (d.z, d.w), and the next begins at the same cut.
fn map_piece(a: vec4f, b: vec4f, d: vec4f, p: vec2f, aa: f32) -> vec3f {
  if (d.z < 100.0 && dot(p - a.xy, vec2f(cos(d.z), sin(d.z))) < 0.0) { return vec3f(0.0); }
  if (d.w < 100.0 && dot(p - a.zw, vec2f(cos(d.w), sin(d.w))) >= 0.0) { return vec3f(0.0); }
  let ab = a.zw - a.xy;
  let l2 = max(dot(ab, ab), 1.0e-8);
  let t = clamp(dot(p - a.xy, ab) / l2, 0.0, 1.0);
  let dist = length(p - (a.xy + ab * t)) - mix(b.x, b.y, t);
  return vec3f(map_cov(dist, aa) * d.x, mix(b.z, b.w, t), d.y);
}

// How much of a stroke the pen has drawn at a point `along` it: `since` ms after its start, of `dur`.
fn map_drawn(since: f32, dur: f32, along: f32, len: f32, aa: f32) -> f32 {
  if (since <= 0.0) { return 0.0; }
  if (since >= dur) { return 1.0; }
  return clamp(0.5 + (hand_ease(since / max(dur, 1.0e-3)) - along) * len / max(aa, 1.0e-4), 0.0, 1.0);
}

// ----------------------------------------------------------------------------------------------------- the contour
// What is selected is ONE shape, whatever is in it. Each idea and each branch of it lays a soft FIELD: a box blurred by
// a Gaussian round words, a Gaussian drawn along a line for a branch (its integral, so a curve cut in pieces is the same
// field as the curve whole). The fields are summed, and the contour runs where the sum crosses a half: it swells round
// words, narrows along a branch, and has no seam where they meet. A piece comes and goes by its WEIGHT, so the contour
// flows to an idea and lets one go.

// How far a piece stands off what it goes round, across and up and down; a line, its radius.
fn map_hold_pad(P: MapPart, least: f32) -> vec2f {
  if (u32(P.m.x + 0.5) == MAP_HOLD_LINE) { return vec2f(max(P.b.x, P.b.y * least)); }
  return vec2f(max(P.b.x, P.b.y * least), max(P.d.x, 0.25 * P.b.y * least));
}
// Its blur: of a box, by its half height as padded; of a line, by its radius (a Gaussian along it crosses a half at 1.1774 σ).
fn map_hold_sigma(P: MapPart, least: f32) -> f32 {
  let pad = map_hold_pad(P, least);
  if (u32(P.m.x + 0.5) == MAP_HOLD_LINE) { return pad.x / 1.1774; }
  return 0.5 * min(P.a.z + pad.x, P.a.w + pad.y);
}
// How far past a piece its field is worth drawing.
fn map_hold_reach(P: MapPart, least: f32) -> f32 {
  return map_hold_pad(P, least).x + 3.0 * map_hold_sigma(P, least);
}
fn map_between(x: f32, lo: f32, hi: f32, sigma: f32) -> f32 {
  let s = max(sigma * 1.4142136, 1.0e-4);
  return 0.5 * (map_erf((x - lo) / s) - map_erf((x - hi) / s));
}
// A piece's field at a point (sheet units): 1 deep in it, a half at its edge, 0 away from it.
fn map_hold(P: MapPart, l: vec2f, least: f32) -> f32 {
  let sigma = map_hold_sigma(P, least);
  if (u32(P.m.x + 0.5) == MAP_HOLD_LINE) {
    let ab = P.a.zw - P.a.xy;
    let len = max(length(ab), 1.0e-4);
    let dir = ab / len;
    let d = l - P.a.xy;
    let t = dot(d, dir);
    let off = d - dir * t;
    return exp(-0.5 * dot(off, off) / (sigma * sigma)) * map_between(t, 0.0, len, sigma);
  }
  let h = P.a.zw + map_hold_pad(P, least);
  let q = l - P.a.xy;
  return map_between(q.x, -h.x, h.x, sigma) * map_between(q.y, -h.y, h.y, sigma);
}
// A piece's weight now: from b.z to b.w over its moment (m.y, m.z — as a stroke's). One that comes is quick to appear and
// slow to fill, one that goes holds and then lets go: between two ideas the contour is never gone.
fn map_weight(S: MapSheet, P: MapPart, pen_now: vec2f) -> f32 {
  let since = (pen_now.x - S.wash.z) * 1000.0 + (pen_now.y - S.wash.w) - P.m.y;
  let t = clamp(since / max(P.m.z, 1.0e-3), 0.0, 1.0);
  let left = 1.0 - t;
  return mix(P.b.z, P.b.w, select(t * t, 1.0 - left * left * left, P.b.w >= P.b.z));
}

// A smooth noise, 0 … 1, a period a unit: the hand's waver in the contour, kept to the paper.
fn map_rand(c: vec2i) -> f32 {
  var h = u32(c.x) * 374761393u + u32(c.y) * 668265263u;
  h = (h ^ (h >> 13u)) * 1274126177u;
  return f32((h ^ (h >> 16u)) & 0xffffu) / 65535.0;
}
fn map_waver(p: vec2f) -> f32 {
  let i = vec2i(floor(p));
  let f = fract(p);
  let w = f * f * (3.0 - 2.0 * f);
  return mix(mix(map_rand(i), map_rand(i + vec2i(1, 0)), w.x),
             mix(map_rand(i + vec2i(0, 1)), map_rand(i + vec2i(1, 1)), w.x), w.y);
}

// The contour at a framebuffer pixel: its colour and presence — the line where the field crosses a half, the wash inside
// it, pooled at the line as a wash dries. The colour is its pieces', run together where they meet. `l`: sheet units.
fn map_contour(P: MapPart, u: MatUniforms, l: vec2f, frag: vec2f, field: texture_2d<f32>, samp: sampler) -> vec4f {
  let dpr = mat_dpr(u);
  let size = u.view.xy * dpr;
  // the hand's waver: the line strays a little off its place, and its weight along it
  let n = vec2f(map_waver(l / 38.0 + vec2f(11.0, 3.0)), map_waver(l / 38.0 + vec2f(5.0, 29.0))) - vec2f(0.5);
  let at = frag + n * 2.2 * dpr;
  let v = textureSampleLevel(field, samp, at / size, 0.0);
  if (v.a <= 0.02) { return vec4f(0.0); }
  // the field's slope, a device px: the distance to the half is what is short of it over the slope
  let e = 2.0;
  let gx = textureSampleLevel(field, samp, (at + vec2f(e, 0.0)) / size, 0.0).a - textureSampleLevel(field, samp, (at - vec2f(e, 0.0)) / size, 0.0).a;
  let gy = textureSampleLevel(field, samp, (at + vec2f(0.0, e)) / size, 0.0).a - textureSampleLevel(field, samp, (at - vec2f(0.0, e)) / size, 0.0).a;
  let slope = max(length(vec2f(gx, gy)) / (2.0 * e), 1.0e-5);
  let d = (0.5 - v.a) / slope;
  let hw = P.b.x * dpr * (0.72 + 0.56 * map_waver(l / 21.0 + vec2f(41.0, 17.0)));
  let line = clamp(hw + 0.5 - abs(d), 0.0, 1.0) * P.b.y;
  let inside = clamp(0.5 - d, 0.0, 1.0);
  let pool = 1.0 - smoothstep(0.5, 0.92, v.a);
  let wash = inside * mix(P.b.z, P.b.w, pool);
  return vec4f(v.rgb / v.a, line + wash * (1.0 - line));
}

// THE PAPER and its shadow at world point p: premultiplied colour. px = world units per device px; frag = the
// framebuffer pixel; lit = the slot is lit from elsewhere (a mini mat's inside).
fn shade_paper(S: MapSheet, u: MatUniforms, p: vec2f, px: f32, frag: vec2f,
               gobo_tex: texture_2d<f32>, gobo_samp: sampler, noise_tex: texture_2d<f32>, noise_samp: sampler, lit: bool) -> vec4f {
  let q = p - S.centre;
  let hb = S.shadow.w + S.lift;
  let d0 = sdf_round_box(q, S.half, S.radius);
  let c0 = map_cov(d0, px);
  // its shadow on the desk: the sheet's silhouette cast along the lamp's ground slope, blurred by its height
  let ds = sdf_round_box(q - S.slope * hb, S.half, S.radius);
  let sh = map_blur(ds, S.shadow.x + S.shadow.z * hb) * S.shadow.y * (1.0 - c0);
  var acc = vec4f(0.0, 0.0, 0.0, sh);
  if (c0 <= 0.0) { return acc; }
  let bn = textureSampleLevel(noise_tex, noise_samp, frag * u.noise.z + u.noise.xy, 0.0).rgb;
  var gobo = sample_gobo(u, gobo_tex, gobo_samp, map_desk_at(u, p, hb), bn.z);
  if (lit) { gobo = lit_gobo(u, gobo_tex, gobo_samp, p, hb, map_desk_at(u, p, hb), bn.z); }
  let colour = map_colour(u, map_paper(S, bn), gobo, bn.y);
  return map_over(vec4f(colour * c0, c0), acc);
}

// ONE PART of a map at world point p: premultiplied colour, laid over the paper already drawn under it. hand_runs,
// hand_atlas, hand_samp = the pen's run store, the face's atlas and its sampler; pen_now = the pen's clock; hold_tex = the
// contour's field.
fn shade_part(S: MapSheet, P: MapPart, u: MatUniforms, p: vec2f, px: f32, frag: vec2f,
              hand_runs: texture_2d<f32>, hand_atlas: texture_2d<f32>, hand_samp: sampler, pen_now: vec2f,
              raster_tex: texture_2d<f32>, raster_samp: sampler, hold_tex: texture_2d<f32>,
              gobo_tex: texture_2d<f32>, gobo_samp: sampler, noise_tex: texture_2d<f32>, noise_samp: sampler, lit: bool) -> vec4f {
  let kind = u32(P.m.x + 0.5);
  if (kind == MAP_PAPER) { return shade_paper(S, u, p, px, frag, gobo_tex, gobo_samp, noise_tex, noise_samp, lit); }
  let s = max(S.scale, 1.0e-4);
  let l = (p - S.origin) / s;                      // sheet units, from the centre's word
  let aa = px / s;                                 // sheet units per device px
  let hb = S.shadow.w + S.lift;
  var acc = vec4f(0.0);
  var cover = 0.0;                                 // the pen's or the pencil's coverage here
  var albedo = vec3f(0.0);
  if (kind == MAP_WORDS) {
    let lp = l - P.b.yz;                           // the idea's layout units
    let base = u32(P.b.x + 0.5);
    let own = map_ink(S, P.c, l.x);
    let m = ink_marks(hand_runs, base, lp, pen_now, aa);
    let pen = hand_ink(hand_runs, hand_atlas, hand_samp, base, lp, pen_now, aa);
    let any = max(max(m.marker, m.wash), max(pen.cover, m.line));
    if (any <= 0.0) { return acc; }
    let bn = textureSampleLevel(noise_tex, noise_samp, frag * u.noise.z + u.noise.xy, 0.0).rgb;
    var gobo = sample_gobo(u, gobo_tex, gobo_samp, map_desk_at(u, p, hb), bn.z);
    if (lit) { gobo = lit_gobo(u, gobo_tex, gobo_samp, p, hb, map_desk_at(u, p, hb), bn.z); }
    // in the paper's order: the highlighters (a dye stains the paper: by multiply), the selection's wash, the ink (a
    // re-inked letter's new pen over the old along its own path), the lines over it
    let paper = map_paper(S, bn);
    if (m.marker > 0.0 && m.tint > 0u) {
      let h = map_highlighter(S, m.tint);
      let c = m.marker * h.w;
      acc = map_over(vec4f(map_colour(u, paper * mix(vec3f(1.0), h.xyz, S.wash.y), gobo, bn.y) * c, c), acc);
    }
    if (m.wash > 0.0) {
      let c = m.wash;
      acc = map_over(vec4f(map_colour(u, mix(paper, S.pencil.xyz, S.wash.x), gobo, bn.y) * c, c), acc);
    }
    if (pen.cover > 0.0) {
      let ink = mix(map_pen(S, pen.was, own), map_pen(S, pen.pen, own), pen.over);
      acc = map_over(vec4f(map_colour(u, ink, gobo, bn.y) * pen.cover, pen.cover), acc);
    }
    if (m.line > 0.0) {
      acc = map_over(vec4f(map_colour(u, map_pen(S, m.pen, own), gobo, bn.y) * m.line, m.line), acc);
    }
    return acc;
  }
  if (kind == MAP_TICK || kind == MAP_RING || kind == MAP_PIECE) {
    var cu = vec3f(0.0);
    if (kind == MAP_TICK) { cu = map_tick(P.a, P.b, l, aa); }
    else if (kind == MAP_RING) { cu = map_ring(P.a, P.b, l, aa); }
    else { cu = map_piece(P.a, P.b, P.d, l, aa); }
    if (cu.x <= 0.0) { return acc; }
    // the stroke's time, ms: the pen's clock from the map's epoch, past the stroke's own start
    let since = (pen_now.x - S.wash.z) * 1000.0 + (pen_now.y - S.wash.w) - P.m.y;
    cover = cu.x * map_drawn(since, P.m.z, cu.y, cu.z, aa);
    albedo = map_ink(S, P.c, l.x);
  } else if (kind == MAP_RASTER) {
    // the raster's road: the words' coverage from their bitmap in the raster atlas
    let t = (l - P.d.yz) * P.d.x;                  // texels from the bitmap's top-left
    if (t.x >= 0.0 && t.y >= 0.0 && t.x < P.b.z && t.y < P.b.w) {
      let size = vec2f(textureDimensions(raster_tex));
      cover = textureSampleLevel(raster_tex, raster_samp, (P.b.xy + t) / size, 0.0).r;
    }
    albedo = map_ink(S, P.c, l.x);
  } else if (kind == MAP_WASH) {
    let c = 0.5 * (P.a.xy + P.a.zw);
    let h = 0.5 * abs(P.a.zw - P.a.xy);
    cover = map_cov(sdf_round_box(l - c, h, min(h.y, 2.0)), aa) * S.wash.x;
    albedo = S.pencil.xyz;
  } else if (kind == MAP_CARET) {
    // a short pen stroke, its ends round: its breadth its idea's own, held between two CSS px (b.y, b.z)
    let css = 1.0 / (mat_zoom(u) * s);             // sheet units a CSS px
    let h = vec2f(0.5 * clamp(P.b.x, P.b.y * css, P.b.z * css), 0.5 * P.a.w);
    cover = map_cov(sdf_round_box(l - P.a.xy - vec2f(0.0, h.y), h, min(h.x, h.y)), aa);
    albedo = map_ink(S, P.c, l.x);
  } else if (kind == MAP_CONTOUR) {
    let c = map_contour(P, u, l, frag, hold_tex, raster_samp);
    cover = c.a;
    albedo = c.rgb;
  } else if (kind == MAP_LEAD) {
    let h = P.a.zw + vec2f(P.b.x);
    let q = l - P.a.xy;
    let sigma = 0.45 * min(h.x, h.y);
    let size = u.view.xy * mat_dpr(u);
    let inside = smoothstep(0.5, 0.8, textureSampleLevel(hold_tex, raster_samp, frag / size, 0.0).a);
    cover = map_between(q.x, -h.x, h.x, sigma) * map_between(q.y, -h.y, h.y, sigma) * inside * P.b.y;
    albedo = map_ink(S, P.c, l.x);
  } else if (kind == MAP_BOX) {
    let css = 1.0 / (mat_zoom(u) * s);             // sheet units a CSS px
    let c = 0.5 * (P.a.xy + P.a.zw);
    let h = 0.5 * abs(P.a.zw - P.a.xy);
    let d = sdf_round_box(l - c, h, min(P.b.y * css, min(h.x, h.y)));
    cover = max(map_cov(abs(d) - P.b.x * css, aa) * S.pencil.w, map_cov(d, aa) * P.b.z);
    albedo = S.pencil.xyz;
  }
  if (cover <= 0.0) { return acc; }
  let bn = textureSampleLevel(noise_tex, noise_samp, frag * u.noise.z + u.noise.xy, 0.0).rgb;
  var gobo = sample_gobo(u, gobo_tex, gobo_samp, map_desk_at(u, p, hb), bn.z);
  if (lit) { gobo = lit_gobo(u, gobo_tex, gobo_samp, p, hb, map_desk_at(u, p, hb), bn.z); }
  return vec4f(map_colour(u, albedo, gobo, bn.y) * cover, cover);
}
