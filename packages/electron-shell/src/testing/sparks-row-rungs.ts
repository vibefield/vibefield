import { realpathSync } from "node:fs";
import {
  ComposeSparksHatchResult,
  NATIVE_PROFILE_SET_ID,
  type SparkId,
} from "@vibefield/contracts";
import type { FielddHandle } from "@vibefield/fieldd-supervisor";
import type { BrowserWindow } from "electron";
import { click, type DeckAwayRungOptions, stageAtRest } from "./deck-away-rungs";
import { readTypedAgentCalls, type StagedTypedAgent } from "./typed-agent";

// THE SPARKS' ROW AND A SPARK'S CHAT, IN A REAL WINDOW — the rungs in `pnpm smoke:godview` (SA-13, 2026-12-26;
// DESIGN.md §8 "The sparks' row", "A spark's chat, over any view", "Maximized — the bar is the window's title bar"):
//
//   CANVAS     a star of the row opens its chat over Canvas where it belongs, the caret in its message; a word typed
//              there stands in Chat's composer after Open in Chat, and leaving Chat brings no chat back; on Canvas again
//              the star opens it with that word, and Esc folds it;
//   TERMINALS  a chat opened over Canvas keeps the caret through ⌘2 while the terminals behind it ask for the keyboard,
//              and none of the keys typed after is a terminal's; then, opened from a terminal, Esc folds it and gives
//              the caret back to that terminal;
//   BAR        with the terminals maximized the row stands in their title bar, clear of the grip and of the deck's own
//              buttons; a press on Apps, on Search and on a star there is that control's; a hand's press on any of the
//              three does not move the window, and one between two stars does;
//   SETTINGS   in a page that has not opened Settings yet, whose code comes a moment after ⌘,: it opens over a chat with
//              the caret two letters back in a word, Esc closes it, and the next letter lands where the caret stood; and
//              once more, with that code there. Run apart from the three, once the smoke has loaded the page again.
//
// Its sparks are its own, two of them, hatched through this run's daemon on the typed agent's stub (`typed-agent.ts`) and
// pinned for these rungs alone. They are hatched before History's own acts and never after: `historyResumeAtModelRung`
// takes the stub's last new session for the one New agent started.
//
// WHAT NO RUNG SHOWS. A hand's press on a title bar is the system's before it is the page's, and input sent from here
// (`sendInputEvent`) goes to the page whatever the window is dragged by; and a smoke's window has the system's own title
// bar (`windows.ts`), where Electron asks the page nothing. So BAR reads which part of the page would drag the window and
// works out the rest as Electron does in the product's (`regionAt`). That a hand on this bar does the same has never been
// seen by any run.
//
// Every row is judged by a function over what was read, so a test hands it a broken window (sparks-row-rungs.test.ts).
//
// Test-only by construction: this module rides the smoke bundle (dist/testing/smoke.cjs), which packaging omits.

const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/** What a box is in the window, px. */
export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** Where an open chat stands (`small-chat-shell.css`), restated: the shell imports no field-app module. */
export const CHAT_PLACE = {
  width: 440,
  height: 640,
  right: 16,
  /** under the row; under the terminals' title bar */
  top: 56,
  barTop: 36,
  /** what it leaves of a low window, above and below it */
  leaves: 144,
} as const;

/** A terminal asks for the keyboard as it comes up, once or twice a pane. One that asked in every frame would pass it to
 * and fro with the message for good. */
export const ASKS_MOST = 20;

// ── A SPARK'S CHAT ─────────────────────────────────────────────────────────────────────────────────────────────────

/** A spark's chat as the page shows it now, over the view or in Chat's own. */
export interface SparkChatSeen {
  readonly view: string;
  readonly window: { readonly width: number; readonly height: number };
  /** the chat over the view, open or folded behind its star; null: none stands */
  readonly small: {
    readonly spark: string | null;
    readonly open: boolean;
    /** a person can reach it: not `inert` */
    readonly reach: boolean;
    /** it is on the screen */
    readonly shown: boolean;
    readonly box: Box;
    readonly draft: string | null;
    /** how many letters of its message stand before the caret; null: it is not there */
    readonly caret: number | null;
  } | null;
  /** the thread Chat's own view draws; null: none, for another stands */
  readonly chat: { readonly spark: string | null; readonly draft: string | null } | null;
  /** the composers in the page, wherever they stand */
  readonly composers: number;
  /** what has the keyboard: "the message", "the chat", "terminal ‹its pane›", "Settings", "nothing", or the element's own
   * name */
  readonly keyboard: string;
  /** the window is the one in use (`document.hasFocus()`): a terminal asks for the keyboard in no other */
  readonly inUse: boolean;
}

/** `SparkChatSeen`, as `executeJavaScript` reads it. */
export const READ_CHAT = `(() => {
  const glass = document.querySelector(".vf-small-chat-glass");
  const draftIn = (root) => root?.querySelector(".vf-chat-input")?.textContent ?? null;
  const caretIn = (input) => {
    const said = getSelection();
    if (!input?.contains(said?.focusNode ?? null)) return null;
    const before = document.createRange();
    before.setStart(input, 0);
    before.setEnd(said.focusNode, said.focusOffset);
    return before.toString().length;
  };
  const own = document.querySelector('[data-cover-view="assistant"]');
  const at = document.activeElement;
  const pane = at?.closest?.(".vf-godview .terminal-input")?.closest("[data-pane-id]") ?? null;
  const keyboard =
    at === null || at === document.body
      ? "nothing"
      : glass !== null && glass.contains(at)
        ? (glass.querySelector(".vf-chat-input")?.contains(at) ? "the message" : "the chat")
        : pane !== null
          ? "terminal " + pane.getAttribute("data-pane-id")
          : at.closest(".vf-settings-dialog") !== null
            ? "Settings"
            : (typeof at.className === "string" && at.className !== "" ? at.className : at.tagName.toLowerCase());
  const r = glass?.getBoundingClientRect();
  return {
    view: document.querySelector(".vf-views-line")?.getAttribute("data-view") ?? "absent",
    window: { width: innerWidth, height: innerHeight },
    small: glass === null ? null : {
      spark: glass.querySelector(".vf-small-chat")?.getAttribute("data-spark") ?? null,
      open: glass.getAttribute("data-open") === "true",
      reach: !glass.hasAttribute("inert"),
      shown: getComputedStyle(glass).visibility === "visible",
      box: { left: r.left, top: r.top, right: r.right, bottom: r.bottom },
      draft: draftIn(glass),
      caret: caretIn(glass.querySelector(".vf-chat-input")),
    },
    chat: draftIn(own) === null ? null : {
      spark: own.querySelector('.vf-chat-row[aria-pressed="true"]')?.getAttribute("data-spark") ?? null,
      draft: draftIn(own),
    },
    composers: document.querySelectorAll(".vf-chat-input").length,
    keyboard,
    inUse: document.hasFocus(),
  };
})()`;

/** Where the open chat stands in a window this size: under the row, or under the terminals' title bar. */
export function chatPlaceIn(window: SparkChatSeen["window"], bar: boolean): Box {
  const top = bar ? CHAT_PLACE.barTop : CHAT_PLACE.top;
  const right = window.width - CHAT_PLACE.right;
  return {
    left: right - CHAT_PLACE.width,
    top,
    right,
    bottom: top + Math.min(CHAT_PLACE.height, window.height - CHAT_PLACE.leaves),
  };
}

const px = (box: Box): string =>
  `${Math.round(box.left)}, ${Math.round(box.top)} to ${Math.round(box.right)}, ${Math.round(box.bottom)}`;

/** What `spark`'s star opened: her chat, whole and where it stands, its message holding `draft` and the caret, and the one
 * composer in the page. */
export function judgeOpened(
  seen: SparkChatSeen,
  want: { readonly spark: string; readonly draft: string; readonly bar: boolean },
): string[] {
  const { small } = seen;
  if (small === null || !small.open) return ["the star opened no chat"];
  const problems: string[] = [];
  if (small.spark !== want.spark)
    problems.push(`the chat is ${small.spark}'s, not ${want.spark}'s`);
  if (!small.shown || !small.reach) problems.push("the chat is open and can't be seen or reached");
  if (small.draft !== want.draft)
    problems.push(
      `its message holds ${JSON.stringify(small.draft)}, not ${JSON.stringify(want.draft)}`,
    );
  if (seen.keyboard !== "the message")
    problems.push(`the caret is not in its message: the keyboard is with ${seen.keyboard}`);
  const place = chatPlaceIn(seen.window, want.bar);
  const off = (["left", "top", "right", "bottom"] as const).some(
    (side) => Math.abs(small.box[side] - place[side]) > 1,
  );
  if (off) problems.push(`it stands at ${px(small.box)}, not at ${px(place)}`);
  if (seen.composers !== 1) problems.push(`${seen.composers} composers stand in the page, not one`);
  return problems;
}

/** Open in Chat: Chat's own view on that spark, its message as it was, and no chat over it. */
export function judgeInChat(
  seen: SparkChatSeen,
  want: { readonly spark: string; readonly draft: string },
): string[] {
  const problems: string[] = [];
  if (seen.view !== "assistant") problems.push(`the window shows ${seen.view}, not Chat`);
  if (seen.small !== null) problems.push("a chat still stands over Chat's own view");
  if (seen.chat === null) problems.push("Chat draws no thread to write in");
  else {
    if (seen.chat.spark !== want.spark)
      problems.push(`Chat shows ${seen.chat.spark}, not ${want.spark}`);
    if (seen.chat.draft !== want.draft)
      problems.push(
        `Chat's composer holds ${JSON.stringify(seen.chat.draft)}, not ${JSON.stringify(want.draft)}`,
      );
  }
  if (seen.composers !== 1) problems.push(`${seen.composers} composers stand in the page, not one`);
  return problems;
}

/** Folded behind its star: kept, off the screen, out of reach, and without the keyboard. */
export function judgeFolded(seen: SparkChatSeen): string[] {
  const { small } = seen;
  if (small === null) return ["the chat is gone, not folded: nothing keeps its message"];
  const problems: string[] = [];
  if (small.open) problems.push("the chat is still open");
  if (small.shown) problems.push("the folded chat is still on the screen");
  if (small.reach) problems.push("the folded chat can still be reached");
  if (seen.keyboard === "the message" || seen.keyboard === "the chat")
    problems.push("the folded chat still has the keyboard");
  return problems;
}

/** What the terminals did while a chat was written in over them. */
export interface TerminalsHeard {
  /** how often one took the keyboard for itself */
  readonly asked: number;
  /** the keys that went down on one */
  readonly keys: number;
}

/** The caret stayed in the message through ⌘2, for every key: `draft` is all that was typed, before it and after. Terminals
 * that never asked for the keyboard took nothing and showed nothing. */
export function judgeKeptCaret(
  seen: SparkChatSeen,
  heard: TerminalsHeard,
  want: { readonly spark: string; readonly draft: string },
): string[] {
  const problems = judgeOpened(seen, { ...want, bar: false });
  if (seen.view !== "godview") problems.push(`the window shows ${seen.view}, not Godview`);
  if (heard.asked === 0)
    problems.push(
      seen.inUse
        ? "no terminal asked for the keyboard as Godview showed, so nothing was tried"
        : "the window is not the one in use, where no terminal asks for the keyboard, so nothing was tried",
    );
  if (heard.asked > ASKS_MOST)
    problems.push(`the terminals and the message passed the keyboard on ${heard.asked} times`);
  if (heard.keys > 0) problems.push(`a terminal was given ${heard.keys} of the keys typed`);
  return problems;
}

/** Esc folded the chat and the terminal that had the keyboard before it has it again. */
export function judgeGivenBack(before: SparkChatSeen, after: SparkChatSeen): string[] {
  if (!before.keyboard.startsWith("terminal "))
    return [`no terminal had the keyboard before the chat opened, but ${before.keyboard}`];
  const problems = judgeFolded(after);
  if (after.keyboard !== before.keyboard)
    problems.push(`the keyboard went to ${after.keyboard}, not back to ${before.keyboard}`);
  return problems;
}

/** Settings over an open chat: it has the keyboard, and the chat stands under it out of reach, its message `draft`. */
export function judgeUnderSettings(seen: SparkChatSeen, draft: string): string[] {
  const { small } = seen;
  if (small === null || !small.open) return ["the chat under Settings is no longer open"];
  const problems: string[] = [];
  if (seen.keyboard !== "Settings")
    problems.push(`Settings never took the keyboard: it is with ${seen.keyboard}`);
  if (small.reach) problems.push("the chat under Settings can still be reached");
  if (small.draft !== draft)
    problems.push(`its message holds ${JSON.stringify(small.draft)}, not ${JSON.stringify(draft)}`);
  return problems;
}

/** The chat open and its message being written in, the caret after `caret` letters of `draft`. */
export function judgeCaretAt(
  seen: SparkChatSeen,
  want: { readonly spark: string; readonly draft: string; readonly caret: number },
): string[] {
  const problems = judgeOpened(seen, { ...want, bar: false });
  const at = seen.small?.caret ?? null;
  if (at !== want.caret)
    problems.push(`the caret stands after ${at} letters of its message, not after ${want.caret}`);
  return problems;
}

// ── THE TITLE BAR ──────────────────────────────────────────────────────────────────────────────────────────────────

/** A box of the page that says something of the window's drag (`-webkit-app-region`). */
export interface DragRegion extends Box {
  readonly drag: boolean;
  /** whose it is, by its class */
  readonly of: string;
}

/** A control in the bar: its box, and what the page finds at its middle. */
export interface BarControl {
  readonly name: string;
  readonly box: Box | null;
  /** "itself", else what lies on it */
  readonly hit: string;
}

/** The terminals' title bar as the page draws it. */
export interface TitleBarSeen {
  readonly bar: Box | null;
  readonly grip: Box | null;
  /** the deck's own: minimize and restore */
  readonly buttons: Box | null;
  /** the sparks' row, where it stands in the bar */
  readonly row: Box | null;
  /** the row's stars, left to right */
  readonly stars: readonly BarControl[];
  /** Apps, then Search, where they stand in the bar */
  readonly controls: readonly BarControl[];
  /** the middle of each gap between two stars, and what a press there lands on */
  readonly gaps: readonly { readonly x: number; readonly y: number; readonly hit: string }[];
  /** every box with a say in the window's drag, in the document's order */
  readonly regions: readonly DragRegion[];
}

/** `TitleBarSeen`, as `executeJavaScript` reads it. */
export const READ_BAR = `(() => {
  const boxOf = (el) => {
    if (el === null) return null;
    const { left, top, right, bottom } = el.getBoundingClientRect();
    return { left, top, right, bottom };
  };
  const nameOf = (el) =>
    el === null
      ? "nothing"
      : typeof el.className === "string" && el.className !== ""
        ? el.className.split(" ")[0]
        : el.tagName.toLowerCase();
  const bar = document.querySelector(".vf-cover .vf-godview-deck-lip");
  const control = (name, el) => {
    const box = boxOf(el);
    const hit = box === null ? null : document.elementFromPoint((box.left + box.right) / 2, (box.top + box.bottom) / 2);
    return { name, box, hit: hit !== null && el.contains(hit) ? "itself" : nameOf(hit) };
  };
  const row = document.querySelector('.vf-sparks-row[data-bar="true"]');
  const stars = [...(row?.querySelectorAll(".vf-sparks-star:not([data-leaving])") ?? [])]
    .map((star) => control((star.getAttribute("aria-label") ?? "").split("'s chat")[0], star))
    .sort((a, b) => a.box.left - b.box.left);
  const gaps = stars.slice(1).map((star, at) => {
    const x = (stars[at].box.right + star.box.left) / 2;
    const y = (star.box.top + star.box.bottom) / 2;
    const hit = document.elementFromPoint(x, y);
    return { x, y, hit: hit !== null && bar !== null && bar.contains(hit) ? "the bar" : nameOf(hit) };
  });
  const regions = [];
  for (const el of document.querySelectorAll("*")) {
    const style = getComputedStyle(el);
    const says = style.getPropertyValue("-webkit-app-region") || style.getPropertyValue("app-region");
    if ((says !== "drag" && says !== "no-drag") || style.visibility !== "visible") continue;
    const box = boxOf(el);
    if (box.right > box.left && box.bottom > box.top) regions.push({ ...box, drag: says === "drag", of: nameOf(el) });
  }
  return {
    bar: boxOf(bar),
    grip: boxOf(document.querySelector(".vf-cover .vf-godview-deck-grip-hit")),
    buttons: boxOf(document.querySelector(".vf-cover .vf-godview-deck-controls")),
    row: boxOf(row),
    stars,
    controls: [
      control("Apps", document.querySelector('.vf-package-circle[data-bar="true"] .vf-package-button')),
      control("Search", document.querySelector('.vf-peek-find[data-bar="true"] .vf-peek-button')),
    ],
    gaps,
    regions,
  };
})()`;

/** What decides whether a hand's press at this point moves the window; undefined: nothing does, and the press is the
 * page's. Chromium hands Electron every visible box that has a say, in the document's order, and Electron adds each
 * `drag` to the window's region and cuts each `no-drag` out of it in that order. So the last one over a point decides,
 * whatever is drawn on top: also a layer nobody sees that takes no pointer (Electron 45.6.0's own log of the regions of
 * such a page, 2026-12-26). */
export function regionAt(
  regions: readonly DragRegion[],
  x: number,
  y: number,
): DragRegion | undefined {
  return regions
    .filter((at) => x >= at.left && x < at.right && y >= at.top && y < at.bottom)
    .at(-1);
}

/** The row in the bar: `names` its stars, all of them in its own box, that box in the bar and clear of the grip and of the
 * deck's buttons, as Apps and Search are clear of the grip on its other side. */
export function judgeBarRow(seen: TitleBarSeen, names: readonly string[]): string[] {
  const { bar, grip, buttons, row, stars, controls } = seen;
  if (bar === null || grip === null || buttons === null)
    return ["the terminals draw no title bar with a grip and buttons in it"];
  if (row === null) return ["no row of sparks stands in the title bar"];
  const problems: string[] = [];
  const stand = stars.map((star) => star.name).join(", ");
  if (stand !== names.join(", "))
    problems.push(`the row holds ${stand || "no star"}, not ${names.join(", ")}`);
  if (row.top < bar.top || row.bottom > bar.bottom)
    problems.push(`the row, at ${px(row)}, stands out of the bar, at ${px(bar)}`);
  if (row.left < grip.right)
    problems.push(`the row begins at ${row.left}, over the grip, which ends at ${grip.right}`);
  if (row.right > buttons.left)
    problems.push(
      `the row ends at ${row.right}, over the deck's buttons, which begin at ${buttons.left}`,
    );
  for (const { name, box } of stars)
    if (box === null || box.left < row.left - 1 || box.right > row.right + 1)
      problems.push(`${name}'s star stands out of the row's own box`);
  for (const { name, box } of controls)
    if (box !== null && box.right > grip.left)
      problems.push(`${name} ends at ${box.right}, over the grip, which begins at ${grip.left}`);
  return problems;
}

/** The middle of a box and just inside each of its corners. */
function pointsIn(box: Box): readonly { readonly x: number; readonly y: number }[] {
  const { left, top, right, bottom } = box;
  return [
    { x: (left + right) / 2, y: (top + bottom) / 2 },
    { x: left + 1, y: top + 1 },
    { x: right - 1, y: top + 1 },
    { x: left + 1, y: bottom - 1 },
    { x: right - 1, y: bottom - 1 },
  ];
}

/** Whose a hand's press on the bar is: on Apps, on Search and on each star it is that control's, over its whole box; between
 * two stars it is the window's. */
export function judgeBarDrag(seen: TitleBarSeen): string[] {
  const problems: string[] = [];
  for (const { name, box, hit } of [...seen.controls, ...seen.stars]) {
    if (box === null) {
      problems.push(`${name} does not stand in the title bar`);
      continue;
    }
    if (hit !== "itself") problems.push(`a press on ${name} lands on ${hit}`);
    const mover = pointsIn(box)
      .map(({ x, y }) => regionAt(seen.regions, x, y))
      .find((region) => region?.drag === true);
    if (mover !== undefined)
      problems.push(`a hand's press on ${name} moves the window, by ${mover.of}`);
  }
  if (seen.gaps.length === 0) problems.push("no two stars stand side by side, so no gap was read");
  for (const { x, y, hit } of seen.gaps) {
    if (hit !== "the bar") problems.push(`a press between two stars lands on ${hit}, not the bar`);
    const region = regionAt(seen.regions, x, y);
    if (region?.drag !== true)
      problems.push(
        `a hand's press between two stars does not move the window (${region?.of ?? "nothing names it"})`,
      );
  }
  return problems;
}

// ── THE RUNGS ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** A spark of this rung's own. */
export interface RowSpark {
  readonly id: SparkId;
  readonly name: string;
}

export interface SparksRowRungOptions extends Pick<DeckAwayRungOptions, "deck"> {
  readonly handle: FielddHandle;
  /** what `hatchRowSparks` made */
  readonly sparks: readonly [RowSpark, RowSpark] | null;
  /** ⌘1 and ⌘2, the road a person takes (the smoke's `pressViewKey`) */
  readonly pressViewKey: (view: "canvas" | "godview") => void;
  /** the keyboard placed in the pane in use (the smoke's `focusDeck`) */
  readonly focusTerminal: () => Promise<void>;
}

/** Two sparks on the typed agent's stub, under This Mac, each once the stub has recorded its session: a rung that reads
 * what the stub was started with after this finds only its own. Null where no stub is staged, as for an injected root. */
export async function hatchRowSparks(
  handle: FielddHandle,
  staged: StagedTypedAgent | undefined,
): Promise<readonly [RowSpark, RowSpark] | null> {
  if (staged === undefined) return null;
  const nonce = Math.random().toString(36).slice(2, 8);
  const hatch = async (called: string, seed: number): Promise<RowSpark> => {
    const { spark } = ComposeSparksHatchResult.parse(
      await handle.client.request("compose.sparks.hatch", {
        name: `${called} ${nonce}`,
        face: { seed },
        agent: staged.agentId,
        profiles: [NATIVE_PROFILE_SET_ID],
        thinksUnder: NATIVE_PROFILE_SET_ID,
      }),
    );
    const folder = realpathSync(spark.folder);
    const deadline = Date.now() + 30_000;
    while (!readTypedAgentCalls(staged.calls).some((call) => call.tty && call.cwd === folder)) {
      if (Date.now() > deadline)
        throw new Error(`the stub recorded no session of ${spark.name} within 30000ms`);
      await sleep(100);
    }
    return { id: spark.id, name: spark.name };
  };
  return [await hatch("Row left", 4711), await hatch("Row right", 1207)];
}

/** Read until `right` finds nothing wrong, and answer the last reading either way: its judge says what was wrong. */
async function untilRight<T>(
  read: () => Promise<T>,
  right: (seen: T) => readonly string[],
  timeoutMs: number,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let seen = await read();
  while (right(seen).length > 0 && Date.now() < deadline) {
    await sleep(100);
    seen = await read();
  }
  return seen;
}

/** The rungs, in one window. */
export async function sparksRowRungs(
  win: BrowserWindow,
  opts: SparksRowRungOptions,
): Promise<Record<string, unknown>> {
  const { sparks, handle } = opts;
  if (sparks === null)
    return {
      unavailable: "nothing was staged: an injected FIELDD_DATA_DIR is someone else's root",
    };
  const verdict: Record<string, unknown> = {};
  const pin = (pinned: boolean) => async (spark: RowSpark) =>
    await handle.client.request("compose.sparks.pin", { spark: spark.id, pinned });
  try {
    // one after the other: a pin's place is when it was made
    for (const spark of sparks) await pin(true)(spark);
    win.focus();
    win.webContents.focus();
    const page = pageOf(win);
    verdict["canvas"] = await onCanvas(page, opts, sparks[0]);
    verdict["terminals"] = await overTerminals(page, opts, sparks[1]);
    verdict["bar"] = await inTheBar(win, page, opts, sparks);
    return verdict;
  } catch (error) {
    throw new Error(`${saidBy(error)} [read: ${JSON.stringify(verdict)}]`);
  } finally {
    // the window as the deck's rungs left it, whatever happened: the chat folded, the terminals up, and no star of ours
    await win.webContents.executeJavaScript(PUT_DOWN).catch(() => undefined);
    await Promise.all(sparks.map(pin(false))).catch(() => undefined);
  }
}

const PUT_DOWN = `(() => {
  globalThis.__vfSparksRowEar?.off();
  document.querySelector('.vf-small-chat-glass[data-open="true"] .vf-small-chat-act[aria-label="Minimize"]')?.click();
  document.querySelector('button[aria-label="Restore the terminals to their place"]')?.click();
  return true;
})()`;

/** The page's own hands, as these rungs use them. */
export interface Page {
  js<T>(expression: string): Promise<T>;
  chat(): Promise<SparkChatSeen>;
  /** a click at the middle of what `expression` finds, once it stands still with nothing on it */
  press(what: string, expression: string): Promise<void>;
  /** each letter down, its character, and up, into what has the keyboard */
  type(text: string): Promise<void>;
  /** the caret one letter back */
  left(): void;
  escape(): void;
}

/** A star of the row, by its spark's name. */
const starOf = (spark: RowSpark): string =>
  `[...document.querySelectorAll(".vf-sparks-row > .vf-sparks-star:not([data-leaving])")].find((star) => star.getAttribute("aria-label")?.startsWith(${JSON.stringify(`${spark.name}'s chat`)}))`;

function pageOf(win: BrowserWindow): Page {
  const input = win.webContents;
  const js = <T>(expression: string): Promise<T> =>
    input.executeJavaScript(expression, true) as Promise<T>;
  return {
    js,
    chat: () => js<SparkChatSeen>(READ_CHAT),
    press: async (what, expression) => {
      const middle = (): Promise<{ x: number; y: number; free: boolean } | null> =>
        js(`(() => {
          const el = ${expression};
          if (!el) return null;
          const { left, top, width, height } = el.getBoundingClientRect();
          const x = Math.round(left + width / 2);
          const y = Math.round(top + height / 2);
          const hit = document.elementFromPoint(x, y);
          return { x, y, free: hit !== null && el.contains(hit) };
        })()`);
      const deadline = Date.now() + 10_000;
      let was = await middle();
      let at = null;
      while (at === null) {
        if (Date.now() > deadline)
          throw new Error(`${what} never stood still with nothing on it (${JSON.stringify(was)})`);
        await sleep(150);
        const now = await middle();
        if (now?.free === true && now.x === was?.x && now.y === was.y) at = now;
        was = now;
      }
      const point = { x: at.x, y: at.y };
      input.sendInputEvent({ type: "mouseMove", ...point });
      await sleep(40);
      input.sendInputEvent({ type: "mouseDown", ...point, button: "left", clickCount: 1 });
      await sleep(50);
      input.sendInputEvent({ type: "mouseUp", ...point, button: "left", clickCount: 1 });
    },
    type: async (text) => {
      for (const keyCode of text) {
        input.sendInputEvent({ type: "keyDown", keyCode });
        input.sendInputEvent({ type: "char", keyCode });
        input.sendInputEvent({ type: "keyUp", keyCode });
        await sleep(15);
      }
    },
    left: () => {
      input.sendInputEvent({ type: "keyDown", keyCode: "Left" });
      input.sendInputEvent({ type: "keyUp", keyCode: "Left" });
    },
    escape: () => {
      input.sendInputEvent({ type: "keyDown", keyCode: "Escape" });
      input.sendInputEvent({ type: "keyUp", keyCode: "Escape" });
    },
  };
}

const saidBy = (error: unknown): string => (error instanceof Error ? error.message : String(error));

function hold(step: string, problems: readonly string[], seen: unknown): void {
  if (problems.length > 0)
    throw new Error(`${step}: ${problems.join("; ")} (${JSON.stringify(seen)})`);
}

/** Press the spark's star, and hold her chat to `draft` and, in the title bar, to its place there. */
async function openByStar(
  page: Page,
  spark: RowSpark,
  draft: string,
  bar = false,
): Promise<SparkChatSeen> {
  const right = (seen: SparkChatSeen): string[] =>
    judgeOpened(seen, { spark: spark.id, draft, bar });
  await page.press(`${spark.name}'s star`, starOf(spark));
  const seen = await untilRight(page.chat, right, 10_000);
  hold(`${spark.name}'s star`, right(seen), seen);
  return seen;
}

/** Type into the open chat's message, and hold it to all that was typed. */
async function write(page: Page, text: string, whole: string): Promise<void> {
  await page.type(text);
  const right = ({ small }: SparkChatSeen): string[] =>
    small?.draft === whole ? [] : [`the message holds ${JSON.stringify(small?.draft)}`];
  const seen = await untilRight(page.chat, right, 5_000);
  hold(`typed ${JSON.stringify(whole)}`, right(seen), seen);
}

/** Esc, and hold the chat to being folded behind its star. */
async function foldByEsc(page: Page, step: string): Promise<SparkChatSeen> {
  page.escape();
  const seen = await untilRight(page.chat, judgeFolded, 5_000);
  hold(step, judgeFolded(seen), seen);
  return seen;
}

/** ⌘1, and the page as Canvas shows. */
async function toCanvas(
  page: Page,
  opts: Pick<SparksRowRungOptions, "pressViewKey">,
): Promise<SparkChatSeen> {
  opts.pressViewKey("canvas");
  const right = ({ view }: SparkChatSeen): string[] =>
    view === "canvas" ? [] : [`it shows ${view}`];
  const seen = await untilRight(page.chat, right, 10_000);
  hold("⌘1 to Canvas", right(seen), seen);
  return seen;
}

/** What CANVAS types to the first spark, and leaves in her message. */
const ON_CANVAS = "carryon";

/** CANVAS. */
async function onCanvas(
  page: Page,
  opts: SparksRowRungOptions,
  spark: RowSpark,
): Promise<Record<string, unknown>> {
  await toCanvas(page, opts);
  // the terminal of the rung before lets go of the keyboard: here nothing has it as the star is pressed
  await page.js("document.activeElement?.blur?.()");
  const { small } = await openByStar(page, spark, "");
  await write(page, ON_CANVAS, ON_CANVAS);

  await page.press(
    "Open in Chat",
    `document.querySelector('.vf-small-chat-act[aria-label="Open in Chat"]')`,
  );
  const want = { spark: spark.id, draft: ON_CANVAS };
  const handed = await untilRight(page.chat, (seen) => judgeInChat(seen, want), 10_000);
  hold("Open in Chat", judgeInChat(handed, want), handed);

  const back = await toCanvas(page, opts);
  if (back.small !== null) hold("⌘1 from Chat", ["a chat came back over Canvas"], back);
  await openByStar(page, spark, ON_CANVAS);
  const folded = await foldByEsc(page, "Esc in the chat");
  return { opened: small?.box, inChat: handed.chat?.draft, kept: folded.small?.draft };
}

/** Counts what the terminals hear (`TerminalsHeard`), until its `off`. */
export const EAR_ON = `(() => {
  globalThis.__vfSparksRowEar?.off();
  const heard = { asked: 0, keys: 0 };
  const byTerminal = (event) =>
    event.target instanceof Element && event.target.closest(".vf-godview .terminal-input") !== null;
  const onFocus = (event) => { if (byTerminal(event)) heard.asked += 1; };
  const onKey = (event) => { if (byTerminal(event)) heard.keys += 1; };
  window.addEventListener("focusin", onFocus, true);
  window.addEventListener("keydown", onKey, true);
  globalThis.__vfSparksRowEar = {
    heard,
    off: () => {
      window.removeEventListener("focusin", onFocus, true);
      window.removeEventListener("keydown", onKey, true);
      delete globalThis.__vfSparksRowEar;
    },
  };
  return true;
})()`;

export const EAR_HEARD = `(globalThis.__vfSparksRowEar?.heard ?? { asked: 0, keys: 0 })`;

/** TERMINALS. */
async function overTerminals(
  page: Page,
  opts: SparksRowRungOptions,
  spark: RowSpark,
): Promise<Record<string, unknown>> {
  const [first, second] = ["before", "after"] as const;
  const whole = `${first}${second}`;
  await openByStar(page, spark, "");
  await write(page, first, first);
  await page.js(EAR_ON);
  opts.pressViewKey("godview");
  await opts.deck.until(
    (facts) => facts.active && facts.panes >= 1 && facts.wrapper?.state === "up",
    "⌘2 to Godview with its terminals up behind the chat",
    30_000,
  );
  // a pane asks for the keyboard as it comes up, a moment after the deck says it is; one that never does is held below
  const ears = (): Promise<TerminalsHeard> => page.js(EAR_HEARD);
  await untilRight(ears, ({ asked }) => (asked === 0 ? ["not asked yet"] : []), 5_000);
  await sleep(500);
  await page.type(second);
  const want = { spark: spark.id, draft: whole };
  const kept = await untilRight(
    async () => ({ seen: await page.chat(), heard: await ears() }),
    ({ seen, heard }) => judgeKeptCaret(seen, heard, want),
    5_000,
  );
  hold("⌘2 while a chat is written in", judgeKeptCaret(kept.seen, kept.heard, want), kept);
  await page.js("globalThis.__vfSparksRowEar?.off()");
  await foldByEsc(page, "Esc over the terminals");

  await opts.focusTerminal();
  const before = await page.chat();
  await openByStar(page, spark, whole);
  page.escape();
  const right = (after: SparkChatSeen): string[] => judgeGivenBack(before, after);
  const after = await untilRight(page.chat, right, 5_000);
  hold("Esc in a chat opened from a terminal", right(after), after);
  return { heard: kept.heard, draft: kept.seen.small?.draft, givenBackTo: after.keyboard };
}

/** Press a control of the bar, wait for what it opens, and fold that with Esc. */
async function pressInBar(
  page: Page,
  what: string,
  control: string,
  open: string,
): Promise<string[]> {
  try {
    await page.press(what, control);
  } catch (error) {
    return [saidBy(error)];
  }
  const reads = (wanted: boolean) =>
    untilRight(
      () => page.js<boolean>(open),
      (now) => (now === wanted ? [] : ["not yet"]),
      5_000,
    );
  if (!(await reads(true))) return [`a press on ${what} in the title bar opened nothing`];
  page.escape();
  return (await reads(false)) ? [`Esc left what ${what} opened standing`] : [];
}

/** Press a spark's star in the bar, hold her chat to its place under it, and fold that with Esc. */
async function pressStarInBar(
  page: Page,
  spark: RowSpark,
): Promise<{ readonly chat?: Box | undefined; readonly problems: readonly string[] }> {
  let chat: Box | undefined;
  try {
    chat = (await openByStar(page, spark, ON_CANVAS, true)).small?.box;
    await foldByEsc(page, "Esc in the chat under the title bar");
  } catch (error) {
    return { problems: [saidBy(error)] };
  }
  return { chat, problems: [] };
}

/** The title bar while it stands: read and judged, and Apps, Search and the first star pressed there. Each is pressed
 * whatever the reading said, so that one red names all that is wrong. */
export async function holdBar(
  page: Page,
  sparks: readonly [RowSpark, RowSpark],
): Promise<Record<string, unknown>> {
  const names = sparks.map((spark) => spark.name);
  const judge = (seen: TitleBarSeen): string[] => [
    ...judgeBarRow(seen, names),
    ...judgeBarDrag(seen),
  ];
  const bar = await untilRight(() => page.js<TitleBarSeen>(READ_BAR), judge, 5_000);
  const apps = await pressInBar(
    page,
    "Apps",
    `document.querySelector('.vf-package-circle[data-bar="true"] .vf-package-button')`,
    `document.querySelector(".vf-package-button")?.getAttribute("aria-expanded") === "true"`,
  );
  const search = await pressInBar(
    page,
    "Search",
    `document.querySelector('.vf-peek-find[data-bar="true"] .vf-peek-button')`,
    `document.querySelector('.vf-peek-pop[role="dialog"]') !== null`,
  );
  const star = await pressStarInBar(page, sparks[0]);
  const problems = [...judge(bar), ...apps, ...search, ...star.problems];
  hold("the sparks' row in the title bar", problems, bar);
  return { row: bar.row, grip: bar.grip, regions: bar.regions.length, chat: star.chat };
}

/** BAR. */
async function inTheBar(
  win: BrowserWindow,
  page: Page,
  opts: SparksRowRungOptions,
  sparks: readonly [RowSpark, RowSpark],
): Promise<Record<string, unknown>> {
  await click(win, 'button[aria-label="Maximize the terminals"]', "the Lip's maximize");
  await opts.deck.until(
    (facts) => facts.active && facts.wrapper?.state === "maximized",
    "maximize to fill the window, with the sparks' row",
    10_000,
  );
  await stageAtRest(win, "the rise to the top, with the sparks' row");
  const held = await holdBar(page, sparks);

  await click(win, 'button[aria-label="Restore the terminals to their place"]', "restore");
  await opts.deck.until(
    (facts) => facts.active && facts.wrapper?.state === "up",
    "restore to bring the sheet back, after the sparks' row",
    10_000,
  );
  await stageAtRest(win, "the fall back, after the sparks' row");
  return held;
}

// ── A CHAT UNDER SETTINGS ──────────────────────────────────────────────────────────────────────────────────────────

export interface SettingsOverChatOptions
  extends Pick<SparksRowRungOptions, "handle" | "sparks" | "pressViewKey"> {
  /** the page was loaded again after the smoke last opened Settings: its code is not there yet */
  readonly reloaded: boolean;
  /** ⌘5, the first pinned spark's chat, and ⌘, (the smoke's `pressProductChord`) */
  readonly pressChord: (key: "5" | ",") => void;
}

/** What SETTINGS types, and how many letters back the caret goes in it. */
const UNDER_SETTINGS = { word: "settle", back: 2 } as const;

/** SETTINGS, in one window, on Canvas. */
export async function settingsOverChatRung(
  win: BrowserWindow,
  opts: SettingsOverChatOptions,
): Promise<Record<string, unknown>> {
  if (opts.sparks === null)
    return {
      unavailable: "nothing was staged: an injected FIELDD_DATA_DIR is someone else's root",
    };
  if (!opts.reloaded)
    throw new Error("Settings over a chat: the page was not loaded again, so its code is there");
  const [spark] = opts.sparks;
  const pin = (pinned: boolean) =>
    opts.handle.client.request("compose.sparks.pin", { spark: spark.id, pinned });
  try {
    await pin(true);
    win.focus();
    win.webContents.focus();
    const page = pageOf(win);
    await toCanvas(page, opts);
    // here nothing has the keyboard as the key is pressed
    await page.js("document.activeElement?.blur?.()");
    return { held: await holdUnderSettings(page, spark, opts.pressChord) };
  } finally {
    await win.webContents.executeJavaScript(PUT_DOWN).catch(() => undefined);
    await pin(false).catch(() => undefined);
  }
}

/** Open the spark's chat by its key, put the caret back into a word, and hold it there through Settings, twice: what the
 * message held each time. */
export async function holdUnderSettings(
  page: Page,
  spark: RowSpark,
  pressChord: SettingsOverChatOptions["pressChord"],
): Promise<string[]> {
  // the key is nobody's until its star stands
  const stands = (): Promise<boolean> => page.js(`${starOf(spark)} !== undefined`);
  if (!(await untilRight(stands, (now) => (now ? [] : ["not yet"]), 10_000)))
    throw new Error(`${spark.name}'s star never stood in the row`);
  pressChord("5");
  const opened = (seen: SparkChatSeen): string[] =>
    judgeOpened(seen, { spark: spark.id, draft: "", bar: false });
  const first = await untilRight(page.chat, opened, 10_000);
  hold("⌘5", opened(first), first);

  /** The message being written, held to `draft` with the caret after `caret` letters of it. */
  const holdCaret = async (step: string, draft: string, caret: number): Promise<void> => {
    const right = (seen: SparkChatSeen): string[] =>
      judgeCaretAt(seen, { spark: spark.id, draft, caret });
    const seen = await untilRight(page.chat, right, 5_000);
    hold(step, right(seen), seen);
  };
  let draft: string = UNDER_SETTINGS.word;
  let caret = draft.length - UNDER_SETTINGS.back;
  await page.type(draft);
  await holdCaret(`typed ${JSON.stringify(draft)}`, draft, draft.length);
  for (let back = 0; back < UNDER_SETTINGS.back; back += 1) page.left();
  await holdCaret("the caret two letters back", draft, caret);

  const held: string[] = [];
  for (const [time, letter] of [
    ["the first time", "x"],
    ["the second time", "y"],
  ] as const) {
    pressChord(",");
    const under = (seen: SparkChatSeen): string[] => judgeUnderSettings(seen, draft);
    const over = await untilRight(page.chat, under, 10_000);
    hold(`⌘, over the chat, ${time}`, under(over), over);
    page.escape();
    await holdCaret(`Esc in Settings, ${time}`, draft, caret);
    await page.type(letter);
    draft = `${draft.slice(0, caret)}${letter}${draft.slice(caret)}`;
    caret += letter.length;
    await holdCaret(`a letter typed after Settings, ${time}`, draft, caret);
    held.push(draft);
  }
  await foldByEsc(page, "Esc in the chat, after Settings");
  return held;
}
