// @vitest-environment node
/**
 * DK-11 — WHERE THE SELECTION BAR STANDS, AND WHERE ITS MENU HANGS (field/desk/bar/bar-geometry.ts; DESIGN.md §8 "The
 * selection bar" — Place; "More, and a choice's menu"; §10 "The mat's places"; R7; OM-D6). At the default window (1180 × 780): centred over the
 * brackets with its foot 10 above them; 10 below them when its top would cross the safe top (94), clamped there; 16
 * from each side; its top never below 660; no bar for a selection wholly off-screen. The small menu: centred on
 * the button that opened it, 16 from the sides, 8 off the bar on the side away from the object, on the other where it does
 * not fit; when it fits neither way it scrolls, clamped between 94 and the line's reserve (700). The sides were 42
 * — the notch's 26 + 16 — until the edges left the frame (HN-8). Item 550 (2026-11-18): over an object at work the
 * foot clears its marks, (three strokes' reach + 9) × the marks' scale, and an object with no mark keeps this place.
 */
import { describe, expect, it } from "vitest";
import {
  AT_WORK_BAR_REACH,
  atWorkBarClear,
  atWorkInkScale,
  atWorkReach,
} from "../src/field/desk/at-work/at-work-model";
import {
  BAR,
  HAND,
  hangMenu,
  offScreen,
  placeBar,
  placeHand,
  type ScreenBox,
  type ViewSize,
} from "../src/field/desk/bar/bar-geometry";
import { BAR_MOTION, barMotion, swapAt, travelTransition } from "../src/field/desk/bar/bar-motion";
import { DESK_HOLD } from "../src/field/desk/desk-layer";

const view = { width: 1180, height: 780 };
const one = (box: { x0: number; y0: number; x1: number; y1: number }) => ({ box, count: 1, view });

describe("where the selection bar stands (R7)", () => {
  it("centred over the brackets, its foot 10 above them", () => {
    expect(placeBar(one({ x0: 400, y0: 300, x1: 600, y1: 450 }), 260)).toEqual({
      x: 370,
      y: 300 - 10 - 40,
      below: false,
    });
  });

  it("10 BELOW the brackets when its top would cross the safe top (94) — and clamped at 94 there", () => {
    // the bar above would stand at 140 - 50 = 90 < 94
    expect(placeBar(one({ x0: 400, y0: 140, x1: 600, y1: 300 }), 260)).toMatchObject({
      y: 310,
      below: true,
    });
    // an object under the head: flipped below, its top at the safe top, never higher
    expect(placeBar(one({ x0: 400, y0: 20, x1: 600, y1: 60 }), 260)).toMatchObject({
      y: BAR.safeTop,
      below: true,
    });
    expect(BAR.safeTop).toBe(94);
  });

  it("kept 16 from each side, whatever the selection's x — no notch to clear since HN-8", () => {
    expect(BAR.sides).toBe(16);
    expect(placeBar(one({ x0: -100, y0: 300, x1: 60, y1: 400 }), 260)?.x).toBe(16);
    expect(placeBar(one({ x0: 1100, y0: 300, x1: 1300, y1: 400 }), 260)?.x).toBe(1180 - 16 - 260);
  });

  it("its top never lower than 660 — its foot 8 above the line's top (708)", () => {
    // a tall selection: no room above (top 60 - 50 < 94), below it would be 790: clamped at 660
    expect(placeBar(one({ x0: 400, y0: 60, x1: 600, y1: 780 }), 260)).toMatchObject({
      y: 660,
      below: true,
    });
    expect(780 - BAR.lowest).toBe(660);
  });

  it("no bar with nothing selected, no box drawn, or the selection wholly off-screen", () => {
    expect(placeBar({ box: null, count: 1, view }, 260)).toBeNull();
    expect(placeBar({ box: { x0: 1, y0: 1, x1: 2, y1: 2 }, count: 0, view }, 260)).toBeNull();
    expect(placeBar(one({ x0: -300, y0: 300, x1: -10, y1: 400 }), 260)).toBeNull();
    expect(placeBar(one({ x0: 300, y0: 800, x1: 500, y1: 900 }), 260)).toBeNull();
    // a sliver on screen keeps its bar
    expect(placeBar(one({ x0: -300, y0: 300, x1: 4, y1: 400 }), 260)).not.toBeNull();
  });
});

describe("THE WORDS BAR stands at the sheet's edge, off the writing (V7; DESIGN.md §8 'The words bar' — Place; B, 2026-11-25)", () => {
  // a tall sheet's brackets (6 out of the sheet), and words selected on its lines, one line 26 tall every 30
  const SHEET = { x0: 400, y0: 200, x1: 700, y1: 560 };
  const line = (n: number, x0 = 430, x1 = 520) => ({ x0, y0: 220 + 30 * n, x1, y1: 246 + 30 * n });
  const FIRST = line(0);
  const MIDDLE = line(5, 480, 640);
  const LAST = line(10, 430, 600);
  const W = 300;
  const words = (sheet: typeof SHEET, across: typeof FIRST) => ({
    box: sheet,
    across,
    count: 1,
    view,
  });

  it("a FIRST-line selection: the bar's foot 10 above the sheet's brackets, centred over the words", () => {
    expect(placeBar(words(SHEET, FIRST), W)).toEqual({
      x: 475 - W / 2,
      y: 200 - 10 - 40,
      below: false,
    });
  });

  it("a LAST-line selection: the same height — the sheet's edge, never the line above the words", () => {
    expect(placeBar(words(SHEET, LAST), W)).toEqual({ x: 515 - W / 2, y: 150, below: false });
  });

  it("a MIDDLE line of a tall sheet: several lines from the words (the accepted cost), centred over them", () => {
    const at = placeBar(words(SHEET, MIDDLE), W);
    expect(at).toEqual({ x: 560 - W / 2, y: 150, below: false });
    expect(MIDDLE.y0 - ((at?.y ?? 0) + BAR.height)).toBe(180);
  });

  it("a sheet at the SAFE TOP: flipped 10 below the sheet's foot, as over objects — not below the words", () => {
    const high = { x0: 400, y0: 120, x1: 700, y1: 480 };
    const first = { x0: 430, y0: 140, x1: 520, y1: 166 };
    expect(placeBar(words(high, first), W)).toEqual({ x: 475 - W / 2, y: 480 + 10, below: true });
  });

  it("a selection near the view's side: kept 16 in, as today (the clamp reads the words' centre)", () => {
    const left = { x0: 0, y0: 200, x1: 300, y1: 560 };
    expect(placeBar(words(left, { x0: 20, y0: 220, x1: 60, y1: 246 }), W)?.x).toBe(BAR.sides);
    const right = { x0: 900, y0: 200, x1: 1180, y1: 560 };
    expect(placeBar(words(right, { x0: 1120, y0: 220, x1: 1170, y1: 246 }), W)?.x).toBe(
      view.width - BAR.sides - W,
    );
  });

  it("for EVERY one of them the bar's box and the sheet's box do not overlap: it never stands over the writing", () => {
    const high = { x0: 400, y0: 120, x1: 700, y1: 480 };
    const cases: [typeof SHEET, typeof FIRST][] = [
      [SHEET, FIRST],
      [SHEET, MIDDLE],
      [SHEET, LAST],
      [high, { x0: 430, y0: 140, x1: 520, y1: 166 }],
      [
        { x0: 0, y0: 200, x1: 300, y1: 560 },
        { x0: 20, y0: 220, x1: 60, y1: 246 },
      ],
      [
        { x0: 900, y0: 200, x1: 1180, y1: 560 },
        { x0: 1120, y0: 220, x1: 1170, y1: 246 },
      ],
    ];
    for (const [sheet, across] of cases) {
      const at = placeBar(words(sheet, across), W);
      if (at === null) throw new Error("no bar");
      const clear = at.y + BAR.height <= sheet.y0 || at.y >= sheet.y1;
      expect(clear, JSON.stringify({ sheet, at })).toBe(true);
    }
  });

  it("with no `across` it is the objects' bar, centred over its box as before", () => {
    expect(placeBar(one(SHEET), W)).toEqual({ x: 550 - W / 2, y: 150, below: false });
  });
});

describe('where the small menu hangs (OM-D6; §8 "More, and a choice\'s menu")', () => {
  const MORE = { x: 560, width: 32 };
  const menu = { width: 220, height: 150 };

  it("centred on the button that opened it, and kept 16 from the sides", () => {
    expect(hangMenu({ y: 400, below: false }, MORE, menu, view).x).toBe(576 - 110);
    expect(hangMenu({ y: 400, below: false }, { x: 20, width: 32 }, menu, view).x).toBe(16);
    expect(hangMenu({ y: 400, below: false }, { x: 1120, width: 32 }, menu, view).x).toBe(
      1180 - 16 - 220,
    );
  });

  it("on the side of the bar AWAY from the object: above a bar that stands over it, below one that stands under it, 8 off", () => {
    expect(hangMenu({ y: 400, below: false }, MORE, menu, view)).toEqual({
      x: 466,
      y: 400 - 8 - 150,
      up: true,
      height: 150,
      scroll: false,
    });
    expect(hangMenu({ y: 400, below: true }, MORE, menu, view)).toEqual({
      x: 466,
      y: 400 + BAR.height + 8,
      up: false,
      height: 150,
      scroll: false,
    });
  });

  it("on the other side where it does not fit there: never over the safe top, never past the line's reserve", () => {
    expect(hangMenu({ y: 200, below: false }, MORE, menu, view)).toMatchObject({
      up: false,
      y: 200 + BAR.height + 8,
    });
    expect(hangMenu({ y: 560, below: true }, MORE, menu, view)).toMatchObject({
      up: true,
      y: 560 - 8 - 150,
    });
  });

  it("fitting neither way it takes the roomier side and scrolls inside it", () => {
    const tall = { width: 220, height: 900 };
    const room = 780 - BAR.foot - (300 + BAR.height + 8);
    expect(hangMenu({ y: 300, below: false }, MORE, tall, view)).toEqual({
      x: 466,
      y: 300 + BAR.height + 8,
      up: false,
      height: room,
      scroll: true,
    });
    // ends where the line's reserve begins
    expect(300 + BAR.height + 8 + room).toBe(780 - BAR.foot);
  });

  it("in hand the bar stands under the head: its menu opens down, whatever it is told of `below`", () => {
    expect(hangMenu({ y: 64, below: false }, MORE, menu, view, "down")).toMatchObject({
      up: false,
      y: 64 + BAR.height + 8,
    });
  });
});

// DK-12 — THE TOOLS IN HAND (§8 "Tools in hand"; R13; ICE I20): under the head, top y 64 (centre 84), centred on the
// window; the held object's reading fit keeps 116 above it (the bar's foot, 104, + 12) and 100 below (the line's 88 +
// 12); the travel 560 ms on the island curve, the cross-fade its last 120 ms; reduced motion a fade only, halved.
describe("where the tools in hand stand, and what the layer reserves for them (DK-12)", () => {
  it("under the head — top y 64, its centre 84 — centred on the window, whatever the selection's box", () => {
    expect(placeHand(view, 420)).toEqual({ x: (1180 - 420) / 2, y: 64, below: false });
    expect(HAND.top + BAR.height / 2).toBe(84);
    // a window narrower than the bar and its sides keeps 16 from the left
    expect(placeHand({ width: 400, height: 780 }, 420).x).toBe(16);
  });

  it("the layer keeps 116 above the held object (the bar's foot and 12) and 100 below it (the line's 88 and 12), the travel 560", () => {
    expect(DESK_HOLD).toEqual({ top: 116, band: 100, travelMs: 560 });
    expect(DESK_HOLD.top).toBe(HAND.top + BAR.height + 12);
    expect(DESK_HOLD.band).toBe(88 + 12);
  });

  it("travels on the island curve over the anchor's travel; the cross-fade is its last 120 ms — reduced, a fade only, halved", () => {
    expect(travelTransition(560)).toBe("transform 560ms var(--vf-ease-island)");
    expect(BAR_MOTION).toMatchObject({ swapMs: 120, travels: true });
    expect(swapAt(BAR_MOTION, 560)).toBe(440);
    expect(swapAt(BAR_MOTION, 80)).toBe(0); // a travel shorter than the cross-fade swaps at once
    expect(barMotion(true)).toMatchObject({ swapMs: 60, travels: false });
    // the small menu: in over 220, out over 120, from its button; reduced, half of each and a fade
    expect(BAR_MOTION).toMatchObject({ menuMs: 220, contentOutMs: 120, grows: true });
    expect(barMotion(true)).toMatchObject({ menuMs: 110, contentOutMs: 60, grows: false });
  });
});

// Item 550 (2026-11-18) — OVER AN OBJECT AT WORK (DESIGN.md §8 "The selection bar", Place): while any selected object is
// at work the foot stands (AT_WORK_BAR_REACH + 9) × the marks' scale off the selected objects' edge — the reach of
// three strokes whatever the count of agents, measured from inside the brackets' 6 or the union's 10 — and flipped, as
// far below. An object with no mark keeps the place above, number for number: `pnpm still` and the canvas smokes need
// no re-bless.
describe("over an object at work (item 550)", () => {
  const BOX = { x0: 400, y0: 300, x1: 600, y1: 450 };
  const several = (box: ScreenBox) => ({ box, count: 2, view });

  /** The place as bar-geometry.ts computed it before item 550, line for line: what the no-mark path is held to. */
  function landedPlace(
    anchor: { readonly box: ScreenBox | null; readonly count: number; readonly view: ViewSize },
    width: number,
  ) {
    const { box, view: size } = anchor;
    if (box === null || anchor.count === 0 || offScreen(box, size)) return null;
    const lo = BAR.sides;
    const hi = size.width - BAR.sides - width;
    const x = Math.min(Math.max((box.x0 + box.x1) / 2 - width / 2, lo), Math.max(lo, hi));
    const lowest = size.height - BAR.lowest;
    let y = box.y0 - BAR.above - BAR.height;
    let below = false;
    if (y < BAR.safeTop) {
      y = Math.max(box.y1 + BAR.above, BAR.safeTop);
      below = true;
    }
    return { x, y: Math.min(y, Math.max(BAR.safeTop, lowest)), below };
  }

  it("keeps today's place with no mark, number for number: the cases above with a clearance of 0, and 200 boxes", () => {
    expect(placeBar(one(BOX), 260, 0)).toEqual({ x: 370, y: 300 - 10 - 40, below: false });
    expect(placeBar(one({ x0: 400, y0: 140, x1: 600, y1: 300 }), 260, 0)).toMatchObject({
      y: 310,
      below: true,
    });
    expect(placeBar(one({ x0: 400, y0: 20, x1: 600, y1: 60 }), 260, 0)).toMatchObject({
      y: BAR.safeTop,
      below: true,
    });
    expect(placeBar(one({ x0: -100, y0: 300, x1: 60, y1: 400 }), 260, 0)?.x).toBe(16);
    expect(placeBar(one({ x0: 1100, y0: 300, x1: 1300, y1: 400 }), 260, 0)?.x).toBe(
      1180 - 16 - 260,
    );
    expect(placeBar(one({ x0: 400, y0: 60, x1: 600, y1: 780 }), 260, 0)).toMatchObject({
      y: 660,
      below: true,
    });
    expect(placeBar({ box: null, count: 1, view }, 260, 0)).toBeNull();
    expect(placeBar({ box: { x0: 1, y0: 1, x1: 2, y1: 2 }, count: 0, view }, 260, 0)).toBeNull();
    expect(placeBar(one({ x0: -300, y0: 300, x1: -10, y1: 400 }), 260, 0)).toBeNull();
    // 200 boxes across the window and past its edges, one object and several, many widths
    for (let i = 0; i < 200; i += 1) {
      const x0 = ((i * 97) % 1400) - 110;
      const y0 = ((i * 53) % 900) - 60;
      const box = { x0, y0, x1: x0 + 8 + ((i * 31) % 420), y1: y0 + 8 + ((i * 17) % 360) };
      const width = 120 + ((i * 13) % 300);
      for (const anchor of [one(box), several(box)]) {
        expect(placeBar(anchor, width)).toEqual(placeBar(anchor, width, 0));
        expect(placeBar(anchor, width, 0), `box ${i}`).toEqual(landedPlace(anchor, width));
      }
    }
  });

  it("stands the foot (reach + 9) off one object's edge at 100%: 40.171, the brackets' 6 inside it", () => {
    expect(BAR.bracketGap).toBe(6);
    const at = placeBar(one(BOX), 260, atWorkBarClear(atWorkInkScale(1)));
    expect(at?.x).toBe(370);
    expect(at?.below).toBe(false);
    expect(at?.y).toBeCloseTo(300 - (40.171 - 6) - 40, 9);
  });

  it("keeps the marks' scale: 28.12 at 70% and below, 88.376 at 220% and above", () => {
    for (const zoom of [0.4, 0.7]) {
      const at = placeBar(one(BOX), 260, atWorkBarClear(atWorkInkScale(zoom)));
      expect(at?.y, `zoom ${zoom}`).toBeCloseTo(300 - (28.1197 - 6) - 40, 9);
    }
    for (const zoom of [2.2, 3]) {
      const at = placeBar(one(BOX), 260, atWorkBarClear(atWorkInkScale(zoom)));
      expect(at?.y, `zoom ${zoom}`).toBeCloseTo(300 - (88.3762 - 6) - 40, 9);
    }
  });

  it("flips below by the same distance when its top would cross the safe top", () => {
    const at = placeBar(one({ x0: 400, y0: 140, x1: 600, y1: 300 }), 260, atWorkBarClear(1));
    expect(at?.below).toBe(true);
    expect(at?.y).toBeCloseTo(300 + (40.171 - 6), 9);
  });

  it("over several, clears from the union's 10", () => {
    expect(BAR.unionGap).toBe(10);
    const at = placeBar(several(BOX), 260, atWorkBarClear(1));
    expect(at?.y).toBeCloseTo(300 - (40.171 - 10) - 40, 9);
  });

  it("never moves with the count of agents: the clearance reads the marks' scale alone, past every count's reach", () => {
    expect(atWorkBarClear.length).toBe(1);
    expect(atWorkReach(1)).toBeLessThan(atWorkReach(3));
    for (const n of [1, 2, 3, 4, 5]) {
      // each count's own strokes lie inside the one clearance the bar stands at
      expect(atWorkReach(n) + 9, `${n} agents`).toBeLessThanOrEqual(atWorkBarClear(1) + 1e-9);
    }
    const at = placeBar(one(BOX), 260, atWorkBarClear(1));
    expect(at?.y).toBeCloseTo(300 - (AT_WORK_BAR_REACH + 9 - 6) - 40, 9);
  });

  it("clears the reach of three strokes, atWorkReach(3) itself — 31.171, never a rounded 31.2", () => {
    expect(AT_WORK_BAR_REACH).toBe(atWorkReach(3));
    expect(AT_WORK_BAR_REACH).toBeCloseTo(31.171, 9);
    expect(atWorkBarClear(1)).toBeCloseTo(AT_WORK_BAR_REACH + 9, 12);
    expect(Math.abs(atWorkBarClear(1) - 40.2)).toBeGreaterThan(0.01);
  });

  it("never stands nearer than 10 above the brackets, whatever the clearance", () => {
    expect(placeBar(one(BOX), 260, 5)).toEqual(landedPlace(one(BOX), 260));
    expect(placeBar(several(BOX), 260, 15)).toEqual(landedPlace(several(BOX), 260));
  });
});
