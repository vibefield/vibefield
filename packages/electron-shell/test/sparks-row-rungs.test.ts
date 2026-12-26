/**
 * SA-13 (2026-12-26) — smoke:godview's rungs over the sparks' row and a spark's chat (testing/sparks-row-rungs.ts): their
 * judges, handed a window as it should be and then one broken thing at a time, since the rungs themselves run in a real
 * window at a landing alone. And what the page's readers name is held to what the field ships: a name that moved would
 * leave a rung waiting for something nothing draws.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ASKS_MOST,
  type Box,
  CHAT_PLACE,
  chatPlaceIn,
  type DragRegion,
  EAR_HEARD,
  EAR_ON,
  holdBar,
  holdUnderSettings,
  judgeBarDrag,
  judgeBarRow,
  judgeCaretAt,
  judgeFolded,
  judgeGivenBack,
  judgeInChat,
  judgeKeptCaret,
  judgeOpened,
  judgeUnderSettings,
  type Page,
  READ_BAR,
  READ_CHAT,
  regionAt,
  type SparkChatSeen,
  type TitleBarSeen,
} from "../src/testing/sparks-row-rungs";

const read = (path: string): string => readFileSync(resolve(import.meta.dirname, path), "utf8");

const VELA = "sp-vela0001";
const JUNO = "sp-juno0001";
const WINDOW = { width: 1180, height: 752 };

type Small = NonNullable<SparkChatSeen["small"]>;

/** Vela's chat open over a view, "carryon" and the caret in its message; `over` breaks one thing of it. */
const open = (over: Partial<SparkChatSeen> = {}, small: Partial<Small> = {}): SparkChatSeen => ({
  view: "canvas",
  window: WINDOW,
  small: {
    spark: VELA,
    open: true,
    reach: true,
    shown: true,
    box: chatPlaceIn(WINDOW, false),
    draft: "carryon",
    caret: 7,
    ...small,
  },
  chat: null,
  composers: 1,
  keyboard: "the message",
  inUse: true,
  ...over,
});

/** The same chat folded behind its star. */
const folded = (over: Partial<SparkChatSeen> = {}, small: Partial<Small> = {}): SparkChatSeen =>
  open({ keyboard: "nothing", ...over }, { open: false, reach: false, shown: false, ...small });

describe("a star opens its spark's chat over the view", () => {
  const want = { spark: VELA, draft: "carryon", bar: false };

  it("passes the chat in its place, its message as it was left and the caret in it", () => {
    expect(judgeOpened(open(), want)).toEqual([]);
  });

  it.each<[string, SparkChatSeen, RegExp]>([
    ["no chat at all", open({ small: null }), /opened no chat/],
    ["one still folded", folded(), /opened no chat/],
    ["another spark's", open({}, { spark: JUNO }), /sp-juno0001's, not sp-vela0001's/],
    ["one that can't be seen", open({}, { shown: false }), /can't be seen or reached/],
    ["one out of reach", open({}, { reach: false }), /can't be seen or reached/],
    ["a message that lost its words", open({}, { draft: "" }), /holds "", not "carryon"/],
    ["the caret left on the page", open({ keyboard: "nothing" }), /keyboard is with nothing/],
    ["the caret in the chat, and not in its message", open({ keyboard: "the chat" }), /the chat/],
    ["Chat's own composer still there", open({ composers: 2 }), /2 composers/],
  ])("refuses %s", (_, seen, says) => {
    expect(judgeOpened(seen, want)).toEqual([expect.stringMatching(says)]);
  });

  it("refuses one that is not where the chat stands, also by its height alone", () => {
    const place = chatPlaceIn(WINDOW, false);
    for (const box of [
      { ...place, left: place.left - 40 },
      { ...place, bottom: WINDOW.height },
      { left: 1134, top: 13, right: 1164, bottom: 43 },
    ])
      expect(judgeOpened(open({}, { box }), want)).toEqual([expect.stringMatching(/it stands at/)]);
  });

  it("wants it higher under the terminals' title bar", () => {
    const box = chatPlaceIn(WINDOW, true);
    expect(judgeOpened(open({}, { box }), { ...want, bar: true })).toEqual([]);
    expect(judgeOpened(open(), { ...want, bar: true })).toHaveLength(1);
  });
});

describe("where the open chat stands", () => {
  it("is 640 tall, and shorter in a low window: 376 in the smallest one", () => {
    const tall = chatPlaceIn({ width: 1440, height: 900 }, false);
    expect(tall).toEqual({ left: 984, top: 56, right: 1424, bottom: 696 });
    const low = chatPlaceIn({ width: 920, height: 520 }, false);
    expect(low.bottom - low.top).toBe(376);
  });

  it("is what small-chat-shell.css says", () => {
    const css = read("../../field-app/src/frame/sparks/small-chat-shell.css");
    const rule = (selector: string): string =>
      css.slice(css.indexOf(`\n${selector} {`)).split("}")[0] ?? "";
    const place = rule(".vf-small-chat-shell");
    expect(place).toContain(`\n  top: ${CHAT_PLACE.top}px;`);
    expect(place).toContain(`\n  right: ${CHAT_PLACE.right}px;`);
    expect(place).toContain(`\n  width: ${CHAT_PLACE.width}px;`);
    expect(place).toContain(
      `\n  height: min(${CHAT_PLACE.height}px, calc(100% - ${CHAT_PLACE.leaves}px));`,
    );
    expect(rule(".vf-small-chat-shell[data-bar]")).toContain(`\n  top: ${CHAT_PLACE.barTop}px;`);
  });
});

describe("Open in Chat hands Chat the thread, message and all", () => {
  const want = { spark: VELA, draft: "carryon" };
  const inChat = (over: Partial<SparkChatSeen> = {}): SparkChatSeen =>
    open({
      view: "assistant",
      small: null,
      chat: { spark: VELA, draft: "carryon" },
      keyboard: "nothing",
      ...over,
    });

  it("passes Chat on that spark with the word in its composer", () => {
    expect(judgeInChat(inChat(), want)).toEqual([]);
  });

  it.each<[string, SparkChatSeen, RegExp]>([
    ["a window that stayed where it was", inChat({ view: "canvas" }), /shows canvas/],
    ["the chat still over it", inChat({ small: folded().small }), /still stands over/],
    ["no thread", inChat({ chat: null }), /no thread/],
    ["another thread", inChat({ chat: { spark: JUNO, draft: "carryon" } }), /shows sp-juno0001/],
    ["the word gone", inChat({ chat: { spark: VELA, draft: "" } }), /holds "", not "carryon"/],
    ["two composers", inChat({ composers: 2 }), /2 composers/],
  ])("refuses %s", (_, seen, says) => {
    expect(judgeInChat(seen, want)).toEqual([expect.stringMatching(says)]);
  });
});

describe("Esc folds it", () => {
  it("passes a chat kept behind its star, unseen and out of reach", () => {
    expect(judgeFolded(folded())).toEqual([]);
  });

  it.each<[string, SparkChatSeen, RegExp]>([
    ["one still open", folded({}, { open: true }), /still open/],
    ["one still on the screen", folded({}, { shown: true }), /still on the screen/],
    ["one still in reach", folded({}, { reach: true }), /still be reached/],
    ["one that keeps the keyboard", folded({ keyboard: "the message" }), /has the keyboard/],
    ["one taken down with its message", folded({ small: null }), /gone, not folded/],
  ])("refuses %s", (_, seen, says) => {
    expect(judgeFolded(seen)).toEqual([expect.stringMatching(says)]);
  });
});

describe("the caret stays in the chat through ⌘2", () => {
  const want = { spark: VELA, draft: "carryon" };
  const over = (seen: Partial<SparkChatSeen> = {}, small: Partial<Small> = {}): SparkChatSeen =>
    open({ view: "godview", ...seen }, small);

  it("passes terminals that asked for the keyboard and got no key", () => {
    expect(judgeKeptCaret(over(), { asked: 2, keys: 0 }, want)).toEqual([]);
  });

  it("refuses terminals that never asked: nothing was tried, and says when the window was why", () => {
    const silent = { asked: 0, keys: 0 };
    expect(judgeKeptCaret(over(), silent, want)).toEqual([
      expect.stringMatching(/^no terminal asked .* nothing was tried$/),
    ]);
    expect(judgeKeptCaret(over({ inUse: false }), silent, want)).toEqual([
      expect.stringMatching(/^the window is not the one in use, .* nothing was tried$/),
    ]);
  });

  it("refuses a key that ran in a shell, and the caret that went with it", () => {
    const seen = over({ keyboard: "terminal p1" }, { draft: "carry" });
    const problems = judgeKeptCaret(seen, { asked: 1, keys: 2 }, want);
    expect(problems).toEqual([
      expect.stringMatching(/holds "carry", not "carryon"/),
      expect.stringMatching(/keyboard is with terminal p1/),
      expect.stringMatching(/given 2 of the keys/),
    ]);
  });

  it("refuses the keyboard passed to and fro, and a window that never went to Godview", () => {
    expect(judgeKeptCaret(over(), { asked: ASKS_MOST + 1, keys: 0 }, want)).toHaveLength(1);
    expect(judgeKeptCaret(open(), { asked: 1, keys: 0 }, want)).toEqual([
      expect.stringMatching(/shows canvas, not Godview/),
    ]);
  });
});

describe("Esc gives the caret back to the terminal it came from", () => {
  const before = folded({ view: "godview", keyboard: "terminal p2" });

  it("passes the same terminal", () => {
    expect(judgeGivenBack(before, folded({ keyboard: "terminal p2" }))).toEqual([]);
  });

  it("refuses another terminal, nobody, and the spark's star", () => {
    for (const keyboard of ["terminal p1", "nothing", "vf-spark-star vf-sparks-star no-drag"])
      expect(judgeGivenBack(before, folded({ keyboard }))).toHaveLength(1);
  });

  it("refuses a chat that did not fold, and one opened from no terminal", () => {
    expect(judgeGivenBack(before, open({ keyboard: "terminal p2" })).length).toBeGreaterThan(0);
    expect(judgeGivenBack(folded(), folded())).toEqual([
      expect.stringMatching(/no terminal had the keyboard before/),
    ]);
  });
});

describe("Settings over a spark's chat", () => {
  /** Settings has the keyboard, and the chat stands under it as it was. */
  const under = (over: Partial<SparkChatSeen> = {}, small: Partial<Small> = {}): SparkChatSeen =>
    open({ keyboard: "Settings", ...over }, { reach: false, caret: null, ...small });

  it("passes the chat out of reach under it, its message kept", () => {
    expect(judgeUnderSettings(under(), "carryon")).toEqual([]);
  });

  it.each<[string, SparkChatSeen, RegExp]>([
    ["a chat that folded", folded(), /no longer open/],
    ["one that is gone", under({ small: null }), /no longer open/],
    ["Settings that never came", open({}, { reach: false }), /it is with the message/],
    ["Settings without the keyboard", under({ keyboard: "nothing" }), /it is with nothing/],
    ["a chat still in reach", under({}, { reach: true }), /can still be reached/],
    ["a message that lost its words", under({}, { draft: "" }), /holds "", not "carryon"/],
  ])("refuses %s", (_, seen, says) => {
    expect(judgeUnderSettings(seen, "carryon")).toEqual([expect.stringMatching(says)]);
  });

  it("wants the caret back in the message where it stood, not at an end of it, nor on the page", () => {
    const want = { spark: VELA, draft: "carryon", caret: 5 };
    expect(judgeCaretAt(open({}, { caret: 5 }), want)).toEqual([]);
    for (const caret of [0, 7, null])
      expect(judgeCaretAt(open({}, { caret }), want)).toEqual([
        `the caret stands after ${caret} letters of its message, not after 5`,
      ]);
    expect(judgeCaretAt(open({ keyboard: "nothing" }, { caret: 5 }), want)).toEqual([
      expect.stringMatching(/keyboard is with nothing/),
    ]);
  });

  describe("the whole rung", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    /** What a window does wrong: as Settings closes for the `time`th time the keyboard goes to `keyboard`, or the caret to
     * after `caret` letters; `deaf`: ⌘, opens nothing. */
    interface Broken {
      readonly time?: 1 | 2;
      readonly keyboard?: string;
      readonly caret?: number;
      readonly deaf?: boolean;
    }
    /** What the rung says of such a window, on Canvas with Vela pinned: what her message held, or why it is red. */
    const said = async (broken: Broken = {}): Promise<string> => {
      let [chat, settings, closed] = [false, false, 0];
      let [draft, caret, keyboard] = ["", 0, "the message"];
      const page: Page = {
        js: <T>() => Promise.resolve(true as T),
        chat: async () => {
          if (!chat) return folded({}, { draft, caret: null });
          return settings ? under({}, { draft }) : open({ keyboard }, { draft, caret });
        },
        press: () => Promise.reject(new Error("nothing is pressed here")),
        type: async (text) => {
          if (settings || keyboard !== "the message") return;
          draft = draft.slice(0, caret) + text + draft.slice(caret);
          caret += text.length;
        },
        left: () => {
          caret -= 1;
        },
        escape: () => {
          if (!settings) chat = false;
          else {
            settings = false;
            closed += 1;
            if (closed === broken.time) {
              keyboard = broken.keyboard ?? keyboard;
              caret = broken.caret ?? caret;
            }
          }
        },
      };
      const rung = holdUnderSettings(page, { id: VELA, name: "Vela" }, (key) => {
        if (key === "5") chat = true;
        else settings = broken.deaf !== true;
      }).then(
        (held) => JSON.stringify(held),
        (error: Error) => error.message,
      );
      await vi.runAllTimersAsync();
      return await rung;
    };

    it("passes a window that puts each letter where the caret stood", async () => {
      expect(await said()).toBe('["settxle","settxyle"]');
    });

    it("refuses one that leaves the keyboard on the page, the first time or the second", async () => {
      const lost = /keyboard is with nothing/;
      const first = await said({ time: 1, keyboard: "nothing" });
      expect(first).toMatch(/^Esc in Settings, the first time: /);
      expect(first).toMatch(lost);
      const second = await said({ time: 2, keyboard: "nothing" });
      expect(second).toMatch(/^Esc in Settings, the second time: /);
      expect(second).toMatch(lost);
    });

    it("refuses one that puts the caret at the message's end", async () => {
      expect(await said({ time: 1, caret: 6 })).toMatch(
        /stands after 6 letters of its message, not after 4/,
      );
    });

    it("refuses one where ⌘, opens nothing", async () => {
      expect(await said({ deaf: true })).toMatch(/^⌘, over the chat, the first time: /);
    });
  });
});

// ── the title bar ──

const box = (left: number, top: number, width: number, height: number): Box => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
});
const region = (of: string, drag: boolean, at: Box): DragRegion => ({ ...at, of, drag });

/** The bar of a window 1180 wide with two stars in it, its boxes in the order the document has them: the app's strip,
 * Apps and Search, the bar with its grip and buttons, the panes, and the stars last. `hole` cuts Apps and Search out of
 * the bar that comes after them. Search, Plugins and the Devices map stand after all of these, on the body, and cover the
 * whole window also while they are closed: they have no say then, so they are no box here (`CLOSED` gives them one). */
const APPS = box(96, 3, 30, 24);
const SEARCH = box(130, 3, 58, 24);
const LEFT = box(1041, 4, 22, 22);
const RIGHT = box(1069, 4, 22, 22);
const HOLE = region("hole", false, box(96, 0, 104, 30));
const REGIONS = {
  strip: region("app-drag", true, box(0, 0, 1180, 52)),
  apps: region("vf-package-circle", false, APPS),
  search: region("vf-peek-find", false, SEARCH),
  bar: region("vf-godview-deck-lip", true, box(0, 0, 1180, 30)),
  hole: HOLE,
  grip: region("vf-godview-deck-grip-hit", false, box(506, 0, 168, 30)),
  buttons: region("vf-godview-deck-controls", false, box(1099, 0, 73, 30)),
  panes: region("vf-godview-deck-well", false, box(8, 30, 1164, 714)),
  left: region("vf-spark-star", false, LEFT),
  right: region("vf-spark-star", false, RIGHT),
};
/** The three closed popups, each as it is when it says `no-drag` all the same. */
const CLOSED = ["vf-peek", "vf-plugins", "vf-dmap"].map((of) =>
  region(of, false, box(0, 0, WINDOW.width, WINDOW.height)),
);
const regions = (without: readonly (keyof typeof REGIONS)[] = []): DragRegion[] =>
  Object.entries(REGIONS).flatMap(([name, at]) =>
    (without as readonly string[]).includes(name) ? [] : [at],
  );

const titleBar = (over: Partial<TitleBarSeen> = {}): TitleBarSeen => ({
  bar: REGIONS.bar,
  grip: REGIONS.grip,
  buttons: REGIONS.buttons,
  row: box(1041, 4, 50, 22),
  stars: [
    { name: "Vela", box: LEFT, hit: "itself" },
    { name: "Juno", box: RIGHT, hit: "itself" },
  ],
  controls: [
    { name: "Apps", box: APPS, hit: "itself" },
    { name: "Search", box: SEARCH, hit: "itself" },
  ],
  gaps: [{ x: 1066, y: 15, hit: "the bar" }],
  regions: regions(),
  ...over,
});

describe("the row in the terminals' title bar", () => {
  const names = ["Vela", "Juno"];

  it("passes the stars in their order, clear of the grip and of the deck's buttons", () => {
    expect(judgeBarRow(titleBar(), names)).toEqual([]);
  });

  it.each<[string, Partial<TitleBarSeen>, RegExp]>([
    ["no title bar", { bar: null }, /no title bar/],
    ["the row still in the head", { row: null }, /no row of sparks/],
    ["a star missing", { stars: titleBar().stars.slice(1) }, /holds Juno, not Vela, Juno/],
    ["the stars the other way round", { stars: [...titleBar().stars].reverse() }, /Juno, Vela/],
    ["the row at the head's height", { row: box(1041, 8, 50, 40) }, /stands out of the bar/],
    ["the row over the grip", { row: box(640, 4, 451, 22) }, /over the grip/],
    ["the row over the deck's buttons", { row: box(1041, 4, 60, 22) }, /over the deck's buttons/],
    ["a star out of the row's own box", { row: box(1069, 4, 22, 22) }, /Vela's star stands out/],
    [
      "Search over the grip",
      { controls: [{ name: "Search", box: box(470, 3, 58, 24), hit: "itself" }] },
      /Search ends at 528, over the grip/,
    ],
  ])("refuses %s", (_, over, says) => {
    expect(judgeBarRow(titleBar(over), names)).toEqual([expect.stringMatching(says)]);
  });
});

describe("whose a hand's press on that bar is", () => {
  it("goes by the last region over the point in the document, never by what is drawn on top", () => {
    const at = (list: readonly DragRegion[]) => regionAt(list, 1052, 15)?.of;
    expect(at([REGIONS.bar, REGIONS.left])).toBe("vf-spark-star");
    expect(at([REGIONS.left, REGIONS.bar])).toBe("vf-godview-deck-lip");
    expect(at([REGIONS.panes])).toBeUndefined();
  });

  it("passes the controls each their own, and the gap between two stars the window's", () => {
    expect(judgeBarDrag(titleBar())).toEqual([]);
  });

  it("refuses Apps and Search whose own holes come before the bar in the document: a hand would move the window", () => {
    expect(judgeBarDrag(titleBar({ regions: regions(["hole"]) }))).toEqual([
      "a hand's press on Apps moves the window, by vf-godview-deck-lip",
      "a hand's press on Search moves the window, by vf-godview-deck-lip",
    ]);
  });

  it("refuses a hole that covers only part of a control", () => {
    const short = { ...HOLE, right: 170 };
    expect(judgeBarDrag(titleBar({ regions: [...regions(["hole"]), short] }))).toEqual([
      expect.stringMatching(/press on Search moves the window/),
    ]);
  });

  it("refuses a star with no hole of its own", () => {
    expect(judgeBarDrag(titleBar({ regions: regions(["left"]) }))).toEqual([
      expect.stringMatching(/press on Vela moves the window/),
    ]);
  });

  it("refuses a gap that does not move the window: the row a hole from end to end, or no region there at all", () => {
    const whole = region("vf-sparks-row", false, box(1041, 4, 50, 22));
    expect(judgeBarDrag(titleBar({ regions: [...regions(), whole] }))).toEqual([
      expect.stringMatching(/between two stars does not move the window \(vf-sparks-row\)/),
    ]);
    expect(judgeBarDrag(titleBar({ regions: regions(["strip", "bar"]) }))).toEqual([
      expect.stringMatching(/does not move the window \(nothing names it\)/),
    ]);
  });

  it.each(CLOSED)(
    "refuses a closed popup that has a say, $of: nothing moves the window any more",
    (closed) => {
      const only = [`a hand's press between two stars does not move the window (${closed.of})`];
      expect(judgeBarDrag(titleBar({ regions: [...regions(), closed] }))).toEqual(only);
      // it cuts the bar away over Apps and Search too, so their own fault shows once it is quiet
      expect(judgeBarDrag(titleBar({ regions: [...regions(["hole"]), closed] }))).toEqual(only);
    },
  );

  it("refuses a gap where the row takes the pointer, and a row with no gap to read", () => {
    const gaps = [{ x: 1066, y: 15, hit: "vf-sparks-row" }];
    expect(judgeBarDrag(titleBar({ gaps }))).toEqual([expect.stringMatching(/lands on vf-sparks/)]);
    expect(judgeBarDrag(titleBar({ gaps: [] }))).toEqual([expect.stringMatching(/no gap/)]);
  });

  it("refuses a control something lies on, and one that is not in the bar", () => {
    const [apps, search] = titleBar().controls;
    if (apps === undefined || search === undefined) throw new Error("the bar has two controls");
    const covered = titleBar({ controls: [{ ...apps, hit: "vf-godview-deck-lip" }, search] });
    expect(judgeBarDrag(covered)).toEqual(["a press on Apps lands on vf-godview-deck-lip"]);
    const gone = titleBar({ controls: [apps, { ...search, box: null }] });
    expect(judgeBarDrag(gone)).toEqual(["Search does not stand in the title bar"]);
  });
});

describe("the whole of what BAR holds while the bar stands", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const vela = { id: VELA, name: "Vela" };
  const juno = { id: JUNO, name: "Juno" };
  const place = chatPlaceIn(WINDOW, true);

  /** A window with the terminals maximized. A press opens what it lands on, but for `deaf`; Esc folds it, but for `stays`;
   * and its bar is `bar`. */
  const pageOf = (broken: { deaf?: string; stays?: string; bar?: Partial<TitleBarSeen> }): Page => {
    let up = "";
    return {
      js: <T>(expression: string) => {
        if (expression === READ_BAR) return Promise.resolve(titleBar(broken.bar) as T);
        return Promise.resolve((up === (expression.includes("vf-peek") ? "Search" : "Apps")) as T);
      },
      chat: () => {
        const view = "godview";
        return Promise.resolve(up === "Vela's star" ? open({ view }, { box: place }) : folded());
      },
      press: async (what) => {
        up = what === broken.deaf ? "" : what;
      },
      type: () => Promise.reject(new Error("nothing is typed in the bar")),
      left: () => undefined,
      escape: () => {
        if (up !== broken.stays) up = "";
      },
    };
  };
  /** What the rung says of it, its waits run out at once; "" where it holds. */
  const said = async (page: Page): Promise<string> => {
    const rung = holdBar(page, [vela, juno]).then(
      () => "",
      (error: Error) => error.message,
    );
    await vi.runAllTimersAsync();
    return await rung;
  };

  it("passes a bar where Apps, Search and a star each open their own and Esc folds it", async () => {
    const held = holdBar(pageOf({}), [vela, juno]);
    await vi.runAllTimersAsync();
    expect(await held).toMatchObject({ row: titleBar().row, chat: place });
  });

  it.each([
    ["Apps", "a press on Apps in the title bar opened nothing"],
    ["Search", "a press on Search in the title bar opened nothing"],
    ["Vela's star", "Vela's star: the star opened no chat"],
  ])("refuses one where %s opens nothing", async (deaf, says) => {
    expect(await said(pageOf({ deaf }))).toContain(says);
  });

  it.each([
    ["Apps", "Esc left what Apps opened standing"],
    ["Search", "Esc left what Search opened standing"],
    ["Vela's star", "Esc in the chat under the title bar: the chat is still open"],
  ])("refuses one where Esc doesn't fold what %s opened", async (stays, says) => {
    expect(await said(pageOf({ stays }))).toContain(says);
  });

  it("names all that is wrong in one red: the reading, and each press after it", async () => {
    const red = await said(
      pageOf({ bar: { row: null, gaps: [] }, deaf: "Apps", stays: "Vela's star" }),
    );
    for (const says of [
      "no row of sparks stands in the title bar",
      "no gap was read",
      "a press on Apps in the title bar opened nothing",
      "the chat is still open",
    ])
      expect(red).toContain(says);
  });
});

describe("the rungs read what the field ships", () => {
  const rungs = read("../src/testing/sparks-row-rungs.ts");
  const shipped = (path: string): string => read(`../../field-app/src/${path}`);

  it.each([READ_CHAT, READ_BAR, EAR_ON, EAR_HEARD])("runs as one expression", (script) => {
    expect(() => new Function(`return ${script};`)).not.toThrow();
  });

  it.each<[string, readonly string[], readonly string[]]>([
    [
      "frame/sparks/SparksRowView.tsx",
      [".vf-sparks-row", ".vf-sparks-star", "data-leaving", "data-bar"],
      ['"vf-sparks-row"', "vf-sparks-star", "data-leaving={", 'data-bar={bar ? "true"'],
    ],
    [
      "frame/sparks/SmallChatShell.tsx",
      [".vf-small-chat-glass"],
      ["vf-small-chat-glass", 'data-open={open ? "true"'],
    ],
    [
      "chat/SmallChatView.tsx",
      [".vf-small-chat-act", 'aria-label="Open in Chat"', 'aria-label="Minimize"'],
      ["vf-small-chat-act", 'label="Open in Chat"', 'label="Minimize"'],
    ],
    ["chat/ChatComposerView.tsx", [".vf-chat-input"], ["vf-chat-input"]],
    [
      "chat/ChatPanelView.tsx",
      ['.vf-chat-row[aria-pressed="true"]', '"data-spark"'],
      ["vf-chat-row", "aria-pressed={on}", "data-spark={spark.id}"],
    ],
    [
      "frame/PackageCircleView.tsx",
      ['.vf-package-circle[data-bar="true"] .vf-package-button', '"aria-expanded"'],
      ["vf-package-circle", 'data-bar={bar ? "true"', "vf-package-button", "aria-expanded={open}"],
    ],
    [
      "frame/PeekView.tsx",
      ['.vf-peek-find[data-bar="true"] .vf-peek-button', '.vf-peek-pop[role="dialog"]'],
      ["vf-peek-find", 'data-bar={bar ? "true"', "vf-peek-button", "vf-peek-pop"],
    ],
    [
      "godview/GodviewDeckEdge.tsx",
      [".vf-godview-deck-lip", ".vf-godview-deck-grip-hit"],
      ["vf-godview-deck-lip", "vf-godview-deck-grip-hit"],
    ],
    [
      "panels/SettingsDialog.tsx",
      [".vf-settings-dialog"],
      ["vf-settings-dialog", "ref={dialogRef}"],
    ],
    ["frame/ViewCover.tsx", ['[data-cover-view="assistant"]'], ['data-cover-view="assistant"']],
  ])("names nothing %s doesn't draw", (path, named, drawn) => {
    for (const name of named) expect(rungs, name).toContain(name);
    const source = shipped(path);
    for (const name of drawn) expect(source, name).toContain(name);
  });
});

describe("where they stand in smoke:godview", () => {
  const smoke = read("../src/testing/smoke.ts");
  const at = (call: string): number => {
    const found = smoke.indexOf(call);
    expect(found, call).toBeGreaterThan(0);
    return found;
  };

  it("hatches before History's acts, the last of which takes the stub's newest session for its own", () => {
    expect(at("await hatchRowSparks(")).toBeLessThan(at("await historyNewAgentRung("));
    expect(at("await hatchRowSparks(")).toBeGreaterThan(at("await jumpToRung("));
  });

  it("runs after the deck's rungs, and while the run New agent started still has its terminal", () => {
    expect(at("await sparksRowRungs(")).toBeGreaterThan(at("await deckMaximizeRung("));
    expect(at("await sparksRowRungs(")).toBeLessThan(at("await historyResumeAtModelRung("));
  });

  it("opens Settings over a chat in the page the warm open loaded, before anything else opens there", () => {
    expect(at("await settingsOverChatRung(")).toBeGreaterThan(at('verdict["coldOpenWarm"] = JSON'));
    expect(at("await settingsOverChatRung(")).toBeLessThan(at("await peekPhotosRung("));
  });
});
