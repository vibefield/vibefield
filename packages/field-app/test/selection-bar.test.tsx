/**
 * DK-11 — THE SELECTION BAR IN THE CHROME (field/desk/bar/SelectionBar.tsx over SelectionBarView.tsx; DESIGN.md §8 "The
 * selection bar", "More, and a choice's menu", "An act that is a choice"; R5, R7, R8, R9, R26; OM-D4 … OM-D9). Over a real field engine (the seeded
 * first board) and a desk handle that keeps ICE's doors' contract — `selection.anchor()`/`subscribe()`, `pick`,
 * `status`, the canvas in its container — the test moves the anchor as the desk would publish it and holds:
 *   PLACEMENT — an imperative write per publish, never a render per frame (placements ≤ publishes);
 *   MOTION — away for a gesture (out 90, back 200 after, in 180), out over 120 on a deselect still saying what it
 *     said; REDUCED MOTION halves every duration and fades only (R8, M6);
 *   THE SMALL MENU — More opens it (the frame's open surface `selection`), read from the top, holding only what the bar does
 *     not show; it closes on Esc (taken before the desk's keymap), a press elsewhere, a gesture and a change of selection (R5);
 *   A CHOICE — a track's settings one press each, each tried on the object while it is pointed at; a button for names;
 *   THE KEYS — a toolbar named "Selection" with one tab stop, ← → between its cells, Esc back to the desk (R9);
 *   RIGHT-CLICK — the object under the pointer selected FIRST by the desk's pick, then the same menu opened (R26);
 *   THE ACTS — through the engine's ops; COPY — its three doors, ⌘C among them, deal ONE card (HN-D3);
 *   OVER AN OBJECT AT WORK (item 550) — the foot clear of the marks, out with the draw-on and back with the retract.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type CanvasEngine, type Entity, setWidgetProps } from "@vibecook/ice";
import type { SelectionAnchor } from "@vibecook/ice/desk";
import { createMemoryBlobStore } from "@vibecook/ice/desk/kit";
import { ObjectContribution, type ObjectsPresenceSnapshot } from "@vibefield/contracts";
import { act, createElement, type ReactElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
import type { ObjectWords } from "../src/field/desk/desk-object-words";
import { takePress } from "../src/field/desk/desk-press";
import { windowRoster } from "../src/field/desk/homes/home-roster";
import { type DeskHomes, publishHomes } from "../src/field/desk/homes/homes";
import { profileMenu } from "../src/field/desk/profiles/profile-menu";
import { buildRegistry, createFieldEngine, seedField } from "../src/field-engine";
import { cardsStore } from "../src/frame/cards/cards-store";
import type { FrameSurface } from "../src/frame/frame-surface";
import { buildObjectType } from "../src/plugin-host/build-widget";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const VIEW = { width: 1180, height: 780 };
const BOX = { x0: 400, y0: 300, x1: 600, y1: 450 };

/** The anchor as the desk publishes it: one object selected, at rest. */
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
  /** The desk drew a frame that moved what the anchor says: the subscribers are told (an `undefined` takes a fact away —
   * the hand gone). */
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
let pick: ReturnType<typeof vi.fn>;
let tried: ReturnType<typeof vi.fn>;
let surfaceNow: FrameSurface | null;
let note: Entity;
let pad: Entity;
let words: (type: string) => ObjectWords;
/** A stand-in for ICE's keymap on the window's bubble phase: what reached it un-taken (its gate 1). */
let keymapHeard: string[];
const keymap = (event: KeyboardEvent): void => {
  if (!event.defaultPrevented) keymapHeard.push(event.key);
};

function Harness({ hidden = false }: { hidden?: boolean }): ReactElement {
  const [surface, setSurface] = useState<FrameSurface | null>(null);
  surfaceNow = surface;
  return createElement(SelectionBar, {
    surface,
    onSurfaceChange: setSurface,
    hidden,
    keys: "mac",
  });
}

const bar = (): HTMLElement => {
  const el = host.querySelector<HTMLElement>("[data-selection-bar]");
  if (el === null) throw new Error("no bar");
  return el;
};
const cellActs = (): string[] =>
  [
    ...bar().querySelectorAll<HTMLElement>(
      ".vf-bar-row [data-act], .vf-bar-row [data-track], .vf-bar-row .vf-bar-rule, .vf-bar-words",
    ),
  ].map((el) => {
    if (el.dataset.track !== undefined) return `track:${el.dataset.track}`;
    return (
      el.dataset.act ?? (el.classList.contains("vf-bar-rule") ? "|" : `words:${el.textContent}`)
    );
  });
const cell = (act: string): HTMLElement => {
  const el = bar().querySelector<HTMLElement>(`.vf-bar-row [data-act="${act}"]`);
  if (el === null) throw new Error(`no ${act} cell`);
  return el;
};
const rows = (): string[] =>
  [...bar().querySelectorAll<HTMLElement>(".vf-bar-menu [data-row]")].map(
    (el) => el.dataset.row ?? "",
  );
const menuName = (): string | null | undefined =>
  bar().querySelector(".vf-bar-menu")?.getAttribute("aria-label");
/** A setting standing on the bar: its track's, by whose it is and its id ("act:device"). */
const setting = (track: string, id: string): HTMLElement => {
  const group = [...bar().querySelectorAll<HTMLElement>("[data-track]")].find(
    (el) => el.dataset.track === track,
  );
  const el = [...(group?.querySelectorAll<HTMLElement>("[data-choice]") ?? [])].find(
    (c) => c.dataset.choice === id,
  );
  if (el === undefined) throw new Error(`no ${id} on ${track}`);
  return el;
};
const key = (k: string, target: EventTarget = document.activeElement ?? document.body): void => {
  act(() => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
  });
};

beforeEach(async () => {
  resetBarStatsForTest();
  keymapHeard = [];
  window.addEventListener("keydown", keymap);
  ce = createFieldEngine(buildRegistry());
  await seedField(ce, ce.docs.create(), createMemoryBlobStore(), undefined, { examples: true });
  note = deskObjects(ce, "desk.note")[0]?.entity as Entity;
  pad = deskObjects(ce, "vibefield.comment-pad")[0]?.entity as Entity;
  ce.ops.setSelection([note]);
  selection = fakeSelection(restingAnchor());
  deskElement = document.createElement("div");
  deskElement.setAttribute("data-ice-canvas", "");
  const canvas = document.createElement("canvas");
  deskElement.append(canvas);
  document.body.append(deskElement);
  pick = vi.fn(() => null);
  tried = vi.fn();
  words = (type) =>
    type === "desk.note"
      ? { type, title: "Note", state: null, label: "Note" }
      : type === "vibefield.comment-pad"
        ? { type, title: "Comment pad", state: null, label: "Comment pad" }
        : { type, title: type, state: null, label: type };
  const desk: MountedDesk = {
    engine: ce,
    handle: {
      selection,
      pick,
      tryOn: tried,
      canvas,
      status: () => ({ state: "ready" }),
      // HN-D3: the capture door and the frame counters Copy's still reads (no still here: undefined)
      capture: vi.fn(async () => undefined),
      perf: () => ({ frames: 0 }),
      dirty: () => false,
    } as unknown as MountedDesk["handle"],
    generation: 1,
    mount: 0,
    theme: "light",
    words: (type) => words(type),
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
  unpublish();
  window.removeEventListener("keydown", keymap);
  ce.dispose();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const mount = (hidden = false): void => {
  act(() => root.render(createElement(Harness, { hidden })));
};

describe("the selection bar over the desk's anchor (DK-11)", () => {
  it("stands over the selection, in the canon's order, as a toolbar named Selection with ONE tab stop", () => {
    mount();
    expect(bar().dataset.shown).toBe("true");
    expect(cellActs()).toEqual(["copy", "|", "duplicate", "more", "|", "delete"]);
    expect(cell("copy").textContent).toBe("Make a card");
    expect(cell("duplicate").getAttribute("title")).toBe("Duplicate  ⌘D");
    expect(cell("delete").getAttribute("title")).toBe("Delete  ⌫");
    const toolbar = bar().querySelector('[role="toolbar"]');
    expect(toolbar?.getAttribute("aria-label")).toBe("Selection");
    expect([...bar().querySelectorAll('.vf-bar-row [tabindex="0"]')]).toHaveLength(1);
    // an act done once is never a switch
    expect(cell("duplicate").hasAttribute("aria-pressed")).toBe(false);
  });

  it("is PLACED imperatively on each publish — never a render per frame (placements ≤ publishes)", () => {
    mount();
    const mounted = readBarStats();
    expect(mounted).toMatchObject({ publishes: 1, placements: 1 }); // the anchor read as it mounted, placed once
    const before = readBarStats();
    for (let i = 1; i <= 12; i += 1) {
      act(() => selection.publish({ box: { ...BOX, x0: BOX.x0 + 5 * i, x1: BOX.x1 + 5 * i } }));
    }
    const after = readBarStats();
    expect(after.publishes - before.publishes).toBe(12);
    expect(after.placements - before.placements).toBe(12);
    expect(after.renders).toBe(before.renders); // the anchor moved; what the bar says did not
    // the last place: centred over the moved brackets (happy-dom lays nothing out: the bar's own width reads 0) — DK-12:
    // the transform places the bar's CENTRE, so its width may change with its contents without it leaving its place
    expect(bar().style.transform).toBe(
      `translate(${(500 + 60).toFixed(1)}px, 250.0px) translateX(-50%)`,
    );
    expect(after.placements).toBeLessThanOrEqual(after.publishes);
  });

  it('says Make a card for two as for one, Clean up first; taped, "Lift the tape" stands where Duplicate stood', () => {
    mount();
    act(() => {
      ce.ops.setSelection([note, pad]);
      selection.publish({ count: 2 });
    });
    expect(cell("copy").textContent).toBe("Make a card");
    expect(cellActs()).toEqual(["copy", "|", "cleanup", "|", "duplicate", "more", "|", "delete"]);
    act(() => {
      ce.ops.setSelection([note]);
      selection.publish({ count: 1, locked: true });
    });
    expect(cellActs()).toEqual(["copy", "|", "tape", "more", "|", "delete"]);
    expect(cell("tape").getAttribute("aria-label")).toBe("Lift the tape");
    expect(cell("tape").getAttribute("title")).toBe("Lift the tape  ⇧⌘L");
    expect(cell("tape").querySelector("[data-glyph]")?.getAttribute("data-glyph")).toBe("lift");
  });

  it("names a missing face's type and word where the kind's acts would stand — Duplicate still offered", () => {
    words = (type) => ({ type, title: "Note", state: "plugin off", label: "Note · plugin off" });
    mount();
    expect(cellActs()).toEqual([
      "copy",
      "|",
      "words:Note · plugin off",
      "|",
      "duplicate",
      "more",
      "|",
      "delete",
    ]);
  });

  it("steps aside for a gesture — out in 90 ms, back 200 ms after it ends, in over 180 ms (R8)", () => {
    vi.useFakeTimers();
    mount();
    act(() => selection.publish({ gesturing: true }));
    expect(bar().dataset.shown).toBe("false");
    expect(bar().style.transition).toBe("opacity 90ms ease-out, visibility 0s linear 90ms");
    // the drag carried the object: the gesture's end places the bar where it came to rest
    act(() => selection.publish({ gesturing: false, box: { x0: 100, y0: 400, x1: 300, y1: 500 } }));
    expect(bar().style.transform).toBe("translate(200.0px, 350.0px) translateX(-50%)");
    act(() => vi.advanceTimersByTime(199));
    expect(bar().dataset.shown).toBe("false");
    act(() => vi.advanceTimersByTime(1));
    expect(bar().dataset.shown).toBe("true");
    expect(bar().style.transition).toBe("opacity 180ms ease-out");
    // a note being written steps it aside the same way
    act(() => selection.publish({ editing: true }));
    expect(bar().dataset.shown).toBe("false");
  });

  it("fades out over 120 ms ease-out on a deselect, still saying what it said (R8)", () => {
    mount();
    act(() => {
      ce.ops.setSelection([note, pad]);
      selection.publish({ count: 2 });
    });
    const said = cellActs();
    expect(said).toEqual(["copy", "|", "cleanup", "|", "duplicate", "more", "|", "delete"]);
    act(() => {
      ce.ops.clearSelection();
      selection.publish({ count: 0, box: null, locked: true });
    });
    expect(bar().dataset.shown).toBe("false");
    expect(bar().style.transition).toBe("opacity 120ms ease-out, visibility 0s linear 120ms");
    // what it said, not what an empty selection would (a taped one: no Duplicate)
    expect(cellActs()).toEqual(said);
  });

  it("hides for a selection wholly off-screen, and under a cover or a sheet (R7)", () => {
    mount();
    act(() => selection.publish({ box: { x0: -400, y0: 300, x1: -20, y1: 400 } }));
    expect(bar().dataset.shown).toBe("false");
    act(() => selection.publish({ box: BOX }));
    expect(bar().dataset.shown).toBe("true");
    mount(true);
    expect(bar().dataset.shown).toBe("false");
  });

  it("REDUCED MOTION halves every duration and fades only: out 45, back after 100, in 90, deselect 60 — the menu fading in whole (R8, M6)", () => {
    vi.useFakeTimers();
    const matchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      ...matchMedia.call(window, query),
      matches: query.includes("prefers-reduced-motion"),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as typeof window.matchMedia;
    try {
      mount();
      expect(bar().dataset.motion).toBe("fade");
      expect(bar().style.getPropertyValue("--vf-bar-menu-ms")).toBe("110ms");
      expect(bar().style.getPropertyValue("--vf-bar-out-ms")).toBe("60ms");
      act(() => selection.publish({ gesturing: true }));
      expect(bar().style.transition).toBe("opacity 45ms ease-out, visibility 0s linear 45ms");
      act(() => selection.publish({ gesturing: false }));
      act(() => vi.advanceTimersByTime(100));
      expect(bar().dataset.shown).toBe("true");
      expect(bar().style.transition).toBe("opacity 90ms ease-out");
      act(() => selection.publish({ count: 0, box: null }));
      expect(bar().style.transition).toBe("opacity 60ms ease-out, visibility 0s linear 60ms");
    } finally {
      window.matchMedia = matchMedia;
    }
  });
});

describe("the small menu — More, and right-click (DK-11; OM-D5)", () => {
  it("More opens its menu — the frame's open surface — holding only what the bar does not show; More lit, the bar no wider", () => {
    mount();
    const width = bar().style.width;
    act(() => cell("more").click());
    expect(surfaceNow).toBe("selection");
    expect(bar().hasAttribute("data-open")).toBe(true);
    expect(bar().style.width).toBe(width);
    expect(cell("more").getAttribute("aria-expanded")).toBe("true");
    expect(rows()).toEqual(["comment", "front", "back", "tape"]);
    for (const row of rows()) expect(cellActs()).not.toContain(row);
    expect(menuName()).toBe("Note");
    // opened by the pointer, no row is marked; the tape's key at its row's end, alone
    expect(bar().querySelector("[data-hot]")).toBeNull();
    expect(
      [...bar().querySelectorAll(".vf-bar-menu .vf-bar-key")].map((el) => el.textContent),
    ).toEqual(["⇧⌘L"]);
    // each row wears its drawing
    expect(bar().querySelectorAll(".vf-bar-menu .vf-bar-item-face svg")).toHaveLength(4);
  });

  it("offers no Comment over comment pads alone: each is one already", () => {
    mount();
    act(() => {
      ce.ops.setSelection([pad]);
      selection.publish({ box: { ...BOX } });
    });
    act(() => cell("more").click());
    expect(rows()).toEqual(["front", "back", "tape"]);
    act(() => cell("more").click());
    act(() => {
      ce.ops.setSelection([note, pad]);
      selection.publish({ count: 2 });
    });
    act(() => cell("more").click());
    expect(rows()[0]).toBe("comment");
  });

  it("closes on Esc — taken BEFORE the desk's keymap (R5)", () => {
    mount();
    act(() => cell("more").click());
    key("Escape", document.body);
    expect(surfaceNow).toBeNull();
    expect(keymapHeard).not.toContain("Escape");
  });

  it("closes on a press elsewhere, on a gesture, and on a change of selection (R5)", () => {
    mount();
    act(() => cell("more").click());
    act(() => {
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    });
    expect(surfaceNow).toBeNull();
    act(() => cell("more").click());
    act(() => selection.publish({ gesturing: true }));
    expect(surfaceNow).toBeNull();
    act(() => selection.publish({ gesturing: false }));
    act(() => cell("more").click());
    expect(surfaceNow).toBe("selection");
    act(() => {
      ce.ops.setSelection([pad]);
      selection.publish({ box: { x0: 700, y0: 300, x1: 900, y1: 500 } });
    });
    expect(surfaceNow).toBeNull();
  });

  it("↑ ↓ walk the rows and Return takes the hot one; the desk's arrows and ⏎ never see them", () => {
    mount();
    const front = vi.spyOn(ce.ops, "reorder");
    act(() => cell("more").click());
    // read from the top, whichever way it opened: ↓ goes to the first, then the next; ↑ from the first to the last
    const hot = () => bar().querySelector("[data-hot]")?.getAttribute("data-row");
    key("ArrowDown", document.body);
    expect(hot()).toBe("comment");
    key("ArrowUp", document.body);
    expect(hot()).toBe("tape");
    key("ArrowDown", document.body);
    key("ArrowDown", document.body);
    expect(hot()).toBe("front");
    key("Enter", document.body);
    expect(front).toHaveBeenCalledWith([note], "top");
    expect(surfaceNow).toBeNull();
    expect(keymapHeard).toEqual([]);
  });

  it("RIGHT-CLICK selects the object under the pointer FIRST by the desk's pick, then opens the same menu (R26)", () => {
    mount();
    pick.mockImplementation(() => ({
      entity: pad,
      type: "vibefield.comment-pad",
      canvas: 0,
      part: "",
    }));
    const select = vi.spyOn(ce.ops, "setSelection");
    const menu = new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      clientX: 750,
      clientY: 380,
      button: 2,
    });
    act(() => {
      deskElement.querySelector("canvas")?.dispatchEvent(menu);
    });
    expect(menu.defaultPrevented).toBe(true);
    expect(pick).toHaveBeenCalledWith({ x: 750, y: 380 });
    expect(select).toHaveBeenCalledWith([pad]);
    expect(surfaceNow).toBeNull(); // not before the desk has drawn the new selection
    act(() => selection.publish({ box: { x0: 700, y0: 300, x1: 900, y1: 500 } }));
    expect(surfaceNow).toBe("selection");
    expect(menuName()).toBe("Comment pad");
  });

  it("a right-click on the bare mat opens nothing and keeps the selection; on a selected object it opens at once", () => {
    mount();
    const menu = () =>
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: 10,
        clientY: 10,
        button: 2,
      });
    act(() => {
      deskElement.dispatchEvent(menu());
    });
    expect(surfaceNow).toBeNull();
    expect(ce.ops).toBeDefined();
    pick.mockImplementation(() => ({ entity: note, type: "desk.note", canvas: 0, part: "" }));
    act(() => {
      deskElement.dispatchEvent(menu());
    });
    expect(surfaceNow).toBe("selection");
  });

  it("a Mac's control-click is the desk's click, never our menu (ICE I28's note)", () => {
    mount();
    pick.mockImplementation(() => ({
      entity: pad,
      type: "vibefield.comment-pad",
      canvas: 0,
      part: "",
    }));
    const click = new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      button: 0,
      ctrlKey: true,
    });
    act(() => {
      deskElement.dispatchEvent(click);
    });
    expect(click.defaultPrevented).toBe(true);
    expect(pick).not.toHaveBeenCalled();
    expect(surfaceNow).toBeNull();
  });
});

describe("the bar's keys and acts (R9; the engine's ops)", () => {
  it("← → move between its cells (the rules and the words are no stops), Esc goes back to the desk — the desk's keys never see them", () => {
    mount();
    act(() => cell("copy").focus());
    key("ArrowRight");
    expect(document.activeElement).toBe(cell("duplicate"));
    key("ArrowRight");
    expect(document.activeElement).toBe(cell("more"));
    key("ArrowRight");
    expect(document.activeElement).toBe(cell("delete"));
    key("ArrowLeft");
    expect(document.activeElement).toBe(cell("more"));
    key("Escape");
    expect(document.activeElement).not.toBe(cell("more"));
    expect(keymapHeard).toEqual([]);
  });

  it("runs each act through the engine's ops — Duplicate, More's Tape it down, Delete; Enter on a cell, never the desk's ⏎", () => {
    mount();
    const duplicate = vi.spyOn(ce.ops, "duplicateSelection");
    const locked = vi.spyOn(ce.ops, "setLocked");
    const remove = vi.spyOn(ce.ops, "deleteSelection");
    act(() => cell("duplicate").focus());
    key("Enter");
    expect(duplicate).toHaveBeenCalledTimes(1);
    act(() => cell("more").click());
    act(() => bar().querySelector<HTMLElement>('.vf-bar-menu [data-row="tape"]')?.click());
    expect(locked).toHaveBeenCalledWith([expect.anything()], true);
    expect(surfaceNow).toBeNull();
    expect(keymapHeard).toEqual([]);
    act(() => cell("delete").click());
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it("is reached by Tab from the line: the bar stands after the line in the chrome's document order (R9)", () => {
    const chrome = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "../src/field/ChromeLayer.tsx"),
      "utf8",
    );
    // the line (its snapshot, its create) is the frame's — <ViewFrame> — and the bar comes next, before the status line
    const frame = chrome.indexOf("<ViewFrame");
    const theBar = chrome.indexOf("<SelectionBar");
    expect(frame).toBeGreaterThan(0);
    expect(theBar).toBeGreaterThan(frame);
    expect(chrome.indexOf("<StatusLine")).toBeGreaterThan(theBar);
  });

  it("↓ on More opens the menu from the keyboard, its first row taking the focus", () => {
    mount();
    act(() => cell("more").focus());
    key("ArrowDown");
    expect(surfaceNow).toBe("selection");
    expect(document.activeElement?.getAttribute("data-row")).toBe("comment");
  });
});

// DK-12 — THE TOOLS IN HAND (DESIGN.md §8 "Tools in hand"; R13; ICE I20, I22): when the anchor carries `held` (an object
// picked up, not flying home) the SAME element travels to y 64 under the head over the anchor's `travelMs` on the island
// curve, its contents swapping by a 120 ms cross-fade over the travel's last 120 ms, and becomes the tools in hand: Copy
// · rule · the kind's tools (dots, cells, faint) · the readout · rule · Done — each tool used through
// `ops.useHeldTool`, Done through `ops.putDown`; hidden while the object flies home, back over it 200 ms after it lands.
describe("a kind's act now, and a choice (track OM; ICE I61, I62, I67; OM-D6, OM-D7)", () => {
  const FIELDS = [
    { id: "width", label: "Width", kind: "number", value: 1280, min: 320, max: 8192, step: 1 },
    { id: "height", label: "Height", kind: "number", value: 800, min: 240, max: 8192, step: 1 },
    {
      id: "agent",
      label: "User agent",
      kind: "text",
      value: "",
      maxLength: 512,
      placeholder: "The browser's own",
    },
  ] as const;
  const CHOICES = [
    { id: "laptop", label: "Laptop", hint: "1280 × 800", group: "devices", current: true },
    { id: "phone", label: "iPhone 17 Pro", hint: "402 × 874", group: "devices" },
    { id: "custom", label: "Custom", hint: "your size and agent", group: "custom", fields: FIELDS },
  ] as const;
  // names alone, so its act is a button that opens them all (OM-D6)
  const DEVICE = {
    id: "device",
    label: "Device",
    glyph: { path: "M3 5 H16 V15 H3 Z" },
    choices: CHOICES,
  };
  const SOUND = { id: "sound", label: "Mute", glyph: { path: "M3 9 H7 L12 5 V19 L7 15 H3 Z" } };
  // each drawn, and few: a track on the bar, its last group in More
  const SIZES = {
    id: "size",
    label: "Size",
    choices: [
      {
        id: "laptop",
        label: "Laptop",
        glyph: "laptop",
        group: "a",
        current: true,
        tries: { size: { w: 1280, h: 800 } },
      },
      {
        id: "phone",
        label: "Phone",
        glyph: "phone",
        group: "a",
        tries: { size: { w: 402, h: 874 } },
      },
      { id: "turn", label: "Turn to landscape", glyph: "size", group: "b" },
    ],
  };
  const PAPERS = {
    id: "paper",
    label: "Paper",
    choices: ["cream", "white", "grid"].map((id) => ({
      id,
      label: id,
      swatch: "#ffffff",
      tries: { props: { paper: id } },
      ...(id === "cream" ? { current: true } : {}),
    })),
  };
  const listRows = (): { row: string; checked: string | null }[] =>
    [...bar().querySelectorAll<HTMLElement>(".vf-bar-menu [data-row]")].map((el) => ({
      row: el.dataset.row ?? "",
      checked: el.getAttribute("aria-checked"),
    }));
  const listRow = (id: string): HTMLElement => {
    const el = [...bar().querySelectorAll<HTMLElement>(".vf-bar-menu [data-row]")].find(
      (r) => r.dataset.row === id,
    );
    if (el === undefined) throw new Error(`no ${id} row`);
    return el;
  };
  const field = (name: string): HTMLInputElement => {
    const el = bar().querySelector<HTMLInputElement>(`[data-choice-fields] input[name="${name}"]`);
    if (el === null) throw new Error(`no ${name} field`);
    return el;
  };
  /** Typing into a field as a person does: its value set, its input event fired (React's change). */
  const type = (input: HTMLInputElement, text: string): void => {
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, text);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  const withActs = (menu: NonNullable<SelectionAnchor["menu"]>): void => {
    mount();
    act(() => selection.publish({ menu }));
  };

  it("names alone are a button saying the one it is on, Device: Laptop; pressed, its menu lists them all, marked; a press again folds it", () => {
    withActs([DEVICE, SOUND]);
    const button = cell("act:device");
    expect(button.textContent).toBe("Laptop");
    expect(button.getAttribute("aria-label")).toBe("Device: Laptop");
    expect(button.getAttribute("aria-haspopup")).toBe("menu");
    act(() => button.click());
    expect(surfaceNow).toBe("selection");
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(listRows()).toEqual([
      { row: "choice:device:laptop", checked: "true" },
      { row: "choice:device:phone", checked: "false" },
      { row: "choice:device:custom", checked: "false" },
    ]);
    expect(listRow("choice:device:custom").textContent).toBe("Custom…your size and agent");
    expect(listRow("choice:device:laptop").querySelector(".vf-bar-check svg")).not.toBeNull();
    expect(listRow("choice:device:phone").querySelector(".vf-bar-check svg")).toBeNull();
    expect(menuName()).toBe("Device");
    act(() => button.click());
    expect(surfaceNow).toBeNull();
  });

  it("settings that can be drawn stand on the bar: a radio group named by its act, one press each, nothing opened (OM-D6)", () => {
    withActs([SIZES]);
    const run = vi.spyOn(ce.ops, "runMenuAction");
    expect(cellActs()).toEqual([
      "copy",
      "|",
      "track:act:size",
      "|",
      "duplicate",
      "more",
      "|",
      "delete",
    ]);
    const group = bar().querySelector<HTMLElement>("[data-track]");
    expect(group?.getAttribute("role")).toBe("radiogroup");
    expect(group?.getAttribute("aria-label")).toBe("Size");
    expect(setting("act:size", "laptop").getAttribute("aria-checked")).toBe("true");
    expect(setting("act:size", "phone").getAttribute("aria-checked")).toBe("false");
    expect(setting("act:size", "phone").getAttribute("aria-label")).toBe("Phone");
    act(() => setting("act:size", "phone").click());
    expect(run).toHaveBeenLastCalledWith("size", { id: "phone" });
    expect(surfaceNow).toBeNull();
    // what the track leaves out leads More, and is taken with the act
    act(() => cell("more").click());
    expect(rows()).toEqual(["choice:size:turn", "comment", "front", "back", "tape"]);
    act(() => listRow("choice:size:turn").click());
    expect(run).toHaveBeenLastCalledWith("size", { id: "turn" });
    expect(surfaceNow).toBeNull();
  });

  it("the keys walk a track's settings as stops, and Enter takes one", () => {
    withActs([SIZES]);
    const run = vi.spyOn(ce.ops, "runMenuAction");
    act(() => cell("copy").focus());
    key("ArrowRight");
    expect(document.activeElement).toBe(setting("act:size", "laptop"));
    key("ArrowRight");
    expect(document.activeElement).toBe(setting("act:size", "phone"));
    key("Enter");
    expect(run).toHaveBeenLastCalledWith("size", { id: "phone" });
    expect(keymapHeard).toEqual([]);
  });

  describe("pointed at, a setting is tried on the object (OM-D6; ICE I68)", () => {
    const point = (el: HTMLElement, over: boolean): void =>
      act(() => {
        el.dispatchEvent(
          new PointerEvent(over ? "pointerover" : "pointerout", {
            bubbles: true,
            pointerType: "mouse",
            relatedTarget: document.body,
          }),
        );
      });
    const outline = (): HTMLElement =>
      host.querySelector<HTMLElement>("[data-size-outline]") as HTMLElement;

    it("after a beat, then at once for the next; left, the object is itself again; nothing is written", () => {
      vi.useFakeTimers();
      withActs([PAPERS]);
      const run = vi.spyOn(ce.ops, "runMenuAction");
      tried.mockClear();
      point(setting("act:paper", "white"), true);
      act(() => vi.advanceTimersByTime(119));
      expect(tried).not.toHaveBeenCalled();
      act(() => vi.advanceTimersByTime(1));
      expect(tried).toHaveBeenLastCalledWith([note], { paper: "white" });
      point(setting("act:paper", "white"), false);
      expect(tried).toHaveBeenLastCalledWith([], null);
      expect(run).not.toHaveBeenCalled();
      // the one it is on tries nothing
      tried.mockClear();
      point(setting("act:paper", "cream"), true);
      act(() => vi.advanceTimersByTime(500));
      expect(tried.mock.calls.filter(([, props]) => props !== null)).toEqual([]);
    });

    it("taken, or the selection changed under the pointer, nothing stays tried on", () => {
      vi.useFakeTimers();
      withActs([PAPERS]);
      const tryGrid = (): void => {
        point(setting("act:paper", "grid"), true);
        act(() => vi.advanceTimersByTime(120));
        expect(tried).toHaveBeenLastCalledWith([note], { paper: "grid" });
      };
      tryGrid();
      act(() => setting("act:paper", "grid").click());
      expect(tried).toHaveBeenLastCalledWith([], null);
      tryGrid();
      act(() => {
        ce.ops.setSelection([pad]);
        selection.publish({ box: { ...BOX }, menu: undefined });
      });
      expect(tried).toHaveBeenLastCalledWith([], null);
    });

    it("one that would cut the object to another size is outlined about its middle, following it", () => {
      vi.useFakeTimers();
      withActs([SIZES]);
      expect(outline().hidden).toBe(true);
      point(setting("act:size", "phone"), true);
      act(() => vi.advanceTimersByTime(120));
      expect(outline().hidden).toBe(false);
      // 402 × 874 about (500, 375), the desk at its own scale
      const zoom = Number.parseFloat(outline().style.width) / 402;
      expect(Number.parseFloat(outline().style.height)).toBeCloseTo(874 * zoom, 0);
      const x = (500 - (402 * zoom) / 2).toFixed(1);
      expect(outline().style.transform).toContain(`translate(${x}px`);
      point(setting("act:size", "phone"), false);
      expect(outline().hidden).toBe(true);
    });
  });

  // WO-4 (2026-11-27; DESIGN.md §8 "An object that lives on another desktop"): the bar reads where a selected object
  // lives from the desk's homes, and again when they move under a selection that stands
  it("over an object that lives on another desktop the kind's acts are not drawn, and come back when it lives here", () => {
    const key = ce.docs.current()?.store.keyOf(note) as string;
    const listeners = new Set<() => void>();
    let lives: "here" | "elsewhere" = "elsewhere";
    const off = publishHomes({
      engine: ce,
      stateOf: (k: string) => (k === key ? lives : undefined),
      subscribe: (fn: () => void) => {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
    } as unknown as DeskHomes);
    try {
      withActs([DEVICE, SOUND]);
      expect(cellActs()).toEqual(["copy", "|", "duplicate", "more", "|", "delete"]);
      act(() => cell("more").click());
      expect(rows()).toEqual(["comment", "front", "back", "tape"]);
      act(() => cell("more").click());
      lives = "here";
      act(() => {
        for (const fn of [...listeners]) fn();
      });
      expect(cellActs()).toContain("act:device");
      expect(cellActs()).toContain("act:sound");
    } finally {
      off();
    }
  });

  // WO mend A (2026-11-28, A7): an object whose home is settling, or one this build cannot read, is not run here either:
  // its kind's acts would write nothing and its Open would open nothing, so the bar offers the board's acts alone
  it("over an object whose home is settling the kind's acts and Open are not offered, and come back once it lives here", () => {
    const key = ce.docs.current()?.store.keyOf(note) as string;
    const listeners = new Set<() => void>();
    let lives: "here" | "settling" | "unreadable" = "settling";
    const off = publishHomes({
      engine: ce,
      stateOf: (k: string) => (k === key ? lives : undefined),
      subscribe: (fn: () => void) => {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
    } as unknown as DeskHomes);
    const tell = () =>
      act(() => {
        for (const fn of [...listeners]) fn();
      });
    try {
      withActs([DEVICE, SOUND]);
      expect(cellActs()).toEqual(["copy", "|", "duplicate", "more", "|", "delete"]);
      act(() => cell("more").click());
      expect(rows()).toEqual(["comment", "front", "back", "tape"]);
      act(() => cell("more").click());
      lives = "unreadable";
      tell();
      expect(cellActs()).not.toContain("act:device");
      lives = "here";
      tell();
      expect(cellActs()).toContain("act:device");
      expect(cellActs()).toContain("act:sound");
    } finally {
      off();
    }
  });

  // WO mend B (2026-11-28; B13): the kit's placeholder names the desktop as the roster does, read live
  it("over a kind that wears the kit's placeholder, the bar's words follow a rename of the desktop it lives on", () => {
    const type = "com.example.placeholder-clock";
    const row = ObjectContribution.parse({
      type,
      title: "Clock",
      schemaVersion: 1,
      size: { w: 120, h: 90 },
      provides: ["desk.object"],
      props: { hour: { kind: "number", default: 0 } },
      binding: { kind: "kind" },
      lives: "where-made",
      elsewhere: "placeholder",
    });
    buildObjectType(row, {
      kind: {
        name: type,
        stratum: "things",
        reach: 0,
        create: () => Promise.reject(new Error("no GPU in a unit test")),
        resolve: () => ({}),
        record: () => ({}),
        hit: () => "content",
      } as never,
    });
    // the selected note stands in for one of the clock's objects: the bar reads its kind through the desk's words
    words = (t) =>
      t === "desk.note"
        ? { type, title: "Clock", state: null, label: "Clock" }
        : { type: t, title: t, state: null, label: t };
    const key = ce.docs.current()?.store.keyOf(note) as string;
    const off = publishHomes({
      engine: ce,
      stateOf: (k: string) => (k === key ? "elsewhere" : undefined),
      homeOf: (k: string) =>
        k === key
          ? { device: "local-mini", at: "2026-11-28T00:00:00.000Z", how: "made" }
          : undefined,
      subscribe: () => () => {},
    } as unknown as DeskHomes);
    const named = (name: string) => [
      {
        deviceId: "node-mini",
        localDeviceId: "local-mini",
        name,
        self: false,
        online: true,
        lastSeenAt: 1,
      },
    ];
    windowRoster.take(named("Mac mini"));
    try {
      mount();
      expect(cellActs()).toContain("words:Clock · On Mac mini");
      act(() => windowRoster.take(named("Studio Mac")));
      expect(cellActs()).toContain("words:Clock · On Studio Mac");
    } finally {
      off();
      windowRoster.clear();
    }
  });

  it("a choice taken runs the act WITH it through the engine's op, and the list folds", () => {
    withActs([DEVICE]);
    const run = vi.spyOn(ce.ops, "runMenuAction");
    act(() => cell("act:device").click());
    act(() => listRow("choice:device:phone").click());
    expect(run).toHaveBeenLastCalledWith("device", { id: "phone" });
    expect(surfaceNow).toBeNull();
  });

  it("BP mend 4: a choice taken records the person's press for the objects it ran on, before the act runs — one ask (desk-press.ts)", () => {
    withActs([DEVICE]);
    const key = ce.docs.current()?.store.keyOf(note) as string;
    let heldAtRun: boolean | undefined;
    vi.spyOn(ce.ops, "runMenuAction").mockImplementation(() => {
      heldAtRun = takePress(ce, key);
      return true;
    });
    // nothing pressed yet: no press is held
    expect(takePress(ce, key)).toBe(false);
    act(() => cell("act:device").click());
    act(() => listRow("choice:device:phone").click());
    expect(heldAtRun).toBe(true);
    // taken by that ask: none is left
    expect(takePress(ce, key)).toBe(false);
  });

  it("Custom… opens its fields under its row, its button in its kind's word or Use; a value that does not fit says why and Use waits; Return takes the values", () => {
    withActs([DEVICE]);
    const run = vi.spyOn(ce.ops, "runMenuAction");
    act(() => cell("act:device").click());
    act(() => listRow("choice:device:custom").click());
    expect(run).not.toHaveBeenCalled();
    expect(listRow("choice:device:custom").getAttribute("aria-expanded")).toBe("true");
    expect([field("width").value, field("height").value, field("agent").value]).toEqual([
      "1280",
      "800",
      "",
    ]);
    expect(field("agent").placeholder).toBe("The browser's own");
    expect(document.activeElement).toBe(field("width"));
    const use = (): HTMLElement =>
      bar().querySelector<HTMLElement>('[data-act="use"]') as HTMLElement;
    type(field("width"), "100");
    expect(field("width").getAttribute("aria-invalid")).toBe("true");
    expect(bar().querySelector(".vf-bar-field-why")?.textContent).toBe("Width is 320 to 8192");
    expect(use().getAttribute("aria-disabled")).toBe("true");
    act(() => use().click());
    type(field("width"), "960.5");
    expect(bar().querySelector(".vf-bar-field-why")?.textContent).toBe("Width is a whole number");
    expect(run).not.toHaveBeenCalled();
    type(field("width"), "960");
    type(field("agent"), "VibeField-Emulation-Test/1.0");
    expect(use().hasAttribute("aria-disabled")).toBe(false);
    key("Enter", field("agent"));
    expect(run).toHaveBeenLastCalledWith("device", {
      id: "custom",
      values: { width: 960, height: 800, agent: "VibeField-Emulation-Test/1.0" },
    });
    expect(surfaceNow).toBeNull();
    expect(keymapHeard).toEqual([]);
  });

  it("Esc in a changed field puts its value back; Esc again folds the list (R5)", () => {
    withActs([DEVICE]);
    act(() => cell("act:device").click());
    act(() => listRow("choice:device:custom").click());
    type(field("width"), "1024");
    key("Escape", field("width"));
    expect(field("width").value).toBe("1280");
    expect(surfaceNow).toBe("selection");
    key("Escape", field("width"));
    expect(surfaceNow).toBeNull();
    expect(keymapHeard).not.toContain("Escape");
  });

  it("More over a choice's menu shows ITS menu in its place, and the choice's button its own in More's", () => {
    withActs([DEVICE]);
    act(() => cell("act:device").click());
    act(() => cell("more").click());
    expect(surfaceNow).toBe("selection");
    expect(rows()).toEqual(["comment", "front", "back", "tape"]);
    expect(menuName()).toBe("Note");
    act(() => cell("act:device").click());
    expect(surfaceNow).toBe("selection");
    expect(rows()).toEqual(["choice:device:laptop", "choice:device:phone", "choice:device:custom"]);
  });

  it("a change of selection closes the list AT ONCE: never drawn open over the next object, nor its fold carried there (track OM, 2026-11-26)", () => {
    withActs([DEVICE, SOUND]);
    const NEXT = { x0: 700, y0: 300, x1: 900, y1: 500 };
    const selectNext = (): void =>
      act(() => {
        ce.ops.setSelection([pad]);
        selection.publish({ box: NEXT, menu: undefined });
      });
    const pressElsewhere = (): void =>
      act(() => {
        document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      });
    // the list open as the selection changes (a key, an undo, an agent): it closes in the render that says the next
    // object, so More's menu is never said open over it, and the grown element is cut there
    act(() => cell("act:device").click());
    const said = new MutationObserver(() => undefined);
    said.observe(cell("more"), {
      attributes: true,
      attributeFilter: ["aria-expanded"],
      attributeOldValue: true,
    });
    selectNext();
    const moreSaid = said.takeRecords().map((record) => record.oldValue);
    said.disconnect();
    expect(moreSaid).toEqual([]);
    expect(surfaceNow).toBeNull();
    expect(bar().hasAttribute("data-open")).toBe(false);
    expect(bar().hasAttribute("data-cut")).toBe(true);
    // grown again over this object, the cut is gone: a press elsewhere folds it where it stands (M4)
    act(() => cell("more").click());
    expect(bar().hasAttribute("data-open")).toBe(true);
    expect(bar().hasAttribute("data-cut")).toBe(false);
    pressElsewhere();
    expect(surfaceNow).toBeNull();
    expect(bar().hasAttribute("data-cut")).toBe(false);
    // a press the desk's pick does not place on another object (here, outside the desk) folds the list where it
    // stands; a change of selection that comes anyway then cuts it, so the bar stands over the next object as the bar
    act(() => {
      ce.ops.setSelection([note]);
      selection.publish({ box: BOX, menu: [DEVICE, SOUND] });
    });
    act(() => cell("act:device").click());
    pressElsewhere();
    expect(surfaceNow).toBeNull();
    expect(bar().hasAttribute("data-cut")).toBe(false);
    selectNext();
    expect(bar().hasAttribute("data-cut")).toBe(true);
  });

  it("a fold fades the menu that stood open: a choice's rows stay in it as it folds, More's come only when More opens (track OM, 2026-11-26)", () => {
    withActs([DEVICE, SOUND]);
    const device = ["choice:device:laptop", "choice:device:phone", "choice:device:custom"];
    // Esc: the bar stays, and its list folds (M4) — the rows going first are the ones that stood
    act(() => cell("act:device").click());
    key("Escape");
    expect(surfaceNow).toBeNull();
    expect(bar().hasAttribute("data-open")).toBe(false);
    expect(rows()).toEqual(device);
    expect(menuName()).toBe("Device");
    // a press elsewhere (the pane's list open, a press on the clock) folds the same list, never More's born unseen there
    act(() => cell("act:device").click());
    act(() => {
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    });
    expect(surfaceNow).toBeNull();
    expect(rows()).toEqual(device);
    expect(menuName()).toBe("Device");
    // More opens its own menu, not the one it folded
    act(() => cell("more").click());
    expect(rows()[0]).toBe("comment");
    expect(menuName()).toBe("Note");
  });

  it("the pill's words and chevron fade with its inverted fill as its list folds, never dark on it: the cell's colour motion (selection-bar.css; track OM, 2026-11-26)", () => {
    const sheet = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "../src/field/desk/bar/selection-bar.css"),
      "utf8",
    );
    /** The declarations of the rule whose selector is exactly this one. */
    const rule = (selector: string): string => {
      const at = sheet.indexOf(`\n${selector} {`);
      if (at < 0) throw new Error(`no rule ${selector}`);
      return sheet.slice(at, sheet.indexOf("}", at));
    };
    // the cell's own fill and colour move over 120 ms; the words and the chevron must move with them
    expect(rule(".vf-bar-cell,\n.vf-bar-copy")).toMatch(
      /background-color 120ms ease,\s+color 120ms ease/,
    );
    expect(rule(".vf-bar-choice-label")).toMatch(/transition: color 120ms ease;/);
    expect(rule(".vf-bar-chevron")).toMatch(/transition: color 120ms ease;/);
  });

  it("a change of selection is drawn in the desk's own frame: the publish re-renders the bar there, cut, never a frame later (track OM, 2026-11-26)", async () => {
    withActs([DEVICE, SOUND]);
    act(() => cell("act:device").click());
    expect(bar().hasAttribute("data-open")).toBe(true);
    const env = globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean };
    // ICE publishes the anchor from its frame (a requestAnimationFrame), right after drawing it: no act, no event — the
    // bar is drawn with that frame only if it is rendered in the publish itself
    env.IS_REACT_ACT_ENVIRONMENT = false;
    try {
      ce.ops.setSelection([pad]);
      selection.publish({ box: { x0: 700, y0: 300, x1: 900, y1: 500 }, menu: undefined });
      expect({
        open: bar().hasAttribute("data-open"),
        cut: bar().hasAttribute("data-cut"),
        device: bar().querySelector('.vf-bar-row [data-act="act:device"]') !== null,
        surface: surfaceNow,
      }).toEqual({ open: false, cut: true, device: false, surface: null });
    } finally {
      env.IS_REACT_ACT_ENVIRONMENT = true;
      // whatever the publish left to a later task runs before the row ends
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    }
  });

  it("a press the desk's pick lands on ANOTHER object closes the list AT ONCE, as its selection will; on the bare mat or the selection itself it folds where it stands (track OM, 2026-11-26)", () => {
    withActs([DEVICE, SOUND]);
    const pressDesk = (): void =>
      act(() => {
        deskElement
          .querySelector("canvas")
          ?.dispatchEvent(
            new PointerEvent("pointerdown", { bubbles: true, clientX: 750, clientY: 380 }),
          );
      });
    const under = (entity: Entity | null, type = ""): void => {
      pick.mockImplementation(() =>
        entity === null ? null : { entity, type, canvas: 0, part: "" },
      );
    };
    // the pane's list open, a press on the clock: the press IS a change of selection, so nothing of the list folds
    under(pad, "vibefield.comment-pad");
    act(() => cell("act:device").click());
    pressDesk();
    expect(surfaceNow).toBeNull();
    expect(bar().hasAttribute("data-cut")).toBe(true);
    expect(pick).toHaveBeenLastCalledWith({ x: 750, y: 380 });
    // a press on the selection itself: the bar stays, and its list folds where it stands (M4)
    under(note, "desk.note");
    act(() => cell("act:device").click());
    expect(bar().hasAttribute("data-cut")).toBe(false);
    pressDesk();
    expect(surfaceNow).toBeNull();
    expect(bar().hasAttribute("data-cut")).toBe(false);
    // the bare mat: the same
    under(null);
    act(() => cell("act:device").click());
    pressDesk();
    expect(surfaceNow).toBeNull();
    expect(bar().hasAttribute("data-cut")).toBe(false);
  });

  it("an act its kind says is disabled is faint and inert; a SWITCH is lit while on under its one name (OM-D7); a swatch is its paint", () => {
    withActs([
      { ...SOUND, enabled: false },
      { id: "finish", label: "Finish", swatch: "#2b3c5c" },
    ]);
    const run = vi.spyOn(ce.ops, "runMenuAction");
    expect(cell("act:sound").getAttribute("aria-disabled")).toBe("true");
    act(() => cell("act:sound").click());
    expect(run).not.toHaveBeenCalled();
    const paint = cell("act:finish").querySelector<HTMLElement>(".vf-bar-paint");
    expect(paint?.style.getPropertyValue("--vf-bar-swatch")).toBe("#2b3c5c");
    for (const pressed of [false, true]) {
      act(() => selection.publish({ menu: [{ ...SOUND, pressed }] }));
      expect(cell("act:sound").getAttribute("aria-label")).toBe("Mute");
      expect(cell("act:sound").getAttribute("aria-pressed")).toBe(`${pressed}`);
      expect(cell("act:sound").hasAttribute("data-on")).toBe(pressed);
    }
    act(() => cell("act:sound").click());
    expect(run).toHaveBeenLastCalledWith("sound");
  });

  it("IN HAND: a tool that is a choice is the same button; its menu opens under the bar and a choice is used through ops.useHeldTool", () => {
    vi.useFakeTimers();
    mount();
    const use = vi.spyOn(ce.ops, "useHeldTool");
    const tools = [
      {
        id: "device",
        label: "Device",
        kind: "action",
        glyph: { path: "M3 5 H16 V15 H3 Z" },
        choices: CHOICES,
      },
      { id: "sound", label: "Mute", kind: "action", glyph: { path: "M1 1" } },
    ] as NonNullable<SelectionAnchor["held"]>["tools"];
    act(() =>
      selection.publish({
        held: { tools, active: "", landing: false, settled: true, travelMs: 560 } as NonNullable<
          SelectionAnchor["held"]
        >,
      }),
    );
    act(() => vi.advanceTimersByTime(560 + 100));
    const pill = bar().querySelector<HTMLElement>(
      '[data-face-row="hand"] [data-act="tool:device"]',
    ) as HTMLElement;
    expect(pill.textContent).toBe("Laptop");
    expect(pill.getAttribute("aria-label")).toBe("Device: Laptop");
    act(() => pill.click());
    expect(use).not.toHaveBeenCalled();
    expect(surfaceNow).toBe("selection");
    expect(bar().hasAttribute("data-open")).toBe(true);
    expect(pill.getAttribute("aria-expanded")).toBe("true");
    expect(rows()).toEqual(["choice:device:laptop", "choice:device:phone", "choice:device:custom"]);
    act(() => listRow("choice:device:phone").click());
    expect(use).toHaveBeenLastCalledWith("device", { id: "phone" });
    expect(surfaceNow).toBeNull();
  });

  // OM-2, redrawn by OM-D6 (DESIGN.md §9 "The simulator's acts"): the simulator's finishes are painted, and few: a track
  describe("a painted choice — the simulator's Finish", () => {
    const FINISHES = [
      { id: "cosmic-orange", label: "Cosmic Orange", swatch: "#e0692a", current: true },
      { id: "deep-blue", label: "Deep Blue", swatch: "#2b3c5c" },
      { id: "silver-17p", label: "Silver", swatch: "#dededb" },
    ] as const;
    const FINISH = { id: "finish", label: "Finish", choices: FINISHES };
    const paints = (): (string | undefined)[] =>
      [...bar().querySelectorAll<HTMLElement>("[data-track] .vf-bar-paint")].map((el) =>
        el.style.getPropertyValue("--vf-bar-swatch"),
      );

    it("each finish its dot on the bar, the phone's own raised; phones on different finishes, none", () => {
      withActs([FINISH]);
      expect(paints()).toEqual(["#e0692a", "#2b3c5c", "#dededb"]);
      expect(setting("act:finish", "cosmic-orange").getAttribute("aria-checked")).toBe("true");
      act(() =>
        selection.publish({
          menu: [
            {
              ...FINISH,
              choices: FINISHES.map(({ id, label, swatch }) => ({ id, label, swatch })),
            },
          ],
        }),
      );
      expect(bar().querySelector('[data-track] [aria-checked="true"]')).toBeNull();
    });

    it("more of them than a track holds are the button: the one it is on as its dot, and no words; none shared, the dot hollow", () => {
      const many = [
        ...FINISHES,
        { id: "a", label: "A", swatch: "#111111" },
        { id: "b", label: "B", swatch: "#222222" },
      ];
      withActs([{ ...FINISH, choices: many }]);
      const button = cell("act:finish");
      expect(button.textContent).toBe("");
      expect(button.getAttribute("title")).toBe("Finish: Cosmic Orange");
      expect(
        button
          .querySelector<HTMLElement>(".vf-bar-paint")
          ?.style.getPropertyValue("--vf-bar-swatch"),
      ).toBe("#e0692a");
      act(() =>
        selection.publish({
          menu: [
            { ...FINISH, choices: many.map(({ id, label, swatch }) => ({ id, label, swatch })) },
          ],
        }),
      );
      expect(cell("act:finish").getAttribute("aria-label")).toBe("Finish: Mixed");
      expect(cell("act:finish").querySelector(".vf-bar-paint[data-hollow]")).not.toBeNull();
    });

    it("IN HAND the same track, a finish used through ops.useHeldTool in one press", () => {
      vi.useFakeTimers();
      mount();
      const use = vi.spyOn(ce.ops, "useHeldTool");
      const tools = [
        { id: "home", label: "Home", kind: "action", glyph: { path: "M1 1" } },
        { id: "finish", label: "Finish", kind: "action", choices: FINISHES },
      ] as NonNullable<SelectionAnchor["held"]>["tools"];
      act(() =>
        selection.publish({
          held: { tools, active: "", landing: false, settled: true, travelMs: 560 } as NonNullable<
            SelectionAnchor["held"]
          >,
        }),
      );
      act(() => vi.advanceTimersByTime(560 + 100));
      act(() => setting("tool:finish", "silver-17p").click());
      expect(use).toHaveBeenLastCalledWith("finish", { id: "silver-17p" });
      expect(surfaceNow).toBeNull();
    });
  });
});

describe("the tools in hand (DK-12)", () => {
  /** The notebook's slots as the anchor carries them (bar-hand's own test holds the real kinds' to the canon). */
  const NOTEBOOK: NonNullable<SelectionAnchor["held"]>["tools"] = [
    { id: "turn:-1", label: "Previous page", kind: "action", hint: "←", glyph: "chevron-left" },
    { id: "turn:1", label: "Next page", kind: "action", hint: "→", glyph: "chevron" },
    {
      id: "pen:felt",
      label: "Felt pen",
      kind: "mode",
      hint: "1",
      glyph: "pen",
      swatch: "rgb(26 26 28)",
    },
    {
      id: "pen:ball",
      label: "Ballpoint",
      kind: "mode",
      hint: "2",
      glyph: "pen",
      swatch: "rgb(32 48 112)",
    },
    {
      id: "pen:fountain",
      label: "Fountain pen",
      kind: "mode",
      hint: "3",
      glyph: "pen",
      swatch: "rgb(22 40 92)",
    },
    {
      id: "pen:red",
      label: "Red pen",
      kind: "mode",
      hint: "4",
      glyph: "pen",
      swatch: "rgb(184 40 32)",
    },
    { id: "undo", label: "Undo", kind: "action", hint: "⌘Z", glyph: "undo" },
  ];
  type Held = NonNullable<SelectionAnchor["held"]>;
  const held = (over: { readonly [K in keyof Held]?: Held[K] | undefined } = {}): Held =>
    ({
      tools: NOTEBOOK,
      active: "pen:fountain",
      landing: false,
      settled: true,
      travelMs: 560,
      readout: "Page 1",
      ...over,
    }) as Held;
  const handRow = (): HTMLElement => {
    const el = bar().querySelector<HTMLElement>('[data-face-row="hand"]');
    if (el === null) throw new Error("no tools in hand");
    return el;
  };
  const selectionRow = (): HTMLElement =>
    bar().querySelector<HTMLElement>('[data-face-row="selection"]') as HTMLElement;
  const tool = (id: string): HTMLElement => {
    const el = [...handRow().querySelectorAll<HTMLElement>("[data-tool]")].find(
      (t) => t.dataset.tool === id,
    );
    if (el === undefined) throw new Error(`no ${id} in hand`);
    return el;
  };
  /** The tools in hand as a reader meets them: their acts and tools in order, `|` a rule, the word. */
  const handSaid = (): string[] =>
    [...handRow().children].map((el) => {
      const e = el as HTMLElement;
      if (e.classList.contains("vf-bar-rule")) return "|";
      if (e.dataset.readout !== undefined) return `“${e.textContent}”`;
      if (e.dataset.track !== undefined) return e.dataset.track;
      return `${e.dataset.gap !== undefined ? "+" : ""}${e.dataset.tool ?? e.dataset.act}`;
    });
  /** Picked up, and the travel over. */
  const inHandNow = (over: Parameters<typeof held>[0] = {}): void => {
    act(() => selection.publish({ held: held(over) }));
    act(() => vi.advanceTimersByTime(560 + 100));
  };

  it("TRAVELS into the hand: the one element to y 64 under the head, centred — the anchor's 560 ms on the island curve, its contents cross-faded over the last 120 (R13)", () => {
    vi.useFakeTimers();
    mount();
    expect(bar().style.transform).toBe("translate(500.0px, 250.0px) translateX(-50%)");
    // every value the root's style takes, in order — the travel's transition must be on BEFORE the new place is written,
    // or the browser jumps the bar there (desk.js `morphBar`'s order)
    const styles = new MutationObserver(() => undefined);
    styles.observe(bar(), {
      attributes: true,
      attributeFilter: ["style"],
      attributeOldValue: true,
    });
    act(() => selection.publish({ held: held() }));
    const values = [
      ...styles.takeRecords().map((r) => r.oldValue ?? ""),
      bar().getAttribute("style") ?? "",
    ];
    styles.disconnect();
    const placed = values.find((v) => v.includes("translate(590.0px, 64.0px)"));
    expect(placed).toBeDefined();
    expect(placed).toContain("transform 560ms var(--vf-ease-island)");
    expect(bar().dataset.role).toBe("hand");
    // the tools in hand stand ready under the selection's row, inert and unread until the cross-fade
    expect(handRow().hasAttribute("inert")).toBe(true);
    expect(handRow().getAttribute("aria-hidden")).toBe("true");
    // still saying the selection as it travels; its new place written with the travel's transition on
    expect(bar().dataset.face).toBe("selection");
    expect(bar().dataset.shown).toBe("true");
    expect(bar().style.transform).toBe("translate(590.0px, 64.0px) translateX(-50%)");
    expect(bar().style.transition).toBe(
      "opacity 180ms ease-out, transform 560ms var(--vf-ease-island)",
    );
    act(() => vi.advanceTimersByTime(439));
    expect(bar().dataset.face).toBe("selection");
    // the travel's last 120 ms: the rows cross-fade, the glass's width following them
    act(() => vi.advanceTimersByTime(1));
    expect(bar().dataset.face).toBe("hand");
    expect(bar().style.transition).toBe(
      "opacity 180ms ease-out, transform 560ms var(--vf-ease-island), width 120ms ease",
    );
    expect(bar().style.getPropertyValue("--vf-bar-swap-ms")).toBe("120ms");
    // declared one beat past the travel's length, so the browser ends both on their own frame — never cut short
    act(() => vi.advanceTimersByTime(120 + 99));
    expect(bar().style.transition).toContain("transform 560ms");
    expect(bar().style.transition).toContain("width 120ms ease");
    act(() => vi.advanceTimersByTime(1));
    expect(bar().style.transition).toBe("opacity 180ms ease-out");
    expect(handRow().getAttribute("aria-label")).toBe("Tools in hand");
    expect(handRow().hasAttribute("inert")).toBe(false);
    expect(selectionRow().hasAttribute("inert")).toBe(true);
    // a travel the anchor says is longer is the anchor's (I20)
    act(() => selection.publish({ held: undefined }));
    act(() => vi.advanceTimersByTime(600));
    act(() => selection.publish({ held: held({ travelMs: 800 }) }));
    expect(bar().style.transition).toBe(
      "opacity 180ms ease-out, transform 800ms var(--vf-ease-island)",
    );
  });

  it("becomes the tools in hand in the canon's order — the pens dots, the one in hand ringed and pressed, the word, Done", () => {
    vi.useFakeTimers();
    mount();
    inHandNow();
    expect(handSaid()).toEqual([
      "copy",
      "|",
      "turn:-1",
      "turn:1",
      "+pen:felt",
      "pen:ball",
      "pen:fountain",
      "pen:red",
      "+undo",
      "|",
      "“Page 1”",
      "|",
      "done",
    ]);
    expect(handRow().querySelectorAll(".vf-bar-dot")).toHaveLength(4);
    expect(tool("pen:fountain").getAttribute("aria-pressed")).toBe("true");
    expect(tool("pen:fountain").hasAttribute("data-on")).toBe(true);
    expect(tool("pen:ball").getAttribute("aria-pressed")).toBe("false");
    expect(
      tool("pen:felt")
        .querySelector<HTMLElement>(".vf-bar-paint")
        ?.style.getPropertyValue("--vf-bar-swatch"),
    ).toBe("rgb(26 26 28)");
    // an action is never pressed; its glyph by §13's table (chevron-left turned 180)
    expect(tool("turn:-1").hasAttribute("aria-pressed")).toBe(false);
    expect(tool("turn:-1").querySelector("[data-glyph]")?.getAttribute("data-glyph")).toBe(
      "chevron",
    );
    expect(tool("pen:felt").getAttribute("title")).toBe("Felt pen  1");
    const done = handRow().querySelector<HTMLElement>('[data-act="done"]');
    expect(done?.textContent).toBe("Done");
    expect(done?.getAttribute("title")).toBe("Put it down  Esc");
    expect(handRow().querySelector('[data-act="copy"]')?.getAttribute("title")).toBe(
      "Make a card  ⌘C",
    );
    // the mode in hand moved: the ring and the press follow it
    act(() => selection.publish({ held: held({ active: "pen:red" }) }));
    expect(tool("pen:red").getAttribute("aria-pressed")).toBe("true");
    expect(tool("pen:fountain").getAttribute("aria-pressed")).toBe("false");
    // a mode without a swatch is a cell, the inverted solid while in hand
    act(() =>
      selection.publish({
        held: held({
          tools: [{ id: "eraser", label: "Eraser", kind: "mode", hint: "E", glyph: "eraser" }],
          active: "eraser",
          readout: undefined,
        }),
      }),
    );
    expect(tool("eraser").dataset.look).toBe("mode");
    expect(tool("eraser").getAttribute("aria-pressed")).toBe("true");
    expect(handRow().querySelector("[data-readout]")).toBeNull();
  });

  it("uses each tool through ops.useHeldTool and puts it down through ops.putDown — a slot that only waits, never", () => {
    vi.useFakeTimers();
    mount();
    const use = vi.spyOn(ce.ops, "useHeldTool");
    const putDown = vi.spyOn(ce.ops, "putDown");
    inHandNow({
      tools: [...NOTEBOOK, { id: "later", label: "Later" }],
    });
    act(() => tool("pen:felt").click());
    expect(use).toHaveBeenLastCalledWith("pen:felt");
    act(() => tool("turn:1").click());
    expect(use).toHaveBeenLastCalledWith("turn:1");
    act(() => tool("undo").focus());
    key("Enter");
    expect(use).toHaveBeenLastCalledWith("undo");
    expect(keymapHeard).toEqual([]);
    expect(tool("later").getAttribute("aria-disabled")).toBe("true");
    act(() => tool("later").click());
    act(() => handRow().querySelector<HTMLElement>('[data-act="copy"]')?.click());
    expect(use).toHaveBeenCalledTimes(3);
    act(() => handRow().querySelector<HTMLElement>('[data-act="done"]')?.click());
    expect(putDown).toHaveBeenCalledTimes(1);
  });

  it("PT-5a (ICE I49): a tool its kind says is DISABLED is dim, aria-disabled, and its press and its key use nothing; live again, it is used — and a tool that changed its word (Reload → Stop) says the new one", () => {
    vi.useFakeTimers();
    mount();
    const use = vi.spyOn(ce.ops, "useHeldTool");
    const back = {
      id: "back",
      label: "Back",
      kind: "action",
      hint: "⌘[",
      glyph: { path: "M0 0" },
    } as const;
    const reload = {
      id: "reload",
      label: "Reload",
      kind: "action",
      glyph: { path: "M1 1" },
    } as const;
    inHandNow({ tools: [{ ...back, enabled: false }, reload], active: "", readout: "A page" });
    expect(tool("back").getAttribute("aria-disabled")).toBe("true");
    expect(tool("back").hasAttribute("data-disabled")).toBe(true);
    // it keeps its look (an action's cell), never the faint slot's
    expect(tool("back").dataset.look).toBe("action");
    expect(tool("reload").hasAttribute("aria-disabled")).toBe(false);
    expect(tool("reload").hasAttribute("data-disabled")).toBe(false);
    act(() => tool("back").click());
    act(() => tool("back").focus());
    key("Enter");
    expect(use).not.toHaveBeenCalled();
    act(() => tool("reload").click());
    expect(use).toHaveBeenLastCalledWith("reload");
    // the page went somewhere: ‹ is live — and loading, ↻ reads Stop
    act(() =>
      selection.publish({
        held: held({
          tools: [back, { ...reload, label: "Stop", glyph: { path: "M2 2" } }],
          active: "",
          readout: "A page",
        }),
      }),
    );
    expect(tool("back").hasAttribute("aria-disabled")).toBe(false);
    expect(tool("back").hasAttribute("data-disabled")).toBe(false);
    expect(tool("reload").getAttribute("aria-label")).toBe("Stop");
    act(() => tool("back").click());
    expect(use).toHaveBeenLastCalledWith("back");
    expect(use).toHaveBeenCalledTimes(2);
  });

  it("is a toolbar named “Tools in hand” with one tab stop: ← → between its tools and Done, the word no stop; Esc back to the desk", () => {
    vi.useFakeTimers();
    mount();
    inHandNow();
    expect([...handRow().querySelectorAll('[tabindex="0"]')]).toHaveLength(1);
    act(() => tool("undo").focus());
    key("ArrowRight");
    expect(document.activeElement?.getAttribute("data-act")).toBe("done");
    key("ArrowRight");
    expect(document.activeElement?.getAttribute("data-act")).toBe("copy");
    key("ArrowLeft");
    key("ArrowLeft");
    expect(document.activeElement).toBe(tool("undo"));
    key("Escape");
    expect(handRow().contains(document.activeElement)).toBe(false);
    expect(keymapHeard).toEqual([]);
  });

  it("stays through a stroke or a line written in hand; folds the menu as it goes into the hand", () => {
    vi.useFakeTimers();
    mount();
    act(() => cell("more").click());
    expect(surfaceNow).toBe("selection");
    act(() => selection.publish({ held: held() }));
    expect(surfaceNow).toBeNull();
    act(() => vi.advanceTimersByTime(660));
    act(() => selection.publish({ held: held(), gesturing: true, editing: true }));
    act(() => vi.advanceTimersByTime(300));
    expect(bar().dataset.shown).toBe("true");
  });

  it("hides while the object flies home, and is back over it 200 ms after it lands — the bar over the selection again", () => {
    vi.useFakeTimers();
    mount();
    inHandNow();
    act(() => selection.publish({ held: held({ landing: true }), gesturing: false }));
    expect(bar().dataset.shown).toBe("false");
    expect(bar().dataset.role).toBe("selection");
    expect(bar().style.transition).toBe(
      "opacity 90ms ease-out, visibility 0s linear 90ms, transform 560ms var(--vf-ease-island)",
    );
    act(() => vi.advanceTimersByTime(700)); // the flight home
    expect(bar().dataset.face).toBe("selection");
    act(() => selection.publish({ held: undefined }));
    expect(bar().style.transform).toBe("translate(500.0px, 250.0px) translateX(-50%)");
    act(() => vi.advanceTimersByTime(199));
    expect(bar().dataset.shown).toBe("false");
    act(() => vi.advanceTimersByTime(1));
    expect(bar().dataset.shown).toBe("true");
    expect(cellActs()).toEqual(["copy", "|", "duplicate", "more", "|", "delete"]);
    expect(bar().querySelector('[data-face-row="hand"]')).toBeNull();
  });

  it("unseen as the hand comes (nothing was selected): stands under the head at once and fades in — no travel", () => {
    vi.useFakeTimers();
    act(() => selection.publish({ count: 0, box: null }));
    mount();
    expect(bar().dataset.shown).toBe("false");
    act(() => selection.publish({ count: 1, box: BOX, held: held() }));
    expect(bar().dataset.face).toBe("hand");
    expect(bar().dataset.shown).toBe("true");
    expect(bar().style.transform).toBe("translate(590.0px, 64.0px) translateX(-50%)");
    expect(bar().style.transition).toBe("opacity 180ms ease-out");
  });

  it("the word changing is a render and one placement for its publish — never a render per frame (placements ≤ publishes)", () => {
    vi.useFakeTimers();
    mount();
    inHandNow();
    const before = readBarStats();
    for (let i = 2; i <= 11; i += 1)
      act(() => selection.publish({ held: held({ readout: `Page ${i}` }) }));
    const mid = readBarStats();
    expect(mid.publishes - before.publishes).toBe(10);
    expect(mid.renders - before.renders).toBe(10);
    expect(mid.placements - before.placements).toBe(10);
    expect(handRow().querySelector("[data-readout]")?.textContent).toBe("Page 11");
    // the same hand published again (a frame drawn while held): placed, never re-rendered
    for (let i = 0; i < 5; i += 1)
      act(() => selection.publish({ held: held({ readout: "Page 11" }) }));
    const after = readBarStats();
    expect(after.renders).toBe(mid.renders);
    expect(after.placements).toBeLessThanOrEqual(after.publishes);
    expect(bar().style.transform).toBe("translate(590.0px, 64.0px) translateX(-50%)");
  });

  it("REDUCED MOTION: no travel — out over 60 ms where it stood, then the tools in hand under the head, in over 60 ms (M6, R8)", () => {
    vi.useFakeTimers();
    const matchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      ...matchMedia.call(window, query),
      matches: query.includes("prefers-reduced-motion"),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as typeof window.matchMedia;
    try {
      mount();
      const stood = bar().style.transform;
      act(() => selection.publish({ held: held() }));
      expect(bar().dataset.shown).toBe("false");
      expect(bar().style.transition).toBe("opacity 60ms ease-out, visibility 0s linear 60ms");
      expect(bar().style.transition).not.toContain("transform");
      expect(bar().style.transform).toBe(stood); // not one frame of travel
      expect(bar().dataset.face).toBe("selection");
      act(() => vi.advanceTimersByTime(60));
      expect(bar().dataset.face).toBe("hand");
      expect(bar().style.transform).toBe("translate(590.0px, 64.0px) translateX(-50%)");
      expect(bar().dataset.shown).toBe("true");
      expect(bar().style.transition).toBe("opacity 60ms ease-out");
      act(() => vi.advanceTimersByTime(60));
      expect(bar().style.transition).toBe("opacity 90ms ease-out");
      expect(bar().dataset.motion).toBe("fade"); // and the dots do not pop (selection-bar.css)
    } finally {
      window.matchMedia = matchMedia;
    }
  });
});

// ── HN-D3 — COPY's THREE DOORS (DESIGN.md §8 "Make a card"; R25; plan addendum (50)) ─────────────────────────────
// The bar's pill, the pill in hand and ⌘C over the desk each run ONE act (More's own row for it retired with OM-D5): the selection — or the
// object in hand — dealt into the window's hand as ONE card. Nothing waits on the line, so the bar never steps aside
// for it; in hand the tools stay under the head and the object stays in hand.
describe("Make a card — three doors deal ONE card (HN-D3)", () => {
  const WRITING = "Ship the desk by Friday. Then the covers.";
  beforeEach(() => {
    // the note holds a line of writing: its copy is a text card, dealt at once (a picture needs the desk's GPU)
    const doc = ce.docs.current()?.store;
    if (doc === undefined) throw new Error("no document");
    setWidgetProps(doc, ce.world, note, { text: WRITING });
    ce.world.sync();
  });
  afterEach(() => {
    for (const card of cardsStore.snapshot().cards) cardsStore.remove(card.id);
  });

  /** The act's tail is over: the selection observed standing as at the press. */
  const settled = async (): Promise<void> => {
    await vi.waitFor(() => expect(lastCopy()?.kept).not.toBeNull(), { timeout: 2_000 });
  };

  /** The card is dealt once the clipboard took the words — a copy the clipboard refuses deals nothing (HN-5, DESIGN.md
   * §8 "Make a card") — so a press is followed by the clipboard's turn before the hand holds ONE card. */
  const dealt = async (): Promise<void> => {
    await act(async () => {
      await vi.waitFor(() => expect(cardsStore.snapshot().cards).toHaveLength(1), {
        timeout: 2_000,
      });
    });
  };

  it("the BAR's pill — Make a card, the paper card, its key said — deals the selection as ONE card, and the bar stays", async () => {
    mount();
    const pill = cell("copy");
    expect(pill.textContent).toBe("Make a card");
    // CS-D12 E (§13): it wears the paper card — and no clipboard — in the stock of the card it makes: a note's yellow
    // (JC-D6 (a); CF, 2026-12-16)
    expect(pill.querySelector(".vf-paper-card")).not.toBeNull();
    expect(pill.querySelector(".vf-paper-card")?.getAttribute("data-stock")).toBe("note");
    expect(pill.querySelector(".vf-paper-card svg")).not.toBeNull();
    expect(pill.querySelector('[data-glyph="clipboard"]')).toBeNull();
    expect(pill.getAttribute("title")).toBe("Make a card  ⌘C");
    expect(pill.querySelector("[data-glyph]")?.getAttribute("data-glyph")).toBe("type-ref");
    act(() => pill.click());
    await dealt();
    const cards = cardsStore.snapshot().cards;
    expect(cards[0]).toMatchObject({
      faces: [{ type: "text" }],
      title: "Ship the desk by Friday.",
      origin: { view: "canvas", how: "copy" },
    });
    expect(lastCopy()?.from).toBe("bar");
    // nothing waits on the line: the bar never steps aside for a copy
    expect(bar().getAttribute("data-shown")).toBe("true");
    await settled();
    expect(bar().getAttribute("data-shown")).toBe("true");
  });

  it("⌘C over the desk is Copy — never from a field or a kind holding the keyboard, nor with nothing selected, nor under a cover", async () => {
    mount();
    const chord = (target: EventTarget, init: KeyboardEventInit = { metaKey: true }) => {
      const event = new KeyboardEvent("keydown", {
        key: "c",
        bubbles: true,
        cancelable: true,
        ...init,
      });
      act(() => {
        target.dispatchEvent(event);
      });
      return event;
    };
    expect(chord(document.body).defaultPrevented).toBe(true);
    expect(lastCopy()?.from).toBe("key");
    await dealt();
    expect(keymapHeard).not.toContain("c");
    await settled();
    const seq = lastCopy()?.seq;
    // a field keeps its own copy
    const field = document.createElement("input");
    document.body.append(field);
    expect(chord(field).defaultPrevented).toBe(false);
    field.remove();
    // so does a kind that holds the keyboard — the desk's editor while a note is written, a page in hand
    const claim = document.createElement("div");
    claim.setAttribute("data-canvas-keyboard", "");
    document.body.append(claim);
    expect(chord(claim).defaultPrevented).toBe(false);
    claim.remove();
    // Ctrl+C on the Mac is a shell's interrupt, never Copy
    expect(chord(document.body, { ctrlKey: true }).defaultPrevented).toBe(false);
    // BP mend 4 (2026-11-29; Q7): nor while the badge's list is open, wherever the focus is
    act(() => {
      profileMenu().open({
        key: "pane-1",
        badge: { x0: 0, y0: 0, x1: 10, y1: 10 },
        view: { width: 1280, height: 800 },
        door: { list: () => [], own: () => undefined } as never,
      });
    });
    try {
      expect(chord(document.body).defaultPrevented).toBe(false);
    } finally {
      act(() => profileMenu().close());
    }
    // nothing selected: nothing to copy
    act(() => {
      ce.ops.clearSelection();
      selection.publish({ count: 0, box: null });
    });
    expect(chord(document.body).defaultPrevented).toBe(false);
    // under a cover (the bar hidden), a selection all the same
    act(() => {
      ce.ops.setSelection([note]);
      selection.publish({ count: 1, box: BOX });
    });
    mount(true);
    expect(chord(document.body).defaultPrevented).toBe(false);
    expect(lastCopy()?.seq).toBe(seq);
    expect(cardsStore.snapshot().cards).toHaveLength(1);
  });

  it("IN HAND: the pill in hand copies the object as DRAWN — it stays in hand, the tools stay under the head", async () => {
    vi.useFakeTimers();
    mount();
    const whiteboard = deskObjects(ce, "desk.board")[0]?.entity as Entity;
    ce.ops.setSelection([whiteboard]);
    ce.ops.open(whiteboard);
    ce.stack.heldPose.current = {
      frame: () => ({ cx: 590, cy: 382, hx: 120, hy: 160, s: 2, settled: true }),
    } as never;
    act(() =>
      selection.publish({
        held: { tools: [], active: "", landing: false, settled: true, travelMs: 560 },
      }),
    );
    act(() => vi.advanceTimersByTime(660));
    const pill = bar().querySelector<HTMLElement>('[data-face-row="hand"] [data-act="copy"]');
    expect(pill?.getAttribute("title")).toBe("Make a card  ⌘C");
    const putDown = vi.spyOn(ce.ops, "putDown");
    act(() => pill?.click());
    expect(lastCopy()).toMatchObject({
      from: "hand",
      fromBox: { left: 470, top: 222, width: 240, height: 320 },
      marks: false,
    });
    expect(lastCopy()?.objects.map((o) => o.type)).toEqual(["desk.board"]);
    // the object stays in hand; the tools are not stepped aside
    expect(putDown).not.toHaveBeenCalled();
    expect(bar().getAttribute("data-role")).toBe("hand");
    expect(bar().getAttribute("data-shown")).toBe("true");
    vi.useRealTimers();
    await settled();
    // this harness's desk draws nothing (its capture door answers none): no picture, no card — and the line is told
    expect(lastCopy()?.refused).toBe("No card made — the desk could not draw it");
    expect(cardsStore.snapshot().cards).toEqual([]);
  });
});

// ── ITEM 550 — OVER AN OBJECT AT WORK (DESIGN.md §8 "The selection bar", Place; §6 "At work on the mat") ─────────
// While a selected object is at work the foot clears its marks. The clearance turning on over the same selection
// TRAVELS the bar out with the stroke's draw-on, 780 ms on the island curve; turning off, back with its retract, 460 ms
// on the retract curve — one transform transition, taken off one beat past its end. The store's change places it while
// the desk sleeps; a new selection, and reduced motion, place it at once.
describe("over an object at work (item 550)", () => {
  /** This mount names its board, so the window's at-work store reaches the bar. */
  const nameTheBoard = (): void => {
    const desk = currentDesk();
    if (desk === null) throw new Error("no desk");
    unpublish();
    unpublish = publishDesk({ ...desk, docId: "doc-1" });
  };
  /** The store's rows for the selected note: one agent on it, at `state`. */
  const noteAtWork = (state: "open" | "released", since = 1): void => {
    const key = ce.docs.current()?.store.keyOf(note) as string;
    const agents = [{ run: "r1", handle: "r1 in vibe-field", agent: "agent", state, since }];
    atWorkStore.publish("doc-1", {
      objects: [
        {
          ref: "vf:obj/note0000",
          docId: "doc-1",
          key,
          agents: agents as ObjectsPresenceSnapshot["objects"][number]["agents"],
        },
      ],
    });
  };
  /** The bar over the note's brackets, its foot `above` over them (happy-dom lays out no width: its centre). */
  const standing = (above: number): string =>
    `translate(500.0px, ${(300 - above - 40).toFixed(1)}px) translateX(-50%)`;

  afterEach(() => atWorkStore.clear());

  it("travels its foot clear of the marks as an agent opens the selection — 780 ms on the island curve — and back on the retract, 460 ms, as it lets go", () => {
    vi.useFakeTimers();
    nameTheBoard();
    mount();
    expect(bar().style.transform).toBe(standing(10));
    expect(bar().style.transition).toBe("opacity 180ms ease-out");
    // an agent opens the note while the desk sleeps: the store places the bar (31.171 + 9) off the note, so 34.171
    // above the brackets' 6
    act(() => noteAtWork("open"));
    expect(bar().style.transform).toBe(standing(40.171 - 6));
    expect(bar().style.transition).toBe(
      "opacity 180ms ease-out, transform 780ms var(--vf-ease-island)",
    );
    // declared one beat past the draw-on, then off: a moving selection places at once again
    act(() => vi.advanceTimersByTime(780 + 99));
    expect(bar().style.transition).toContain("transform 780ms");
    act(() => vi.advanceTimersByTime(1));
    expect(bar().style.transition).toBe("opacity 180ms ease-out");
    // the agent works on: the store moves, the clearance does not, and nothing is placed for it
    const placements = readBarStats().placements;
    act(() => noteAtWork("open", 2));
    expect(readBarStats().placements).toBe(placements);
    // the agent lets it go: back with the retract
    act(() => noteAtWork("released", 3));
    expect(bar().style.transform).toBe(standing(10));
    expect(bar().style.transition).toBe(
      "opacity 180ms ease-out, transform 460ms cubic-bezier(0.4, 0, 1, 1)",
    );
    act(() => vi.advanceTimersByTime(460 + 100));
    expect(bar().style.transition).toBe("opacity 180ms ease-out");
  });

  it("stands at once over a new selection: a clearance that changes with the selection never travels", () => {
    vi.useFakeTimers();
    nameTheBoard();
    mount();
    act(() => noteAtWork("open"));
    act(() => vi.advanceTimersByTime(780 + 100));
    expect(bar().style.transform).toBe(standing(40.171 - 6));
    // the comment pad, which no agent has open, selected in the note's place
    act(() => {
      ce.ops.setSelection([pad]);
      selection.publish({ box: { ...BOX } });
    });
    expect(bar().style.transform).toBe(standing(10));
    expect(bar().style.transition).not.toContain("transform");
  });

  it("REDUCED MOTION: the foot stands clear at once, and comes back at once (M6)", () => {
    vi.useFakeTimers();
    const matchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      ...matchMedia.call(window, query),
      matches: query.includes("prefers-reduced-motion"),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as typeof window.matchMedia;
    try {
      nameTheBoard();
      mount();
      act(() => noteAtWork("open"));
      expect(bar().style.transform).toBe(standing(40.171 - 6));
      expect(bar().style.transition).toBe("opacity 90ms ease-out");
      act(() => noteAtWork("released", 2));
      expect(bar().style.transform).toBe(standing(10));
      expect(bar().style.transition).toBe("opacity 90ms ease-out");
    } finally {
      window.matchMedia = matchMedia;
    }
  });
});
