// MK-6, PK-9 — the pure judges of testing/smoke-more.ts: More in Plugins at the header band's right end by §8's numbers
// (BD-2, 2026-12-05; it was a pill at the board's foot), the pegboard switch taking an object off the board and hanging it
// again (PEG), the Essential pack's mat on its picture (PICTURES), and Put one on the desk laying one in the middle of
// the view, selected, one ⌘Z from gone (LAY; it read RISE, the board risen by Show on the pegboard). The rows are held in
// the product: smoke:canvas's MORE, PEG and PICTURES and smoke:market's LAY (desk-gates rows 17 and 37); here every
// expression they send the window is compiled, and the two that find a mat by its name are run over a page of mats.
import type { BrowserWindow } from "electron";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cssUrl,
  ESSENTIAL_NOTE,
  ESSENTIAL_PICTURE,
  handsOver,
  judgeLay,
  judgeMatPicture,
  judgeMore,
  judgePeg,
  judgePlace,
  type LaySeen,
  MORE,
  MORE_READS,
  matAt,
  PACKS,
  PACKS_WORDS,
  type PictureLoaded,
  POPUP,
  type Point,
  pillAt,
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

describe("PEG — On the pegboard off takes the object off the board, on hangs it again", () => {
  const type = ESSENTIAL_NOTE.type;

  it("passes the switch off with the board hanging no Note, and on with it hanging one", () => {
    expect(judgePeg(type, { checked: false, hung: false }, { checked: true, hung: true })).toEqual(
      [],
    );
  });

  it("says once that no switch stood, and reads no further", () => {
    expect(judgePeg(type, { checked: null, hung: true }, { checked: null, hung: true })).toEqual([
      'the band showed no "On the pegboard" switch',
    ]);
  });

  it("names a switch that did not move and a board that did not follow it", () => {
    expect(judgePeg(type, { checked: true, hung: true }, { checked: false, hung: false })).toEqual([
      "the switch did not turn off",
      "the board still hangs desk.note with it off",
      "the switch did not turn back on",
      "the board does not hang desk.note again with it on",
    ]);
  });
});

describe("PICTURES — the Essential pack's mat on its picture, each file loaded at its size", () => {
  const file = (over: Partial<PictureLoaded> = {}): PictureLoaded => ({
    named: 'url("vibefield-plugin://vibefield.essential/mat-day.webp")',
    url: "vibefield-plugin://vibefield.essential/mat-day.webp",
    loaded: true,
    w: 1856,
    h: 460,
    ...over,
  });

  it("reads the address out of a stylesheet's url(…), quoted or not", () => {
    expect(cssUrl('url("vibefield-plugin://a/b.webp")')).toBe("vibefield-plugin://a/b.webp");
    expect(cssUrl(" url('x://y') ")).toBe("x://y");
    expect(cssUrl("url(x://y)")).toBe("x://y");
    expect(cssUrl("")).toBeNull();
    expect(cssUrl("none")).toBeNull();
    expect(cssUrl('url("")')).toBeNull();
  });

  it("passes the mat on its picture, day and night loaded at 1856 × 460 through the app's scheme", () => {
    expect(ESSENTIAL_PICTURE).toEqual({ w: 1856, h: 460 });
    expect(judgeMatPicture({ ground: "picture", day: file(), night: file() })).toEqual([]);
  });

  it("names no mat, a mat on its fill, a file not named, from the web or a file, not loaded, or the wrong size", () => {
    expect(judgeMatPicture(null)).toEqual(['no "Essential pack" mat stood among the packs']);
    expect(
      judgeMatPicture({
        ground: "ready",
        day: file({ named: "", url: null, loaded: false, w: 0, h: 0 }),
        night: file({ url: "https://example.test/n.webp", w: 928, h: 230 }),
      }),
    ).toEqual([
      "the Essential pack's mat stands on ready, not its picture",
      'the mat names no day picture ("")',
      "the night picture comes from https:",
      "the night picture is 928 × 230, not 1856 × 460",
    ]);
    expect(
      judgeMatPicture({
        ground: "picture",
        day: file({ url: "file:///tmp/d.webp", loaded: false, w: 0, h: 0 }),
        night: file(),
      }),
    ).toEqual(["the day picture comes from file:", "the day picture did not load"]);
  });
});

describe("LAY — Put one on the desk", () => {
  const type = "vibefield.example.desk-clock";
  /** the object laid in the middle of a 1180 × 760 view: its brackets 6 out on every side */
  const laid: LaySeen = {
    popupOpen: false,
    note: null,
    view: "canvas",
    laid: 1,
    selected: 1,
    box: { x0: 529, y0: 319, x1: 651, y1: 441 },
    deskView: { width: 1180, height: 760 },
    undone: 0,
  };

  it("passes Plugins folded, one laid in the middle of the view and selected, and ⌘Z taking it back", () => {
    expect(judgeLay(laid, type)).toEqual([]);
    expect(judgeLay({ ...laid, undone: null }, type)).toEqual([]);
  });

  it("names a popup that stayed with what the band said, a frame left on Godview, and ⌘Z that left it", () => {
    expect(
      judgeLay(
        { ...laid, popupOpen: true, note: "This desk is read-only", view: "godview", undone: 1 },
        type,
      ),
    ).toEqual([
      'Plugins did not fold (the band says "This desk is read-only")',
      "the frame stayed on godview, not Canvas",
      `⌘Z left 1 ${type} more than before, not 0`,
    ]);
  });

  it("names none laid, or two, and reads no selection of what was not laid one", () => {
    expect(judgeLay({ ...laid, laid: 0, selected: 0, box: null }, type)).toEqual([
      `0 ${type} laid, not 1`,
    ]);
    expect(judgeLay({ ...laid, laid: 2, selected: 2 }, type)).toEqual([`2 ${type} laid, not 1`]);
  });

  it("names the laid one not selected, or selected away from the middle of the view", () => {
    expect(judgeLay({ ...laid, selected: 0, box: null }, type)).toEqual([
      "0 selected, not the one laid",
    ]);
    expect(judgeLay({ ...laid, box: { x0: 100, y0: 100, x1: 222, y1: 222 } }, type)).toEqual([
      "the laid object's centre is (161, 161), not the view's (590, 380)",
    ]);
  });
});

describe("the reads the rows send the window", () => {
  it("each compiles as JavaScript", () => {
    for (const [name, expression] of Object.entries(MORE_READS))
      expect(() => new Function(`return (${expression});`), name).not.toThrow();
  });

  it("find the popup, its body and its band by their names, and an act by its words", () => {
    expect(POPUP).toBe('[role="dialog"][aria-label="Plugins"]');
    expect(PACKS).toBe('[role="dialog"][aria-label="Plugins"] [aria-label="Packs"]');
    expect(PACKS_WORDS.lay).toBe("Put one on the desk");
    expect(PACKS_WORDS.onPegboard).toBe("On the pegboard");
  });

  /** A page of mats as the popup draws them (`PackMat.tsx`): a slot each, its mat named, a pill on one. */
  function page() {
    const element = (
      tag: string,
      attributes: Record<string, string>,
      classes: string[],
      text = "",
      children: unknown[] = [],
      box = { left: 10, top: 20, width: 100, height: 40 },
    ) => ({
      tagName: tag.toUpperCase(),
      textContent: text,
      children,
      classList: { contains: (c: string) => classes.includes(c) },
      getAttribute: (name: string) => attributes[name] ?? null,
      getClientRects: () => [box],
      scrollIntoView: () => undefined,
      getBoundingClientRect: () => box,
      querySelector: (selector: string) =>
        selector === ":scope > button.vf-pack-pill"
          ? ((children as { classList: { contains(c: string): boolean }; tagName: string }[]).find(
              (c) => c.tagName === "BUTTON" && c.classList.contains("vf-pack-pill"),
            ) ?? null)
          : null,
    });
    const essential = element("fieldset", { "aria-label": "Essential pack" }, ["vf-pack-mat"]);
    const clock = element(
      "button",
      { "aria-label": "Desk clock, not installed" },
      ["vf-pack-mat"],
      "Desk clock",
      [],
      { left: 300, top: 200, width: 302, height: 184 },
    );
    const pill = element("button", {}, ["vf-pack-pill"], "Install", [], {
      left: 520,
      top: 210,
      width: 70,
      height: 24,
    });
    const slots = [
      element("div", {}, ["vf-pack-slot"], "", [essential]),
      element("div", {}, ["vf-pack-slot"], "", [clock, pill]),
    ];
    const document = {
      querySelectorAll: (selector: string) => {
        if (selector.endsWith("button[aria-label]")) return [clock];
        if (selector.endsWith(".vf-pack-slot")) return slots;
        return [];
      },
    };
    return (expression: string): unknown =>
      new Function("document", `return (${expression});`)(document);
  }

  it("find a mat by its name, had or not, and its pill by its words", () => {
    const run = page();
    expect(run(matAt("Desk clock"))).toEqual({ x: 451, y: 292 });
    expect(run(matAt("Desk dial"))).toBeNull();
    expect(run(pillAt("Desk clock", "Install"))).toEqual({ x: 555, y: 222 });
    expect(run(pillAt("Desk clock", "Update"))).toBeNull();
    expect(run(pillAt("Essential pack", "Install"))).toBeNull();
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
