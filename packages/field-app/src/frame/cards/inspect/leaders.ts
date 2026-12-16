import { CARD_H, CARD_W } from "../cards-model";
import { PIPS, pipAt } from "../face/mark-row";
import { frameOf, normalOf, type Point, TURN, type Turn } from "../lamp/turn";
import { HELD_SCALE } from "./held-fit";

/**
 * THE LINES (CF-D4 (a), 2026-12-16; DESIGN.md §8 "Picking one up"): each runs from a ring round its pip to its callout,
 * and one from the card's side to its maker's word. A pip is where the card's live turn, float and scale put it, so its
 * ring and its line are laid again in the same frame as the card. Window px. PURE.
 */

const at = (x: number, y: number): string => `${x.toFixed(1)} ${y.toFixed(1)}`;

/** How a card picked up stands in a frame. */
export interface HeldPose {
  /** its middle in the window, its float in it */
  readonly middle: Point;
  readonly scale: number;
  /** its whole turn: toward the pointer, and the spin */
  readonly turn: Turn;
}

/** A ring stands this far outside its pip, window px at reading size. */
const RING_CLEAR = 3;
/** A ring's radius, in the card's own units. */
export const RING = PIPS.size / 2 + RING_CLEAR / HELD_SCALE;

/** Where a point of the card, in its own units from its top left, is seen in the window: the turn about its middle, seen
 * from 1000 as the stylesheet's perspective sees it. */
export function seenAt(point: Point, { middle, scale, turn }: HeldPose): Point {
  const [rightX = 1, rightY = 0, rightZ = 0, downX = 0, downY = 1, downZ = 0] = frameOf(turn);
  const x = point.x - CARD_W / 2;
  const y = point.y - CARD_H / 2;
  const near = (TURN.eye / (TURN.eye - (rightZ * x + downZ * y))) * scale;
  return {
    x: middle.x + (rightX * x + downX * y) * near,
    y: middle.y + (rightY * x + downY * y) * near,
  };
}

/** The card's edge as it is seen, as a path's `d`: its four corners, square. */
export function cardEdge(pose: HeldPose): string {
  const corners = [
    { x: 0, y: 0 },
    { x: CARD_W, y: 0 },
    { x: CARD_W, y: CARD_H },
    { x: 0, y: CARD_H },
  ].map((corner) => seenAt(corner, pose));
  return `M${corners.map((corner) => at(corner.x, corner.y)).join("L")}Z`;
}

/** Rising from `gone` to `whole`, 0…1, softly at both ends. */
function between(
  value: number,
  { gone, whole }: { readonly gone: number; readonly whole: number },
) {
  const p = Math.max(0, Math.min(1, (value - gone) / (whole - gone)));
  return p * p * (3 - 2 * p);
}

/** How squarely the face looks at you as its lines fade: whole at the turn's reach, gone before it stands edge on. */
const FACING = { gone: 0.12, whole: 0.4 } as const;
/** …and the room, px, between the callouts' ends and the first ring: a card tipped far over in the hand swings its row
 * across the callouts, where no line can run. */
const ROOM = { gone: 6, whole: 24 } as const;

const faceSeen = (turn: Turn): number => between(normalOf(turn)[2], FACING);

/** The first ring's left, where the first line leaves it. */
const firstLeaves = (pose: HeldPose): Point => {
  const first = pipAt(0, 1);
  return seenAt({ x: first.x - RING, y: first.y }, pose);
};

/** How far the lines are seen, 0…1: whole while the face is toward you, none while the back is up. */
export function leadersSeen(ends: readonly Point[], pose: HeldPose): number {
  const end = ends[0];
  if (end === undefined) return 0;
  return faceSeen(pose.turn) * between(firstLeaves(pose).x - end.x, ROOM);
}

/** Every line but the first rises over the marks before it: this far over their rings, and this far apart. */
const OVER = { rise: 22, step: 12 } as const;

export interface Leader {
  /** the line, as a path's `d` */
  readonly line: string;
  /** its ring, as the transform that lays a circle of `RING` about the origin on the card round its pip */
  readonly ring: string;
}

/** The plane of the card at a point, as a circle drawn about it lies there. */
function ringAt(middle: Point, pose: HeldPose): string {
  const left = seenAt({ x: middle.x - RING, y: middle.y }, pose);
  const right = seenAt({ x: middle.x + RING, y: middle.y }, pose);
  const top = seenAt({ x: middle.x, y: middle.y - RING }, pose);
  const foot = seenAt({ x: middle.x, y: middle.y + RING }, pose);
  const c = seenAt(middle, pose);
  const unit = (from: number, to: number): string => ((to - from) / (2 * RING)).toFixed(4);
  const across = `${unit(left.x, right.x)} ${unit(left.y, right.y)}`;
  const down = `${unit(top.x, foot.x)} ${unit(top.y, foot.y)}`;
  return `matrix(${across} ${down} ${at(c.x, c.y)})`;
}

/**
 * The lines of a card's marks, one for each end (its callout's), in the order of its faces.
 *
 * The marks stand in a row and the last one's callout is the highest. So the first mark's line leaves its ring on the
 * left and turns down to its callout, and each after it rises from its ring's top, passes over the marks before it and
 * comes down to the left of their lines: each lies wholly outside the one before, and no two cross.
 */
export function leadersOf(ends: readonly Point[], pose: HeldPose): readonly Leader[] {
  const pips = ends.map((_, i) => pipAt(i, ends.length));
  const tops = pips.map((pip) => seenAt({ x: pip.x, y: pip.y - RING }, pose));
  const first = pips[0];
  if (first === undefined) return [];
  const start = firstLeaves(pose);
  const row = Math.min(...tops.map((top) => top.y));
  return ends.map((end, i) => {
    const pip = pips[i] ?? first;
    const ring = ringAt(pip, pose);
    // where it comes down to its callout: between the callouts and the first ring, each left of the one before
    const lane = end.x + ((start.x - end.x) * (ends.length - i)) / (ends.length + 1);
    if (i === 0) return { ring, line: `M${at(start.x, start.y)}${step(start.y, lane, end)}` };
    const top = tops[i] ?? start;
    const over = Math.min(row - OVER.rise - OVER.step * (i - 1), end.y);
    // over the marks before it and past the first ring before it comes down at all
    const crest = Math.min((top.x + lane) / 2, start.x);
    const bend = Math.min(top.x - crest, bendOver(top, over, tops[i - 1] ?? start));
    const rise = `M${at(top.x, top.y)}Q${at(top.x, over)} ${at(top.x - bend, over)}L${at(crest, over)}`;
    return { ring, line: `${rise}${step(over, lane, end)}` };
  });
}

/** How wide a line may bend as it rises from its ring to `over`: no wider than leaves it over the line of the mark
 * before it by the time it stands above that mark, however a tipped card crowds and slopes its row. */
function bendOver(top: Point, over: number, before: Point): number {
  const rise = top.y - over;
  const spare = OVER.step * 0.7;
  if (rise <= spare) return Number.POSITIVE_INFINITY;
  return Math.max(0, top.x - before.x) / (1 - Math.sqrt(spare / rise)) ** 2;
}

/** On from a height to a line's end, crossing to its height at a lane: one soft step. */
const step = (from: number, lane: number, end: Point): string =>
  `C${at(lane, from)} ${at(lane, end.y)} ${at(end.x, end.y)}`;

/** The line from the card's side to its maker's word: from whichever side is on the right as it turns. */
export function makerLine(
  end: Point,
  pose: HeldPose,
): { readonly line: string; readonly from: Point } {
  const a = seenAt({ x: 0, y: CARD_H / 2 }, pose);
  const b = seenAt({ x: CARD_W, y: CARD_H / 2 }, pose);
  const from = a.x > b.x ? a : b;
  return { from, line: `M${at(from.x, from.y)}${step(from.y, (from.x + end.x) / 2, end)}` };
}

/** The mark the pointer is on, or −1: within its ring and a little more, while its face is toward you. */
export function markUnder(pointer: Point, count: number, pose: HeldPose): number {
  if (faceSeen(pose.turn) === 0) return -1;
  const reach = (RING + 2) * pose.scale;
  let nearest = -1;
  let least = reach;
  for (let i = 0; i < count; i += 1) {
    const pip = seenAt(pipAt(i, count), pose);
    const far = Math.hypot(pointer.x - pip.x, pointer.y - pip.y);
    if (far > least) continue;
    least = far;
    nearest = i;
  }
  return nearest;
}
