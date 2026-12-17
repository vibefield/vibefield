// The MIND MAP's law as numbers — pure: no GPU, no DOM. A sheet of writing paper lying on the desk with a map of ideas
// written on it in the desk's HAND (the kit's `HAND`). The sheet is one size and the map is endless (2026-12-16): lying
// on the desk it shows the whole map, and opened it is a view onto it (view.ts). Lengths are world units (CSS px at zoom
// 1) unless they say em: an em is the hand's size. "Sheet units" are the map's own: its words at the hand's size,
// measured from the centre's word; a view says how many world units one is drawn at.

import { HAND, type HandLaw, PEN_PACE, PHYSICS } from "@vibefield/plugin-sdk/desk";

/** The hand's size: the unit the layouts are written in. */
export const EM = HAND.size;

/** The hand the map is written in: the desk's, with no margin of its own (each idea is laid for itself). */
export const MAP_HAND: HandLaw = { ...HAND, pad: 0 };

/** The face the hand is laid in — the desk's hand (`PEN_FACES.caveat`; the product ships the file). */
export const MAP_FACE = "caveat";

/** The pen's spread around each glyph, world units (the raster's faint stroke under the face). */
export const MAP_BLEED = 0.3;

/** An idea longer than this wraps (a word web's ideas rarely do). */
export const WRAP = 12 * EM;

// ------------------------------------------------------------------------------------------------ the compass web
/** A column's baselines, em apart. */
export const PITCH = 1.1;
/** Between a word and the next along an arm, em: across, and down. */
export const GAP = { x: 1.6, y: 0.95 } as const;
/** The push, em a step. */
export const STEP = 0.25;
/** The clearance between blocks, em: across, and down. */
export const CLEAR = { x: 0.32, y: 0.1 } as const;
/** A tick: a short pen stroke in the gap between a word and the next (em). */
export const TICK = { len: 0.62, margin: 0.18, hw: 0.046, press: 0.93, bow: 0.05 } as const;
/** A line: a pen stroke across the whole gap, word to word (WW-D2 b — a web's joins). */
export const LINE = { margin: 0.16, hw: 0.04 } as const;
/** A keeper's ring round its words (WW-D5 a), em. */
export const RING = { padX: 0.34, padY: 0.19, hw: 0.036, press: 0.9 } as const;

// ------------------------------------------------------------------------------------------------------- the tree
/** Sizes by depth (× the hand): the centre, its ideas, theirs, and on. */
export const TREE_RANK = [3.4, 2, 1.3, 0.95, 0.8, 0.72] as const;
export const TREE = {
  /** A curve's half width where it leaves an idea of that depth (em). */
  hw: [0.1, 0.072, 0.054, 0.045, 0.04, 0.036],
  press: 0.94,
  /** A curve stops this short of the word it reaches, and starts this far past the word it leaves: of the word's own size, and never less than this (em). */
  end: { own: 0.11, least: 0.16 },
  from: { own: 0.09, least: 0.14 },
  /** Past an idea's list before its curves part. */
  stem: 0.3,
  /** Between siblings up and down, words and curves alike: of their own size, and never less than this (em); and across. */
  gap: { own: 0.4, least: 0.34 },
  cx: 0.3,
  /** Between an idea and its list, and one leaf of it and the next (em). */
  list: 0.16,
  /** The stacking's columns (em). */
  col: 0.5,
  /** A curve is flattened to within this of the true one (em). */
  tol: 0.012,
  /** The centre's ideas grow to its right first: this many of them stand there before one goes left. */
  right: 3,
} as const;
export const treeRank = (level: number): number =>
  TREE_RANK[Math.min(TREE_RANK.length - 1, Math.max(0, level))] as number;
/** A fold's count is written smaller than a word. */
export const COUNT_SIZE = 0.8;

// ---------------------------------------------------------------------------------------------------- the colours
/** How light and how strong a map's colours are, L and C of each. */
export interface Tones {
  /** An idea's words by depth (1, 2, …; deeper ones as the last). */
  readonly word: readonly (readonly [l: number, c: number])[];
  /** A leaf's. */
  readonly leaf: readonly [l: number, c: number];
  readonly centre: readonly [l: number, c: number];
}
/** A colour a branch (WW-D9 a), in OKLCH so every hue is as light as every other. */
export const HUE = {
  /** The first branch's hue, degrees (a teal); the next go down the wheel. */
  start: 190,
  /** The share of an idea's range its ideas take, in the middle of it. */
  inner: 0.72,
  /** L, C of an idea's words by depth (1, 2, 3, deeper). */
  word: [
    [0.5, 0.17],
    [0.53, 0.15],
    [0.55, 0.135],
    [0.56, 0.12],
  ],
  /** A leaf's: a darker, quieter shade of its hue. */
  leaf: [0.4, 0.07],
  centre: [0.5, 0.17],
} as const;

// ------------------------------------------------------------------------------------------- its card in the hand
/** A map written on its card (card.ts). em of the hand, and the card's units (120 across, 168 down) where it says so. */
export const CARD = {
  /** Where the map may be written, card units: under the card's marks, clear of its sides and of its foot. */
  room: { x0: 8, y0: 30, x1: 112, y1: 160 },
  /** The centre's words stand with their middle here, and never with their foot past `foot`: what a fan of cards shows ends at 68. */
  centre: 52,
  foot: 66,
  /** An em at most, and the least a word is ever written at, card units: a map too big to be read whole is cut. */
  em: 4.6,
  least: 3.6,
  /** An idea wraps at this, em of its own size, or at the map's longest word up to the second: a word is not broken while a
   * card can hold it. */
  wrap: [5, 7],
  /** The centre stands this far down its columns: a card is tall, not wide. */
  stand: 0.25,
  /** The most ideas a card is tried with, and the most branches. */
  ideas: 72,
  branches: 24,
  /** The most letters of the centre's words and of an idea's: three lines, and two. */
  words: { centre: 36, idea: 25 },
  /** The thinnest stroke, card units. */
  stroke: 0.36,
  /** Deeper than the desk's, so every word reads 4.5:1 on the bloom however the card is lit (DESIGN.md §2.4, §5 "The floors"). */
  tones: {
    word: [
      [0.34, 0.17],
      [0.34, 0.15],
    ],
    leaf: [0.335, 0.07],
    centre: [0.34, 0.17],
  },
  /** A branch's curve, and its hue as it blooms on the paper (L, C). */
  line: [0.46, 0.17],
  bloom: [0.9, 0.11],
  /** In a map of one ink, how much of its pen's light is kept: the red pen's words read too. */
  pen: 0.68,
} as const;

// ------------------------------------------------------------------------------------------------------ the sheet
export const SHEET = {
  /** The paper's cut corner, world units. */
  radius: 2,
  /** The sheet's thickness off the desk — what its shadow is cast from. */
  thickness: 0.6,
  /** The paper's fibre: ± this on the albedo. */
  grain: 2 / 255,
  /** How far a HELD sheet rises and the scale it reads at — the desk's one physics. */
  lift: PHYSICS.lift,
  /** The contact shadow — the one physics's penumbra. */
  shadow: PHYSICS.shadow,
} as const;
export type SheetLaw = typeof SHEET;

/**
 * The caret the pass draws (the editor's own is invisible): as tall as the letters it stands among and no taller, em of
 * the idea above and below the line they stand on; its breadth, em, held between these two CSS px.
 */
export const CARET = { above: 0.7, below: 0.18, w: 0.034, px: [1.25, 2.25] } as const;

// ------------------------------------------------------------------------------------------------------- the view
/** How a map lies on its sheet (view.ts): world units a sheet unit, and world units of the sheet. */
export const VIEW = {
  /** A map's own size: a whole map is drawn smaller to fit its sheet, never larger than this. */
  own: 0.55,
  /** Opened, the ideas are read at this or larger: a map whose whole is smaller opens about its centre's word. */
  legible: 0.4,
  /** The furthest and the closest the hand takes it. */
  least: 0.04,
  most: 2.4,
  /** The sheet left clear round a whole map. */
  margin: 28,
  /** The sheet left clear round an idea brought onto it. */
  clear: 24,
  /** How fast a wheel with ⌘, or a pinch, brings it closer (the hand's own rate). */
  rate: 0.0105,
  /** How long a view takes to glide to another, ms: an idea's own glide. */
  glideMs: 240,
  /** At the sheet's edge what is carried slides the map: how deep the edge is and how fast it goes, CSS px (a second). */
  edge: { zone: 40, speed: 900 },
} as const;

// ---------------------------------------------------------------------------------------------------- the contour
/**
 * The contour round what is selected (contour.ts; sheet.wgsl draws it). em of the idea it goes round, and CSS px for
 * what stays the same at every zoom.
 */
export const CONTOUR = {
  /** Clear of the words (their box is a line tall already), of a keeper's ring past them, and of a branch. */
  words: { x: 0.46, y: 0.03 },
  ring: 0.22,
  line: 0.24,
  /** Up and down it stands this much further off where nothing is in the way, and this far short of a word that is. */
  room: { own: 0.34, short: 0.05 },
  /** Where no stroke joins two words, how broad what joins them is, of a branch: a neck from one to the next, and a lane down a list's margin. */
  neck: 2,
  lane: 1.15,
  /** The contour runs from an idea to the next across a gap of this at most, where no stroke joins them. */
  leap: 1.2,
  /** Two strokes part from one place when they start this near each other. */
  meet: 0.5,
  /**
   * Between two branches side by side whose words the contour goes round as one, it is filled: from where they are this
   * many of its breadths apart, this much of the way between them (its edge half way to each would be a quarter).
   */
  fill: { from: 2.2, of: 0.3 },
  /** The bead where what is carried would land, beside an idea, and the pen line drawn through it (its half width). */
  bead: 0.34,
  beadLine: 0.055,
  /** Its line's half width, and the least it stands off a word and a branch, CSS px. */
  hw: 0.95,
  least: { words: 4, line: 3 },
  /** The line's presence, the wash inside it, and the wash where it pools at the line; and, while an idea is written, how much of the line and of the wash. */
  alpha: 0.85,
  wash: 0.1,
  pool: 0.16,
  writing: [0.6, 0.3],
  /** Under the idea that leads several: the wash's own more. */
  lead: 0.14,
  /** How long it takes to reach an idea and to let one go, ms, and how much later it reaches one further off (ms a sheet unit, at most). */
  inMs: 240,
  outMs: 200,
  flow: 0.22,
  flowMost: 180,
} as const;
/** The box a person draws on the sheet to select: its pencil line and its corner, CSS px, and its wash. */
export const BOX = { hw: 0.6, radius: 6, wash: 0.07 } as const;

/** A box about the centre's word: its left, top, right and bottom. */
export interface Extent {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** How long the pen takes to draw a stroke `em` long, ms (the marks' line pace: the kit's). */
export function strokeMs(em: number): number {
  const pace = PEN_PACE.strokes?.line ?? { base: 90, perEm: 34, most: 520 };
  return Math.min(pace.most, pace.base + pace.perEm * em);
}

/**
 * How far the map's drawing reaches past its rect, world units: its shadow at full lift (cast along the lamp's capped
 * slope and blurred by its height), and no more: nothing of the map is drawn past its sheet.
 */
export function sheetReach(law: SheetLaw = SHEET): number {
  const h = law.thickness + law.lift.height;
  return law.shadow.slopeMax * h + 2.5 * (law.shadow.sigma + law.shadow.sigmaPerUnit * h);
}
