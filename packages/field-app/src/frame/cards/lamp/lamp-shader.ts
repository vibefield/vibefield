import { LIGHT_GLSL, LIGHT_UNIFORMS } from "../press/light-glsl";

/**
 * THE LAMP'S SHADER (DESIGN.md §5 "The lamp, live"; item 596, 2026-11-19; under the ink since CF, 2026-12-16): what the
 * lamp's light does to a printed side as it turns. It draws no card: the side under it is the press's print, and the
 * card's own brightness already carries how brightly the lamp lights it flat (`lampOn`). What is left is here, in the
 * press's own light (`light-glsl.ts`):
 *
 * - **the shade**, its alpha: where the weave, the paper's tooth and the back's pressed mark now face further from the
 *   lamp than they did at rest, the print under them darkens by how much;
 * - **the light**, its colour: where they face nearer, the paper's own lift; and what comes back to the eye as the lamp
 *   and the room's soft light cross the card.
 *
 * What comes back does one of three things, by `uSide`. On **a front** (0) it lies under the face, and takes the paper
 * toward `uGlow`, a lighter paper of its own colour that its ink still reads on, and its lift goes no further either;
 * `uHeld` keeps the paper itself to that where the card's brightness alone would not (`paper-light.ts`). On **the back**
 * (1) it is the varnish's sheen, added, and its three lights hold their colour in shadow. On **a picture** (2) it is the
 * picture's own gloss, added over it.
 *
 * The card's brightness is never taken under the floor (§5 "How brightly"; item 613, 2026-11-20), so what comes back is
 * figured over the light the card is shown at: the flat light, or `uFloor` where that is more (the floor over the night's
 * dim, since the brightness is the lamp's light times the dim). The shade and the lift are of the flat card, floor or
 * none.
 *
 * Head on and at rest it draws nothing: the print is that light already. One full quad over the side, premultiplied;
 * `vUV` runs from the side's top left; `uFrame` is where the side's right, its down and its normal point once the
 * card is turned (`frameOf`), and the eye stands `uEye` out from the card's middle, as the turn's perspective does.
 */

/** What a lamp lights, by `uSide`. */
export const LAMP_SIDE = { front: 0, back: 1, picture: 2 } as const;

export const LAMP_FS = `#version 300 es
precision highp float;
in vec2 vUV;
${LIGHT_UNIFORMS}
uniform sampler2D uBackC;
uniform sampler2D uBackM;
uniform sampler2D uBackH;
uniform int uSide;
uniform vec2 uSize;
uniform float uRadius;
uniform vec3 uPaperC;
uniform float uNight;
uniform float uEdgeShade;
uniform float uEdgeW;
uniform vec2 uHs;
uniform mat3 uFrame;
uniform float uEye;
uniform float uFloor;
uniform vec3 uGlow;
uniform float uHeld;
out vec4 outColor;

${LIGHT_GLSL}

void main() {
  vec2 p = (vUV - 0.5) * uSize;
  float d = sdRound(p, uSize * 0.5, uRadius);
  float aa = max(fwidth(d), 1e-3);
  float cover = clamp(0.5 - d / aa, 0.0, 1.0);
  bool back = uSide == ${LAMP_SIDE.back};
  float photo = uSide == ${LAMP_SIDE.picture} ? 1.0 : 0.0;

  // what tips the surface: the linen and the paper's tooth, and on the back the pressed mark (its prints are read
  // every fragment, their derivatives out of any branch)
  vec2 tooth = paperTooth(p);
  vec3 bc = texture(uBackC, vUV).rgb;
  vec3 bm = texture(uBackM, vUV).rgb;
  float hx = texture(uBackH, vUV + vec2(uHs.x, 0.0)).r - texture(uBackH, vUV - vec2(uHs.x, 0.0)).r;
  float hy = texture(uBackH, vUV + vec2(0.0, uHs.y)).r - texture(uBackH, vUV - vec2(0.0, uHs.y)).r;
  float gloss = back ? bm.g : 0.0;
  float lit = back ? bm.b : 0.0;
  vec2 relief = back ? -vec2(hx, hy) * 0.55 : vec2(0.0);
  vec2 g = (linen(p) + tooth * 0.6) * (1.0 - photo) + relief;

  // at rest, as the press printed it: flat and head on
  vec3 restN = normalize(vec3(-g.x, -g.y, 1.0));
  float restDiff = lampDiffuse(restN);
  vec3 restSpec = lampSpecular(restN, vec3(0.0, 0.0, 1.0), gloss, 0.0) * (1.0 - photo);

  // now, turned: the side's own frame, seen from the turn's eye
  vec3 T = uFrame[0];
  vec3 B = uFrame[1];
  vec3 flatN = uFrame[2];
  vec3 V = normalize(vec3(0.0, 0.0, uEye) - (T * p.x + B * p.y));
  vec3 N = normalize(flatN - T * g.x - B * g.y);
  // the card's brightness carries the flat light, and never less of the lamp's light than the floor; a side seen
  // from behind draws nothing
  float flatDiff = lampDiffuse(flatN);
  float carried = max(flatDiff, uFloor);
  float facing = step(0.0, dot(flatN, V));
  float nowDiff = lampDiffuse(N);
  vec3 nowSpec = lampSpecular(N, V, gloss, photo);

  // the shade and the lift: the light now, over the light the print holds (the side at rest) and the brightness
  // carries (the side flat). Head on and flat the two are the light now, so nothing is drawn; a picture is smooth, so
  // on it they always are
  float ratio = nowDiff / (flatDiff * restDiff);
  float shade = clamp(1.0 - ratio, 0.0, 1.0);
  vec3 lift = uPaperC * uLamp * restDiff * max(ratio - 1.0, 0.0) * (1.0 - photo);

  // the light that comes back, less what the print already holds of it; the cut edge takes its share, as printed
  float edge = 1.0 - smoothstep(0.0, uEdgeW, -d);
  float edgeK = mix(1.0, uEdgeShade, edge * 0.85);
  vec3 spec = max(edgeK * (nowSpec / carried - restSpec * min(ratio, 1.0)), 0.0);

  // the back's three lights hold their colour in shadow: what the shade and the brightness took from them, given back
  vec3 glow = bc * lit * (0.34 + 0.5 * uNight) * max(1.0 / carried - min(ratio, 1.0), 0.0);

  vec3 light = spec + lift + glow;
  float dark = shade;
  if (uSide == ${LAMP_SIDE.front}) {
    float comes = clamp(max(spec.r, max(spec.g, spec.b)), 0.0, 1.0);
    vec3 most = max(uGlow - uPaperC * restDiff, 0.0) * uLamp;
    light = mix(min(lift, most), uGlow * uLamp, comes) * uHeld;
    dark = 1.0 - (1.0 - shade) * (1.0 - comes) * uHeld;
  }

  float k = cover * facing;
  outColor = vec4(light * k, dark * k);
}`;
