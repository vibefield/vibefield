// @vitest-environment happy-dom
/**
 * THE PANE HEADER'S THREE BUTTONS (DESIGN.md §2.7): what each says, which can be pressed, and that the money moves its own
 * button and never the frame.
 */
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  paneFrameAgents,
  paneFrameFactsKey,
  runIdsBySession,
  runsByTerminal,
} from "../src/godview/monitor/pane-frame-facts";
import { createPaneHeader, type PaneHeader } from "../src/godview/pane-header/header-store";
import {
  headerRun,
  type MountedDeck,
  mountPaneHeader,
  quietPort,
  type RunFacts,
  type ScriptedChrome,
  StillResizeObserver,
  SWITCH,
  scriptedChrome,
  unmountHeaders,
} from "./pane-header-fixture";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", StillResizeObserver);
});

afterEach(() => {
  unmountHeaders();
  vi.unstubAllGlobals();
});

interface Mounted extends MountedDeck {
  header: PaneHeader;
  chrome: ScriptedChrome;
}

function mount(facts: RunFacts = {}, options?: Parameters<typeof mountPaneHeader>[2]): Mounted {
  const run = headerRun(facts);
  const header = createPaneHeader(quietPort());
  const chrome = scriptedChrome(run);
  header.follow(chrome);
  return { ...mountPaneHeader(header, run, options), header, chrome };
}

const text = (element: Element | null): string => element?.textContent ?? "";
const press = (button: HTMLButtonElement | null): void => act(() => button?.click());

describe("what the three buttons say", () => {
  it("the model and its effort, the window's share, and the time with its cost", () => {
    const { button } = mount();
    expect(text(button("model"))).toBe("Opus 5.6·high");
    expect(text(button("context"))).toBe("23%");
    expect(text(button("spend"))).toBe("1h 05m·~$3.35");
    expect(button("model")?.getAttribute("aria-label")).toBe("Model and effort: Opus 5.6, High");
    expect(button("context")?.getAttribute("aria-label")).toBe("Context: 23% full");
    expect(button("spend")?.getAttribute("aria-label")).toBe("Time and cost: 1h 05m, about $3.35");
  });

  it("leaves out what nobody can say", () => {
    const { button } = mount({ usedPercent: undefined, cost: undefined, tokens: undefined });
    expect(button("context")).toBeNull();
    expect(text(button("spend"))).toBe("1h 05m");
  });

  it("an effort only configured stands in italics, as one asked for does", () => {
    expect(mount().pane.querySelector(".vf-header-readout em")).toBeNull();
    const { pane } = mount({ effort: { value: "high", intent: "configured" } });
    expect(text(pane.querySelector(".vf-header-readout em"))).toBe("high");
  });

  it("an agent's top level keeps its sign, and Ultracode is said while it is on", () => {
    const now = (controls?: object): object => ({
      ...SWITCH,
      now: { ...(controls && { controls }) },
    });
    const word = (facts: RunFacts): string => text(mount(facts).button("model"));
    expect(word({ modelSwitch: now({ mode: "on" }) })).toBe("Opus 5.6·high·ultracode");
    expect(word({ modelSwitch: now({ mode: "off" }) })).toBe("Opus 5.6·high");
    // left out is not known, and nothing is said of it
    expect(word({ modelSwitch: now() })).toBe("Opus 5.6·high");
    // an agent whose look names no such setting has none to say
    expect(word({ kind: "codex", modelSwitch: now({ mode: "on" }) })).toBe("Opus 5.6·high");
    const { pane } = mount({ kind: "codex", effort: { value: "persistent", intent: "observed" } });
    const level = pane.querySelector(".vf-effort-word");
    expect(text(level)).toBe("∞persistent");
    expect(level?.getAttribute("data-signs")).toBe("codex");
  });
});

describe("what can be pressed", () => {
  it("an agent that can't be switched, and a run that has ended, keep the words alone", () => {
    for (const facts of [
      { modelSwitch: undefined },
      { modelSwitch: { model: false, controls: [], persistence: "session" } },
      { alive: false },
    ]) {
      const { pane, button } = mount(facts);
      expect(button("model")).toBeNull();
      const words = pane.querySelector(".vf-header-words");
      expect(text(words)).toBe("Opus 5.6·high");
      expect(words?.querySelector(".vf-glyph")).toBeNull();
      // its window and its cost can still be read
      expect(button("context")).not.toBeNull();
      expect(button("spend")).not.toBeNull();
    }
  });

  it("follows an offer that comes while the run lives", () => {
    const { button, chrome } = mount({ modelSwitch: undefined });
    expect(button("model")).toBeNull();
    act(() => chrome.publish(headerRun()));
    expect(button("model")).not.toBeNull();
  });

  it("opens one card at a time: another button takes its place, and the same one closes it", () => {
    const { button, header } = mount();
    const open = (): (string | null | undefined)[] =>
      ["model", "context", "spend"].map((card) => button(card)?.getAttribute("aria-expanded"));
    press(button("model"));
    expect(open()).toEqual(["true", "false", "false"]);
    press(button("context"));
    expect(open()).toEqual(["false", "true", "false"]);
    expect(header.open()).toMatchObject({ paneId: "pane-1", runtimeRunId: "run-1" });
    press(button("context"));
    expect(open()).toEqual(["false", "false", "false"]);
  });

  it("a press leaves the keyboard with the terminal", () => {
    const { button, input } = mount();
    const down = new MouseEvent("pointerdown", { bubbles: true, cancelable: true });
    act(() => void button("context")?.dispatchEvent(down));
    expect(down.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(input);
  });

  it("a card goes with its run: replaced in its terminal, gone, or Godview closed", () => {
    const { button, chrome, header } = mount();
    const reopen = (): void => {
      act(() => chrome.publish(headerRun()));
      press(button("model"));
      expect(header.open()).not.toBeNull();
    };
    reopen();
    act(() => chrome.publish(headerRun({ cost: { usd: 4, coverage: "complete" } })));
    expect(header.open()).not.toBeNull();
    act(() => chrome.publish(headerRun({ runtimeRunId: "run-2" })));
    expect(header.open()).toBeNull();
    reopen();
    act(() => chrome.publish());
    expect(header.open()).toBeNull();
    reopen();
    act(() => void header.follow(null));
    expect(header.open()).toBeNull();
  });
});

describe("the money moves alone (DESIGN.md §2.7)", () => {
  it("a new figure draws its button again and no frame", () => {
    const { button, chrome, frames } = mount();
    const drawn = frames();
    act(() => chrome.publish(headerRun({ cost: { usd: 3.41, coverage: "partial" } })));
    expect(text(button("spend"))).toBe("1h 05m·~$3.41+");
    expect(button("spend")?.getAttribute("aria-label")).toBe(
      "Time and cost: 1h 05m, at least $3.41",
    );
    act(() => chrome.publish(headerRun({ cost: undefined, tokens: 220_000 })));
    expect(text(button("spend"))).toBe("1h 05m·220k");
    expect(frames()).toBe(drawn);
  });

  it("and the deck's own key over its runs never learns of it", () => {
    const key = (facts: RunFacts): string => {
      const byTerminal = runsByTerminal([headerRun(facts)]);
      return paneFrameFactsKey(paneFrameAgents(byTerminal), runIdsBySession(byTerminal));
    };
    expect(key({ cost: { usd: 9, coverage: "partial" }, tokens: 9 })).toBe(key({}));
    expect(key({ usedPercent: 40 })).not.toBe(key({}));
  });
});
