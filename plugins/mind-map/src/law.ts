// The MIND MAP's law as numbers — pure: no GPU, no DOM. A sheet of writing paper lying on the desk with a map of ideas
// written on it in the desk's HAND (the kit's `HAND`), the sheet as big as the map and no bigger (WW-D6: it grows under
// the pen and is trimmed when the pen is put down). Lengths are world units (CSS px at zoom 1) unless they say em: an em
// is the hand's size. "Sheet units" are the same lengths measured from the centre's word.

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
/** A lone first idea under the centre is written as the centre's second line, at this size. */
export const TREE_LONE = 1.9;
export const TREE = {
  /** A curve's half width where it leaves an idea of that depth (em). */
  hw: [0.1, 0.072, 0.054, 0.045, 0.04, 0.036],
  press: 0.94,
  /** A curve stops this short of the word it reaches (em), and starts this far past the word it leaves. */
  end: 0.16,
  from: 0.14,
  /** Past an idea's list before its curves part. */
  stem: 0.3,
  /** Between siblings, words and curves alike (em), and across. */
  gap: 0.3,
  cx: 0.3,
  /** The stacking's columns (em). */
  col: 0.5,
  /** A curve is flattened to within this of the true one (em). */
  tol: 0.012,
  /** The shape the ring of the centre's ideas is planned for (width over height). */
  target: 1.5,
} as const;
export const treeRank = (level: number): number =>
  TREE_RANK[Math.min(TREE_RANK.length - 1, Math.max(0, level))] as number;
/** A fold's count is written smaller than a word. */
export const COUNT_SIZE = 0.8;

// ---------------------------------------------------------------------------------------------------- the colours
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
  /** By night the same hues are lifted so they read on dark paper. */
  night: { lift: 0.24, chroma: 0.82 },
} as const;

// ------------------------------------------------------------------------------------------------------ the sheet
export const SHEET = {
  /** The margin the paper keeps round the map, and the least sheet (em). */
  margin: 1.5,
  minW: 7,
  minH: 4.5,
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
  /** The caret the pass draws (the editor's own is invisible): its width, em of the idea it stands in. */
  caret: 0.055,
  /** The brackets round the idea in hand (the desk's own mark, drawn in pencil on the sheet): em of the hand. */
  bracket: { pad: 0.22, arm: 0.34, hw: 0.03 },
  /** The slot a dragged idea would drop into: a thin pencil capsule, em. */
  slot: { hw: 0.03, pad: 0.12, h: 0.16 },
  /** The selection box drawn on the paper: its pencil line, world units. */
  box: { hw: 0.6 },
  /**
   * How far a sheet may be drawn past its written size, world units: while words are being written the paper grows under
   * the pen before its size lands with them (a new idea at the end of its curve), and a press there is still the map's.
   */
  overhang: 600,
} as const;
export type SheetLaw = typeof SHEET;

/** A box about the centre's word: its left, top, right and bottom. */
export interface Extent {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** A sheet's rect about the centre's word. */
export interface SheetRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/**
 * The sheet for a box of writing (WW-D6 a): the margin round it, never less than the least sheet, in WHOLE units — so
 * two desktops that lay a map a hair apart agree on its sheet.
 */
export function fitRect(box: Extent, law: SheetLaw = SHEET): SheetRect {
  const m = law.margin * EM;
  const w = Math.ceil(Math.max(box.x1 - box.x0 + 2 * m, law.minW * EM));
  const h = Math.ceil(Math.max(box.y1 - box.y0 + 2 * m, law.minH * EM));
  const cx = (box.x0 + box.x1) / 2;
  const cy = (box.y0 + box.y1) / 2;
  return { x: Math.round(cx - w / 2), y: Math.round(cy - h / 2), w, h };
}

/** How long the pen takes to draw a stroke `em` long, ms (the marks' line pace: the kit's). */
export function strokeMs(em: number): number {
  const pace = PEN_PACE.strokes?.line ?? { base: 90, perEm: 34, most: 520 };
  return Math.min(pace.most, pace.base + pace.perEm * em);
}

/**
 * How far the map's drawing reaches past its rect, world units: its shadow at full lift (cast along the lamp's capped
 * slope and blurred by its height), and the paper grown under the pen before its size lands.
 */
export function sheetReach(law: SheetLaw = SHEET): number {
  const h = law.thickness + law.lift.height;
  const shadow = law.shadow.slopeMax * h + 2.5 * (law.shadow.sigma + law.shadow.sigmaPerUnit * h);
  return shadow + law.overhang;
}
