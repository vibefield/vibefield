// @vitest-environment happy-dom
/**
 * SA-6 (2026-12-24) — THE SPARKS' ROW (frame/sparks/; DESIGN.md §8 "The sparks' row", §2.10, §9, §10): the pinned sparks
 * as stars at the head's right end, the same in all four views. Three parts are held here: the sums it is laid by
 * (`row-model.ts`), the shipping view on stars handed to it (`SparksRowView`), and its owner in the window
 * (`SparksAnywhere`) on the window's own feed, with the door every star calls, the pins' keys and the package circle
 * beside it, whose steps out of the terminals' title bar it shares. Which chat stands is small-chat-store.test's, the
 * chat hung from the row sparks-anywhere.test's, and the star as a button spark-star-button.test's.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CLAIM_OWNS_ESCAPE, KEYBOARD_CLAIM_ATTR } from "@vibecook/ice/dom";
import {
  type AgentFieldRow,
  type FrameView,
  SPARK_PINS_MAX,
  type SparkId,
  type SparkSummary,
} from "@vibefield/contracts";
import { SparkFaceRenderer } from "@vibefield/design-kit/spark-face";
import { MONITOR_VIEWS } from "@vibefield/puppeteer-views";
import { act, type CSSProperties, type ReactElement, useCallback, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type SparkStageClient,
  SparkStageClientProvider,
} from "../../design-kit/src/spark-face/gpu/stage-client";
import {
  refreshSparks,
  type SparksPort,
  startSparksFeed,
  useChooseRequest,
} from "../src/chat/sparks-feed";
import { publishGodviewDeck, resetGodviewDeckDoorForTest } from "../src/frame/deck-door";
import type { FrameSurface } from "../src/frame/frame-surface";
import { PackageCircle } from "../src/frame/PackageCircle";
import { openSparkChat, resetSparkChatDoorForTest } from "../src/frame/spark-chat-door";
import {
  PIN_DIGITS,
  pinForKey,
  pinKeyOf,
  sparksRowSaid,
  sparksRowSeats,
  sparksRowWidth,
} from "../src/frame/sparks/row-model";
import { SparksAnywhere, useFoldSurfaces } from "../src/frame/sparks/SparksAnywhere";
import {
  type SparksRowStar,
  SparksRowView,
  type SparksRowViewProps,
} from "../src/frame/sparks/SparksRowView";
import { foldSmallChat, resetSmallChatForTest, smallChatNow } from "../src/frame/sparks/small-chat";
import type { ViewKeys } from "../src/frame/views";
import { GodviewHeadView } from "../src/godview/GodviewHeadView";
import { GodviewStage } from "../src/godview/GodviewStage";
import { storiesShown } from "../src/godview/head-row";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// nothing stands in the glass that hangs from the row here
vi.mock("../src/chat/SmallChat", () => ({ SmallChat: () => null }));

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "src");

const idOf = (name: string): SparkId => `sp-${name.toLowerCase()}0001`;

let root: Root | null = null;
let stop: (() => void) | null = null;
const offs: (() => void)[] = [];

beforeEach(() => {
  resetGodviewDeckDoorForTest();
  resetSparkChatDoorForTest();
  resetSmallChatForTest();
});
afterEach(async () => {
  vi.useRealTimers();
  await act(async () => root?.unmount());
  root = null;
  stop?.();
  stop = null;
  for (const off of offs.splice(0)) off();
  document.body.replaceChildren();
  resetGodviewDeckDoorForTest();
});

/** The faces the window's stage is moving now, by their seeds. */
const moving = new Set<number>();
const READY = { phase: "ready", generation: 0 } as const;
const nothing = (): void => undefined;
const stage: SparkStageClient = {
  state: () => READY,
  subscribe: () => nothing,
  mountFace: (_canvas, { seed }) => {
    moving.add(seed);
    const leave = (): void => void moving.delete(seed);
    return { feel: nothing, ground: nothing, size: nothing, show: nothing, hide: nothing, leave };
  },
  still: async () => null,
  picture: async () => null,
  kept: () => undefined,
};

async function draw(it: ReactElement, renderer: "flat" | "auto" = "flat"): Promise<void> {
  if (root === null) {
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  }
  await act(async () =>
    root?.render(
      <SparkFaceRenderer renderer={renderer}>
        <SparkStageClientProvider value={stage}>{it}</SparkStageClientProvider>
      </SparkFaceRenderer>,
    ),
  );
}

const row = (): HTMLElement | null => document.querySelector(".vf-sparks-row");
const all = (): HTMLButtonElement[] => [
  ...document.querySelectorAll<HTMLButtonElement>(".vf-sparks-row > button"),
];
/** The star of the spark called `name`; one that is on its way out is still drawn. */
function starOf(name: string): HTMLButtonElement {
  const star = all().find((each) => each.getAttribute("aria-label")?.startsWith(`${name}'s chat`));
  if (star === undefined) throw new Error(`${name} has no star in the row`);
  return star;
}
const nameOf = (star: Element | null | undefined): string | undefined =>
  star?.getAttribute("aria-label")?.split("'")[0];
/** How far across a star is drawn. */
const acrossOf = (star: Element): string | undefined =>
  star.querySelector<HTMLElement>(".vf-spark-face")?.style.getPropertyValue("--vf-spark-face-size");
/** Who stands in the row as it is seen, left to right, each with how far its right edge is from the row's right end. */
const seen = (): [string | undefined, number][] =>
  all()
    .filter((star) => !star.hasAttribute("data-leaving"))
    .map((star): [string | undefined, number] => [
      nameOf(star),
      Number.parseFloat(star.style.right),
    ])
    .sort(([, a], [, b]) => b - a);

const click = (on: Element): void =>
  act(() => {
    on.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
  });
/** A key pressed on what has the keyboard, and whether something took it. */
function key(name: string, over: KeyboardEventInit = {}, on = document.activeElement): boolean {
  const event = new KeyboardEvent("keydown", {
    key: name,
    bubbles: true,
    cancelable: true,
    ...over,
  });
  act(() => {
    (on ?? document.body).dispatchEvent(event);
  });
  return event.defaultPrevented;
}
/** The pointer goes from one element to another; null, from or to outside the window. React reads entering and leaving
 * off these. */
const point = (from: Element | null, to: Element | null): void =>
  act(() => {
    const [on, type] = from === null ? [to, "pointerover"] : [from, "pointerout"];
    on?.dispatchEvent(
      new PointerEvent(type, { bubbles: true, relatedTarget: from === null ? null : to }),
    );
  });
const wait = (ms: number): void => act(() => void vi.advanceTimersByTime(ms));

describe("the sums it is laid by (row-model.ts)", () => {
  const stars = (count: number, size: number): number[] =>
    Array.from({ length: count }, () => size);

  it.each([
    [1, 40, 22],
    [3, 116, 78],
    [5, 192, 134],
    [6, 230, 162],
  ])("%i stars: %i wide in the head, %i in the terminals' title bar", (count, head, bar) => {
    expect(sparksRowWidth(stars(count, 30), "head")).toBe(head);
    expect(sparksRowWidth(stars(count, 22), "bar")).toBe(bar);
  });

  it("is no width with nothing in it, its ends included", () => {
    expect(sparksRowWidth([], "head")).toBe(0);
    expect(sparksRowWidth([], "bar")).toBe(0);
  });

  it("takes a wider thing among the stars by the same sum", () => {
    // five in all, one of them 150 across in the head and 128 in the bar
    expect(sparksRowWidth([150, ...stars(4, 30)], "head")).toBe(312);
    expect(sparksRowWidth([128, ...stars(4, 22)], "bar")).toBe(240);
    // the stars at its right stand where they stood, and those at its left are moved by what it is wider
    expect(sparksRowSeats([30, 30, 30], "head")).toEqual([81, 43, 5]);
    expect(sparksRowSeats([30, 150, 30], "head")).toEqual([201, 43, 5]);
  });

  it("seats each thing from the right end, so what joins at the left moves nobody", () => {
    expect(sparksRowSeats(stars(2, 30), "head")).toEqual([43, 5]);
    expect(sparksRowSeats(stars(3, 30), "head").slice(1)).toEqual([43, 5]);
    expect(sparksRowSeats(stars(3, 22), "bar")).toEqual([56, 28, 0]);
    // the first one's left edge is the row's own, less its end
    expect((sparksRowSeats(stars(5, 30), "head")[0] ?? 0) + 30 + 5).toBe(192);
  });
});

describe("what the head's centre gives up to it", () => {
  const stars = (count: number): number[] => Array.from({ length: count }, () => 30);
  const CIRCLES = MONITOR_VIEWS.length;
  /** Five stars, one of them inside something `across` px wide. */
  const five = (across: number): number[] => [across, ...stars(4)];

  it.each([920, 921, 1180, 1181, 1280, 1281])(
    "leaves Godview's circles standing, every one, in a window %i wide, whatever is in it",
    (across) => {
      const rows = [[], stars(1), stars(5), stars(6), five(150), five(150.5), five(242), [900]];
      for (const widths of rows) {
        const said = sparksRowSaid(widths, across);
        expect(Number.isInteger(said), `${widths}`).toBe(true);
        // the circles give up the wider end on both sides: Apps and search, or the row (godview-head.css)
        const room = across - 2 * Math.max(148 + 40 + 12, 16 + said + 8);
        expect(storiesShown(CIRCLES, room), `${widths}`).toBe(CIRCLES);
      }
    },
  );

  it("is all of the row's own width wherever the window has it, to the pixel, and a part of a pixel is a whole one", () => {
    expect(sparksRowSaid([], 920)).toBe(0);
    expect(sparksRowSaid(stars(6), 920)).toBe(230);
    expect(sparksRowSaid(five(149.5), 920)).toBe(312);
    expect(sparksRowSaid(five(150), 920)).toBe(312);
    // one more is not there in a window 920 wide, nor in one 921, whose half pixel is the circles'
    expect([920, 921, 922].map((across) => sparksRowSaid(five(151), across))).toEqual([
      312, 312, 313,
    ]);
    // a window no wider than the head's two ends spares nothing, and never less than that
    expect(sparksRowSaid(stars(1), 200)).toBe(0);
  });

  it("is one circle where it leaves no room, and all of them only until there is a room to measure (GodviewHeadView)", async () => {
    let [width, height] = [0, 0];
    const room = (element: HTMLElement, px: number): number =>
      element.classList.contains("vf-stories") ? px : 0;
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return room(this, width);
    });
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return room(this, height);
    });
    offs.push(() => vi.restoreAllMocks());
    /** How many circles stand once the head is drawn over such a box. */
    const drawn = async (): Promise<string | undefined> => {
      const views = MONITOR_VIEWS.map(({ id, label, mark }) => ({ id, label, mark }));
      await draw(<i />);
      await draw(<GodviewHeadView views={views} viewId={views[0]?.id ?? ""} deck="up" />);
      const reel = document.querySelector<HTMLElement>(".vf-stories-row");
      return reel?.style.getPropertyValue("--vf-stories-shown");
    };
    expect(await drawn()).toBe(`${CIRCLES}`);
    height = 40;
    expect(await drawn()).toBe("1");
    width = 248;
    expect(await drawn()).toBe(`${CIRCLES}`);
  });
});

describe("the pins' keys (row-model.ts)", () => {
  const pressed = (over: Partial<KeyboardEvent>): KeyboardEvent =>
    ({ key: "", metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...over }) as never;

  it("are ⌘5 to ⌘9 for the first to the fifth, by the digit row's own place, and Ctrl's off the Mac", () => {
    for (const [pin, digit] of ["5", "6", "7", "8", "9"].entries()) {
      const code = `Digit${digit}`;
      expect(pinForKey(pressed({ key: digit, code, metaKey: true }), "mac")).toBe(pin);
      expect(pinForKey(pressed({ key: digit, code, ctrlKey: true }), "other")).toBe(pin);
      // a layout whose digit row types something else, and a key that says no place
      expect(pinForKey(pressed({ key: "(", code, metaKey: true }), "mac")).toBe(pin);
      expect(pinForKey(pressed({ key: digit, metaKey: true }), "mac")).toBe(pin);
    }
  });

  it("are no other key: not a view's four, not with ⇧ or ⌥ or the other platform's modifier, not a digit alone", () => {
    const five = { key: "5", code: "Digit5" };
    for (const digit of ["0", "1", "4"]) {
      const event = pressed({ key: digit, code: `Digit${digit}`, metaKey: true });
      expect(pinForKey(event, "mac")).toBeNull();
    }
    expect(pinForKey(pressed(five), "mac")).toBeNull();
    expect(pinForKey(pressed({ ...five, metaKey: true, shiftKey: true }), "mac")).toBeNull();
    expect(pinForKey(pressed({ ...five, metaKey: true, altKey: true }), "mac")).toBeNull();
    expect(pinForKey(pressed({ ...five, metaKey: true, ctrlKey: true }), "mac")).toBeNull();
    expect(pinForKey(pressed({ ...five, ctrlKey: true }), "mac")).toBeNull();
    expect(pinForKey(pressed({ ...five, metaKey: true }), "other")).toBeNull();
    expect(pinForKey(pressed({ key: "k", code: "KeyK", metaKey: true }), "mac")).toBeNull();
  });

  it("are printed and spelled as the views' are, and a sixth has none", () => {
    expect(pinKeyOf(0, "mac")).toEqual({ label: "⌘5", shortcut: "Meta+5" });
    expect(pinKeyOf(4, "mac")).toEqual({ label: "⌘9", shortcut: "Meta+9" });
    expect(pinKeyOf(4, "other")).toEqual({ label: "Ctrl+9", shortcut: "Control+9" });
    expect(pinKeyOf(5, "mac")).toBeNull();
  });

  it("are as many as there can be pins", () => {
    expect(PIN_DIGITS).toHaveLength(SPARK_PINS_MAX);
  });
});

/** A star as its owner hands it: ready, its chat folded, and pinned where `pin` says; `over` the rest. */
const star = (
  name: string,
  pin: number | null,
  over: Partial<SparksRowStar> = {},
): SparksRowStar => ({
  spark: idOf(name),
  name,
  seed: name.charCodeAt(0),
  status: "ready",
  needsYou: false,
  lasting: null,
  pin,
  open: false,
  from: null,
  ...over,
});
/** Vela, Juno and Kiwi, pinned in that order. */
const THREE = [star("Vela", 0), star("Juno", 1), star("Kiwi", 2)];
/** The same three, with the chat of one of them open. */
const opened = (name: string): SparksRowStar[] =>
  THREE.map((each) => (each.name === name ? { ...each, open: true } : each));
/** Lyra, who isn't pinned, with her chat open, pressed on a star of 34 at 400, 300. */
const LYRA = star("Lyra", null, { open: true, from: { x: 400, y: 300, width: 34, height: 34 } });

describe("the row (SparksRowView)", () => {
  const onOpen = vi.fn<(spark: SparkId, from: Element) => void>();
  const onFold = vi.fn();
  beforeEach(() => {
    onOpen.mockReset();
    onFold.mockReset();
  });
  const show = (
    stars: readonly SparksRowStar[],
    over: Partial<SparksRowViewProps> = {},
    renderer: "flat" | "auto" = "flat",
  ): Promise<void> =>
    draw(
      <SparksRowView stars={stars} keys="mac" onOpen={onOpen} onFold={onFold} {...over} />,
      renderer,
    );
  const tip = (): HTMLElement | null => document.querySelector(".vf-sparks-label");
  const tipShown = (): boolean => tip()?.getAttribute("data-shown") === "true";
  const tipSays = (): (string | null)[] => [...(tip()?.children ?? [])].map((it) => it.textContent);

  it("is nothing with no star in it", async () => {
    await show([]);
    expect(row()).toBeNull();
  });

  it("stands its stars left to right as handed, 30 across and 8 apart from its right end, and is as wide as they ask", async () => {
    await show(THREE);
    expect(row()?.style.width).toBe("116px");
    expect(seen()).toEqual([
      ["Vela", 81],
      ["Juno", 43],
      ["Kiwi", 5],
    ]);
    expect(all().map(acrossOf)).toEqual(["30px", "30px", "30px"]);
    // it stands in the window's drag strip, and takes its own presses, between two stars too
    expect(row()?.classList.contains("no-drag")).toBe(true);
    // it carries no count and no dot: what it says is in its names and its label
    expect(row()?.querySelectorAll("button")).toHaveLength(3);
    expect(all().map((each) => each.textContent)).toEqual(["", "", ""]);
  });

  it("stands them alone in the terminals' title bar: 22 across, 6 apart, each taking its own press and the row none", async () => {
    await show(THREE, { bar: true });
    expect(row()?.style.width).toBe("78px");
    expect(seen()).toEqual([
      ["Vela", 56],
      ["Juno", 28],
      ["Kiwi", 0],
    ]);
    expect(all().map(acrossOf)).toEqual(["22px", "22px", "22px"]);
    expect(row()?.classList.contains("no-drag")).toBe(false);
    expect(all().every((each) => each.classList.contains("no-drag"))).toBe(true);
  });

  it("names each star by its spark, its status and what Chat's list marks it with, and says its key", async () => {
    await show([
      star("Vela", 0, { status: "asking", needsYou: true }),
      star("Juno", 1, { lasting: "unread" }),
    ]);
    expect(row()?.getAttribute("role")).toBe("toolbar");
    expect(row()?.getAttribute("aria-label")).toBe("Pinned sparks");
    expect(all().map((each) => each.getAttribute("aria-label"))).toEqual([
      "Vela's chat, Asking you",
      "Juno's chat, Ready, unread",
    ]);
    expect(all().map((each) => each.getAttribute("aria-keyshortcuts"))).toEqual([
      "Meta+5",
      "Meta+6",
    ]);
    // the row's own label stands by a star, so no native title does
    expect(all().some((each) => each.hasAttribute("title"))).toBe(false);
  });

  it("rings the star whose chat is open and says so to a screen reader; in Chat's own view no star opens anything", async () => {
    await show(opened("Juno"));
    expect(all().map((each) => each.hasAttribute("data-open"))).toEqual([false, true, false]);
    expect(all().map((each) => each.getAttribute("aria-expanded"))).toEqual([
      "false",
      "true",
      "false",
    ]);
    await show(THREE, { opens: false });
    expect(all().some((each) => each.hasAttribute("aria-expanded"))).toBe(false);
  });

  it("hands a press the spark and the star pressed", async () => {
    await show(THREE);
    click(starOf("Juno"));
    expect(onOpen.mock.calls).toEqual([[idOf("Juno"), starOf("Juno")]]);
  });

  describe("the keyboard", () => {
    /** Where Tab enters the row. */
    const stops = (): (string | undefined)[] =>
      all()
        .filter((each) => each.tabIndex === 0)
        .map(nameOf);
    const at = (): string | undefined => nameOf(document.activeElement);

    it("enters it at one star: the first, the one whose chat is open, and from then on where it last was", async () => {
      await show(THREE);
      expect(stops()).toEqual(["Vela"]);
      await show(opened("Juno"));
      expect(stops()).toEqual(["Juno"]);
      act(() => starOf("Kiwi").focus());
      expect(stops()).toEqual(["Kiwi"]);
      act(() => starOf("Kiwi").blur());
      expect(stops()).toEqual(["Kiwi"]);
      // that star is gone from the row: the open one again
      await show(opened("Juno").slice(0, 2));
      expect(stops()).toEqual(["Juno"]);
    });

    it("goes along it by ← →, round its ends, and to them by Home and End", async () => {
      await show(THREE);
      act(() => starOf("Vela").focus());
      const went = ["ArrowRight", "ArrowRight", "ArrowRight", "ArrowLeft", "Home", "End"].map(
        (name) => [key(name), at()],
      );
      expect(went).toEqual([
        [true, "Juno"],
        [true, "Kiwi"],
        [true, "Vela"],
        [true, "Kiwi"],
        [true, "Vela"],
        [true, "Kiwi"],
      ]);
      expect(stops()).toEqual(["Kiwi"]);
      // ⌘← is somebody else's
      expect(key("ArrowLeft", { metaKey: true })).toBe(false);
      expect(at()).toBe("Kiwi");
    });

    it("goes along it as it is seen, whatever order its stars came in", async () => {
      await show(THREE);
      await show([LYRA, ...THREE]);
      act(() => starOf("Lyra").focus());
      key("ArrowRight");
      expect(at()).toBe("Vela");
      key("Home");
      expect(at()).toBe("Lyra");
      // and that is how it is read: the document holds Lyra last
      expect(nameOf(all().at(-1))).toBe("Lyra");
      const owned = (row()?.getAttribute("aria-owns") ?? "").split(" ");
      expect(owned.map((id) => nameOf(document.getElementById(id)))).toEqual([
        "Lyra",
        "Vela",
        "Juno",
        "Kiwi",
      ]);
    });

    it("presses the star it is on by Return and by Space, once each, and folds the open chat by Escape", async () => {
      await show(THREE);
      act(() => starOf("Kiwi").focus());
      key("Enter");
      key(" ");
      expect(onOpen.mock.calls.map(([spark]) => spark)).toEqual([idOf("Kiwi"), idOf("Kiwi")]);
      expect(onFold).not.toHaveBeenCalled();
      await show(opened("Kiwi"));
      key("Escape");
      expect(onFold).toHaveBeenCalledTimes(1);
    });

    it("is never the desk's while it is in the row: no key pressed there reaches the window but an Escape that has no chat to fold", async () => {
      const heard = vi.fn();
      const listen = (event: KeyboardEvent): void => heard(event.key);
      window.addEventListener("keydown", listen);
      offs.push(() => window.removeEventListener("keydown", listen));
      await show(THREE);
      act(() => starOf("Juno").focus());
      for (const name of ["Backspace", "ArrowLeft", "End", " ", "Enter", "Escape", "b"]) key(name);
      expect(heard.mock.calls).toEqual([["Escape"]]);
      expect(onFold).not.toHaveBeenCalled();
      // the desk hears that one and leaves it alone, for the star claims it: here the one that the row gave the keyboard
      // to, as Kiwi's left
      await show(THREE.slice(0, 2));
      expect(document.activeElement).toBe(starOf("Vela"));
      expect(document.activeElement?.getAttribute(KEYBOARD_CLAIM_ATTR)).toBe(CLAIM_OWNS_ESCAPE);
      heard.mockClear();
      await show(opened("Juno"));
      key("Escape");
      expect(onFold).toHaveBeenCalledTimes(1);
      expect(heard).not.toHaveBeenCalled();
      key("Backspace", {}, document.body);
      expect(heard.mock.calls).toEqual([["Backspace"]]);
    });
  });

  describe("a star moves only while it has something to say", () => {
    const seedOf = (name: string): number => name.charCodeAt(0);
    const now = (): string[] => ["Vela", "Juno", "Kiwi"].filter((name) => moving.has(seedOf(name)));

    it("while its spark works, while the pointer is on it and while its chat is open; five at rest are five stills", async () => {
      await show(THREE, {}, "auto");
      expect(now()).toEqual([]);
      point(null, starOf("Vela"));
      expect(now()).toEqual(["Vela"]);
      point(starOf("Vela"), starOf("Juno"));
      expect(now()).toEqual(["Juno"]);
      point(starOf("Juno"), null);
      expect(now()).toEqual([]);
      await show(opened("Kiwi"), {}, "auto");
      expect(now()).toEqual(["Kiwi"]);
      const statuses = ["running", "asking", "failed"] as const;
      await show(
        THREE.map((each, at) => ({ ...each, status: statuses[at] ?? "ready" })),
        {},
        "auto",
      );
      expect(now()).toEqual(["Vela"]);
    });

    it("is a still again when it comes back, if it went from under the pointer", async () => {
      vi.useFakeTimers();
      await show(THREE, {}, "auto");
      point(null, starOf("Kiwi"));
      expect(now()).toEqual(["Kiwi"]);
      await show(THREE.slice(0, 2), {}, "auto");
      wait(400);
      await show(THREE, {}, "auto");
      expect(now()).toEqual([]);
    });
  });

  describe("the label", () => {
    beforeEach(() => void vi.useFakeTimers());

    it("stands under the star pointed at after 160 ms, and says the name, the status and the pin's key", async () => {
      await show([star("Vela", 0, { status: "running" }), ...THREE.slice(1)]);
      point(null, starOf("Vela"));
      wait(159);
      expect(tipShown()).toBe(false);
      wait(1);
      expect(tipShown()).toBe(true);
      expect(tipSays()).toEqual(["Vela", "Running", "⌘5"]);
      // under the star's middle: 81 and half its 30, from the row's right end
      expect(tip()?.style.getPropertyValue("--vf-sparks-at")).toBe("96px");
      // the star's own name says all of it
      expect(tip()?.getAttribute("aria-hidden")).toBe("true");
    });

    it("is one element, which moves to the next star at once and leaves 180 ms after the pointer, its words with it", async () => {
      await show(THREE);
      const one = tip();
      point(null, starOf("Vela"));
      wait(160);
      point(starOf("Vela"), starOf("Kiwi"));
      expect(tipShown()).toBe(true);
      expect(tipSays()).toEqual(["Kiwi", "Ready", "⌘7"]);
      expect(tip()?.style.getPropertyValue("--vf-sparks-at")).toBe("20px");
      expect(tip()).toBe(one);
      point(starOf("Kiwi"), null);
      wait(179);
      expect(tipShown()).toBe(true);
      wait(1);
      expect(tipShown()).toBe(false);
      expect(tipSays()).toEqual(["Kiwi", "Ready", "⌘7"]);
      expect(document.querySelectorAll(".vf-sparks-label")).toHaveLength(1);
    });

    it("does not come for a pointer that only passes", async () => {
      await show(THREE);
      point(null, starOf("Vela"));
      wait(100);
      point(starOf("Vela"), null);
      // not when it was due, and not after
      wait(60);
      expect(tipShown()).toBe(false);
      wait(1000);
      expect(tipShown()).toBe(false);
    });

    it("says that a spark needs you in the attention ink, and no key where a star has none", async () => {
      const sixth = star("Mira", 5, { status: "asking", needsYou: true });
      await show([...THREE, sixth]);
      point(null, starOf("Mira"));
      wait(160);
      expect(tipSays()).toEqual(["Mira", "Asking you"]);
      expect(tip()?.querySelector("[data-needs]")?.textContent).toBe("Asking you");
      point(starOf("Mira"), starOf("Vela"));
      expect(tip()?.querySelector("[data-needs]")).toBeNull();
    });

    it("comes for the keyboard at once, and for a pointer's focus not at all", async () => {
      await show(THREE);
      act(() => starOf("Juno").focus());
      expect(tipShown()).toBe(true);
      expect(tipSays()[0]).toBe("Juno");
      key("ArrowRight");
      expect(tipSays()[0]).toBe("Kiwi");
      act(() => starOf("Kiwi").blur());
      wait(180);
      expect(tipShown()).toBe(false);
      // a press gives a button the focus too, and that is no question
      const matches = vi.spyOn(HTMLButtonElement.prototype, "matches");
      matches.mockImplementation((selector) => selector !== ":focus-visible");
      act(() => starOf("Vela").focus());
      matches.mockRestore();
      expect(tipShown()).toBe(false);
    });

    it("goes at once with a press, and is not under the star whose chat is open", async () => {
      await show(THREE);
      point(null, starOf("Vela"));
      wait(160);
      click(starOf("Vela"));
      expect(tipShown()).toBe(false);
      await show(opened("Vela"));
      point(starOf("Vela"), null);
      point(null, starOf("Vela"));
      wait(1000);
      expect(tipShown()).toBe(false);
      // from a star that has one to the open star: it leaves as it does from the row
      point(starOf("Vela"), starOf("Juno"));
      wait(160);
      expect(tipSays()[0]).toBe("Juno");
      point(starOf("Juno"), starOf("Vela"));
      expect([tipShown(), tipSays()[0]]).toEqual([true, "Juno"]);
      wait(180);
      expect(tipShown()).toBe(false);
    });

    it("goes when the chat under it is opened some other way, and does not come back by itself as it folds", async () => {
      await show(THREE);
      point(null, starOf("Vela"));
      wait(160);
      await show(opened("Vela"));
      expect(tipShown()).toBe(false);
      await show(THREE);
      wait(1000);
      expect(tipShown()).toBe(false);
    });

    it("stands from the first under the star a catalog's plate names", async () => {
      await show(THREE, { initialLabel: idOf("Juno") });
      expect(tipShown()).toBe(true);
      expect(tipSays()).toEqual(["Juno", "Ready", "⌘6"]);
    });
  });

  describe("who comes and who goes", () => {
    beforeEach(() => void vi.useFakeTimers());
    const glides = (): boolean => row()?.getAttribute("data-glides") === "true";

    it("a visitor joins at the left end from where it was pressed, and the pins stay where they stand", async () => {
      await show(THREE);
      const before = all();
      // the first stars are not a change: they stand where they stand
      expect(glides()).toBe(false);
      await show([LYRA, ...THREE]);
      expect(seen()).toEqual([
        ["Lyra", 119],
        ["Vela", 81],
        ["Juno", 43],
        ["Kiwi", 5],
      ]);
      expect(all().slice(0, 3)).toEqual(before);
      expect(row()?.style.width).toBe("154px");
      expect(glides()).toBe(true);
      const { style } = starOf("Lyra");
      expect(starOf("Lyra").hasAttribute("data-flies")).toBe(true);
      expect(style.getPropertyValue("--vf-sparks-from-x")).toBe("417px");
      expect(style.getPropertyValue("--vf-sparks-from-y")).toBe("317px");
      expect(Number(style.getPropertyValue("--vf-sparks-from-scale"))).toBeCloseTo(34 / 30);
      expect(style.getPropertyValue("--vf-sparks-at")).toBe("134px");
    });

    it("one that was pressed nowhere fades in at its seat", async () => {
      await show(THREE);
      await show([{ ...LYRA, from: null }, ...THREE]);
      expect(starOf("Lyra").hasAttribute("data-flies")).toBe(false);
      expect(starOf("Lyra").style.getPropertyValue("--vf-sparks-from-x")).toBe("");
    });

    it("one that leaves is drawn where it sat for 260 ms, out of reach, and the row is as wide as who stays", async () => {
      await show([LYRA, ...THREE]);
      const lyra = starOf("Lyra");
      await show(THREE);
      expect(starOf("Lyra")).toBe(lyra);
      expect(lyra.hasAttribute("data-leaving")).toBe(true);
      // its chat has folded, so its ring goes with it
      expect(lyra.hasAttribute("data-open")).toBe(false);
      expect(lyra.hasAttribute("inert")).toBe(true);
      expect(lyra.tabIndex).toBe(-1);
      expect(lyra.style.right).toBe("119px");
      expect(row()?.style.width).toBe("116px");
      expect(row()?.getAttribute("aria-owns")).not.toContain(idOf("Lyra"));
      wait(259);
      expect(lyra.isConnected).toBe(true);
      wait(1);
      expect(lyra.isConnected).toBe(false);
    });

    it("one that leaves while another is going has all of its own 260 ms", async () => {
      await show([LYRA, ...THREE]);
      const kiwi = starOf("Kiwi");
      await show(THREE);
      wait(200);
      await show(THREE.slice(0, 2));
      wait(259);
      expect(kiwi.isConnected).toBe(true);
      wait(1);
      expect(kiwi.isConnected).toBe(false);
      expect(all()).toHaveLength(2);
    });

    it("one that comes back before it has gone is the same star, in its place", async () => {
      await show([LYRA, ...THREE]);
      const lyra = starOf("Lyra");
      await show(THREE);
      wait(100);
      await show([LYRA, ...THREE]);
      wait(1000);
      expect(starOf("Lyra")).toBe(lyra);
      expect(lyra.hasAttribute("data-leaving")).toBe(false);
      expect(lyra.hasAttribute("inert")).toBe(false);
    });

    it("a visitor that is pinned goes to its pin's place as itself, and those at its left move over", async () => {
      await show([LYRA, ...THREE]);
      const before = all();
      await show([...THREE, { ...LYRA, pin: 3, from: null }]);
      expect(all()).toEqual(before);
      expect(seen()).toEqual([
        ["Vela", 119],
        ["Juno", 81],
        ["Kiwi", 43],
        ["Lyra", 5],
      ]);
      expect(glides()).toBe(true);
    });

    it("does not glide into the terminals' title bar or out of it: the row is never in two places", async () => {
      await show(THREE);
      await show([...THREE], { bar: true });
      expect(glides()).toBe(false);
      await show([LYRA, ...THREE], { bar: true });
      expect(glides()).toBe(true);
      await show([LYRA, ...THREE], { bar: false });
      expect(glides()).toBe(false);
    });

    it("fades with its last star, as wide as it was, and is nothing once that has gone", async () => {
      await show([LYRA]);
      expect(row()?.hasAttribute("data-empty")).toBe(false);
      await show([]);
      expect(row()?.hasAttribute("data-empty")).toBe(true);
      expect(row()?.style.width).toBe("40px");
      wait(260);
      expect(row()).toBeNull();
    });

    it("the keyboard goes on to the row's own stop when the star it is on leaves", async () => {
      await show([LYRA, ...THREE]);
      act(() => starOf("Lyra").focus());
      await show(THREE);
      expect(nameOf(document.activeElement)).toBe("Vela");
      // and stays where it is when another one does
      act(() => starOf("Kiwi").focus());
      await show(THREE.slice(1));
      expect(nameOf(document.activeElement)).toBe("Kiwi");
    });

    it("so it does in a window that isn't in front, where nothing is `:focus`: a pin taken off in another window", async () => {
      const { matches, querySelector } = Element.prototype;
      vi.spyOn(Element.prototype, "matches").mockImplementation(function (this: Element, said) {
        return !said.includes(":focus") && matches.call(this, said);
      });
      vi.spyOn(Element.prototype, "querySelector").mockImplementation(function (
        this: Element,
        said: string,
      ) {
        return said.includes(":focus") ? null : querySelector.call(this, said);
      });
      offs.push(() => vi.restoreAllMocks());
      await show(THREE);
      act(() => starOf("Kiwi").focus());
      await show(THREE.slice(0, 2));
      expect(nameOf(document.activeElement)).toBe("Vela");
    });
  });
});

describe("in the window (SparksAnywhere)", () => {
  const AT = "2026-12-24T05:00:00.000Z";
  /** The sparks of the window's desktop, in no order the row keeps. */
  const NAMES = ["Mira", "Kiwi", "Lyra", "Vela", "Juno"];
  /** Those pinned, in the order their pins were made. */
  let pinned: readonly string[] = [];
  let push: ((payload: unknown, kind: "snapshot" | "delta") => void) | null = null;
  let revision = 1;

  const sparkOf = (name: string): SparkSummary => ({
    id: idOf(name),
    name,
    face: { seed: name.charCodeAt(0) },
    agent: "claude",
    profiles: ["this-mac"],
    thinksUnder: "this-mac",
    folder: `/f/${name}`,
    createdAt: AT,
    updatedAt: AT,
    session: { runtimeRunId: `run-${idOf(name)}`, live: true },
    pinnedAt: pinned.includes(name) ? `2026-12-24T06:0${pinned.indexOf(name)}:00.000Z` : null,
  });
  const rowOf = (name: string, status: AgentFieldRow["status"]): AgentFieldRow => ({
    runtimeRunId: `run-${idOf(name)}`,
    revision: 1,
    kind: "claude",
    label: "Claude Code",
    tier: "managed",
    device: "dev-1",
    status,
    statusSince: AT,
    stateChangedAt: AT,
    createdAt: AT,
    alive: true,
    blockers: [],
    spark: idOf(name),
  });
  const never = (): Promise<never> => Promise.reject(new Error("the row asks fieldd nothing"));
  const port: SparksPort = {
    list: async () => NAMES.map(sparkOf),
    watch: async (onFrame) => {
      push = onFrame;
      onFrame({ revision, rows: NAMES.map((name) => rowOf(name, "idle")) }, "snapshot");
      return nothing;
    },
    watchNeeds: async (onItems) => {
      onItems([]);
      return nothing;
    },
    onReconnected: () => nothing,
    watchSparks: async () => nothing,
    answer: never,
    say: never,
    pause: never,
    terminate: never,
    open: never,
    pin: never,
  };
  /** One run's news on the board. */
  const news = (name: string, status: AgentFieldRow["status"]): Promise<void> =>
    act(async () => {
      const since = revision;
      revision += 1;
      const upserts = [{ ...rowOf(name, status), revision }];
      push?.({ since, revision, upserts, removed: [] }, "delta");
    });
  /** The pins as another window or the phone changed them. */
  const pinsNow = (...names: string[]): Promise<void> =>
    act(async () => {
      pinned = names;
      refreshSparks();
    });

  let goTo: (view: FrameView) => void = nothing;
  let asked: ReturnType<typeof useChooseRequest> = null;
  /** What the frame hands a spark's chat, which none here asks. */
  const none = {} as never;
  const doors = { port: none, transcripts: none, runs: none };
  /** What lies over the window: the frame's open surface, or Settings. Opening either folds the other (`field.tsx`). */
  let over: FrameSurface | "settings" | null = null;
  let raise: (next: FrameSurface | "settings") => void = nothing;
  /** The frame in miniature: the window's view, what lies over it, the package circle beside the row, and Chat's ear for
   * its thread. */
  function Frame({ first, keys = "mac" }: { first: FrameView; keys?: ViewKeys }): ReactElement {
    const [view, setView] = useState(first);
    const [surface, onSurfaceChange] = useState<FrameSurface | null>(null);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const onCloseSettings = useCallback(() => setSettingsOpen(false), []);
    goTo = setView;
    asked = useChooseRequest();
    over = settingsOpen ? "settings" : surface;
    raise = (next) => {
      onSurfaceChange(next === "settings" ? null : next);
      setSettingsOpen(next === "settings");
    };
    const foldSurfaces = useFoldSurfaces({
      surface,
      onSurfaceChange,
      settingsOpen,
      onCloseSettings,
    });
    return (
      <>
        <PackageCircle view={view} surface={null} shelf={null} onSurfaceChange={nothing} />
        <SparksAnywhere
          view={view}
          keys={keys}
          surface={surface}
          onSurfaceChange={onSurfaceChange}
          onFoldSurfaces={foldSurfaces}
          settingsOpen={settingsOpen}
          {...doors}
        />
      </>
    );
  }
  const mount = async (first: FrameView = "canvas", keys: ViewKeys = "mac"): Promise<void> => {
    await act(async () => {
      stop = startSparksFeed(port);
    });
    await draw(<Frame first={first} keys={keys} />);
  };
  /** A star of the desk's, 34 across at 400, 300: anywhere outside the row. */
  const elsewhere = (): HTMLElement => {
    const button = document.createElement("button");
    button.getBoundingClientRect = () => new DOMRect(400, 300, 34, 34);
    document.body.append(button);
    return button;
  };
  const press = (name: string, from: Element | null = elsewhere()): boolean => {
    let went = false;
    act(() => {
      went = openSparkChat(idOf(name), from);
    });
    return went;
  };
  const widthSaid = (): string =>
    document.documentElement.style.getPropertyValue("--vf-sparks-row-width");

  beforeEach(() => {
    pinned = ["Vela", "Juno", "Kiwi"];
    revision = 1;
    asked = null;
  });

  it("stands the pins in the order they were made, the same stars in the same places in all four views", async () => {
    await mount();
    const stars = all();
    const places = seen();
    expect(places).toEqual([
      ["Vela", 81],
      ["Juno", 43],
      ["Kiwi", 5],
    ]);
    for (const view of ["godview", "history", "assistant", "canvas"] as const) {
      act(() => goTo(view));
      expect(all()).toEqual(stars);
      expect(seen()).toEqual(places);
      expect(row()?.hasAttribute("data-bar")).toBe(false);
    }
  });

  it("follows the pins, and is nothing while none stands", async () => {
    await mount();
    await pinsNow("Lyra", "Vela");
    expect(seen().map(([name]) => name)).toEqual(["Lyra", "Vela"]);
    expect(starOf("Lyra").getAttribute("aria-keyshortcuts")).toBe("Meta+5");
    vi.useFakeTimers();
    await pinsNow();
    wait(260);
    expect(row()).toBeNull();
  });

  it("wears each spark's news, and says in its name what Chat's list still marks it with", async () => {
    await mount();
    await news("Vela", "working");
    expect(starOf("Vela").getAttribute("aria-label")).toBe("Vela's chat, Thinking");
    // her turn ends with her thread off the screen: unread until it is opened
    await news("Vela", "idle");
    expect(starOf("Vela").getAttribute("aria-label")).toBe("Vela's chat, Ready, unread");
    expect(starOf("Juno").getAttribute("aria-label")).toBe("Juno's chat, Ready");
  });

  describe("the door every star calls", () => {
    it("opens a pinned spark's chat from anywhere: its star is ringed where it stands, and nobody joins", async () => {
      await mount();
      expect(press("Juno")).toBe(true);
      expect(smallChatNow()).toMatchObject({
        spark: idOf("Juno"),
        open: true,
        from: { x: 400, y: 300, width: 34, height: 34 },
      });
      expect(seen()).toHaveLength(3);
      expect(starOf("Juno").getAttribute("aria-expanded")).toBe("true");
      expect(starOf("Juno").hasAttribute("data-flies")).toBe(false);
    });

    it("stands a spark that isn't pinned at the row's left end while its chat is open, and lets it go as that folds", async () => {
      await mount();
      press("Lyra");
      expect(seen()[0]).toEqual(["Lyra", 119]);
      expect(starOf("Lyra").hasAttribute("data-open")).toBe(true);
      expect(starOf("Lyra").hasAttribute("data-flies")).toBe(true);
      expect(starOf("Lyra").hasAttribute("aria-keyshortcuts")).toBe(false);
      // it stays as the view changes
      act(() => goTo("history"));
      expect(seen()[0]).toEqual(["Lyra", 119]);
      // another star swaps it, in place
      press("Mira");
      expect(seen().map(([name]) => name)).toEqual(["Mira", "Vela", "Juno", "Kiwi"]);
      act(() => foldSmallChat());
      expect(seen().map(([name]) => name)).toEqual(["Vela", "Juno", "Kiwi"]);
    });

    it("a press on a star of the row opens its chat, a second folds it, and Escape there does too", async () => {
      await mount();
      click(starOf("Vela"));
      expect(smallChatNow()).toMatchObject({ spark: idOf("Vela"), open: true });
      click(starOf("Vela"));
      expect(smallChatNow()).toMatchObject({ spark: idOf("Vela"), open: false });
      expect(starOf("Vela").getAttribute("aria-expanded")).toBe("false");
      click(starOf("Kiwi"));
      act(() => starOf("Kiwi").focus());
      key("Escape");
      expect(smallChatNow()).toMatchObject({ spark: idOf("Kiwi"), open: false });
    });

    it("folds what lies over the window as it opens a chat, a surface of the frame or Settings", async () => {
      await mount();
      for (const [name, lies] of [
        ["Vela", "objects"],
        ["Juno", "settings"],
      ] as const) {
        act(() => raise(lies));
        expect(over).toBe(lies);
        press(name);
        expect(over).toBeNull();
        expect(smallChatNow()).toMatchObject({ spark: idOf(name), open: true });
      }
    });

    it("folds an open chat by its own star, and leaves a surface that was opened beside it", async () => {
      await mount();
      press("Vela");
      act(() => raise("objects"));
      click(starOf("Vela"));
      expect(smallChatNow()).toMatchObject({ spark: idOf("Vela"), open: false });
      expect(over).toBe("objects");
      // pressed once more it opens the chat, and that folds the surface
      click(starOf("Vela"));
      expect(smallChatNow()).toMatchObject({ spark: idOf("Vela"), open: true });
      expect(over).toBeNull();
    });

    it("chooses Chat's thread in Chat's own view, where no chat stands over it", async () => {
      await mount();
      press("Lyra");
      const { seq } = smallChatNow() ?? {};
      act(() => goTo("assistant"));
      // the chat left open is not drawn there, so its spark is no visitor and no star is ringed
      expect(seen().map(([name]) => name)).toEqual(["Vela", "Juno", "Kiwi"]);
      expect(all().some((each) => each.hasAttribute("data-open"))).toBe(false);
      click(starOf("Juno"));
      expect(asked?.spark).toBe(idOf("Juno"));
      expect(starOf("Juno").hasAttribute("aria-expanded")).toBe(false);
      expect(smallChatNow()).toMatchObject({ spark: idOf("Lyra"), open: true, seq });
      // and Escape folds no chat that isn't there to be seen
      act(() => starOf("Juno").focus());
      key("Escape");
      expect(smallChatNow()).toMatchObject({ spark: idOf("Lyra"), open: true, seq });
      // the same star again is the same thread asked for again, never folded
      const before = asked?.seq ?? 0;
      click(starOf("Juno"));
      expect(asked).toEqual({ spark: idOf("Juno"), seq: before + 1, byHand: true });
      // what lies over the window folds for it, also by the star whose own chat was left open
      await pinsNow("Vela", "Lyra");
      act(() => raise("at"));
      click(starOf("Lyra"));
      expect(asked?.spark).toBe(idOf("Lyra"));
      expect(over).toBeNull();
    });

    it("is taken back with the frame: a star says it opened nothing", async () => {
      await mount();
      await draw(<i />);
      expect(press("Vela")).toBe(false);
    });
  });

  describe("⌘5 to ⌘9", () => {
    const FIVE = { metaKey: true, code: "Digit5" };

    it("open the pins' chats from the first, before a focused pane hears them, and a second press folds", async () => {
      await mount("godview");
      const pane = document.createElement("div");
      pane.tabIndex = 0;
      const heard = vi.fn();
      pane.addEventListener("keydown", heard);
      document.body.append(pane);
      pane.focus();
      expect(key("5", FIVE)).toBe(true);
      expect(smallChatNow()).toMatchObject({ spark: idOf("Vela"), open: true, from: null });
      expect(key("7", { metaKey: true, code: "Digit7" })).toBe(true);
      expect(smallChatNow()).toMatchObject({ spark: idOf("Kiwi"), open: true });
      key("7", { metaKey: true, code: "Digit7" });
      expect(smallChatNow()?.open).toBe(false);
      expect(heard).not.toHaveBeenCalled();
    });

    it("bring an open chat back from under what lies over the window, its draft given the caret, and fold it once nothing does", async () => {
      await mount();
      key("5", FIVE);
      for (const lies of ["palette", "settings"] as const) {
        const { seq = 0 } = smallChatNow() ?? {};
        act(() => raise(lies));
        key("5", FIVE);
        expect(over).toBeNull();
        expect(smallChatNow()).toMatchObject({ spark: idOf("Vela"), open: true });
        expect(smallChatNow()?.seq).toBeGreaterThan(seq);
      }
      key("5", FIVE);
      expect(smallChatNow()?.open).toBe(false);
    });

    it("are Ctrl's off the Mac, as their stars say, and ⌘5 is nobody's there", async () => {
      await mount("canvas", "other");
      expect(starOf("Vela").getAttribute("aria-keyshortcuts")).toBe("Control+5");
      expect(key("5", FIVE)).toBe(false);
      expect(smallChatNow()).toBeNull();
      expect(key("5", { ctrlKey: true, code: "Digit5" })).toBe(true);
      expect(smallChatNow()).toMatchObject({ spark: idOf("Vela"), open: true });
    });

    it("are nobody's where no spark is pinned: the pane hears them", async () => {
      await mount("godview");
      const heard = vi.fn();
      const pane = elsewhere();
      pane.addEventListener("keydown", (event) => heard(event.key));
      pane.focus();
      expect(key("8", { metaKey: true, code: "Digit8" })).toBe(false);
      expect(smallChatNow()).toBeNull();
      await pinsNow("Vela", "Juno", "Kiwi", "Mira");
      expect(key("8", { metaKey: true, code: "Digit8" })).toBe(true);
      expect(smallChatNow()).toMatchObject({ spark: idOf("Mira") });
      expect(heard.mock.calls).toEqual([["8"]]);
    });

    it("do nothing more while held", async () => {
      await mount();
      key("5", FIVE);
      expect(key("5", { ...FIVE, repeat: true })).toBe(true);
      expect(smallChatNow()?.open).toBe(true);
    });

    it("choose the thread in Chat's own view", async () => {
      await mount("assistant");
      key("6", { metaKey: true, code: "Digit6" });
      expect(asked?.spark).toBe(idOf("Juno"));
      expect(smallChatNow()).toBeNull();
    });
  });

  it("never says more than the window can spare, as that changes, and stands as wide as it is", async () => {
    const was = window.innerWidth;
    const wide = (px: number): void =>
      act(() => {
        Object.defineProperty(window, "innerWidth", { value: px, configurable: true });
        window.dispatchEvent(new Event("resize"));
      });
    offs.push(() => wide(was));
    await mount();
    expect(widthSaid()).toBe("116px");
    wide(501);
    expect(widthSaid()).toBe("102px");
    expect(row()?.style.width).toBe("116px");
    wide(1281);
    expect(widthSaid()).toBe("116px");
  });

  it("tells the head's centre how wide it stands: the sum, a visitor in it, nothing once it is gone", async () => {
    await draw(<Frame first="canvas" />);
    expect(widthSaid()).toBe("");
    await act(async () => {
      stop = startSparksFeed(port);
    });
    expect(widthSaid()).toBe("116px");
    press("Lyra");
    expect(widthSaid()).toBe("154px");
    act(() => foldSmallChat());
    expect(widthSaid()).toBe("116px");
    await draw(<i />);
    expect(widthSaid()).toBe("");
  });

  /** The row's place and step, which are the package circle's at every moment. */
  const place = (): (string | null)[] => {
    const [ours, circle] = [row(), document.querySelector(".vf-package-circle")].map((it) =>
      ["data-bar", "data-step"].map((name) => it?.getAttribute(name) ?? null),
    );
    expect(ours).toEqual(circle);
    return ours ?? [];
  };

  it("stands in the terminals' title bar while they fill the window, and steps out of it with the package and search", async () => {
    await mount("godview");
    vi.useFakeTimers();
    expect(place()).toEqual([null, null]);
    act(() => publishGodviewDeck("maximized"));
    expect(place()).toEqual(["true", null]);
    expect(row()?.style.width).toBe("78px");
    // the head's centre stands behind the terminals, and gives up what it gave up
    expect(widthSaid()).toBe("116px");
    act(() => publishGodviewDeck("up"));
    expect(place()).toEqual(["true", "out"]);
    wait(153);
    expect(place()).toEqual(["true", "out"]);
    wait(1);
    expect(place()).toEqual([null, "in"]);
    expect(row()?.style.width).toBe("116px");
    wait(200);
    expect(place()).toEqual([null, null]);
    // in another view there is no such bar, whatever the terminals do
    act(() => publishGodviewDeck("maximized"));
    act(() => goTo("history"));
    expect(place()).toEqual([null, null]);
  });

  it("takes no step under reduced motion: it is back in the head as the terminals leave the window's size", async () => {
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query) =>
        ({
          matches: query === "(prefers-reduced-motion: reduce)",
          addEventListener: nothing,
          removeEventListener: nothing,
        }) as unknown as MediaQueryList,
    );
    offs.push(() => vi.restoreAllMocks());
    await mount("godview");
    act(() => publishGodviewDeck("maximized"));
    expect(place()).toEqual(["true", null]);
    act(() => publishGodviewDeck("up"));
    expect(place()).toEqual([null, null]);
  });

  it("is the frame's: mounted once, after the pegboard and right before the status line, outside the group the Apps sheet lies on", () => {
    const layer = readFileSync(join(SRC, "field", "ChromeLayer.tsx"), "utf8");
    const at = (tag: string): number => layer.indexOf(tag);
    expect(layer.split("<SparksAnywhere").length).toBe(2);
    // each element of the layer in the order of the document, which is how two at one layer lie on each other
    const after = layer.slice(at("<SparksAnywhere"));
    expect([...after.matchAll(/\n {6}<([A-Z]\w+)/gu)].map((tag) => tag[1])).toEqual([
      "StatusLine",
      "LoadingVeil",
    ]);
    expect(at("<Pegboard")).toBeGreaterThan(-1);
    expect(at("<Pegboard")).toBeLessThan(at("<SparksAnywhere"));
    // the group that is out of reach under the Apps sheet closed long before
    const group = at(`<div className="contents" inert={surface === "artifacts"}>`);
    expect(layer.indexOf("</div>", group)).toBeLessThan(at("<SparksAnywhere"));
  });

  it("is handed what folds the frame's own open surface and its Settings", () => {
    const layer = readFileSync(join(SRC, "field", "ChromeLayer.tsx"), "utf8").replace(/\s+/g, " ");
    expect(layer).toContain(
      "const foldSurfaces = useFoldSurfaces({ surface, onSurfaceChange, settingsOpen: showSettings, onCloseSettings: closeSettings, });",
    );
    expect(layer).toMatch(/<SparksAnywhere [^>]*onFoldSurfaces=\{foldSurfaces\}/);
  });
});

describe("what the terminals' title bar gives it (GodviewStage)", () => {
  /** The window's stage, its terminals as `deckState` says, in a terminal theme of its own. */
  const bar = (
    deckState: "up" | "maximized",
    ground: string,
    publishesDeck = true,
  ): ReactElement => (
    <GodviewStage
      open
      theme="dark"
      tuningOpen={false}
      animations={false}
      deckState={deckState}
      publishesDeck={publishesDeck}
      style={{ "--deck-ink": "rgb(230, 230, 230)", "--deck-frame": ground } as CSSProperties}
      deck={null}
    />
  );
  const lent = (): string[] =>
    ["--vf-godview-bar-ink", "--vf-godview-bar-ground"].map((name) =>
      document.documentElement.style.getPropertyValue(name),
    );

  it("lends the bar's ink and the ground a star cuts its ring from, while the terminals fill the window and no longer", async () => {
    await draw(bar("up", "rgb(20, 20, 20)"));
    expect(lent()).toEqual(["", ""]);
    await draw(bar("maximized", "rgb(20, 20, 20)"));
    expect(lent()).toEqual(["rgb(230, 230, 230)", "rgb(20, 20, 20)"]);
    // another terminal theme, chosen while they fill it
    await draw(bar("maximized", "rgb(40, 44, 52)"));
    expect(lent()).toEqual(["rgb(230, 230, 230)", "rgb(40, 44, 52)"]);
    await draw(bar("up", "rgb(40, 44, 52)"));
    expect(lent()).toEqual(["", ""]);
    // a picture of Godview, the catalog's or Settings', lends nothing
    await draw(bar("maximized", "rgb(20, 20, 20)", false));
    expect(lent()).toEqual(["", ""]);
  });

  it("draws its hairline only beside a star: no wider than the row says it is", () => {
    const godview = readFileSync(join(SRC, "godview", "godview.css"), "utf8");
    const hair = /^\.vf-godview-deck-hair \{([^}]*)\}/m.exec(godview)?.[1] ?? "";
    expect(hair).toContain("width: 1px;");
    expect(hair).toContain("max-width: var(--vf-sparks-row-width, 0px);");
  });
});

describe("its look (DESIGN.md §8, §5, §6)", () => {
  const sheet = readFileSync(join(SRC, "frame", "sparks", "sparks-row.css"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\s+/g, " ");
  const [moves = "", reduced = ""] = sheet.split("@media (prefers-reduced-motion: reduce)");
  const [standing = "", starting = ""] = moves.split("@starting-style");
  /** One rule's declarations, by its whole selector. */
  const rule = (selector: string, from = standing): string => {
    const found = [...from.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(
      ([, said]) => said?.trim() === selector,
    );
    if (found.length !== 1) throw new Error(`${selector}: ${found.length} rules`);
    return found[0]?.[2] ?? "";
  };
  const ROW = ".vf-sparks-row";
  const BAR = `${ROW}[data-bar]`;

  it("is Apps' mirror: the line's glass, 40 tall at 8, 16 from the window's right, with the frame at 61", () => {
    const at = rule(ROW);
    for (const said of [
      "position: absolute;",
      "z-index: 61;",
      "top: 8px;",
      "--vf-sparks-right: 16px;",
      "right: var(--vf-sparks-right);",
      "height: 40px;",
      "border-radius: 20px;",
      "background: color-mix(in srgb, var(--vf-chrome-solid) 88%, transparent);",
      "backdrop-filter: blur(24px);",
      "box-shadow: 0 0 0 1px var(--vf-hairline), var(--vf-shadow-island);",
    ]) {
      expect(at).toContain(said);
    }
    const night = rule(`.dark ${ROW}`);
    expect(night).toContain("color-mix(in srgb, var(--vf-chrome-solid) 94%, transparent)");
    expect(night).toContain("0 0 0 1px var(--vf-hairline-strong)");
    expect(night).toContain("inset 0 1px 0 rgb(255 255 255 / 6%)");
    // as its last star goes, the glass goes with it
    expect(rule(`${ROW}[data-empty]`)).toContain("opacity: 0;");
  });

  it("stands its stars in the terminals' title bar with no glass, before the hairline and its two buttons, and leaves the gaps to the window", () => {
    const at = rule(BAR);
    // 8 to the window's edge, two buttons, three gaps of 4, and the hairline with 4 on either side
    expect(at).toContain(
      "--vf-sparks-right: calc(8px + 2 * var(--vf-godview-deck-control-width) + 3 * 4px + 9px);",
    );
    for (const said of [
      "top: 4px;",
      "height: 22px;",
      "background: transparent;",
      "backdrop-filter: none;",
      "box-shadow: none;",
      "pointer-events: none;",
    ]) {
      expect(at).toContain(said);
    }
    expect(rule(`.dark ${BAR}`)).toContain("box-shadow: none;");
    // a star cuts its ring from the ground behind it: the terminals' own there, which their stage lends
    expect(rule(`${BAR} > .vf-sparks-star`)).toContain(
      "background: var(--vf-godview-bar-ground, transparent);",
    );
  });

  it("lifts a star by 1.09 under the pointer and holds it at .94 while it is pressed", () => {
    expect(rule(".vf-sparks-star")).toContain("--vf-spark-star-lift: 1.09;");
    expect(rule(".vf-sparks-star:active")).toContain("--vf-spark-star-lift: 0.94;");
  });

  it("rings the open star by 2 in primary ink, 2 clear of it, and by 1.5 in the bar's ink there; the keyboard's ring stands outside it", () => {
    const ring = rule(".vf-sparks-star::after");
    expect(ring).toContain("inset: -4px;");
    expect(ring).toContain("box-shadow: inset 0 0 0 2px var(--vf-sparks-ink);");
    expect(ring).toContain("opacity: 0;");
    expect(ring).toContain("pointer-events: none;");
    expect(rule(".vf-sparks-star[data-open]::after")).toContain("opacity: 1;");
    expect(rule(ROW)).toContain("--vf-sparks-ink: var(--vf-text-primary);");
    expect(rule(".vf-sparks-star[data-open]:focus-visible")).toContain("outline-offset: 5px;");
    const inBar = rule(`${BAR} > .vf-sparks-star::after`);
    expect(inBar).toContain("inset: -3px;");
    expect(inBar).toContain("box-shadow: inset 0 0 0 1.5px var(--vf-sparks-ink);");
    expect(rule(BAR)).toContain(
      "--vf-sparks-ink: var(--vf-godview-bar-ink, var(--vf-text-primary));",
    );
    expect(rule(`${BAR} > .vf-sparks-star[data-open]:focus-visible`)).toContain(
      "outline-offset: 4px;",
    );
  });

  it("glides what moved over 600 ms on the island curve only when who stands in it changed", () => {
    expect(rule(ROW)).toContain("--vf-sparks-glide: 0s;");
    expect(rule(`${ROW}[data-glides]`)).toContain("--vf-sparks-glide: 600ms;");
    expect(rule(ROW)).toContain("width var(--vf-sparks-glide) var(--vf-ease-island)");
    expect(rule(".vf-sparks-star")).toContain("right var(--vf-sparks-glide) var(--vf-ease-island)");
  });

  it("brings a visitor from where it was pressed in 520 ms on the island curve, and lets it go in 260, smaller and fading", () => {
    expect(rule(".vf-sparks-star")).toContain("transform 520ms var(--vf-ease-island)");
    expect(starting).toContain(`${ROW}, .vf-sparks-star { opacity: 0; }`);
    const flight = rule(".vf-sparks-star[data-flies]", starting.slice(2));
    expect(flight).toContain("opacity: 1;");
    expect(flight).toContain(
      "calc(var(--vf-sparks-from-x) + var(--vf-sparks-right) + var(--vf-sparks-at) - 100vw)",
    );
    expect(flight).toContain("calc(var(--vf-sparks-from-y) - var(--vf-sparks-axis))");
    expect(flight).toContain("scale(var(--vf-sparks-from-scale))");
    const gone = rule(".vf-sparks-star[data-leaving]");
    expect(gone).toContain("opacity: 0;");
    expect(gone).toContain("transform: scale(0.4);");
    expect(gone).toContain(
      "transition: opacity 260ms ease, transform 260ms var(--vf-ease-island);",
    );
  });

  it("hangs the label 6 under the capsule, 8 under the stars in the bar: solid chrome, 40 tall, never nearer than 8 to the window's edge", () => {
    const at = rule(".vf-sparks-label");
    for (const said of [
      "top: calc(100% + 6px);",
      "right: var(--vf-sparks-at);",
      "translate: min(50%, calc(var(--vf-sparks-right) + var(--vf-sparks-at) - 8px)) 0;",
      "height: 40px;",
      "padding: 0 14px;",
      "border-radius: 20px;",
      "background: var(--vf-chrome-solid);",
      "box-shadow: 0 0 0 1px var(--vf-hairline-strong), var(--vf-shadow-island);",
      "font-size: 12.5px;",
      "transform: translateY(-4px);",
      "transition: opacity 140ms ease, transform 140ms ease;",
      "pointer-events: none;",
    ]) {
      expect(at).toContain(said);
    }
    expect(rule(`${BAR} > .vf-sparks-label`)).toContain("top: calc(100% + 8px);");
    expect(rule(".vf-sparks-label > b")).toContain("font-size: 13px; font-weight: 600;");
    expect(rule(".vf-sparks-label > span")).toContain("color: var(--vf-text-secondary);");
    expect(rule(".vf-sparks-label > span[data-needs]")).toContain(
      "color: var(--vf-ink-attention);",
    );
    expect(rule(".vf-sparks-label > kbd")).toContain("color: var(--vf-text-tertiary);");
    expect(rule(".vf-sparks-label > kbd")).toContain("font-size: 11px;");
  });

  it("steps out of the bar over 120 ms and back into the head over 200, and stands still under reduced motion", () => {
    const out = rule(`${ROW}[data-step="out"]`);
    expect(out).toContain("opacity: 0;");
    expect(out).toContain("transition-duration: 120ms;");
    expect(rule(`${ROW}[data-step="out"] > .vf-sparks-star`)).toContain("pointer-events: none;");
    expect(rule(ROW)).toContain("opacity 200ms ease;");
    // all that moves in the sheet moves by a transition, and each of those is set aside
    expect(sheet).not.toMatch(/animation|@keyframes/);
    const movers = [...standing.matchAll(/([^{}]+)\{[^{}]*transition:/g)].map(([, it]) =>
      it?.trim(),
    );
    const set = /\{ ([^{]+) \{ transition: none; \} \}/.exec(reduced)?.[1]?.split(", ");
    expect(set).toEqual(expect.arrayContaining(movers));
  });

  it("is tokens only: no hex, and no curve of its own", () => {
    expect(sheet).not.toMatch(/#[\da-f]{3,8}\b/i);
    expect(sheet).not.toMatch(/cubic-bezier/);
  });
});
