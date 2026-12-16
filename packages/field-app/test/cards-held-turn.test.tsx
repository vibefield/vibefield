// @vitest-environment happy-dom
/**
 * A card picked up floats, turns toward the pointer and spins under a drag (DESIGN.md §8 "Picking one up"; §6 "The
 * hand", the turn, and "The inspect"; §5 "The lamp, live"; item 596; CF-D5 (a)): one loop of frames while it is up and the
 * window is seen, which writes the turn, the float and how brightly the lamp lights it, and renders nothing; put back it
 * straightens and the frames stop; under reduced motion there are none. The shipping CardsView from props, and the hand's
 * stylesheet. The lamp's own surface needs WebGL2, which this environment refuses: the card turns in its print's light,
 * as it does wherever the lamp cannot be lit.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, Profiler, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CardsView, type CardsViewProps } from "../src/frame/cards/CardsView";
import {
  CARD_H,
  CARD_W,
  CARDS_LINE_RIGHT,
  type Card,
  layoutCards,
  pictureCardOf,
  sessionCardOf,
  textCardOf,
} from "../src/frame/cards/cards-model";
import { heldCentre } from "../src/frame/cards/inspect/held-fit";
import { FLOAT, lampOn, normalOf, SPIN } from "../src/frame/cards/lamp/turn";
import { TURN_PROPS } from "../src/frame/cards/lamp/use-held-turn";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CARDS_CSS = readFileSync(join(process.cwd(), "src/frame/cards/cards.css"), "utf8");

/** A rule's body in the hand's stylesheet: the first rule written with exactly this selector. */
function rule(selector: string): string {
  const from = CARDS_CSS.indexOf(`${selector} {`);
  return from < 0 ? "" : CARDS_CSS.slice(from, CARDS_CSS.indexOf("}", from));
}

const WIN = { width: 1180, height: 780 } as const;
const NOW = 1_000_000;
const card = (id: string): Card =>
  textCardOf(`Words of ${id}.`, {
    id,
    origin: { view: "godview", place: "claude·2", how: "copy" },
    at: NOW - 120_000,
  });
const CARDS = ["a", "b", "c"].map(card);
const REST = layoutCards(CARDS.length, WIN, CARDS_LINE_RIGHT);
const UP = { card: CARDS[1] as Card, phase: "up" as const };

let root: Root | null = null;
let container: HTMLElement | null = null;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
});

afterEach(() => {
  if (root !== null) act(() => root?.unmount());
  root = null;
  container?.remove();
  container = null;
  vi.useRealTimers();
});

function props(over: Partial<CardsViewProps> = {}): CardsViewProps {
  return {
    cards: CARDS,
    layout: REST,
    lifts: REST.slots.map(() => 0),
    reached: -1,
    raised: false,
    focus: -1,
    held: null,
    arriving: new Map(),
    carried: null,
    nudged: null,
    now: NOW,
    keys: "mac",
    reducedMotion: false,
    win: WIN,
    ...over,
  };
}

function mount(node: ReactElement): HTMLElement {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root?.render(node));
  return container;
}

const layerOf = (el: HTMLElement): HTMLElement => {
  const layer = el.querySelector<HTMLElement>(".vf-cards-held");
  if (layer === null) throw new Error("no held layer");
  // the layer fills the window: the pointer is measured in it
  layer.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width: WIN.width, height: WIN.height }) as DOMRect;
  return layer;
};
const turnOf = (el: HTMLElement): HTMLElement => {
  const turn = el.querySelector<HTMLElement>(".vf-cards-held .vf-cards-turn");
  if (turn === null) throw new Error("no turn");
  return turn;
};
const read = (el: HTMLElement, name: string): number =>
  Number(turnOf(el).style.getPropertyValue(name));

/** The pointer moved to a place in the window, and the frames that follow run for `ms`. */
function pointTo(el: HTMLElement, x: number, y: number, ms: number): void {
  const layer = layerOf(el);
  act(() => {
    layer.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: x, clientY: y }));
  });
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

const boxOf = (el: HTMLElement): HTMLElement => {
  const box = el.querySelector<HTMLElement>(".vf-cards-heldcard");
  if (box === null) throw new Error("no held card");
  return box;
};
/** Its float now, window px down. */
const floatOf = (el: HTMLElement): number =>
  Number.parseFloat(boxOf(el).style.translate.split(" ")[1] ?? "NaN");

function pass(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

/** A pointer event of one pointer, as the window sends it. */
function send(target: Element, type: string, x: number, y: number): void {
  act(() => {
    target.dispatchEvent(
      new PointerEvent(type, { bubbles: true, pointerId: 1, button: 0, clientX: x, clientY: y }),
    );
  });
}

/** A drag on the card from its middle, `across` and `down` px in steps of a frame, and let go at once. */
function drag(el: HTMLElement, across: number, down = 0): void {
  layerOf(el);
  const card = turnOf(el).querySelector(".vf-card") as Element;
  send(card, "pointerdown", 590, 398);
  for (let i = 1; i <= 6; i += 1) {
    pass(16);
    send(card, "pointermove", 590 + (across * i) / 6, 398 + (down * i) / 6);
  }
  send(card, "pointerup", 590 + across, 398 + down);
}

describe("a card picked up turns toward the pointer (DESIGN.md §8 'Picking one up')", () => {
  it("holds its face and its printed back in one turning space, the card's own", () => {
    const el = mount(<CardsView {...props({ held: UP })} />);
    const turn = el.querySelector(".vf-cards-heldcard > .vf-cards-turn");
    expect(turn?.querySelector(":scope > .vf-card[data-held]")).not.toBeNull();
    expect(turn?.querySelector(":scope > .vf-card-back")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("turns toward the pointer on its spring: up and right for a pointer at the window's top right", () => {
    const el = mount(<CardsView {...props({ held: UP })} />);
    pointTo(el, WIN.width, 0, 1000);
    expect(read(el, TURN_PROPS.x)).toBeCloseTo(0.3, 3);
    expect(read(el, TURN_PROPS.y)).toBeCloseTo(0.42, 3);
    // and the lamp lights it as the press's diffuse says for a card turned so
    expect(read(el, TURN_PROPS.lamp)).toBeCloseTo(lampOn(normalOf({ x: 0.3, y: 0.42 }), false), 3);
  });

  it("is on its way after a few frames, never there at once", () => {
    const el = mount(<CardsView {...props({ held: UP })} />);
    pointTo(el, WIN.width, 0, 50);
    const soon = read(el, TURN_PROPS.y);
    expect(soon).toBeGreaterThan(0.02);
    expect(soon).toBeLessThan(0.4);
  });

  it("turns from the card's own middle: a pointer on it asks for no turn", () => {
    const el = mount(<CardsView {...props({ held: UP })} />);
    const centre = heldCentre(WIN);
    pointTo(el, WIN.width, 0, 1000);
    pointTo(el, centre.x + CARD_W / 2, centre.y + CARD_H / 2, 1000);
    expect(read(el, TURN_PROPS.x)).toBeCloseTo(0, 3);
    expect(read(el, TURN_PROPS.y)).toBeCloseTo(0, 3);
    expect(read(el, TURN_PROPS.lamp)).toBeCloseTo(1, 3);
  });

  it("straightens when the pointer leaves the window, and only sways", () => {
    const el = mount(<CardsView {...props({ held: UP })} />);
    pointTo(el, 0, WIN.height, 1000);
    expect(read(el, TURN_PROPS.y)).toBeCloseTo(-0.42, 3);
    act(() => {
      layerOf(el).dispatchEvent(
        new MouseEvent("pointerout", { bubbles: true, relatedTarget: null }),
      );
    });
    pass(1000);
    let most = 0;
    for (let i = 0; i < 70; i += 1) {
      pass(100);
      most = Math.max(most, Math.abs(read(el, TURN_PROPS.y)));
      expect(Math.abs(read(el, TURN_PROPS.x))).toBeLessThan(0.001);
    }
    expect(most).toBeGreaterThan(FLOAT.sway * 0.95);
    expect(most).toBeLessThan(FLOAT.sway * 1.05);
  });

  it("stands at a still's pose at once, with no frames: there the pointer moves nothing (the catalog's)", () => {
    const pose = { x: -0.2, y: 0.3 };
    const el = mount(<CardsView {...props({ held: { ...UP, pose } })} />);
    expect(read(el, TURN_PROPS.x)).toBeCloseTo(-0.2, 4);
    expect(read(el, TURN_PROPS.y)).toBeCloseTo(0.3, 4);
    expect(read(el, TURN_PROPS.lamp)).toBeCloseTo(lampOn(normalOf(pose), false), 3);
    expect(vi.getTimerCount()).toBe(0);
    pointTo(el, WIN.width, 0, 1000);
    expect(read(el, TURN_PROPS.y)).toBeCloseTo(0.3, 4);
    expect(floatOf(el)).toBe(0);
  });
});

describe("it floats (DESIGN.md §6 'The inspect')", () => {
  it("rises first and falls, 4.5 px each way, never leaving its place", () => {
    const el = mount(<CardsView {...props({ held: UP })} />);
    pass(900);
    expect(floatOf(el)).toBeCloseTo(-FLOAT.rise, 0);
    pass(1800);
    expect(floatOf(el)).toBeCloseTo(FLOAT.rise, 0);
    // its flight is the box's own transform, which the float never touches
    const numbers = boxOf(el)
      .style.transform.match(/[\d.]+/gu)
      ?.map(Number);
    expect(numbers).toEqual([530, 314, 2.4]);
  });

  it("renders nothing a frame: the loop writes the card, and React is not asked", () => {
    let renders = 0;
    const el = mount(
      <Profiler id="held" onRender={() => (renders += 1)}>
        <CardsView {...props({ held: UP })} />
      </Profiler>,
    );
    pass(600);
    const before = renders;
    pointTo(el, 900, 200, 1000);
    expect(read(el, TURN_PROPS.y)).toBeGreaterThan(0.1);
    expect(renders).toBe(before);
  });

  it("asks for no frame while the window is not seen, and goes on from where it was once it is", () => {
    const el = mount(<CardsView {...props({ held: UP })} />);
    pass(900);
    const seen = (state: DocumentVisibilityState): void => {
      Object.defineProperty(document, "visibilityState", { value: state, configurable: true });
      act(() => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
    };
    try {
      const at = floatOf(el);
      seen("hidden");
      expect(vi.getTimerCount()).toBe(0);
      pass(60_000);
      expect(floatOf(el)).toBe(at);
      seen("visible");
      pass(16);
      expect(Math.abs(floatOf(el) - at)).toBeLessThan(0.5);
      expect(vi.getTimerCount()).toBe(1);
    } finally {
      Reflect.deleteProperty(document, "visibilityState");
    }
  });

  it("picked up in a window nobody sees, asks for its first frame once it is seen", () => {
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    try {
      mount(<CardsView {...props({ held: UP })} />);
      expect(vi.getTimerCount()).toBe(0);
      Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
      act(() => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      expect(vi.getTimerCount()).toBe(1);
    } finally {
      Reflect.deleteProperty(document, "visibilityState");
    }
  });

  it("put back, straightens and settles, and then asks for no more frames", () => {
    const el = mount(<CardsView {...props({ held: UP })} />);
    pointTo(el, 0, WIN.height, 1000);
    act(() => root?.render(<CardsView {...props({ held: { ...UP, phase: "home" } })} />));
    // most of it in the lead, before the card leaves
    pass(140);
    expect(Math.abs(read(el, TURN_PROPS.y))).toBeLessThan(0.2);
    expect(Math.abs(floatOf(el))).toBeLessThan(0.3);
    pass(1000);
    expect(read(el, TURN_PROPS.x)).toBe(0);
    expect(read(el, TURN_PROPS.y)).toBe(0);
    expect(floatOf(el)).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    // home, it answers the pointer no more
    pointTo(el, WIN.width, 0, 1000);
    expect(read(el, TURN_PROPS.y)).toBe(0);
  });
});

describe("a drag spins it (DESIGN.md §6 'The inspect')", () => {
  it("turns with the hand, runs on, and comes back face up", () => {
    const el = mount(<CardsView {...props({ held: UP })} />);
    pass(600);
    drag(el, 240);
    // the drag's own turn, less the turn toward the pointer, which lies flat in the hand
    const dragged = read(el, TURN_PROPS.y);
    expect(dragged).toBeGreaterThan(200 * SPIN.drag.y - 0.1);
    pass(150);
    expect(read(el, TURN_PROPS.y)).toBeGreaterThan(dragged + 0.5);
    pass(6000);
    // face up, turned only toward where the pointer was let go
    expect(Math.cos(read(el, TURN_PROPS.y))).toBeGreaterThan(0.9);
    expect(Math.abs(read(el, TURN_PROPS.y))).toBeLessThan(0.42);
  });

  it("is in the hand while the pointer holds it, wherever the pointer goes, and only then", () => {
    const el = mount(<CardsView {...props({ held: UP })} />);
    layerOf(el);
    const card = turnOf(el).querySelector(".vf-card") as Element;
    const captured = vi.fn();
    turnOf(el).setPointerCapture = captured;
    expect(turnOf(el).hasAttribute("data-grabbed")).toBe(false);
    send(card, "pointerdown", 590, 398);
    expect(captured).toHaveBeenCalledWith(1);
    expect(turnOf(el).hasAttribute("data-grabbed")).toBe(true);
    send(card, "pointerup", 590, 398);
    expect(turnOf(el).hasAttribute("data-grabbed")).toBe(false);
    expect(rule(".vf-cards-turn")).toContain("cursor: grab;");
    expect(CARDS_CSS).toMatch(/\.vf-cards-turn\[data-grabbed\] > \* \{\s*cursor: grabbing;/u);
  });

  it("a press that does not move does nothing: the card neither turns nor goes back", () => {
    const onPutBack = vi.fn();
    const el = mount(<CardsView {...props({ held: UP, onPutBack })} />);
    pointTo(el, 590, 398, 1000);
    const card = turnOf(el).querySelector(".vf-card") as Element;
    send(card, "pointerdown", 590, 398);
    send(card, "pointerup", 590, 398);
    act(() => {
      card.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    pass(1000);
    expect(onPutBack).not.toHaveBeenCalled();
    expect(read(el, TURN_PROPS.y)).toBeCloseTo(0, 2);
  });

  it("put back with its back up, it is face up by the time it is home", () => {
    const el = mount(<CardsView {...props({ held: UP })} />);
    drag(el, 280);
    act(() => root?.render(<CardsView {...props({ held: { ...UP, phase: "home" } })} />));
    pass(580);
    expect(Math.cos(read(el, TURN_PROPS.y))).toBeGreaterThan(0.99);
  });
});

describe("under reduced motion (M6)", () => {
  it("never floats, turns nor spins, and asks for no frame", () => {
    const el = mount(<CardsView {...props({ held: UP, reducedMotion: true })} />);
    expect(vi.getTimerCount()).toBe(0);
    pointTo(el, WIN.width, 0, 1000);
    drag(el, 240);
    pass(1000);
    expect(read(el, TURN_PROPS.x)).toBe(0);
    expect(read(el, TURN_PROPS.y)).toBe(0);
    expect(read(el, TURN_PROPS.lamp)).toBeCloseTo(1, 3);
    expect(floatOf(el)).toBe(0);
    expect(turnOf(el).hasAttribute("data-grabbed")).toBe(false);
    expect(rule('.vf-cards-held[data-motion="reduced"] .vf-cards-turn')).toContain(
      "transform: none;",
    );
  });
});

describe("a lamp is its card's own (DESIGN.md §5: no canvas stands over the window)", () => {
  const printed = (run: () => void): void => {
    document.documentElement.setAttribute("data-vf-card-print", "ready");
    try {
      run();
    } finally {
      // the card goes first: the root's print leaving is heard, and nothing here is left to hear it
      act(() => root?.unmount());
      root = null;
      document.documentElement.removeAttribute("data-vf-card-print");
    }
  };

  it("stands inside the side it lights: on the stock at once, under the face; over the back the first time it comes by", () => {
    printed(() => {
      const el = mount(<CardsView {...props({ held: UP })} />);
      expect(el.querySelectorAll(".vf-card-ground")).toHaveLength(1);
      expect(el.querySelector(".vf-cards-turn .vf-card-stock > .vf-card-ground")).not.toBeNull();
      expect(el.querySelector(".vf-card-lamp")).toBeNull();
      drag(el, 240);
      pass(100);
      expect(el.querySelector(".vf-cards-turn > .vf-card-back > .vf-card-lamp")).not.toBeNull();
      // it stays, for the next time round
      pass(6000);
      expect(el.querySelectorAll(".vf-card-lamp, .vf-card-ground")).toHaveLength(2);
      // and no surface of the lamp's anywhere but inside a place
      for (const canvas of el.querySelectorAll("canvas"))
        expect(canvas.closest(".vf-card-lamp, .vf-card-ground")).not.toBeNull();
    });
  });

  it("lies over a picture alone, whose gloss is its own, and on no other front", () => {
    const picture = pictureCardOf(
      { title: "Snapshot", src: "data:image/png;base64,", width: 200, height: 120 },
      { id: "p", origin: { view: "canvas", how: "snapshot" }, at: NOW },
    );
    printed(() => {
      const el = mount(<CardsView {...props({ held: { card: picture, phase: "up" } })} />);
      expect(el.querySelector(".vf-cards-turn .vf-card-picture > .vf-card-lamp")).not.toBeNull();
      expect(el.querySelector(".vf-card-ground")).toBeNull();
    });
  });

  it("on the film and the night its light is the ground's, drawn under the face and never over it", () => {
    const agent = sessionCardOf(
      { who: "agent", handle: "claude·2", run: "run-1" },
      { id: "b", origin: { view: "godview", how: "copy" }, at: NOW },
    );
    printed(() => {
      const el = mount(<CardsView {...props({ held: { card: agent, phase: "up" } })} />);
      expect(el.querySelector(".vf-cards-turn .vf-card-stock > .vf-card-ground")).not.toBeNull();
      expect(el.querySelector(".vf-cards-turn > .vf-card .vf-card-lamp")).toBeNull();
    });
  });

  it("lights none where WebGL2 is refused: the card keeps its print and its still gloss", () => {
    printed(() => {
      const el = mount(<CardsView {...props({ held: UP })} />);
      const place = el.querySelector(".vf-cards-turn .vf-card-stock > .vf-card-ground");
      expect(place).not.toBeNull();
      expect(place?.querySelector("canvas")).toBeNull();
      expect(turnOf(el).hasAttribute("data-lit")).toBe(false);
    });
  });

  it("is not wanted until the stock has printed, nor under reduced motion", () => {
    const el = mount(<CardsView {...props({ held: UP })} />);
    expect(el.querySelector(".vf-card-lamp, .vf-card-ground")).toBeNull();
    printed(() => {
      act(() => root?.render(<CardsView {...props({ held: UP, reducedMotion: true })} />));
      expect(el.querySelector(".vf-card-lamp, .vf-card-ground")).toBeNull();
    });
  });
});

describe("the turn and the lamp in the hand's stylesheet (DESIGN.md §8; §5 'The lamp, live')", () => {
  it("turns about its upright, then its level, by the layer's two numbers, seen from 1000", () => {
    const turn = rule(".vf-cards-turn");
    expect(turn).toContain("rotateY(calc(var(--vf-cards-turn-y, 0) * 1rad))");
    expect(turn).toContain("rotateX(calc(var(--vf-cards-turn-x, 0) * 1rad))");
    expect(turn).toContain("transform-style: preserve-3d;");
    expect(rule(".vf-cards-heldcard")).toContain("perspective: 1000px;");
    // a spring's, written a frame at a time: never a transition
    expect(turn).not.toContain("transition");
    expect(TURN_PROPS).toEqual({
      x: "--vf-cards-turn-x",
      y: "--vf-cards-turn-y",
      lamp: "--vf-cards-lamp",
    });
  });

  it("brightens and darkens its back, as its face, by the lamp's light on it, times the night's dim", () => {
    // …and never under the floor that keeps its words read turned from the lamp (item 613)
    const lit =
      "filter: brightness(max(var(--vf-card-light-floor), var(--vf-card-dim) * var(--vf-cards-lamp, 1)));";
    expect(rule(".vf-card-back")).toContain(lit);
  });

  it("cuts the lamp to what it lies over, and keeps it from the pointer", () => {
    const lamp = rule(".vf-card-lamp");
    expect(lamp).toContain("inset: 0;");
    expect(lamp).toContain("border-radius: inherit;");
    expect(lamp).toContain("overflow: hidden;");
    expect(lamp).toContain("pointer-events: none;");
    // lit, the stock's own still gloss steps aside
    expect(rule(".vf-cards-turn[data-lit] .vf-card-gloss")).toContain("opacity: 0;");
  });
});
