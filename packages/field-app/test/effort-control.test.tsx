import type { AgentModelControl } from "@vibefield/contracts";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  levelLine,
  levelName,
  lookOf,
  signsOf,
} from "../src/components/effort-control/agent-looks";
import { EffortControl, stopAt } from "../src/components/effort-control/EffortControl";
import { EffortDots } from "../src/components/effort-control/EffortDots";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const bare = (id: string) => ({ id, label: id });
const effort = (...levels: string[]): AgentModelControl => ({
  id: "effort",
  label: "Effort",
  role: "effort",
  values: levels.map(bare),
  defaultValue: "medium",
});
const CLAUDE = effort("low", "medium", "high", "xhigh", "max");
const CODEX = effort("low", "medium", "high", "xhigh", "max", "ultra", "persistent");

let host: HTMLDivElement;
let root: Root;
let asked: string[];
let draw: (props: Partial<Parameters<typeof EffortControl>[0]>) => void;

beforeEach(() => {
  vi.useFakeTimers();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  asked = [];
  draw = (props) =>
    act(() =>
      root.render(
        <EffortControl
          agent="claude"
          control={CLAUDE}
          level="medium"
          onLevel={(level) => asked.push(level)}
          {...props}
        />,
      ),
    );
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

const one = (selector: string): HTMLElement => {
  const found = host.querySelector<HTMLElement>(selector);
  if (found === null) throw new Error(`nothing is ${selector}`);
  return found;
};
/** The track, laid out 304 wide: its stops stand 12 in from each end. */
const track = (): HTMLElement => {
  const element = one("[role=slider]");
  Object.defineProperty(element, "offsetWidth", { value: 304 });
  element.getBoundingClientRect = () => new DOMRect(100, 0, 304, 24);
  element.setPointerCapture = () => undefined;
  return element;
};
const pointer = (target: Element, type: string, clientX = 0): void =>
  act(() => {
    target.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX, pointerId: 1 }));
  });
const key = (target: Element, type: string, name: string, more: KeyboardEventInit = {}): void =>
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent(type, { bubbles: true, cancelable: true, key: name, ...more }),
    );
  });

describe("an agent's levels in words", () => {
  it("names a level as its agent does, and by its own id where nobody named it", () => {
    expect(levelName("claude", bare("xhigh"))).toBe("Extra high");
    expect(levelName("codex", bare("xhigh"))).toBe("Extra High");
    expect(levelName("codex", bare("low"))).toBe("Light");
    expect(levelName("antigravity", bare("xhigh"))).toBe("Extra");
    expect(levelName("grok", bare("medium"))).toBe("Medium");
    expect(levelName("claude", bare("colossal"))).toBe("Colossal");
    // a label the agent wrote itself is said as it wrote it
    expect(levelName("grok", { id: "xhigh", label: "Very High" })).toBe("Very High");
  });

  it("says the agent's own line first, ours where its list gives none, and nothing for a level nobody described", () => {
    expect(levelLine("claude", bare("high"))).toBe("When edge cases are likely");
    expect(levelLine("claude", { ...bare("high"), description: "Its own words" })).toBe(
      "Its own words",
    );
    expect(levelLine("grok", bare("high"))).toBe("");
    expect(levelLine("claude", bare("colossal"))).toBe("");
  });

  it("wears no sign for an agent it doesn't know, whatever its id is called", () => {
    expect(signsOf("claude")).toBe("claude");
    for (const id of ["grok", "somebody-new", "constructor", "__proto__"]) {
      expect(signsOf(id)).toBeUndefined();
      expect(lookOf(id)).toEqual({});
    }
  });
});

describe("the effort control", () => {
  it("draws the levels the model lists, in the model's order, and says the one it stands at", () => {
    draw({ agent: "grok", control: effort("low", "high", "colossal"), level: "colossal" });
    const names = [...host.querySelectorAll(".vf-effort-names button")].map((b) => b.textContent);
    expect(names).toEqual(["Low", "High", "Colossal"]);
    const slider = one("[role=slider]");
    expect(slider.getAttribute("aria-valuemax")).toBe("3");
    expect(slider.getAttribute("aria-valuenow")).toBe("3");
    expect(slider.getAttribute("aria-valuetext")).toBe("Colossal");
    expect(one(".vf-effort").hasAttribute("data-signs")).toBe(false);
    // it describes none of them, so no line is kept for one
    expect(host.querySelector(".vf-effort-line")).toBeNull();
  });

  it("claims no level while the agent has said none", () => {
    draw({ level: undefined });
    expect(one(".vf-effort-name").textContent).toBe("Its own");
    expect(host.querySelector(".vf-effort-thumb")).toBeNull();
    key(one("[role=slider]"), "keydown", "ArrowRight");
    expect(asked).toEqual(["low"]);
  });

  it("takes the nearest stop, and holds at its ends", () => {
    const at = (x: number) => stopAt(x, 304, 5);
    expect([0, 12, 46, 48, 152, 187, 292, 900, -40].map(at)).toEqual([0, 0, 0, 1, 2, 3, 4, 4, 0]);
    expect(stopAt(150, 304, 1)).toBe(0);
  });

  it("asks once, where a drag is let go, and shows the level under the thumb on the way", () => {
    draw({ level: "low" });
    const slider = track();
    pointer(slider, "pointerdown", 100 + 82);
    expect(one(".vf-effort-name").textContent).toBe("Medium");
    pointer(slider, "pointermove", 100 + 152);
    pointer(slider, "pointermove", 100 + 222);
    expect(one(".vf-effort-name").textContent).toBe("Extra high");
    expect(asked).toEqual([]);
    pointer(slider, "pointerup", 100 + 222);
    expect(asked).toEqual(["xhigh"]);
    // what stands is its owner's to say: until it says the new level, the old one is drawn
    expect(one(".vf-effort-name").textContent).toBe("Low");
  });

  it("asks nothing when a drag ends where it began, or is taken away", () => {
    draw({ level: "medium" });
    const slider = track();
    pointer(slider, "pointerdown", 100 + 222);
    pointer(slider, "pointermove", 100 + 82);
    pointer(slider, "pointerup", 100 + 82);
    pointer(slider, "pointerdown", 100 + 292);
    pointer(slider, "pointercancel");
    expect(asked).toEqual([]);
    expect(one(".vf-effort-name").textContent).toBe("Medium");
  });

  it("moves by the slider's own keys and keeps them, and leaves every other key alone", () => {
    const heard: string[] = [];
    const hear = (event: KeyboardEvent): number => heard.push(event.key);
    document.body.addEventListener("keydown", hear);
    draw({ level: "medium" });
    const slider = one("[role=slider]");
    for (const name of ["ArrowLeft", "ArrowDown", "ArrowRight", "ArrowUp", "Home", "End"])
      key(slider, "keydown", name);
    expect(asked).toEqual(["low", "low", "high", "high", "low", "max"]);
    expect(heard).toEqual([]);
    key(slider, "keydown", "Escape");
    expect(heard).toEqual(["Escape"]);
    document.body.removeEventListener("keydown", hear);
  });

  it("asks for a level by its name", () => {
    draw({ level: "medium" });
    act(() => one('.vf-effort-names [data-level="max"]').click());
    act(() => one('.vf-effort-names [data-level="medium"]').click());
    expect(asked).toEqual(["max"]);
  });

  it("turns Persistent on by a hold and never by a tap, and off by a press, back to the level before it", () => {
    draw({ agent: "codex", control: CODEX, level: "high" });
    // a stop of its own, never one of the track's
    expect(host.querySelectorAll(".vf-effort-stop")).toHaveLength(6);
    const hold = one(".vf-effort-hold");
    pointer(hold, "pointerdown");
    expect(one(".vf-effort-line").textContent).toBe("Keep holding to enable");
    act(() => vi.advanceTimersByTime(899));
    pointer(hold, "pointerup");
    act(() => vi.advanceTimersByTime(5000));
    expect(asked).toEqual([]);

    pointer(hold, "pointerdown");
    act(() => vi.advanceTimersByTime(900));
    expect(asked).toEqual(["persistent"]);
    pointer(hold, "pointerup");

    draw({ agent: "codex", control: CODEX, level: "persistent" });
    expect(hold.getAttribute("aria-pressed")).toBe("true");
    const slider = track();
    expect(slider.getAttribute("aria-disabled")).toBe("true");
    key(slider, "keydown", "ArrowLeft");
    pointer(slider, "pointerdown", 100 + 12);
    pointer(slider, "pointerup", 100 + 12);
    expect(asked).toEqual(["persistent"]);
    pointer(hold, "pointerdown");
    expect(asked).toEqual(["persistent", "high"]);
  });

  it("holds by the keyboard too, one press for a key kept down", () => {
    draw({ agent: "codex", control: CODEX, level: "high" });
    const hold = one(".vf-effort-hold");
    key(hold, "keydown", " ");
    act(() => vi.advanceTimersByTime(600));
    key(hold, "keydown", " ", { repeat: true });
    act(() => vi.advanceTimersByTime(300));
    expect(asked).toEqual(["persistent"]);
    draw({ agent: "codex", control: CODEX, level: "high" });
    key(hold, "keydown", "Enter");
    key(hold, "keyup", "Enter");
    act(() => vi.advanceTimersByTime(5000));
    expect(asked).toEqual(["persistent"]);
  });

  it("gives Persistent back to the model's default when it has seen no level before it", () => {
    draw({ agent: "codex", control: CODEX, level: "persistent" });
    pointer(one(".vf-effort-hold"), "pointerdown");
    expect(asked).toEqual(["medium"]);
  });

  it("draws the setting beside the level only where it is handed one", () => {
    draw({});
    expect(host.querySelector("[role=switch]")).toBeNull();
    const turned: boolean[] = [];
    draw({
      setting: {
        label: "Ultracode",
        line: "Dynamic workflows on every task",
        on: false,
        onChange: (on) => turned.push(on),
      },
    });
    const flip = one("[role=switch]");
    expect(flip.getAttribute("aria-label")).toBe("Ultracode");
    act(() => flip.click());
    expect(turned).toEqual([true]);
    expect(asked).toEqual([]);
  });

  it("never draws a setting nobody has said as off, and a press asks for it", () => {
    const turned: boolean[] = [];
    draw({
      setting: {
        label: "Ultracode",
        line: "Dynamic workflows on every task",
        on: undefined,
        onChange: (on) => turned.push(on),
      },
    });
    expect(one(".vf-effort-setting").hasAttribute("data-unknown")).toBe(true);
    const flip = one("[role=switch]");
    expect(flip.getAttribute("aria-label")).toBe("Ultracode, not known whether it is on");
    act(() => flip.click());
    expect(turned).toEqual([true]);
  });
});

describe("a model's efforts at a glance", () => {
  it("is a dot for each level it lists, the held one by its own sign, and none for a model with no levels", () => {
    const dots = (agent: string, control?: AgentModelControl): (string | null)[] => {
      act(() => root.render(<EffortDots agent={agent} control={control} />));
      return [...host.querySelectorAll("i")].map((dot) => dot.textContent);
    };
    expect(dots("codex", CODEX)).toEqual(["", "", "", "", "", "", "∞"]);
    expect(dots("claude", CLAUDE)).toEqual(["", "", "", "", ""]);
    expect(dots("antigravity")).toEqual([]);
  });
});
