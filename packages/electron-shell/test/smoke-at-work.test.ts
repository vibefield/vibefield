/**
 * GP-6f (2026-12-04) — the at-work rows' judges that the lane's gates corrected (testing/smoke-at-work.ts): a reading
 * row is judged on what the pass PRESENTS (its draws and the desk's submits, at the pass's pace), never on the desk's
 * steps, which are the engine's own (ICE's loop steps on display frames until three quiet steps in a row); and a
 * GPU-less desk may have been asked for the pass, its door ended at once. GP-8 (2026-12-04): a reading row's pace is
 * the INK's, about 30 a second, so a pass that draws the ink at the gesture's 60 is refused. SA-8 (2026-12-24): a click on
 * a spark's star is its button's, and none of the desk's.
 */
import { describe, expect, it } from "vitest";
import {
  type AtWorkSeen,
  judgeGpuLess,
  judgeMoving,
  judgePress,
  type PressSeen,
  type RestLook,
} from "../src/testing/smoke-at-work";

const look = (over: Partial<RestLook>): RestLook => ({
  asleep: false,
  steps: 0,
  timed: 0,
  sleeps: 0,
  submits: 0,
  draws: 0,
  frames: 0,
  ...over,
});

describe("REST, then a reading row — drawn at the ink's pace, about 30 a second (GP-8)", () => {
  it("passes a 120 Hz display: the desk drew on every fourth frame, whatever it stepped", () => {
    const b = look({ steps: 96, submits: 31, draws: 31, frames: 31, sleeps: 30, timed: 30 });
    expect(judgeMoving(look({}), b, 1002)).toEqual([]);
  });

  it("passes a 60 Hz display: a submit and a draw every second frame", () => {
    const b = look({ steps: 60, submits: 30, draws: 30, frames: 30 });
    expect(judgeMoving(look({}), b, 1000)).toEqual([]);
  });

  it("refuses the ink drawn at the gesture's pace, 60 a second, and names the draws", () => {
    const b = look({ steps: 121, submits: 61, draws: 61, frames: 61 });
    const problems = judgeMoving(look({}), b, 1002);
    expect(problems.some((p) => /the pass drew 61 time\(s\) in 1002 ms/.test(p))).toBe(true);
    expect(problems.some((p) => /the desk presented 61 frame\(s\) in 1002 ms/.test(p))).toBe(true);
  });

  it("refuses a desk that presented past the pace while the pass kept to it (something else drew)", () => {
    const b = look({ steps: 121, submits: 121, draws: 31, frames: 31 });
    const problems = judgeMoving(look({}), b, 1002);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/the desk presented 121 frame\(s\)/);
  });

  it("refuses a reading row that drew nothing", () => {
    expect(judgeMoving(look({ draws: 4 }), look({ draws: 4, steps: 9 }), 1000)).toEqual([
      "a reading row drew nothing",
    ]);
  });
});

describe("PRESS — a click on a spark's star is its button's, and none of the desk's (SA-8)", () => {
  const seen = (over: Partial<PressSeen> = {}): PressSeen => ({
    at: { x: 320, y: 96 },
    found: "star",
    presses: 0,
    rect: { x: 40, y: 40, w: 220, h: 140 },
    chosen: 1,
    bar: { publishes: 4, placements: 3, renders: 2 },
    ...over,
  });

  it("passes a click the button heard once, its object still chosen where it lay", () => {
    expect(judgePress(seen(), seen({ presses: 1 }))).toEqual([]);
  });

  it("refuses a star with no button on it, one something lies over, and a click it never heard", () => {
    expect(judgePress(seen({ at: null, found: "nothing" }), seen())).toHaveLength(1);
    expect(judgePress(seen({ found: "<canvas>" }), seen({ presses: 1 }))).toHaveLength(1);
    expect(judgePress(seen(), seen())).toHaveLength(1);
  });

  it("refuses a click the desk took as well: its object moved, let go of, or the bar placed again", () => {
    for (const took of [
      { rect: { x: 44, y: 40, w: 220, h: 140 } },
      { chosen: 0 },
      { bar: { publishes: 5, placements: 4, renders: 2 } },
    ])
      expect(judgePress(seen(), seen({ presses: 1, ...took }))).toHaveLength(1);
  });
});

describe("the GPU-less modes — hidden with the desk, nothing drawn", () => {
  const seen = (pass: string): AtWorkSeen => ({
    record: {
      form: "dom",
      why: null,
      pass,
      hidden: "desk",
      objects: 0,
      onScreen: 0,
      stageContexts: 0,
      frames: 0,
    },
    draws: 0,
    stageFrames: 0,
    renders: 1,
    stageContexts: 0,
    held: 0,
  });

  it("passes a desk never asked for the pass, and one asked whose door ended at once", () => {
    expect(judgeGpuLess(true, seen("unasked"), 0)).toEqual([]);
    expect(judgeGpuLess(true, seen("ended"), 0)).toEqual([]);
  });

  it("refuses a pass that stands in any other state on a desk that does not draw", () => {
    for (const pass of ["pending", "ready", "refused", "struck"])
      expect(judgeGpuLess(true, seen(pass), 0), pass).toEqual([
        `the marks' pass stood ${pass} on a desk that does not draw`,
      ]);
  });

  it("refuses a draw, a stage or anything of the layer visible", () => {
    expect(judgeGpuLess(true, { ...seen("ended"), draws: 2 }, 0)).toHaveLength(1);
    expect(judgeGpuLess(true, { ...seen("ended"), stageContexts: 1 }, 0)).toHaveLength(1);
    expect(judgeGpuLess(true, seen("ended"), 3)).toHaveLength(1);
  });
});
