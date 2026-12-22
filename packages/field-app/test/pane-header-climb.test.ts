import { AgentSpendResult, type AgentSpendStep } from "@vibefield/contracts";
import { describe, expect, it } from "vitest";
import {
  BANDS,
  edgesOf,
  heightAt,
  KINDS,
  laidOut,
  openTimeOf,
  stoodAt,
  workedIn,
} from "../src/godview/pane-header/session-climb";
import { golden } from "./pane-header-fixture";

// How a session's money climbs over the time it was open (DESIGN.md §8 "Time and cost").

const MINUTE = 60_000;

/** A step of a minute, its money all output. */
const step = (minute: number, usd: number, workedMs = 0): AgentSpendStep => ({
  at: minute * MINUTE,
  tokens: usd * 1000,
  costMicroUsd: usd * 1_000_000,
  byKind: { output: { tokens: usd * 1000, costMicroUsd: usd * 1_000_000 } },
  workedMs,
});
const open = (from: number, to: number, long = to - from) => ({
  fromMs: from * MINUTE,
  toMs: to * MINUTE,
  openMs: long * MINUTE,
});

describe("the time a session was open", () => {
  const time = openTimeOf([open(10, 20), open(100, 110)], 0);

  it("is its stretches end to end, and a moment while it was closed stands at their joint", () => {
    expect(time.length).toBe(20 * MINUTE);
    const at = [10, 15, 20, 60, 99, 100, 105, 110].map((minute) => time.at(minute * MINUTE));
    expect(at.map((ms) => ms / MINUTE)).toEqual([0, 5, 10, 10, 10, 10, 15, 20]);
  });

  it("holds what stands outside it at its ends", () => {
    expect([time.at(0), time.at(1000 * MINUTE)]).toEqual([0, 20 * MINUTE]);
  });

  it("spreads a stretch that was open for part of itself evenly over that part", () => {
    const older = openTimeOf([open(0, 100, 10), open(100, 110)], 0);
    expect([0, 50, 100, 105].map((minute) => older.at(minute * MINUTE) / MINUTE)).toEqual([
      0, 5, 10, 15,
    ]);
  });

  it("is as long as the header says, whose clock goes on past the answer", () => {
    expect(openTimeOf([open(0, 10)], 12 * MINUTE).length).toBe(12 * MINUTE);
    expect(openTimeOf([open(0, 10)], 9 * MINUTE).length).toBe(10 * MINUTE);
  });
});

describe("what had been used by a moment", () => {
  const [pane] = AgentSpendResult.parse(golden("agent-spend.pane")).sessions;
  const time = openTimeOf(pane?.open ?? [], 0);
  const laid = laidOut(pane?.steps ?? [], MINUTE, time);

  it("is the pane's own figures at the end, kind by kind", () => {
    const { tokens, usd, workedMs, kinds } = stoodAt(laid);
    expect([tokens, usd, workedMs]).toEqual([139_437, expect.closeTo(0.604262), 204_000]);
    expect(KINDS.map((kind) => [kinds[kind].tokens, kinds[kind].usd])).toEqual([
      [32, expect.closeTo(0.000112)],
      [59_600, expect.closeTo(0.483125)],
      [76_200, expect.closeTo(0.0333)],
      [3_605, expect.closeTo(0.077725)],
      // a web search, money of no token
      [0, expect.closeTo(0.01)],
    ]);
  });

  it("counts the part of a step that has passed, and stands still while the session waits", () => {
    // the first stretch was open for seven of its ten minutes, so its first step is 42 s long
    expect(stoodAt(laid, 0).tokens).toBe(0);
    expect(stoodAt(laid, 21_000).tokens).toBe(44_838 / 2);
    expect(stoodAt(laid, 42_000).tokens).toBe(44_838);
    expect(stoodAt(laid, 126_000).usd).toBe(stoodAt(laid, 480_000).usd);
  });

  it("what has a price cost nothing before it was used, and what has none never says a figure", () => {
    const two = laidOut(
      [
        { at: 0, tokens: 500, byKind: { output: { tokens: 500 } } },
        { ...step(1, 1), byKind: { input: { tokens: 1000, costMicroUsd: 1_000_000 } } },
      ],
      MINUTE,
      openTimeOf([open(0, 2)], 0),
    );
    const { usd, kinds } = stoodAt(two, MINUTE);
    expect([usd, kinds.input.usd, kinds.output]).toEqual([0, 0, { tokens: 500 }]);
    expect(stoodAt(two.slice(0, 1))).toMatchObject({ tokens: 500 });
    expect(stoodAt(two.slice(0, 1)).usd).toBeUndefined();
  });

  it("puts what no kind here holds under other: a kind this build doesn't know, or none said", () => {
    const odd = {
      ...step(0, 1),
      byKind: {
        output: { tokens: 400, costMicroUsd: 250_000 },
        thought: { tokens: 600, costMicroUsd: 750_000 },
      },
    };
    const { byKind: _, ...none } = step(0, 1);
    const other = (one: AgentSpendStep) =>
      stoodAt(laidOut([one], MINUTE, openTimeOf([open(0, 1)], 0))).kinds.other;
    expect(other(odd)).toEqual({ tokens: 600, usd: 0.75 });
    expect(other(none)).toEqual({ tokens: 1000, usd: 1 });
  });
});

describe("the picture", () => {
  const ten = openTimeOf([open(0, 10)], 0);
  /** The line's height at each of these minutes. */
  const heights = (edges: ReturnType<typeof edgesOf>, ...minutes: number[]) =>
    minutes.map((minute) => Number(heightAt(edges, minute * MINUTE).toFixed(3)));

  it("climbs over its steps from nothing, and lies flat between them", () => {
    const edges = edgesOf(
      laidOut([step(1, 1), step(2, 1), step(8, 2)], MINUTE, ten),
      ten,
      "usd",
      4,
    );
    expect(heights(edges, 0, 1, 1.5, 2, 3, 5, 8, 8.5, 9, 10)).toEqual([
      0, 0, 0.125, 0.25, 0.5, 0.5, 0.5, 0.75, 1, 1,
    ]);
    const at = edges.map((edge) => edge.at);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect([at[0], at.at(-1)]).toEqual([0, ten.length]);
  });

  it("climbs to a request from where the work on it began, and not across a wait", () => {
    const worked = (minute: number) => step(minute, 0, MINUTE);
    const steps = [
      step(1, 1, MINUTE),
      worked(2),
      worked(3),
      step(4, 3, MINUTE),
      worked(5),
      step(9, 4),
    ];
    const edges = edgesOf(laidOut(steps, MINUTE, ten), ten, "usd", 8);
    expect(heights(edges, 1, 2, 3, 4, 5, 6, 9, 9.5, 10)).toEqual([
      0, 0.125, 0.25, 0.375, 0.5, 0.5, 0.5, 0.75, 1,
    ]);
    // the head reads the same line, and how long it worked is its own
    expect(stoodAt(laidOut(steps, MINUTE, ten), 3 * MINUTE)).toMatchObject({
      usd: 2,
      workedMs: 2 * MINUTE,
    });
  });

  it("stands up straight at the joint for a step that fell while the session was closed", () => {
    const time = openTimeOf([open(0, 5), open(50, 55)], 0);
    const edges = edgesOf(laidOut([step(20, 1), step(51, 1)], MINUTE, time), time, "usd", 2);
    expect(heights(edges, 4.999, 5, 6, 7)).toEqual([0, 0.5, 0.5, 1]);
    expect(edges.filter(({ at }) => at === 5 * MINUTE).map(({ tops }) => tops.at(-1))).toEqual([
      0, 0.5,
    ]);
  });

  it("ends at the header's own figure, which may be past what was read", () => {
    const time = openTimeOf([open(0, 2)], 3 * MINUTE);
    const laid = laidOut([step(0, 3)], MINUTE, time);
    expect(heights(edgesOf(laid, time, "usd", 4), 1, 2, 3)).toEqual([0.75, 0.875, 1]);
    // one that is behind what was read doesn't cut it short
    expect(heights(edgesOf(laid, time, "usd", 2), 1, 2, 3)).toEqual([1, 1, 1]);
  });

  it("stands each kind on the ones under it, in dollars or in tokens", () => {
    const both = {
      ...step(0, 1),
      byKind: {
        output: { tokens: 200, costMicroUsd: 500_000 },
        cacheRead: { tokens: 800, costMicroUsd: 500_000 },
      },
    };
    const tops = (of: "usd" | "tokens") =>
      edgesOf(laidOut([both], MINUTE, ten), ten, of, 0).at(-1)?.tops;
    expect(BANDS).toEqual(["other", "output", "cacheRead", "cacheWrite", "input"]);
    expect(tops("usd")).toEqual([0, 0.5, 1, 1, 1]);
    expect(tops("tokens")).toEqual([0, 0.2, 1, 1, 1]);
  });

  it("two subagents side by side are one climb", () => {
    const beside = edgesOf(laidOut([step(1, 1), step(1, 3)], MINUTE, ten), ten, "usd", 4);
    expect(heights(beside, 1, 1.5, 2)).toEqual([0, 0.5, 1]);
  });

  it("lies flat where nothing was used", () => {
    expect(heights(edgesOf([], ten, "usd", 0), 0, 5, 10)).toEqual([0, 0, 0]);
  });
});

describe("where it worked", () => {
  const time = openTimeOf([open(0, 10)], 0);
  const lit = (...steps: AgentSpendStep[]) =>
    workedIn(laidOut(steps, MINUTE, time)).map(({ from, to }) => [from / MINUTE, to / MINUTE]);

  it("is one piece for work that goes on, begun late in its first step and ended early in its last", () => {
    expect(lit(step(1, 0, MINUTE / 2), step(2, 0, MINUTE), step(3, 0, MINUTE / 4))).toEqual([
      [1.5, 3.25],
    ]);
  });

  it("breaks where it waited, and says nothing of a step with no work", () => {
    expect(lit(step(1, 1, MINUTE), step(2, 1), step(4, 0, MINUTE))).toEqual([
      [1, 2],
      [4, 5],
    ]);
  });

  it("is one piece for two subagents side by side", () => {
    expect(lit(step(1, 0, MINUTE), step(1, 0, MINUTE), step(2, 0, MINUTE))).toEqual([[1, 3]]);
  });

  it("has no seam where work goes on, however the time divides", () => {
    const from = 1_797_930_000_000;
    const long = openTimeOf([{ fromMs: from, toMs: from + 1_320_000, openMs: 1_320_000 }], 0);
    // all of each step, and all but a breath of it
    for (const workedMs of [11_000, 10_400]) {
      const steps = Array.from({ length: 120 }, (_, n) => ({
        at: from + n * 11_000,
        tokens: 0,
        workedMs,
      }));
      expect(workedIn(laidOut(steps, 11_000, long))).toHaveLength(1);
    }
  });
});
