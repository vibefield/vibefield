// SF-D1 (2026-12-16; DESIGN.md §2.10) — A FRAMED FACE'S DISC IS GROUND, NEVER A MASK, in the engine's own shader. The
// vendored `sparks.js` is never edited: it lays the star on its disc and cuts both to the disc's edge. The kit's own
// shaders (`src/spark-face/gpu/face-shader.ts`, the phone's `SparkStar.metal`) draw the disc and the ring first and the
// star over them, its light held on the disc. So that the goldens stay the engine's own WebGL2 pixels, this makes that
// one change to a COPY of the engine's source, by exact edits, each found once or it throws: a newer engine is read
// again before a golden is made from it. `spark-stills-golden.mjs` draws the stills with the copy, and
// `spark-gpu-stills-check.mjs` holds the WGSL to it. It never ships.

/** The edits, in the engine's GLSL (sparks.js :702–833). */
const EDITS = [
  // the disc's cover first, as the light needs it; a free face has no disc, and 1 holds nothing
  [
    "float ext = max(d, 0.), win = 1. - smoothstep(.6, .97, length(P) / d1.w);",
    `float ext = max(d, 0.), win = 1. - smoothstep(.6, .97, length(P) / d1.w);
  vec2 F = P - d2.xy; float fh = d2.z;
  float fd = frameT == 1 ? length(F) - fh : sdSquircle(F, fh);
  float fm = frameT > 0 ? cov(fd) : 1.;`,
  ],
  [
    "exp(-ext / .34) * .3 * glow * (1. - inside) * win, col);",
    "exp(-ext / .34) * .3 * glow * (1. - inside) * win * fm, col);",
  ],
  [
    "exp(-ext / .075) * .55 * min(glow, 1.4) * (1. - inside), col);",
    "exp(-ext / .075) * .55 * min(glow, 1.4) * (1. - inside) * fm, col);",
  ],
  [
    "exp(-ext / .055) * .42 * (1. - inside), col);",
    "exp(-ext / .055) * .42 * (1. - inside) * fm, col);",
  ],
  [
    "* gam * glow * (1. - desat), 0., 1.), col);",
    "* gam * glow * (1. - desat), 0., 1.) * max(fm, inside), col);",
  ],
  [
    `    vec2 F = P - d2.xy; float fh = d2.z;
    float fd = frameT == 1 ? length(F) - fh : sdSquircle(F, fh);
    float fm = cov(fd);`,
    "    vec4 star = col;",
  ],
  ["vec4 content = over(col, vec4(bgc, 1.)) * fm;", "vec4 content = vec4(bgc, 1.) * fm;"],
  [
    "    int bdg = int(t19.x + .5); float bA = t19.y;",
    "    col = over(star, col);\n    int bdg = int(t19.x + .5); float bA = t19.y;",
  ],
];

/** The engine's source with its disc drawn behind its star. */
export function discBehind(source) {
  return EDITS.reduce((text, [from, to]) => {
    const found = text.split(from).length - 1;
    if (found !== 1)
      throw new Error(
        `sparks.js holds ${JSON.stringify(from)} ${found} times, not once: read the engine again (SF-D1)`,
      );
    return text.replace(from, () => to);
  }, source);
}
