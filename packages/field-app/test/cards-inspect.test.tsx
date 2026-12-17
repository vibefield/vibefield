// @vitest-environment happy-dom
/**
 * The inspect (CF-D4 (a) and CF-D5 (a); DESIGN.md §8 "Picking one up", §6 "The inspect"): a card picked up over the quiet
 * window, told as its flight ends — a callout for each mark, joined to its pip by a line laid in the card's own frame, its
 * maker's word, and Remove and Done; a mark and its callout lit as one; a live session's picture the host's; what gives
 * way in a narrow window; the whole of it for a reader; and its printed back, its own side, which a spin alone shows (§5
 * "the press"). The shipping CardsView from props, and the hand's stylesheets.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CARD_FIXTURES } from "../src/design-system/CardsPreview";
import { CardsView, type CardsViewProps } from "../src/frame/cards/CardsView";
import { CARDS_LINE_RIGHT, type Card, layoutCards } from "../src/frame/cards/cards-model";
import { pipAt } from "../src/frame/cards/face/mark-row";
import { HELD_SCALE } from "../src/frame/cards/inspect/held-fit";
import { markWords } from "../src/frame/cards/inspect/inspect-words";
import { seenAt } from "../src/frame/cards/inspect/leaders";
import { handLines, shownWhole } from "../src/frame/cards/inspect/pictures";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CARDS_CSS = readFileSync(join(process.cwd(), "src/frame/cards/cards.css"), "utf8");
const INSPECT_CSS = readFileSync(
  join(process.cwd(), "src/frame/cards/inspect/inspect.css"),
  "utf8",
);
const TOKENS = readFileSync(join(process.cwd(), "../design-kit/src/tokens.css"), "utf8");

/** A rule's body in a stylesheet: the first rule written with exactly this selector. */
function rule(selector: string, css = CARDS_CSS): string {
  const from = css.indexOf(`${selector} {`);
  return from < 0 ? "" : css.slice(from, css.indexOf("}", from));
}

const WIN = { width: 1180, height: 780 } as const;
const by = (id: string): Card => {
  const card = CARD_FIXTURES.find((each) => each.id === id);
  if (card === undefined) throw new Error(`no fixture ${id}`);
  return card;
};
const NOTE = by("fx-note");
const CARDS = [by("fx-text"), NOTE, by("fx-agent"), by("fx-vela")];
const layoutIn = (win: { width: number; height: number }) =>
  layoutCards(CARDS.length, win, CARDS_LINE_RIGHT);
const up = (card: Card = NOTE) => ({ card, phase: "up" as const });

let root: Root | null = null;
let container: HTMLElement | null = null;

beforeEach(() => {
  vi.useFakeTimers({
    toFake: [
      "requestAnimationFrame",
      "cancelAnimationFrame",
      "performance",
      "setTimeout",
      "clearTimeout",
    ],
  });
});

afterEach(() => {
  if (root !== null) act(() => root?.unmount());
  root = null;
  container?.remove();
  container = null;
  vi.useRealTimers();
});

function props(over: Partial<CardsViewProps> = {}): CardsViewProps {
  const win = over.win ?? WIN;
  return {
    cards: CARDS,
    layout: layoutIn(win),
    lifts: CARDS.map(() => 0),
    reached: -1,
    raised: false,
    focus: -1,
    held: up(),
    arriving: new Map(),
    carried: null,
    nudged: null,
    now: 1_000_000,
    keys: "mac",
    reducedMotion: false,
    win,
    ...over,
  };
}

function show(node: ReactElement): void {
  act(() => root?.render(node));
}
function mount(over: Partial<CardsViewProps> = {}): HTMLElement {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  show(<CardsView {...props(over)} />);
  const layer = container.querySelector<HTMLElement>(".vf-cards-held");
  if (layer === null) throw new Error("no held layer");
  const win = over.win ?? WIN;
  layer.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width: win.width, height: win.height }) as DOMRect;
  return layer;
}
function pass(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}
function point(target: Element, x: number, y: number): void {
  act(() => {
    target.dispatchEvent(
      new PointerEvent("pointermove", { bubbles: true, pointerId: 1, clientX: x, clientY: y }),
    );
  });
}
const callouts = (layer: HTMLElement): HTMLElement[] => [
  ...layer.querySelectorAll<HTMLElement>("[data-callout]"),
];
const callout = (layer: HTMLElement, face: string): HTMLElement => {
  const found = callouts(layer).find((each) => each.dataset.callout === face);
  if (found === undefined) throw new Error(`no callout ${face}`);
  return found;
};
/** Each ring's middle, as it is drawn over the window. */
const rings = (layer: HTMLElement): { x: number; y: number }[] =>
  [0, 1, 2, 3].flatMap((i) => {
    const ring = layer.querySelector(`[data-part="ring-${i}"]`)?.getAttribute("transform");
    const numbers = ring?.match(/-?[\d.]+/gu)?.map(Number);
    return numbers === undefined ? [] : [{ x: numbers[4] ?? 0, y: numbers[5] ?? 0 }];
  });

describe("a card picked up, over the quiet window", () => {
  it("blurs the window 14 under the bloom's veil, fading in 240ms, with a pool of light under the card", () => {
    const layer = mount();
    const scrim = rule(".vf-cards-scrim");
    expect(scrim).toContain("background: var(--vf-card-bloom-veil);");
    expect(scrim).toContain("backdrop-filter: blur(14px);");
    expect(scrim).toContain("transition: opacity 240ms ease;");
    const pool = layer.querySelector<HTMLElement>(".vf-card-inspect-pool");
    expect(pool?.style.left).toBe("590px");
    expect(pool?.style.top).toBe("398px");
    expect(pool?.getAttribute("aria-hidden")).toBe("true");
  });

  it("lays its face out as large as it is held and draws it down, so a turned card's small words are painted whole", () => {
    const turn = mount().querySelector<HTMLElement>(".vf-cards-turn");
    expect(turn?.style.getPropertyValue("--vf-cards-held-scale")).toBe(String(HELD_SCALE));
    const face = rule(".vf-cards-turn > .vf-card");
    expect(face).toContain("zoom: var(--vf-cards-held-scale);");
    expect(face).toContain("transform: scale(calc(1 / var(--vf-cards-held-scale)));");
    expect(face).toContain("transform-origin: 0 0;");
    // the turn is still about the middle of a card in its own units
    expect(rule(".vf-cards-turn")).toMatch(/width: 120px;\s*height: 168px;/u);
  });

  it("goes back for a press on the quiet window, and for none on the card, a callout or the maker's word", () => {
    const onPutBack = vi.fn();
    const layer = mount({ onPutBack });
    pass(600);
    for (const at of [".vf-card", ".vf-card-back", "[data-callout]", ".vf-card-inspect-word"]) {
      const el = layer.querySelector(at);
      act(() => {
        el?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });
    }
    expect(onPutBack).not.toHaveBeenCalled();
    act(() => layer.querySelector<HTMLElement>(".vf-cards-scrim")?.click());
    expect(onPutBack).toHaveBeenCalledTimes(1);
  });

  it("is told at 82% of its flight, on the flight's own timer, and not before", () => {
    const layer = mount();
    expect(layer.hasAttribute("data-told")).toBe(false);
    pass(450);
    expect(layer.hasAttribute("data-told")).toBe(false);
    pass(20);
    expect(layer.hasAttribute("data-told")).toBe(true);
    // each 10 from its left over 360 on the island curve, 70 after the one before
    expect(INSPECT_CSS).toContain(
      "vf-card-inspect-in 360ms var(--vf-ease-island) calc(var(--vf-inspect-k) * 70ms) both",
    );
    expect(callouts(layer).map((each) => each.style.getPropertyValue("--vf-inspect-k"))).toEqual([
      "0",
      "1",
    ]);
    // put back, they leave in 120, inside the card's 140 lead
    show(<CardsView {...props({ held: { ...up(), phase: "home" } })} />);
    expect(layer.hasAttribute("data-told")).toBe(true);
    expect(rule('.vf-cards-held:not([data-phase="up"]) .vf-card-inspect', INSPECT_CSS)).toContain(
      "transition: opacity 120ms ease;",
    );
    // picked up again before it was home, it flies and is told afresh
    show(<CardsView {...props()} />);
    expect(layer.hasAttribute("data-told")).toBe(false);
  });

  it("is told at once under reduced motion, all of it in one fade", () => {
    const layer = mount({ reducedMotion: true });
    pass(0);
    expect(layer.hasAttribute("data-told")).toBe(true);
    expect(INSPECT_CSS).toMatch(
      /\[data-motion="reduced"\]\[data-told\][^}]*animation: vf-card-inspect-fade 120ms ease both;/u,
    );
  });
});

describe("each mark is told by a callout, joined to its pip", () => {
  it("has one for each face: its name, its picture and its line, the last mark's the highest", () => {
    const layer = mount();
    expect(callouts(layer).map((each) => each.dataset.callout)).toEqual(["live", "words"]);
    const live = callout(layer, "live");
    expect(live.querySelector(".vf-card-inspect-name")?.textContent).toBe("Live");
    expect(live.querySelector(".vf-card-inspect-says")?.textContent).toBe(
      "An agent works on it · 5 tools",
    );
    expect(live.querySelector(".vf-card-inspect-mat img")).not.toBeNull();
    const words = callout(layer, "words");
    // a note's, in its own hand: blank here, since a DOM with no font loader has none to write with
    const slip = words.querySelector<HTMLElement>(".vf-card-inspect-slip");
    expect(slip?.querySelector(".vf-hand-words")).not.toBeNull();
    expect(slip?.style.getPropertyValue("--vf-inspect-paper")).toBe("var(--vf-stock-note)");
    expect(Number.parseFloat(words.style.top)).toBeLessThan(Number.parseFloat(live.style.top));
    const word = layer.querySelector(".vf-card-inspect-word");
    expect(word?.textContent).toBe("Note Card");
    expect(word?.querySelector("b")?.textContent).toBe("Note");
  });

  it("lays each ring on its pip in the card's own frame, as the card floats and turns", () => {
    const layer = mount();
    const turn = layer.querySelector<HTMLElement>(".vf-cards-turn");
    const box = layer.querySelector<HTMLElement>(".vf-cards-heldcard");
    const standing = () => ({
      middle: { x: 590, y: 398 + Number.parseFloat(box?.style.translate.split(" ")[1] ?? "") },
      scale: 2.4,
      turn: {
        x: Number(turn?.style.getPropertyValue("--vf-cards-turn-x")),
        y: Number(turn?.style.getPropertyValue("--vf-cards-turn-y")),
      },
    });
    const ticks: [number, number, number][] = [
      [590, 398, 700],
      [1180, 0, 48],
      [1180, 0, 600],
      [0, 780, 32],
    ];
    for (const [x, y, ms] of ticks) {
      point(layer, x, y);
      pass(ms);
      const pose = standing();
      rings(layer).forEach((ring, i) => {
        const pip = seenAt(pipAt(i, 2), pose);
        expect(Math.hypot(ring.x - pip.x, ring.y - pip.y)).toBeLessThan(0.2);
      });
    }
    expect(rings(layer)).toHaveLength(2);
  });

  it("draws a line in the inspect's ink over the window and in the card's own over the card", () => {
    const layer = mount();
    const svg = layer.querySelector(".vf-card-inspect-lines");
    expect(svg?.getAttribute("aria-hidden")).toBe("true");
    const [over, on] = [...(svg?.querySelectorAll<SVGGElement>(":scope > g") ?? [])];
    expect(over?.style.getPropertyValue("--vf-inspect-line")).toBe("");
    expect(on?.style.getPropertyValue("--vf-inspect-line")).toBe("var(--vf-stock-note-ink)");
    expect(over?.querySelectorAll("[data-mark]")).toHaveLength(2);
    expect(on?.querySelectorAll("[data-mark]")).toHaveLength(2);
  });
});

describe("what is told takes a press only while it is seen", () => {
  it("from the moment it is told until it starts to go: Remove, Done and the callouts alike", () => {
    // the second press of a double-click on a card in the middle lands where Remove comes to stand
    const takes = [...INSPECT_CSS.matchAll(/([^{}]+)\{[^{}]*pointer-events: auto;[^{}]*\}/gu)].map(
      ([, selector = ""]) => selector.replace(/\/\*[\s\S]*?\*\//gu, "").trim(),
    );
    expect(takes).toHaveLength(2);
    for (const selector of takes) {
      expect(selector).toContain("[data-told]");
      expect(selector).toContain('[data-phase="up"]');
    }
    expect(takes.some((selector) => selector.includes(".vf-card-inspect-foot"))).toBe(true);
    expect(rule(".vf-card-inspect", INSPECT_CSS)).toContain("pointer-events: none;");
    const layer = mount();
    expect(layer.hasAttribute("data-told")).toBe(false);
    pass(600);
    expect(layer.hasAttribute("data-told")).toBe(true);
    show(<CardsView {...props({ held: { ...up(), phase: "home" } })} />);
    expect(layer.dataset.phase).toBe("home");
    expect(layer.querySelector(".vf-card-inspect")?.hasAttribute("inert")).toBe(true);
  });
});

describe("a mark and its callout light as one", () => {
  it("whichever of them the pointer is on, asked once as it comes and once as it goes", () => {
    const onLight = vi.fn();
    const layer = mount({ onLight });
    pass(600);
    // the pips as the card stands under a pointer on the second
    const pose = { middle: { x: 590, y: 398 }, scale: 2.4, turn: { x: 0, y: 0 } };
    const pip = seenAt(pipAt(1, 2), pose);
    const card = layer.querySelector(".vf-cards-turn > .vf-card") as Element;
    point(card, pip.x, pip.y);
    point(card, pip.x + 1, pip.y);
    expect(onLight.mock.calls).toEqual([["words"]]);
    point(callout(layer, "live"), 100, 420);
    point(layer, 590, 398);
    expect(onLight.mock.calls).toEqual([["words"], ["live"], [null]]);
  });

  it("is lit while the rest, its maker's word with them, go quiet to 42%", () => {
    const layer = mount({ lit: "words" });
    expect(callout(layer, "words").hasAttribute("data-lit")).toBe(true);
    expect(callout(layer, "live").hasAttribute("data-quiet")).toBe(true);
    const marks = [...layer.querySelectorAll<SVGGElement>('[data-mark="words"]')];
    expect(marks.every((mark) => mark.hasAttribute("data-lit"))).toBe(true);
    expect(layer.querySelector('[data-mark="live"]')?.hasAttribute("data-quiet")).toBe(true);
    expect(layer.querySelector(".vf-card-inspect-word")?.hasAttribute("data-quiet")).toBe(true);
    expect(INSPECT_CSS.match(/opacity: 0\.42;/gu)).toHaveLength(2);
  });
});

describe("a live session's picture is the host's", () => {
  it("is asked for the session the card holds, and only while its card is up in the hand", () => {
    const livePicture = vi.fn((face: { who: string }) => <i data-live={face.who} />);
    const layer = mount({ held: up(by("fx-agent")), livePicture });
    expect(layer.querySelector('[data-callout="live"] [data-live="agent"]')).not.toBeNull();
    expect(livePicture.mock.calls.every(([face]) => face === by("fx-agent").faces[0])).toBe(true);
    livePicture.mockClear();
    show(<CardsView {...props({ held: null, livePicture })} />);
    expect(livePicture).not.toHaveBeenCalled();
  });

  it("without one, the session is told by its line alone", () => {
    const layer = mount({ held: up(by("fx-vela")) });
    expect(layer.querySelector(".vf-card-inspect-picture")?.children).toHaveLength(0);
    expect(layer.querySelector(".vf-card-inspect-says")?.textContent).toBe("Its thread in Chat");
  });
});

describe("where the window does not hold it all", () => {
  it("leaves the pictures under 900, and stands the card alone over its marks' names under 720", () => {
    const livePicture = vi.fn(() => <i />);
    const narrow = mount({ win: { width: 860, height: 780 }, livePicture });
    expect(narrow.querySelector(".vf-card-inspect-picture")).toBeNull();
    expect(narrow.querySelectorAll(".vf-card-inspect-says")).toHaveLength(2);
    act(() => root?.unmount());
    const alone = mount({ win: { width: 700, height: 780 }, livePicture });
    expect(alone.querySelector(".vf-card-inspect-lines")).toBeNull();
    expect(alone.querySelector(".vf-card-inspect-word")).toBeNull();
    const names = alone.querySelector<HTMLElement>(".vf-card-inspect-names");
    const shown = [...(names?.querySelectorAll(".vf-card-inspect-name") ?? [])];
    expect(shown.map((name) => name.textContent)).toEqual(["Live", "Its words"]);
  });
});

describe("to a reader", () => {
  it("is a dialog named by its card, its marks a list of whole sentences whatever is drawn", () => {
    for (const width of [1180, 860, 700]) {
      const layer = mount({ win: { width, height: 780 } });
      expect(layer.getAttribute("role")).toBe("dialog");
      expect(layer.getAttribute("aria-label")).toBe(NOTE.title);
      const list = layer.querySelector("ul");
      expect(list?.getAttribute("aria-label")).toBe("How it can be dealt");
      const items = [...(list?.querySelectorAll("li") ?? [])];
      expect(items.map((item) => item.querySelector(".sr-only")?.textContent)).toEqual(
        NOTE.faces.map((face) => markWords(NOTE, face).said),
      );
      expect(items.every((item) => item.querySelector('[aria-hidden="true"]') !== null)).toBe(true);
      act(() => root?.unmount());
    }
  });
});

describe("how a picture stands in its frame", () => {
  it("is cut to it where little is lost, and whole where its shape asks", () => {
    expect(shownWhole({ width: 960, height: 640 })).toBe(false);
    expect(shownWhole({ width: 1440, height: 900 })).toBe(false);
    // a note is square, a phone stands tall, a strip is long
    expect(shownWhole({ width: 400, height: 400 })).toBe(true);
    expect(shownWhole({ width: 440, height: 920 })).toBe(true);
    expect(shownWhole({ width: 1200, height: 200 })).toBe(true);
    expect(shownWhole({ width: 0, height: 0 })).toBe(true);
  });

  it("gives a note's slip the lines its words take, seven at the most", () => {
    expect(handLines("milk", 272)).toBe(1);
    expect(handLines("ask the framer about the big print before friday", 272)).toBe(2);
    expect(handLines("ask the framer about the big print before friday", 212)).toBe(3);
    expect(handLines("one\ntwo\nthree", 272)).toBe(3);
    expect(handLines("a word or two again ".repeat(60), 272)).toBe(7);
  });
});

describe("its back, which a spin alone shows (§5 'the press', the back Pressed and flat)", () => {
  it("is its own side half a turn round, each side hidden from behind", () => {
    expect(rule(".vf-cards-turn")).toContain("transform-style: preserve-3d;");
    expect(rule(".vf-cards-turn > .vf-card")).toContain("backface-visibility: hidden;");
    expect(rule(".vf-card-back")).toContain("backface-visibility: hidden;");
    expect(rule(".vf-card-back")).toContain("transform: rotateY(180deg);");
  });

  it("casts the card's own shadow from its back, and keeps the night's dim", () => {
    const back = rule(".vf-card-back");
    expect(back).toContain("box-shadow:");
    expect(back).toContain("var(--vf-card-shade)");
    expect(back).toContain("var(--vf-card-edge)");
    // the night's dim, times the lamp's light on a card picked up as it turns (§5 "The lamp, live"), and never under
    // the floor (item 613)
    expect(back).toContain(
      "filter: brightness(max(var(--vf-card-light-floor), var(--vf-card-dim) * var(--vf-cards-lamp, 1)));",
    );
    expect(back).toContain("border-radius: 6px;");
  });

  it("wears the back's own print once it is ready, and the flat back until then: its field and its rule, no mark", () => {
    expect(rule(':root[data-vf-card-print="ready"] .vf-card-back')).toContain(
      "var(--vf-card-print-back-held, var(--vf-card-print-back))",
    );
    expect(rule(".vf-card-back")).toContain("background: var(--vf-card-stock);");
    const field = rule(".vf-card-back::before");
    expect(field).toContain("inset: 5.5px;");
    expect(field).toContain("border-radius: 3.6px;");
    expect(field).toContain("background: var(--vf-card-back);");
    // the rule: a hairline of 0.32 centred 2.6 inside the field's edge
    expect(field).toContain("inset 0 0 0 2.44px var(--vf-card-back)");
    expect(field).toContain("inset 0 0 0 2.76px var(--vf-card-back-rule)");
    expect(rule(':root[data-vf-card-print="ready"] .vf-card-back::before')).toContain(
      "display: none;",
    );
    expect(TOKENS).toContain("--vf-card-back: #2d4824;");
    expect(TOKENS).toContain("--vf-card-back-rule: #eee4c8;");
  });
});
