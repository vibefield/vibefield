import type { SparkPalette } from "@vibefield/design-kit/spark-face";
import type { CardStock } from "../card-maker";
import {
  bindTexture,
  type DrawTurned,
  quadProgram,
  setLight,
  turnedQuad,
  unit,
} from "../press/gl-kit";
import {
  type NightInks,
  type NightPrints,
  nightInks,
  type paintNight,
  underName,
} from "../press/night-print";
import { inkOf, type Rgb } from "../press/press-colours";
import { GROUND_TOKENS, type SurfaceSize } from "../press/press-numbers";
import { GROUND, GROUND_FS } from "./ground-shader";
import { glowOf } from "./paper-light";
import { TURN } from "./turn";

/**
 * A LIT GROUND (CF, 2026-12-16; DESIGN.md §5 "The lamp, live", "On the film and the night"): a card's whole ground where
 * the light is the print, drawn for a turn by one program. The press draws it once at no turn and keeps the picture; a
 * held card's lamp draws it on each frame of its turn. What it is made of is read first (`groundInks`), so where a token
 * or a night's palette is not there no context is asked for.
 */

/** What a lit ground is printed in. */
export type GroundInks =
  | { readonly ground: "holo"; readonly paper: Rgb }
  | { readonly ground: "black"; readonly paper: Rgb; readonly ink: Rgb }
  | { readonly ground: "night"; readonly seed: number; readonly inks: NightInks };

/** A lit stock's inks, from the root's tokens and a night's palette; null for a paper, and where one cannot be read. */
export function groundInks(
  stock: CardStock,
  token: (name: string) => string,
  palette: SparkPalette | null,
): GroundInks | null {
  switch (stock.name) {
    case "holo": {
      const paper = inkOf(token, GROUND_TOKENS.pearl);
      return paper === null ? null : { ground: "holo", paper };
    }
    case "black": {
      const paper = inkOf(token, GROUND_TOKENS.black);
      const ink = inkOf(token, GROUND_TOKENS.blackInk);
      return paper === null || ink === null ? null : { ground: "black", paper, ink };
    }
    case "night": {
      const deep = inkOf(token, GROUND_TOKENS.night);
      const white = inkOf(token, GROUND_TOKENS.nightInk);
      if (palette === null || deep === null || white === null) return null;
      const inks = nightInks(palette, deep, white);
      return inks === null ? null : { ground: "night", seed: stock.seed, inks };
    }
    default:
      return null;
  }
}

/** How a card's brightness is made, as the stylesheet holds it (cards.css's one filter; DESIGN.md §5 "How brightly"). */
export interface CardBrightness {
  /** the night's dim: 1 by day */
  readonly dim: number;
  /** the least of the lamp's light the brightness carries: the stylesheet's floor over the dim */
  readonly floor: number;
}

/** The two tokens a card's own brightness is made of (cards.css's one filter; DESIGN.md §5 "How brightly"). */
const LIGHT_TOKENS = { floor: "--vf-card-light-floor", dim: "--vf-card-dim" } as const;

/**
 * A card's own brightness (item 613, 2026-11-20): the stylesheet never takes a card's light, the night's dim times the
 * lamp's light on it, under the floor, so of the lamp's light alone it carries the floor over the dim at the least. 0
 * where either is not read: then nothing holds the light up here, and the lamp gives back over the flat light alone. PURE
 * but for `token`.
 */
export function brightnessOf(token: (name: string) => string): CardBrightness {
  const floor = Number.parseFloat(token(LIGHT_TOKENS.floor));
  const dim = Number.parseFloat(token(LIGHT_TOKENS.dim));
  if (!Number.isFinite(dim) || dim <= 0) return { dim: 1, floor: 0 };
  return { dim, floor: Number.isFinite(floor) ? floor / dim : 0 };
}

export interface GroundSpec extends SurfaceSize {
  readonly inks: GroundInks;
  readonly night: boolean;
  /** device px a design unit */
  readonly density: number;
  readonly brightness: CardBrightness;
}

const NOTHING: Rgb = [0, 0, 0];

export interface Ground {
  /** The ground whole, for a side's frame (`frameOf`). */
  readonly draw: DrawTurned;
  /** A plain terminal's cursor, on or off from the next draw. It is on until this says otherwise. */
  readonly cursor: (on: boolean) => void;
}

/** The ground laid on `gl`. */
export function layGround(
  gl: WebGL2RenderingContext,
  spec: GroundSpec,
  paint: typeof paintNight,
): Ground {
  const { inks } = spec;
  const prog = quadProgram(gl, GROUND_FS);
  const u = setLight(gl, prog, {
    night: spec.night,
    paper: inks.ground === "night" ? NOTHING : inks.paper,
    glossy: false,
    width: spec.width,
    height: spec.height,
  });
  const night: NightPrints | null =
    inks.ground === "night" ? paint(spec.density, inks.seed, inks.inks) : null;
  bindTexture(gl, 1, night?.color ?? null, false);
  bindTexture(gl, 2, night?.shine ?? null, false);
  gl.uniform1i(u("uSky"), 1);
  gl.uniform1i(u("uShine"), 2);
  gl.uniform1i(u("uGround"), GROUND[inks.ground]);
  const under = inks.ground === "night" ? underName(inks.inks) : NOTHING;
  gl.uniform3fv(u("uUnderName"), unit(under));
  gl.uniform1f(u("uEye"), TURN.eye);
  gl.uniform1f(u("uFloor"), spec.brightness.floor);
  gl.uniform1f(u("uDim"), spec.brightness.dim);
  const { paper, ink } = inks.ground === "black" ? inks : { paper: NOTHING, ink: NOTHING };
  gl.uniform3fv(u("uInk"), unit(ink));
  gl.uniform3fv(u("uGlow"), unit(glowOf(paper, ink, spec.brightness, spec.night)));
  const cursorAt = u("uCursor");
  const cursor = (on: boolean): void => gl.uniform1f(cursorAt, on ? 1 : 0);
  cursor(true);
  return { draw: turnedQuad(gl, u), cursor };
}
