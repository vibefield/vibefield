/** HOW A CONTEXT WINDOW STANDS IN ONE BAR (DESIGN.md §8 "Context"), in hundredths of its width. */
import { AgentContextResult } from "@vibefield/contracts";
import { describe, expect, it } from "vitest";
import { holdsNothing, piecesOf, shadeOf, shadesOf } from "../src/godview/pane-header/window-parts";
import { golden } from "./pane-header-fixture";

const part = (id: string, tokens?: number, rows: object[] = [], count?: number) => ({
  id,
  name: id,
  ...(tokens === undefined ? {} : { tokens }),
  ...(count === undefined ? {} : { count }),
  rows: rows as AgentContextResult["parts"] extends (infer P)[] | undefined
    ? P extends { rows: infer R }
      ? R
      : never
    : never,
});
const stood = (...parts: ReturnType<typeof part>[]): string[] =>
  piecesOf(parts, 1_000).map(({ part: { id }, left, width }) => `${id} ${left} ${width}`);

describe("the bar", () => {
  it("stands the parts end to end, in the order they came", () => {
    expect(stood(part("system", 100), part("skills", 50), part("conversation", 250))).toEqual([
      "system 0 10",
      "skills 10 5",
      "conversation 15 25",
    ]);
  });

  it("draws none too thin to see, and moves the rest along", () => {
    expect(stood(part("system", 100), part("mcp", 1), part("conversation", 200))).toEqual([
      "system 0 10",
      "mcp 10 1.1",
      "conversation 11.1 20",
    ]);
  });

  it("has no piece for a part with no figure, or with nothing in it", () => {
    expect(stood(part("system", 100), part("skills"), part("mcp", 0), part("odd", 100))).toEqual([
      "system 0 10",
      "odd 10 10",
    ]);
  });

  it("never runs past its end", () => {
    const [, , last] = piecesOf(
      [part("mcp", 1), part("skills", 1), part("conversation", 998)],
      1_000,
    );
    expect((last?.left ?? 0) + (last?.width ?? 0)).toBeCloseTo(100);
    expect(stood(part("conversation", 1_400))).toEqual(["conversation 0 100"]);
  });

  it("stands the golden window's five parts within what the model counted", () => {
    const {
      parts = [],
      windowTokens,
      usedTokens,
    } = AgentContextResult.parse(golden("agent-context.valid"));
    const pieces = piecesOf(parts, windowTokens);
    expect(pieces.map((piece) => piece.part.id)).toEqual(parts.map((one) => one.id));
    const last = pieces.at(-1);
    const share = (usedTokens / windowTokens) * 100;
    // two of the five are thinner than a piece may be
    expect((last?.left ?? 0) + (last?.width ?? 0)).toBeGreaterThanOrEqual(share);
    expect((last?.left ?? 0) + (last?.width ?? 0)).toBeLessThan(share + 2.2);
  });
});

it("a part's rows are its colour, a step paler each, and the last step holds", () => {
  const shades = [0, 1, 2, 3, 4, 5, 6, 7, 40].map(shadeOf);
  expect(shades[0]).toBe(1);
  expect(shades.slice(0, 7)).toEqual([...shades.slice(0, 7)].sort((a, b) => b - a));
  expect(new Set(shades.slice(6))).toEqual(new Set([0.2]));
});

it("a part's piece is a shade for each row with a figure, or one for all of it where none has", () => {
  const rows = [{ name: "a", tokens: 30 }, { name: "off" }, { name: "b", tokens: 10 }];
  expect(shadesOf(part("mcp", 40, rows))).toEqual([
    { row: 0, tokens: 30, shade: 1 },
    { row: 2, tokens: 10, shade: 0.56 },
  ]);
  expect(shadesOf(part("skills", 40, [{ name: "a" }]))).toEqual([{ tokens: 1, shade: 1 }]);
  expect(shadesOf(part("skills", 40))).toHaveLength(1);
});

it("a part holds nothing only when nobody counted anything in it", () => {
  expect(holdsNothing(part("instructions"))).toBe(true);
  expect(holdsNothing(part("skills", 0))).toBe(true);
  expect(holdsNothing(part("skills", 1_068, [], 3))).toBe(false);
  expect(holdsNothing(part("mcp", undefined, [], 1))).toBe(false);
  expect(holdsNothing(part("mcp", undefined, [{ name: "linear", off: "Not signed in" }]))).toBe(
    false,
  );
});
