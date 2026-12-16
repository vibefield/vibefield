import { glsl, LIGHT_GLSL, LIGHT_UNIFORMS } from "../press/light-glsl";
import { FILM, WORDS } from "../press/press-numbers";

/**
 * THE LIT GROUNDS' SHADER (CF, 2026-12-16; DESIGN.md §5 "The film", "The night", "The lamp, live"): the three stocks whose
 * light moves with the turn, an agent's pearl under its film, a plain terminal's black with the film on its edge and its
 * window's cursor, and a spark's night. The press prints them with it, flat and head on; a held card's ground is drawn
 * with it as the card turns. So the print is the live ground at no turn, by construction: nothing here knows which of the
 * two it is making.
 *
 * It answers what stands UNDER the card's own brightness, which multiplies it (`max(floor, dim × lampOn)`, the
 * stylesheet's): what a ground has of its own is lit by how its weave and its tooth face the lamp over how the flat card
 * does, and what comes back to the eye as light, the varnish's sheen, the film, the stars' gloss and the halo, is given
 * whole, over the light the card is shown at (`carried`). Flat and head on both are 1.
 *
 * The eye stands where the turn's perspective has it, for the print too, so the film's bands run on from the one to the
 * other. Under the words the ground is held to what their ink reads on (`WORDS`).
 */

/** Which ground `uGround` draws. */
export const GROUND = { holo: 0, black: 1, night: 2 } as const;

const is = (ground: keyof typeof GROUND): string => `uGround == ${GROUND[ground]}`;
const pair = (numbers: readonly [number, number]): string =>
  `vec2(${glsl(numbers[0])}, ${glsl(numbers[1])})`;
const { holo, black, cursor, glitter } = FILM;

export const GROUND_FS = `#version 300 es
precision highp float;
in vec2 vUV;
${LIGHT_UNIFORMS}
uniform sampler2D uSky;
uniform sampler2D uShine;
uniform int uGround;
uniform vec2 uSize;
uniform float uRadius;
uniform vec3 uPaperC;
uniform vec3 uInk;
uniform vec3 uGlow;
uniform float uCursor;
uniform vec3 uUnderName;
uniform float uNight;
uniform float uEdgeShade;
uniform float uEdgeW;
uniform mat3 uFrame;
uniform float uEye;
uniform float uFloor;
uniform float uDim;
out vec4 outColor;

${LIGHT_GLSL}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 spectrum(float turn) {
  return 0.5 + 0.5 * cos(6.2831853 * (vec3(0.0, 0.33, 0.67) + turn));
}

// how light the eye takes a colour for, as the grey it equals: near enough to §2.4's luminance to hold its ratios
float lightOf(vec3 c) {
  return sqrt(dot(c * c, vec3(0.2126, 0.7152, 0.0722)));
}

// a stroke with round ends, from a to b
float stroke(vec2 p, vec2 a, vec2 b, float width, float aa) {
  vec2 ab = b - a;
  float along = clamp(dot(p - a, ab) / dot(ab, ab), 0.0, 1.0);
  return clamp(0.5 - (length(p - a - ab * along) - width * 0.5) / aa, 0.0, 1.0);
}

void main() {
  vec2 cu = vUV * uSize;
  vec2 p = cu - uSize * 0.5;
  float d = sdRound(p, uSize * 0.5, uRadius);
  float aa = max(fwidth(d), 1e-3);
  float cover = clamp(0.5 - d / aa, 0.0, 1.0);

  // the side's own frame, turned, seen from the turn's eye
  vec3 T = uFrame[0];
  vec3 B = uFrame[1];
  vec3 flatN = uFrame[2];
  vec3 V = normalize(vec3(0.0, 0.0, uEye) - (T * p.x + B * p.y));
  vec2 g = linen(p) + paperTooth(p) * 0.6;
  vec3 N = normalize(flatN - T * g.x - B * g.y);
  vec3 H = normalize(normalize(uLight) + V);
  vec3 R = reflect(-V, N);
  float nh = max(dot(N, H), 0.0);

  // a night's two prints (read every fragment: their derivatives stay out of any branch)
  vec3 sky = texture(uSky, vUV).rgb;
  vec2 shine = texture(uShine, vUV).gb;

  // what the ground is printed in, and where the film lies on it
  vec3 albedo = uPaperC;
  float film = 0.0;
  float atRest = ${glsl(holo.rest)};
  float laid = ${glsl(holo.laid)};
  float gloss = 0.0;
  float shines = 0.0;
  float pulp = 1.0;
  if (${is("holo")}) {
    // pearl: a pastel drift of colour across the cool white
    float drift = dot(cu, vec2(0.0042, 0.0066)) + dot(V.xy, vec2(0.9, 0.6));
    albedo = mix(albedo, spectrum(drift), ${glsl(FILM.drift)});
    film = 1.0;
  } else if (${is("black")}) {
    vec2 from = ${pair(cursor.from)};
    vec2 to = ${pair(cursor.to)};
    // its cursor, while it is on
    albedo = mix(albedo, uInk, uCursor * stroke(cu, from, to, ${glsl(cursor.ink)}, aa));
    float inside = sdRound(p, uSize * 0.5 - ${glsl(FILM.edge.width)}, ${glsl(FILM.edge.corner)});
    film = uCursor * stroke(cu, from, to, ${glsl(cursor.film)}, aa);
    film = max(clamp(0.5 + inside / aa, 0.0, 1.0), film);
    atRest = ${glsl(black.rest)};
    laid = ${glsl(black.laid)};
    pulp = 0.5;
  } else {
    albedo = sky;
    gloss = shine.x;
    shines = shine.y;
    pulp = mix(0.5, 1.0, smoothstep(0.12, 0.45, dot(albedo, vec3(0.299, 0.587, 0.114))));
  }
  albedo += vec3(1.05, 1.0, 0.8) * paperMottle(p) * pulp;

  // the card's brightness carries the flat light, and never less of the lamp's than the floor
  float flatDiff = lampDiffuse(flatN);
  float carried = max(flatDiff, uFloor);
  float shown = uDim * carried;
  float weave = lampDiffuse(N) / flatDiff;
  // a night's light: the halo round its star shines, a little by day and more by night
  vec3 col = albedo * (uLamp * weave + shines * (0.22 + 0.62 * uNight) / carried);
  // the varnish's sheen; where the film lies it is the varnish, and gives the light back in its own colours
  vec3 varnish = lampSpecular(N, V, 0.0, 0.0);
  vec3 sheen = varnish * (1.0 - film) / carried;
  if (${is("night")}) {
    // the whole sky is as light, and takes as much of the sheen, as its white name reads on, figured once on the name's
    // own line; its stars still catch the light whole
    float name = pow(min(shown, 1.0), 2.2);
    float most = pow((name + 0.05) / ${glsl(WORDS.night.ratio)} - 0.05, 1.0 / 2.2) / shown;
    float under = lightOf(uUnderName * uLamp);
    vec3 eye = normalize(vec3(0.0, 0.0, uEye) - B * (${glsl(WORDS.night.line)} - uSize.y * 0.5));
    float falls = lightOf(lampSpecular(flatN, eye, 0.0, 0.0) / carried);
    col *= min(most / under, 1.0);
    sheen *= clamp((most - under) / max(falls, 1e-3), 0.0, 1.0);
  }
  // and a star's glossy ink
  col += sheen + (lampSpecular(N, V, gloss, 0.0) - varnish) / carried;

  // the film: a grating's rainbow, its bands sweeping as the card turns under the lamp, bright where the lamp and the
  // room's soft light come back to the eye, with a fine glitter, a few facets of it turned just so
  float bands = dot(vec2(dot(H, T), dot(H, B)), ${pair(FILM.sweep)}) + dot(cu, ${pair(FILM.bands)})
    + 0.1 * sin(cu.y * 0.09 + cu.x * 0.05);
  float room = smoothstep(0.84, 0.995, dot(R, normalize(uRoom)));
  vec3 sheet = spectrum(bands) * min(atRest + 1.1 * pow(nh, 14.0) + 0.8 * room, 1.15) * uLamp;
  vec2 cell = floor(cu * ${glsl(glitter.grid)});
  vec3 facet = H + 0.25 * (vec3(hash12(cell + 7.1), hash12(cell + 3.3), 1.0) - 0.5);
  float glint = step(${glsl(1 - glitter.share)}, hash12(cell)) * pow(max(dot(N, normalize(facet)), 0.0), 40.0);
  float over = film * laid;
  col = mix(col, col * 0.62 + sheet * 0.78 / carried, over) + uLamp * glint * film * 1.4 / carried;

  if (${is("black")}) {
    // what the varnish gives back beyond the little it gives held flat takes the black toward a lighter black, as a
    // paper's lamp does, in place of the sheen: never to grey
    vec3 restN = normalize(vec3(-g.x, -g.y, 1.0));
    vec3 rest = lampSpecular(restN, normalize(vec3(-p, uEye)), 0.0, 0.0);
    vec3 more = max(varnish - rest - 1e-4, 0.0) * (1.0 - film) / carried;
    col = mix(col - more, uGlow * uLamp, clamp(max(more.r, max(more.g, more.b)), 0.0, 1.0));
  }

  // the cut edge: a hair darker, and on a dark ground a hair lighter
  float edge = 1.0 - smoothstep(0.0, uEdgeW, -d);
  float dark = 1.0 - smoothstep(0.22, 0.28, dot(albedo, vec3(0.299, 0.587, 0.114)));
  col = mix(col, mix(col * uEdgeShade, col * 1.35 + 0.03, dark), edge * 0.85);

  if (${is("holo")}) {
    // the pearl is shown no darker than its ink reads on, paler toward its foot where the small words stand, its weave
    // left in it
    float foot = smoothstep(${glsl(WORDS.holo.from)}, ${glsl(WORDS.holo.to)}, cu.y);
    float least = mix(${glsl(WORDS.holo.head)}, ${glsl(WORDS.holo.foot)}, foot) / shown;
    col += max(least - lightOf(min(col / weave, 1.0)), 0.0);
  }

  // a side seen from behind draws nothing
  float k = cover * step(0.0, dot(flatN, V));
  outColor = vec4(min(col, 1.0) * k, k);
}`;
