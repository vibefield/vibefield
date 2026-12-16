// MK-6 — MORE IN PLUGINS…, THE PEGBOARD SWITCH, THE PACKS' PICTURES AND PUT ONE ON THE DESK, IN THE PRODUCT (smoke:canvas
// and smoke:market; DESIGN.md §8 "The pegboard", its More in Plugins…; §8 "Plugins — the frame's second popup", "In
// packs"). Read back off the DOM the chrome drew and off the desk's door (`window.__vfDesk`: the tray's anchor, the
// selection's, the census), as DK-13's rows are (smoke-pegboard.ts):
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
//   PEG — smoke:canvas, after MORE (PK-9, 2026-12-16; §8 "In packs", "On the pegboard"). Plugins opened from the
//          palette, the Essential pack's Note picked, its On the pegboard switched off: the board, raised on Essential,
//          hangs no Note; switched on again, it hangs one. The row leaves it on.
//   PICTURES — smoke:canvas, after PEG (PK-8, PK-9; §8 "In packs", "The pictures"). The Essential pack's mat stands on its
//          picture, and each file its style names, by day and by night, loads in the window under the window's own
//          policy at its drawn size, 1856 × 460, from neither the web nor a file.
//   LAY — smoke:market, after an install (PK-9; §8 "In packs", "The act"; it read RISE, the board risen by Show on the
//          pegboard, which went with the tabs). The installed pack's mat picked, the band names its object, and Put one
//          on the desk folds Plugins: one object of that type lies in the middle of the view, selected, and ⌘Z takes it
//          back in one step. Over Godview the frame turns to Canvas first and lays it there; that one stays, for REMOVE.
// Words are §9's ("The plugins' words"). Every act is found by its words, a mat by its name, never by a class alone, so
// the rows read what a person reads. Every press is `sendInputEvent`, and no window is made the key window
// (smoke-window.test.ts).

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BrowserWindow } from "electron";
import { BOARD_PACKS, filterChosen, judgeCentred } from "./smoke-pegboard";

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

/** §9 "The plugins' words", "In packs" (MK-S1…MK-S7): the popup to assistive tech, its body, the Essential pack's mat and
 * what it says, each of its objects' line, which the band says of the one picked, and the words the rows press. */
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
  /** after a mat's name, to assistive tech, for a pack you don't have */
  notInstalled: ", not installed",
  install: "Install",
  update: "Update",
  /** the band's act */
  lay: "Put one on the desk",
  /** the band's switch, by its name */
  onPegboard: "On the pegboard",
  details: "Details",
  remove: "Remove this pack…",
} as const;

/** The Essential pack's note: what PEG switches off and on (it hangs on the board, `ESSENTIAL_HUNG`). */
export const ESSENTIAL_NOTE = { type: "desk.note", name: "Note" } as const;

/** The Essential pack's picture as the pack's build drew it (`plugins/essential/assets/picture`, day and night alike). */
export const ESSENTIAL_PICTURE = { w: 1856, h: 460 } as const;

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

/** The switch and the board as PEG reads them, once with the switch off and once on: the switch's state as drawn
 * (`aria-checked`; null: no switch stood), and whether the board, raised on Essential, hangs the object. */
export interface PegSeen {
  readonly checked: boolean | null;
  readonly hung: boolean;
}

/** PEG: switched off, the board hangs the object no more; switched on, it hangs it again. */
export function judgePeg(type: string, off: PegSeen, on: PegSeen): string[] {
  const problems: string[] = [];
  if (off.checked === null) return [`the band showed no "${PACKS_WORDS.onPegboard}" switch`];
  if (off.checked) problems.push("the switch did not turn off");
  if (off.hung) problems.push(`the board still hangs ${type} with it off`);
  if (on.checked !== true) problems.push("the switch did not turn back on");
  if (!on.hung) problems.push(`the board does not hang ${type} again with it on`);
  return problems;
}

/** One picture file a mat's style names, as the window loaded it: the value as written (`url("…")`), the address in it,
 * and the image's natural size once loaded. */
export interface PictureLoaded {
  readonly named: string;
  readonly url: string | null;
  readonly loaded: boolean;
  readonly w: number;
  readonly h: number;
}

/** The Essential pack's mat as PICTURES reads it: what it stands on (`data-ground`), and its two files. */
export interface MatPictureSeen {
  readonly ground: string | null;
  readonly day: PictureLoaded;
  readonly night: PictureLoaded;
}

/** The address in a stylesheet's `url(…)`, quoted or not; null when the value names none. */
export function cssUrl(value: string): string | null {
  const hit = /^url\(\s*(["']?)(.*?)\1\s*\)$/u.exec(value.trim());
  return hit === null || hit[2] === undefined || hit[2] === "" ? null : hit[2];
}

/** PICTURES: the mat on its picture, and each file loaded through the app's own scheme (never the web, never a file) at
 * the size the pack's build drew. */
export function judgeMatPicture(seen: MatPictureSeen | null): string[] {
  if (seen === null) return [`no "${PACKS_WORDS.essential}" mat stood among the packs`];
  const problems: string[] = [];
  if (seen.ground !== "picture")
    problems.push(`the Essential pack's mat stands on ${String(seen.ground)}, not its picture`);
  for (const side of ["day", "night"] as const) {
    const file = seen[side];
    if (file.url === null) {
      problems.push(`the mat names no ${side} picture (${JSON.stringify(file.named)})`);
      continue;
    }
    const scheme = /^([a-z][a-z0-9+.-]*):/iu.exec(file.url)?.[1]?.toLowerCase() ?? "";
    if (scheme === "http" || scheme === "https" || scheme === "file" || scheme === "")
      problems.push(`the ${side} picture comes from ${scheme === "" ? "no scheme" : `${scheme}:`}`);
    if (!file.loaded) {
      problems.push(`the ${side} picture did not load`);
      continue;
    }
    if (file.w !== ESSENTIAL_PICTURE.w || file.h !== ESSENTIAL_PICTURE.h)
      problems.push(
        `the ${side} picture is ${file.w} × ${file.h}, not ${ESSENTIAL_PICTURE.w} × ${ESSENTIAL_PICTURE.h}`,
      );
  }
  return problems;
}

/** The desk as LAY reads it after Put one on the desk: the popup, the frame's view, the objects of the type laid, the
 * selection (its count, its box, the view it was placed in), the band's refusal if the popup stayed, and the objects
 * left after ⌘Z (null: no ⌘Z asked). */
export interface LaySeen {
  readonly popupOpen: boolean;
  readonly note: string | null;
  readonly view: string | null;
  readonly laid: number;
  readonly selected: number;
  readonly box: Rect | null;
  readonly deskView: { readonly width: number; readonly height: number } | null;
  readonly undone: number | null;
}

/** LAY: Plugins folded, the frame on Canvas, one of the type laid in the middle of the view and selected, and ⌘Z
 * taking it back in one step. */
export function judgeLay(seen: LaySeen, type: string): string[] {
  const problems: string[] = [];
  if (seen.popupOpen)
    problems.push(
      `Plugins did not fold${seen.note === null ? "" : ` (the band says "${seen.note}")`}`,
    );
  if (seen.view !== null && seen.view !== "canvas")
    problems.push(`the frame stayed on ${seen.view}, not Canvas`);
  if (seen.laid !== 1) problems.push(`${seen.laid} ${type} laid, not 1`);
  else {
    if (seen.selected !== 1) problems.push(`${seen.selected} selected, not the one laid`);
    else if (seen.deskView !== null) problems.push(...judgeCentred(seen.deskView, seen.box));
  }
  if (seen.undone !== null && seen.undone !== 0)
    problems.push(`⌘Z left ${seen.undone} ${type} more than before, not 0`);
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
export const POPUP = `[role="dialog"][aria-label=${JSON.stringify(PACKS_WORDS.popup)}]`;
/** Its body of mats, by its name. */
export const PACKS = `${POPUP} [aria-label="${PACKS_WORDS.body}"]`;

/** An expression: the mat whose name is `title` (a pack you have) or `title` with ", not installed" (one you don't), its
 * centre scrolled into sight; null while none shows. A pack of one object is one button; a mat of several is pressed by
 * its objects' names instead (`pressWords` over `PACKS`). */
export function matAt(title: string): string {
  return `(() => {
    const names = ${JSON.stringify([title, `${title}${PACKS_WORDS.notInstalled}`])};
    const mat = [...document.querySelectorAll(${JSON.stringify(`${PACKS} button[aria-label]`)})].find((m) =>
      names.includes(m.getAttribute("aria-label")),
    );
    if (mat === undefined || mat.getClientRects().length === 0) return null;
    mat.scrollIntoView({ block: "nearest" });
    const r = mat.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  })()`;
}

/** An expression: the pill on the mat whose name is `title`, as `matAt` names it, when its words are `words`; null
 * while none shows. */
export function pillAt(title: string, words: string): string {
  return `(() => {
    const names = ${JSON.stringify([title, `${title}${PACKS_WORDS.notInstalled}`])};
    const slot = [...document.querySelectorAll(${JSON.stringify(`${PACKS} .vf-pack-slot`)})].find((s) =>
      [...s.children].some((m) => m.classList.contains("vf-pack-mat") && names.includes(m.getAttribute("aria-label"))),
    );
    const pill = slot === undefined ? null : slot.querySelector(":scope > button.vf-pack-pill");
    if (pill === null || (pill.textContent ?? "").trim() !== ${JSON.stringify(words)}) return null;
    pill.scrollIntoView({ block: "nearest" });
    const r = pill.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  })()`;
}

/** An expression: the band's name (what is picked), or null while no band names one. */
export const BAND_NAME = `(document.querySelector(${JSON.stringify(`${POPUP} .vf-pack-band h2`)})?.textContent ?? null)`;

/** An expression: true while the band names `name`. */
export const bandNames = (name: string): string => `${BAND_NAME} === ${JSON.stringify(name)}`;

/** "Reading the plugin list…" (§9), the list's line while a read runs */
const READING = "Reading the plugin list…";
/** The popup's mats drawn and its read on open done: the list's line (where one stands) says the read no more. */
export const READ_DONE = `(() => {
  if (document.querySelector(${JSON.stringify(PACKS)}) === null) return false;
  const line = document.querySelector(${JSON.stringify(`${POPUP} .vf-pack-list-line [role="status"]`)});
  return !(line?.textContent ?? "").startsWith(${JSON.stringify(READING)});
})()`;

/** Plugins opened by the palette's act (`plugins`: Plugins…; `plugins-updates`: Check plugins for updates — the same
 * page since MK-S7), and its read on open awaited: it ends within fieldd's fetch timeout (20 s, plugin-install.ts). */
export async function openFromPalette(
  hands: WindowHands,
  act: "plugins" | "plugins-updates" = "plugins",
): Promise<void> {
  await hands.chord("k");
  await hands.until(
    "the palette",
    5_000,
    `document.querySelector(".vf-palette-layer[data-visible]") !== null`,
  );
  await hands.pressAt(`.vf-command-palette [data-row="${act}"]`);
  await hands.until(
    "Plugins open",
    5_000,
    `document.querySelector(${JSON.stringify(POPUP)}) !== null`,
  );
  await hands.until("the read on open done", 25_000, READ_DONE);
}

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
const MATS_DRAWN = `(document.querySelector(${JSON.stringify(PACKS)})?.textContent ?? "").includes(${JSON.stringify(PACKS_WORDS.essential)})`;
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
/** The band's On the pegboard switch, by its name. */
const PEG_SWITCH = `${POPUP} .vf-pack-band [role="switch"][aria-label="${PACKS_WORDS.onPegboard}"]`;
/** An expression: the switch's state as drawn; null while none stands. */
const PEG_CHECKED = `(() => {
  const s = document.querySelector(${JSON.stringify(PEG_SWITCH)});
  return s === null ? null : s.getAttribute("aria-checked") === "true";
})()`;
/** An expression: true while the board hangs `type` among what it shows — read off the desk's own drawing (`specimens`),
 * as DK-13's FILTERS row reads a chosen pack, for a chosen pack shows its objects alone through ICE's `tray.only`. */
const hangs = (type: string): string =>
  `(globalThis.__vfDesk.pegboard()?.specimens ?? []).some((s) => s.type === ${JSON.stringify(type)})`;
/** An expression: the two picture files the Essential pack's mat's style names, as written, and what the mat stands on;
 * null while no such mat stands. */
const MAT_PICTURE_NAMED = `(() => {
  const mat = [...document.querySelectorAll(${JSON.stringify(`${PACKS} .vf-pack-mat`)})].find(
    (m) => m.getAttribute("aria-label") === ${JSON.stringify(PACKS_WORDS.essential)},
  );
  const slot = mat?.closest(".vf-pack-slot") ?? null;
  if (mat === undefined || slot === null) return null;
  return {
    ground: mat.getAttribute("data-ground"),
    day: slot.style.getPropertyValue("--vf-pack-day"),
    night: slot.style.getPropertyValue("--vf-pack-night"),
  };
})()`;
/** An expression: `url` loaded by an Image in the window, under the window's own policy; its natural size once loaded,
 * or not loaded (an error, a refusal, or nothing in 10 s). */
const loadPicture = (url: string): string => `new Promise((done) => {
  const img = new Image();
  const timer = setTimeout(() => done({ loaded: false, w: 0, h: 0 }), 10000);
  img.onload = () => { clearTimeout(timer); done({ loaded: true, w: img.naturalWidth, h: img.naturalHeight }); };
  img.onerror = () => { clearTimeout(timer); done({ loaded: false, w: 0, h: 0 }); };
  img.src = ${JSON.stringify(url)};
})`;

export interface MoreRowsDriver {
  readonly win: BrowserWindow;
  readonly shotDir: string | undefined;
  readonly say: (line: string) => void;
}

/** `run` with the window's page told it is focused, as a person's is while they use it (PT-5d, M25): the smoke's window is
 * shown inactive, so its page shows no focus. Where the debugger was attached before, what it told the page stands. */
async function asFocused<T>(win: BrowserWindow, run: () => Promise<T>): Promise<T> {
  const dbg = win.webContents.debugger;
  if (dbg.isAttached()) {
    await dbg.sendCommand("Emulation.setFocusEmulationEnabled", { enabled: true });
    return await run();
  }
  dbg.attach("1.3");
  try {
    await dbg.sendCommand("Emulation.setFocusEmulationEnabled", { enabled: true });
    return await run();
  } finally {
    dbg.detach(); // the emulation goes with the session
  }
}

/** MORE, PEG and PICTURES (above), over smoke:canvas's first board after DK-13's rows. The problems, in words. */
export async function moreRows(d: MoreRowsDriver): Promise<string[]> {
  const hands = handsOver(d.win, d.shotDir);
  const { js, until, key } = hands;
  const problems: string[] = [];
  // MK-6 (2026-11-21): the part running now, said in a wait's words when it runs out, so a red names
  // which of the board openings it was (PLACE, TAB, PRESS, PEG)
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
  /** a wait that answers whether it held, never throws: a row reads what stands once it ends and judges that */
  const held = (label: string, timeoutMs: number, expression: string): Promise<boolean> =>
    until(label, timeoutMs, expression).then(
      () => true,
      () => false,
    );
  /** the popup folded and the board shut, whichever stands: a part that threw leaves the next one where it would start */
  const tidy = async (): Promise<void> => {
    for (let i = 0; i < 3 && !(await js<boolean>(POPUP_SHUT)); i += 1) await key("Escape");
    if (!(await js<boolean>(BOARD_SHUT))) await key("Escape");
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
    } else {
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
      // took none and Plugins never opened (item 649, 2026-11-21). In a page that is focused, as theirs is: the desk's
      // keymap leaves ↵ to a button whose focus is SEEN (`:focus-visible`, desk-keys.ts), and an inactive window's is not
      const keyed = await asFocused(d.win, async () => {
        d.win.webContents.sendInputEvent({ type: "keyDown", keyCode: "Return" });
        d.win.webContents.sendInputEvent({ type: "char", keyCode: "\r" });
        d.win.webContents.sendInputEvent({ type: "keyUp", keyCode: "Return" });
        await sleep(80);
        return await opened("↵", null);
      });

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
    }
  } catch (error) {
    problems.push(`MORE (${part}): ${error instanceof Error ? error.message : String(error)}`);
    await tidy().catch(() => undefined);
  }

  // ── PEG: the Essential pack's Note off the board by its switch, then on again ─────────────────────────────────────
  part = "PEG";
  try {
    const note = ESSENTIAL_NOTE;
    /** Plugins opened, Note picked, its switch turned to `on`; the switch as drawn once it has, or as it stands when the
     * wait runs out */
    const turn = async (on: boolean): Promise<boolean | null> => {
      await openFromPalette(hands);
      // a mat of several is pressed by its objects' names; Plugins opens on Note in any case (the first that can be put
      // on a desk), so a mat drawn whole still picks it
      await hands.pressWords(PACKS, [note.name]);
      await until(`the band names ${note.name}`, 5_000, bandNames(note.name));
      const was = await js<boolean | null>(PEG_CHECKED);
      if (was !== null && was !== on) {
        await hands.pressAt(PEG_SWITCH);
        await held(`the switch ${on ? "on" : "off"}`, 5_000, `${PEG_CHECKED} === ${on}`);
      }
      const now = await js<boolean | null>(PEG_CHECKED);
      if (now !== null) await hands.shoot(`pk-9-peg-${on ? "on" : "off"}.png`);
      await key("Escape");
      await until("the popup folded", 5_000, POPUP_SHUT);
      return now;
    };
    /** the board raised on Essential, read once it hangs `type` as `want` says or the wait runs out, then shut */
    const board = async (want: boolean): Promise<boolean> => {
      await hands.pressAt(".vf-line-create");
      await settled();
      if (!(await hands.pressWords(".vf-pegboard-track", [BOARD_PACKS.essential])))
        throw new Error("the board offers no Essential");
      await until("the board showing Essential", 5_000, filterChosen(BOARD_PACKS.essential));
      const expression = want ? hangs(note.type) : `!(${hangs(note.type)})`;
      await held(`the board ${want ? "hanging" : "without"} ${note.type}`, 5_000, expression);
      const hung = await js<boolean>(hangs(note.type));
      await key("Escape");
      await until("the board shut", 5_000, BOARD_SHUT);
      return hung;
    };
    const offChecked = await turn(false);
    const off: PegSeen = {
      checked: offChecked,
      hung: offChecked === null ? true : await board(false),
    };
    const onChecked = offChecked === null ? null : await turn(true);
    const on: PegSeen = {
      checked: onChecked,
      hung: offChecked === null ? true : await board(true),
    };
    problems.push(...judgePeg(note.type, off, on).map((p) => `PEG: ${p}`));
    d.say(`SMOKE_CANVAS_PEG ${JSON.stringify({ off, on })}`);
  } catch (error) {
    problems.push(`PEG: ${error instanceof Error ? error.message : String(error)}`);
    await tidy().catch(() => undefined);
  }

  // ── PICTURES: the Essential pack's mat on its picture, each file loaded under the window's own policy ─────────────────
  part = "PICTURES";
  try {
    await openFromPalette(hands);
    // the pictures are read as the popup opens (`usePackPictures`), so the mat names them a moment after it stands
    await held(
      "the Essential pack's mat naming its picture",
      10_000,
      `(${MAT_PICTURE_NAMED})?.day !== ""`,
    );
    const named = await js<{ ground: string | null; day: string; night: string } | null>(
      MAT_PICTURE_NAMED,
    );
    let seen: MatPictureSeen | null = null;
    if (named !== null) {
      const file = async (value: string): Promise<PictureLoaded> => {
        const url = cssUrl(value);
        if (url === null) return { named: value, url, loaded: false, w: 0, h: 0 };
        const read = await js<{ loaded: boolean; w: number; h: number }>(loadPicture(url));
        return { named: value, url, ...read };
      };
      seen = { ground: named.ground, day: await file(named.day), night: await file(named.night) };
    }
    problems.push(...judgeMatPicture(seen).map((p) => `PICTURES: ${p}`));
    d.say(`SMOKE_CANVAS_PICTURES ${JSON.stringify(seen)}`);
    await hands.shoot("pk-9-pictures-light.png");
    await theme("dark");
    await hands.shoot("pk-9-pictures-dark.png");
    await theme("light");
    await key("Escape");
    await until("the popup folded", 5_000, POPUP_SHUT);
  } catch (error) {
    problems.push(`PICTURES: ${error instanceof Error ? error.message : String(error)}`);
    await tidy().catch(() => undefined);
  }
  return problems;
}

export interface LayRowsDriver {
  readonly win: BrowserWindow;
  readonly shotDir: string | undefined;
  readonly say: (line: string) => void;
  /** the installed pack's name on its mat (its plugin's title) */
  readonly title: string;
  /** its object, laid: its type and the name the band says */
  readonly object: { readonly type: string; readonly label: string };
  /** opens Plugins from where the window stands (the palette's Plugins…), its read awaited */
  readonly openPlugins: () => Promise<void>;
}

/** The desk after a lay: the popup, the band's refusal, the frame's view, the census of the type, the selection. */
const layRead = (type: string): string => `(() => {
  const d = globalThis.__vfDesk;
  const a = d.anchor();
  return {
    popupOpen: document.querySelector(${JSON.stringify(POPUP)}) !== null,
    note: document.querySelector(${JSON.stringify(`${POPUP} .vf-pack-band .vf-pack-note`)})?.textContent ?? null,
    view: document.querySelector(".vf-line")?.getAttribute("data-view") ?? null,
    count: d.census()[${JSON.stringify(type)}] ?? 0,
    selected: a?.count ?? 0,
    box: a?.box ?? null,
    deskView: a?.view ?? null,
  };
})()`;

interface LayRead {
  readonly popupOpen: boolean;
  readonly note: string | null;
  readonly view: string | null;
  readonly count: number;
  readonly selected: number;
  readonly box: Rect | null;
  readonly deskView: { readonly width: number; readonly height: number } | null;
}

/** LAY (above), from the installed pack's mat. The problems, in words. It leaves the one laid over Godview on the desk,
 * for REMOVE to find it drawn as missing. */
export async function layRows(d: LayRowsDriver): Promise<string[]> {
  const hands = handsOver(d.win, d.shotDir);
  const { js, until, key } = hands;
  const problems: string[] = [];
  const { type, label } = d.object;
  const count = async (): Promise<number> =>
    (await js<Record<string, number>>("globalThis.__vfDesk.census()"))[type] ?? 0;
  const held = (what: string, timeoutMs: number, expression: string): Promise<boolean> =>
    until(what, timeoutMs, expression).then(
      () => true,
      () => false,
    );
  /** Plugins opened, the pack's mat pressed and its object named on the band, then Put one on the desk pressed; what
   * stands once one more lies on the desk, or once the wait for it runs out */
  const lay = async (part: string, before: number): Promise<LayRead> => {
    await d.openPlugins();
    const at = await hands.atRest(matAt(d.title));
    if (at === null) throw new Error(`${part}: no mat named ${d.title} among the packs`);
    await hands.press(at);
    await until(`${part}: the band names ${label}`, 5_000, bandNames(label));
    if (!(await hands.pressWords(POPUP, [PACKS_WORDS.lay])))
      throw new Error(`${part}: the band offered no ${PACKS_WORDS.lay}`);
    await held(`${part}: Plugins folded`, 5_000, POPUP_SHUT);
    await held(
      `${part}: the frame on Canvas`,
      10_000,
      `document.querySelector(".vf-line")?.getAttribute("data-view") === "canvas"`,
    );
    await held(
      `${part}: one ${type} more`,
      10_000,
      `(globalThis.__vfDesk.census()[${JSON.stringify(type)}] ?? 0) > ${before}`,
    );
    await held(`${part}: it selected`, 5_000, "(globalThis.__vfDesk.anchor()?.count ?? 0) > 0");
    return js<LayRead>(layRead(type));
  };
  const seenOf = (read: LayRead, before: number, undone: number | null): LaySeen => ({
    popupOpen: read.popupOpen,
    note: read.note,
    view: read.view,
    laid: read.count - before,
    selected: read.selected,
    box: read.box,
    deskView: read.deskView,
    undone,
  });

  // ── on Canvas: laid, selected, in the middle of the view; ⌘Z takes it back in one step
  const before = await count();
  const read = await lay("LAY", before);
  await hands.shoot("pk-9-lay.png");
  let undone: number | null = null;
  if (read.count > before) {
    await key("z", [process.platform === "darwin" ? "meta" : "control"]);
    await held(
      "LAY: ⌘Z took it back",
      5_000,
      `(globalThis.__vfDesk.census()[${JSON.stringify(type)}] ?? 0) <= ${before}`,
    );
    undone = (await count()) - before;
  }
  const seen = seenOf(read, before, undone);
  problems.push(...judgeLay(seen, type).map((p) => `LAY: ${p}`));
  d.say(`SMOKE_MARKET_LAY ${JSON.stringify(seen)}`);
  if (read.popupOpen) await key("Escape");

  // ── over Godview: the popup folds, the frame turns to Canvas, and it is laid there; it stays, for REMOVE
  await hands.chord("2");
  await until(
    "Godview's cover",
    10_000,
    `document.querySelector(".vf-line")?.getAttribute("data-view") === "godview"`,
  );
  const coveredBefore = await count();
  const covered = seenOf(await lay("LAY COVERED", coveredBefore), coveredBefore, null);
  problems.push(...judgeLay(covered, type).map((p) => `LAY COVERED: ${p}`));
  d.say(`SMOKE_MARKET_LAY_COVERED ${JSON.stringify(covered)}`);
  if (covered.popupOpen) await key("Escape");
  await key("Escape");
  return problems;
}

/** Every expression the rows here send the window, each built as a row builds it: the tests compile them all, for a slip
 * in one would show only in a running app. */
export const MORE_READS: Readonly<Record<string, string>> = {
  MORE_READ,
  POPUP_BRIEF,
  BOARD_OPEN,
  BOARD_SETTLED,
  BOARD_SHUT,
  POPUP_OPEN,
  POPUP_SHUT,
  MATS_DRAWN,
  BOARD_FACTS,
  READ_DONE,
  BAND_NAME,
  PEG_CHECKED,
  pegTurned: `${PEG_CHECKED} === false`,
  hangs: hangs(ESSENTIAL_NOTE.type),
  hangsNot: `!(${hangs(ESSENTIAL_NOTE.type)})`,
  MAT_PICTURE_NAMED,
  pictureNamed: `(${MAT_PICTURE_NAMED})?.day !== ""`,
  loadPicture: loadPicture("vibefield-plugin://vibefield.essential/mat-day.webp"),
  bandNames: bandNames(ESSENTIAL_NOTE.name),
  matAt: matAt("Desk clock"),
  pillAt: pillAt("Desk clock", PACKS_WORDS.install),
  wordsAt: wordsAt(PACKS, [ESSENTIAL_NOTE.name]),
  layRead: layRead(ESSENTIAL_NOTE.type),
};
