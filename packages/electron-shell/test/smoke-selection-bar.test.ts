/**
 * DK-11 — the smoke's own judges (testing/smoke-selection-bar.ts): where the canon puts the bar over an anchor, where
 * its small menu may hang, a setting tried on the object, and the counters' witness. A judge that passed a wrong place would let smoke:canvas's
 * BAR rows read green over a misplaced bar — so each is held here against the canon's numbers at the default window.
 */
import { describe, expect, it } from "vitest";
import {
  type BarSeen,
  judgeBarPlace,
  judgeCounters,
  judgeMenuPlace,
  judgeTried,
} from "../src/testing/smoke-selection-bar";

const view = { width: 1180, height: 780 };
const anchor = (box: { x0: number; y0: number; x1: number; y1: number } | null) => ({
  box,
  count: 1,
  locked: false,
  view,
});

describe("the bar's place, judged (R7)", () => {
  it("passes a bar centred over the brackets with its foot 10 above them, 40 tall", () => {
    expect(
      judgeBarPlace(anchor({ x0: 400, y0: 300, x1: 600, y1: 450 }), {
        x0: 370,
        y0: 250,
        x1: 630,
        y1: 290,
      }),
    ).toEqual([]);
  });

  it("names a bar off its place — its foot on the brackets, off centre, or the wrong height", () => {
    const box = { x0: 400, y0: 300, x1: 600, y1: 450 };
    expect(judgeBarPlace(anchor(box), { x0: 370, y0: 260, x1: 630, y1: 300 })).toEqual([
      "the bar's top is 260, not 250 (its foot 10 off the brackets)",
    ]);
    expect(judgeBarPlace(anchor(box), { x0: 300, y0: 250, x1: 560, y1: 290 })).toEqual([
      "the bar's left is 300, not 370 (centred, 16 from the sides)",
    ]);
    expect(judgeBarPlace(anchor(box), { x0: 370, y0: 250, x1: 630, y1: 302 })[0]).toContain(
      "tall, not 40",
    );
  });

  it("wants it 10 BELOW the brackets under the safe top — at least 94 — and 16 from a side", () => {
    expect(
      judgeBarPlace(anchor({ x0: 400, y0: 120, x1: 600, y1: 200 }), {
        x0: 370,
        y0: 210,
        x1: 630,
        y1: 250,
      }),
    ).toEqual([]);
    expect(
      judgeBarPlace(anchor({ x0: 400, y0: 20, x1: 600, y1: 60 }), {
        x0: 370,
        y0: 94,
        x1: 630,
        y1: 134,
      }),
    ).toEqual([]);
    // 16 since the edges left (HN-8; the product's `BAR.sides`) — the notch's 42 until then
    expect(
      judgeBarPlace(anchor({ x0: 0, y0: 300, x1: 100, y1: 400 }), {
        x0: 16,
        y0: 250,
        x1: 276,
        y1: 290,
      }),
    ).toEqual([]);
    expect(
      judgeBarPlace(anchor({ x0: 0, y0: 300, x1: 100, y1: 400 }), {
        x0: 42,
        y0: 250,
        x1: 302,
        y1: 290,
      }),
    ).toEqual(["the bar's left is 42, not 16 (centred, 16 from the sides)"]);
  });

  it("names no box and no bar", () => {
    expect(judgeBarPlace(anchor(null), null)).toEqual([
      "the desk published no box for the selection",
    ]);
    expect(judgeBarPlace(anchor({ x0: 1, y0: 1, x1: 2, y1: 2 }), null)).toEqual([
      "no bar was drawn over the selection",
    ]);
  });
});

describe("the small menu's place, judged (OM-D6)", () => {
  const row = { x0: 370, y0: 350, x1: 630, y1: 390 };
  const seen = (over: Partial<BarSeen>): BarSeen => ({
    shown: true,
    open: true,
    row,
    menu: { x0: 500, y0: 192, x1: 700, y1: 342 },
    dir: "up",
    cells: [],
    copy: null,
    tips: {},
    glyphs: {},
    lit: [],
    rows: [],
    menuName: null,
    ...over,
  });

  it("passes a menu 8 off the bar, above or below it, inside 94 and the line's reserve, the bar unmoved", () => {
    expect(judgeMenuPlace(view, row, seen({}))).toEqual([]);
    expect(
      judgeMenuPlace(view, row, seen({ menu: { x0: 500, y0: 398, x1: 700, y1: 548 } })),
    ).toEqual([]);
  });

  it("names a bar that moved or grew, a menu on the bar, a top over 94, a foot over the line and a side", () => {
    for (const moved of [
      { ...row, y0: 340, y1: 380 },
      { ...row, x1: 700 },
    ])
      expect(judgeMenuPlace(view, row, seen({ row: moved }))[0]).toContain("the bar moved");
    expect(
      judgeMenuPlace(view, row, seen({ menu: { x0: 500, y0: 200, x1: 700, y1: 350 } })),
    ).toEqual(["the menu is 0 off the bar, not 8"]);
    expect(
      judgeMenuPlace(view, row, seen({ menu: { x0: 500, y0: 80, x1: 700, y1: 342 } })),
    ).toEqual(["the menu's top 80 crosses the safe top (94)"]);
    expect(
      judgeMenuPlace(view, row, seen({ menu: { x0: 500, y0: 398, x1: 700, y1: 720 } })),
    ).toEqual(["the menu's foot 720 is over the line's reserve (700)"]);
    expect(
      judgeMenuPlace(view, row, seen({ menu: { x0: 990, y0: 192, x1: 1180, y1: 342 } })),
    ).toEqual(["the menu leaves the 16 at the sides (990…1180)"]);
    expect(judgeMenuPlace(view, row, seen({ open: false }))).toEqual(["the bar opened no menu"]);
  });
});

describe("a setting tried on, judged (ICE I68)", () => {
  it("passes a face that darkened while the dark dial was pointed at and came back", () => {
    expect(judgeTried({ before: 190, on: 60, after: 189 })).toEqual([]);
  });
  it("names one that never wore it, and one that kept it", () => {
    expect(judgeTried({ before: 190, on: 188, after: 190 })[0]).toContain("did not wear the dial");
    expect(judgeTried({ before: 190, on: 60, after: 61 })[0]).toContain("not itself again");
  });
});

describe("the counters' witness", () => {
  it("holds placements ≤ publishes, and names a placement without a publish", () => {
    expect(
      judgeCounters(
        { publishes: 10, placements: 4, renders: 2 },
        { publishes: 30, placements: 20, renders: 6 },
      ),
    ).toEqual([]);
    expect(
      judgeCounters(
        { publishes: 10, placements: 4, renders: 2 },
        { publishes: 12, placements: 7, renders: 2 },
      ),
    ).toEqual(["the bar was placed 3 times for 2 publishes — a placement without a publish"]);
  });
});
