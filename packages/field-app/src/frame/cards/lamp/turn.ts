import { PRESS } from "../press/press-numbers";

/**
 * THE TURN (DESIGN.md §8 "Picking one up"; §6 "The hand", the turn, and "The inspect"; §5 "The lamp, live"; item 596,
 * 2026-11-19): a card picked up turns toward the pointer, as a card turns in your fingers, and the lamp lights it as it
 * turns. This module is the turn's pure half: its numbers, where the pointer asks the card to turn, the spring that takes
 * it there, the card's frame once it is turned, and how brightly the lamp lights a card turned so; and since CF
 * (2026-12-16) how the card floats, and the spin a drag gives it. No DOM and no clock of its own: the suite pins the
 * numbers. Lengths are a card's design units; directions are x right, y down, z toward you (the press's).
 */

export const TURN = {
  /** how far it turns, radians: about its level with the pointer at the window's top or foot, about its upright with
   * the pointer at the window's sides */
  reach: { x: 0.3, y: 0.42 },
  /** the spring it turns on: no curve of the table's, since it follows a hand */
  spring: { stiffness: 300, damping: 27 },
  /** the spring sleeps under these: radians, and radians a second */
  rest: { angle: 0.0004, speed: 0.004 },
  /** one frame moves the spring by at most this long, seconds, in steps no longer than the second */
  step: { most: 1 / 30, fine: 1 / 240 },
  /** seen from here, in the card's own units: the turn's perspective and the lamp's eye are one */
  eye: 1000,
} as const;

/** A plain terminal's cursor (DESIGN.md §8 "A card"): on for this long and off for as long, seconds. */
const BLINK = 0.53;

/** Whether the cursor of a card up for this many seconds is on. PURE. */
export const cursorAt = (seconds: number): boolean => seconds % (BLINK * 2) < BLINK;

/** A turn, radians: `x` about the card's level (positive, its top edge goes from you, so it faces up), `y` about its
 * upright (positive, its right edge goes from you, so it faces right). CSS's `rotateY(y) rotateX(x)`. */
export interface Turn {
  readonly x: number;
  readonly y: number;
}

export const NO_TURN: Turn = { x: 0, y: 0 };

export interface Point {
  readonly x: number;
  readonly y: number;
}

const clamp = (n: number, low: number, high: number): number => Math.max(low, Math.min(high, n));

/** Where the pointer asks a held card to turn: toward it, by how far it stands from the card's middle across half the
 * window, whole at the window's edge. No pointer, no turn. PURE. */
export function turnToward(pointer: Point | null, middle: Point, half: Point): Turn {
  if (pointer === null || half.x <= 0 || half.y <= 0) return NO_TURN;
  const across = clamp((pointer.x - middle.x) / half.x, -1, 1);
  const down = clamp((pointer.y - middle.y) / half.y, -1, 1);
  // +0 where the pointer is on the middle, never the −0 a negated zero would be
  return { x: -down * TURN.reach.x + 0, y: across * TURN.reach.y + 0 };
}

/** The turn on its spring: where it stands, and how fast it moves (radians a second). */
export interface TurnSpring {
  readonly at: Turn;
  readonly speed: Turn;
}

export const TURN_STILL: TurnSpring = { at: NO_TURN, speed: NO_TURN };

/** The spring `dt` seconds on, toward `to`: stepped finely, and never more than a thirtieth of a second at once, so a
 * frame that came late cannot throw the card. PURE. */
export function stepTurn(
  spring: TurnSpring,
  to: Turn,
  dt: number,
  { stiffness, damping }: { readonly stiffness: number; readonly damping: number } = TURN.spring,
): TurnSpring {
  const span = clamp(dt, 0, TURN.step.most);
  if (span === 0) return spring;
  const steps = Math.max(1, Math.ceil(span / TURN.step.fine));
  const h = span / steps;
  let { x, y } = spring.at;
  let vx = spring.speed.x;
  let vy = spring.speed.y;
  for (let i = 0; i < steps; i += 1) {
    vx += (stiffness * (to.x - x) - damping * vx) * h;
    vy += (stiffness * (to.y - y) - damping * vy) * h;
    x += vx * h;
    y += vy * h;
  }
  return { at: { x, y }, speed: { x: vx, y: vy } };
}

/** True once the spring stands at `to` and is still: the frames can stop. PURE. */
export function turnAtRest(spring: TurnSpring, to: Turn): boolean {
  const { angle, speed } = TURN.rest;
  return (
    Math.abs(spring.at.x - to.x) < angle &&
    Math.abs(spring.at.y - to.y) < angle &&
    Math.abs(spring.speed.x) < speed &&
    Math.abs(spring.speed.y) < speed
  );
}

/**
 * THE FLOAT (CF-D5 (a), 2026-12-16; DESIGN.md §6 "The inspect"): up, a card rises and falls on a slow sine, and with no
 * pointer in the window it sways a little about its upright.
 */
export const FLOAT = {
  /** px up and down, and the seconds one rise and fall takes */
  rise: 4.5,
  every: 3.6,
  /** radians to each side, and the seconds one sway takes */
  sway: 0.05,
  swayEvery: 6.4,
} as const;

/** How far the float carries a card up for `seconds`, window px down (so it rises first). PURE. */
export const floatAt = (seconds: number): number =>
  -FLOAT.rise * Math.sin((seconds * 2 * Math.PI) / FLOAT.every);

/** Where the sway asks a card up for `seconds` to turn. PURE. */
export const swayAt = (seconds: number): Turn => ({
  x: 0,
  y: FLOAT.sway * Math.sin((seconds * 2 * Math.PI) / FLOAT.swayEvery),
});

/**
 * THE SPIN (CF-D5 (a), 2026-12-16; DESIGN.md §6 "The inspect", §8 "Picking one up"): a drag spins a card picked up, as
 * far round as you like about its upright and a little about its level. Let go, it runs on and slows, and then a soft
 * spring brings it face up by the nearest way. It is added to the turn toward the pointer.
 */
export const SPIN = {
  /** what a px of the drag turns it, radians: down or up about its level, across about its upright */
  drag: { x: 0.0075, y: 0.0105 },
  /** how far a drag can tip it about its level */
  tip: 0.7,
  /** the fastest it runs on, radians a second */
  fastest: { x: 6, y: 14 },
  /** a drag that stood still this long before it was let go throws nothing, seconds */
  still: 0.08,
  /** what its run-on loses a second (e to the minus this) */
  decay: 3.2,
  /** slower than this about both, it stops running on and comes home */
  slow: 0.6,
  /** the spring that brings it face up */
  spring: { stiffness: 60, damping: 13 },
} as const;

/** A spin: its turn and its speed, and whether it is still running on or on its way face up. */
export interface Spin extends TurnSpring {
  readonly runs: boolean;
}

export const NO_SPIN: Spin = { ...TURN_STILL, runs: false };

const WHOLE_TURN = 2 * Math.PI;
/** Face up, by the nearest way round. */
const faceUp = (at: Turn): Turn => ({ x: 0, y: Math.round(at.y / WHOLE_TURN) * WHOLE_TURN });

/** Taken in the hand: it stops where it is. PURE. */
export const holdSpin = (spin: Spin): Spin => ({ at: spin.at, speed: NO_TURN, runs: false });

/** A drag's move of `across` and `down` px that took `dt` seconds. PURE. */
export function dragSpin(spin: Spin, across: number, down: number, dt: number): Spin {
  const { drag, tip, fastest } = SPIN;
  const at = {
    x: clamp(spin.at.x - down * drag.x, -tip, tip),
    y: spin.at.y + across * drag.y,
  };
  // two moves in one frame say no speed of their own: never less than an eighth of a frame's time between them
  const span = Math.max(dt, 0.008);
  const speed = {
    x: clamp((at.x - spin.at.x) / span, -fastest.x, fastest.x),
    y: clamp((at.y - spin.at.y) / span, -fastest.y, fastest.y),
  };
  return { at, speed, runs: false };
}

/** Let go, `still` seconds after its last move: it runs on as fast as it was going, or, held still, comes home. PURE. */
export const letGoSpin = (spin: Spin, still: number): Spin =>
  still > SPIN.still ? holdSpin(spin) : { ...spin, runs: true };

/** A spin let go, `dt` seconds on: running on and slowing, then face up on its spring, where its whole turns are
 * forgotten. PURE. */
export function stepSpin(spin: Spin, dt: number): Spin {
  const { tip, decay, slow, spring } = SPIN;
  const { at, speed } = spin;
  if (spin.runs && (Math.abs(speed.x) > slow || Math.abs(speed.y) > slow)) {
    const span = clamp(dt, 0, TURN.step.most);
    const left = Math.exp(-decay * span);
    return {
      at: { x: clamp(at.x + speed.x * span, -tip, tip), y: at.y + speed.y * span },
      speed: { x: speed.x * left, y: speed.y * left },
      runs: true,
    };
  }
  return settled(stepTurn(spin, faceUp(at), dt, spring));
}

/** A spin put back with its card: face up by the nearest way on the turn's own spring, so it is home with it. PURE. */
export const homeSpin = (spin: Spin, dt: number): Spin =>
  settled(stepTurn(spin, faceUp(spin.at), dt));

const settled = (spring: TurnSpring): Spin =>
  turnAtRest(spring, faceUp(spring.at)) ? NO_SPIN : { ...spring, runs: false };

/** A card's whole turn: toward the pointer, and the spin over it. PURE. */
export const turnWith = (turn: Turn, spin: Turn): Turn => ({
  x: turn.x + spin.x,
  y: turn.y + spin.y,
});

/** A direction: x right, y down, z toward you. */
export type Vec3 = readonly [number, number, number];

/**
 * A side's frame once the card is turned: the turn, then the side about the card's own upright by `about` radians (the
 * face stands at 0, the back half a turn round). Nine numbers, column by column as WebGL reads a `mat3`: where the side's
 * right, its down and its normal point. PURE.
 */
export function frameOf(turn: Turn, about = 0): readonly number[] {
  const cx = Math.cos(turn.x);
  const sx = Math.sin(turn.x);
  const cy = Math.cos(turn.y);
  const sy = Math.sin(turn.y);
  const ca = Math.cos(about);
  const sa = Math.sin(about);
  // Ry(turn.y) · Rx(turn.x) · Ry(about), each as CSS turns: Ry = [c 0 s; 0 1 0; −s 0 c], Rx = [1 0 0; 0 c −s; 0 s c]
  const right: Vec3 = [cy * ca - sy * cx * sa, sx * sa, -sy * ca - cy * cx * sa];
  const down: Vec3 = [sy * sx, cx, cy * sx];
  const normal: Vec3 = [cy * sa + sy * cx * ca, -sx * ca, -sy * sa + cy * cx * ca];
  return [...right, ...down, ...normal];
}

/** The way a side faces once the card is turned (`frameOf`'s third column). PURE. */
export function normalOf(turn: Turn, about = 0): Vec3 {
  const frame = frameOf(turn, about);
  return [frame[6] ?? 0, frame[7] ?? 0, frame[8] ?? 1];
}

const LAMP_LENGTH = Math.hypot(...PRESS.lamp);
const LAMP: Vec3 = [
  PRESS.lamp[0] / LAMP_LENGTH,
  PRESS.lamp[1] / LAMP_LENGTH,
  PRESS.lamp[2] / LAMP_LENGTH,
];

/**
 * How brightly the lamp lights a flat card facing `normal`: the press's own diffuse (`light-glsl.ts`, `lampDiffuse`),
 * so a card at rest reads 1, the print's light; turned from the lamp it falls to the room's ambient; turned to it, it
 * brightens softly and never past 1 + `PRESS.diffuse.over`. PURE.
 */
export function lampOn(normal: Vec3, night: boolean): number {
  const ambient = night ? PRESS.ambient.night : PRESS.ambient.day;
  const { low, knee, over } = PRESS.diffuse;
  const facing = Math.max(0, normal[0] * LAMP[0] + normal[1] * LAMP[1] + normal[2] * LAMP[2]);
  const lit = ambient + ((1 - ambient) / Math.max(LAMP[2], low)) * facing;
  return lit <= 1 ? lit : 1 + (1 - Math.exp(-(lit - 1) * knee)) * over;
}

/** The most the lamp ever lights a flat card: one that faces it. PURE. */
export const lampMost = (night: boolean): number => lampOn(LAMP, night);
