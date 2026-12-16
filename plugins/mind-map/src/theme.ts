// The MIND MAP's LOOK. Two halves, by whose colours they are:
//
// - its INK is the HOST's: the hand writes with the host's pens (the kit's `PENS` are names; the inks are the host's), so
//   the map reads the palette's `pens` role by its `pen` prop, as the note and the comment pad do, and its keepers'
//   rings are the host's red pen. Its highlighters are the DESK's own five (the palette's `calendars.highlighters`),
//   laid under the ink at the desk's presence. A map coloured by branch (WW-D9) writes each branch in its own hue
//   (colours.ts): a law of the map's, in OKLCH, not a token.
// - its PAPER is its own: the desk's one writing paper (WW-D7 a — the notebooks' ivory, by name), and the PENCIL of the
//   marks the desk draws on it while it is worked — the brackets round the idea in hand, the wash under selected ideas
//   and letters, the slot a dragged idea would drop into, the box — which is the desk's pencil (the brackets' own ink).
//
// The same colours by day and by night: the LIGHT changes (the Moon, the night's chain — the kit's).

import {
  rgb as colourOf,
  HIGHLIGHTERS,
  type Palette,
  PENS,
  type RGB,
  type TokenRef,
} from "@vibefield/plugin-sdk/desk";
import { fromOklch } from "./colours";
import { HUE } from "./law";

/** The map's own colours as tokens (a CSS colour each; `token` names its source). */
export interface MapTokens {
  readonly paper: TokenRef;
  /** The pencil of the desk's marks on the sheet, and the wash's presence under selected words. */
  readonly pencil: TokenRef;
  readonly washAlpha: number;
  /** The brackets', the slot's and the box's presence. */
  readonly pencilAlpha: number;
}

/**
 * A host's palette as the map reads it: the host's `pens` (required to write), the desk's highlighters (the calendars' —
 * one set for the whole desk; none named, no highlight is drawn), and optionally its own dress for the map.
 */
export interface MindMapPalette extends Palette {
  readonly pens?: Readonly<Record<string, TokenRef>>;
  readonly calendars?: {
    readonly highlighters?: Readonly<Record<string, TokenRef>>;
    readonly alpha?: { readonly highlight?: number };
  };
  readonly mindMaps?: MapTokens;
}

const t = (token: string, css: string): TokenRef => ({ token: `mind-map: ${token}`, css });

/** The plugin's own dress. */
export const MIND_MAP_PALETTE: MapTokens = {
  paper: t("writing paper — the desk's notebook ivory (ICE NOTEBOOK_LOOK.paper)", "#f3ebdc"),
  pencil: t("the desk's pencil — ICE MARKS.inks.pencil (--vf-tutor)", "#79b5f8"),
  washAlpha: 0.28,
  pencilAlpha: 0.9,
};

/** A highlighter's presence when the host names none of its own (multiply at 62 %). */
const HIGHLIGHT_ALPHA = 0.62;

/** The look the record reads: the map's colours parsed, and the host's pens and highlighters parsed (none named: empty). */
export interface MapLook {
  readonly paper: RGB;
  readonly pencil: RGB;
  readonly washAlpha: number;
  readonly pencilAlpha: number;
  readonly pens: Readonly<Record<string, RGB>>;
  /** The desk's highlighters by name — only those the host named — and the presence they are laid at. */
  readonly highlighters: Readonly<Partial<Record<string, RGB>>>;
  readonly highlight: number;
  /** A swatch ROLE's colour as CSS (`pen.<name>`, `highlight.<name>`), for an act's choices. */
  readonly swatches: Readonly<Record<string, string>>;
}

export function mapLook(palette: MindMapPalette): MapLook {
  const own = palette.mindMaps ?? MIND_MAP_PALETTE;
  const pens: Record<string, RGB> = {};
  const swatches: Record<string, string> = {};
  for (const [name, token] of Object.entries(palette.pens ?? {})) {
    pens[name] = colourOf(token.css);
    if ((PENS as readonly string[]).includes(name)) swatches[`pen.${name}`] = token.css;
  }
  const highlighters: Record<string, RGB> = {};
  const named = palette.calendars?.highlighters ?? {};
  for (const name of HIGHLIGHTERS) {
    const token = named[name];
    if (token === undefined) continue;
    highlighters[name] = colourOf(token.css);
    swatches[`highlight.${name}`] = token.css;
  }
  return {
    paper: colourOf(own.paper.css),
    pencil: colourOf(own.pencil.css),
    washAlpha: own.washAlpha,
    pencilAlpha: own.pencilAlpha,
    pens,
    highlighters,
    highlight: palette.calendars?.alpha?.highlight ?? HIGHLIGHT_ALPHA,
    swatches,
  };
}

const cssOf = (c: RGB): string => `rgb(${c.map((v) => Math.round(v * 255)).join(" ")})`;
/** A colour a branch, as one paint: the wheel the centre's ideas are spread round (colours.ts), six of it. */
const WHEEL = `conic-gradient(${[0, 1, 2, 3, 4, 5, 6]
  .map((i) => cssOf(fromOklch(HUE.word[0][0], HUE.word[0][1], HUE.start - i * 60)))
  .join(",")})`;

/** The paints of the map's COLOUR settings, for the bar (`<tool>.<choice>`): the wheel, and one ink, the pen a new map has. */
export const optionPaints = (look: MapLook): Readonly<Record<string, string>> => {
  const ink = look.swatches["pen.ball"];
  return { "colour.branch": WHEEL, ...(ink === undefined ? {} : { "colour.ink": ink }) };
};

/** The look the map's kind last made (its `theme(palette)`: the desk's theme), for what reads it with no host — an act's
 * choices are declared once on the binding. One look a page: the desk's theme is one. */
let made: MapLook | undefined;

/** Keep the look the kind made, and hand it on (the kind's `theme`). */
export function keepMapLook(look: MapLook): MapLook {
  made = look;
  return look;
}

/** The look the kind last made, or undefined before any desk asked for one. */
export const madeMapLook = (): MapLook | undefined => made;
