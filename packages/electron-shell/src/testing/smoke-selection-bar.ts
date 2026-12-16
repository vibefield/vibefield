// DK-11 — THE SELECTION BAR, ITS MENU, RIGHT-CLICK AND THE STATUS LINE, IN THE PRODUCT (smoke:canvas; DESIGN.md §8 "The
// selection bar", "More, and a choice's menu", "An act that is a choice", "The status line", "The missing face"; R5–R12, R24, R26;
// OM-D4 … OM-D9).
//
// Driven by the desk's own input — a primary tap selects, ⇧ adds, a secondary press is a point the desk never acts
// on (ICE I28) that VibeField's `contextmenu` listener turns into its menu — over the first board at its arrival fit,
// each row read back off the DOM the chrome drew and off the desk's door (`window.__vfDesk`: the anchor it published,
// the bar's counters, the status line's said notices):
//   ONE      — the clock selected: the bar over its brackets (centred, its foot 10 above them, or 10 below under the
//              safe top; 16 from the sides; 40 tall), in the canon's order, Open first, the clock's dials a track and its
//              seconds hand a switch drawn by the bar's ONE path renderer, unlit (the first board lays the clock without it) and no
//              key printed for it; "Duplicate  ⌘D" and "Make a card  ⌘C" printed (R23 reversed; HN-D3, CS-D11 A);
//   TRY      — the pointer on the graphite dial: the clock wears it while it is there and is itself again when it leaves, the
//              document never written (ICE I68);
//   LIT      — the seconds hand's switch pressed on, then off: lit while it is on, its name the same both times (OM-D7);
//   TWO      — ⇧ and the note: one Make a card for both (never counted), and Clean up leading the bar;
//   TAPED    — the note taped from More: "Lift the tape" wearing `lift` where Duplicate stood, the bar no narrower; lifted again;
//   MENU     — More on the note: the small menu hung from More, holding only what the bar does not show, as wide as its rows,
//              inside 94…the line's reserve, 8 off the bar; the bar unmoved and no wider; Esc folds it;
//   RIGHT    — the whiteboard right-clicked, unselected: selected FIRST by the desk's pick, then the same menu opened;
//   MISSING  — the example clock's plugin turned off: the desk remounts, the status line says "Clock · plugin off" ONCE,
//              the clock's missing face selected names its type and word where its acts stood, Duplicate offered; on
//              again, drawn;
//   COUNTERS — the bar's placements ≤ the anchor's publishes; its renders a handful (never a render per frame).
// The stills: dk-11-bar-{light,dark}.png, dk-11-menu-{light,dark}.png, dk-11-missing.png.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BrowserWindow } from "electron";
import {
  DESK_FACTS,
  deskFactsWords,
  selectionWant,
  UNDER,
  waitSelectionTook,
} from "./smoke-desk-facts";

/** The example plugin's clock: its plugin id and its type are one (DK-6 input (b)). */
export const BAR_CLOCK = "vibefield.example.desk-clock";
/** The clock's acts on the selection bar (examples/plugins/desk-clock `CLOCK_SECONDS_ACT`, `CLOCK_DIAL_ACT`). */
export const BAR_CLOCK_ACT = "desk-clock.seconds";
export const BAR_CLOCK_DIAL = "desk-clock.dial";

/** A rect on screen, CSS px (window coordinates — the desk's view is the window). */
export interface ScreenRect {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** What the desk published (`handle.selection.anchor()`), as the door reads it. */
export interface DoorAnchor {
  readonly box: ScreenRect | null;
  readonly count: number;
  readonly locked: boolean;
  readonly view: { readonly width: number; readonly height: number };
}

/** The bar as the DOM shows it. */
export interface BarSeen {
  readonly shown: boolean;
  readonly open: boolean;
  /** the bar's own row (the 40 tall glass), window CSS px */
  readonly row: ScreenRect | null;
  /** the small menu, when open */
  readonly menu: ScreenRect | null;
  readonly dir: string | null;
  /** the cells in order: their acts, `track:<act>` for a choice's settings, `|` for a rule, `words:<label>` for a missing face's words */
  readonly cells: readonly string[];
  /** the Make a card pill's word (HN-D3, CS-D11 A) */
  readonly copy: string | null;
  readonly tips: Readonly<Record<string, string>>;
  /** each kind act's drawn glyph (`data-glyph`) */
  readonly glyphs: Readonly<Record<string, string | null>>;
  /** the switches that are lit */
  readonly lit: readonly string[];
  /** the menu's rows, as they are read, and its name (what it acts on) */
  readonly rows: readonly string[];
  readonly menuName: string | null;
}

/** The bar's counters (`__vfDesk.bar()`). */
export interface BarCounters {
  readonly publishes: number;
  readonly placements: number;
  readonly renders: number;
}

/** The numbers the canon places the bar by (DESIGN.md §8 "The selection bar" — Place; §10) — restated, as field-app's
 * `BAR` (`field/desk/bar/bar-geometry.ts`) holds them, because the shell imports no field-app. */
const PLACE = {
  above: 10,
  height: 40,
  safeTop: 94,
  /** kept from each side: 16 since the edges left (HN-8) — the notch's 26 + 16 until then */
  sides: 16,
  lowest: 120,
  foot: 80,
  /** the small menu this far off the bar */
  menuGap: 8,
} as const;
const near = (a: number, b: number, eps = 1.5): boolean => Math.abs(a - b) <= eps;

/**
 * Is the bar where the canon puts it over this anchor? Centred over the brackets (or held 16 from a side), its foot
 * 10 above them — or its top 10 below them, at least 94, when above would cross the safe top — its top never below
 * the window's foot less 120, 40 tall. Returns what is wrong, in words.
 */
export function judgeBarPlace(anchor: DoorAnchor, row: ScreenRect | null): string[] {
  const box = anchor.box;
  if (box === null) return ["the desk published no box for the selection"];
  if (row === null) return ["no bar was drawn over the selection"];
  const problems: string[] = [];
  const { width: W, height: H } = anchor.view;
  const w = row.x1 - row.x0;
  if (!near(row.y1 - row.y0, PLACE.height))
    problems.push(`the bar is ${row.y1 - row.y0} tall, not 40`);
  const centred = (box.x0 + box.x1) / 2 - w / 2;
  const x = Math.min(Math.max(centred, PLACE.sides), W - PLACE.sides - w);
  if (!near(row.x0, x))
    problems.push(`the bar's left is ${row.x0}, not ${x} (centred, 16 from the sides)`);
  const above = box.y0 - PLACE.above - PLACE.height;
  const lowest = H - PLACE.lowest;
  const y = Math.min(
    above >= PLACE.safeTop ? above : Math.max(box.y1 + PLACE.above, PLACE.safeTop),
    lowest,
  );
  if (!near(row.y0, y))
    problems.push(`the bar's top is ${row.y0}, not ${y} (its foot 10 off the brackets)`);
  if (row.y0 < PLACE.safeTop - 0.5)
    problems.push(`the bar's top ${row.y0} crosses the safe top (94)`);
  return problems;
}

/** Is the small menu where the canon hangs it from this bar? 8 off it, above or below; inside the safe top, the line's reserve and the
 * 16 at the sides; and the bar's own row where it stood, as wide as it was. */
export function judgeMenuPlace(
  view: { readonly width: number; readonly height: number },
  rowBefore: ScreenRect,
  seen: BarSeen,
): string[] {
  const problems: string[] = [];
  const { menu, row } = seen;
  if (!seen.open || menu === null) return ["the bar opened no menu"];
  if (
    row === null ||
    !near(row.x0, rowBefore.x0, 0.5) ||
    !near(row.x1, rowBefore.x1, 0.5) ||
    !near(row.y0, rowBefore.y0, 0.5)
  )
    problems.push(`the bar moved as its menu opened (${JSON.stringify({ rowBefore, row })})`);
  const off = menu.y1 <= rowBefore.y0 ? rowBefore.y0 - menu.y1 : menu.y0 - rowBefore.y1;
  if (!near(off, PLACE.menuGap)) problems.push(`the menu is ${off} off the bar, not 8`);
  if (menu.x0 < PLACE.sides - 0.5 || menu.x1 > view.width - PLACE.sides + 0.5)
    problems.push(`the menu leaves the 16 at the sides (${menu.x0}…${menu.x1})`);
  if (menu.y0 < PLACE.safeTop - 0.5)
    problems.push(`the menu's top ${menu.y0} crosses the safe top (94)`);
  if (menu.y1 > view.height - PLACE.foot + 0.5)
    problems.push(
      `the menu's foot ${menu.y1} is over the line's reserve (${view.height - PLACE.foot})`,
    );
  return problems;
}

/** A setting tried on and taken off again: the mean light of the object's own pixels before, while it is pointed at, and after. The
 * graphite dial is the dark one, so the clock's face falls by far more than its hands or the lamp move it. */
export function judgeTried(light: {
  readonly before: number;
  readonly on: number;
  readonly after: number;
}): string[] {
  const problems: string[] = [];
  const { before, on, after } = light;
  if (before - on < 40)
    problems.push(`the clock did not wear the dial pointed at (its light ${before}, then ${on})`);
  if (Math.abs(after - before) > 8)
    problems.push(`the clock was not itself again (its light ${before}, then ${after})`);
  return problems;
}

/** The counters' witness: placements ≤ the anchor's publishes over the rows; renders few. */
export function judgeCounters(before: BarCounters, after: BarCounters): string[] {
  const publishes = after.publishes - before.publishes;
  const placements = after.placements - before.placements;
  return placements <= publishes
    ? []
    : [
        `the bar was placed ${placements} times for ${publishes} publishes — a placement without a publish`,
      ];
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** The bar's DOM, read whole. */
const READ_BAR = `(() => {
  const bar = document.querySelector("[data-selection-bar]");
  if (bar === null) return null;
  const rect = (el) => { if (el === null) return null; const r = el.getBoundingClientRect(); return { x0: r.left, y0: r.top, x1: r.right, y1: r.bottom }; };
  const cells = [...bar.querySelectorAll(".vf-bar-row > *")].map((el) =>
    el.classList.contains("vf-bar-rule") ? "|" : el.hasAttribute("data-bar-words") ? "words:" + el.textContent
      : el.hasAttribute("data-track") ? "track:" + el.getAttribute("data-track") : el.getAttribute("data-act"));
  const tips = {}, glyphs = {};
  for (const el of bar.querySelectorAll(".vf-bar-row [data-act]")) {
    tips[el.getAttribute("data-act")] = el.getAttribute("title") ?? "";
    if (el.getAttribute("data-act").startsWith("act:")) glyphs[el.getAttribute("data-act")] = el.querySelector("[data-glyph]")?.getAttribute("data-glyph") ?? null;
  }
  const open = bar.hasAttribute("data-open");
  return {
    shown: bar.getAttribute("data-shown") === "true",
    open,
    row: rect(bar.querySelector(".vf-bar-row")),
    menu: open ? rect(bar.querySelector(".vf-bar-menu")) : null,
    dir: bar.getAttribute("data-dir"),
    cells,
    copy: bar.querySelector('[data-act="copy"]')?.textContent ?? null,
    tips,
    glyphs,
    lit: [...bar.querySelectorAll('.vf-bar-row [data-act][aria-pressed="true"]')].map((el) => el.getAttribute("data-act")),
    rows: open ? [...bar.querySelectorAll(".vf-bar-menu [data-row]")].map((el) => el.getAttribute("data-row")) : [],
    menuName: open ? bar.querySelector(".vf-bar-menu")?.getAttribute("aria-label") ?? null : null,
  };
})()`;

const ANCHOR = "globalThis.__vfDesk?.anchor() ?? null";

/** One object type's box on the drawn frame — the desk's own pick every 8 CSS px of the view. */
const BOX_OF = (type: string): string => `(() => {
  const d = globalThis.__vfDesk;
  const el = document.querySelector("[data-desk]");
  if (d === undefined || el === null) return null;
  const r = el.getBoundingClientRect();
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let y = 4; y < r.height; y += 8)
    for (let x = 4; x < r.width; x += 8) {
      const hit = d.pick({ x, y });
      if (hit === null || hit.type !== ${JSON.stringify(type)}) continue;
      x0 = Math.min(x0, r.left + x); y0 = Math.min(y0, r.top + y); x1 = Math.max(x1, r.left + x); y1 = Math.max(y1, r.top + y);
    }
  return x0 === Infinity ? null : { x0, y0, x1, y1 };
})()`;

/** A point of an object's box the desk's own element receives (no chrome over it), nearest its centre. */
export const POINT_IN = (type: string): string => `(() => {
  const d = globalThis.__vfDesk;
  const el = document.querySelector("[data-desk]");
  if (d === undefined || el === null) return null;
  const r = el.getBoundingClientRect();
  let best = null, bestD = Infinity, sx = 0, sy = 0, n = 0;
  const hits = [];
  for (let y = 4; y < r.height; y += 8)
    for (let x = 4; x < r.width; x += 8) {
      const hit = d.pick({ x, y });
      if (hit === null || hit.type !== ${JSON.stringify(type)} || hit.part !== "") continue;
      hits.push([x, y]); sx += x; sy += y; n += 1;
    }
  if (n === 0) return null;
  const cx = sx / n, cy = sy / n;
  for (const [x, y] of hits) {
    const under = document.elementFromPoint(r.left + x, r.top + y);
    if (under === null || !el.contains(under)) continue;
    const dd = Math.hypot(x - cx, y - cy);
    if (dd < bestD) { bestD = dd; best = { x: r.left + x, y: r.top + y }; }
  }
  return best;
})()`;

export interface BarRowsDriver {
  readonly win: BrowserWindow;
  /** fieldd's plugins door. */
  readonly plugins: {
    disable(id: string): Promise<unknown>;
    enable(id: string): Promise<unknown>;
  };
  readonly shotDir: string | undefined;
  readonly say: (line: string) => void;
}

/** DK-11's rows (above). Returns the problems, each in words. */
export async function selectionBarRows(d: BarRowsDriver): Promise<string[]> {
  const { win, say } = d;
  const js = <T>(expression: string): Promise<T> =>
    win.webContents.executeJavaScript(expression, true) as Promise<T>;
  const until = async (label: string, timeoutMs: number, expression: string): Promise<void> => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if ((await js<unknown>(expression)) === true) return;
      await sleep(80);
    }
    throw new Error(
      `${label} did not happen within ${timeoutMs}ms (bar ${JSON.stringify(await js(READ_BAR))})`,
    );
  };
  const bar = (): Promise<BarSeen> => js<BarSeen>(READ_BAR);
  const countNow = (): Promise<number | null> =>
    js<number | null>("globalThis.__vfDesk.anchor()?.count ?? null");
  const point = async (type: string): Promise<{ x: number; y: number }> => {
    const p = await js<{ x: number; y: number } | null>(POINT_IN(type));
    if (p === null) throw new Error(`${type} was not picked where the desk receives a press`);
    return { x: Math.round(p.x), y: Math.round(p.y) };
  };
  const press = async (
    at: { x: number; y: number },
    button: "left" | "right" = "left",
    modifiers: "shift"[] = [],
  ): Promise<void> => {
    win.webContents.sendInputEvent({ type: "mouseMove", x: at.x, y: at.y });
    await sleep(40);
    win.webContents.sendInputEvent({
      type: "mouseDown",
      x: at.x,
      y: at.y,
      button,
      clickCount: 1,
      modifiers,
    });
    await sleep(50);
    win.webContents.sendInputEvent({
      type: "mouseUp",
      x: at.x,
      y: at.y,
      button,
      clickCount: 1,
      modifiers,
    });
  };
  const key = async (keyCode: string): Promise<void> => {
    win.webContents.sendInputEvent({ type: "keyDown", keyCode });
    win.webContents.sendInputEvent({ type: "keyUp", keyCode });
    await sleep(60);
  };
  /**
   * An object of `type` selected by a tap where the desk receives it. A note tapped on its body is being WRITTEN (the
   * desk's one editor leased to its text part) — the bar steps aside while a note is written (R8) — so the writing is
   * let go with Escape, the note still selected, and the bar comes back.
   */
  const select = async (type: string, modifiers: "shift"[] = []): Promise<void> => {
    const before = await countNow();
    const at = await point(type);
    await press(at, "left", modifiers);
    await sleep(300);
    if (await js<boolean>(`document.activeElement?.hasAttribute("data-desk-editor") === true`)) {
      await key("Escape");
      await until(
        "the note's writing let go",
        5_000,
        `document.activeElement?.hasAttribute("data-desk-editor") !== true`,
      );
    }
    // Item 327, as HN-3's select: the press took the selection the row's bar asks next (1, or one more under ⇧), or
    // the red says the press and not the bar's 10 s wait after it. A green run passes the first read.
    const problem = await waitSelectionTook(
      type,
      selectionWant(before, modifiers),
      countNow,
      sleep,
    );
    if (problem === null) return;
    const under = await js<{ desk: boolean; cards: boolean }>(UNDER(at));
    const facts = deskFactsWords(await js<Readonly<Record<string, unknown>> | null>(DESK_FACTS));
    throw new Error(
      `${problem} (at ${at.x},${at.y}: in the desk ${under.desk}, in the cards ${under.cards}) ` +
        `(desk ${facts})`,
    );
  };
  /** The middle of one thing the bar draws. */
  const middleOf = async (selector: string): Promise<{ x: number; y: number }> => {
    const at = await js<{ x: number; y: number } | null>(`(() => {
      const el = document.querySelector('[data-selection-bar] ' + ${JSON.stringify(selector)});
      if (el === null) return null;
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    })()`);
    if (at === null) throw new Error(`the bar draws no ${selector}`);
    return at;
  };
  /** A cell of the bar pressed where it stands, or a row of its open menu. */
  const pressCell = async (act: string): Promise<void> =>
    press(await middleOf(`.vf-bar-row [data-act="${act}"]`));
  const pressRow = async (id: string): Promise<void> =>
    press(await middleOf(`.vf-bar-menu [data-row="${id}"]`));
  /** The mean light (0 to 255) of a box of the window as it is drawn. */
  const lightOf = async (box: ScreenRect): Promise<number> => {
    const image = await win.capturePage({
      x: Math.round(box.x0),
      y: Math.round(box.y0),
      width: Math.round(box.x1 - box.x0),
      height: Math.round(box.y1 - box.y0),
    });
    const px = image.toBitmap();
    let sum = 0;
    for (let i = 0; i + 2 < px.length; i += 4)
      sum += 0.0722 * (px[i] ?? 0) + 0.7152 * (px[i + 1] ?? 0) + 0.2126 * (px[i + 2] ?? 0);
    return Math.round(sum / (px.length / 4));
  };
  const settled = async (label: string, expression: string): Promise<BarSeen> => {
    await until(label, 10_000, expression);
    await sleep(450); // the bar's fade (180 ms) and its menu's (220 ms) past
    return bar();
  };
  const theme = async (name: "light" | "dark"): Promise<void> => {
    await js(`globalThis.vibefield.theme.set(${JSON.stringify(name)})`);
    await until(
      `the desk dressed ${name}`,
      10_000,
      `globalThis.__vfDesk.theme() === ${JSON.stringify(name)}`,
    );
    await sleep(500);
  };
  const shoot = async (name: string, rect?: ScreenRect): Promise<void> => {
    if (d.shotDir === undefined) return;
    mkdirSync(d.shotDir, { recursive: true });
    const view = await js<{ w: number; h: number }>("({ w: innerWidth, h: innerHeight })");
    const crop =
      rect === undefined
        ? undefined
        : {
            x: Math.max(0, Math.floor(rect.x0)),
            y: Math.max(0, Math.floor(rect.y0)),
            width: Math.ceil(Math.min(view.w, rect.x1) - Math.max(0, rect.x0)),
            height: Math.ceil(Math.min(view.h, rect.y1) - Math.max(0, rect.y0)),
          };
    const image = crop === undefined ? await win.capturePage() : await win.capturePage(crop);
    writeFileSync(join(d.shotDir, name), image.toPNG());
  };
  const union = (a: ScreenRect, b: ScreenRect, m: number): ScreenRect => ({
    x0: Math.min(a.x0, b.x0) - m,
    y0: Math.min(a.y0, b.y0) - m,
    x1: Math.max(a.x1, b.x1) + m,
    y1: Math.max(a.y1, b.y1) + m,
  });
  const deselect = async (): Promise<void> => {
    await key("Escape");
    await key("Escape");
    await js("globalThis.__vfDesk.anchor()?.count ?? 0").then(async (count) => {
      if (count === 0) return;
      // a press on the bare mat clears what Escape left
      const mat = await js<{ x: number; y: number } | null>(`(() => {
        const d = globalThis.__vfDesk; const el = document.querySelector("[data-desk]");
        const r = el.getBoundingClientRect();
        for (let y = 140; y < r.height - 140; y += 24) for (let x = 80; x < r.width - 80; x += 24) {
          if (d.pick({ x, y }) !== null) continue;
          const under = document.elementFromPoint(r.left + x, r.top + y);
          if (under !== null && el.contains(under)) return { x: r.left + x, y: r.top + y };
        }
        return null;
      })()`);
      if (mat !== null) await press(mat);
    });
    await until("nothing selected", 5_000, "(globalThis.__vfDesk.anchor()?.count ?? 0) === 0");
  };

  const problems: string[] = [];
  const counters0 = await js<BarCounters>("globalThis.__vfDesk.bar()");
  await theme("light");
  await deselect();

  // ── ONE: the clock — its dials a track, its seconds hand a switch drawn by the bar's one path renderer ─────────
  await select(BAR_CLOCK);
  const one = await settled(
    "the bar over the clock",
    `(() => { const b = ${READ_BAR}; return b !== null && b.shown && b.cells.includes("act:${BAR_CLOCK_ACT}"); })()`,
  );
  const oneAnchor = await js<DoorAnchor>(ANCHOR);
  const oneOrder = [
    "copy",
    "|",
    "open",
    `track:act:${BAR_CLOCK_DIAL}`,
    `act:${BAR_CLOCK_ACT}`,
    "|",
    "duplicate",
    "more",
    "|",
    "delete",
  ];
  problems.push(...judgeBarPlace(oneAnchor, one.row).map((p) => `ONE: ${p}`));
  if (JSON.stringify(one.cells) !== JSON.stringify(oneOrder))
    problems.push(
      `ONE: the bar's cells were ${JSON.stringify(one.cells)}, not ${JSON.stringify(oneOrder)}`,
    );
  if (one.copy !== "Make a card")
    problems.push(`ONE: Make a card read ${JSON.stringify(one.copy)}`);
  if (one.tips["copy"] !== "Make a card  ⌘C")
    problems.push(`ONE: Make a card's tip read ${JSON.stringify(one.tips["copy"])}`);
  if (one.glyphs[`act:${BAR_CLOCK_ACT}`] !== "kind")
    problems.push(
      `ONE: the clock's act was not drawn by the bar's path renderer (${JSON.stringify(one.glyphs)})`,
    );
  if (one.tips[`act:${BAR_CLOCK_ACT}`] !== "Seconds hand")
    problems.push(
      `ONE: the clock's act printed ${JSON.stringify(one.tips[`act:${BAR_CLOCK_ACT}`])} — a kind's act prints no key (R1)`,
    );
  // the first board lays the clock without its seconds hand (field-app's desk-seed.ts `SEED_CLOCK`)
  if (one.lit.includes(`act:${BAR_CLOCK_ACT}`))
    problems.push(
      `ONE: the seconds hand's switch was lit, its hand off (${JSON.stringify(one.lit)})`,
    );
  if (one.tips["duplicate"] !== "Duplicate  ⌘D")
    problems.push(`ONE: Duplicate's tip read ${JSON.stringify(one.tips["duplicate"])}`);
  say(
    `SMOKE_CANVAS_BAR_ONE ${JSON.stringify({ anchor: oneAnchor, row: one.row, cells: one.cells, tips: one.tips, glyphs: one.glyphs, lit: one.lit })}`,
  );
  if (oneAnchor.box !== null && one.row !== null) {
    const frame = union(oneAnchor.box, one.row, 48);
    await shoot("dk-11-bar-light.png", frame);
    await theme("dark");
    await shoot("dk-11-bar-dark.png", frame);
    await theme("light");
  }

  // ── TRY: the pointer on a dial — the clock wears it while it is there, and nothing is written ───────────────────
  if (oneAnchor.box !== null) {
    const { x0, y0, x1, y1 } = oneAnchor.box;
    // the dial's middle, clear of the bezel and the brackets
    const [w, h] = [(x1 - x0) * 0.22, (y1 - y0) * 0.22];
    const face = { x0: x0 + w, y0: y0 + h, x1: x1 - w, y1: y1 - h };
    const dialNow = `globalThis.__vfDesk.objects(${JSON.stringify(BAR_CLOCK)})[0]?.props.style ?? null`;
    const styled = await js<string | null>(dialNow);
    const before = await lightOf(face);
    const at = await middleOf(`[data-track="act:${BAR_CLOCK_DIAL}"] [data-choice="graphite"]`);
    win.webContents.sendInputEvent({ type: "mouseMove", x: at.x, y: at.y });
    await sleep(700); // the pointer's rest (120 ms) and a few frames of the desk's
    const on = await lightOf(face);
    await shoot("om-try-dial.png", union(oneAnchor.box, one.row ?? oneAnchor.box, 48));
    const styledOn = await js<string | null>(dialNow);
    win.webContents.sendInputEvent({ type: "mouseMove", x: at.x, y: at.y + 400 });
    await sleep(700);
    const after = await lightOf(face);
    problems.push(...judgeTried({ before, on, after }).map((p) => `TRY: ${p}`));
    if (styledOn !== styled)
      problems.push(`TRY: pointing at a dial wrote it (${styled} became ${styledOn})`);
    say(`SMOKE_CANVAS_BAR_TRY ${JSON.stringify({ before, on, after, styled, styledOn })}`);
  }

  // ── LIT: the seconds hand's switch pressed on, then off — lit while it is on, and its name never changes (OM-D7) ─
  {
    const act = `act:${BAR_CLOCK_ACT}`;
    const handNow = `globalThis.__vfDesk.objects(${JSON.stringify(BAR_CLOCK)})[0]?.props.seconds ?? null`;
    const litIs = (on: boolean): string =>
      `(() => { const b = ${READ_BAR}; return b !== null && b.shown && b.lit.includes(${JSON.stringify(act)}) === ${on}; })()`;
    const pressed: { tip: string | undefined; hand: boolean | null }[] = [];
    for (const on of [true, false]) {
      await pressCell(act);
      const seen = await settled(`the seconds hand's switch ${on ? "lit" : "unlit"}`, litIs(on));
      const hand = await js<boolean | null>(handNow);
      pressed.push({ tip: seen.tips[act], hand });
      if (hand !== on)
        problems.push(`LIT: the switch was ${on ? "lit" : "unlit"} and the clock's hand ${hand}`);
      if (seen.tips[act] !== "Seconds hand")
        problems.push(
          `LIT: ${on ? "on" : "off"}, the switch was named ${JSON.stringify(seen.tips[act])}`,
        );
    }
    say(
      `SMOKE_CANVAS_BAR_LIT ${JSON.stringify({ pressed, counters: await js<BarCounters>("globalThis.__vfDesk.bar()") })}`,
    );
  }

  // ── TWO: ⇧ and the note — one Make a card for both, and Clean up leads ─────────────────────────────────────
  await select("desk.note", ["shift"]);
  const two = await settled(
    "the bar over two",
    `(() => { const b = ${READ_BAR}; return b !== null && b.shown && b.copy === "Make a card" && globalThis.__vfDesk.anchor()?.count === 2; })()`,
  );
  if (two.cells[2] !== "cleanup" || two.cells.includes("open"))
    problems.push(`TWO: Clean up does not lead the bar (${JSON.stringify(two.cells)})`);
  say(`SMOKE_CANVAS_BAR_TWO ${JSON.stringify({ copy: two.copy, cells: two.cells })}`);
  await deselect();

  // ── TAPED: the note taped from More — Lift the tape where Duplicate stood — then lifted ─────────────────────
  await select("desk.note");
  const loose = await settled(
    "the bar over the note",
    `(() => { const b = ${READ_BAR}; return b !== null && b.shown && b.cells.includes("duplicate"); })()`,
  );
  await pressCell("more");
  await settled(
    "the menu with the tape",
    `(() => { const b = ${READ_BAR}; return b !== null && b.open && b.rows.includes("tape"); })()`,
  );
  await pressRow("tape");
  const taped = await settled(
    "the bar over the taped note",
    `(() => { const b = ${READ_BAR}; return b !== null && b.shown && b.tips["tape"] === "Lift the tape  ⇧⌘L"; })()`,
  );
  const tapedGlyph = await js<string | null>(
    `document.querySelector('[data-selection-bar] [data-act="tape"] [data-glyph]')?.getAttribute("data-glyph") ?? null`,
  );
  if (
    JSON.stringify(taped.cells) !==
    JSON.stringify(loose.cells.map((c) => (c === "duplicate" ? "tape" : c)))
  )
    problems.push(
      `TAPED: the bar changed more than Duplicate for the tape (${JSON.stringify({ loose: loose.cells, taped: taped.cells })})`,
    );
  if (
    loose.row !== null &&
    taped.row !== null &&
    !near(taped.row.x1 - taped.row.x0, loose.row.x1 - loose.row.x0, 0.5)
  )
    problems.push("TAPED: the bar changed its width as the note was taped");
  if (tapedGlyph !== "lift")
    problems.push(`TAPED: Lift the tape wore ${JSON.stringify(tapedGlyph)}, not lift`);
  say(
    `SMOKE_CANVAS_BAR_TAPED ${JSON.stringify({ cells: taped.cells, tape: taped.tips["tape"], glyph: tapedGlyph })}`,
  );
  await pressCell("tape");
  await settled(
    "the tape lifted",
    `(() => { const b = ${READ_BAR}; return b !== null && b.cells.includes("duplicate"); })()`,
  );

  // ── MENU: More on the note — only what the bar does not show, inside its reserves, the bar unmoved ─────────
  const before = (await bar()).row;
  await pressCell("more");
  const menu = await settled(
    "the note's menu",
    `(() => { const b = ${READ_BAR}; return b !== null && b.open && b.menuName === "Note"; })()`,
  );
  const view = await js<{ width: number; height: number }>(
    "({ width: innerWidth, height: innerHeight })",
  );
  if (before !== null)
    problems.push(...judgeMenuPlace(view, before, menu).map((p) => `MENU: ${p}`));
  const wanted = ["comment", "front", "back", "tape"];
  if (JSON.stringify(menu.rows) !== JSON.stringify(wanted))
    problems.push(
      `MENU: the rows were ${JSON.stringify(menu.rows)}, not ${JSON.stringify(wanted)}`,
    );
  say(
    `SMOKE_CANVAS_BAR_MENU ${JSON.stringify({ rows: menu.rows, name: menu.menuName, dir: menu.dir, row: menu.row, menu: menu.menu })}`,
  );
  if (menu.menu !== null && menu.row !== null) {
    const noteBox = (await js<DoorAnchor>(ANCHOR)).box;
    const frame = union(union(noteBox ?? menu.menu, menu.menu, 0), menu.row, 48);
    await shoot("dk-11-menu-light.png", frame);
    await theme("dark");
    await shoot("dk-11-menu-dark.png", frame);
    await theme("light");
  }
  await key("Escape");
  await until(
    "the menu folded by Esc",
    5_000,
    `(() => { const b = ${READ_BAR}; return b !== null && !b.open; })()`,
  );
  await deselect();

  // ── RIGHT: the whiteboard right-clicked — selected FIRST by the desk's pick, then the same menu ────────────────
  const whiteboardAt = await point("desk.board");
  await press(whiteboardAt, "right");
  const right = await settled(
    "the whiteboard selected and its menu opened by a right-click",
    `(() => { const b = ${READ_BAR}; return b !== null && b.open && b.menuName === "Whiteboard"; })()`,
  );
  const rightAnchor = await js<DoorAnchor>(ANCHOR);
  const whiteboardBox = await js<ScreenRect | null>(BOX_OF("desk.board"));
  const inBox =
    rightAnchor.box !== null &&
    whiteboardBox !== null &&
    rightAnchor.box.x0 <= whiteboardBox.x0 + 12 &&
    rightAnchor.box.x1 >= whiteboardBox.x1 - 12;
  if (rightAnchor.count !== 1 || !inBox)
    problems.push(
      `RIGHT: the right-click did not select the whiteboard (${JSON.stringify({ rightAnchor, whiteboardBox })})`,
    );
  say(
    `SMOKE_CANVAS_BAR_RIGHT ${JSON.stringify({ at: whiteboardAt, count: rightAnchor.count, name: right.menuName, rows: right.rows })}`,
  );
  await key("Escape");
  await deselect();

  // ── MISSING: the clock's plugin off — the status line once, the bar's words; on again ──────────────────────
  const mount0 = await js<number>("globalThis.__vfDesk.mount");
  const said0 = await js<readonly { id: string; text: string }[]>("globalThis.__vfDesk.notices()");
  await d.plugins.disable(BAR_CLOCK);
  await until(
    "the desk remounted without the clock's kind and said so",
    30_000,
    `(globalThis.__vfDesk?.mount ?? -1) > ${mount0} && globalThis.__vfDesk.notices().some((n) => n.text === "Clock · plugin off")`,
  );
  await select(BAR_CLOCK);
  const missing = await settled(
    "the bar naming the missing face",
    `(() => { const b = ${READ_BAR}; return b !== null && b.shown && b.cells.includes("words:Clock · plugin off"); })()`,
  );
  await shoot("dk-11-missing.png");
  const said = (
    await js<readonly { id: string; text: string }[]>("globalThis.__vfDesk.notices()")
  ).slice(said0.length);
  const clockSaid = said.filter((n) => n.text === "Clock · plugin off");
  if (clockSaid.length !== 1)
    problems.push(
      `MISSING: the status line said the clock's word ${clockSaid.length} times, not once`,
    );
  if (!missing.cells.includes("duplicate"))
    problems.push("MISSING: Duplicate was not offered for the missing face (R11)");
  if (missing.cells.some((c) => c.startsWith("act:") || c.startsWith("track:")))
    problems.push(
      `MISSING: the missing face's kind acts were offered (${JSON.stringify(missing.cells)})`,
    );
  say(`SMOKE_CANVAS_BAR_MISSING ${JSON.stringify({ cells: missing.cells, said })}`);
  await deselect();
  const mount1 = await js<number>("globalThis.__vfDesk.mount");
  await d.plugins.enable(BAR_CLOCK);
  await until(
    "the clock drawn again",
    30_000,
    `(globalThis.__vfDesk?.mount ?? -1) > ${mount1} && globalThis.__vfDesk.words(${JSON.stringify(BAR_CLOCK)}).state === null`,
  );
  // the remounted desk hands the next rows a DRAWN desk: ready, its first frame presented, the clock picked again
  await until(
    "the remounted desk drawn, the clock picked on it",
    30_000,
    `globalThis.__vfDesk.status().state === "ready" && globalThis.__vfDesk.perf().frames >= 1 && (${POINT_IN(BAR_CLOCK)}) !== null`,
  );

  // ── COUNTERS: placements ≤ publishes; a handful of renders ─────────────────────────────────────────────────
  const counters1 = await js<BarCounters>("globalThis.__vfDesk.bar()");
  problems.push(...judgeCounters(counters0, counters1));
  say(`SMOKE_CANVAS_BAR_COUNTERS ${JSON.stringify({ before: counters0, after: counters1 })}`);
  return problems;
}
