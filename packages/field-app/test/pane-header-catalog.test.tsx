// @vitest-environment happy-dom
/** THE PANE HEADER'S PAGE OF THE CATALOG (DESIGN.md §2.7, §8 "The pane header's cards"): the shipping buttons and cards over
 * fixtures that say what fieldd would, and add up. */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PaneHeaderPreview } from "../src/design-system/PaneHeaderPreview";
import { HEADER_AGENTS, headerDeck, SELDOM } from "../src/design-system/pane-header-fixtures";
import { StillResizeObserver } from "./pane-header-fixture";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;

beforeEach(async () => {
  vi.stubGlobal("ResizeObserver", StillResizeObserver);
  vi.useFakeTimers();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root.render(<PaneHeaderPreview theme="light" />));
  await pass();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const pass = (ms = 0): Promise<void> =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const one = (selector: string, at: ParentNode = host): HTMLElement => {
  const found = at.querySelector<HTMLElement>(selector);
  if (found === null) throw new Error(`nothing at ${selector}`);
  return found;
};
const words = (selector: string, at: ParentNode): (string | null)[] =>
  [...at.querySelectorAll(selector)].map((element) => element.textContent);
const plate = (id: string): HTMLElement => one(`[data-header-plate="${id}"]`);
const button = (card: string, at: ParentNode): HTMLElement =>
  one(`[data-header-card="${card}"]`, at);
const figures = (at: ParentNode): (string | null)[] => words(".vf-header-figure", at);

describe("the pane header's page of the catalog", () => {
  it("stands each card once for each agent, with that agent's own answer in it", () => {
    const each = (card: string, selector: string) =>
      HEADER_AGENTS.map(({ kind }) =>
        words(selector, one(".vf-header-card", plate(`${card}-${kind}`))),
      );
    expect(each("model", '.vf-header-choice[aria-checked="true"] > span:first-child')).toEqual([
      ["Opus 5.6"],
      ["GPT-6.3-Astra"],
      ["Grok 4.7"],
      ["Gemini Neon"],
    ]);
    expect(each("context", ".vf-header-figure")).toEqual([["23%"], ["27%"], ["36%"], ["3%"]]);
    expect(each("context", ".vf-header-line")).toEqual([[], [], [], []]);
    expect(each("spend", ".vf-header-figure")).toEqual([
      ["1h 05m", "~$3.72"],
      ["22m", "~$1.22"],
      ["41m", "~$2.34"],
      ["9m", "~$0.17"],
    ]);
    expect(host.querySelectorAll("[data-header-plate] .vf-header-card")).toHaveLength(26);
  });

  it("stands the states seen seldom, each in the words the product has for it", () => {
    const line = (id: string) => words(".vf-header-line, .vf-header-foot > p", plate(id));
    expect(line("waits")).toEqual(["Claude Code takes it when this turn ends."]);
    expect(words(".vf-header-readout em", plate("waits"))).toEqual(["Fable 5.2"]);
    expect(line("refused")).toEqual(["It's waiting on an answer. Ask again after."]);
    expect(words(".vf-header-readout em", plate("refused"))).toEqual([]);
    expect(line("no-models")).toEqual(["Couldn't read its models."]);
    expect(line("total")).toEqual(["What's in it can't be read here."]);
    expect(line("history-away")).toEqual(["History can't be read right now."]);
    expect(line("history-unread")).toEqual(["History hasn't read this session."]);
    expect(button("model", plate("max")).textContent).toContain("max·ultracode");
    expect(button("model", plate("ultra")).textContent).toContain("ultra");
    expect(button("model", plate("persistent")).textContent).toContain("persistent");
    expect(plate("server-off").textContent).toContain("Can't connect");
    expect(words(".vf-header-back", plate("skills-of-one"))).toEqual(["figma"]);
    expect(words("[data-header-row]", plate("skills-of-one"))).toHaveLength(4);
    expect(words("button[data-part]", plate("counted"))).toHaveLength(2);
    expect(words("button[data-part]", plate("context-grok"))).toHaveLength(5);
    expect(figures(plate("partly-priced"))).toEqual(["1h 05m", "~$3.20+"]);
    expect(figures(plate("unpriced"))).toEqual(["22m", "1.4M"]);
  });

  it("says one thing in a header and in the card under it", () => {
    for (const { kind } of HEADER_AGENTS) {
      const context = plate(`context-${kind}`);
      expect(figures(context)).toEqual([button("context", context).textContent]);
      const spend = plate(`spend-${kind}`);
      expect(figures(spend).join("·")).toBe(button("spend", spend).textContent);
    }
  });

  it("stands the header at each of its widths, and the two that aren't buttons", () => {
    const wide = (id: string) => one(".vf-ds-header-deck", plate(id)).style.width;
    expect(["at-400", "at-340", "at-300", "at-215"].map(wide)).toEqual([
      "400px",
      "340px",
      "300px",
      "215px",
    ]);
    expect(plate("fixed").querySelector('[data-header-card="model"]')).toBeNull();
    expect(plate("fixed").textContent).toContain("GPT-6.3-Astra");
    // another desktop's agent keeps the frame's own readout: there is nothing here to ask it with
    expect(plate("remote").querySelector("[data-header-card]")).toBeNull();
    expect(plate("remote").textContent).toContain("Grok 4.7");
  });

  it("has one deck to press: a pane's card is its own agent's, which takes a choice a moment after it is asked", async () => {
    const live = one(".vf-ds-header-live");
    act(() => button("context", one('[data-pane-id="grok"]', live)).click());
    await pass();
    expect(one(".vf-header-card", live).textContent).toContain("92k of 256k");
    const claude = one('[data-pane-id="claude"]', live);
    act(() => button("model", claude).click());
    await pass();
    expect(one(".vf-header-card", live).getAttribute("aria-label")).toBe("Model and effort");
    const fable = [...live.querySelectorAll<HTMLElement>(".vf-header-choice")][1];
    act(() => fable?.click());
    expect(words(".vf-header-readout em", claude)).toEqual(["Fable 5.2"]);
    await pass(900);
    expect(words(".vf-header-readout em", claude)).toEqual([]);
    expect(button("model", claude).textContent).toContain("Fable 5.2");
    act(() => {
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    });
    expect(live.querySelector(".vf-header-card")).toBeNull();
  });

  it("holds every other card open and out of reach, whatever is pressed", async () => {
    const decks = [...host.querySelectorAll("[data-header-plate] .vf-ds-header-deck")];
    expect(decks).toHaveLength(32);
    expect(decks.every((deck) => deck.hasAttribute("inert"))).toBe(true);
    expect(one(".vf-ds-header-live .vf-ds-header-deck").hasAttribute("inert")).toBe(false);
    act(() => {
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      one(".vf-header-card", plate("server-off")).dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });
    await pass();
    expect(host.querySelectorAll("[data-header-plate] .vf-header-card")).toHaveLength(26);
    expect(plate("server-off").textContent).toContain("Can't connect");
  });
});

describe("its fixtures", () => {
  const all = [...HEADER_AGENTS, ...Object.values(SELDOM)];
  const sum = (figures: readonly (number | undefined)[]): number =>
    figures.reduce<number>((total, figure) => total + (figure ?? 0), 0);

  it("come to the figures they are part of: a window's parts and what is in them, a session's members and its steps", async () => {
    for (const agent of all) {
      const { port } = headerDeck([agent]);
      const run = `run-${agent.kind}`;
      const { parts, usedTokens } = await port.context(run);
      if (parts) expect(sum(parts.map((part) => part.tokens))).toBe(usedTokens);
      for (const { tokens, holds = [] } of parts?.flatMap((part) => part.rows) ?? []) {
        const held = sum(holds.map((one) => one.tokens));
        if (held > 0) expect(held).toBe(tokens);
      }
      const { sessions } = await port.spend(run, 60_000);
      const [session] = sessions;
      expect(sessions).toHaveLength(1);
      for (const of of ["tokens", "costMicroUsd"] as const) {
        expect(sum(session?.members?.map((member) => member[of]) ?? [])).toBe(
          session?.window[of] ?? 0,
        );
        expect(sum(session?.steps?.map((step) => step[of]) ?? [])).toBe(session?.window[of] ?? 0);
      }
    }
  });
});
