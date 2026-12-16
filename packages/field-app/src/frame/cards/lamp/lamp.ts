import { type CardStock, isLitGround } from "../card-maker";
import { type BackPrints, paintBack } from "../press/back-print";
import {
  type DrawTurned,
  type LightSpec,
  quadProgram,
  setBack,
  setLight,
  turnedQuad,
  type UniformOf,
  unit,
} from "../press/gl-kit";
import { paintNight } from "../press/night-print";
import {
  type PressColours,
  paperOf,
  pressColours,
  rootToken,
  stockInkOf,
} from "../press/press-colours";
import { sizeAt } from "../press/press-numbers";
import { paletteNow } from "../press/spark-palette";
import { brightnessOf, groundInks, layGround } from "./ground";
import { LAMP_FS, LAMP_SIDE } from "./lamp-shader";
import { glowOf, heldTo } from "./paper-light";
import { frameOf, lampOn, NO_TURN, TURN } from "./turn";

/**
 * THE LAMP (DESIGN.md §5 "The lamp, live"; item 596, 2026-11-19): the light on a card picked up, live as it turns. The
 * hand's cards are printed once and moved as layers, and at rest and in motion the hand asks nothing of the GPU; a
 * card picked up is the one card the lamp is lit over: one small WebGL2 surface for the side that is up, lit when the
 * card comes up, drawn only when its turn moves, and let go when the card goes home.
 *
 * It stands under the face (CF, 2026-12-16), so it lights the paper and never bleaches the ink on it; only a picture's
 * gloss lies over, on the picture alone, as the back's light lies over the back. On a paper and on the back it draws no
 * card: what the light does to the print under it (`lamp-shader`). A lit ground (`isLitGround`: the film and the night) IS
 * its light, so there the lamp draws the ground whole, opaque (`ground`). Where WebGL2 is refused, a token cannot be read
 * or a night's palette has not loaded, it answers null and the card keeps its print, turning in the print's own light.
 */

export interface LampSpec {
  readonly side: "front" | "back";
  /** device px a design unit: the window's pixel density times the held card's scale, the held print's own */
  readonly density: number;
  readonly night: boolean;
  /** the front holds a picture: what is lit is the picture's own gloss, over it alone */
  readonly photo: boolean;
  /** what the front is printed on: a paper is lit under its face, and a lit ground (`isLitGround`) is drawn there whole */
  readonly stock: CardStock;
}

export interface Lamp {
  /** The light on the side now: `frame` is where its right, its down and its normal point (`frameOf`). */
  draw(frame: readonly number[]): void;
  /** Head on and flat. Over a print, nothing: the print is that light already. A lit ground is drawn there at no turn,
   * which is its print, so nothing changes hands as a turn begins or ends. */
  clear(): void;
  /** A plain terminal's cursor, on or off from the next draw; nothing on any other card. */
  cursor(on: boolean): void;
  /** Let the context go. */
  release(): void;
}

/** The surface a lamp draws on, as the lamp uses it. */
export interface LampCanvas {
  width: number;
  height: number;
  getContext(kind: "webgl2", options?: WebGLContextAttributes): WebGL2RenderingContext | null;
}

export interface LampDeps {
  /** the back's prints at this many px a design unit, in the press's colours */
  readonly paintBack: (scale: number, colours: PressColours) => BackPrints;
  /** a night's prints at this many px a design unit */
  readonly paintNight: typeof paintNight;
  /** a token's value as the root holds it now */
  readonly token: (name: string) => string;
  /** a spark's palette, if the kit's engine has loaded */
  readonly palette: typeof paletteNow;
}

const DEFAULT_DEPS: LampDeps = {
  paintBack: (scale, colours) => paintBack(scale, colours),
  paintNight: (scale, seed, inks) => paintNight(scale, seed, inks),
  token: rootToken,
  palette: paletteNow,
};

/** What a program laid on a surface answers: what draws it, and a plain terminal's cursor, where it has one. */
interface Laid {
  readonly draw: DrawTurned;
  readonly cursor?: (on: boolean) => void;
}
type Lay = (gl: WebGL2RenderingContext) => Laid;

/** A lit ground, whole; null where its inks are not there. */
function groundFor({ stock, night, density }: LampSpec, deps: LampDeps): Lay | null {
  const palette = stock.name === "night" ? deps.palette(stock.seed) : null;
  const inks = groundInks(stock, deps.token, palette);
  if (inks === null) return null;
  const brightness = brightnessOf(deps.token);
  return (gl) =>
    layGround(gl, { inks, night, density, ...sizeAt(density), brightness }, deps.paintNight);
}

/** The lamp's light on a paper, under its face: the paper goes toward its own glow where the light comes back, and is held
 * to what its ink reads on at each turn (`paper-light`). */
function lightOnPaper({ stock, night, density }: LampSpec, deps: LampDeps): Lay | null {
  const paper = paperOf(deps.token, stock);
  const ink = stockInkOf(deps.token, stock);
  if (paper === null || ink === null) return null;
  const brightness = brightnessOf(deps.token);
  const { dim, floor } = brightness;
  return (gl) => {
    const u = setLamp(
      gl,
      { night, paper, glossy: stock.name === "photo", ...sizeAt(density) },
      floor,
    );
    gl.uniform1i(u("uSide"), LAMP_SIDE.front);
    gl.uniform3fv(u("uGlow"), unit(glowOf(paper, ink, brightness, night)));
    const heldAt = u("uHeld");
    const draw = turnedQuad(gl, u);
    return {
      draw(frame) {
        const lit = lampOn([frame[6] ?? 0, frame[7] ?? 0, frame[8] ?? 1], night);
        gl.uniform1f(heldAt, heldTo(paper, ink, dim * Math.max(lit, floor), dim));
        draw(frame);
      },
    };
  };
}

/** The gloss on a picture, over it and nothing else: a picture is smooth, and none of the stock shows on it. */
function glossOnPicture({ stock, night, density }: LampSpec, deps: LampDeps): Lay | null {
  const paper = paperOf(deps.token, stock);
  if (paper === null) return null;
  const { floor } = brightnessOf(deps.token);
  return (gl) => {
    const u = setLamp(gl, { night, paper, glossy: true, ...sizeAt(density) }, floor);
    gl.uniform1i(u("uSide"), LAMP_SIDE.picture);
    return { draw: turnedQuad(gl, u) };
  };
}

/** The lamp's light over the back, its varnish's sheen and its three lights. */
function lightOnBack({ night, density }: LampSpec, deps: LampDeps): Lay | null {
  const colours = pressColours(deps.token);
  if (colours === null) return null;
  const { floor } = brightnessOf(deps.token);
  const size = sizeAt(density);
  return (gl) => {
    const u = setLamp(gl, { night, paper: colours.paper, glossy: false, ...size }, floor);
    setBack(gl, u, deps.paintBack(density, colours), size);
    gl.uniform1i(u("uSide"), LAMP_SIDE.back);
    return { draw: turnedQuad(gl, u) };
  };
}

/** The lamp's program in use, in the press's light and seen from the turn's eye. */
function setLamp(gl: WebGL2RenderingContext, light: LightSpec, floor: number): UniformOf {
  const u = setLight(gl, quadProgram(gl, LAMP_FS), light);
  gl.uniform1f(u("uEye"), TURN.eye);
  gl.uniform1f(u("uFloor"), floor);
  return u;
}

/** What lights `spec`'s side. */
function layFor(spec: LampSpec, deps: LampDeps): Lay | null {
  if (spec.side === "back") return lightOnBack(spec, deps);
  if (spec.photo) return glossOnPicture(spec, deps);
  return isLitGround(spec.stock) ? groundFor(spec, deps) : lightOnPaper(spec, deps);
}

/** A lamp lit on `canvas` for `spec`, or null where there is none: WebGL2 refused, or a colour not read. */
export function lightLamp(
  canvas: LampCanvas,
  spec: LampSpec,
  deps: LampDeps = DEFAULT_DEPS,
): Lamp | null {
  const lay = layFor(spec, deps);
  if (lay === null) return null;
  const { width, height } = sizeAt(spec.density);
  canvas.width = width;
  canvas.height = height;
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    stencil: false,
  });
  if (gl === null) return null;
  const release = (): void => gl.getExtension("WEBGL_lose_context")?.loseContext();
  try {
    // one quad over the whole surface, nothing blended: every draw is the whole picture
    const { draw, cursor } = lay(gl);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
    const ground = spec.side === "front" && isLitGround(spec.stock);
    return {
      draw,
      cursor: cursor ?? (() => undefined),
      clear: ground ? () => draw(frameOf(NO_TURN)) : () => gl.clear(gl.COLOR_BUFFER_BIT),
      release,
    };
  } catch {
    release();
    return null;
  }
}
