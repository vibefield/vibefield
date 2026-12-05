// MK-6 — More in Plugins' and the board's rise's pure judges (testing/smoke-more.ts): More in
// Plugins at the header band's right end by §8's numbers (BD-2, 2026-12-05; it was a pill at the
// board's foot), and the board risen after an install on the set's first category with its first
// object ICE's focus. The rows are held in the product: smoke:canvas's MORE and smoke:market's
// RISE (desk-gates rows 17 and 37).
import type { BrowserWindow } from "electron";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  handsOver,
  judgeMore,
  judgePlace,
  judgeRise,
  MORE,
  type Point,
  type RiseSeen,
} from "../src/testing/smoke-more";

/** the default window's board, 1180 wide edge to edge: its header band 48 from 532 (§8 "The pegboard") */
const DRAWER = { x: 0, w: 1180, p: 1, header: { y: 532, h: 48 } };
/** More in Plugins where BD-2 stands it: its right edge 28 in from the board's, on the band's centre line */
const at = (over: Partial<{ x0: number; y0: number; x1: number; y1: number }> = {}) => ({
  rect: { x0: 1000, y0: 540, x1: 1152, y1: 572, ...over },
});

describe("MORE — More in Plugins at the header band's right end (BD-2)", () => {
  it("passes More as §8 draws it: 32 tall, 28 in from the board's end, on the band's centre line", () => {
    expect(judgeMore(at(), DRAWER)).toEqual([]);
    expect(MORE).toEqual({ words: "More in Plugins", height: 32, end: 28 });
  });

  it("names a missing drawer and a missing More", () => {
    expect(judgeMore(at(), null)).toEqual(["the tray drew no drawer"]);
    expect(judgeMore(null, DRAWER)).toEqual([
      'no "More in Plugins" stood at the header band\'s right end',
    ]);
  });

  it("names its height, its end and its centre line, each off", () => {
    expect(judgeMore(at({ x1: 1140, y0: 536, y1: 572 }), DRAWER)).toEqual([
      "More in Plugins is 36 tall, not 32",
      "More in Plugins ends at 1140, not 1152 (28 in from the board's end)",
      "More in Plugins' centre line is at 554, not the band's 556",
    ]);
  });

  it("follows today's narrower drawer: its end 28 in from that board's", () => {
    const drawer = { x: 30, w: 1120, p: 1, header: { y: 420.5, h: 48 } };
    expect(judgeMore({ rect: { x0: 970, y0: 428.5, x1: 1122, y1: 460.5 } }, drawer)).toEqual([]);
  });

  it('reads a drawn one: shown, wearing `plugin` and a chevron for its "…" — each red tagged MORE', () => {
    expect(judgePlace(null, DRAWER)).toEqual([
      'MORE: no "More in Plugins" stood at the header band\'s right end',
    ]);
    expect(judgePlace(null, null)).toEqual(["MORE: the tray drew no drawer"]);
    const drawn = { ...at(), shown: false, focused: false, glyph: false, chevron: false };
    expect(judgePlace(drawn, DRAWER)).toEqual([
      "MORE: More in Plugins stood hidden with the board out",
      "MORE: More in Plugins wears no `plugin` glyph",
      'MORE: More in Plugins wears no chevron for its "…"',
    ]);
    expect(judgePlace({ ...drawn, shown: true, glyph: true, chevron: true }, DRAWER)).toEqual([]);
  });
});

describe("RISE — the board after Show on the pegboard", () => {
  const first = { type: "vibefield.example.desk-clock", category: "things" };
  const risen: RiseSeen = {
    popupOpen: false,
    boardOpen: true,
    category: "things",
    focused: first.type,
    boardHasKeyboard: true,
    ring: true,
    view: "canvas",
  };

  it("passes the board on the set's first category, its first object focused and ringed", () => {
    expect(judgeRise(risen, first)).toEqual([]);
  });

  it("names a popup left standing, a frame left on Godview, and a board that never rose", () => {
    const left = { ...risen, popupOpen: true, view: "godview", boardOpen: false };
    expect(judgeRise(left, first)).toEqual([
      "the popup did not fold",
      "the frame stayed on godview, not Canvas (MK-E14)",
      "the board did not rise",
    ]);
  });

  it("names the wrong category, the wrong focus, no keyboard and no ring", () => {
    expect(
      judgeRise(
        {
          ...risen,
          category: "",
          focused: "desk.note",
          boardHasKeyboard: false,
          ring: false,
        },
        first,
      ),
    ).toEqual([
      'the board rose on "", not things',
      `ICE's focus is "desk.note", not the set's first ${first.type}`,
      "the board did not hold the keyboard",
      "no ring stood over the focused object",
    ]);
  });
});

// 2026-11-30 — A PRESS WAITS FOR ITS TARGET TO HOLD STILL (`atRest`). smoke:market's RISE and REMOVE pressed the
// popup's switch 40 to 90 ms after measuring it, while the popup was still coming in (260 ms), and CARRY the pill on a
// board still sliding: the down missed, or landed and the up did not, and the row read the popup's opening state.
describe("atRest — a press waits for its target to hold still", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /** A window whose page answers each measure with the next of `reads` (the last one again once they run out). */
  const windowOf = (reads: readonly (Point | null)[]) => {
    let asked = 0;
    const sent: { type: string; x: number; y: number }[] = [];
    const win = {
      webContents: {
        executeJavaScript: async () => {
          const read = reads[Math.min(asked, reads.length - 1)] ?? null;
          asked += 1;
          return read;
        },
        sendInputEvent: (event: { type: string; x: number; y: number }) => {
          sent.push({ type: event.type, x: event.x, y: event.y });
        },
      },
    } as unknown as BrowserWindow;
    return { hands: handsOver(win, undefined), sent, asked: () => asked };
  };
  /** `work` run to its end with every timer it waits on fired at once. */
  const settled = async <T>(work: Promise<T>): Promise<T> => {
    await vi.runAllTimersAsync();
    return work;
  };

  it("answers the first point two reads agree on", async () => {
    vi.useFakeTimers();
    const moving = windowOf([
      { x: 600, y: 58 },
      { x: 604, y: 44 },
      { x: 606, y: 38 },
      { x: 606, y: 38 },
      { x: 0, y: 0 },
    ]);
    expect(await settled(moving.hands.atRest("measure"))).toEqual({ x: 606, y: 38 });
    expect(moving.asked()).toBe(4);
  });

  it("pressWords presses where the control came to rest, never where it was first measured", async () => {
    vi.useFakeTimers();
    const moving = windowOf([
      { x: 600, y: 58 },
      { x: 606, y: 38 },
      { x: 606, y: 38 },
    ]);
    expect(await settled(moving.hands.pressWords(".popup", ["Installed"]))).toBe(true);
    expect(moving.sent).toEqual([
      { type: "mouseMove", x: 606, y: 38 },
      { type: "mouseDown", x: 606, y: 38 },
      { type: "mouseUp", x: 606, y: 38 },
    ]);
  });

  it("answers null at once where nothing is measured, and null if the target goes while it waits", async () => {
    vi.useFakeTimers();
    const none = windowOf([null]);
    expect(await settled(none.hands.atRest("measure"))).toBeNull();
    expect(none.asked()).toBe(1);
    expect(await settled(none.hands.pressWords(".popup", ["Installed"]))).toBe(false);
    const gone = windowOf([{ x: 1, y: 1 }, null]);
    expect(await settled(gone.hands.atRest("measure"))).toBeNull();
  });

  it("gives its last read after two seconds of a target that never holds still", async () => {
    vi.useFakeTimers();
    const restless = windowOf(Array.from({ length: 60 }, (_, i) => ({ x: i, y: i })));
    expect(await settled(restless.hands.atRest("measure"))).toEqual({ x: 40, y: 40 });
    expect(restless.asked()).toBe(41);
  });
});
