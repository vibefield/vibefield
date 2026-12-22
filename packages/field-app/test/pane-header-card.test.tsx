// @vitest-environment happy-dom
/**
 * THE CARD A HEADER'S BUTTON OPENS (DESIGN.md §8 "The pane header's cards"): where it stands, what closes it, and that the
 * keyboard is its own while it stands and the terminal's again after.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  bubblePlace,
  cardPlace,
  cardRoom,
  listRoom,
  type Size,
} from "../src/godview/pane-header/card-place";
import { createPaneHeader, type PaneHeader } from "../src/godview/pane-header/header-store";
import {
  headerRun,
  type MountedDeck,
  mountPaneHeader,
  quietPort,
  StillResizeObserver,
  scriptedChrome,
  unmountHeaders,
} from "./pane-header-fixture";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", StillResizeObserver);
});

afterEach(() => {
  unmountHeaders();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const OTHER = headerRun({ runtimeRunId: "run-2", sessionId: "pty-2" });

function mount(): MountedDeck & { header: PaneHeader } {
  const run = headerRun();
  const header = createPaneHeader(quietPort());
  header.follow(scriptedChrome(run, OTHER));
  return { ...mountPaneHeader(header, run, { other: OTHER }), header };
}

const press = (button: HTMLButtonElement | null | undefined): void => act(() => button?.click());

/** A key where the keyboard is; answers whether anything took it. */
function key(name: string, facts: KeyboardEventInit = {}): boolean {
  const event = new KeyboardEvent("keydown", {
    key: name,
    bubbles: true,
    cancelable: true,
    ...facts,
  });
  act(() => void document.activeElement?.dispatchEvent(event));
  return event.defaultPrevented;
}

const pointer = (at: Element): void =>
  act(() => void at.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true })));

describe("where it stands", () => {
  const deck = { width: 900, height: 600 };
  const card = { width: 340, height: 300 };

  it("under its button, 27 from its pane's top, over the pane below", () => {
    expect(cardPlace(deck, 0, 95, card, "under")).toEqual({ left: 95, top: 27 });
    expect(cardPlace(deck, 200, 455, card, "under")).toEqual({ left: 455, top: 227 });
  });

  it("over its button where there is no room under it, and in the whole deck with room at neither", () => {
    expect(cardRoom(600, 0, 300)).toEqual({ side: "under", most: 567 });
    expect(cardRoom(600, 267, 300)).toEqual({ side: "under", most: 300 });
    expect(cardRoom(600, 268, 300)).toEqual({ side: "under", most: 588 });
    expect(cardRoom(600, 308, 300)).toEqual({ side: "under", most: 588 });
    expect(cardRoom(600, 309, 300)).toEqual({ side: "over", most: 300 });
    // its foot stays 3 from its pane's top, however tall it is
    expect(cardPlace(deck, 400, 95, card, "over")).toEqual({ left: 95, top: 97 });
    expect(cardPlace(deck, 400, 95, { ...card, height: 120 }, "over").top).toBe(277);
  });

  it("never nearer than 6 to the deck's sides, and never past its foot", () => {
    expect(cardPlace(deck, 0, 5, card, "under").left).toBe(6);
    expect(cardPlace(deck, 0, 700, card, "under").left).toBe(900 - 340 - 6);
    expect(cardPlace(deck, 400, 95, card, "under").top).toBe(600 - 300 - 6);
    expect(cardPlace(deck, 200, 95, card, "over").top).toBe(6);
    // taller than its deck: it starts at the top, and its list scrolls
    expect(cardPlace({ width: 320, height: 200 }, 100, 40, card, "under")).toEqual({
      left: 6,
      top: 6,
    });
  });

  /** The card standing at `left`, and a row of it. */
  const at = (left: number, top = 160) => ({
    card: { left, top: 27, width: 340, height: 300 },
    row: { left: left + 6, top, width: 328, height: 32 },
  });

  it("a row's bubble stands beside the card where there is room, else under its row, else over it", () => {
    const place = (deck: Size, { card, row }: ReturnType<typeof at>) =>
      bubblePlace(deck, card, row, { width: 200, height: 48 });
    expect(place(deck, at(95))).toEqual({ left: 441, top: 152, side: "right", arrow: 24 });
    expect(place(deck, at(494))).toMatchObject({ left: 288, side: "left" });
    // it keeps to the deck, and its arrow to its row
    expect(place(deck, at(95, 0))).toMatchObject({ top: 8, arrow: 8 });
    const narrow = { width: 380, height: 300 };
    expect(place(narrow, at(20))).toEqual({ left: 26, top: 201, side: "under", arrow: 20 });
    expect(place(narrow, at(20, 250))).toMatchObject({ top: 193, side: "over" });
  });

  it("what is said of less than a row stands clear of the card too, and points at that", () => {
    const hatch = { left: 390, top: 74, width: 26, height: 22 };
    const bubble = { width: 170, height: 32 };
    expect(bubblePlace(deck, at(95).card, hatch, bubble)).toEqual({
      left: 441,
      top: 69,
      side: "right",
      arrow: 16,
    });
    expect(bubblePlace({ width: 450, height: 300 }, at(95).card, hatch, bubble)).toEqual({
      left: 272,
      top: 105,
      side: "under",
      arrow: 131,
    });
  });

  it("a list stands beside the card, by its row's top", () => {
    const place = ({ card, row }: ReturnType<typeof at>) =>
      bubblePlace(deck, card, row, { width: 300, height: 200 }, true);
    expect(place(at(95))).toMatchObject({ left: 443, top: 154, side: "right" });
    expect(place(at(494))).toMatchObject({ left: 186, side: "left" });
    expect(place(at(95, 500)).top).toBe(392);
  });

  it("a list is never larger than its place: the wider side of the card, or where neither will do, over or under its row", () => {
    const room = (deck: Size, { card, row }: ReturnType<typeof at>) => listRoom(deck, card, row);
    expect(room(deck, at(95))).toEqual({ width: 449, height: 584 });
    expect(room(deck, at(544))).toEqual({ width: 528, height: 584 });
    // no side has 200 for it
    const narrow = { width: 640, height: 460 };
    expect(room(narrow, at(95))).toEqual({ width: 624, height: 251 });
    const low = at(95, 320);
    const most = room(narrow, low);
    expect(most).toEqual({ width: 624, height: 303 });
    // as large as that, it still stands clear of its row and inside the deck
    expect(bubblePlace(narrow, low.card, low.row, most, true)).toMatchObject({
      left: 8,
      top: 8,
      side: "over",
    });
  });

  /** A deck of 600, a pane in it whose top is `paneTop`, and a card as tall as `at.height`, all laid out. */
  function laidOut(paneTop: number, at: { height: number; deck: number }) {
    let moved: (() => void) | undefined;
    vi.stubGlobal(
      "ResizeObserver",
      class extends StillResizeObserver {
        constructor(told: () => void) {
          super();
          moved = told;
        }
      },
    );
    const deckOf = mount();
    const within = (element: HTMLElement) => element.className === "vf-header-contents";
    const boxes = new Map<Element, DOMRect>([
      [deckOf.pane, new DOMRect(110, 40 + paneTop, 500, 200)],
      [deckOf.button("context") as Element, new DOMRect(190, 44 + paneTop, 40, 18)],
    ]);
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      return boxes.get(this) ?? new DOMRect(100, 40, 900, at.deck);
    });
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return within(this) ? 340 : 900;
    });
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return within(this) ? at.height : at.deck;
    });
    press(deckOf.button("context"));
    return {
      ...deckOf,
      style: () => deckOf.card()?.style,
      buttonAt: (box: DOMRect) => boxes.set(deckOf.button("context") as Element, box),
      moved: () => act(() => moved?.()),
    };
  }

  it("is measured in the deck, and follows its button and its contents", () => {
    const at = { height: 300, deck: 600 };
    const { style, buttonAt, moved } = laidOut(200, at);
    expect(style()?.left).toBe("90px");
    expect(style()?.top).toBe("227px");
    expect(style()?.height).toBe("300px");
    // a taller deck gives it more room, and moves nothing
    at.deck = 700;
    moved();
    expect(style()?.getPropertyValue("--most")).toBe("467px");
    at.deck = 600;
    moved();
    // a long list opened in it scrolls in the room under its button, and never pushes it over that
    at.height = 1400;
    moved();
    expect(style()?.height).toBe("367px");
    expect(style()?.getPropertyValue("--most")).toBe("367px");
    expect(style()?.top).toBe("227px");
    buttonAt(new DOMRect(150, 244, 40, 18));
    moved();
    expect(style()?.left).toBe("50px");
    // a narrow pane has dropped the button: the card keeps to its pane
    buttonAt(new DOMRect());
    moved();
    expect(style()?.left).toBe("10px");
  });

  it("chooses its side as it opens, for what it will hold, and again only when the deck changes size", () => {
    // it opens before its answer is in, and would have room under it as it is
    const at = { height: 90, deck: 600 };
    const { style, moved, card } = laidOut(380, at);
    expect(style()?.top).toBe("287px");
    expect(card()?.dataset.side).toBe("over");
    at.height = 280;
    moved();
    expect(style()?.top).toBe("97px");
    at.height = 1400;
    moved();
    expect(style()?.height).toBe("371px");
    expect(style()?.top).toBe("6px");
    // a long list says nothing of the side
    at.deck = 900;
    moved();
    expect(style()?.height).toBe("487px");
    expect(style()?.top).toBe("407px");
    expect(card()?.dataset.side).toBe("under");
  });
});

describe("the keyboard", () => {
  it("is the card's while it stands: Escape closes it, and the terminal hears only the next one", () => {
    const { button, card, input, heard } = mount();
    expect(document.activeElement).toBe(input);
    press(button("spend"));
    expect(card()?.getAttribute("role")).toBe("dialog");
    expect(card()?.getAttribute("aria-label")).toBe("Time and cost");
    expect(document.activeElement).toBe(card());
    expect(key("Escape")).toBe(true);
    expect(card()).toBeNull();
    expect(heard).toEqual([]);
    expect(document.activeElement).toBe(input);
    key("Escape");
    expect(heard).toEqual(["Escape"]);
  });

  it("no one listening at the window hears an Escape the card took", () => {
    const { button } = mount();
    press(button("context"));
    const late = vi.fn();
    window.addEventListener("keydown", late, true);
    key("Escape");
    window.removeEventListener("keydown", late, true);
    expect(late).not.toHaveBeenCalled();
  });

  it("Escape goes back a step, then closes", () => {
    const { button, card, header } = mount();
    press(button("context"));
    act(() => header.enter("mcp"));
    key("Escape");
    expect(header.open()).toMatchObject({ card: "context", into: [] });
    expect(card()).not.toBeNull();
    key("Escape");
    expect(card()).toBeNull();
  });

  it("goes with a swap, and from one pane's card to another's, and comes back to where it began", () => {
    const { button, card, input, other } = mount();
    press(button("model"));
    const first = card();
    press(button("context"));
    // the same card, so it slides; it doesn't open again
    expect(card()).toBe(first);
    expect(document.activeElement).toBe(first);
    press(other?.button("context"));
    expect(document.querySelectorAll(".vf-header-card")).toHaveLength(1);
    expect(card()).not.toBe(first);
    expect(document.activeElement).toBe(card());
    key("Escape");
    expect(document.activeElement).toBe(input);
  });

  it("opened from the keyboard, it goes back to its button", () => {
    const { button } = mount();
    button("model")?.focus();
    press(button("model"));
    key("Escape");
    expect(document.activeElement).toBe(button("model"));
  });

  it("an Escape elsewhere is not the card's", () => {
    const { button, card } = mount();
    press(button("model"));
    const field = document.body.appendChild(document.createElement("input"));
    // a field beside the deck that kept the card's keyboard quiet
    const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    act(() => void field.dispatchEvent(event));
    field.remove();
    expect(event.defaultPrevented).toBe(false);
    expect(card()).not.toBeNull();
  });
});

describe("what closes it", () => {
  it("its own button, and a press outside; a press in it doesn't", () => {
    const { button, card, pane } = mount();
    press(button("model"));
    pointer(card() as Element);
    expect(card()).not.toBeNull();
    pointer(pane);
    expect(card()).toBeNull();
    press(button("model"));
    pointer(button("model") as Element);
    press(button("model"));
    expect(card()).toBeNull();
  });

  it("not the second press of a double-click, on the place that a card grown shorter has just left", () => {
    const { button, card } = mount();
    press(button("context"));
    const was = card()?.previousElementSibling as HTMLElement;
    // it stands where the card does, and leaves half a second after it
    expect(was.className).toBe("vf-header-was");
    expect(card()?.style.top).not.toBe("");
    for (const of of ["left", "top", "height"] as const) {
      expect(was.style[of]).toBe(card()?.style[of]);
    }
    const css = readFileSync(join(__dirname, "../src/godview/pane-header/pane-header.css"), "utf8");
    expect(css).toMatch(
      /\.vf-header-was \{\s*transition-delay: 500ms;\s*transition-property: top, height;\s*\}/u,
    );
    const keyboard = document.activeElement;
    pointer(was);
    const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true, detail: 2 });
    act(() => void was.dispatchEvent(down));
    expect(down.defaultPrevented).toBe(true);
    expect(card()).not.toBeNull();
    expect(document.activeElement).toBe(keyboard);
  });

  it("the keyboard landing in a terminal", () => {
    const { button, card, other } = mount();
    press(button("model"));
    act(() => other?.input.focus());
    expect(card()).toBeNull();
    expect(document.activeElement).toBe(other?.input);
  });

  it("a zoom, its pane going, and the deck going", () => {
    const { button, card, header, render } = mount();
    for (const facts of [{ zoomedPaneId: "pane-2" }, { gone: true }, { active: false }]) {
      render(headerRun());
      press(button("model"));
      expect(card()).not.toBeNull();
      render(headerRun(), facts);
      expect(card()).toBeNull();
      expect(header.open()).toBeNull();
    }
  });
});
