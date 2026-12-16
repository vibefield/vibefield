import { type CardStock, isLitGround } from "../card-maker";
import { type BackPrints, paintBack } from "../press/back-print";
import { type DrawTurned, quadProgram, setLight, setSide, turnedQuad } from "../press/gl-kit";
import { paintNight } from "../press/night-print";
import { type PressColours, paperOf, pressColours, rootToken } from "../press/press-colours";
import { CARD_DESIGN, sizeAt } from "../press/press-numbers";
import { paletteNow } from "../press/spark-palette";
import { brightnessOf, groundInks, layGround } from "./ground";
import { LAMP_FS } from "./lamp-shader";
import { frameOf, NO_TURN, TURN } from "./turn";

/**
 * THE LAMP (DESIGN.md §5 "The lamp, live"; item 596, 2026-11-19): the light on a card picked up, live as it turns. The
 * hand's cards are printed once and moved as layers, and at rest and in motion the hand asks nothing of the GPU; a
 * card picked up is the one card the lamp is lit over: one small WebGL2 surface for the side that is up, lit when the
 * card comes up, drawn only when its turn moves, and let go when the card goes home.
 *
 * Over a paper, and over the back, it draws no card: what the light does to the print under it (`lamp-shader`). A lit
 * ground (`isLitGround`: the film and the night; CF, 2026-12-16) IS its light, so there the lamp draws the ground whole,
 * opaque, under the face (`ground`). Where WebGL2 is refused, a token cannot be read or a night's palette has not loaded,
 * it answers null and the card keeps its print, turning in the print's own light.
 */

export interface LampSpec {
  readonly side: "front" | "back";
  /** device px a design unit: the window's pixel density times the held card's scale, the held print's own */
  readonly density: number;
  readonly night: boolean;
  /** the front holds a picture: smooth and glossy where it lies, with none of the stock under it */
  readonly photo: boolean;
  /** what the front is printed on; a lit ground (`isLitGround`) is drawn whole, under the face, on the same calls */
  readonly stock: CardStock;
}

export interface Lamp {
  /** The light on the side now: `frame` is where its right, its down and its normal point (`frameOf`). */
  draw(frame: readonly number[]): void;
  /** Head on and flat. Over a print, nothing: the print is that light already. A lit ground is drawn there at no turn,
   * which is its print, so nothing changes hands as a turn begins or ends. */
  clear(): void;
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

/** Where a picture lies on its card (DESIGN.md §8 "A card", "A picture"): this far in from every side, to this corner. */
const PICTURE = { inset: 6.5, corner: 3 } as const;

/** Lays a program on a surface and answers what draws it. */
type Lay = (gl: WebGL2RenderingContext) => DrawTurned;

/** A lit ground, whole; null where its inks are not there. */
function groundFor({ stock, night, density }: LampSpec, deps: LampDeps): Lay | null {
  const palette = stock.name === "night" ? deps.palette(stock.seed) : null;
  const inks = groundInks(stock, deps.token, palette);
  if (inks === null) return null;
  const brightness = brightnessOf(deps.token);
  return (gl) =>
    layGround(gl, { inks, night, density, ...sizeAt(density), brightness }, deps.paintNight);
}

/** The lamp's light over a paper, or over the back; null where its colours are not there. */
function lightOver({ side, stock, night, density, photo }: LampSpec, deps: LampDeps): Lay | null {
  const back = side === "back" ? pressColours(deps.token) : null;
  const paper = side === "back" ? (back?.paper ?? null) : paperOf(deps.token, stock);
  if (paper === null) return null;
  const size = sizeAt(density);
  return (gl) => {
    const glossy = side === "front" && stock.name === "photo";
    const u = setLight(gl, quadProgram(gl, LAMP_FS), { night, paper, glossy, ...size });
    setSide(gl, u, back === null ? null : deps.paintBack(density, back), size);
    const { inset, corner } = PICTURE;
    const { width, height } = CARD_DESIGN;
    gl.uniform1f(u("uEye"), TURN.eye);
    gl.uniform4f(u("uWindow"), inset, inset, width - inset * 2, height - inset * 2);
    gl.uniform1f(u("uWindowR"), corner);
    gl.uniform1f(u("uPhoto"), photo ? 1 : 0);
    gl.uniform1f(u("uFloor"), brightnessOf(deps.token).floor);
    return turnedQuad(gl, u);
  };
}

/** A lamp lit on `canvas` for `spec`, or null where there is none: WebGL2 refused, or a colour not read. */
export function lightLamp(
  canvas: LampCanvas,
  spec: LampSpec,
  deps: LampDeps = DEFAULT_DEPS,
): Lamp | null {
  const ground = spec.side === "front" && isLitGround(spec.stock);
  const lay = ground ? groundFor(spec, deps) : lightOver(spec, deps);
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
    const draw = lay(gl);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
    return {
      draw,
      clear: ground ? () => draw(frameOf(NO_TURN)) : () => gl.clear(gl.COLOR_BUFFER_BIT),
      release,
    };
  } catch {
    release();
    return null;
  }
}
