// MK-6 — MORE IN PLUGINS… AND THE BOARD'S RISE, IN THE PRODUCT (smoke:canvas and smoke:market;
// DESIGN.md §8 "The pegboard", its More in Plugins… and After an install; §8 "Plugins — the
// frame's second popup"). Read back off the DOM the chrome drew and off the desk's door
// (`window.__vfDesk`: the tray's anchor, ICE's focus, the census), as DK-13's rows are
// (smoke-pegboard.ts):
//   MORE — smoke:canvas, after DK-13. The board raised by the create, More in Plugins is drawn
//          whole at its header band's right end (BD-2, 2026-12-05; BD-D5 (a)): 32 tall, its right
//          edge 28 in from the board's, its centre on the band's centre line, wearing `plugin`
//          and a chevron. ⇧Tab from the board reaches it, the stop before the board's; ↵ on it
//          opens the Plugins popup and the board folds; a press on it does the same from a chosen
//          pack, Essential, and opens with one of its objects picked, the band saying its line
//          (MK-S1, MK-S7, 2026-12-16: one page of mats, no Discover). Whatever the plugin list (smoke:canvas
//          configures none), the popup shows the packs you have: the Essential pack's mat says
//          "Always installed". If it is not drawn, MORE is one red and reads no further: with
//          none, ⇧Tab, ↵ and a press would land on whatever else holds the focus.
//          *Before BD-2 it was a glass pill at the board's foot, 32 tall, corners 16, its foot
//          100 above the window's, the third stop of Tab, stepping aside while an object was in
//          hand; the IN HAND part that read the step aside mid-take retired with it, for More
//          no longer steps aside.*
//   RISE — smoke:market, after an install (MK-D8's fallback B, MK-E2). The page's Show on the
//          pegboard ("Show them on the pegboard" for a set of more) folds the popup, and the
//          board rises on the set's first category with its first object ICE's focus
//          (`anchor.focused`) and ringed, the board holding the keyboard; ↵ lays it. Over
//          Godview the frame goes to Canvas first (MK-E14).
// Words are §9's ("The plugins' words"). More in Plugins and every act are found by their words,
// never by a class, so the rows read what a person reads. Every press is `sendInputEvent`, and
// no window is made the key window (smoke-window.test.ts).

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BrowserWindow } from "electron";
import { BOARD_PACKS, FILTERS_READ, filterChosen } from "./smoke-pegboard";

/** A point on screen, CSS px. */
export interface Point {
  readonly x: number;
  readonly y: number;
}

/** A rect on screen, CSS px. */
export interface Rect {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** §8 "The pegboard", More in Plugins… (BD-D5 (a)): at the header band's right end. */
export const MORE = {
  /** "More in Plugins", its chevron standing for the "…" (§9 "The doors"; "The '…'", as amended) */
  words: "More in Plugins",
  height: 32,
  /** its right edge at the band's right end, 28 in from the board's */
  end: 28,
} as const;

/** §9 "Installing, and after": the act after an install, for a set of one and of more. */
export const SHOW_ON_BOARD = ["Show on the pegboard", "Show them on the pegboard"] as const;

/** §9 "The plugins' words", "In packs" (MK-S1…MK-S7): the popup to assistive tech, its body, the Essential pack's mat and
 * what it says, and each of its objects' line, which the band says of the one picked. */
export const PACKS_WORDS = {
  popup: "Plugins",
  body: "Packs",
  essential: "Essential pack",
  always: "Always installed",
  essentialLines: [
    "Any picture, laid down like a photo.",
    "A sticky note. Tap it and write.",
    "Your comments on something, one to a line.",
    "Draw on it in four colours, and wipe it clean.",
    "A smaller desk with a name, to keep notes and pads together.",
  ],
} as const;

const near = (a: number, b: number, eps = 1.5): boolean => Math.abs(a - b) <= eps;

/** The drawer as the tray's anchor says it was drawn (smoke-pegboard.ts's `DrawerSeen`). */
export interface DrawerAt {
  readonly x: number;
  readonly w: number;
  readonly p: number;
  readonly header: { readonly y: number; readonly h: number };
}

/** Is More in Plugins where §8 puts it (BD-2)? At the header band's right end — its right edge 28 in from the board's —
 * on the band's centre line, 32 tall. What is wrong, in words. */
export function judgeMore(more: { readonly rect: Rect } | null, drawer: DrawerAt | null): string[] {
  if (drawer === null) return ["the tray drew no drawer"];
  if (more === null) return [`no "${MORE.words}" stood at the header band's right end`];
  const problems: string[] = [];
  const { rect } = more;
  if (!near(rect.y1 - rect.y0, MORE.height, 1))
    problems.push(`More in Plugins is ${rect.y1 - rect.y0} tall, not ${MORE.height}`);
  const end = drawer.x + drawer.w - MORE.end;
  if (!near(rect.x1, end))
    problems.push(
      `More in Plugins ends at ${rect.x1}, not ${end} (${MORE.end} in from the board's end)`,
    );
  const line = drawer.header.y + drawer.header.h / 2;
  if (!near((rect.y0 + rect.y1) / 2, line, 1))
    problems.push(
      `More in Plugins' centre line is at ${(rect.y0 + rect.y1) / 2}, not the band's ${line}`,
    );
  return problems;
}

/** PLACE: More in Plugins' place and size, shown and wearing its two glyphs, each red tagged MORE. */
export function judgePlace(more: MoreSeen | null, drawer: DrawerAt | null): string[] {
  const problems = judgeMore(more, drawer).map((p) => `MORE: ${p}`);
  if (more === null) return problems;
  if (!more.shown) problems.push("MORE: More in Plugins stood hidden with the board out");
  if (!more.glyph) problems.push("MORE: More in Plugins wears no `plugin` glyph");
  if (!more.chevron) problems.push('MORE: More in Plugins wears no chevron for its "…"');
  return problems;
}

/** The board as RISE reads it after Show on the pegboard. */
export interface RiseSeen {
  readonly popupOpen: boolean;
  readonly boardOpen: boolean;
  /** the chosen filter's words: the pack the board shows (MK-S1) */
  readonly pack: string | null;
  readonly focused: string | null;
  readonly boardHasKeyboard: boolean;
  readonly ring: boolean;
  readonly view: string | null;
}

/** The board risen on the set's pack, its first object ICE's focus, the keyboard its. */
export function judgeRise(
  seen: RiseSeen,
  first: { readonly type: string; readonly pack: string },
): string[] {
  const problems: string[] = [];
  if (seen.popupOpen) problems.push("the popup did not fold");
  if (seen.view !== null && seen.view !== "canvas")
    problems.push(`the frame stayed on ${seen.view}, not Canvas (MK-E14)`);
  if (!seen.boardOpen) return [...problems, "the board did not rise"];
  if (seen.pack !== first.pack)
    problems.push(`the board rose on ${JSON.stringify(seen.pack)}, not ${first.pack}`);
  if (seen.focused !== first.type)
    problems.push(
      `ICE's focus is ${JSON.stringify(seen.focused)}, not the set's first ${first.type}`,
    );
  if (!seen.boardHasKeyboard) problems.push("the board did not hold the keyboard");
  if (!seen.ring) problems.push("no ring stood over the focused object");
  return problems;
}

export const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** The press and key helpers every MK-6 row drives with, over one window (smoke-pegboard.ts's own,
 * shared here). */
export interface WindowHands {
  js<T>(expression: string): Promise<T>;
  until(label: string, timeoutMs: number, expression: string): Promise<void>;
  press(at: Point): Promise<void>;
  /** The point `expression` measures once it HOLDS STILL (2026-11-30): read each 50 ms until two reads agree, at most
   * 2 s; null as soon as it reads null. A control is measured, then pressed 40 to 90 ms later, and one inside a popup
   * that is still coming in (260 ms) or a board still sliding has moved by then: the down misses it, or lands on it and
   * the up does not, and nothing is pressed. `pressWords` and `pressAt` measure through this, their signatures and
   * meaning otherwise as they were. A target that NEVER holds still in those 2 s (a row in a list that is streaming)
   * answers its LAST read and is pressed there, as it was before this wait: it never throws. */
  atRest(expression: string): Promise<Point | null>;
  /** Press the first control in `scope` whose words are one of `words`; false: none shows. */
  pressWords(scope: string, words: readonly string[]): Promise<boolean>;
  pressAt(selector: string): Promise<void>;
  key(keyCode: string, modifiers?: ("meta" | "control" | "shift")[], char?: boolean): Promise<void>;
  /** ⌘ on the Mac, Ctrl off it */
  chord(keyCode: string): Promise<void>;
  shoot(name: string): Promise<void>;
}

/** `atRest`'s reads: one each 50 ms, 40 at most (2 s; a popup's entrance is 260 ms, the board's slide under a second). */
const REST_EVERY_MS = 50;
const REST_READS = 40;

export function handsOver(win: BrowserWindow, shotDir: string | undefined): WindowHands {
  const js = <T>(expression: string): Promise<T> =>
    win.webContents.executeJavaScript(expression, true) as Promise<T>;
  const atRest = async (expression: string): Promise<Point | null> => {
    let last = await js<Point | null>(expression);
    for (let i = 0; i < REST_READS && last !== null; i += 1) {
      await sleep(REST_EVERY_MS);
      const now = await js<Point | null>(expression);
      if (now === null || (now.x === last.x && now.y === last.y)) return now;
      last = now;
    }
    return last;
  };
  const press = async (at: Point): Promise<void> => {
    win.webContents.sendInputEvent({ type: "mouseMove", x: at.x, y: at.y });
    await sleep(40);
    win.webContents.sendInputEvent({
      type: "mouseDown",
      x: at.x,
      y: at.y,
      button: "left",
      clickCount: 1,
    });
    await sleep(50);
    win.webContents.sendInputEvent({
      type: "mouseUp",
      x: at.x,
      y: at.y,
      button: "left",
      clickCount: 1,
    });
  };
  const key = async (
    keyCode: string,
    modifiers: ("meta" | "control" | "shift")[] = [],
    char = false,
  ): Promise<void> => {
    win.webContents.sendInputEvent({ type: "keyDown", keyCode, modifiers });
    if (char) win.webContents.sendInputEvent({ type: "char", keyCode, modifiers });
    win.webContents.sendInputEvent({ type: "keyUp", keyCode, modifiers });
    await sleep(80);
  };
  return {
    js,
    async until(label, timeoutMs, expression) {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if ((await js<unknown>(expression)) === true) return;
        await sleep(80);
      }
      throw new Error(`${label} did not happen within ${timeoutMs}ms`);
    },
    press,
    atRest,
    async pressWords(scope, words) {
      const at = await atRest(wordsAt(scope, words));
      if (at === null) return false;
      await press(at);
      return true;
    },
    async pressAt(selector) {
      const at = await atRest(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (el === null) return null;
        el.scrollIntoView({ block: "nearest" });
        const r = el.getBoundingClientRect();
        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
      })()`);
      if (at === null) throw new Error(`no ${selector} to press`);
      await press(at);
    },
    key,
    chord: (keyCode) => key(keyCode, [process.platform === "darwin" ? "meta" : "control"]),
    async shoot(name) {
      if (shotDir === undefined) return;
      mkdirSync(shotDir, { recursive: true });
      writeFileSync(join(shotDir, name), (await win.capturePage()).toPNG());
    },
  };
}

/** Where a control in `scope` whose words are one of `words` stands, scrolled into sight; null:
 * none shows. Its words are its text less any `kbd` (the ↵ printed on an act), spaces folded. */
export function wordsAt(scope: string, words: readonly string[]): string {
  return `(() => {
    const scope = document.querySelector(${JSON.stringify(scope)});
    if (scope === null) return null;
    const wanted = ${JSON.stringify(words)};
    const said = (el) => [...el.childNodes]
      .filter((n) => !(n.nodeType === 1 && n.tagName === "KBD"))
      .map((n) => n.textContent ?? "")
      .join("")
      .replace(/\\s+/gu, " ")
      .trim();
    const controls = scope.querySelectorAll(
      'button, [role="button"], [role="switch"], [role="radio"], [role="option"]',
    );
    const hit = [...controls].find((el) => wanted.includes(said(el)) && el.getClientRects().length > 0);
    if (hit === undefined) return null;
    hit.scrollIntoView({ block: "nearest" });
    const r = hit.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  })()`;
}

/** More in Plugins as drawn, found by its words inside the pegboard; null while none shows. Shown is read up its
 * band (the band fades with the slide), its own box and its own visibility. */
const MORE_READ = `(() => {
  const board = document.querySelector(".vf-pegboard");
  if (board === null) return null;
  const words = ${JSON.stringify(MORE.words)};
  const more = [...board.querySelectorAll("button")].find(
    (b) => (b.textContent ?? "").replace(/\\s+/gu, " ").trim() === words,
  );
  if (more === undefined) return null;
  const style = getComputedStyle(more);
  const band = more.closest(".vf-pegboard-band");
  const bandStyle = band === null ? null : getComputedStyle(band);
  const r = more.getBoundingClientRect();
  return {
    rect: { x0: r.left, y0: r.top, x1: r.right, y1: r.bottom },
    shown:
      style.visibility !== "hidden" &&
      (bandStyle === null || Number(bandStyle.opacity) > 0.01) &&
      r.height > 0,
    focused: document.activeElement === more,
    glyph: more.querySelector('[data-glyph="plugin"]') !== null,
    chevron: more.querySelector('[data-glyph="chevron"]') !== null,
  };
})()`;

export interface MoreSeen {
  readonly rect: Rect;
  readonly shown: boolean;
  readonly focused: boolean;
  readonly glyph: boolean;
  readonly chevron: boolean;
}

/** The popup, by its name to assistive tech (§9 "In packs"). */
const POPUP = `[role="dialog"][aria-label=${JSON.stringify(PACKS_WORDS.popup)}]`;

/** The popup as MORE reads it: open, its body's words (its mats), and all it says (the band among it). */
const POPUP_BRIEF = `(() => {
  const pop = document.querySelector(${JSON.stringify(POPUP)});
  if (pop === null) return { open: false, body: "", said: "" };
  const words = (el) => (el?.textContent ?? "").replace(/\\s+/gu, " ").trim();
  return {
    open: true,
    body: words(pop.querySelector(${JSON.stringify(`[aria-label="${PACKS_WORDS.body}"]`)})),
    said: words(pop),
  };
})()`;

interface PopupBrief {
  readonly open: boolean;
  readonly body: string;
  readonly said: string;
}

const BOARD_OPEN = "globalThis.__vfDesk.pegboard()?.anchor.open === true";
/** The board out and its slide done (the drawer whole): its filters and More in Plugins take a press only
 * then (smoke:market's CARRY waits on it too, item 433). */
export const BOARD_SETTLED = `(() => {
  const b = globalThis.__vfDesk.pegboard();
  return b !== null && b.anchor.open && b.anchor.drawer !== null && b.anchor.drawer.p >= 0.999;
})()`;
const BOARD_SHUT = `(() => {
  const b = globalThis.__vfDesk.pegboard();
  return b !== null && !b.anchor.open;
})()`;
const POPUP_OPEN = `document.querySelector(${JSON.stringify(POPUP)}) !== null`;
const POPUP_SHUT = `document.querySelector(${JSON.stringify(POPUP)}) === null`;
/** The packs drawn: the Essential pack's mat stands in the popup's body. */
const MATS_DRAWN = `(document.querySelector(${JSON.stringify(`${POPUP} [aria-label="${PACKS_WORDS.body}"]`)})?.textContent ?? "").includes(${JSON.stringify(PACKS_WORDS.essential)})`;
/** MK-6 (2026-11-21): what the board and the frame were when a board wait ran out, read once at the
 * throw: the tray's open, held and slide, whether the popup stands, and the focused element by its
 * tag and first class. Facts of the chrome only, never an object's text. */
const BOARD_FACTS = `(() => {
  const b = globalThis.__vfDesk.pegboard();
  const a = document.activeElement;
  const first = a === null ? "" : String(a.className ?? "").split(" ")[0];
  return JSON.stringify({
    board: b === null ? null : { open: b.anchor.open, held: b.anchor.held === true, p: b.anchor.drawer?.p ?? null },
    popup: document.querySelector(${JSON.stringify(POPUP)}) !== null,
    focus: a === null ? null : a.tagName + (first === "" ? "" : "." + first),
  });
})()`;

export interface MoreRowsDriver {
  readonly win: BrowserWindow;
  readonly shotDir: string | undefined;
  readonly say: (line: string) => void;
}

/** MORE (above), over smoke:canvas's first board after DK-13's rows. The problems, in words. */
export async function moreRows(d: MoreRowsDriver): Promise<string[]> {
  const hands = handsOver(d.win, d.shotDir);
  const { js, until, key } = hands;
  const problems: string[] = [];
  // MK-6 (2026-11-21): the part running now, said in a wait's words when it runs out, so a red names
  // which of the board openings it was (PLACE, TAB, PRESS)
  let part = "PLACE";
  const more = (): Promise<MoreSeen | null> => js<MoreSeen | null>(MORE_READ);
  const settled = async (): Promise<void> => {
    try {
      await until(`the board out (${part})`, 5_000, BOARD_OPEN);
      await until(`the board's slide done (${part})`, 5_000, BOARD_SETTLED);
    } catch (error) {
      const facts = await js<string>(BOARD_FACTS).catch(() => "unread");
      throw new Error(`${error instanceof Error ? error.message : String(error)} (board ${facts})`);
    }
    await sleep(350); // the band's fade, the bar's 240 ms
  };
  const theme = async (name: "light" | "dark"): Promise<void> => {
    await js(`globalThis.vibefield.theme.set(${JSON.stringify(name)})`);
    await until(
      `the desk dressed ${name}`,
      10_000,
      `globalThis.__vfDesk.theme() === ${JSON.stringify(name)}`,
    );
  };
  /** Plugins opened from More in Plugins: open, the board folded, the Essential pack's mat always installed; from a
   * chosen Essential, one of its objects picked (the band says its line) */
  const opened = async (how: string, chosen: string | null): Promise<PopupBrief> => {
    let seen: PopupBrief = { open: false, body: "", said: "" };
    try {
      await until(`Plugins open from More's ${how}`, 5_000, POPUP_OPEN);
      // the packs are judged once their mats stand, never on the popup's first frame (item 650, 2026-11-21)
      await until(`Plugins' packs drawn after More's ${how}`, 10_000, MATS_DRAWN);
      seen = await js<PopupBrief>(POPUP_BRIEF);
    } catch (error) {
      problems.push(`MORE: ${error instanceof Error ? error.message : String(error)}`);
      // a popup that never opened leaves the board out, and the next part's create press would fold
      // it: the popup (were it late) and the board are shut first, so the next part starts where it
      // would have (item 649, 2026-11-21)
      if (await js<boolean>(POPUP_OPEN)) {
        await key("Escape");
        await until("the popup folded", 5_000, POPUP_SHUT);
      }
      if (!(await js<boolean>(BOARD_SHUT))) {
        await key("Escape");
        await until("the board shut", 5_000, BOARD_SHUT);
      }
      return seen;
    }
    if (!(await js<boolean>(BOARD_SHUT)))
      problems.push(`MORE: the board did not fold as More's ${how} opened Plugins`);
    if (!seen.body.includes(PACKS_WORDS.essential) || !seen.body.includes(PACKS_WORDS.always))
      problems.push(
        `MORE: after More's ${how} the packs did not show the Essential pack always installed ("${seen.body.slice(0, 120)}")`,
      );
    if (
      chosen === BOARD_PACKS.essential &&
      !PACKS_WORDS.essentialLines.some((l) => seen.said.includes(l))
    )
      problems.push(
        `MORE: More's ${how} from Essential picked none of its objects (the popup said "${seen.said.slice(0, 160)}")`,
      );
    await key("Escape");
    await until("the popup folded", 5_000, POPUP_SHUT);
    return seen;
  };

  // A wait run out in a part keeps the problems the parts before it found (MK-6, 2026-11-21)
  try {
    // ── PLACE: the board raised by the create, More in Plugins read whole at its band's right end ───
    await hands.pressAt(".vf-line-create");
    await settled();
    const drawn = await more();
    const anchor = await js<{ drawer: DrawerAt | null }>("globalThis.__vfDesk.pegboard().anchor");
    problems.push(...judgePlace(drawn, anchor.drawer));
    d.say(`SMOKE_CANVAS_MORE_PLACE ${JSON.stringify({ more: drawn, drawer: anchor.drawer })}`);
    if (drawn === null) {
      // with no More in Plugins, ⇧Tab, ↵ and a press would land on whatever else holds the focus: MORE stops at its red
      d.say(
        "SMOKE_CANVAS_MORE_STOP no More in Plugins in the band, so ⇧Tab, ↵ and the press were not read",
      );
      await key("Escape");
      await until("the board shut", 5_000, BOARD_SHUT);
      return problems;
    }
    await hands.shoot("mk-6-more-light.png");
    await theme("dark");
    await hands.shoot("mk-6-more-dark.png");
    await theme("light");
    await key("Escape");
    await until("the board shut", 5_000, BOARD_SHUT);

    // ── TAB + ↵: B raises the board with the keyboard; ⇧Tab reaches More, the stop before the board's ──
    part = "TAB";
    await key("B", [], true);
    await settled();
    await until(
      "the board focused",
      5_000,
      `document.activeElement?.classList.contains("vf-pegboard-board") === true`,
    );
    await key("Tab", ["shift"]);
    const tabbed = await more();
    if (tabbed?.focused !== true)
      problems.push("MORE: ⇧Tab from the board did not reach More in Plugins");
    // ↵ as a person's Enter reaches a focused button: its key down, its character and its key up. A
    // key down alone is no press to a button (the browser clicks one on the character), so More
    // took none and Plugins never opened (item 649, 2026-11-21)
    d.win.webContents.sendInputEvent({ type: "keyDown", keyCode: "Return" });
    d.win.webContents.sendInputEvent({ type: "char", keyCode: "\r" });
    d.win.webContents.sendInputEvent({ type: "keyUp", keyCode: "Return" });
    await sleep(80);
    const keyed = await opened("↵", null);

    // ── PRESS from a chosen pack: the board on Essential, More in Plugins pressed ─────────────────
    part = "PRESS";
    await hands.pressAt(".vf-line-create");
    await settled();
    if (!(await hands.pressWords(".vf-pegboard-track", [BOARD_PACKS.essential])))
      throw new Error("the board offers no Essential");
    await until("the board showing Essential", 5_000, filterChosen(BOARD_PACKS.essential));
    let clicked: PopupBrief | null = null;
    if (await hands.pressWords(".vf-pegboard", [MORE.words]))
      clicked = await opened("press", BOARD_PACKS.essential);
    else problems.push("MORE: no More in Plugins to press on Essential");
    d.say(
      `SMOKE_CANVAS_MORE ${JSON.stringify({ tabbed: tabbed?.focused ?? null, keyed, clicked })}`,
    );
  } catch (error) {
    problems.push(`MORE (${part}): ${error instanceof Error ? error.message : String(error)}`);
  }
  return problems;
}

/** In the open popup: Installed, then the row whose title is `title`, pressed, and its page
 * awaited (MK-4c's rows: `.vf-plugins-item`, its press `.vf-plugins-row`, its title
 * `.vf-plugins-title`). */
export async function openInstalledPage(hands: WindowHands, title: string): Promise<void> {
  if (!(await hands.pressWords('.vf-plugins-pop[role="dialog"]', ["Installed"])))
    throw new Error("no Installed in the popup's switch");
  const row = `[...document.querySelectorAll(".vf-plugins-item")]
    .find((i) => i.querySelector(".vf-plugins-title")?.textContent === ${JSON.stringify(title)})
    ?.querySelector(".vf-plugins-row") ?? null`;
  await hands.until(`${title}'s row in Installed`, 10_000, `(${row}) !== null`);
  const at = await hands.atRest(`(() => {
    const row = ${row};
    if (row === null) return null;
    row.scrollIntoView({ block: "nearest" });
    const r = row.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  })()`);
  if (at === null) throw new Error(`${title}'s row did not show`);
  await hands.press(at);
  await hands.until(
    `${title}'s page`,
    5_000,
    `document.querySelector(".vf-plugins-page") !== null`,
  );
}

export interface RiseRowsDriver {
  readonly win: BrowserWindow;
  readonly shotDir: string | undefined;
  readonly say: (line: string) => void;
  /** the installed set's first object, in the board's order: its type and its pack's words */
  readonly first: { readonly type: string; readonly pack: string };
  /** the installed plugin's title, as its row in Installed says it */
  readonly title: string;
  /** opens Plugins from where the window stands (the palette's Plugins…), its read awaited */
  readonly openPlugins: () => Promise<void>;
}

/** The rise read back: the popup, the board, ICE's focus, the keyboard, the ring, the view. */
const RISE_READ = `(() => {
  const b = globalThis.__vfDesk.pegboard();
  return {
    popupOpen: document.querySelector('.vf-plugins-pop[role="dialog"]') !== null,
    boardOpen: b?.anchor.open === true,
    pack: (${FILTERS_READ}).find((f) => f.pressed)?.label ?? null,
    focused: b?.anchor.focused?.id ?? null,
    boardHasKeyboard: document.activeElement?.classList.contains("vf-pegboard-board") === true,
    ring: document.querySelector(".vf-pegboard-ring")?.hasAttribute("data-shown") === true,
    view: document.querySelector(".vf-line")?.getAttribute("data-view") ?? null,
  };
})()`;

/** RISE (above), from the installed plugin's page. The problems, in words. It leaves one laid
 * object on the desk, for REMOVE's question to name. */
export async function riseRows(d: RiseRowsDriver): Promise<string[]> {
  const hands = handsOver(d.win, d.shotDir);
  const { js, until, key } = hands;
  const problems: string[] = [];
  const show = async (label: string): Promise<void> => {
    await d.openPlugins();
    await openInstalledPage(hands, d.title);
    if (!(await hands.pressWords('.vf-plugins-pop[role="dialog"]', SHOW_ON_BOARD)))
      throw new Error(`${label}: the page offered no ${SHOW_ON_BOARD.join(" / ")}`);
    await until(`${label}: the board risen`, 10_000, BOARD_SETTLED);
    await sleep(400); // ICE's focus is asked again once the board hangs the set (I37)
  };

  // ── on Canvas: the page's act, the board on the set's first category, its first object focused
  await show("RISE");
  const risen = await js<RiseSeen>(RISE_READ);
  problems.push(...judgeRise(risen, d.first).map((p) => `RISE: ${p}`));
  await hands.shoot("mk-6-rise.png");
  // ↵ lays it: one object more, and it stays on the desk for REMOVE
  const before = await js<Record<string, number>>("globalThis.__vfDesk.census()");
  await key("Return");
  await until("the board folded after ↵", 5_000, BOARD_SHUT);
  await sleep(400);
  const after = await js<Record<string, number>>("globalThis.__vfDesk.census()");
  const laid = (after[d.first.type] ?? 0) - (before[d.first.type] ?? 0);
  if (laid !== 1) problems.push(`RISE: ↵ laid ${laid} ${d.first.type}, not 1`);
  d.say(`SMOKE_MARKET_RISE ${JSON.stringify({ risen, laid })}`);
  await key("Escape");

  // ── over Godview (MK-E14): the frame goes to Canvas first, where the board is ───────────────
  await hands.chord("2");
  await until(
    "Godview's cover",
    10_000,
    `document.querySelector(".vf-line")?.getAttribute("data-view") === "godview"`,
  );
  await show("RISE COVERED");
  const covered = await js<RiseSeen>(RISE_READ);
  problems.push(...judgeRise(covered, d.first).map((p) => `RISE COVERED: ${p}`));
  d.say(`SMOKE_MARKET_RISE_COVERED ${JSON.stringify(covered)}`);
  await key("Escape");
  await until("the board shut", 5_000, BOARD_SHUT);
  return problems;
}
