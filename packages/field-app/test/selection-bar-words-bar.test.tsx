/**
 * IK — THE WORDS BAR IN THE CHROME (field/desk/bar/SelectionBar.tsx over SelectionBarView.tsx and bar-words.ts; DESIGN.md
 * §8 "The words bar"; ICE I60). Over a real field engine and a desk handle that keeps ICE's doors' contract, the test
 * publishes the anchor as the desk would while a sheet is written — its `words` (their box, their object, their range, the
 * object's WORDS acts) — and holds:
 *   THE MODEL AND PLACE — words with acts bring the words' row in the objects' place, over the words' box by the bar's own
 *     place (foot 10 above, flipped below at 94, 16 from the sides); no words, the objects' bar; words with no acts change
 *     nothing; while a claimed press is down ICE says no words: the bar waits, saying what it said, and comes 200 ms after
 *     the release; a gesture sends it away as before;
 *   THE ROW (OM-D6, OM-D7, 2026-12-16) — the pens a track, one press each, the words' pen marked; the highlighters a button that
 *     opens the small menu; each choice runs at once with the range and the row stays; a switch shows `aria-pressed`; each act
 *     runs `ops.runMenuAction(id, taken?, { range })` (I62's call, the choice taken as `{ id }`) with the range the LAST
 *     PUBLISH said; More opens the words' menu (V5b, below);
 *   THE FOCUS — a press on the words' row keeps the field's focus and its range (pointerdown's and mousedown's defaults);
 *     the keys as the bar has (← →, Esc back to the desk);
 *   ⌘C — while words are selected on a sheet being written the bar claims no ⌘C (the field's copy runs); with objects
 *     selected it is still Make a card.
 *   THE WORDS' MORE (V5b) — More and a right-click on the sheet being written open the words' menu, Cut · Copy ·
 *     Paste | Select all with the field's keys, each run ONCE through the desk's one editor's `command` (a double: happy-dom
 *     has no editor) with the field's focus kept; a command that did nothing is said on the status line; in the app (a host
 *     that reads the clipboard through main) Paste reads through that door and hands the words in (round two), and with no
 *     door it waits and says ⌘V; a right-click anywhere else is the objects' as before;
 *     a slot's declared `keys` printed in its tip; at a bare CARET (round two, the anchor's `caret`) a right-click on the sheet
 *     opens Paste | Select all at the caret, and no bar stands there otherwise.
 *   A ROLE FLIP CLOSES AT ONCE (L1c, 2026-11-26) — an open list is closed at once when the bar turns between the words and
 *     the objects, over another object (track OM's change of selection) or over the SAME sheet, and Esc still folds it
 *     where it stands;
 *   OVER A SHEET AT WORK (L1b, 2026-11-26; item 550) — the words bar and the caret's keep the objects' bar's clearance for
 *     their sheet, above it and flipped below it, and travel it as the objects' bar does; a sheet not at work stands
 *     where it stood, number for number.
 * The anchors are fixtures, shaped as ICE's ink acts come.
 */

import { type CanvasEngine, type Entity, setWidgetProps } from "@vibecook/ice";
import type { MenuSlot, SelectionAnchor, WordsAnchor } from "@vibecook/ice/desk";
import { createMemoryBlobStore } from "@vibecook/ice/desk/kit";
import type { ObjectsPresenceSnapshot } from "@vibefield/contracts";
import { act, createElement, type ReactElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { atWorkBarClear, atWorkInkScale } from "../src/field/desk/at-work/at-work-model";
import { atWorkStore } from "../src/field/desk/at-work/at-work-store";
import { readBarStats, resetBarStatsForTest } from "../src/field/desk/bar/bar-stats";
import { SelectionBar } from "../src/field/desk/bar/SelectionBar";
import { lastCopy } from "../src/field/desk/copy/copy-record";
import {
  currentDesk,
  deskObjects,
  type MountedDesk,
  publishDesk,
} from "../src/field/desk/desk-door";
import { buildRegistry, createFieldEngine, seedField } from "../src/field-engine";
import { cardsStore } from "../src/frame/cards/cards-store";
import type { FrameSurface } from "../src/frame/frame-surface";
import { hearLineSays } from "../src/frame/line-door";
import { type FieldHost, setHost } from "../src/host";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const VIEW = { width: 1180, height: 780 };
const BOX = { x0: 400, y0: 300, x1: 600, y1: 450 };
/** The words selected on the note: their box on screen, CSS px. */
const WORDS_BOX = { x0: 450, y0: 320, x1: 570, y1: 342 };

const PENS = ["felt", "ball", "fountain", "red"] as const;
const HIGHLIGHTERS = ["yellow", "green", "pink", "blue", "orange"] as const;
const titled = (name: string): string => `${name.charAt(0).toUpperCase()}${name.slice(1)}`;

/** The kind's own colour for a pen or a highlighter (ICE I67's `choiceSwatches`, folded into the anchor's choices). */
const inkOf = (name: string): string => `rgb(${name.length} ${name.charCodeAt(0)} 9)`;

/** ICE's ink acts as the anchor carries them (I61/I62's shape: the words' value as `current` on one choice), each as it
 * stands now. */
function inkMenu(
  now: { pen?: string; highlight?: string; strike?: boolean; underline?: boolean } = {},
): MenuSlot[] {
  const current = (id: string, at: string | undefined) => (id === at ? { current: true } : {});
  return [
    {
      id: "ink.pen",
      label: "Pen",
      glyph: "pen",
      choices: PENS.map((n) => ({
        id: n,
        label: `${titled(n)} pen`,
        swatch: inkOf(n),
        ...current(n, now.pen),
      })),
    },
    {
      id: "ink.highlight",
      label: "Highlight",
      glyph: "highlighter",
      choices: [
        ...HIGHLIGHTERS.map((n) => ({
          id: n,
          label: titled(n),
          swatch: inkOf(n),
          ...current(n, now.highlight),
        })),
        { id: "none", label: "None", ...current("none", now.highlight) },
      ],
    },
    { id: "ink.strike", label: "Strike", glyph: "strike", pressed: now.strike ?? false },
    {
      id: "ink.underline",
      label: "Underline",
      glyph: "underline",
      pressed: now.underline ?? false,
    },
    { id: "ink.clear", label: "Clear", glyph: "clear-marks" },
  ];
}

const restingAnchor = (over: Partial<SelectionAnchor> = {}): SelectionAnchor => ({
  box: BOX,
  count: 1,
  locked: false,
  gesturing: false,
  editing: false,
  view: VIEW,
  rulers: { margin: 0, band: 26 },
  ...over,
});

interface FakeSelection {
  anchor(): SelectionAnchor;
  subscribe(fn: () => void): () => void;
  publish(over: { readonly [K in keyof SelectionAnchor]?: SelectionAnchor[K] | undefined }): void;
}

function fakeSelection(initial: SelectionAnchor): FakeSelection {
  let anchor = initial;
  const listeners = new Set<() => void>();
  return {
    anchor: () => anchor,
    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    publish(over) {
      anchor = { ...anchor, ...over } as SelectionAnchor;
      for (const fn of [...listeners]) fn();
    },
  };
}

let host: HTMLDivElement;
let root: Root;
let ce: CanvasEngine;
let selection: FakeSelection;
let unpublish: () => void;
let deskElement: HTMLDivElement;
let surfaceNow: FrameSurface | null;
let note: Entity;
/** The editor's field stands in as a textarea, as ICE's one editor is: what reached its own listeners. */
let field: HTMLTextAreaElement;
let fieldHeard: string[];
/** The desk's pick (`handle.pick`): what a right-click is over. */
let pick: ReturnType<typeof vi.fn>;
/** The commands the desk's one editor was asked, in order, and what it answers. */
let commands: string[];
let answer: boolean | Error;

/** The words as ICE publishes them while the note is written: the note's words [4, 12) and its ink acts. */
const words = (over: Partial<WordsAnchor> = {}): WordsAnchor => ({
  box: WORDS_BOX,
  entity: note,
  from: 4,
  to: 12,
  menu: inkMenu({ pen: "fountain" }),
  ...over,
});

function Harness(): ReactElement {
  const [surface, setSurface] = useState<FrameSurface | null>(null);
  surfaceNow = surface;
  return createElement(SelectionBar, {
    surface,
    onSurfaceChange: setSurface,
    hidden: false,
    keys: "mac",
  });
}

const bar = (): HTMLElement => {
  const el = host.querySelector<HTMLElement>("[data-selection-bar]");
  if (el === null) throw new Error("no bar");
  return el;
};
const row = (): HTMLElement => {
  const el = bar().querySelector<HTMLElement>('[data-face-row="words"]');
  if (el === null) throw new Error("no words row");
  return el;
};
/** The row as a reader meets it: its cells' acts, a track by its act, `|` a rule. */
const wordsSaid = (): string[] =>
  [...row().children].map((el) => {
    const { act: id, track } = (el as HTMLElement).dataset;
    return el.classList.contains("vf-bar-rule") ? "|" : (id ?? `track:${track}`);
  });
const cell = (act: string): HTMLElement => {
  const el = [...row().querySelectorAll<HTMLElement>("[data-act]")].find(
    (c) => c.dataset.act === act,
  );
  if (el === undefined) throw new Error(`no ${act}`);
  return el;
};
/** One of the pens standing on the bar. */
const pen = (name: string): HTMLElement => {
  const el = row().querySelector<HTMLElement>(
    `[data-track="word:ink.pen"] [data-choice="${name}"]`,
  );
  if (el === null) throw new Error(`no ${name} pen`);
  return el;
};
const paintOf = (el: HTMLElement): HTMLElement | null => el.querySelector(".vf-bar-paint");
/** A row of the open menu. */
const menuRow = (id: string): HTMLElement => {
  const el = [...bar().querySelectorAll<HTMLElement>(".vf-bar-menu [data-row]")].find(
    (r) => r.dataset.row === id,
  );
  if (el === undefined) throw new Error(`no row ${id}`);
  return el;
};
const key = (k: string, target: EventTarget, init: KeyboardEventInit = {}): KeyboardEvent => {
  const event = new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...init });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
};

beforeEach(async () => {
  resetBarStatsForTest();
  ce = createFieldEngine(buildRegistry());
  await seedField(ce, ce.docs.create(), createMemoryBlobStore(), undefined, { examples: true });
  note = deskObjects(ce, "desk.note")[0]?.entity as Entity;
  ce.ops.setSelection([note]);
  selection = fakeSelection(restingAnchor({ editing: true, words: words() }));
  deskElement = document.createElement("div");
  deskElement.setAttribute("data-ice-canvas", "");
  const canvas = document.createElement("canvas");
  deskElement.append(canvas);
  document.body.append(deskElement);
  field = document.createElement("textarea");
  field.value = "Ship the desk by Friday.";
  fieldHeard = [];
  field.addEventListener("keydown", (event) => fieldHeard.push(event.key));
  document.body.append(field);
  pick = vi.fn(() => null);
  commands = [];
  answer = true;
  const editor = {
    command: vi.fn(async (name: string, opts?: { readonly text?: string }) => {
      // a paste handed its words (round two: read through the shell's door) is said with them
      commands.push(opts?.text === undefined ? name : `${name}:${opts.text}`);
      if (answer instanceof Error) throw answer;
      return answer;
    }),
  };
  const desk: MountedDesk = {
    engine: ce,
    handle: {
      selection,
      pick,
      editor: () => editor,
      canvas,
      status: () => ({ state: "ready" }),
      capture: vi.fn(async () => undefined),
      perf: () => ({ frames: 0 }),
      dirty: () => false,
    } as unknown as MountedDesk["handle"],
    generation: 1,
    mount: 0,
    theme: "light",
    words: (type) => ({ type, title: "Note", state: null, label: "Note" }),
  };
  unpublish = publishDesk(desk);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  deskElement.remove();
  field.remove();
  unpublish();
  ce.dispose();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const mount = (): void => {
  act(() => root.render(createElement(Harness)));
};

describe("the words bar: the model and its place (IK)", () => {
  it("comes to the words: the words' row in the objects' place, over their box, a toolbar named Words with ONE tab stop", () => {
    mount();
    expect(bar().dataset.shown).toBe("true");
    expect(bar().hasAttribute("data-words")).toBe(true);
    expect(wordsSaid()).toEqual([
      "track:word:ink.pen",
      "word:ink.highlight",
      "|",
      "word:ink.strike",
      "word:ink.underline",
      "word:ink.clear",
      "|",
      "more",
    ]);
    expect(row().getAttribute("role")).toBe("toolbar");
    expect(row().getAttribute("aria-label")).toBe("Words");
    expect([...row().querySelectorAll('[tabindex="0"]')]).toHaveLength(1);
    // the objects' row stands aside, unread and unreachable
    const objects = bar().querySelector<HTMLElement>('[data-face-row="selection"]');
    expect(objects?.hasAttribute("inert")).toBe(true);
    expect(objects?.getAttribute("aria-hidden")).toBe("true");
    // V7 (B): centred over the words, its foot 10 above the SHEET's brackets (the anchor's box) — off the writing
    // (happy-dom lays nothing out: the bar's own width reads 0)
    expect(bar().style.transform).toBe(
      `translate(${((450 + 570) / 2).toFixed(1)}px, ${(BOX.y0 - 10 - 40).toFixed(1)}px) translateX(-50%)`,
    );
    expect(bar().dataset.below).toBe("false");
  });

  it("draws the pens as dots and the words' highlighter as a stripe, in the kind's own inks: hollow when none is shared", () => {
    mount();
    expect(
      PENS.map((n) => [
        paintOf(pen(n))?.dataset.shape,
        paintOf(pen(n))?.style.getPropertyValue("--vf-bar-swatch"),
      ]),
    ).toEqual(PENS.map((n) => ["dot", inkOf(n)]));
    const highlight = paintOf(cell("word:ink.highlight"));
    expect(highlight?.dataset.shape).toBe("stripe");
    expect(highlight?.hasAttribute("data-hollow")).toBe(true);
    // the highlighters open a menu: the chevron turned down says so
    const tick = cell("word:ink.highlight").querySelector('[data-glyph="chevron"]');
    expect(tick?.firstElementChild?.getAttribute("transform")).toBe("rotate(90 12 12)");
    // the kind's glyphs by §13's table — the set's own strike, underline and clear-marks
    expect(
      ["word:ink.strike", "word:ink.underline", "word:ink.clear"].map((a) =>
        cell(a).querySelector("[data-glyph]")?.getAttribute("data-glyph"),
      ),
    ).toEqual(["strike", "underline", "clear-marks"]);
    act(() => selection.publish({ words: words({ menu: inkMenu({ highlight: "orange" }) }) }));
    expect(paintOf(cell("word:ink.highlight"))?.style.getPropertyValue("--vf-bar-swatch")).toBe(
      inkOf("orange"),
    );
    expect(row().querySelector('[data-track] [aria-checked="true"]')).toBeNull();
  });

  it("no words, the objects' bar; words whose kind declares no acts change nothing — the bar stays away while it is written", () => {
    vi.useFakeTimers();
    selection.publish({ editing: false, words: undefined });
    mount();
    expect(bar().hasAttribute("data-words")).toBe(false);
    expect(bar().querySelector('[data-face-row="words"]')).toBeNull();
    expect(bar().querySelector('[data-face-row="selection"]')?.getAttribute("aria-label")).toBe(
      "Selection",
    );
    // the note today: words published with an empty menu (ICE E7's note) — away, as while any note is written
    act(() => selection.publish({ editing: true, words: words({ menu: [] }) }));
    expect(bar().dataset.shown).toBe("false");
    expect(bar().hasAttribute("data-words")).toBe(false);
    act(() => selection.publish({ editing: false, words: undefined }));
    act(() => vi.advanceTimersByTime(200));
    expect(bar().dataset.shown).toBe("true");
    expect(bar().querySelector('[data-face-row="words"]')).toBeNull();
  });

  it("WAITS while a claimed press is down (ICE says no words then), saying what it said — and comes 200 ms after the release, over the new words", () => {
    vi.useFakeTimers();
    mount();
    const stood = bar().style.transform;
    // the press: no words while it is down, the sheet still written
    act(() => selection.publish({ words: undefined }));
    expect(bar().dataset.shown).toBe("false");
    expect(bar().style.transition).toBe("opacity 90ms ease-out, visibility 0s linear 90ms");
    // it fades out still saying the words — never a flash of the objects' row — where it stood
    expect(bar().hasAttribute("data-words")).toBe(true);
    expect(wordsSaid()[0]).toBe("track:word:ink.pen");
    expect(bar().style.transform).toBe(stood);
    // the release: a new range, its own box
    act(() =>
      selection.publish({
        words: words({ from: 0, to: 4, box: { x0: 300, y0: 400, x1: 380, y1: 422 } }),
      }),
    );
    // the new range's centre, at the sheet's edge (V7)
    expect(bar().style.transform).toBe("translate(340.0px, 250.0px) translateX(-50%)");
    act(() => vi.advanceTimersByTime(199));
    expect(bar().dataset.shown).toBe("false");
    act(() => vi.advanceTimersByTime(1));
    expect(bar().dataset.shown).toBe("true");
    expect(bar().style.transition).toBe("opacity 180ms ease-out");
  });

  it("a sheet at the safe top (94): flipped 10 below the SHEET's foot, as over objects, kept 16 from the sides; words off-screen hide it", () => {
    mount();
    act(() =>
      selection.publish({
        box: { x0: 0, y0: 60, x1: 200, y1: 200 },
        words: words({ box: { x0: -20, y0: 70, x1: 10, y1: 90 } }),
      }),
    );
    expect(bar().style.transform).toBe("translate(16.0px, 210.0px) translateX(-50%)");
    expect(bar().dataset.below).toBe("true");
    act(() => selection.publish({ words: words({ box: { x0: -90, y0: 300, x1: -20, y1: 320 } }) }));
    expect(bar().dataset.shown).toBe("false");
  });

  it("V7: a sheet written WITHOUT being the one selected object keeps the words' own box (no brackets of its own to stand off)", () => {
    ce.ops.setSelection([]);
    mount();
    expect(bar().style.transform).toBe(
      `translate(${((450 + 570) / 2).toFixed(1)}px, ${(320 - 10 - 40).toFixed(1)}px) translateX(-50%)`,
    );
  });

  it("V7: the words' menu opens AWAY from the sheet — upward from a bar above it, DOWNWARD from a bar flipped below it", () => {
    mount();
    act(() => cell("more").click());
    expect(bar().hasAttribute("data-open")).toBe(true);
    expect(bar().dataset.dir).toBe("up");
    act(() => cell("more").click());
    act(() =>
      selection.publish({
        box: { x0: 300, y0: 60, x1: 600, y1: 260 },
        words: words({ box: { x0: 350, y0: 80, x1: 450, y1: 102 } }),
      }),
    );
    expect(bar().dataset.below).toBe("true");
    act(() => cell("more").click());
    expect(bar().dataset.dir).toBe("down");
  });

  it("goes for a gesture as now — out at once, back 200 ms after it ends", () => {
    vi.useFakeTimers();
    mount();
    act(() => selection.publish({ gesturing: true }));
    expect(bar().dataset.shown).toBe("false");
    act(() => selection.publish({ gesturing: false }));
    act(() => vi.advanceTimersByTime(199));
    expect(bar().dataset.shown).toBe("false");
    act(() => vi.advanceTimersByTime(1));
    expect(bar().dataset.shown).toBe("true");
    expect(bar().hasAttribute("data-words")).toBe(true);
  });
});

describe("the words bar: its row and its acts (IK; OM-D6, OM-D7)", () => {
  it("a pen is one press on the bar: it runs at once with the words' range, and the row STAYS — a second replaces the first, on the range the last publish said", () => {
    mount();
    const run = vi.spyOn(ce.ops, "runMenuAction");
    expect(PENS.map((n) => pen(n).getAttribute("aria-checked"))).toEqual([
      "false",
      "false",
      "true",
      "false",
    ]);
    expect(pen("ball").getAttribute("aria-label")).toBe("Ball pen");
    act(() => pen("red").click());
    expect(run).toHaveBeenLastCalledWith(
      "ink.pen",
      { id: "red" },
      { range: { entity: note, from: 4, to: 12 } },
    );
    expect(surfaceNow).toBeNull();
    // the kind says its words are red now: the same row, red marked
    act(() => selection.publish({ words: words({ menu: inkMenu({ pen: "red" }) }) }));
    expect(pen("red").getAttribute("aria-checked")).toBe("true");
    // the range ALONE grows (Shift, the field's own): what the bar says is the same, so nothing renders — and the next
    // choice runs on the range the publish said, never a render's copy
    const renders = readBarStats().renders;
    act(() =>
      selection.publish({
        words: words({ to: 16, box: { ...WORDS_BOX, x1: 610 }, menu: inkMenu({ pen: "red" }) }),
      }),
    );
    expect(readBarStats().renders).toBe(renders);
    act(() => pen("felt").click());
    expect(run).toHaveBeenLastCalledWith(
      "ink.pen",
      { id: "felt" },
      { range: { entity: note, from: 4, to: 16 } },
    );
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("the highlighters open the small menu: the five and None, each its stripe, the words' own marked; one taken runs with the range, the menu folding", () => {
    selection.publish({ words: words({ menu: inkMenu({ highlight: "pink" }) }) });
    mount();
    const run = vi.spyOn(ce.ops, "runMenuAction");
    const button = cell("word:ink.highlight");
    expect(button.getAttribute("aria-haspopup")).toBe("menu");
    act(() => button.click());
    expect(run).not.toHaveBeenCalled(); // opening runs nothing
    expect(surfaceNow).toBe("selection");
    const rows = [...bar().querySelectorAll<HTMLElement>(".vf-bar-menu [data-row]")];
    expect(rows.map((el) => [el.textContent, el.getAttribute("aria-checked")])).toEqual([
      ["Yellow", "false"],
      ["Green", "false"],
      ["Pink", "true"],
      ["Blue", "false"],
      ["Orange", "false"],
      ["None", "false"],
    ]);
    expect(rows.every((el) => paintOf(el)?.dataset.shape === "stripe")).toBe(true);
    expect(paintOf(rows.at(-1) as HTMLElement)?.hasAttribute("data-hollow")).toBe(true);
    act(() => menuRow("choice:ink.highlight:none").click());
    expect(run).toHaveBeenLastCalledWith(
      "ink.highlight",
      { id: "none" },
      { range: { entity: note, from: 4, to: 12 } },
    );
    expect(surfaceNow).toBeNull();
    expect(bar().dataset.shown).toBe("true");
  });

  it("a switch shows aria-pressed and runs with the range; a plain act runs with it; More runs no act", () => {
    mount();
    const run = vi.spyOn(ce.ops, "runMenuAction");
    expect(cell("word:ink.strike").getAttribute("aria-pressed")).toBe("false");
    expect(cell("word:ink.clear").hasAttribute("aria-pressed")).toBe(false);
    act(() => cell("word:ink.strike").click());
    expect(run).toHaveBeenLastCalledWith("ink.strike", undefined, {
      range: { entity: note, from: 4, to: 12 },
    });
    act(() => selection.publish({ words: words({ menu: inkMenu({ strike: true }) }) }));
    expect(cell("word:ink.strike").getAttribute("aria-pressed")).toBe("true");
    expect(cell("word:ink.strike").hasAttribute("data-on")).toBe(true);
    act(() => cell("word:ink.clear").click());
    expect(run).toHaveBeenLastCalledWith("ink.clear", undefined, {
      range: { entity: note, from: 4, to: 12 },
    });
    // More runs no act: it opens the words' menu (V5b)
    const more = cell("more");
    expect(more.hasAttribute("aria-disabled")).toBe(false);
    act(() => more.click());
    expect(run).toHaveBeenCalledTimes(2);
    expect(surfaceNow).toBe("selection");
    expect(bar().hasAttribute("data-open")).toBe(true);
  });

  it("an act its kind says is not enabled is drawn dim and aria-disabled, and its press runs nothing — a track takes none, a button opens nothing", () => {
    const off = (slot: MenuSlot): MenuSlot =>
      slot.id === "ink.clear" ? slot : ({ ...slot, enabled: false } as MenuSlot);
    selection.publish({ words: words({ menu: inkMenu().map(off) }) });
    mount();
    const run = vi.spyOn(ce.ops, "runMenuAction");
    expect(row().querySelector("[data-track]")?.getAttribute("aria-disabled")).toBe("true");
    for (const n of PENS) act(() => pen(n).click());
    for (const id of ["ink.highlight", "ink.strike", "ink.underline"]) {
      expect(cell(`word:${id}`).getAttribute("aria-disabled")).toBe("true");
      expect(cell(`word:${id}`).hasAttribute("data-disabled")).toBe(true);
      act(() => cell(`word:${id}`).click());
    }
    expect(run).not.toHaveBeenCalled();
    expect(surfaceNow).toBeNull();
    expect(cell("word:ink.clear").hasAttribute("aria-disabled")).toBe(false);
    act(() => cell("word:ink.clear").click());
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("Esc folds the highlighters — taken ahead of the editor's field, which keeps the focus; the next Esc is the field's", () => {
    mount();
    act(() => field.focus());
    field.setSelectionRange(4, 12);
    act(() => cell("word:ink.highlight").click());
    fieldHeard = [];
    const taken = key("Escape", field);
    expect(taken.defaultPrevented).toBe(true);
    expect(surfaceNow).toBeNull();
    expect(fieldHeard).toEqual([]);
    expect(document.activeElement).toBe(field);
    const next = key("Escape", field);
    expect(next.defaultPrevented).toBe(false);
    expect(fieldHeard).toEqual(["Escape"]);
  });
});

describe("the words bar: the focus and the keys (IK)", () => {
  it("a press on the words' row keeps the field's focus and its range — pointerdown's and mousedown's defaults prevented; the objects' bar keeps its own", () => {
    mount();
    act(() => field.focus());
    field.setSelectionRange(4, 12);
    for (const target of [pen("red"), cell("word:ink.strike"), cell("more")]) {
      const down = new PointerEvent("pointerdown", { bubbles: true, cancelable: true });
      const mouse = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
      act(() => {
        target.dispatchEvent(down);
        target.dispatchEvent(mouse);
      });
      expect(down.defaultPrevented, target.className).toBe(true);
      expect(mouse.defaultPrevented, target.className).toBe(true);
    }
    act(() => pen("red").click());
    expect(document.activeElement).toBe(field);
    expect([field.selectionStart, field.selectionEnd]).toEqual([4, 12]);
    // the words gone (the sheet put down), the objects' bar's presses are its own again
    act(() => selection.publish({ editing: false, words: undefined }));
    const objects = bar().querySelector<HTMLElement>(
      '[data-face-row="selection"] [data-act="duplicate"]',
    );
    const plain = new PointerEvent("pointerdown", { bubbles: true, cancelable: true });
    act(() => {
      objects?.dispatchEvent(plain);
    });
    expect(plain.defaultPrevented).toBe(false);
  });

  it("the keys as the bar has: ← → Home End between its stops (each pen one, a rule none, More one), Enter takes a pen or opens the highlighters, Esc goes back", () => {
    mount();
    const run = vi.spyOn(ce.ops, "runMenuAction");
    const press = (k: string): void => {
      key(k, document.activeElement as Element);
    };
    act(() => pen("felt").focus());
    press("ArrowRight");
    expect(document.activeElement).toBe(pen("ball"));
    press("Enter");
    expect(run).toHaveBeenLastCalledWith(
      "ink.pen",
      { id: "ball" },
      { range: { entity: note, from: 4, to: 12 } },
    );
    press("End");
    expect(document.activeElement).toBe(cell("more"));
    press("Home");
    expect(document.activeElement).toBe(pen("felt"));
    for (let i = 0; i < PENS.length; i += 1) press("ArrowRight");
    expect(document.activeElement).toBe(cell("word:ink.highlight"));
    // Enter opens its menu, the first row taking the focus; Esc folds it, the focus back on its button
    press("Enter");
    expect(surfaceNow).toBe("selection");
    expect(document.activeElement).toBe(menuRow("choice:ink.highlight:yellow"));
    press("Escape");
    expect(surfaceNow).toBeNull();
    expect(document.activeElement).toBe(cell("word:ink.highlight"));
    // then Esc goes back to the desk
    press("Escape");
    expect(bar().contains(document.activeElement)).toBe(false);
  });
});

describe("⌘C while a sheet is written (IK; DESIGN.md §8 'The words bar' — Keys)", () => {
  afterEach(() => {
    for (const card of cardsStore.snapshot().cards) cardsStore.remove(card.id);
  });

  const chord = (target: EventTarget): KeyboardEvent => key("c", target, { metaKey: true });

  it("the bar claims no ⌘C while words are selected or a caret is in the sheet — the field's copy runs — and with objects selected it is Make a card", async () => {
    const doc = ce.docs.current()?.store;
    if (doc === undefined) throw new Error("no document");
    setWidgetProps(doc, ce.world, note, { text: "Ship the desk by Friday." });
    ce.world.sync();
    mount();
    const seq = lastCopy()?.seq;
    act(() => field.focus());
    field.setSelectionRange(4, 12);
    // words selected: the field's own copy — never Make a card, from the field or from anywhere else
    expect(chord(field).defaultPrevented).toBe(false);
    expect(chord(document.body).defaultPrevented).toBe(false);
    // a caret only, the sheet still written: the field's
    act(() => selection.publish({ words: undefined }));
    expect(chord(document.body).defaultPrevented).toBe(false);
    expect(lastCopy()?.seq).toBe(seq);
    expect(cardsStore.snapshot().cards).toHaveLength(0);
    // the sheet put down, the note selected: ⌘C over the desk is Make a card again
    act(() => {
      field.blur();
      selection.publish({ editing: false });
    });
    expect(chord(document.body).defaultPrevented).toBe(true);
    expect(lastCopy()?.from).toBe("key");
    await act(async () => {
      await vi.waitFor(() => expect(cardsStore.snapshot().cards).toHaveLength(1), {
        timeout: 2_000,
      });
    });
    await vi.waitFor(() => expect(lastCopy()?.kept).not.toBeNull(), { timeout: 2_000 });
  });
});

describe("the words' More: Cut, Copy, Paste and Select all, right-click at the words, the keys' tips (IK, V5b)", () => {
  /** The open menu's rows as a reader meets them: `id key`, `|` between its groups. */
  const menuSaid = (): string[] =>
    [
      ...bar().querySelectorAll<HTMLElement>(".vf-bar-menu .vf-bar-sep, .vf-bar-menu [data-row]"),
    ].map((el) =>
      el.dataset.row === undefined
        ? "|"
        : `${el.dataset.row} ${el.querySelector(".vf-bar-key")?.textContent ?? ""}`,
    );
  const rightClick = (): MouseEvent => {
    const event = new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      button: 2,
      clientX: 500,
      clientY: 330,
    });
    act(() => {
      deskElement.querySelector("canvas")?.dispatchEvent(event);
    });
    return event;
  };
  /** Let the editor's answer and its `then` run. */
  const settle = async (): Promise<void> => {
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
  };

  /** The system clipboard's words, as main's door reads them (round two). */
  let clipboardText: string;
  let readText: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    // the app's road: a host with the clipboard door (main's read; the web's is refused there)
    clipboardText = "words";
    readText = vi.fn(async () => clipboardText);
    setHost({ clipboard: { readText, writeImage: async () => undefined } } as unknown as FieldHost);
  });
  afterEach(() => {
    setHost(null as unknown as FieldHost);
  });

  it("More opens the words' menu: Cut ⌘X · Copy ⌘C · Paste ⌘V | Select all ⌘A; More lit", () => {
    mount();
    act(() => cell("more").click());
    expect(surfaceNow).toBe("selection");
    expect(bar().hasAttribute("data-open")).toBe(true);
    expect(cell("more").getAttribute("aria-expanded")).toBe("true");
    expect(cell("more").getAttribute("aria-haspopup")).toBe("menu");
    expect(menuSaid()).toEqual([
      "words:cut ⌘X",
      "words:copy ⌘C",
      "words:paste ⌘V",
      "|",
      "words:selectAll ⌘A",
    ]);
    expect(bar().querySelector('[role="menu"]')?.getAttribute("aria-label")).toBe("Words");
    // nothing waits where the host has the clipboard door
    expect(menuRow("words:paste").hasAttribute("aria-disabled")).toBe(false);
    // More again folds it
    act(() => cell("more").click());
    expect(surfaceNow).toBeNull();
  });

  it("each row runs its command ONCE through the desk's one editor, inside the press, the field's focus and range kept; the menu closes", async () => {
    mount();
    act(() => field.focus());
    field.setSelectionRange(4, 12);
    for (const name of ["cut", "copy", "paste", "selectAll"]) {
      act(() => cell("more").click());
      const target = menuRow(`words:${name}`);
      const down = new PointerEvent("pointerdown", { bubbles: true, cancelable: true });
      const mouse = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
      act(() => {
        target.dispatchEvent(down);
        target.dispatchEvent(mouse);
      });
      expect(down.defaultPrevented, name).toBe(true);
      expect(mouse.defaultPrevented, name).toBe(true);
      act(() => target.click());
      // asked inside the press: the editor's command, or for Paste the door's read that comes first
      if (name === "paste") expect(readText).toHaveBeenCalledTimes(1);
      else expect(commands.at(-1), name).toBe(name);
      expect(surfaceNow, name).toBeNull();
      expect(document.activeElement, name).toBe(field);
      expect([field.selectionStart, field.selectionEnd], name).toEqual([4, 12]);
      await settle();
    }
    expect(commands).toEqual(["cut", "copy", "paste:words", "selectAll"]);
    // no act of a kind ran for them
  });

  it("a command that did nothing is SAID on the status line with the key that does it; Select all says nothing; a refusal is said and logged", async () => {
    const said: string[] = [];
    const unhear = hearLineSays((text) => said.push(text));
    try {
      mount();
      answer = false;
      for (const name of ["copy", "cut", "paste", "selectAll"]) {
        act(() => cell("more").click());
        act(() => menuRow(`words:${name}`).click());
        await settle();
      }
      expect(said).toEqual([
        "Couldn't copy these words. ⌘C copies them.",
        "Couldn't cut these words. ⌘X cuts them.",
        "Nothing to paste here. ⌘V pastes from the clipboard.",
      ]);
      answer = new Error("refused");
      act(() => cell("more").click());
      act(() => menuRow("words:copy").click());
      await settle();
      expect(said.at(-1)).toBe("Couldn't copy these words. ⌘C copies them.");
      // done, nothing is said
      answer = true;
      const before = said.length;
      act(() => cell("more").click());
      act(() => menuRow("words:copy").click());
      await settle();
      expect(said).toHaveLength(before);
    } finally {
      unhear();
    }
  });

  it("IN THE APP Paste reads the clipboard through main's door and hands the words to the editor (round two); a refused read is said", async () => {
    const said: string[] = [];
    const unhear = hearLineSays((text) => said.push(text));
    try {
      clipboardText = "two words";
      mount();
      act(() => cell("more").click());
      const paste = menuRow("words:paste");
      expect(paste.hasAttribute("aria-disabled")).toBe(false);
      expect(paste.querySelector(".vf-bar-key")?.textContent).toBe("⌘V");
      act(() => paste.click());
      await settle();
      expect(readText).toHaveBeenCalledTimes(1);
      expect(commands).toEqual(["paste:two words"]);
      expect(said).toEqual([]);
      // the door refuses (not the focused window): said, and the editor is not asked
      readText.mockRejectedValueOnce(new Error("not the focused window"));
      act(() => cell("more").click());
      act(() => menuRow("words:paste").click());
      await settle();
      expect(commands).toEqual(["paste:two words"]);
      expect(said).toEqual(["Couldn't read the clipboard. ⌘V pastes from it."]);
    } finally {
      unhear();
    }
  });

  it("with NO clipboard door (the browser catalog) Paste WAITS and says ⌘V — never a paste the bar cannot read", () => {
    setHost(null as unknown as FieldHost);
    mount();
    act(() => cell("more").click());
    const paste = menuRow("words:paste");
    expect(paste.getAttribute("aria-disabled")).toBe("true");
    expect(paste.getAttribute("title")).toBe(
      "Paste — the bar can't read the clipboard here; ⌘V pastes",
    );
    expect(paste.querySelector(".vf-bar-key")?.textContent).toBe("⌘V");
    act(() => paste.click());
    expect(commands).toEqual([]);
    // Cut, Copy and Select all still run
    act(() => menuRow("words:selectAll").click());
    expect(commands).toEqual(["selectAll"]);
  });

  it("Esc folds the words' menu, taken ahead of the editor's field, which keeps the focus; the next Esc is the field's", () => {
    mount();
    act(() => field.focus());
    act(() => cell("more").click());
    fieldHeard = [];
    const taken = key("Escape", field);
    expect(taken.defaultPrevented).toBe(true);
    expect(surfaceNow).toBeNull();
    expect(fieldHeard).toEqual([]);
    expect(document.activeElement).toBe(field);
    const next = key("Escape", field);
    expect(next.defaultPrevented).toBe(false);
    expect(fieldHeard).toEqual(["Escape"]);
  });

  it("RIGHT-CLICK on the sheet being written, words on it selected: the words' menu opens from the bar over the words, the selection untouched — in the highlighters' place too", () => {
    // the sheet is the lease's, not the desk's selection (a kind that writes without being selected): the right-click
    // must not select it first, as it would another object
    ce.ops.setSelection([]);
    mount();
    const select = vi.spyOn(ce.ops, "setSelection");
    pick.mockReturnValue({ entity: note });
    const event = rightClick();
    expect(event.defaultPrevented).toBe(true);
    expect(surfaceNow).toBe("selection");
    expect(select).not.toHaveBeenCalled();
    expect(menuSaid()[0]).toBe("words:cut ⌘X");
    expect(bar().querySelector('[role="menu"]')?.getAttribute("aria-label")).toBe("Words");
  });

  it("RIGHT-CLICK elsewhere is the objects' as before: another object is selected first (its menu opens for it), the bare mat opens nothing", () => {
    mount();
    const select = vi.spyOn(ce.ops, "setSelection").mockImplementation(() => undefined);
    pick.mockReturnValue(null);
    rightClick();
    expect(surfaceNow).toBeNull();
    const other = (note + 1000) as Entity;
    pick.mockReturnValue({ entity: other });
    rightClick();
    expect(select).toHaveBeenCalledWith([other]);
    expect(surfaceNow).toBeNull();
  });

  it("with NO caret on the anchor (the editor lent to nothing) a right-click on the note opens nothing: the bar is away while it is written", () => {
    selection.publish({ words: undefined });
    mount();
    pick.mockReturnValue({ entity: note });
    rightClick();
    expect(bar().hasAttribute("data-open")).toBe(false);
    expect(bar().dataset.shown).toBe("false");
  });

  /** A bare caret on the note, as ICE publishes it while the editor is lent and nothing is selected (round two). */
  const CARET = { box: { x0: 500, y0: 330, x1: 502, y1: 350 }, entity: 0 as Entity, at: 7 };
  const caretOn = () => ({ ...CARET, entity: note });

  it("AT A BARE CARET (round two): no bar stands there; a right-click on the sheet being written opens Paste | Select all AT THE CARET, the selection untouched", () => {
    vi.useFakeTimers();
    selection.publish({ words: undefined, caret: caretOn() });
    mount();
    // no bar at a bare caret
    expect(bar().dataset.shown).toBe("false");
    const select = vi.spyOn(ce.ops, "setSelection");
    pick.mockReturnValue({ entity: note });
    const event = rightClick();
    expect(event.defaultPrevented).toBe(true);
    expect(surfaceNow).toBe("selection");
    expect(select).not.toHaveBeenCalled();
    expect(bar().hasAttribute("data-open")).toBe(true);
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(bar().dataset.shown).toBe("true");
    // the bar stands at the sheet's edge (V7): its foot 10 above the sheet's brackets, centred over the caret
    expect(bar().style.transform).toContain("translate(501.0px, 250.0px)");
    // its row is More alone, lit; the menu Paste | Select all
    expect(wordsSaid()).toEqual(["more"]);
    expect(cell("more").getAttribute("aria-expanded")).toBe("true");
    expect(menuSaid()).toEqual(["words:paste ⌘V", "|", "words:selectAll ⌘A"]);
    // the caret moves (a key typed): the bar follows it, no render
    act(() =>
      selection.publish({
        caret: { ...caretOn(), at: 8, box: { x0: 510, y0: 330, x1: 512, y1: 350 } },
      }),
    );
    expect(bar().style.transform).toContain("translate(511.0px, 250.0px)");
  });

  it("the caret's rows run as the words' do — Paste through the door, Select all — the field's focus kept; then the menu folds and no bar stays at the caret", async () => {
    selection.publish({ words: undefined, caret: caretOn() });
    mount();
    act(() => field.focus());
    pick.mockReturnValue({ entity: note });
    rightClick();
    const paste = menuRow("words:paste");
    const down = new PointerEvent("pointerdown", { bubbles: true, cancelable: true });
    act(() => {
      paste.dispatchEvent(down);
    });
    expect(down.defaultPrevented).toBe(true);
    act(() => paste.click());
    await settle();
    expect(commands).toEqual(["paste:words"]);
    expect(document.activeElement).toBe(field);
    expect(surfaceNow).toBeNull();
    expect(bar().hasAttribute("data-open")).toBe(false);
    expect(wordsSaid).toThrow(); // no words' row: the bar is not at the caret any more
    rightClick();
    act(() => menuRow("words:selectAll").click());
    await settle();
    expect(commands).toEqual(["paste:words", "selectAll"]);
    expect(surfaceNow).toBeNull();
  });

  it("the caret's rows fold when the caret goes, when words come (the words' own bar then), and on a right-click elsewhere; Esc folds them ahead of the field", () => {
    selection.publish({ words: undefined, caret: caretOn() });
    mount();
    pick.mockReturnValue({ entity: note });
    rightClick();
    expect(surfaceNow).toBe("selection");
    // the editor let go: no caret
    act(() => selection.publish({ caret: undefined }));
    expect(surfaceNow).toBeNull();
    // again, then words come (Select all, a drag): the caret's menu folds, the words' row stands
    act(() => selection.publish({ caret: caretOn() }));
    rightClick();
    expect(surfaceNow).toBe("selection");
    act(() => selection.publish({ caret: undefined, words: words() }));
    expect(surfaceNow).toBeNull();
    expect(wordsSaid()[0]).toBe("track:word:ink.pen");
    // back at a caret, Esc folds the rows and the field never hears it
    act(() => selection.publish({ words: undefined, caret: caretOn() }));
    act(() => field.focus());
    rightClick();
    expect(surfaceNow).toBe("selection");
    fieldHeard = [];
    expect(key("Escape", field).defaultPrevented).toBe(true);
    expect(fieldHeard).toEqual([]);
    expect(surfaceNow).toBeNull();
    // a right-click on another object is the objects' as before: it is selected first, no caret's rows
    const select = vi.spyOn(ce.ops, "setSelection").mockImplementation(() => undefined);
    const other = (note + 1000) as Entity;
    pick.mockReturnValue({ entity: other });
    rightClick();
    expect(select).toHaveBeenCalledWith([other]);
    expect(surfaceNow).toBeNull();
  });

  it("the words going — or coming — folds an open menu: each menu is its own row's", () => {
    mount();
    act(() => cell("more").click());
    expect(surfaceNow).toBe("selection");
    act(() => selection.publish({ editing: false, words: undefined }));
    expect(surfaceNow).toBeNull();
    // the objects' menu open, words coming fold it too
    act(() => {
      bar().querySelector<HTMLElement>('[data-face-row="selection"] [data-act="more"]')?.click();
    });
    expect(surfaceNow).toBe("selection");
    expect(bar().querySelector('[role="menu"]')?.getAttribute("aria-label")).toBe("Note");
    act(() => selection.publish({ editing: true, words: words() }));
    expect(surfaceNow).toBeNull();
  });

  it("THE KEYS' TIPS: a slot's declared keys are printed in its tip the bar's way (two spaces); a slot that declares none, its label alone; nothing is bound", () => {
    const keyed = inkMenu().map((slot) =>
      slot.id === "ink.strike"
        ? { ...slot, keys: "⇧⌘X" }
        : slot.id === "ink.underline"
          ? { ...slot, keys: "⌘U" }
          : slot.id === "ink.highlight"
            ? { ...slot, keys: "⇧⌘H" }
            : slot,
    );
    selection.publish({ words: words({ menu: keyed }) });
    mount();
    expect(cell("word:ink.strike").getAttribute("title")).toBe("Strike  ⇧⌘X");
    expect(cell("word:ink.underline").getAttribute("title")).toBe("Underline  ⌘U");
    // a choice's tip is its act and the one it is on
    expect(cell("word:ink.highlight").getAttribute("title")).toBe("Highlight: Mixed");
    expect(pen("felt").getAttribute("title")).toBe("Felt pen");
    expect(cell("word:ink.clear").getAttribute("title")).toBe("Clear");
    // the bar binds none of them: the key reaches the field untaken
    const run = vi.spyOn(ce.ops, "runMenuAction");
    act(() => field.focus());
    const chord = key("x", field, { metaKey: true, shiftKey: true });
    expect(chord.defaultPrevented).toBe(false);
    expect(run).not.toHaveBeenCalled();
  });
});

// L1b (2026-11-26; DESIGN.md §8 "The words bar" — Place, the line added on the at-work stroke's landing; item 550): B
// places the words bar where the objects' bar sits, and since item 550 that bar stands its foot clear of an at-work
// object's stroke. Over a sheet at work the words bar, and the caret's, keep that same clearance for the sheet.
describe("the words bar over a sheet at work (L1b; item 550)", () => {
  /** This mount names its board, so the window's at-work store reaches the bar. */
  const nameTheBoard = (): void => {
    const desk = currentDesk();
    if (desk === null) throw new Error("no desk");
    unpublish();
    unpublish = publishDesk({ ...desk, docId: "doc-1" });
  };
  /** The store's rows: one agent at `state` on the object whose key is `key` (the note's when none is said). */
  const atWork = (state: "open" | "released", since = 1, key?: string): void => {
    const at = key ?? (ce.docs.current()?.store.keyOf(note) as string);
    const agents = [{ run: "r1", handle: "r1 in vibe-field", agent: "agent", state, since }];
    atWorkStore.publish("doc-1", {
      objects: [
        {
          ref: "vf:obj/note0000",
          docId: "doc-1",
          key: at,
          agents: agents as ObjectsPresenceSnapshot["objects"][number]["agents"],
        },
      ],
    });
  };
  /** The bar's place as written: its centre's x and its top's y (happy-dom lays out no width). */
  const placed = (): { x: number; y: number } => {
    const m = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(bar().style.transform);
    if (m === null) throw new Error(`no place in ${bar().style.transform}`);
    return { x: Number(m[1]), y: Number(m[2]) };
  };
  /** The clearance at 100%, past the brackets' 6: the foot stands this far above the sheet's brackets (34.171). */
  const OFF = atWorkBarClear(atWorkInkScale(1)) - 6;

  afterEach(() => atWorkStore.clear());

  it("stands clear of the stroke by the SAME figure as the objects' bar over the sheet, centred over the words", () => {
    nameTheBoard();
    atWork("open");
    // the objects' bar over the note at work, first
    selection.publish({ editing: false, words: undefined });
    mount();
    const objects = placed();
    expect(objects.y).toBeCloseTo(BOX.y0 - OFF - 40, 1);
    // words selected on it: the same height, centred over the words
    act(() => selection.publish({ editing: true, words: words() }));
    expect(bar().hasAttribute("data-words")).toBe(true);
    expect(placed()).toEqual({ x: (450 + 570) / 2, y: objects.y });
  });

  it("flipped below a sheet at the safe top, by the same figure under its foot", () => {
    nameTheBoard();
    atWork("open");
    mount();
    act(() =>
      selection.publish({
        box: { x0: 0, y0: 60, x1: 200, y1: 200 },
        words: words({ box: { x0: 20, y0: 70, x1: 60, y1: 90 } }),
      }),
    );
    expect(bar().dataset.below).toBe("true");
    expect(placed().y).toBeCloseTo(200 + OFF, 1);
  });

  it("the caret's rows at a sheet at work stand clear by the same figure, centred over the caret", () => {
    vi.useFakeTimers();
    nameTheBoard();
    atWork("open");
    selection.publish({
      words: undefined,
      caret: { box: { x0: 500, y0: 330, x1: 502, y1: 350 }, entity: note, at: 7 },
    });
    mount();
    pick.mockReturnValue({ entity: note });
    act(() => {
      deskElement.querySelector("canvas")?.dispatchEvent(
        new MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          button: 2,
          clientX: 500,
          clientY: 330,
        }),
      );
    });
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(bar().dataset.shown).toBe("true");
    expect(placed().x).toBe(501);
    expect(placed().y).toBeCloseTo(BOX.y0 - OFF - 40, 1);
  });

  it("travels clear as an agent opens the sheet while its words are selected — 780 ms on the island curve, as over the object", () => {
    vi.useFakeTimers();
    nameTheBoard();
    mount();
    expect(placed().y).toBe(BOX.y0 - 10 - 40);
    act(() => atWork("open"));
    expect(placed().y).toBeCloseTo(BOX.y0 - OFF - 40, 1);
    expect(bar().style.transition).toContain("transform 780ms var(--vf-ease-island)");
    act(() => vi.advanceTimersByTime(780 + 100));
    act(() => atWork("released", 2));
    expect(placed().y).toBe(BOX.y0 - 10 - 40);
    expect(bar().style.transition).toContain("transform 460ms cubic-bezier(0.4, 0, 1, 1)");
  });

  it("a sheet NOT at work stands exactly where it stood: an agent on another object, or on a sheet written without being selected", () => {
    nameTheBoard();
    atWork("open", 1, "some-other-object");
    mount();
    expect(placed()).toEqual({ x: (450 + 570) / 2, y: BOX.y0 - 10 - 40 });
    act(() =>
      selection.publish({
        box: { x0: 0, y0: 60, x1: 200, y1: 200 },
        words: words({ box: { x0: 20, y0: 70, x1: 60, y1: 90 } }),
      }),
    );
    expect(placed()).toEqual({ x: 40, y: 210 });
    // the note at work, but written without being the one selected object: the words' own box, no clearance
    act(() => ce.ops.setSelection([]));
    act(() => atWork("open", 2));
    act(() => selection.publish({ box: BOX, words: words() }));
    expect(placed()).toEqual({ x: (450 + 570) / 2, y: 320 - 10 - 40 });
  });
});

// L1c (2026-11-26; DESIGN.md §8 "The words bar" — More): an open list is closed AT ONCE when the bar turns between the
// words and the objects, never drawn open over the other role nor its fold carried there. Over another object that is
// track OM's change of selection (2026-11-26); over the SAME sheet it is the words bar's own. Esc, where the bar stays,
// still folds it (M4).
describe("a role flip closes the list at once (L1c)", () => {
  const DEVICE: MenuSlot = {
    id: "device",
    label: "Device",
    glyph: { path: "M3 5 H16 V15 H3 Z" },
    choices: [
      { id: "laptop", label: "Laptop", current: true },
      { id: "phone", label: "Phone" },
    ],
  };
  const objectCell = (act: string): HTMLElement => {
    const el = bar().querySelector<HTMLElement>(`[data-face-row="selection"] [data-act="${act}"]`);
    if (el === null) throw new Error(`no objects' ${act}`);
    return el;
  };
  /** The words' More, watched through a flip INTO the words: any `aria-expanded` it says there (drawn open, then folded)
   * is a list drawn open over the words' row. */
  const watchMore = (to: "words"): (() => (string | null)[]) => {
    const said = new MutationObserver(() => undefined);
    said.observe(bar(), {
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-expanded"],
      attributeOldValue: true,
    });
    return () => {
      const records = said
        .takeRecords()
        .filter(
          (r) =>
            (r.target as HTMLElement).dataset.act === "more" &&
            (r.target as HTMLElement).closest(`[data-face-row="${to}"]`) !== null,
        )
        .map((r) => r.oldValue);
      said.disconnect();
      return records;
    };
  };
  /** Closed at once: not open, its fade cut. */
  const cutClosed = (): void => {
    expect(surfaceNow).toBeNull();
    expect(bar().hasAttribute("data-open")).toBe(false);
    expect(bar().hasAttribute("data-cut")).toBe(true);
  };
  /** The words' menu open from a bar flipped BELOW its sheet: it hangs down. */
  const wordsListDown = (): void => {
    act(() =>
      selection.publish({
        box: { x0: 300, y0: 60, x1: 600, y1: 260 },
        words: words({ box: { x0: 350, y0: 80, x1: 450, y1: 102 } }),
      }),
    );
    act(() => cell("more").click());
    expect(bar().dataset.dir).toBe("down");
  };

  it("words to an object: the words' list grown down closes at once as a pane is selected — no body over its row", () => {
    mount();
    wordsListDown();
    const pane = deskObjects(ce, "vibefield.comment-pad")[0]?.entity as Entity;
    act(() => {
      ce.ops.setSelection([pane]);
      selection.publish({
        box: { x0: 700, y0: 300, x1: 900, y1: 500 },
        editing: false,
        words: undefined,
        menu: [DEVICE],
      });
    });
    cutClosed();
    expect(bar().hasAttribute("data-words")).toBe(false);
  });

  it("an object to words: a Device list open closes at once as words on a note are selected — no panel over the words' row", () => {
    selection.publish({ editing: false, words: undefined, menu: [DEVICE] });
    const pane = deskObjects(ce, "vibefield.comment-pad")[0]?.entity as Entity;
    ce.ops.setSelection([pane]);
    mount();
    act(() => objectCell("act:device").click());
    expect(bar().hasAttribute("data-open")).toBe(true);
    const said = watchMore("words");
    act(() => {
      ce.ops.setSelection([note]);
      selection.publish({ box: BOX, editing: true, words: words(), menu: undefined });
    });
    expect(said()).toEqual([]);
    cutClosed();
    expect(bar().hasAttribute("data-words")).toBe(true);
  });

  it("the SAME sheet, objects to words: its More open as an object closes at once as words on it are selected", () => {
    selection.publish({ editing: false, words: undefined });
    mount();
    act(() => objectCell("more").click());
    expect(bar().hasAttribute("data-open")).toBe(true);
    const said = watchMore("words");
    act(() => selection.publish({ editing: true, words: words() }));
    expect(said()).toEqual([]);
    cutClosed();
    expect(bar().hasAttribute("data-words")).toBe(true);
  });

  it("the SAME sheet, words to objects: the words' list grown down closes at once as the sheet stands selected without words", () => {
    mount();
    wordsListDown();
    // (the objects' More, hidden and inert under the words, already says the open list: its `aria-expanded` tells
    // nothing here. The cut does: drawn open over the objects for one render, it would be the objects' selection's and
    // never cut)
    act(() => selection.publish({ editing: false, words: undefined }));
    cutClosed();
    expect(bar().hasAttribute("data-words")).toBe(false);
  });

  it("where the bar stays, the words' list still folds (M4): Esc takes it back over the same words, never cut", () => {
    mount();
    act(() => cell("more").click());
    expect(bar().hasAttribute("data-open")).toBe(true);
    key("Escape", document.activeElement ?? document.body);
    expect(surfaceNow).toBeNull();
    expect(bar().hasAttribute("data-open")).toBe(false);
    expect(bar().hasAttribute("data-cut")).toBe(false);
  });
});
