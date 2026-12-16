import { describe, expect, it } from "vitest";
import { CARD_H, CARD_W } from "../src/frame/cards/cards-model";
import { pipAt } from "../src/frame/cards/face/mark-row";
import { heldCentre } from "../src/frame/cards/inspect/held-fit";
import { type CalloutSize, layInspect } from "../src/frame/cards/inspect/inspect-layout";
import {
  cardEdge,
  type HeldPose,
  leadersOf,
  leadersSeen,
  makerLine,
  markUnder,
  RING,
  seenAt,
} from "../src/frame/cards/inspect/leaders";
import { NO_TURN, type Point, SPIN, TURN, type Turn } from "../src/frame/cards/lamp/turn";

// THE INSPECT'S LINES (CF-D4 (a); DESIGN.md §8 "Picking one up"): a ring round each pip and a line to its callout, laid
// from the card's own pose. What the stylesheet does to the card, `seenAt` does to a point of it; a ring lies on the
// card round its pip at every turn; no two lines cross, and none passes through another mark's ring; and while the back
// is up the marks' lines are not seen.

const WIN = { width: 1180, height: 780 } as const;
const FLAT: HeldPose = { middle: { x: 590, y: 398 }, scale: 2.4, turn: NO_TURN };
const turned = (x: number, y: number, pose: HeldPose = FLAT): HeldPose => ({
  ...pose,
  turn: { x, y },
});

/** `scale(s) perspective(1000px) rotateY(y) rotateX(x)` about the middle, as the stylesheet composes it. */
function asCss(point: Point, { middle, scale, turn }: HeldPose): Point {
  const x = point.x - CARD_W / 2;
  const y = point.y - CARD_H / 2;
  const y1 = y * Math.cos(turn.x);
  const z1 = y * Math.sin(turn.x);
  const x2 = x * Math.cos(turn.y) + z1 * Math.sin(turn.y);
  const z2 = -x * Math.sin(turn.y) + z1 * Math.cos(turn.y);
  const w = 1 - z2 / 1000;
  return { x: middle.x + (x2 / w) * scale, y: middle.y + (y1 / w) * scale };
}

/** A path's points: every command sampled finely. */
function sampled(d: string): Point[] {
  const out: Point[] = [];
  let from: Point = { x: 0, y: 0 };
  for (const [, command = "", rest = ""] of d.matchAll(/([MLQC])([^MLQC]*)/gu)) {
    const n = rest.trim().split(/\s+/u).map(Number);
    const p: Point[] = [];
    for (let i = 0; i < n.length; i += 2)
      p.push({ x: n[i] ?? Number.NaN, y: n[i + 1] ?? Number.NaN });
    if (command === "M" || command === "L") {
      from = p[0] ?? from;
      out.push(from);
      continue;
    }
    const a = from;
    // a quadratic as the cubic it is
    const [b, c, e] =
      command === "C"
        ? (p as [Point, Point, Point])
        : (() => {
            const [q, end] = p as [Point, Point];
            const toward = (o: Point): Point => ({
              x: o.x + (2 / 3) * (q.x - o.x),
              y: o.y + (2 / 3) * (q.y - o.y),
            });
            return [toward(a), toward(end), end] as const;
          })();
    for (let i = 1; i <= 40; i += 1) {
      const t = i / 40;
      const u = 1 - t;
      const at = (k: "x" | "y"): number =>
        u ** 3 * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t ** 3 * e[k];
      out.push({ x: at("x"), y: at("y") });
    }
    from = e;
  }
  return out;
}

function crosses(a: readonly Point[], b: readonly Point[]): boolean {
  const side = (p: Point, q: Point, r: Point): number =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  for (let i = 1; i < a.length; i += 1) {
    const [p, q] = [a[i - 1] as Point, a[i] as Point];
    for (let j = 1; j < b.length; j += 1) {
      const [r, s] = [b[j - 1] as Point, b[j] as Point];
      if (side(p, q, r) * side(p, q, s) < -1e-9 && side(r, s, p) * side(r, s, q) < -1e-9)
        return true;
    }
  }
  return false;
}

/** A ring's transform, as its six numbers. */
const matrixOf = (ring: string): readonly number[] =>
  /matrix\(([^)]*)\)/u.exec(ring)?.[1]?.split(" ").map(Number) ?? [];

/** How far a point stands from a ring's middle, in rings: under 1 it is inside it as it lies on the card. */
function inRings(point: Point, ring: string): number {
  const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = matrixOf(ring);
  const [x, y] = [point.x - e, point.y - f];
  const size = a * d - b * c;
  return Math.hypot((d * x - c * y) / size, (a * y - b * x) / size) / RING;
}

const READING: CalloutSize = { height: 188, picture: 148 };
const BARE: CalloutSize = { height: 40, picture: 0 };

/** The turns a face toward you can stand at: the pointer's whole reach, and a drag's over it. */
const TURNS: readonly Turn[] = [-1, -0.6, -0.3, 0, 0.3, 0.6, 1].flatMap((x) =>
  [-1.3, -0.9, -0.42, 0, 0.42, 0.9, 1.3].map((y) => ({ x, y })),
);

describe("where a point of the card is seen", () => {
  it("is the point itself at reading size on a card held flat, its float with it", () => {
    const pip = pipAt(0, 1);
    expect(seenAt(pip, FLAT)).toEqual({ x: 590 - (60 - 14.5) * 2.4, y: 398 - (84 - 14.5) * 2.4 });
    const risen = seenAt(pip, { ...FLAT, middle: { x: 590, y: 393.5 } });
    expect(risen.y).toBeCloseTo(seenAt(pip, FLAT).y - 4.5, 10);
  });

  it("is where the stylesheet's turn puts it, at the turn's reach, spun, and with the back up", () => {
    for (const turn of [
      { x: TURN.reach.x, y: TURN.reach.y },
      { x: -TURN.reach.x, y: TURN.reach.y },
      { x: SPIN.tip + TURN.reach.x, y: 1.2 },
      { x: 0.1, y: Math.PI - 0.3 },
      { x: -0.2, y: 9.1 },
    ])
      for (const point of [pipAt(0, 4), pipAt(3, 4), { x: 0, y: 168 }, { x: 120, y: 84 }]) {
        const pose = { ...FLAT, turn };
        const seen = seenAt(point, pose);
        const css = asCss(point, pose);
        expect(seen.x).toBeCloseTo(css.x, 8);
        expect(seen.y).toBeCloseTo(css.y, 8);
      }
  });
});

describe("a ring lies on the card round its pip", () => {
  it("is centred on its pip and clears it by three px all round, however the card is turned", () => {
    const ends = layInspect(WIN, [READING, READING, READING, READING]).ends;
    for (const turn of TURNS) {
      const pose = { ...FLAT, turn };
      for (const [i, leader] of leadersOf(ends, pose).entries()) {
        const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = matrixOf(leader.ring);
        const pip = pipAt(i, ends.length);
        for (let q = 0; q < 12; q += 1) {
          const angle = (q * Math.PI) / 6;
          const on = { x: Math.cos(angle) * RING, y: Math.sin(angle) * RING };
          const drawn = { x: a * on.x + c * on.y + e, y: b * on.x + d * on.y + f };
          const lies = seenAt({ x: pip.x + on.x, y: pip.y + on.y }, pose);
          // within a px of where the card itself would carry it
          expect(Math.hypot(drawn.x - lies.x, drawn.y - lies.y)).toBeLessThan(1);
        }
      }
    }
    expect(RING * 2.4).toBeCloseTo(7.5 * 2.4 + 3, 10);
  });
});

describe("the lines from the marks to their callouts", () => {
  const stacks: ReadonlyArray<{ win: { width: number; height: number }; sizes: CalloutSize[] }> = [
    { win: WIN, sizes: [READING] },
    { win: WIN, sizes: [READING, { height: 130, picture: 90 }] },
    { win: WIN, sizes: [READING, READING, READING] },
    { win: WIN, sizes: [READING, READING, READING, READING] },
    { win: { width: 1440, height: 900 }, sizes: [READING, READING, READING, READING] },
    { win: { width: 1000, height: 780 }, sizes: [READING, READING] },
    { win: { width: 860, height: 700 }, sizes: [BARE, BARE, BARE, BARE] },
    { win: { width: 1180, height: 520 }, sizes: [BARE, BARE, BARE] },
  ];
  const poseIn = (win: { width: number; height: number }, sizes: CalloutSize[], turn: Turn) => {
    const { card, ends } = layInspect(win, sizes);
    return { pose: { middle: card.middle, scale: card.scale, turn }, ends };
  };

  it("each leaves its own ring and ends at its own callout", () => {
    for (const { win, sizes } of stacks) {
      const { pose, ends } = poseIn(win, sizes, { x: 0.3, y: -0.42 });
      leadersOf(ends, pose).forEach((leader, i) => {
        const points = sampled(leader.line);
        const start = points[0] as Point;
        const end = points.at(-1) as Point;
        const pip = pipAt(i, ends.length);
        const leaves = i === 0 ? { x: pip.x - RING, y: pip.y } : { x: pip.x, y: pip.y - RING };
        const from = seenAt(leaves, pose);
        expect(Math.hypot(start.x - from.x, start.y - from.y)).toBeLessThan(0.1);
        expect(Math.hypot(end.x - (ends[i]?.x ?? 0), end.y - (ends[i]?.y ?? 0))).toBeLessThan(0.1);
      });
    }
  });

  it("no two cross, at any turn a face can stand at, with one to four marks, in any window that holds them", () => {
    for (const { win, sizes } of stacks)
      for (const turn of TURNS) {
        const { pose, ends } = poseIn(win, sizes, turn);
        if (leadersSeen(ends, pose) === 0) continue;
        const lines = leadersOf(ends, pose).map((leader) => sampled(leader.line));
        for (let i = 0; i < lines.length; i += 1)
          for (let j = i + 1; j < lines.length; j += 1)
            expect(
              crosses(lines[i] ?? [], lines[j] ?? []),
              `${win.width}×${win.height}, ${sizes.length} marks, ${i} and ${j} at ${turn.x}, ${turn.y}`,
            ).toBe(false);
      }
  });

  it("none passes through another mark's ring, as the pointer turns the card", () => {
    for (const { win, sizes } of stacks)
      for (const turn of TURNS) {
        if (Math.abs(turn.x) > TURN.reach.x || Math.abs(turn.y) > TURN.reach.y) continue;
        const { pose, ends } = poseIn(win, sizes, turn);
        const leaders = leadersOf(ends, pose);
        leaders.forEach((leader, i) => {
          leaders.forEach((other, j) => {
            if (j === i) return;
            const nearest = Math.min(...sampled(leader.line).map((p) => inRings(p, other.ring)));
            expect(
              nearest,
              `${win.width}×${win.height}, line ${i} of ${sizes.length} by ring ${j} at ${turn.x}, ${turn.y}`,
            ).toBeGreaterThan(1);
          });
        });
      }
  });

  it("lays none for a card with no marks to tell", () => {
    expect(leadersOf([], FLAT)).toEqual([]);
  });
});

describe("how far the lines are seen", () => {
  const ends = [{ x: 386, y: 194.5 }];
  const seen = (x: number, y: number): number => leadersSeen(ends, turned(x, y));

  it("whole at the turn's reach, gone before the card is edge on and while its back is up, and back with its face", () => {
    for (const x of [-TURN.reach.x, 0, TURN.reach.x])
      for (const y of [-TURN.reach.y, 0, TURN.reach.y]) expect(seen(x, y)).toBe(1);
    expect(seen(0, Math.PI / 2 - 0.05)).toBe(0);
    for (const y of [Math.PI / 2, 2, Math.PI, 4]) expect(seen(0.1, y)).toBe(0);
    expect(seen(0, 2 * Math.PI)).toBe(1);
    const half = seen(0, 1.3);
    expect(half).toBeGreaterThan(0);
    expect(half).toBeLessThan(1);
  });

  it("whole at the turn's reach in a narrow window too, where the card stands nearest the callouts", () => {
    const { card, ends: near } = layInspect({ width: 860, height: 700 }, [BARE, BARE]);
    for (const x of [-TURN.reach.x, TURN.reach.x])
      for (const y of [-TURN.reach.y, TURN.reach.y])
        expect(leadersSeen(near, { middle: card.middle, scale: card.scale, turn: { x, y } })).toBe(
          1,
        );
  });

  it("not at all where a card tipped far over in the hand swings its marks across the callouts", () => {
    const { card, ends: near } = layInspect({ width: 860, height: 700 }, [BARE, BARE]);
    const pose = { middle: card.middle, scale: card.scale, turn: { x: -1, y: -0.9 } };
    expect(seenAt(pipAt(0, 2), pose).x).toBeLessThan(near[0]?.x ?? 0);
    expect(leadersSeen(near, pose)).toBe(0);
  });
});

describe("the maker's line", () => {
  const word = { x: 786, y: 398 };
  it("leaves the card's right side, level with its middle", () => {
    const { from, line } = makerLine(word, FLAT);
    expect(from).toEqual({ x: 590 + 144, y: 398 });
    const points = sampled(line);
    expect(points[0]).toEqual(from);
    expect(points.at(-1)).toEqual(word);
  });

  it("leaves whichever side stands on the right, so it holds on while the back comes by", () => {
    for (const y of [0.4, 1.5, 2, Math.PI, 5]) {
      const { from } = makerLine(word, turned(0, y));
      expect(from.x).toBeGreaterThanOrEqual(590);
    }
    expect(makerLine(word, turned(0, Math.PI)).from.x).toBeCloseTo(734, 8);
  });
});

describe("the card's edge, where a line changes its ink", () => {
  it("is its four corners as they are seen", () => {
    expect(cardEdge(FLAT)).toBe("M446.0 196.4L734.0 196.4L734.0 599.6L446.0 599.6Z");
  });
});

describe("the mark the pointer is on", () => {
  it("is the pip under it, where the card's turn has carried it, and none elsewhere or with the back up", () => {
    const pose = turned(0.3, 0.42);
    for (const i of [0, 1, 2]) expect(markUnder(seenAt(pipAt(i, 3), pose), 3, pose)).toBe(i);
    expect(markUnder(seenAt(pipAt(2, 3), pose), 2, pose)).toBe(-1);
    expect(markUnder(pose.middle, 3, pose)).toBe(-1);
    const over = turned(0, Math.PI);
    expect(markUnder(seenAt(pipAt(0, 3), over), 3, over)).toBe(-1);
  });
});

describe("the pose is the held card's", () => {
  it("stands where the layout puts the card: the window's middle, in its reading fit", () => {
    const { card } = layInspect(WIN, [READING]);
    const centre = heldCentre(WIN);
    expect(card.middle).toEqual({ x: centre.x + CARD_W / 2, y: centre.y + CARD_H / 2 });
    expect(card.scale).toBe(2.4);
  });
});
