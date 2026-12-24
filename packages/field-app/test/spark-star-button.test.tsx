// @vitest-environment happy-dom
/**
 * SA-2 (2026-12-24) — THE STAR THAT TAKES A PRESS (frame/SparkStarButton.tsx, spark-star.css; DESIGN.md §2.10, §6, §7):
 * one button for every star that opens its spark's chat. Its name says whose chat and the spark's status; a click,
 * Return and Space each open it once, a double click and a held key no more than once; a pointer's press takes no
 * focus; and no key pressed on it is the desk's, whose keymap listens on the window and whose Make a card hears ⌘C
 * before any button does.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Entity } from "@vibecook/ice";
import { attachPointerAdapter, attachWidgetFocus } from "@vibecook/ice/dom";
import { attachKeymap } from "@vibecook/ice/react";
import { SparkFaceRenderer } from "@vibefield/design-kit/spark-face";
import type { ImportSign } from "@vibefield/rosetta-room";
import { act, createRef, type ReactElement, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type SparkStageClient,
  SparkStageClientProvider,
} from "../../design-kit/src/spark-face/gpu/stage-client";
import { SelectionBar } from "../src/field/desk/bar/SelectionBar";
import { publishDesk } from "../src/field/desk/desk-door";
import { DESK_KEYMAP } from "../src/field/desk/desk-keys";
import { HistoryImportSignView } from "../src/frame/HistoryImportSign";
import { SparkStarButton, type SparkStarButtonProps } from "../src/frame/SparkStarButton";
import { desktop, iceMakes, keysOf, microtasks, PANE } from "./desk-homes-fixture";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const VELA = "sp-vela0001";
const opened = vi.fn<(spark: string, from: Element) => void>();

let root: Root | null = null;
const offs: (() => void)[] = [];
afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  for (const off of offs.splice(0)) off();
  document.body.replaceChildren();
  opened.mockReset();
});

/** Vela's star, running, 30 across, `over` the rest; `around` is what stands around it. */
async function draw(
  over: Partial<SparkStarButtonProps> = {},
  around: (star: ReactElement) => ReactElement = (star) => star,
): Promise<HTMLButtonElement> {
  if (root === null) {
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  }
  const star = (
    <SparkStarButton
      spark={VELA}
      name="Vela"
      seed={7}
      status="running"
      size={30}
      onOpen={opened}
      {...over}
    />
  );
  await act(async () =>
    root?.render(<SparkFaceRenderer renderer="flat">{around(star)}</SparkFaceRenderer>),
  );
  const button = document.querySelector<HTMLButtonElement>("button.vf-spark-star");
  if (button === null) throw new Error("no star was drawn");
  return button;
}

/** `key` pressed on `on` with the keyboard on it, repeated `held` times, then let go; with what a browser does of its
 * own for a button: a click at each Return nobody prevented, and one as a Space is let go, where nobody prevented its
 * press or its release. */
function press(on: HTMLElement, key: string, held = 0): void {
  on.focus();
  const unprevented = (type: "keydown" | "keyup", repeat = false): boolean =>
    on.dispatchEvent(new KeyboardEvent(type, { key, repeat, bubbles: true, cancelable: true }));
  const armed = unprevented("keydown");
  if (armed && key === "Enter") on.click();
  for (let at = 0; at < held; at += 1) {
    if (unprevented("keydown", true) && key === "Enter") on.click();
  }
  if (unprevented("keyup") && armed && key === " ") on.click();
}

/** A pointer's press on `on`, with what a browser does of its own for a button: the mouse going down gives it the focus,
 * where nobody prevented that. */
function point(on: HTMLElement): void {
  const event = { bubbles: true, cancelable: true };
  on.dispatchEvent(new PointerEvent("pointerdown", event));
  if (on.dispatchEvent(new MouseEvent("mousedown", event))) on.focus();
  on.dispatchEvent(new MouseEvent("click", { ...event, detail: 1 }));
}

/** Whether a key typed on `on` is taken from it: the desk prevents every key it runs. */
function taken(on: HTMLElement, init: KeyboardEventInit): boolean {
  on.focus();
  return !on.dispatchEvent(
    new KeyboardEvent("keydown", { ...init, bubbles: true, cancelable: true }),
  );
}

describe("its name", () => {
  it("says whose chat it opens, then the spark's status in the status's own word", async () => {
    const star = await draw();
    expect(star.getAttribute("aria-label")).toBe("Vela's chat, Running");
    expect(star.title).toBe("Vela's chat");
    await draw({ status: "asking" });
    expect(star.getAttribute("aria-label")).toBe("Vela's chat, Asking you");
    // the star is for the eye: the name is the button's alone
    expect(star.querySelector(".vf-spark-face")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("says no status while none is known", async () => {
    const star = await draw({ status: null });
    expect(star.getAttribute("aria-label")).toBe("Vela's chat");
    expect(star.querySelector(".vf-spark-face")).not.toBeNull();
  });

  it("ends with what Chat's list keeps of it after the status, which no star draws", async () => {
    const star = await draw({ status: "ready", lasting: "unread" });
    expect(star.getAttribute("aria-label")).toBe("Vela's chat, Ready, unread");
    expect(star.textContent).toBe("");
    expect(star.title).toBe("Vela's chat");
    await draw({ status: "ready", lasting: null });
    expect(star.getAttribute("aria-label")).toBe("Vela's chat, Ready");
  });

  it("stays whole where the title is left out, a label of the caller's own standing by the star", async () => {
    const star = await draw({ titled: false });
    expect(star.hasAttribute("title")).toBe(false);
    expect(star.getAttribute("aria-label")).toBe("Vela's chat, Running");
  });

  it("is the words beside the star where there are some, so what is seen is what is said", async () => {
    const star = await draw({ children: "Vela needs you" });
    expect(star.textContent).toBe("Vela needs you");
    expect(star.hasAttribute("aria-label")).toBe(false);
    expect(star.title).toBe("Vela's chat");
    // words that are not there leave no star without a name
    for (const none of [false, ""]) {
      await draw({ children: none });
      expect(star.getAttribute("aria-label")).toBe("Vela's chat, Running");
    }
  });
});

describe("a press", () => {
  const click = (on: HTMLElement, detail: number): void => {
    act(() => {
      on.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail }));
    });
  };

  it("hands the spark and the button pressed, once a click, wherever in it the pointer was", async () => {
    const star = await draw({ children: <b>Vela needs you</b> });
    click(star.querySelector("b") as HTMLElement, 1);
    expect(opened.mock.calls).toEqual([[VELA, star]]);
    // a screen reader's press is a click that counts none
    click(star, 0);
    expect(opened).toHaveBeenCalledTimes(2);
  });

  it("is one press for a double click, whose second would fold the chat the first opened", async () => {
    const star = await draw();
    for (const count of [1, 2, 3]) click(star, count);
    expect(opened).toHaveBeenCalledTimes(1);
  });

  const KEYS = [
    ["Return", "Enter"],
    ["Space", " "],
  ];

  it.each(KEYS)("is one press for %s, however long it is held", async (_name, key) => {
    const star = await draw();
    press(star, key);
    expect(opened.mock.calls).toEqual([[VELA, star]]);
    press(star, key, 5);
    expect(opened).toHaveBeenCalledTimes(2);
  });

  it.each(KEYS)(
    "ends at the first of %s: what is held of it goes to nobody, the chat having the keyboard by then",
    async (_name, key) => {
      const message = document.createElement("textarea");
      document.body.append(message);
      const heard = vi.fn();
      message.addEventListener("keydown", heard);
      const star = await draw({ onOpen: () => message.focus() });
      /** as a browser sends one, to what has the keyboard then; whether it is typed there */
      const down = (repeat: boolean, pressed = key): boolean | undefined =>
        document.activeElement?.dispatchEvent(
          new KeyboardEvent("keydown", { key: pressed, repeat, bubbles: true, cancelable: true }),
        );
      star.focus();
      down(false);
      expect(document.activeElement).toBe(message);
      expect([down(true), down(true)]).toEqual([false, false]);
      expect(heard).not.toHaveBeenCalled();
      // another key is the message's, and ends nothing: a Mac goes on with the one held as ⇧ is pressed
      expect([down(false, "Shift"), down(true)]).toEqual([true, false]);
      // pressed anew it is the message's too, and so is what is held of it
      expect([down(false), down(true)]).toEqual([true, true]);
      expect(heard).toHaveBeenCalledTimes(3);
    },
  );

  it.each(KEYS)(
    "is none for %s pressed elsewhere and still held as the keyboard comes to it",
    async (_name, key) => {
      const star = await draw();
      // the chat's Minimize gives the keyboard back to the star it opened from
      const minimize = document.createElement("button");
      minimize.addEventListener("keydown", () => star.focus());
      document.body.append(minimize);
      taken(minimize, { key });
      expect(document.activeElement).toBe(star);
      taken(star, { key, repeat: true });
      expect(opened).not.toHaveBeenCalled();
    },
  );

  it("takes no other key for one", async () => {
    const star = await draw();
    for (const key of ["Escape", "Tab", "ArrowRight", "b", "Backspace"]) press(star, key);
    expect(opened).not.toHaveBeenCalled();
  });
});

/** History's import once it is done: one of the frame's own surfaces, whose panel Escape closes. */
const IMPORTED: ImportSign = {
  tone: "rest",
  step: 4,
  fraction: 1,
  eyebrow: "History",
  title: "Up to date",
  count: null,
  detail: "",
  horizon: null,
  attention: null,
  label: "History, up to date",
  steps: [],
  agents: [],
  space: null,
  footer: "",
  elapsed: null,
};

describe("a key pressed on it, with the desk listening on the window behind it", () => {
  /** The desk's own listeners: ICE's keymap over a real board with a pane selected, bound as the desk binds it; ICE's
   * pointer adapter, whose Space is the hand that pans; and ICE's focus, which gives the keyboard to what claims it as a
   * pointer presses it. The star at work stands inside the desk, so the whole page is the desk here. `other` is any
   * other button of the frame's. */
  function overTheDesk() {
    const desk = desktop("a");
    offs.push(() => desk.dispose());
    iceMakes(desk, PANE);
    desk.ce.step(16);
    const [pane] = keysOf(desk, PANE);
    if (pane === undefined) throw new Error("the board is not laid");
    desk.ce.ops.setSelection([desk.entity(pane) as Entity]);
    offs.push(attachKeymap(desk.ce, window, DESK_KEYMAP));
    const mods: { readonly shift: boolean; readonly space: boolean }[] = [];
    offs.push(
      attachPointerAdapter(
        { container: document.createElement("div") } as never,
        { enqueue: (ev: { mods: (typeof mods)[number] }) => mods.push(ev.mods) } as never,
      ),
    );
    const focus = attachWidgetFocus({ container: document.body } as never);
    offs.push(() => focus.detach());
    const other = document.createElement("button");
    document.body.append(other);
    const panes = async (): Promise<number> => {
      await microtasks();
      return keysOf(desk, PANE).length;
    };
    return { desk, panes, mods, other };
  }

  it("deletes nothing there: its ⌫ is not the desk's, as any other button's is", async () => {
    const { panes, other } = overTheDesk();
    press(await draw(), "Backspace");
    expect(await panes()).toBe(1);
    press(other, "Backspace");
    expect(await panes()).toBe(0);
  });

  it("presses it by Space, which presses no other button in the window: ICE takes it for the desk's hand", async () => {
    const { mods, other } = overTheDesk();
    const star = await draw();
    const clicked = vi.fn();
    other.addEventListener("click", clicked);
    press(other, " ");
    expect(clicked).not.toHaveBeenCalled();
    expect(mods.map(({ space }) => space)).toEqual([true, false]);
    press(star, " ");
    expect(opened).toHaveBeenCalledTimes(1);
    expect(mods).toHaveLength(2);
  });

  it("goes where it went before once a pointer has pressed the star: such a press takes no focus", async () => {
    const { panes, mods } = overTheDesk();
    const star = await draw();
    // the keyboard has been on it, and gone
    star.focus();
    star.blur();
    point(star);
    expect(opened).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(document.body);
    // so the keys are the desk's: Space pans, ⌫ deletes, and neither is the star's
    press(document.body, " ");
    expect(mods.map(({ space }) => space)).toEqual([true, false]);
    press(document.body, "Backspace");
    expect(await panes()).toBe(0);
    expect(opened).toHaveBeenCalledTimes(1);
  });

  it("makes no card there: its ⌘C is left alone, which the desk takes from any other button before it is heard", async () => {
    const { desk, other } = overTheDesk();
    const anchor = { box: null, count: 1, rulers: null, view: { width: 1180, height: 780 } };
    const selection = { anchor: () => anchor, subscribe: () => () => undefined };
    offs.push(
      publishDesk({
        engine: desk.ce,
        handle: { selection, status: () => ({ state: "ready" }) } as never,
        generation: 1,
        mount: 0,
        theme: "light",
      }),
    );
    const star = await draw({}, (it) => (
      <>
        {it}
        <SelectionBar surface={null} onSurfaceChange={() => undefined} hidden={false} keys="mac" />
      </>
    ));
    expect(taken(star, { key: "c", metaKey: true })).toBe(false);
    expect(taken(other, { key: "c", metaKey: true })).toBe(true);
  });

  it("closes what the frame has open, for Escape, and is not the desk's then either", async () => {
    const { other } = overTheDesk();
    const star = await draw({}, (it) => (
      <>
        {it}
        <HistoryImportSignView sign={IMPORTED} initiallyOpen />
      </>
    ));
    const panel = (): Element | null => document.querySelector(".vf-history-sign-panel");
    expect(panel()).not.toBeNull();
    act(() => {
      expect(taken(star, { key: "Escape" })).toBe(false);
    });
    expect(panel()).toBeNull();
    expect(taken(other, { key: "Escape" })).toBe(true);
  });

  it("is the desk's to hear let go: it reads its modifiers from both, and one missed would stay held", async () => {
    const { mods, other } = overTheDesk();
    const star = await draw();
    const shift = (on: HTMLElement, type: "keydown" | "keyup"): boolean =>
      on.dispatchEvent(
        new KeyboardEvent(type, { key: "Shift", shiftKey: type === "keydown", bubbles: true }),
      );
    shift(other, "keydown");
    shift(star, "keyup");
    expect(mods.map((held) => held.shift)).toEqual([true, false]);
  });

  it("is heard by what stands around it, as a row's arrows are, and on the window for Escape alone", async () => {
    const row = vi.fn<(event: ReactKeyboardEvent) => void>();
    const heard = vi.fn<(event: KeyboardEvent) => void>();
    window.addEventListener("keydown", heard);
    offs.push(() => window.removeEventListener("keydown", heard));
    const star = await draw({}, (it) => (
      <div role="toolbar" onKeyDown={row}>
        {it}
      </div>
    ));
    const keys = ["ArrowRight", "Tab", "b", "!", "Enter", " ", "Escape"];
    for (const key of keys) press(star, key);
    expect(row.mock.calls.map(([event]) => event.key)).toEqual(keys);
    expect(heard.mock.calls.map(([event]) => event.key)).toEqual(["Escape"]);
  });
});

describe("its star", () => {
  /** What the window's stage is asked to draw of it, still and moving. */
  function onStage() {
    const stills: unknown[] = [];
    const moving: unknown[] = [];
    const ready = { phase: "ready", generation: 0 } as const;
    const stage: SparkStageClient = {
      state: () => ready,
      subscribe: () => () => undefined,
      mountFace: (_canvas, face) => {
        moving.push(face);
        return null;
      },
      still: async (face) => {
        stills.push(face);
        return null;
      },
      picture: async () => null,
      kept: () => undefined,
    };
    const on = (star: ReactElement): ReactElement => (
      <SparkFaceRenderer renderer="auto">
        <SparkStageClientProvider value={stage}>{star}</SparkStageClientProvider>
      </SparkFaceRenderer>
    );
    return { stills, moving, on };
  }

  it("wears its spark's status, and the still of one that is ready while none is known", async () => {
    const { stills, on } = onStage();
    await draw({ status: "asking" }, on);
    await draw({ status: null }, on);
    expect(stills).toMatchObject([{ status: "asking" }, { status: "ready" }]);
  });

  it("is drawn as its place says: the desk's a free still with its props, a row's on its disc and moving", async () => {
    const { stills, moving, on } = onStage();
    await draw({ size: 34, framed: false, props: true }, on);
    expect(stills).toMatchObject([
      { seed: 7, status: "running", size: 34, framed: false, props: true },
    ]);
    expect(moving).toEqual([]);
    await draw({ live: true }, on);
    expect(moving).toMatchObject([{ seed: 7, status: "running", size: 30, framed: true }]);
  });
});

it("takes what else a place gives its button: the row's stop of Tab, a pane's press, its focus, a class", async () => {
  const pressed = vi.fn();
  const focused = vi.fn();
  const left = vi.fn();
  const held = createRef<HTMLButtonElement>();
  const star = await draw({
    ref: held,
    className: "vf-pane-spark",
    tabIndex: -1,
    "aria-expanded": true,
    "aria-keyshortcuts": "Meta+5",
    onPointerDown: pressed,
    onFocus: focused,
    onBlur: left,
  });
  // the chat that opened from it gives the focus back to it
  expect(held.current).toBe(star);
  expect(star.className).toBe("vf-spark-star vf-pane-spark");
  expect(star.type).toBe("button");
  expect(star.tabIndex).toBe(-1);
  expect(star.getAttribute("aria-expanded")).toBe("true");
  expect(star.getAttribute("aria-keyshortcuts")).toBe("Meta+5");
  act(() => {
    star.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  });
  expect(pressed).toHaveBeenCalledTimes(1);
  star.focus();
  star.blur();
  expect(focused).toHaveBeenCalledTimes(1);
  expect(left).toHaveBeenCalledTimes(1);
});

describe("its look (DESIGN.md §6, §7)", () => {
  const css = readFileSync(join(process.cwd(), "src/frame/spark-star.css"), "utf8").replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );
  const [moving = "", reduced = ""] = css.split("@media (prefers-reduced-motion: reduce)");
  const rule = (sheet: string, selector: string): string =>
    [...sheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter((found) => (found[1] ?? "").trim() === selector)
      .map((found) => found[2] ?? "")
      .join("\n");
  const FACE = ".vf-spark-star-face";
  const POINTED = ".vf-spark-star:hover > .vf-spark-star-face";

  it("lifts its star by 1.14 in 180ms on the lift curve, by as much as a place says, and by nothing under reduced motion", () => {
    expect(rule(moving, FACE)).toContain("transition: scale 180ms var(--vf-ease-lift);");
    expect(rule(moving, POINTED)).toContain("scale: var(--vf-spark-star-lift, 1.14);");
    expect(rule(reduced, FACE)).toContain("transition: none;");
    expect(rule(reduced, POINTED)).toContain("scale: none;");
  });

  it("wears the product's focus ring", () => {
    const ring = rule(moving, ".vf-spark-star:focus-visible");
    expect(ring).toContain("outline: 2px solid var(--vf-select);");
    expect(ring).toContain("outline-offset: 2px;");
  });

  it("takes the pointer itself, in a round: the star in it takes none, so its square box gives the corners away", async () => {
    const star = await draw();
    expect(rule(moving, ".vf-spark-star")).toContain("pointer-events: auto;");
    expect(rule(moving, ".vf-spark-star")).toContain("border-radius: 999px;");
    expect(rule(moving, FACE)).toContain("pointer-events: none;");
    expect(star.querySelector(".vf-spark-face")?.matches(FACE)).toBe(true);
  });
});
