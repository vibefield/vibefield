import type { CardStock } from "../card-maker";
import { BACK_MARK } from "./back-mark";
import { PRESS_TOKENS } from "./press-numbers";

/**
 * THE PRESS'S COLOURS (DESIGN.md §5 "the press", "Its colours are tokens"; item 403): every colour the press prints
 * with is a token, read from the root as it stands when the press prints, so a print is made in its theme's own values
 * and the press's code holds no colour of its own. A token it cannot read, or that is not a colour, is no print: the
 * cards keep their flat stock.
 */

/** An sRGB colour, 0–255 a channel. */
export type Rgb = readonly [number, number, number];

export interface PressColours {
  /** the back's margin */
  readonly paper: Rgb;
  /** the back's field */
  readonly field: Rgb;
  /** the back's one rule */
  readonly rule: Rgb;
  /** the band pressed into the back, as its token spells it (it carries its own alpha) */
  readonly deboss: string;
  /** each of the mark's lights, by its token, as the token spells it */
  readonly lights: ReadonlyMap<string, string>;
}

/** A colour as a stylesheet holds one — tokens.css's own spellings (`#rgb`, `#rrggbb`, `rgb(r g b)`,
 * `rgb(r g b / a%)`) and the built stylesheet's (`#rgba`, `#rrggbbaa`) — or null. PURE. */
export function colourOf(value: string): { readonly rgb: Rgb; readonly alpha: number } | null {
  // Hex in its four spellings: three and six digits, and four and eight, whose last is the alpha (GP-6f, 2026-12-04).
  // The built app's stylesheet is minified, and a minifier writes a colour its shortest way: tokens.css's
  // `rgb(0 0 0 / 12%)` is eight hex digits in every built renderer (black, then 1f). Read as "not a colour", it left
  // the at-work marks without their tokens, in their DOM form, in every build. (No hex is spelled here: this folder
  // holds none, ui-system-boundaries.test.ts.)
  const hex = /^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.exec(value)?.[1];
  if (hex !== undefined) {
    const full = hex.length <= 4 ? [...hex].map((digit) => digit + digit).join("") : hex;
    const at = (from: number): number => Number.parseInt(full.slice(from, from + 2), 16);
    return { rgb: [at(0), at(2), at(4)], alpha: full.length === 8 ? at(6) / 255 : 1 };
  }
  const fn = /^rgb\(\s*(\d+)\s+(\d+)\s+(\d+)\s*(?:\/\s*([\d.]+)%)?\s*\)$/.exec(value);
  if (fn === null) return null;
  const rgb: Rgb = [Number(fn[1]), Number(fn[2]), Number(fn[3])];
  if (rgb.some((channel) => channel > 255)) return null;
  const alpha = fn[4] === undefined ? 1 : Number(fn[4]) / 100;
  return alpha >= 0 && alpha <= 1 ? { rgb, alpha } : null;
}

/** A token's opaque colour, read through `token`, or null where it is missing, clear or no colour. PURE but for
 * `token`. */
export function inkOf(token: (name: string) => string, name: string): Rgb | null {
  const colour = colourOf(token(name).trim());
  return colour === null || colour.alpha !== 1 ? null : colour.rgb;
}

/** A stock's flat paper (§5 "The stock book"), or null where its token cannot be read. PURE but for `token`. */
export const paperOf = (token: (name: string) => string, stock: CardStock): Rgb | null =>
  inkOf(token, `--vf-stock-${stock.name}`);

/** The one ink everything on a stock is set in, or null where its token cannot be read. PURE but for `token`. */
export const stockInkOf = (token: (name: string) => string, stock: CardStock): Rgb | null =>
  inkOf(token, `--vf-stock-${stock.name}-ink`);

/** The back's colours, each read through `token`, or null when any is missing or not a colour. PURE but for `token`. */
export function pressColours(token: (name: string) => string): PressColours | null {
  const spelled = (name: string): string | null => {
    const value = token(name).trim();
    return colourOf(value) === null ? null : value;
  };
  const paper = inkOf(token, PRESS_TOKENS.paper);
  const field = inkOf(token, PRESS_TOKENS.field);
  const rule = inkOf(token, PRESS_TOKENS.rule);
  const deboss = spelled(PRESS_TOKENS.deboss);
  if (paper === null || field === null || rule === null || deboss === null) return null;
  const lights = new Map<string, string>();
  for (const [name] of BACK_MARK.lights) {
    const ink = spelled(name);
    if (ink === null) return null;
    lights.set(name, ink);
  }
  return { paper, field, rule, deboss, lights };
}

/** A token as the root holds it now, in its theme (an unregistered custom property: as written, a `var()` resolved). */
export function rootToken(name: string): string {
  if (typeof document === "undefined") return "";
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}
