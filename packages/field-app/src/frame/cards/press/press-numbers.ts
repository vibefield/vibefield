import { MIDDLE } from "../face/middle";

/**
 * THE PRESS'S NUMBERS (CS-D5 A, CS-D6 C; DESIGN.md §5 "The stock is printed, once — the press"), the round's own:
 * `card-press.test` holds them to the doc. Lengths are a card's design units (a card is 120 × 168), light directions are
 * x right, y down, z toward you. Its colours are not numbers here: they are tokens (§5 "Its colours are tokens"; item
 * 403), named below and read from the root when it prints (`press-colours.ts`).
 */

/** A card in design units: the size the prints are drawn at, before the density and the held scale. */
export const CARD_DESIGN = { width: 120, height: 168 } as const;

/** A surface's size, device px. */
export interface SurfaceSize {
  readonly width: number;
  readonly height: number;
}

/** The size a card is drawn at on a surface of `density` device px a design unit: a print's, and a lamp's over it. PURE. */
export const sizeAt = (density: number): SurfaceSize => ({
  width: Math.round(CARD_DESIGN.width * density),
  height: Math.round(CARD_DESIGN.height * density),
});

export const PRESS = {
  /** the mat's lamp: up and to the right, and low */
  lamp: [0.78, -0.475, 0.41],
  /** the room's soft light above you */
  room: [0.18, -0.55, 0.82],
  ambient: { day: 0.68, night: 0.55 },
  /** the lamp's diffuse: a flat card at rest reads 1; the lamp is never taken lower than `low`; past 1 the light
   * bends over at `knee` and stops short of 1 + `over` */
  diffuse: { low: 0.2, knee: 1.6, over: 0.35 },
  /** linen: a fine embossed weave this far apart, tipped this much */
  linen: { pitch: 1.35, tip: 0.11 },
  /** the satin varnish */
  varnish: { shininess: 34, strength: 0.22 },
  /** a picture's paper (the `photo` stock): smooth, with no weave, under a harder gloss */
  glossy: { shininess: 70, strength: 0.3 },
  /** the cut edge: this much darker over its outer width */
  edge: { shade: 0.82, width: 1.15 },
  corner: 6,
  back: {
    inset: 5.5,
    corner: 3.6,
    rule: 2.6,
    mark: 60,
  },
} as const;

/** The `terminal` glyph's box, which a plain terminal's window is drawn in (`MIDDLE`). */
const WINDOW_SCALE = MIDDLE.terminal / 24;

/**
 * THE FILM (CF, 2026-12-16; DESIGN.md §5 "The stock book", "The film"): a diffraction grating's rainbow, over an agent's
 * pearl and on a plain terminal's edge and its window's cursor. A `turn` is a turn of the spectrum.
 */
export const FILM = {
  /** its bands across the card, of a turn a unit, right and down */
  bands: [0.0145, 0.009],
  /** how far the bands sweep, of a turn, as the lamp's glint moves along the card's right and its down */
  sweep: [3.1, 2],
  /** how bright it is where no light comes back, and how strongly it is laid over what is under it */
  holo: { rest: 0.3, laid: 0.62 },
  black: { rest: 0.34, laid: 0.9 },
  /** the pastel drift across the pearl under it */
  drift: 0.13,
  /** its glitter: facets a unit, and the share of them that are turned to the light */
  glitter: { grid: 1.6, share: 0.035 },
  /** on the black, it lies this far in from the cut, to its own corner */
  edge: { width: 2.4, corner: 4 },
  /** and on the window's cursor, the glyph's last stroke (`M12 15h4.5`), over a stroke of the stock's ink */
  cursor: {
    from: [MIDDLE.x - MIDDLE.terminal / 2 + 12 * WINDOW_SCALE, MIDDLE.mark + 3 * WINDOW_SCALE],
    to: [MIDDLE.x - MIDDLE.terminal / 2 + 16.5 * WINDOW_SCALE, MIDDLE.mark + 3 * WINDOW_SCALE],
    ink: 2 * WINDOW_SCALE,
    film: 2.4 * WINDOW_SCALE,
  },
} as const;

/**
 * WHAT A LIT GROUND LEAVES ITS WORDS (DESIGN.md §5 "The floors"): its light moves as the card turns and the words over it
 * do not, so it is held to what their ink reads on at §2.4's 4.5:1, at every turn and in either light. A plain terminal's
 * black needs no hold: its sheen never takes it that far.
 */
export const WORDS = {
  /** how dark an agent's pearl may be shown, as a grey of 0 to 1: at its head, where its ink is at 92% and more, and from
   * `to` down, where its two small lines are at 74% (§8 "A card"); between `from` and `to` the one becomes the other */
  holo: { head: 0.55, foot: 0.67, from: 60, to: 119 },
  /** a spark's name stands on this line, and its white reads at no less than this on its sky */
  night: { line: 111, ratio: 4.7 },
} as const;

/**
 * The tokens the press prints with (DESIGN.md §5 "Its colours are tokens"): the back's margin, which is the house paper;
 * its field and its one rule; and the band pressed into it, a little darker over its field. The mark's three lights are
 * named by `BACK_MARK.lights`, each at its place. A front's paper is its stock's own, `--vf-stock-‹name›`.
 */
export const PRESS_TOKENS = {
  paper: "--vf-card-press-paper",
  field: "--vf-card-back",
  rule: "--vf-card-back-rule",
  deboss: "--vf-card-press-deboss",
} as const;

/** The tokens the three made stocks are printed with: the pearl under an agent's film; a plain terminal's black and the
 * ink under its cursor's film; the deep a night's sky falls toward and the white its stars are printed in. The rest of a
 * night is its palette's. */
export const GROUND_TOKENS = {
  pearl: "--vf-stock-holo-pearl",
  black: "--vf-stock-black",
  blackInk: "--vf-stock-black-ink",
  night: "--vf-stock-night",
  nightInk: "--vf-stock-night-ink",
} as const;

/** The lamp by day, and by night over the card's own 86% (`--vf-card-dim`, which the card applies to its print). */
export const LAMP_COLOUR = {
  day: [1, 0.975, 0.93],
  night: [0.87 / 0.86, 0.86 / 0.86, 0.84 / 0.86],
} as const;
