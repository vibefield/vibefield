import { describe, expect, it } from "vitest";
import {
  FILE_NAME,
  fitFile,
  fitName,
  fitTitle,
  headOf,
  type Measure,
  NAME,
  splitName,
  TITLE,
} from "../src/frame/cards/card-fit";

/**
 * How a card sets the words that must fit a line (CF, 2026-12-16; DESIGN.md §8 "A card"), measured here by a fixed
 * ruler: every character 0.6 of its size wide, and the tracking after each.
 */
const ruler: Measure = (text, px, _weight, tracking) =>
  Array.from(text).length * (px * 0.6 + tracking);
const nameWidth = (text: string, px: number): number => ruler(text, px, 650, NAME.tracking);

describe("a terminal's folder and a spark's name, on one line", () => {
  it("is set at 15 when it fits, and down in quarter steps to 11 before it is ever cut", () => {
    expect(NAME).toEqual({
      max: 15,
      min: 11,
      step: 0.25,
      weight: 650,
      tracking: -0.3,
      room: 102,
    });
    expect(fitName("vibe-field", ruler)).toEqual({ px: 15, text: "vibe-field" });
    const fitted = fitName("vibe-field-two", ruler);
    expect(fitted.text).toBe("vibe-field-two");
    expect(nameWidth(fitted.text, fitted.px)).toBeLessThanOrEqual(NAME.room);
    expect(nameWidth(fitted.text, fitted.px + NAME.step)).toBeGreaterThan(NAME.room);
  });

  it("is cut where it runs out, or after a whole word where that keeps more than half the line", () => {
    const run = fitName("infinite-canvas-engine-worktree", ruler);
    expect(run).toEqual({ px: 11, text: "infinite-canvas…" });
    expect(nameWidth(run.text, run.px)).toBeLessThanOrEqual(NAME.room);
    expect(fitName("Betelgeuse the Second", ruler).text).toBe("Betelgeuse the…");
    // the last whole word keeps too little of the line: it is cut inside the next
    expect(fitName("Al Supercalifragilistic", ruler).text).toBe("Al Supercalifra…");
  });

  it("stands whole at its largest with no measure, and never reads past what could fit", () => {
    expect(fitName("Betelgeuse the Second", null)).toEqual({
      px: 15,
      text: "Betelgeuse the Second",
    });
    expect(fitName("x".repeat(5000), null).text).toHaveLength(120);
  });
});

describe("an agent's title, on two lines at the most", () => {
  const widest = (lines: readonly string[]): number =>
    Math.max(...lines.map((line) => ruler(line, TITLE.px, TITLE.weight, TITLE.tracking)));

  it("is one line where it fits, and two about even where it does not", () => {
    expect(fitTitle("claude·2", ruler)).toEqual(["claude·2"]);
    // filled greedily it would read "Sweep the / stale dock"
    expect(fitTitle("Sweep stale dock", ruler)).toEqual(["Sweep", "stale dock"]);
    expect(fitTitle("Mend the old dock", ruler)).toEqual(["Mend the", "old dock"]);
  });

  it("fills two lines and cuts the second when they cannot hold it", () => {
    const lines = fitTitle("Rebuild the hand's cards from the stock up", ruler);
    expect(lines).toEqual(["Rebuild the", "hand's cards…"]);
    expect(widest(lines)).toBeLessThanOrEqual(TITLE.room);
  });

  it("fills the line a word no line holds starts on, as a script that writes no spaces needs", () => {
    const word = fitTitle("Supercalifragilisticexpialidocious", ruler);
    expect(word).toEqual(["Supercalifrag", "ilisticexpia…"]);
    expect(widest(word)).toBeLessThanOrEqual(TITLE.room);
    expect(fitTitle("手札のカードを描き直して押し花にする", ruler)).toEqual([
      "手札のカードを描き直して押",
      "し花にする",
    ]);
  });

  it("stands whole with no measure", () => {
    expect(fitTitle("Rebuild the hand's cards from the stock up", null)).toEqual([
      "Rebuild the hand's cards from the stock up",
    ]);
  });
});

describe("a file's name", () => {
  it("splits its extension off, and calls nothing else one", () => {
    expect(splitName("routes.ts")).toEqual({ stem: "routes", ext: ".ts" });
    expect(splitName("archive.tar.gz")).toEqual({ stem: "archive.tar", ext: ".gz" });
    for (const name of ["Dockerfile", ".gitignore", "v2. the last one", "notes.", "a.abcdefghijkl"])
      expect(splitName(name), name).toEqual({ stem: name, ext: "" });
  });

  it("is set at 14, down to 9, and then cut in its middle, its extension always whole", () => {
    expect([FILE_NAME.max, FILE_NAME.min, FILE_NAME.room]).toEqual([14, 9, 96]);
    expect(fitFile("routes.ts", ruler)).toEqual({ px: 14, stem: "routes", ext: ".ts" });
    const down = fitFile("cards-model.ts", ruler);
    expect(down).toMatchObject({ stem: "cards-model", ext: ".ts" });
    expect(down.px).toBeLessThan(14);
    expect(down.px).toBeGreaterThan(9);
    const cut = fitFile(`a-very-long-file-name-that-nobody-should-type-v2-final.tsx`, ruler);
    expect(cut).toEqual({ px: 9, stem: "a-very-lon…nal", ext: ".tsx" });
    const width =
      ruler(cut.stem, cut.px, FILE_NAME.stem, FILE_NAME.tracking) +
      ruler(cut.ext, cut.px, FILE_NAME.ext, FILE_NAME.tracking);
    expect(width).toBeLessThanOrEqual(FILE_NAME.room);
  });
});

it("never splits a character in two", () => {
  expect(headOf("a🂡b", 2)).toBe("a");
  expect(headOf("a🂡b", 3)).toBe("a🂡");
  expect(headOf("ab", 5)).toBe("ab");
});
