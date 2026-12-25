// @vitest-environment happy-dom
/**
 * SA-7 (2026-12-24) — THE GLASS A SPARK'S CHAT STANDS IN OVER ANY VIEW (frame/sparks/SmallChatShell.tsx; DESIGN.md §8
 * "A spark's chat, over any view"), whatever chat it holds: when that is in reach, which star it opens out of, and that
 * no key pressed in it is the desk's. How it looks and moves is its stylesheet's, read here rule by rule. Who hangs it
 * from the row, and who has the caret, is sparks-anywhere.test's.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { keyboardClaimOf } from "@vibecook/ice/dom";
import type { SparkId, SparkSummary } from "@vibefield/contracts";
import { act, type ReactElement, useLayoutEffect, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SparkName } from "../src/chat/SparkName";
import { type SparkEntry, sparkEntriesOf } from "../src/chat/spark-status";
import {
  SmallChatShell,
  type SmallChatShellProps,
  smallChatSeat,
} from "../src/frame/sparks/SmallChatShell";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "src");
const idOf = (name: string): SparkId => `sp-${name.toLowerCase()}0001`;
const starsOf = (...names: string[]): { readonly spark: SparkId }[] =>
  names.map((name) => ({ spark: idOf(name) }));
const ROW = starsOf("Vela", "Juno", "Kiwi");
const nothing = (): void => undefined;

let root: Root | null = null;
let host: HTMLElement;
/** Every time the glass is stood at a star with no motion, to grow from there. */
let starts: MutationObserver;
const offs: (() => void)[] = [];

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  // the open chat's place, in a window 1280 by 800
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.matches(".vf-small-chat-shell")
      ? new DOMRect(824, 56, 440, 640)
      : new DOMRect(0, 0, 0, 0);
  });
  starts = new MutationObserver(nothing);
  starts.observe(host, { subtree: true, attributes: true, attributeOldValue: true });
});
afterEach(() => {
  act(() => root?.unmount());
  starts.disconnect();
  for (const off of offs.splice(0)) off();
  vi.restoreAllMocks();
  vi.useRealTimers();
  document.body.replaceChildren();
});

/** Whether what stands in it was in reach as it was told that it is open, commit by commit. */
let told: { open: boolean; reach: boolean }[] = [];
function Inside({ open }: { open: boolean }): ReactElement {
  const words = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    told.push({ open, reach: words.current?.closest("[inert]") === null });
  }, [open]);
  return (
    <div ref={words}>
      <p>What was said.</p>
      <textarea aria-label="Message" />
    </div>
  );
}

let props: SmallChatShellProps;
/** Draws it as the last time but for `over`. */
function show(over: Partial<SmallChatShellProps> = {}): void {
  props = { ...props, ...over };
  act(() => root?.render(<SmallChatShell {...props} />));
}
beforeEach(() => {
  told = [];
  props = {
    name: "Vela",
    spark: idOf("Vela"),
    stars: ROW,
    open: true,
    from: null,
    onFold: vi.fn(),
    children: <Inside open />,
  };
});

const find = <E extends HTMLElement = HTMLElement>(selector: string): E => {
  const found = host.querySelector<E>(selector);
  if (found === null) throw new Error(`no ${selector}`);
  return found;
};
const glass = (): HTMLElement => find("section");
const field = (): HTMLTextAreaElement => find<HTMLTextAreaElement>("textarea");
/** How often the glass was stood at a star since the last ask. */
const started = (): number =>
  starts
    .takeRecords()
    .filter(({ attributeName, oldValue }) => attributeName === "data-start" && oldValue === null)
    .length;
/** Where it started from, from its place's own corner: its top, its right side, its size; "" where it says none. */
const startBox = (): string[] =>
  ["top", "right", "width", "height"].map((side) =>
    glass().style.getPropertyValue(`--vf-small-chat-from-${side}`),
  );
/** A key pressed on `on`, and whether something took it. */
function key(name: string, on: Element, over: KeyboardEventInit = {}): boolean {
  const event = new KeyboardEvent("keydown", {
    key: name,
    bubbles: true,
    cancelable: true,
    ...over,
  });
  act(() => void on.dispatchEvent(event));
  return event.defaultPrevented;
}

describe("the glass", () => {
  it("is named for its spark's chat, and is only a box while nobody knows the spark yet", () => {
    show();
    expect(glass().getAttribute("aria-label")).toBe("Vela's chat");
    show({ name: null });
    expect(glass().hasAttribute("aria-label")).toBe(false);
  });

  it("keeps the chat mounted while it is folded, out of reach, and has it in reach in the very commit it opens in", () => {
    show();
    const chat = field();
    field().value = "half a mess";
    expect(glass().hasAttribute("data-open")).toBe(true);
    show({ open: false, children: <Inside open={false} /> });
    expect(field()).toBe(chat);
    expect(field().value).toBe("half a mess");
    expect(glass().hasAttribute("data-open")).toBe(false);
    show({ open: true, children: <Inside open /> });
    expect(field()).toBe(chat);
    expect(told).toEqual([
      { open: true, reach: true },
      { open: false, reach: false },
      { open: true, reach: true },
    ]);
  });

  it("is out of reach under Settings, and stays on the screen", () => {
    show({ under: true });
    expect(glass().hasAttribute("inert")).toBe(true);
    expect(glass().hasAttribute("data-open")).toBe(true);
    show({ under: false });
    expect(glass().hasAttribute("inert")).toBe(false);
  });
});

describe("the star it opens out of", () => {
  /** A star of 34 on the desk, at 400, 300. */
  const DESK = { x: 400, y: 300, width: 34, height: 34 };

  it("is the one pressed, wherever it stood in the window", () => {
    show({ from: DESK });
    expect(started()).toBe(1);
    expect(glass().hasAttribute("data-start")).toBe(false);
    // 244 under the place's top; its right side at 434, which is 830 in from the place's own at 1264
    expect(startBox()).toEqual(["244px", "830px", "34px", "34px"]);
  });

  it("is where the browser finds the glass before it opens, or there would be nothing to glide from", () => {
    const looks: boolean[] = [];
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(() => {
      looks.push(glass().hasAttribute("data-start"));
      return 440;
    });
    show({ from: DESK });
    expect(looks).toEqual([true]);
  });

  it("is the spark's own in the row where nothing on the screen was pressed, whatever was pressed the last time", () => {
    vi.useFakeTimers();
    show({ from: DESK });
    show({ open: false });
    vi.advanceTimersByTime(600);
    started();
    show({ open: true, from: null });
    expect(started()).toBe(1);
    expect(startBox()).toEqual(["", "", "", ""]);
  });

  it("is nobody's when another star is pressed over an open chat: the spark changes in place", () => {
    show({ from: DESK });
    const chat = field();
    started();
    show({ name: "Juno", spark: idOf("Juno"), from: { ...DESK, x: 700 } });
    expect(glass().getAttribute("aria-label")).toBe("Juno's chat");
    expect(started()).toBe(0);
    expect(field()).toBe(chat);
  });

  it("is where the glass is when it opens again in the middle of its fold: it turns round there", () => {
    vi.useFakeTimers();
    show({ from: DESK });
    show({ open: false });
    vi.advanceTimersByTime(599);
    started();
    show({ open: true });
    expect(started()).toBe(0);
    show({ open: false });
    vi.advanceTimersByTime(600);
    show({ open: true });
    expect(started()).toBe(1);
  });

  it("folds into its own star in the row: where that sits, in the head and in the terminals' bar", () => {
    expect(ROW.map(({ spark }) => smallChatSeat(ROW, spark, false))).toEqual([81, 43, 5]);
    expect(ROW.map(({ spark }) => smallChatSeat(ROW, spark, true))).toEqual([56, 28, 0]);
    // a spark that isn't pinned stands at the row's left end while its chat is open, and folds to there once it has left
    expect(smallChatSeat([...starsOf("Lyra"), ...ROW], idOf("Lyra"), false)).toBe(119);
    expect(smallChatSeat(ROW, idOf("Lyra"), false)).toBe(119);
    expect(smallChatSeat([], idOf("Lyra"), true)).toBe(0);
    show({ spark: idOf("Juno") });
    const place = find(".vf-small-chat-shell");
    expect(place.style.getPropertyValue("--vf-small-chat-seat")).toBe("43px");
    expect(place.hasAttribute("data-bar")).toBe(false);
    show({ bar: true });
    expect(place.style.getPropertyValue("--vf-small-chat-seat")).toBe("28px");
    expect(place.hasAttribute("data-bar")).toBe(true);
  });
});

describe("the keys pressed in it", () => {
  /** What the window hears of a kind of event, past the app's root as the desk does, or before anything as a chord. */
  const heard = (type: string, capture = false): string[] => {
    const keys: string[] = [];
    const hear = (event: Event): void => void keys.push((event as KeyboardEvent).key);
    window.addEventListener(type, hear, capture);
    offs.push(() => window.removeEventListener(type, hear, capture));
    return keys;
  };

  it("are none of the desk's, whatever in it has the keyboard; the product's chords and a key let go are heard as ever", () => {
    show();
    const desk = heard("keydown");
    const chords = heard("keydown", true);
    const up = heard("keyup");
    const PRESSED = ["Backspace", "ArrowLeft", " ", "k", "Escape"];
    for (const on of [field(), glass(), find("p")]) for (const name of PRESSED) key(name, on);
    act(() => void field().dispatchEvent(new KeyboardEvent("keyup", { key: "k", bubbles: true })));
    expect(desk).toEqual([]);
    expect(chords).toEqual([...PRESSED, ...PRESSED, ...PRESSED]);
    expect(up).toEqual(["k"]);
  });

  it("fold it on Escape, which goes no further, and on no other", () => {
    show();
    expect(key("a", field())).toBe(false);
    expect(key("Enter", glass())).toBe(false);
    expect(props.onFold).not.toHaveBeenCalled();
    expect(key("Escape", field())).toBe(true);
    expect(props.onFold).toHaveBeenCalledTimes(1);
    // from its words too, which hold no caret
    key("Escape", glass());
    expect(props.onFold).toHaveBeenCalledTimes(2);
  });

  it("leave Escape to what is open inside it, and to a word half composed", () => {
    const list = vi.fn((event: { preventDefault: () => void }) => event.preventDefault());
    show({
      children: (
        // a list open in the chat, which takes its own Escape
        <div onKeyDown={list}>
          <textarea aria-label="Message" />
        </div>
      ),
    });
    key("Escape", field());
    expect(list).toHaveBeenCalledTimes(1);
    expect(props.onFold).not.toHaveBeenCalled();
    show({ children: <Inside open /> });
    key("Escape", field(), { isComposing: true });
    expect(props.onFold).not.toHaveBeenCalled();
  });

  it("fold a spark's profile first, and the chat on the next Escape", () => {
    const at = "2026-12-24T09:00:00.000Z";
    const vela: SparkSummary = {
      id: idOf("Vela"),
      name: "Vela",
      face: { seed: 7 },
      agent: "claude",
      profiles: ["this-mac"],
      thinksUnder: "this-mac",
      folder: "/f/Vela",
      createdAt: at,
      updatedAt: at,
    };
    const [entry] = sparkEntriesOf([vela], []) as [SparkEntry];
    show({ children: <SparkName entry={entry} /> });
    const profile = (): Element | null => host.querySelector('[role="dialog"]');
    act(() => find<HTMLButtonElement>("button").click());
    expect(profile()?.contains(document.activeElement)).toBe(true);
    key("Escape", document.activeElement ?? document.body);
    expect(profile()).toBeNull();
    expect(props.onFold).not.toHaveBeenCalled();
    key("Escape", document.activeElement ?? document.body);
    expect(props.onFold).toHaveBeenCalledTimes(1);
  });

  it("are claimed for it, also after a press on its words: ⌘C there is no Make a card", () => {
    show();
    // Make a card asks this of the key's target, before anything else hears the key (`SelectionBar.tsx`)
    expect(keyboardClaimOf(glass())).toEqual({ claimed: true, ownsEscape: true });
    // a press on words gives the keyboard to the nearest element that takes it: the glass, which Tab passes by
    find("p").closest<HTMLElement>("[tabindex]")?.focus();
    expect(document.activeElement).toBe(glass());
    expect(glass().tabIndex).toBe(-1);
  });
});

describe("its look (DESIGN.md §8, §5, §6)", () => {
  const sheetOf = (name: string): string =>
    readFileSync(join(SRC, "frame", "sparks", name), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\s+/g, " ");
  const REDUCED = "@media (prefers-reduced-motion: reduce)";
  const sheet = sheetOf("small-chat-shell.css");
  const [moves = "", reduced = ""] = sheet.split(REDUCED);
  /** What the rules for exactly `selector` declare. */
  const rule = (selector: string, from = moves): string => {
    const found = [...from.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, said]) =>
      said
        ?.split(",")
        .map((each) => each.trim())
        .includes(selector),
    );
    if (found.length === 0) throw new Error(`no rule for ${selector}`);
    return found.map(([, , said]) => said?.trim()).join(" ");
  };
  const px = (declared: string, name: string): number =>
    Number(new RegExp(`(?:^|[; ])${name}: (-?\\d+)px;`).exec(declared)?.[1]);
  const PLACE = ".vf-small-chat-shell";
  const GLASS = ".vf-small-chat-glass";
  const OPEN = `${GLASS}[data-open]`;
  const START = `${OPEN}[data-start]`;
  const BODY = ".vf-small-chat-body";

  it("stands 8 under the row's capsule, 16 from the window's right, 440 wide and as tall as the window less 144, never over 640", () => {
    const at = rule(PLACE);
    for (const said of [
      "position: absolute;",
      "z-index: 61;",
      "top: 56px;",
      "right: 16px;",
      "width: 440px;",
      "height: min(640px, calc(100% - 144px));",
    ]) {
      expect(at).toContain(said);
    }
    expect(rule(`${PLACE}[data-bar]`)).toContain("top: 36px;");
    // open, the glass is the whole of it; what is left of the place takes no pointer from the view
    expect(rule(OPEN)).toContain("top: 0; right: 0; width: 100%; height: 100%;");
    expect(at).toContain("pointer-events: none;");
    expect(rule(GLASS)).toContain("pointer-events: auto;");
  });

  it("folds into the box its star is drawn in, the row's own numbers in the head and in the terminals' bar", () => {
    const row = sheetOf("sparks-row.css").split(REDUCED)[0] ?? "";
    const inRow = (selector: string): string => rule(selector, row);
    expect(rule(GLASS)).toContain("top: var(--vf-small-chat-star-top);");
    expect(rule(GLASS)).toContain("right: var(--vf-small-chat-star-right);");
    // in the head
    const head = rule(PLACE);
    expect(px(head, "top") + px(head, "--vf-small-chat-star-top")).toBe(
      px(inRow(".vf-sparks-row"), "top") + px(inRow(".vf-sparks-star"), "top"),
    );
    expect(px(head, "--vf-small-chat-star")).toBe(30);
    expect(px(head, "right")).toBe(px(inRow(".vf-sparks-row"), "--vf-sparks-right"));
    expect(head).toContain("--vf-small-chat-star-right: var(--vf-small-chat-seat);");
    // in the bar, where a star stands at its row's own top
    const bar = rule(`${PLACE}[data-bar]`);
    expect(inRow(".vf-sparks-row[data-bar] > .vf-sparks-star")).toContain("top: 0;");
    expect(px(bar, "top") + px(bar, "--vf-small-chat-star-top")).toBe(
      px(inRow(".vf-sparks-row[data-bar]"), "top"),
    );
    expect(px(bar, "--vf-small-chat-star")).toBe(22);
    const right = /--vf-sparks-right: calc\((.+?)\);/.exec(inRow(".vf-sparks-row[data-bar]"))?.[1];
    expect(bar).toContain(
      `--vf-small-chat-star-right: calc( ${right} - 16px + var(--vf-small-chat-seat) );`,
    );
  });

  it("is solid chrome ringed by the strong hairline, with a sheet's shadow, its corners 22 above and 38 below", () => {
    const at = rule(GLASS);
    expect(at).toContain("background: var(--vf-chrome-solid);");
    expect(at).toContain(
      "box-shadow: 0 0 0 1px var(--vf-hairline-strong), var(--vf-shadow-top-sheet);",
    );
    expect(rule(OPEN)).toContain("border-radius: 22px 22px 38px 38px;");
    // the focus it takes from a press on its words draws nothing
    expect(at).toContain("outline: none;");
  });

  it("clips what stands in it and never scrolls it, and neither it nor its place keeps a transform or is fixed", () => {
    // a field that takes the caret scrolls a box that is `hidden`, and leaves it scrolled
    expect(rule(GLASS)).toContain("overflow: clip;");
    expect(sheet).not.toMatch(/overflow: hidden|transform|position: fixed|display: none/);
  });

  it("has the chat at its open size from the first frame, at its top right, and shows it 160 behind the glass", () => {
    const at = rule(BODY);
    expect(rule(PLACE)).toContain("container-type: size;");
    expect(at).toContain("position: absolute; top: 0; right: 0; width: 100cqw; height: 100cqh;");
    expect(at).toContain("opacity: 0; transition: opacity 140ms ease;");
    const shown = rule(`${OPEN} > ${BODY}`);
    expect(shown).toContain("opacity: 1; transition: opacity 240ms ease 160ms;");
  });

  it("grows and folds over 600 ms on the island curve, and is hidden only once it has folded", () => {
    for (const [state, hides] of [
      [GLASS, "visibility 0s linear 600ms"],
      [OPEN, "visibility 0s"],
    ] as const) {
      const at = rule(state);
      for (const side of ["top", "right", "width", "height", "border-radius"]) {
        expect(at, `${state} ${side}`).toContain(` ${side} 600ms var(--vf-ease-island)`);
      }
      expect(at).toContain(hides);
    }
    expect(rule(GLASS)).toContain("visibility: hidden;");
    expect(rule(OPEN)).toContain("visibility: visible;");
  });

  it("stands at the pressed star, else at its own, with no motion, and grows from there", () => {
    const at = rule(START);
    for (const said of [
      "top: var(--vf-small-chat-from-top, var(--vf-small-chat-star-top));",
      "right: var(--vf-small-chat-from-right, var(--vf-small-chat-star-right));",
      "width: var(--vf-small-chat-from-width, var(--vf-small-chat-star));",
      "height: var(--vf-small-chat-from-height, var(--vf-small-chat-star));",
      "opacity: 0;",
      "transition: none;",
    ]) {
      expect(at).toContain(said);
    }
    // and the chat in it is not shown yet: its first opening has no moment before it to fade from
    expect(rule(`${START} > ${BODY}`)).toContain("opacity: 0; transition: none;");
  });

  it("fades in 120 ms where motion is reduced, at its open size all along", () => {
    for (const state of [GLASS, OPEN, START]) {
      expect(rule(state, reduced), state).toContain(
        "top: 0; right: 0; width: 100%; height: 100%; border-radius: 22px 22px 38px 38px;",
      );
    }
    expect(rule(GLASS, reduced)).toContain(
      "transition: opacity 120ms ease, visibility 0s linear 120ms;",
    );
    expect(rule(OPEN, reduced)).toContain("transition: opacity 120ms ease, visibility 0s;");
    for (const body of [BODY, `${OPEN} > ${BODY}`, `${START} > ${BODY}`]) {
      expect(rule(body, reduced), body).toContain("opacity: 1; transition: none;");
    }
    expect(reduced).not.toContain("600ms");
  });

  it("is tokens only: no hex, and no curve of its own", () => {
    expect(sheet).not.toMatch(/#[\da-f]{3,8}\b/i);
    expect(sheet).not.toMatch(/cubic-bezier|animation|@keyframes/);
  });
});
