// GP-5a (2026-12-03) — THE SPARK FACE IN WGSL: the vendored engine's vertex and fragment shaders
// (`../vendor/sparks.js` :187–840, `VS` and `FS`, GLSL ES 3.0) translated to WGSL for WebGPU, so faces can draw on
// many small canvases of ONE device. Held to the engine's own stills (`fixtures/spark-stills/*.png`) by
// `scripts/spark-gpu-stills-check.mjs`, within the bound the phone's Metal port is held to.
//
// The translation is the GLSL text, the same maths in the same order, function for function; each function names the
// lines of sparks.js it carries. It differs only where WGSL makes it, each the smallest change:
// - the rows are a storage buffer of vec4f, 32 a face (`uData[face * 32 + i]`), read where GLSL fetches a texel
//   (`D(i)`, the engine's RGBA32F texture, one row of 32 texels a face: the same float32s);
// - the engine's uniforms ride one uniform slot a draw (`Target`: a = uView, uTime, uDpr; b = uCut, uShadow; c.x =
//   the attachment's height in px, which GLSL's gl_FragCoord counts from); the fragment entry copies them into
//   private globals of the GLSL names, so every function reads them as the engine's does; uPal and uDeep are
//   storage arrays of vec4f (a vec3 array's stride is 16 bytes);
// - GLSL's mod is gmod (x − y·floor(x/y): WGSL's % truncates, and mod is a reserved word); atan(y, x) is atan2;
//   dFdx and dFdy are dpdx and dpdy; a ternary is select(false, true, condition), or if/else where its arms call a
//   distance function; an out parameter is a pointer; a parameter the GLSL reassigns is copied into a var of its
//   GLSL name; a parameter named type is typ (a reserved word);
// - vector-and-scalar forms of min, max, clamp and smoothstep take the scalar splatted (WGSL has no mixed forms);
// - the fragment shader takes a derivative inside the frosted style's branch, as the GLSL does: the uniformity
//   diagnostic is off for it (GLSL ES checks nothing there, and the derivative is the same instruction).
//
// One difference is chosen, not forced (GP-5a2 and GP-5a3, 2026-12-03): the hash h11's sine is reduced precisely
// (sinPrecise, beside h11) and its argument is one fma, so every device draws the face the stills golden holds. Every
// other line is the engine's.
//
// And one order is the kit's own (SF-D1, 2026-12-16; DESIGN.md §2.10): a framed face's disc is ground, never a mask.
// The engine lays the star on its disc and cuts both to the disc's edge; here the disc and the ring are drawn first and
// the star over them, whole, with its light (the aura, the rim's glow and the tip's glint) held on the disc. A free
// face has no disc, so nothing of it changes. The vendored engine keeps its own order, and the goldens' scripts make
// the same change to it by exact edits (`scripts/spark-disc-behind.mjs`).

/** The face's WGSL: `vs` and `fs`, bind group 0 = uData, the target's slot, uPal, uDeep (`face-renderer.ts`). */
export const SPARK_FACE_WGSL = /* wgsl */ `
diagnostic(off, derivative_uniformity);

// a = (uView.x, uView.y, uTime, uDpr), b = (uCut.rgb, uShadow), c.x = the attachment's height in px
struct Target {
  a: vec4f,
  b: vec4f,
  c: vec4f,
}

@group(0) @binding(0) var<storage, read> uData: array<vec4f>;
@group(0) @binding(1) var<uniform> slot: Target;
@group(0) @binding(2) var<storage, read> uPal: array<vec4f>;
@group(0) @binding(3) var<storage, read> uDeep: array<vec4f>;

// sparks.js :205–206: the constants, and the program's two globals; the uniforms as the GLSL names them
const PI: f32 = 3.14159265;
const TAU: f32 = 6.2831853;
// GP-5a2: sinPrecise's constants: 2/π, and π/2 in three float32 parts (π/2 rounded, then each part's remainder)
const TWO_OVER_PI: f32 = 0.6366197466850281;
const PIO2_1: f32 = 1.5707963705062866;
const PIO2_2: f32 = -4.371138828673793e-8;
const PIO2_3: f32 = -1.7763568394002505e-15;
var<private> px: f32;
var<private> pb: i32;
var<private> vId: u32;
var<private> uView: vec2f;
var<private> uTime: f32;
var<private> uDpr: f32;
var<private> uShadow: f32;
var<private> uCut: vec3f;

// :204 D(i): the face's row i
fn D(i: i32) -> vec4f { return uData[vId * 32u + u32(i)]; }
// GLSL's mod(x, y)
fn gmod(x: f32, y: f32) -> f32 { return x - y * floor(x / y); }

// GP-5a2 (2026-12-03): sin(x) with x reduced by π/2 exactly enough that every device agrees: k = round(x·2/π), the
// remainder x − k·π/2 taken through fma in three float32 parts of π/2, then the GPU's own sin or cos of the
// remainder (|r| ≤ π/4, where every GPU's is accurate) by k's quadrant. Accurate to a few float32 steps while
// |x| < 2²⁴·π/2.
fn sinPrecise(x: f32) -> f32 {
  let k = round(x * TWO_OVER_PI);
  var r = fma(-k, PIO2_1, x);
  r = fma(-k, PIO2_2, r);
  r = fma(-k, PIO2_3, r);
  let q = i32(k) & 3;
  if (q == 0) { return sin(r); }
  if (q == 1) { return cos(r); }
  if (q == 2) { return -sin(r); }
  return -cos(r);
}
// :207, its sine reduced (GP-5a2, 2026-12-03). The engine's sin(n·91.345 + 47.853) takes arguments near 10⁴ and
// past (n is a seed, a point, a noise cell); there a GPU's sin is off by up to 10⁻³, and GPUs round it differently,
// so after ×43758.5453 the hash differs from device to device: the glint's tip, the glow's noise, the points' wiggle
// and the props move. The stills golden was drawn where that sine is all but exact; reduced here, every device draws
// the golden's face.
// Its argument is one fma (GP-5a3, 2026-12-03): the stills golden's host and the Metal compilers here fuse
// n·91.345 + 47.853 into one rounding, and a compiler that kept two would land one float32 step away, which at 10⁴ is
// a different hash; written as fma it is rounded once on every device.
fn h11(n: f32) -> f32 { return fract(sinPrecise(fma(n, 91.345, 47.853)) * 43758.5453); }
// :208–209
fn vn(p: vec2f) -> f32 { let i = floor(p); var f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(h11(i.x + i.y * 57.), h11(i.x + 1. + i.y * 57.), f.x), mix(h11(i.x + (i.y + 1.) * 57.), h11(i.x + 1. + (i.y + 1.) * 57.), f.x), f.y); }
// :210
fn fbm(p: vec2f) -> f32 { return .55 * vn(p) + .3 * vn(p * 2.03 + 3.7) + .15 * vn(p * 4.1 + 9.2); }
// :211
fn rot(p: vec2f, a: f32) -> vec2f { let c = cos(a); let s = sin(a); return vec2f(c * p.x - s * p.y, s * p.x + c * p.y); }
// :212
fn smin(a: f32, b: f32, k: f32) -> f32 { let h = max(k - abs(a - b), 0.) / k; return min(a, b) - h * h * k * .25; }
// :213
fn cov(d: f32) -> f32 { return clamp(.5 - d / px, 0., 1.); }
// :214
fn over(a: vec4f, b: vec4f) -> vec4f { return a + b * (1. - a.a); }
// :215
fn PAL(k: i32) -> vec3f { return uPal[pb + k].xyz; }
// :216
fn dot2(v: vec2f) -> f32 { return dot(v, v); }
// :217–221
fn sdUC(pIn: vec2f, r1: f32, r2: f32, h: f32) -> f32 {
  var p = pIn; p.x = abs(p.x); let b = (r1 - r2) / h; let a = sqrt(max(1. - b * b, 0.)); let k = dot(p, vec2f(-b, a));
  if (k < 0.) { return length(p) - r1; }
  if (k > a * h) { return length(p - vec2f(0., h)) - r2; }
  return dot(p, vec2f(a, b)) - r1; }
// :222
fn sdSeg(p: vec2f, a: vec2f, b: vec2f) -> f32 { let pa = p - a; let ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0., 1.)); }
// :223
fn sdRBox(p: vec2f, b: vec2f, r: f32) -> f32 { let q = abs(p) - b + r; return length(max(q, vec2f(0.))) + min(max(q.x, q.y), 0.) - r; }
// :224
fn sdEll(p: vec2f, ab: vec2f) -> f32 { return (length(p / ab) - 1.) * min(ab.x, ab.y); }
// :225–228
fn sdStar(pIn: vec2f, r: f32, n: f32, m: f32) -> f32 {
  let an = PI / n; let en = PI / m; let acs = vec2f(cos(an), sin(an)); let ecs = vec2f(cos(en), sin(en));
  let bn = gmod(atan2(pIn.x, pIn.y), 2. * an) - an; var p = length(pIn) * vec2f(cos(bn), abs(sin(bn)));
  p -= r * acs; p += ecs * clamp(-dot(p, ecs), 0., r * acs.y / ecs.y); return length(p) * sign(p.x); }
// :229–231
fn sdHeart(pIn: vec2f) -> f32 { var p = pIn; p.x = abs(p.x);
  if (p.y + p.x > 1.) { return sqrt(dot2(p - vec2f(.25, .75))) - sqrt(2.) / 4.; }
  return sqrt(min(dot2(p - vec2f(0., 1.)), dot2(p - .5 * max(p.x + p.y, 0.)))) * sign(p.x - p.y); }
// :232–233
fn sdArc(pIn: vec2f, ap: f32, ra: f32, rb: f32) -> f32 { let sc = vec2f(sin(ap), cos(ap)); var p = pIn; p.x = abs(p.x);
  return select(abs(length(p) - ra), length(p - sc * ra), sc.y * p.x > sc.x * p.y) - rb; }
// :234
fn sdDrop(p: vec2f, r: f32) -> f32 { return sdUC(p, r, r * .1, r * 1.65); }
// :235
fn sdSquircle(p: vec2f, r: f32) -> f32 { let q = abs(p) / r; return (pow(pow(q.x, 4.) + pow(q.y, 4.), .25) - 1.) * r * .92; }
// :236
fn lum(c: vec3f) -> f32 { return dot(c, vec3f(.3, .59, .11)); }
// :237–243
fn sdTri(p: vec2f, p0: vec2f, p1: vec2f, p2: vec2f) -> f32 {
  let e0 = p1 - p0; let e1 = p2 - p1; let e2 = p0 - p2; let v0 = p - p0; let v1 = p - p1; let v2 = p - p2;
  let pq0 = v0 - e0 * clamp(dot(v0, e0) / dot(e0, e0), 0., 1.); let pq1 = v1 - e1 * clamp(dot(v1, e1) / dot(e1, e1), 0., 1.); let pq2 = v2 - e2 * clamp(dot(v2, e2) / dot(e2, e2), 0., 1.);
  let s = sign(e0.x * e2.y - e0.y * e2.x);
  let d = min(min(vec2f(dot(pq0, pq0), s * (v0.x * e0.y - v0.y * e0.x)), vec2f(dot(pq1, pq1), s * (v1.x * e1.y - v1.y * e1.x))), vec2f(dot(pq2, pq2), s * (v2.x * e2.y - v2.y * e2.x)));
  return -sqrt(d.x) * sign(d.y);
}
// :244–247
fn sdTC(p: vec2f, a: vec2f, b: vec2f, ra: f32, rb: f32) -> f32 {
  let ba = b - a; let l = max(length(ba), 1e-4); let d = ba / l; let q = p - a;
  return sdUC(vec2f(dot(q, vec2f(d.y, -d.x)), dot(q, d)), ra, rb, max(l, ra - rb + .002));
}
// :248–261 icon marks in unit space, about [-.6, .6]
fn qMark(a: vec2f) -> f32 { return min(min(sdArc(rot(a - vec2f(0., .42), .55), 2.05, .4, .13), sdSeg(a, vec2f(.02, .04), vec2f(0., -.26)) - .13), length(a - vec2f(0., -.66)) - .15); }
fn xMark(a: vec2f) -> f32 { return min(sdSeg(a, vec2f(-.42), vec2f(.42)), sdSeg(a, vec2f(-.42, .42), vec2f(.42, -.42))) - .14; }
fn vMark(a: vec2f) -> f32 { return min(sdSeg(a, vec2f(-.46, .02), vec2f(-.14, -.32)), sdSeg(a, vec2f(-.14, -.32), vec2f(.48, .34))) - .14; }
fn exMark(a: vec2f) -> f32 { return min(sdSeg(a, vec2f(0., -.08), vec2f(0., .55)) - .15, length(a - vec2f(0., -.5)) - .16); }
fn upMark(a: vec2f) -> f32 { return min(sdSeg(a, vec2f(0., -.48), vec2f(0., .44)), min(sdSeg(a, vec2f(-.34, .12), vec2f(0., .46)), sdSeg(a, vec2f(.34, .12), vec2f(0., .46)))) - .14; }
fn moonMark(a: vec2f) -> f32 { return max(length(a) - .55, -(length(a - vec2f(.26, .2)) - .44)); }
fn hgMark(a: vec2f) -> f32 { return min(sdTri(a, vec2f(-.4, .5), vec2f(.4, .5), vec2f(0., .02)), sdTri(a, vec2f(-.4, -.5), vec2f(.4, -.5), vec2f(0., -.02))) - .03; }
fn lockMark(a: vec2f) -> f32 {
  let body = max(sdRBox(a - vec2f(0., -.2), vec2f(.44, .34), .1), -(length(a - vec2f(0., -.17)) - .09));
  var sh = max(abs(length(a - vec2f(0., .14)) - .26) - .08, -(a.y - .14));
  sh = min(sh, min(sdSeg(a, vec2f(-.26, .14), vec2f(-.26, -.05)), sdSeg(a, vec2f(.26, .14), vec2f(.26, -.05))) - .08);
  return min(body, sh);
}

// :263–287 Body: core circle smooth-unioned with one tapered capsule per point; feelings bend, stretch and wave the points.
fn bodyD(p: vec2f, t5: vec4f, t6: vec4f, t7: vec4f, t28: vec4f, grow: f32, seed: f32, tipIdx: i32, tipPos: ptr<function, vec2f>) -> f32 {
  let n = i32(t5.x + .5); let wi = i32(t28.y + .5);
  var d = length(p) - t5.y * mix(.5, 1., grow);
  let k = t5.z * (1. - .55 * t6.z) * (1. + .5 * t7.w);
  *tipPos = vec2f(0.);
  for (var i = 0; i < 8; i++) {
    if (i >= n) { break; }
    let pt = D(20 + i);
    let ph = h11(f32(i) * 7.31 + seed) * TAU;
    var a = pt.x + t7.x * sin(t7.y + ph);
    a += (t6.x - t7.z * .5) * .3 * sin(1.5708 - a);
    var wb = 0.;
    if (i == wi) { a += t28.z * (.1 + .26 * sin(uTime * 9.)); wb = t28.z * .55 * cos(uTime * 9.); }
    let dir = vec2f(cos(a), sin(a));
    var sp = vec2f(dot(p, vec2f(-dir.y, dir.x)), dot(p, dir));
    let L = pt.y * t6.y * grow;
    let hw = pt.z * mix(1., .74, t6.z) * mix(1., 1.1, t7.w) * mix(.55, 1., grow);
    let tip = hw * mix(t5.w, .22, t6.z);
    sp.x -= (pt.w + wb - t7.z * dir.x * .45 + t6.w * .7) * sp.y * sp.y;
    d = smin(d, sdUC(sp, hw, tip, max(L, hw - tip + .002)), k);
    if (i == tipIdx) { *tipPos = dir * (L + tip * .6); }
  }
  return d;
}

// :289–319 One eye. Coordinates are mirrored so +x points toward the nose on both sides.
fn eyeD(q: vec2f, side: f32, t8: vec4f, t9: vec4f, t10: vec4f, t11: vec4f, t12: vec4f, spin: f32) -> f32 {
  let L = side < 0.;
  let w = t8.z; let h = t8.w; let sc = select(t11.y, t11.x, L); let gap = max(t8.x, w * 2.35);
  var e = (q - vec2f(side * gap * .5, select(t11.w, t11.z, L))) / sc;
  e = rot(e, -t9.x); e.x *= -side;
  let g = t12.z; var d: f32; var ext = h * 1.08;
  if (g < .5) {
    let sh = t12.w;
    if (sh < .5) { d = sdRBox(e, vec2f(w, h), min(w, h)); } else if (sh < 1.5) { d = sdEll(e, vec2f(w, h)); } else { d = sdRBox(e, vec2f(w, h), min(w, h) * .55); }
  } else {
    let gh = min(h, gap * .44);
    ext = gh * 1.45;
    let st = clamp(w * .45, .024, gh * .2);
    if (g < 1.5) { d = sdStar(e, gh * 1.05, 5., 2.4) - gh * .1; }
    else if (g < 2.5) { let s = gh * 1.55; d = sdHeart(e / s + vec2f(0., .55)) * s; }
    else if (g < 3.5) { let s = gh * .6; d = min(sdSeg(e, vec2f(-s), vec2f(s)), sdSeg(e, vec2f(-s, s), vec2f(s, -s))) - st; }
    else if (g < 4.5) {
      let r = length(e); let th = gmod(atan2(e.y, e.x) + spin, TAU); let b = gh * .13;
      let kk = max(floor((r / b - th) / TAU + .5), 0.);
      d = max(abs(r - b * (th + TAU * kk)) - clamp(w * .3, .016, gh * .16), r - gh * 1.02);
    }
    else if (g < 5.5) { let s = gh * .62; d = min(sdSeg(e, vec2f(-s * .6, s), vec2f(s * .5, 0.)), sdSeg(e, vec2f(-s * .6, -s), vec2f(s * .5, 0.))) - st; }
    else { d = abs(length(e) - gh * .68) - st * .9; }
  }
  let la = t9.y; let lid = mix(select(t10.y, t10.x, L), -1.1, t9.z);
  d = max(d, (e.y - (lid * ext - e.x * tan(la))) * cos(la));
  let low = select(t10.w, t10.z, L);
  if (low > .002) { let rr = w * 2.4 + h * .5; d = max(d, -(length(e - vec2f(0., -h - rr + low * h * 1.6)) - rr)); }
  return d * sc;
}
// :320–333
fn mouthD(mIn: vec2f, typ: f32, sz: f32, open: f32) -> f32 {
  var m = mIn; m /= sz; var d = 1e3;
  if (typ < .5) { d = 1e3; }
  else if (typ < 1.5) { d = sdArc(vec2f(m.x, .055 - m.y), .95, .075, .017); }
  else if (typ < 2.5) { let mm = m - vec2f(0., .015); d = max(length(mm * vec2f(1., 1. / (.5 + .5 * open))) - .082, mm.y); }
  else if (typ < 3.5) { d = sdEll(m, vec2f(.04 + .012 * open, .042 + .036 * open)); }
  else if (typ < 4.5) { d = sdSeg(m, vec2f(-.055, 0.), vec2f(.055, 0.)) - .017; }
  else if (typ < 5.5) { d = sdArc(m + vec2f(0., .07), .85, .075, .017); }
  else if (typ < 6.5) { let x = clamp(m.x, -.075, .075); d = length(vec2f(m.x - x, m.y - .013 * sin(x * 60.))) - .016; }
  else if (typ < 7.5) { d = sdArc(vec2f(abs(m.x) - .034, .028 - m.y), 1.2, .034, .015); }
  else if (typ < 8.5) { let mm = rot(m - vec2f(.015, 0.), .3); d = sdArc(vec2f(mm.x, .05 - mm.y), .75, .065, .016); }
  else { d = sdSeg(rot(m, .1), vec2f(-.05, 0.), vec2f(.045, 0.)) - .016; }
  return d * sz;
}
// :334
fn tongueD(mIn: vec2f, sz: f32, open: f32) -> f32 { var m = mIn; m /= sz; return (length(m - vec2f(0., -.07 * (.5 + .5 * open))) - .045) * sz; }
// :335
fn tongue9D(mIn: vec2f, sz: f32) -> f32 { var m = mIn; m /= sz; return sdEll(rot(m - vec2f(.026, -.028), .25), vec2f(.026, .033)) * sz; }

// :337–351
fn sparkles(pp: vec2f, seed: f32, amt: f32, glowy: bool) -> vec4f {
  var c = vec4f(0.);
  for (var i = 0; i < 5; i++) {
    let fi = f32(i);
    if (fi > 1.5 + 3. * amt) { break; }
    let ang = h11(fi * 3.1 + seed * 7.) * TAU; let rad = 1.02 + .38 * h11(fi * 5.3 + seed * 3.);
    let ctr = vec2f(cos(ang) * rad, sin(ang) * rad * .85 + .15);
    let tw = pow(max(0., sin(uTime * (2.2 + 1.6 * h11(fi + seed)) + fi * 2.3)), 3.); let s = .14 * tw * mix(.7, 1., amt);
    if (s < .006) { continue; }
    let ds = sdStar(pp - ctr, s, 4., 2.3);
    c = over(vec4f(mix(vec3f(1., .72, .18), vec3f(1., .97, .85), smoothstep(s * .55, 0., length(pp - ctr))), 1.) * cov(ds), c);
    if (glowy) { c = over(vec4f(vec3f(1., .85, .5), 1.) * exp(-length(pp - ctr) / (s * .5)) * .5 * tw, c); }
  }
  return c;
}

// :353–523
fn props(typ: i32, pp: vec2f, seed: f32, age: f32, INK: vec3f, glowy: bool, amt: f32) -> vec4f {
  var c = vec4f(0.);
  if (typ == 1) {
    for (var i = 0; i < 3; i++) {
      let fi = f32(i); let ph = fract(uTime / 2.3 + fi / 3. + seed);
      let ctr = vec2f((fi - 1.) * .5 + .08 * sin(uTime * 2.3 + fi * 2.), .62 + ph * 1.05);
      let s = .13 + .06 * ph; let dh = sdHeart((pp - ctr) / s + vec2f(0., .55)) * s;
      let a = smoothstep(0., .14, ph) * (1. - smoothstep(.6, 1., ph));
      c = over(vec4f(vec3f(1., .34, .52), 1.) * a * cov(dh), c);
      if (glowy) { c = over(vec4f(vec3f(1., .5, .65), 1.) * a * exp(-max(dh, 0.) / .04) * .35, c); }
    }
  } else if (typ == 2) {
    for (var i = 0; i < 3; i++) {
      let fi = f32(i); let ph = fract(uTime / 3.2 + fi / 3.);
      let ctr = vec2f(.52 + ph * .55, .6 + ph * .8);
      let s = .055 + .07 * ph; let z = (pp - ctr) / s;
      let dz = min(min(sdSeg(z, vec2f(-1., 1.), vec2f(1., 1.)), sdSeg(z, vec2f(1., 1.), vec2f(-1., -1.))), sdSeg(z, vec2f(-1., -1.), vec2f(1., -1.))) * s - .024;
      c = over(vec4f(INK, 1.) * cov(dz) * smoothstep(0., .15, ph) * (1. - smoothstep(.65, 1., ph)), c);
    }
  } else if (typ == 3) {
    for (var i = 0; i < 5; i++) {
      let fi = f32(i);
      if (fi > 1.5 + 3. * amt) { break; }
      let ang = h11(fi * 3.1 + seed * 7.) * TAU; let rad = 1.02 + .38 * h11(fi * 5.3 + seed * 3.);
      let ctr = vec2f(cos(ang) * rad, sin(ang) * rad * .85 + .15);
      let tw = pow(max(0., sin(uTime * (2.2 + 1.6 * h11(fi + seed)) + fi * 2.3)), 3.); let s = .14 * tw * mix(.7, 1., amt);
      if (s < .006) { continue; }
      let ds = sdStar(pp - ctr, s, 4., 2.3);
      c = over(vec4f(mix(vec3f(1., .72, .18), vec3f(1., .97, .85), smoothstep(s * .55, 0., length(pp - ctr))), 1.) * cov(ds), c);
      if (glowy) { c = over(vec4f(vec3f(1., .85, .5), 1.) * exp(-length(pp - ctr) / (s * .5)) * .5 * tw, c); }
    }
  } else if (typ == 4) {
    let s = .17 * (1. + .12 * sin(uTime * 9.));
    let a = abs((pp - vec2f(.66, .76)) / s);
    c = vec4f(vec3f(1., .24, .32), 1.) * cov(sdArc(rot(a - vec2f(.95), 3.927), .55, .72, .13) * s);
  } else if (typ == 5) {
    let s = .23; let a = rot((pp - vec2f(.78, .92 + .04 * sin(uTime * 2.))) / s, .15 * sin(uTime * 1.3));
    let hook = sdArc(rot(a - vec2f(0., .42), .55), 2.05, .4, .13);
    let stem = sdSeg(a, vec2f(.02, .04), vec2f(0., -.26)) - .13;
    let dt = length(a - vec2f(0., -.66)) - .15;
    c = vec4f(INK, 1.) * cov(min(min(hook, stem), dt) * s);
  } else if (typ == 6) {
    let pop = 1. + .35 * exp(-age * 6.) * sin(age * 18.); let s = max(.17 * pop * smoothstep(0., .08, age), .001);
    let a = (pp - vec2f(.74, .9)) / s;
    let bar = sdSeg(a, vec2f(0., .15), vec2f(0., .95)) - mix(.11, .17, smoothstep(.15, .95, a.y));
    c = vec4f(vec3f(1., .7, .14), 1.) * cov(min(bar, length(a - vec2f(0., -.22)) - .15) * s);
  } else if (typ == 7) {
    for (var i = 0; i < 3; i++) {
      let fi = f32(i); let ang = uTime * 2.6 + fi * 2.094; let dep = sin(ang);
      let ctr = vec2f(cos(ang) * .6, 1.1 + dep * .14);
      let s = .085 * (1. - .22 * dep);
      let ds = sdStar(rot(pp - ctr, uTime * 3.), s, 5., 2.5) - s * .1;
      c = over(vec4f(vec3f(1., .76, .2), 1.) * cov(ds) * (1. - .4 * max(dep, 0.)), c);
    }
  }
  else if (typ == 8) {
    for (var i = 0; i < 3; i++) {
      let fi = f32(i); let ph = sin(uTime * 4. - fi * 1.1) * .5 + .5;
      let cn = vec2f(-.62 - fi * .17, .9 + fi * .21);
      let r = (.045 + fi * .019) * (.82 + .3 * ph); let dd = length(pp - cn) - r;
      c = over(vec4f(INK, 1.) * cov(dd) * (.55 + .45 * ph), c);
      if (glowy) { c = over(vec4f(INK, 1.) * exp(-max(dd, 0.) / .045) * .3 * ph, c); }
    }
  }
  else if (typ == 9 || typ == 10) {
    let pop = 1. + .45 * exp(-age * 7.) * sin(age * 17.); let s = max(.2 * pop * smoothstep(0., .1, age), .001);
    let shake = select(0., .035 * exp(-age * 2.5) * sin(age * 34.), typ == 10);
    let a = (pp - vec2f(.8 + shake, .9)) / s;
    let fill = select(vec3f(.95, .28, .34), vec3f(.2, .8, .48), typ == 9);
    var ic: f32;
    if (typ == 9) { ic = vMark(a * 1.75) / 1.75; } else { ic = xMark(a * 1.9) / 1.9; }
    if (typ == 9) { c = sparkles(pp, seed, .5, glowy); }
    if (glowy) { c = over(vec4f(fill, 1.) * exp(-max(length(a) - 1., 0.) * s / .06) * .45, c); }
    c = over(vec4f(fill, 1.) * cov((length(a) - 1.) * s), c);
    c = over(vec4f(1.) * cov(ic * s), c);
  }
  else if (typ == 11) {
    for (var i = 0; i < 2; i++) {
      let fi = f32(i); let cyc = uTime / 1.9 + fi * .5 + seed * .13; let k = floor(cyc); let ph = fract(cyc);
      let side = select(1., -1., gmod(k + fi, 2.) < 1.);
      let cn = vec2f(side * (.8 + .12 * h11(k + seed)), -.12 + ph * 1.05);
      let s = .16; let a = (pp - cn) / s;
      let lt = min(sdSeg(a, vec2f(-.85, 0.), vec2f(-.52, .32)), sdSeg(a, vec2f(-.85, 0.), vec2f(-.52, -.32)));
      let sl = sdSeg(a, vec2f(-.14, -.36), vec2f(.14, .36));
      let gt = min(sdSeg(a, vec2f(.85, 0.), vec2f(.52, .32)), sdSeg(a, vec2f(.85, 0.), vec2f(.52, -.32)));
      let al = smoothstep(0., .15, ph) * (1. - smoothstep(.6, 1., ph));
      let cc = select(INK, vec3f(.72, 1., .86), glowy);
      c = over(vec4f(cc, 1.) * cov((min(min(lt, sl), gt) - .11) * s) * al, c);
    }
  }
  else if (typ == 12) {
    let ra = 1.32; let head = uTime * 2.4 + seed; let an = atan2(pp.y, pp.x);
    let da = gmod(head - an, TAU); let tail = 1. - smoothstep(0., 2.4, da);
    c = over(vec4f(INK, 1.) * cov(abs(length(pp) - ra) - .012) * .22, c);
    c = over(vec4f(INK, 1.) * cov(abs(length(pp) - ra) - .036 * (.35 + .65 * tail)) * tail, c);
    let hp = vec2f(cos(head), sin(head)) * ra;
    if (glowy) { c = over(vec4f(INK, 1.) * exp(-length(pp - hp) / .09) * .55, c); }
    c = over(vec4f(1.) * cov(length(pp - hp) - .062), c);
  }
  else if (typ == 13) {
    let ang = -uTime * .8 + seed * .7;
    let bp = vec2f(cos(ang) * 1.22, sin(ang) * 1.08 + .05);
    let tg = normalize(vec2f(sin(ang) * 1.22, -cos(ang) * 1.08));
    var b = pp - bp; b = vec2f(dot(b, vec2f(tg.y, -tg.x)), dot(b, tg)) / 1.7;
    let m = vec2f(abs(b.x), b.y);
    var legs = 1e3;
    for (var k = 0; k < 3; k++) {
      let fk = f32(k) - 1.; let w = sin(uTime * 22. + fk * 2.1) * .016;
      legs = min(legs, sdSeg(m, vec2f(.04, fk * .035), vec2f(.098, fk * .06 + w)));
    }
    let ant = sdSeg(m, vec2f(.01, .1), vec2f(.04, .15));
    let body = sdEll(b, vec2f(.058, .072)); let head = length(b - vec2f(0., .082)) - .034;
    let marks = max(min(abs(b.x) - .005, min(length(m - vec2f(.028, .012)) - .015, length(m - vec2f(.026, -.034)) - .012)), body);
    let dark = vec3f(.14, .11, .2);
    c = over(vec4f(dark, 1.) * cov((min(legs - .009, ant - .007)) * 1.7), c);
    c = over(vec4f(vec3f(.96, .27, .33), 1.) * cov(body * 1.7), c);
    c = over(vec4f(dark, 1.) * cov(min(marks, head) * 1.7), c);
  }
  else if (typ == 14) {
    let lc = vec2f(.8, .9 + .03 * sin(uTime * 3.));
    let s = .2; let a = (pp - lc) / s;
    let rp = fract(uTime * .9);
    c = over(vec4f(vec3f(1., .74, .24), 1.) * cov(abs(length(pp - lc) - (.2 + rp * .24)) - .012) * (1. - rp) * .75, c);
    var sh = max(abs(length(a - vec2f(0., .14)) - .26) - .08, -(a.y - .14));
    sh = min(sh, min(sdSeg(a, vec2f(-.26, .14), vec2f(-.26, -.05)), sdSeg(a, vec2f(.26, .14), vec2f(.26, -.05))) - .08);
    let body = sdRBox(a - vec2f(0., -.2), vec2f(.44, .34), .1);
    let kh = min(length(a - vec2f(0., -.15)) - .085, sdSeg(a, vec2f(0., -.18), vec2f(0., -.36)) - .04);
    c = over(vec4f(vec3f(.84, .86, .92), 1.) * cov(sh * s), c);
    c = over(vec4f(vec3f(1., .76, .26), 1.) * cov(body * s), c);
    c = over(vec4f(vec3f(.5, .32, .08), 1.) * cov(max(kh, body) * s), c);
  }
  else if (typ == 15) {
    let ph = fract(uTime / 3.); let flip = smoothstep(.86, 1., ph) * PI; let k = clamp(ph / .86, 0., 1.); let s = .2;
    let a = rot(pp - vec2f(.8, .9), flip) / s;
    let top = sdTri(a, vec2f(-.42, .55), vec2f(.42, .55), vec2f(0., 0.)); let bot = sdTri(a, vec2f(-.42, -.55), vec2f(.42, -.55), vec2f(0., 0.));
    let glass = min(top, bot);
    var sand = min(max(top + .06, a.y - (.04 + .42 * (1. - k))), max(bot + .06, a.y - (-.55 + .46 * k)));
    sand = min(sand, max(sdSeg(a, vec2f(0.), vec2f(0., -.5)) - .025, -(k - .98)));
    let bars = min(sdRBox(a - vec2f(0., .62), vec2f(.56, .07), .04), sdRBox(a - vec2f(0., -.62), vec2f(.56, .07), .04));
    c = over(vec4f(vec3f(.9, .95, 1.), 1.) * cov(glass * s) * .3, c);
    c = over(vec4f(vec3f(1., .78, .35), 1.) * cov(sand * s), c);
    c = over(vec4f(vec3f(.92, .96, 1.), 1.) * cov((abs(glass) - .035) * s) * .9, c);
    c = over(vec4f(vec3f(.66, .46, .3), 1.) * cov(bars * s), c);
  }
  else if (typ == 16) {
    for (var i = 0; i < 2; i++) {
      let fi = f32(i); let ph = fract(uTime / 2.4 + fi * .5); let side = select(1., -1., fi < .5);
      let cn = vec2f(side * (.8 + ph * .22) + .05 * sin(ph * 8. + fi), .05 + ph * 1.05);
      let a = rot(pp - cn, -.2 * side) / .2;
      let head = sdEll(rot(a - vec2f(-.12, -.32), .45), vec2f(.3, .21));
      let stem = sdSeg(a, vec2f(.14, -.28), vec2f(.14, .56)) - .06;
      let flag = sdSeg(a, vec2f(.14, .56), vec2f(.44, .3)) - .07;
      let al = smoothstep(0., .15, ph) * (1. - smoothstep(.65, 1., ph));
      c = over(vec4f(INK, 1.) * cov(min(min(head, stem), flag) * .2) * al, c);
    }
  }
  else if (typ == 17) {
    for (var i = 0; i < 14; i++) {
      let fi = f32(i); let h1 = h11(fi * 1.31 + 3.); let h2 = h11(fi * 2.17 + 5.); let h3 = h11(fi * 3.7 + 1.);
      let ph = fract(uTime * (.16 + .1 * h2) + h1);
      let cn = vec2f((h1 - .5) * 2.7 + .12 * sin(uTime * 2. + fi), 1.6 - ph * 3.);
      var a = rot(pp - cn, uTime * (2. + 2. * h3) + fi);
      a.x /= max(abs(cos(uTime * 4. + fi * 1.7)), .2);
      let m = gmod(fi, 5.);
      let cc = select(select(select(select(vec3f(.76, .6, 1.), vec3f(.45, .76, 1.), m < 4.), vec3f(.45, .92, .66), m < 3.), vec3f(1., .82, .3), m < 2.), vec3f(1., .42, .62), m < 1.);
      let al = smoothstep(0., .08, ph) * (1. - smoothstep(.8, 1., ph)) * smoothstep(.5, .9, length(pp - vec2f(0., .05)));
      c = over(vec4f(cc, 1.) * cov(sdRBox(a, vec2f(.05, .024), .006)) * al, c);
    }
    c = over(sparkles(pp, seed, .6, glowy), c);
  }
  return c;
}

// :525–647 Accessories sit in front of the face. Face-anchored ones use q, body-anchored ones p, table-anchored ones P (no body motion).
fn accessory(acc: i32, a: f32, p: vec2f, q: vec2f, P: vec2f, look: vec2f, lensC: vec2f, lensR: f32, t5: vec4f, t8: vec4f, t30: vec4f, seed: f32, GC: vec3f, GM: vec3f, GR: vec3f, INK: vec3f, gl: bool, dsc: f32) -> vec4f {
  var c = vec4f(0.);
  let al = smoothstep(0., .3, a);
  if (acc == 1) {
    let s = q - look * vec2f(.04, .03) - vec2f(0., .02 + (1. - a) * .55);
    let gap = max(t8.x, .3); let lw = .155; let lh = .112; var dl = 1e3; var el = vec2f(0.);
    for (var i = 0; i < 2; i++) {
      let side = select(1., -1., i == 0);
      var e = s - vec2f(side * gap * .5, 0.);
      e.x *= side;
      e.x /= 1. + .28 * clamp(e.y / lh, -1., 1.);
      let dd = sdRBox(e - vec2f(-.012, 0.), vec2f(lw, lh), .07);
      if (dd < dl) { dl = dd; el = e; }
    }
    let bridge = sdSeg(s, vec2f(-gap * .5 + lw * .75, .075), vec2f(gap * .5 - lw * .75, .075)) - .02;
    var lens = mix(vec3f(.05, .04, .1), mix(vec3f(.1, .07, .18), GC, .45), smoothstep(lh, -lh, el.y));
    let sweep = fract(uTime / 3.4 + seed * .1) * 3.2 - 1.;
    lens += vec3f(1.) * (smoothstep(.04, 0., abs(el.x * .9 + el.y - sweep * .4)) * .5 + smoothstep(.055, 0., length(el - vec2f(-.06, .055))) * .45);
    c = over(vec4f(lens, 1.) * cov(dl * dsc), c);
    let fcol = select(vec3f(.08, .07, .12), mix(vec3f(.1, .08, .16), GR, .35), gl);
    c = over(vec4f(fcol, 1.) * cov(min(abs(dl) - .016, bridge) * dsc), c);
  } else if (acc == 2) {
    let l = P + vec2f(0., (1. - a) * .9);
    let lid = sdRBox(l - vec2f(0., -.6), vec2f(.68, .36), .07); let base = sdRBox(l - vec2f(0., -1.0), vec2f(.8, .045), .045);
    var alu = mix(vec3f(.64, .67, .76), vec3f(.9, .92, .96), smoothstep(-.96, -.26, l.y));
    if (gl) { alu = mix(alu, GM, .12); }
    alu += vec3f(1.) * smoothstep(.03, 0., abs(lid + .018)) * .3;
    c = over(vec4f(vec3f(.7, .73, .8), 1.) * cov(base), c);
    c = over(vec4f(vec3f(.74, .86, 1.), 1.) * exp(-max(l.y + .24, 0.) / .05) * step(abs(l.x), .64) * step(-.26, l.y) * .3, c);
    c = over(vec4f(alu, 1.) * cov(lid), c);
    let lg = sdStar(l - vec2f(0., -.6), .1, 4., 2.3);
    if (gl) { c = over(vec4f(GR, 1.) * exp(-max(lg, 0.) / .05) * .4 * (1. - cov(lg)) * cov(lid), c); }
    c = over(vec4f(select(vec3f(1.), mix(GR, vec3f(1.), .5), gl), 1.) * cov(lg) * .95, c);
  } else if (acc == 3) {
    let rr = length(p - lensC);
    let hd = normalize(vec2f(.7, -.72));
    let handle = sdSeg(p, lensC + hd * (lensR + .02), lensC + hd * (lensR + .3)) - .045;
    let rim = abs(rr - lensR) - .03;
    let hl = max(abs(rr - lensR * .72) - .018, .55 - dot(normalize(p - lensC + 1e-5), vec2f(-.7, .7)));
    c = over(vec4f(vec3f(.78, .92, 1.), 1.) * (1. - smoothstep(lensR - .01, lensR, rr)) * .12, c);
    c = over(vec4f(1.) * cov(hl * dsc) * .6, c);
    c = over(vec4f(vec3f(.48, .31, .2), 1.) * cov(handle * dsc), c);
    c = over(vec4f(select(vec3f(.22, .2, .3), mix(vec3f(.24, .2, .34), GR, .35), gl), 1.) * cov(rim * dsc), c);
  } else if (acc == 4) {
    let s = q - look * vec2f(.04, .03) - vec2f(0., (1. - a) * .4);
    let gap = max(t8.x, .3); let h = t8.w; let bw = min(gap * .5 - .025, .17); let bh = .085; let y0 = -h * .42; var dl = 1e3; var el = vec2f(0.);
    for (var i = 0; i < 2; i++) {
      let side = select(1., -1., i == 0);
      let e = s - vec2f(side * gap * .5, y0);
      let dd = sdRBox(e, vec2f(bw, bh), .06);
      if (dd < dl) { dl = dd; el = e; }
    }
    let bridge = sdArc(vec2f(s.x, y0 + bh * .55 - s.y), .9, max(gap * .5 - bw, .02), .016);
    c = over(vec4f(vec3f(.85, .95, 1.), 1.) * cov(dl * dsc) * .2, c);
    c = over(vec4f(1.) * cov((abs(el.x + el.y * .9 + .04) - .012) * dsc) * cov(dl * dsc) * .55, c);
    let fcol = select(vec3f(.3, .18, .12), mix(vec3f(.3, .18, .12), GR, .2), gl);
    c = over(vec4f(fcol, 1.) * cov(min(abs(dl) - .016, bridge) * dsc), c);
  } else if (acc == 5) {
    let s = p - vec2f(0., (1. - a) * .5);
    let cr = t5.y;
    let band = max(abs(length(s - vec2f(0., -.02)) - (cr + .03)) - .05, -(s.y - .06));
    let sc = vec2f(abs(s.x), s.y);
    let cup = sdRBox(sc - vec2f(cr + .04, -.08), vec2f(.1, .17), .08); let cush = sdRBox(sc - vec2f(cr - .03, -.08), vec2f(.05, .14), .05);
    let shell = select(vec3f(.97), mix(vec3f(.97), GR, .25), gl);
    let accent = select(INK, mix(GM, GC, .5), gl);
    c = over(vec4f(shell * .92, 1.) * cov(band * dsc), c);
    c = over(vec4f(vec3f(.3, .28, .4), 1.) * cov(cush * dsc), c);
    c = over(vec4f(shell, 1.) * cov(cup * dsc), c);
    c = over(vec4f(accent, 1.) * cov((length(sc - vec2f(cr + .06, -.08)) - .045) * dsc), c);
  } else if (acc == 6) {
    let cyc = fract(uTime / 5. + seed * .37); let sip = smoothstep(0., .14, cyc) * (1. - smoothstep(.34, .48, cyc));
    let mc = mix(vec2f(.68, -.58), vec2f(.32, -.32), sip * .8) - vec2f(0., (1. - a) * .8);
    let m = rot(P - mc, -sip * .55);
    let body = sdRBox(m, vec2f(.13 + m.y * .05, .15), .045);
    let handle = max(abs(length(m - vec2f(.15, .01)) - .065) - .024, -(m.x - .13));
    let band = max(sdRBox(m - vec2f(0., .02), vec2f(.2, .035), .01), body);
    let mug = vec3f(.97, .96, .98) * mix(.82, 1., smoothstep(-.15, .15, m.x + m.y * .3));
    c = over(vec4f(mug * .9, 1.) * cov(handle), c);
    c = over(vec4f(mug, 1.) * cov(body), c);
    c = over(vec4f(select(INK, mix(GM, GC, .4), gl), 1.) * cov(band), c);
    for (var i = 0; i < 2; i++) {
      let fi = f32(i);
      let sp = P - (mc + vec2f(-.04 + fi * .08, .19));
      let wx = sp.x - .025 * sin(sp.y * 18. - uTime * 3. + fi * 2.);
      let dS = max(abs(wx) - .012, max(-sp.y, sp.y - .26));
      c = over(vec4f(1.) * cov(dS) * .45 * (1. - sip) * (1. - smoothstep(.08, .26, sp.y)), c);
    }
  } else if (acc == 7) {
    let m = rot(P - vec2f(.6, -.5) + vec2f(0., (1. - a) * .8), .14);
    let board = sdRBox(m, vec2f(.24, .31), .04); let paper = sdRBox(m - vec2f(0., -.02), vec2f(.2, .26), .015); let clip = sdRBox(m - vec2f(0., .3), vec2f(.08, .045), .02);
    c = over(vec4f(select(vec3f(.6, .4, .24), mix(vec3f(.55, .36, .22), GC, .25), gl), 1.) * cov(board), c);
    c = over(vec4f(vec3f(.98), 1.) * cov(paper), c);
    let cyc = fract(uTime / 4.8 + seed * .2);
    for (var i = 0; i < 3; i++) {
      let fi = f32(i); let y = .12 - fi * .13;
      let box = abs(sdRBox(m - vec2f(-.12, y), vec2f(.035), .008)) - .009; let line = sdSeg(m, vec2f(-.05, y), vec2f(.14 - fi * .03, y)) - .012;
      c = over(vec4f(vec3f(.62, .64, .72), 1.) * cov(min(box, line)), c);
      let tick = min(sdSeg(m, vec2f(-.145, y + .005), vec2f(-.125, y - .02)), sdSeg(m, vec2f(-.125, y - .02), vec2f(-.09, y + .03))) - .012;
      c = over(vec4f(vec3f(.15, .75, .45), 1.) * cov(tick) * step((fi + 1.) * .24, cyc), c);
    }
    c = over(vec4f(vec3f(.78, .8, .86), 1.) * cov(clip), c);
  } else if (acc == 8) {
    let dir = vec2f(cos(t30.z), sin(t30.z)); let perp = vec2f(-dir.y, dir.x);
    let s = p - (t30.xy + dir * ((1. - a) * .55 - .04));
    let u = vec2f(dot(s, perp), dot(s, dir));
    let r0 = max(t30.w * 1.08, .15); let sw = .04 * sin(uTime * 1.3 + seed);
    let c1 = vec2f(.04, .24); let c2 = vec2f(.2 + sw * .5, .42); let c3 = vec2f(.44 + sw, .36 - sw * .5);
    let cone = smin(smin(sdTC(u, vec2f(0.), c1, r0, r0 * .7), sdTC(u, c1, c2, r0 * .7, r0 * .38), .06), sdTC(u, c2, c3, r0 * .38, .03), .05);
    let pom = length(u - c3 - vec2f(.05, -.06)) - .075;
    var band = sdRBox(u - vec2f(0., .01), vec2f(r0 * 1.16, .05), .05);
    band += .006 * sin(atan2(u.y - .01, u.x) * 9.);
    var capc = mix(vec3f(.2, .2, .48), GR, .22);
    let strp = mix(vec3f(.5, .52, .95), GC, .3);
    capc = mix(capc, strp, step(.55, fract((u.y - u.x * .35) * 6.5)) * .8);
    capc *= .9 + .1 * smoothstep(-.1, .2, u.x);
    c = over(vec4f(capc, 1.) * cov(cone * dsc), c);
    c = over(vec4f(vec3f(.98, .97, 1.), 1.) * cov(band * dsc), c);
    c = over(vec4f(vec3f(.98, .97, 1.), 1.) * cov(pom * dsc), c);
    c = over(vec4f(vec3f(.8, .82, .92), 1.) * cov((length(u - c3 - vec2f(.07, -.09)) - .035) * dsc) * cov(pom * dsc) * .35, c);
  }
  return c * al;
}

struct Face {
  @builtin(position) position: vec4f,
  @location(0) vP: vec2f,
  @location(1) @interpolate(flat) vId: u32,
}

// :187–198 VS: one quad per face, S (d1.w) star radii from its centre each way, at the face's (x, y) in CSS px; the
// instance index is the face's row (a draw's first instance is its first face)
@vertex fn vs(@builtin(vertex_index) vertexId: u32, @builtin(instance_index) instanceId: u32) -> Face {
  let id = instanceId;
  let d0 = uData[id * 32u]; let d1 = uData[id * 32u + 1u];
  let c = vec2f(f32(vertexId & 1u), f32((vertexId >> 1u) & 1u)) * 2. - 1.;
  var o: Face;
  o.vP = c * d1.w; o.vId = id;
  let view = slot.a.xy;
  let pos = d0.xy + vec2f(c.x, -c.y) * d1.w * d0.z;
  o.position = select(vec4f(2., 2., 2., 1.), vec4f(pos.x / view.x * 2. - 1., 1. - pos.y / view.y * 2., 0., 1.), d0.z > 0.);
  return o;
}

// :649–840 FS: the clip (row 29), then the face, premultiplied
@fragment fn fs(v: Face) -> @location(0) vec4f {
  uView = slot.a.xy; uTime = slot.a.z; uDpr = slot.a.w; uCut = slot.b.xyz; uShadow = slot.b.w;
  vId = v.vId;
  let d0 = D(0); let d1 = D(1); let d2 = D(2); let d3 = D(3); let d4 = D(4); let t29 = D(29); let t31 = D(31);
  // gl_FragCoord.y counts up from the attachment's bottom row: its height less the position's y
  let fc = vec2f(v.position.x / uDpr, uView.y - (slot.c.x - v.position.y) / uDpr);
  if (fc.x < t29.x || fc.y < t29.y || fc.x > t29.z || fc.y > t29.w) { discard; }
  px = 1. / (d0.z * uDpr);
  let seed = d0.w;
  let style = i32(d1.x + .5); let frameT = i32(d1.z + .5);
  pb = i32(d1.y + .5) * 8;
  let P = v.vP; let off = d3.xy; let sxy = d4.xy * d3.w;
  var p = rot(P - off, -d3.z) / sxy;
  let dsc = min(sxy.x, sxy.y); let grow = d4.w;
  let t5 = D(5); let t6 = D(6); let t7 = D(7); let t8 = D(8); let t9 = D(9); let t10 = D(10); let t11 = D(11); let t12 = D(12);
  let t13 = D(13); let t14 = D(14); let t15 = D(15); let t16 = D(16); let t17 = D(17); let t18 = D(18); let t19 = D(19); let t28 = D(28); let t30 = D(30);
  let look = t12.xy;
  let acc = i32(t18.z + .5); let accA = t18.y; let faceY = t18.w;
  // the magnifier enlarges whatever sits under the glass, so remap before the body is evaluated
  let p0 = p; let lensC = vec2f(t8.x * .5 + .01, t8.y + faceY) + look * vec2f(.14, .1);
  let lensR = .27 * smoothstep(0., .6, accA);
  if (acc == 3 && lensR > .005) { let lr = length(p - lensC); if (lr < lensR) { p = lensC + (p - lensC) / mix(1., 1.5, accA); } }
  let gcyc = uTime / 3.7 + seed * 1.37; let gp = fract(gcyc);
  let tipIdx = i32(h11(floor(gcyc) * 1.7 + seed) * t5.x);
  var tipPos: vec2f;
  let d = bodyD(p, t5, t6, t7, t28, grow, seed, tipIdx, &tipPos) * dsc;

  // :673–680
  var FLAT = PAL(0); var GC = PAL(1); var GM = PAL(2); var GR = PAL(3); var AU = PAL(4); var FT = PAL(5); var INK = PAL(6); var BL = PAL(7);
  GR = mix(GR, t16.rgb, t16.a * .55); AU = mix(AU, t16.rgb, t16.a); GM = mix(GM, t16.rgb, t16.a * .25); FLAT = mix(FLAT, t16.rgb, t16.a * .2);
  let desat = t28.x;
  if (desat > .002) {
    FLAT = mix(FLAT, vec3f(lum(FLAT)), desat); GC = mix(GC, vec3f(lum(GC)), desat); GM = mix(GM, vec3f(lum(GM)), desat); GR = mix(GR, vec3f(lum(GR)), desat);
    AU = mix(AU, vec3f(lum(AU)), desat); FT = mix(FT, vec3f(lum(FT)), desat); INK = mix(INK, vec3f(lum(INK)), desat); BL = mix(BL, vec3f(lum(BL)), desat);
  }
  let glow = t17.x;

  // :682–695
  let q = p - vec2f(look.x * .1, t8.y + faceY + look.y * .07);
  var eD = 1e3; var mA = 1e3; var mB = 1e3; var tD = 1e3; var bD = 1e3; var tw = 0.; var t9D = 1e3; var tw9 = 0.;
  if (d < .04) {
    let qe = q - look * vec2f(.04, .03);
    eD = min(eyeD(qe, -1., t8, t9, t10, t11, t12, t17.z), eyeD(qe, 1., t8, t9, t10, t11, t12, t17.z)) * dsc;
    let mq = q - vec2f(look.x * .03, t14.y);
    mA = mouthD(mq, t13.x, t13.w, t14.x) * dsc; mB = mouthD(mq, t13.y, t13.w, t14.x) * dsc;
    tw = select(0., 1. - t13.z, abs(t13.x - 2.) < .1) + select(0., t13.z, abs(t13.y - 2.) < .1);
    tD = max(tongueD(mq, t13.w, t14.x) * dsc, min(mA, mB));
    tw9 = select(0., 1. - t13.z, abs(t13.x - 9.) < .1) + select(0., t13.z, abs(t13.y - 9.) < .1);
    t9D = tongue9D(mq, t13.w) * dsc;
    let bq = vec2f(abs(q.x) - (max(t8.x, t8.z * 2.35) * .5 + t8.z * 1.05 + .07), q.y + t8.w * .8 + .03);
    bD = sdEll(bq, vec2f(.115, .062)) * dsc;
  }

  // :697–709
  let inside = cov(d);
  var col = vec4f(0.);
  if (uShadow > .5 && frameT == 0 && style == 0) {
    let sq = (P - vec2f(off.x * .6, -1.16)) / vec2f(.72 * (1. - .28 * d4.z), .1 * (1. - .2 * d4.z));
    col = vec4f(0., 0., 0., 1.) * exp(-dot(sq, sq)) * .15 * (1. - .55 * d4.z) * grow;
  }
  let ext = max(d, 0.); let win = 1. - smoothstep(.6, .97, length(P) / d1.w);
  // SF-D1: the disc's own cover, which holds the star's light on it; a free face has no disc, and 1 holds nothing
  let F = P - d2.xy; let fh = d2.z;
  let fd = select(sdSquircle(F, fh), length(F) - fh, frameT == 1);
  let fm = select(1., cov(fd), frameT > 0);
  if (style == 2) {
    col = over(vec4f(AU, 1.) * exp(-ext / .34) * .3 * glow * (1. - inside) * win * fm, col);
    col = over(vec4f(GR, 1.) * exp(-ext / .075) * .55 * min(glow, 1.4) * (1. - inside) * fm, col);
  } else if (style == 1) {
    col = over(vec4f(1.) * exp(-ext / .055) * .42 * (1. - inside) * fm, col);
  }

  // :711–756
  let solidGlyph = t12.z > .5 && t12.z < 2.5;
  let GLY = select(vec3f(1., .33, .52), vec3f(1., .86, .36), t12.z < 1.5);
  var bc: vec3f; var ba = inside;
  var eCov: f32; var mCov: f32;
  if (style == 0) {
    bc = FLAT;
    eCov = cov(eD); mCov = mix(cov(mA), cov(mB), t13.z);
  } else if (style == 1) {
    let h = smoothstep(0., .3, -d);
    let g = vec2f(dpdx(h), dpdy(h)) / px;
    let nrm = normalize(vec3f(-g * .14, 1.));
    let diff = clamp(dot(nrm, normalize(vec3f(-.5, .6, .62))), 0., 1.);
    let fres = 1. - smoothstep(0., .2, -d);
    bc = mix(FT * mix(.8, 1.07, diff), vec3f(1.), fres * .82);
    bc = mix(bc, vec3f(1.), smoothstep(.36, 0., length((p - vec2f(-.26, .34)) * vec2f(1., 1.45))) * .4);
    ba = inside * mix(.97, .88, h);
    eCov = smoothstep(.012, -.012, eD); mCov = mix(smoothstep(.01, -.01, mA), smoothstep(.01, -.01, mB), t13.z);
  } else {
    let tt = clamp(-d / .42 + (fbm(p * 1.5 + vec2f(seed * 3.1, uTime * .07)) - .5) * .2, 0., 1.);
    bc = mix(GR, GM, smoothstep(0., .24, tt));
    bc = mix(bc, GC, smoothstep(.2, .72, tt));
    bc = mix(bc, vec3f(1.), exp(min(d, 0.) / .022) * .5);
    bc = mix(bc, vec3f(1.), smoothstep(.34, 0., length((p - vec2f(-.28, .36)) * vec2f(1., 1.5))) * .2);
    eCov = smoothstep(px + .007, -.005, eD); mCov = mix(smoothstep(px + .006, -.004, mA), smoothstep(px + .006, -.004, mB), t13.z);
  }
  if (acc == 2) { bc += vec3f(.6, .8, 1.) * .22 * accA * smoothstep(.15, -.3, p.y); }
  let face = t9.w; eCov *= face; mCov *= face;
  if (acc == 1) { eCov *= 1. - smoothstep(.15, .55, accA); }
  bc = mix(bc, BL, select(smoothstep(.035, -.035, bD), cov(bD), style == 0) * t14.z * .62 * face);
  let tCov = cov(tD) * tw * face;
  if (style == 1) {
    let hole = select(eCov, 0., solidGlyph) + mCov * (1. - tCov);
    let rim = (1. - smoothstep(0., .03, -min(eD, min(mA, mB)))) * step(min(eD, min(mA, mB)), 0.);
    bc = mix(bc, FT * .72, rim * .5);
    if (solidGlyph) { bc = mix(bc, GLY, eCov); }
    bc = mix(bc, vec3f(1., .5, .6), tCov);
    ba *= 1. - clamp(hole, 0., 1.) * .9;
  } else {
    let EYE = select(vec3f(1.), mix(vec3f(1.), GR, .3), style == 2);
    bc = mix(bc, select(EYE, GLY, solidGlyph), eCov);
    bc = mix(bc, EYE, mCov);
    bc = mix(bc, vec3f(1., .45, .55), tCov);
    if (style == 2) { bc = mix(bc, vec3f(1.), exp(-max(eD, 0.) / .03) * .22 * (1. - eCov)); }
  }
  bc = mix(bc, vec3f(1., .45, .55), cov(t9D) * tw9 * face);
  col = over(vec4f(bc, 1.) * ba, col);

  // :758–773
  let tears = t14.w;
  if (tears > .01) {
    for (var i = 0; i < 2; i++) {
      let side = select(1., -1., i == 0); let sc = select(t11.y, t11.x, i == 0);
      let eb = vec2f(side * (t8.x * .5 + t8.z * .25), select(t11.w, t11.z, i == 0) - t8.w * sc * .8);
      if (tears > .5) {
        let wob = .01 * sin(q.y * 26. + uTime * 7. + side * 2.);
        let sd = sdSeg(q - vec2f(wob, 0.), eb, vec2f(eb.x + side * .05, -.92)) - (.03 + .008 * sin(q.y * 18. - uTime * 11.));
        col = over(vec4f(vec3f(.66, .88, 1.), 1.) * cov(sd * dsc) * smoothstep(.5, .8, tears) * .85, col);
      }
      let ph = fract(uTime / select(2.4, 1.1, tears > .5) + select(.5, 0., i == 0) + seed);
      let dp = eb + vec2f(side * .02 * ph, -ph * ph * select(.75, 1.3, tears > .5));
      let dd = sdDrop(q - dp, .038 * smoothstep(0., .12, ph) + .001) * dsc;
      col = over(vec4f(vec3f(.72, .9, 1.), 1.) * cov(dd) * (1. - smoothstep(.75, 1., ph)) * min(tears * 2., 1.), col);
    }
  }
  // :774–780
  if (t15.x > .01) {
    let ph = fract(uTime / 1.9);
    let sd = sdDrop(rot(p - vec2f(.62, .56 - .12 * ph), -.3), .075) * dsc;
    let sa = t15.x * smoothstep(0., .1, ph) * (1. - smoothstep(.7, 1., ph));
    col = over(vec4f(vec3f(.38, .72, 1.), 1.) * cov(sd) * sa, col);
    col = over(vec4f(1.) * cov((length(p - vec2f(.6, .53 - .12 * ph)) - .022) * dsc) * sa * .9, col);
  }
  // :781–795
  if (acc > 0 && accA > .005) { col = over(accessory(acc, accA, p0, q, P, look, lensC, lensR, t5, t8, t30, seed, GC, GM, GR, INK, style == 2, dsc), col); }
  let pp = P - off;
  let age = uTime - t18.x;
  if (style != 0) { INK = mix(GR, vec3f(1.), .5); }
  if (t28.w > .5) {
    let pa = smoothstep(0., .25, t17.w);
    if (t15.w < .999) { col = over(props(i32(t15.y + .5), pp, seed, age, INK, style == 2, t17.w) * (1. - t15.w) * pa, col); }
    if (t15.w > .001) { col = over(props(i32(t15.z + .5), pp, seed, age, INK, style == 2, t17.w) * t15.w * pa, col); }
  }
  if (style == 2) {
    let gam = smoothstep(0., .1, gp) * (1. - smoothstep(.1, .38, gp)) * grow;
    let gq = p - tipPos;
    let cr = exp(-abs(gq.x) / .012) * exp(-abs(gq.y) / .15) + exp(-abs(gq.y) / .012) * exp(-abs(gq.x) / .15);
    col = over(vec4f(1.) * clamp((cr * .75 + exp(-length(gq) / .035)) * gam * glow * (1. - desat), 0., 1.) * max(fm, inside), col);
  }

  // :797–838, the star over its disc and its ring (SF-D1)
  if (frameT > 0) {
    let star = col;
    var top = select(GC * .78, mix(FT, vec3f(1.), .5), style == 0);
    var bot = select(mix(GC, GM, .6), mix(FT, vec3f(1.), .15), style == 0);
    if (style == 2) {
      // glow avatars sit on a night-sky disc in the palette's hue so the light reads at any size
      let di = i32(d1.y + .5) * 2; var k0 = uDeep[di].xyz; var k1 = uDeep[di + 1].xyz;
      if (desat > .002) { k0 = mix(k0, vec3f(lum(k0)), desat); k1 = mix(k1, vec3f(lum(k1)), desat); }
      top = mix(k0, vec3f(.035, .03, .09), .62); bot = mix(k0, k1, .4) * .82;
    }
    var bgc = mix(bot, top, smoothstep(-fh, fh, F.y));
    bgc += select(vec3f(1.), AU, style == 2) * exp(-dot2(F - vec2f(0., select(fh * .55, 0., style == 2))) / (fh * fh * .45)) * select(.07, .12, style == 2);
    let content = vec4f(bgc, 1.) * fm;
    let sd = select(sdSquircle(F + vec2f(0., .07 * fh), fh), length(F + vec2f(0., .07 * fh)) - fh, frameT == 1);
    col = over(content, vec4f(0., 0., 0., 1.) * exp(-max(sd, 0.) / (.07 * fh)) * .16 * (1. - fm));
    let ring = i32(t19.z + .5); let ringA = t19.w;
    if (ring > 0 && ringA > .01) {
      let rd = abs(length(F) - fh * 1.15) - fh * .05;
      if (ring == 1) {
        let an = atan2(F.y, F.x); let head = -uTime * 4. + seed; let da = gmod(an - head, TAU); let tail = 1. - smoothstep(0., 3.8, da);
        let rc = mix(GC, GM, .55);
        col = over(vec4f(rc, 1.) * cov(rd) * (.2 + .8 * tail) * ringA, col);
        col = over(vec4f(1.) * cov(rd + fh * .02) * smoothstep(.5, 0., da) * ringA * .8, col);
      } else {
        let pu = .5 + .5 * sin(uTime * 4.2);
        col = over(vec4f(vec3f(1., .7, .2), 1.) * cov(rd - pu * fh * .016) * (.55 + .45 * pu) * ringA, col);
      }
    }
    col = over(star, col);
    let bdg = i32(t19.x + .5); let bA = t19.y;
    if (bdg > 0 && bA > .01) {
      let br = fh * .36 * bA;
      let a = (P - d2.xy - vec2f(.7, -.7) * fh) / br;
      var bf: vec3f; var ic: f32;
      if (bdg == 1) { bf = vec3f(.18, .78, .45); ic = vMark(a * 1.6) / 1.6; }
      else if (bdg == 2) { bf = vec3f(.95, .27, .33); ic = xMark(a * 1.75) / 1.75; }
      else if (bdg == 3) { bf = vec3f(1., .66, .14); ic = qMark(a * 1.9) / 1.9; }
      else if (bdg == 4) { bf = vec3f(1., .66, .14); ic = lockMark(a * 1.45) / 1.45; }
      else if (bdg == 5) { bf = vec3f(.42, .45, 1.); ic = upMark(a * 1.6) / 1.6; }
      else if (bdg == 6) { bf = vec3f(1., .36, .56); ic = sdHeart(a * 1.35 + vec2f(0., .55)) / 1.35; }
      else if (bdg == 7) { bf = vec3f(.36, .4, .8); ic = moonMark(a * 1.4) / 1.4; }
      else if (bdg == 8) { bf = vec3f(.5, .55, .68); ic = hgMark(a * 1.45) / 1.45; }
      else { bf = vec3f(1., .48, .16); ic = exMark(a * 1.7) / 1.7; }
      col = over(vec4f(select(uCut, t31.rgb, t31.a > .5), 1.) * cov((length(a) - 1.26) * br), col);
      col = over(vec4f(bf, 1.) * cov((length(a) - 1.) * br), col);
      col = over(vec4f(1.) * cov(ic * br), col);
    }
  }
  return col * d2.w;
}
`;
