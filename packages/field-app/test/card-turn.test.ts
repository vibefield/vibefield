import { describe, expect, it } from "vitest";
import {
  cursorAt,
  dragSpin,
  FLOAT,
  floatAt,
  frameOf,
  holdSpin,
  homeSpin,
  lampMost,
  lampOn,
  letGoSpin,
  NO_SPIN,
  NO_TURN,
  normalOf,
  SPIN,
  type Spin,
  stepSpin,
  stepTurn,
  swayAt,
  TURN,
  TURN_STILL,
  type Turn,
  type TurnSpring,
  turnAtRest,
  turnToward,
} from "../src/frame/cards/lamp/turn";
import { PRESS } from "../src/frame/cards/press/press-numbers";

// THE TURN (DESIGN.md §8 "Picking one up"; §6 "The hand", the turn; §5 "The lamp, live"; item 596): a card picked up
// turns toward the pointer on a spring, and the lamp lights it as it turns. The pure half: its numbers are the doc's,
// the pointer asks the card to face it, the spring arrives and never throws the card, the card's frame is CSS's
// `rotateY(y) rotateX(x)`, and the lamp's light on a flat card is the press's own diffuse. Since CF (2026-12-16; §6 "The
// inspect"): the card floats and sways on slow sines, and a drag spins it, runs on, and brings it face up the nearest way.

const WIN = { width: 1180, height: 780 } as const;
const MIDDLE = { x: WIN.width / 2, y: 392 } as const;
const HALF = { x: WIN.width / 2, y: WIN.height / 2 } as const;

/** The spring walked `seconds` on at sixty frames a second. */
function walk(from: TurnSpring, to: Turn, seconds: number): TurnSpring {
  let spring = from;
  for (let frame = 0; frame < Math.round(seconds * 60); frame += 1)
    spring = stepTurn(spring, to, 1 / 60);
  return spring;
}

describe("the turn's numbers are the round's (DESIGN.md §8 'Picking one up', §6)", () => {
  it("turns 0.30 about its level and 0.42 about its upright, on a spring of 300 and 27, seen from 1000", () => {
    expect(TURN.reach).toEqual({ x: 0.3, y: 0.42 });
    expect(TURN.spring).toEqual({ stiffness: 300, damping: 27 });
    expect(TURN.eye).toBe(1000);
  });
});

describe("where the pointer asks a held card to turn", () => {
  it("nowhere with no pointer, and nowhere with the pointer on its middle", () => {
    expect(turnToward(null, MIDDLE, HALF)).toEqual(NO_TURN);
    expect(turnToward(MIDDLE, MIDDLE, HALF)).toEqual({ x: 0, y: 0 });
  });

  it("toward the pointer: up and right at the window's top right, down and left at its bottom left", () => {
    const upRight = turnToward({ x: MIDDLE.x + HALF.x, y: MIDDLE.y - HALF.y }, MIDDLE, HALF);
    expect(upRight.x).toBeCloseTo(0.3, 10);
    expect(upRight.y).toBeCloseTo(0.42, 10);
    const downLeft = turnToward({ x: MIDDLE.x - HALF.x, y: MIDDLE.y + HALF.y }, MIDDLE, HALF);
    expect(downLeft.x).toBeCloseTo(-0.3, 10);
    expect(downLeft.y).toBeCloseTo(-0.42, 10);
  });

  it("by how far the pointer stands from the card's middle across half the window, and no further at its edge", () => {
    const half = turnToward({ x: MIDDLE.x + HALF.x / 2, y: MIDDLE.y }, MIDDLE, HALF);
    expect(half.y).toBeCloseTo(0.21, 10);
    expect(half.x).toBe(0);
    const past = turnToward({ x: MIDDLE.x + HALF.x * 3, y: MIDDLE.y - HALF.y * 3 }, MIDDLE, HALF);
    expect(past).toEqual({ x: 0.3, y: 0.42 });
  });

  it("faces the pointer: the card's normal leans the pointer's way", () => {
    const [nx, ny, nz] = normalOf(turnToward({ x: WIN.width, y: 0 }, MIDDLE, HALF));
    expect(nx).toBeGreaterThan(0);
    expect(ny).toBeLessThan(0);
    expect(nz).toBeGreaterThan(0.8);
  });
});

describe("the spring it turns on", () => {
  const TO: Turn = { x: 0.3, y: 0.42 };

  it("arrives: within a hundredth of the way in half a second, and at rest within a second", () => {
    const soon = walk(TURN_STILL, TO, 0.5);
    expect(Math.abs(soon.at.x - TO.x)).toBeLessThan(0.003);
    expect(Math.abs(soon.at.y - TO.y)).toBeLessThan(0.0042);
    expect(turnAtRest(walk(TURN_STILL, TO, 1), TO)).toBe(true);
    expect(turnAtRest(TURN_STILL, TO)).toBe(false);
    expect(turnAtRest(TURN_STILL, NO_TURN)).toBe(true);
  });

  it("is held, not thrown: it passes where it is going by no more than a twentieth", () => {
    let spring = TURN_STILL;
    let most = 0;
    for (let frame = 0; frame < 120; frame += 1) {
      spring = stepTurn(spring, TO, 1 / 60);
      most = Math.max(most, spring.at.y);
    }
    expect(most).toBeGreaterThan(TO.y);
    expect(most).toBeLessThan(TO.y * 1.05);
  });

  it("moves no further in a frame that came late than in a thirtieth of a second", () => {
    const late = stepTurn(TURN_STILL, TO, 3);
    const bound = stepTurn(TURN_STILL, TO, 1 / 30);
    expect(late).toEqual(bound);
    expect(stepTurn(TURN_STILL, TO, 0)).toBe(TURN_STILL);
  });
});

describe("a plain terminal's cursor (DESIGN.md §8 'A card')", () => {
  it("is on as the card comes up, 530 ms on and 530 off", () => {
    expect([0, 0.52, 0.54, 1.05, 1.07, 2.13].map(cursorAt)).toEqual([
      true,
      true,
      false,
      false,
      true,
      true,
    ]);
  });
});

describe("the float and the sway (DESIGN.md §6 'The inspect')", () => {
  it("rises and falls 4.5 px on a sine of 3.6 s, from where it stands, up first", () => {
    expect(FLOAT).toEqual({ rise: 4.5, every: 3.6, sway: 0.05, swayEvery: 6.4 });
    expect(floatAt(0)).toBeCloseTo(0, 12);
    expect(floatAt(0.9)).toBeCloseTo(-4.5, 12);
    expect(floatAt(2.7)).toBeCloseTo(4.5, 12);
    expect(floatAt(3.6)).toBeCloseTo(0, 12);
  });

  it("sways 0.05 about its upright alone, on a sine of 6.4 s", () => {
    expect(swayAt(0)).toEqual({ x: 0, y: 0 });
    expect(swayAt(1.6)).toEqual({ x: 0, y: 0.05 });
    expect(swayAt(4.8).y).toBeCloseTo(-0.05, 12);
  });
});

describe("the spin a drag gives (DESIGN.md §6 'The inspect')", () => {
  /** A spin let go, walked `seconds` on at sixty frames a second. */
  function run(from: Spin, seconds: number, each?: (spin: Spin) => void): Spin {
    let spin = from;
    for (let frame = 0; frame < Math.round(seconds * 60); frame += 1) {
      spin = stepSpin(spin, 1 / 60);
      each?.(spin);
    }
    return spin;
  }
  const spun = (y: number, speed: number): Spin => ({
    at: { x: 0, y },
    speed: { x: 0, y: speed },
    runs: true,
  });

  it("has the doc's numbers", () => {
    expect(SPIN).toMatchObject({
      drag: { x: 0.0075, y: 0.0105 },
      tip: 0.7,
      fastest: { x: 6, y: 14 },
      decay: 3.2,
      slow: 0.6,
      spring: { stiffness: 60, damping: 13 },
    });
  });

  it("turns with the hand: across about its upright as far round as you like, and down about its level no further than 0.7", () => {
    const across = dragSpin(NO_SPIN, 100, 0, 0.1);
    expect(across.at.x).toBeCloseTo(0, 12);
    expect(across.at.y).toBeCloseTo(1.05, 12);
    expect(across.speed.y).toBeCloseTo(10.5, 12);
    // dragged down, its top edge comes toward you: the way the hand pulls it
    expect(dragSpin(NO_SPIN, 0, 40, 0.1).at.x).toBeCloseTo(-0.3, 12);
    expect(dragSpin(NO_SPIN, 0, 4000, 0.1).at.x).toBe(-0.7);
    expect(dragSpin(NO_SPIN, 4000, 0, 0.1).at.y).toBeCloseTo(42, 10);
  });

  it("is thrown no faster than 14 and 6 rad a second, however quick the hand", () => {
    const thrown = dragSpin(NO_SPIN, 300, -90, 0.001);
    expect(thrown.speed).toEqual({ x: 6, y: 14 });
  });

  it("stops where it is when it is taken in the hand, and a drag held still before it is let go throws nothing", () => {
    const held = holdSpin(spun(2, 9));
    expect(held).toEqual({ at: { x: 0, y: 2 }, speed: NO_TURN, runs: false });
    const dragged = dragSpin(held, 30, 0, 1 / 60);
    expect(letGoSpin(dragged, 0.02)).toEqual({ ...dragged, runs: true });
    expect(letGoSpin(dragged, 0.2)).toEqual(holdSpin(dragged));
  });

  it("runs on once let go, slowing by e to the 3.2 a second", () => {
    const after = run(spun(0, 10), 0.5);
    expect(after.speed.y).toBeCloseTo(10 * Math.exp(-1.6), 2);
    expect(after.at.y).toBeGreaterThan(2);
    expect(after.runs).toBe(true);
  });

  it("comes home once it is slow, on one spring: it never runs on again, and each turn home is short of the last", () => {
    // let go with its back up, and slow: the spring alone takes it, and quickens past 0.6 on the way
    let fastest = 0;
    const homes: boolean[] = [];
    run(spun(2.6, 0.4), 3, (spin) => {
      homes.push(spin.runs);
      fastest = Math.max(fastest, Math.abs(spin.speed.y));
    });
    expect(homes.includes(true)).toBe(false);
    expect(fastest).toBeGreaterThan(SPIN.slow);
  });

  it("comes face up by the nearest way, and forgets its whole turns", () => {
    // short of half a turn it goes back; past it, it goes on round
    let last = 2.9;
    run(spun(2.9, 0), 0.5, (spin) => {
      expect(spin.at.y).toBeLessThanOrEqual(last);
      last = spin.at.y;
    });
    last = 3.4;
    run(spun(3.4, 0), 0.5, (spin) => {
      expect(spin.at.y).toBeGreaterThanOrEqual(last);
      last = spin.at.y;
    });
    for (const from of [spun(2.9, 0), spun(3.4, 0), spun(0, 14), spun(-20, -14)])
      expect(run(from, 6)).toBe(NO_SPIN);
  });

  it("put back, is straight on the turn's own spring in the time the card takes home", () => {
    let spin: Spin = spun(3, 8);
    for (let frame = 0; frame < Math.round(0.58 * 60); frame += 1) spin = homeSpin(spin, 1 / 60);
    const off = Math.abs(spin.at.y - Math.round(spin.at.y / (2 * Math.PI)) * 2 * Math.PI);
    expect(off).toBeLessThan(0.02);
  });
});

describe("the card's frame once it is turned", () => {
  const dot = (a: readonly number[], b: readonly number[]): number =>
    a.reduce((sum, value, i) => sum + value * (b[i] ?? 0), 0);

  it("stands square at rest: its right, its down and its normal are the window's", () => {
    // a negated zero is −0, which `toEqual` tells from 0 and no reader of a frame does: read each as a plain number
    const plain = (values: readonly number[]): number[] => values.map((value) => value + 0);
    expect(plain(frameOf(NO_TURN))).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    expect(plain(normalOf(NO_TURN))).toEqual([0, 0, 1]);
  });

  it("is CSS's rotateY(y) rotateX(x): the normal of a card turned so", () => {
    const turn: Turn = { x: 0.3, y: 0.42 };
    const [nx, ny, nz] = normalOf(turn);
    expect(nx).toBeCloseTo(Math.sin(0.42) * Math.cos(0.3), 12);
    expect(ny).toBeCloseTo(-Math.sin(0.3), 12);
    expect(nz).toBeCloseTo(Math.cos(0.42) * Math.cos(0.3), 12);
  });

  it("stays a frame: three unit directions square to each other, however it is turned and spun", () => {
    for (const about of [0, 0.7, Math.PI / 2, 2.2, Math.PI]) {
      const frame = frameOf({ x: -0.21, y: 0.37 }, about);
      const right = frame.slice(0, 3);
      const down = frame.slice(3, 6);
      const normal = frame.slice(6, 9);
      for (const axis of [right, down, normal]) expect(dot(axis, axis)).toBeCloseTo(1, 12);
      expect(dot(right, down)).toBeCloseTo(0, 12);
      expect(dot(right, normal)).toBeCloseTo(0, 12);
      expect(dot(down, normal)).toBeCloseTo(0, 12);
    }
  });

  it("spun half round, the back faces where the face did: half a turn about its upright, and the same normal", () => {
    const turn: Turn = { x: 0.12, y: -0.3 };
    const face = normalOf(turn, 0);
    // the back stands half a turn round from the face, and the card has gone half a turn more
    const back = normalOf(turn, Math.PI + Math.PI);
    for (const i of [0, 1, 2]) expect(back[i]).toBeCloseTo(face[i] ?? 0, 12);
    // a quarter of the way round, the face is seen edge on
    expect(normalOf({ x: 0, y: Math.PI / 2 })[2]).toBeCloseTo(0, 12);
  });
});

describe("how brightly the lamp lights a card turned so (DESIGN.md §5 'The lamp, live')", () => {
  it("reads 1 held flat, by day and by night: the print's own light", () => {
    expect(lampOn(normalOf(NO_TURN), false)).toBeCloseTo(1, 12);
    expect(lampOn(normalOf(NO_TURN), true)).toBeCloseTo(1, 12);
  });

  it("falls to the room's ambient turned from the lamp, and brightens softly to 1.135 turned to it", () => {
    const from = normalOf({ x: -0.3, y: -0.42 });
    expect(lampOn(from, false)).toBeCloseTo(PRESS.ambient.day, 12);
    expect(lampOn(from, true)).toBeCloseTo(PRESS.ambient.night, 12);
    expect(lampOn(normalOf({ x: 0.3, y: 0.42 }), false)).toBeCloseTo(1.135, 2);
  });

  it("never passes 1.35, however squarely a card faces the lamp", () => {
    const length = Math.hypot(...PRESS.lamp);
    const atTheLamp = PRESS.lamp.map((value) => value / length) as [number, number, number];
    // no side faces the lamp more squarely than this, and there the light has bent over: 1.183 by day, 1.226 by night
    expect(lampMost(false)).toBe(lampOn(atTheLamp, false));
    const byDay = lampOn(atTheLamp, false);
    const byNight = lampOn(atTheLamp, true);
    expect(byDay).toBeCloseTo(1.183, 3);
    expect(byNight).toBeCloseTo(1.226, 3);
    expect(Math.max(byDay, byNight)).toBeLessThan(1 + PRESS.diffuse.over);
    expect(PRESS.diffuse).toEqual({ low: 0.2, knee: 1.6, over: 0.35 });
  });
});
