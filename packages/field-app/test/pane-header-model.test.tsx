// @vitest-environment happy-dom
/**
 * THE MODEL AND EFFORT CARD (DESIGN.md §8 "Model and effort"): the agent's own list with the serving one checked, one press
 * for one ask, and the button and the card wearing what was asked until the run's row says it.
 */
import type {
  AgentModelsResult,
  AgentSwitchModelChange,
  AgentSwitchModelResult,
} from "@vibefield/contracts";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { headerPortOver } from "../src/godview/pane-header/header-port";
import { createPaneHeader } from "../src/godview/pane-header/header-store";
import {
  golden,
  headerRun,
  laidLonger,
  listGolden,
  mountPaneHeader,
  quietPort,
  type RunFacts,
  StillResizeObserver,
  SWITCH,
  scriptedChrome,
  unmountHeaders,
} from "./pane-header-fixture";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("ResizeObserver", StillResizeObserver);
});

afterEach(() => {
  unmountHeaders();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const ULTRACODE = {
  id: "ultracode",
  label: "Ultracode",
  role: "mode",
  values: [
    { id: "off", label: "Off" },
    { id: "on", label: "On" },
  ],
};
/** Claude Code's list, with the setting it keeps beside a level. */
function withUltracode(): AgentModelsResult {
  const list = listGolden("agent-models.resolved");
  for (const model of list.catalog?.models ?? []) {
    if (model.controls.length > 0) model.controls.push(ULTRACODE);
  }
  return list;
}

const claude = (now: object = {}, facts: RunFacts = {}) =>
  headerRun({
    ...facts,
    modelSwitch: {
      ...SWITCH,
      controls: ["effort", "mode"],
      now: { model: "claude-opus-5-6", ...now },
    },
  });
const codex = (facts: RunFacts = {}, offer: object = {}) =>
  headerRun({
    kind: "codex",
    label: "Codex",
    model: "gpt-6.1-sol",
    effort: { value: "low", intent: "observed" },
    ...facts,
    modelSwitch: { ...SWITCH, persistence: "session", now: { model: "gpt-6.1-sol" }, ...offer },
  });

const settle = (ms = 0): Promise<void> =>
  act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

async function open(
  run = claude(),
  list: () => Promise<AgentModelsResult> = async () => listGolden("agent-models.resolved"),
) {
  const calls: AgentSwitchModelChange[] = [];
  const answers: ((said: AgentSwitchModelResult) => void)[] = [];
  const models = vi.fn(list);
  const header = createPaneHeader({
    ...quietPort(),
    models,
    switchModel: (_id, change) => {
      calls.push(change);
      return new Promise((resolve) => answers.push(resolve));
    },
  });
  const chrome = scriptedChrome(run);
  header.follow(chrome);
  const deck = mountPaneHeader(header, run);
  act(() => deck.button("model")?.click());
  await settle();
  const all = (what: string): HTMLElement[] => [
    ...(deck.card()?.querySelectorAll<HTMLElement>(what) ?? []),
  ];
  return {
    ...deck,
    store: header,
    chrome,
    calls,
    models,
    all,
    rows: () =>
      all("[role=radio]").map(
        (row) => `${row.getAttribute("aria-checked") === "true" ? "*" : ""}${row.textContent}`,
      ),
    /** the first press of a double-click, or its second */
    pick: (name: string, detail: 1 | 2 = 1) =>
      act(
        () =>
          void all("[role=radio]")
            .find((row) => row.textContent === name)
            ?.dispatchEvent(new MouseEvent("click", { bubbles: true, detail })),
      ),
    level: (name: string) =>
      act(() =>
        all(".vf-effort-names button")
          .find((one) => one.textContent === name)
          ?.click(),
      ),
    text: (what: string) => all(what).map((one) => one.textContent),
    header: () => deck.button("model")?.querySelector(".vf-header-readout"),
    say: async (said: AgentSwitchModelResult) => {
      answers.shift()?.(said);
      await settle();
    },
    publish: (next: typeof run) => {
      act(() => chrome.publish(next));
      deck.render(next);
    },
  };
}

describe("the agent's own list", () => {
  it("is asked of its agent, under the run's profile, and marks the one that serves", async () => {
    const card = await open();
    expect(card.models.mock.calls).toEqual([["claude", undefined]]);
    expect(card.rows()).toEqual(["Default (recommended)", "*Opus", "Fable", "Sonnet", "Haiku"]);
    // a dot for every effort each has
    expect(
      card.all("[role=radio]").map((row) => row.querySelectorAll(".vf-effort-dots i").length),
    ).toEqual([5, 5, 5, 5, 0]);
    expect(card.text(".vf-effort-name")).toEqual(["High"]);
  });

  it("fades with its card at the foot where that is longer than its room", async () => {
    laidLonger("vf-header-switch", 500, 200);
    expect((await open()).all(".vf-header-switch[data-overflow]")).toHaveLength(1);
  });

  it("says it is being read, and why where it can't be", async () => {
    const reading = await open(claude(), () => new Promise(() => undefined));
    expect(reading.text(".vf-header-line")).toEqual(["Reading its models…"]);
    unmountHeaders();
    const refused = await open(claude(), async () => listGolden("agent-models.auth-required"));
    expect(refused.text(".vf-header-line")).toEqual(["Sign in to discover models."]);
    unmountHeaders();
    const cut = await open(claude(), async () => Promise.reject(new Error("cut")));
    expect(cut.text(".vf-header-line")).toEqual(["Couldn't read its models."]);
    expect(cut.all(".vf-effort")).toEqual([]);
  });

  it("stands while a newer one is read, and after a read that failed", async () => {
    const card = await open(codex(), async () => listGolden("agent-models.levels"));
    const rows = card.rows();
    card.models.mockRejectedValueOnce(new Error("cut"));
    act(() => card.button("model")?.click());
    act(() => card.button("model")?.click());
    expect(card.rows()).toEqual(rows);
    await settle();
    expect(card.models).toHaveBeenCalledTimes(2);
    expect(card.rows()).toEqual(rows);
    expect(card.text(".vf-header-line")).toEqual([]);
  });

  it("is each profile's own", async () => {
    const card = await open(claude({}, { profileSet: "work" }));
    expect(card.models.mock.calls).toEqual([["claude", "work"]]);
    expect(card.rows()).toHaveLength(5);
    expect(card.store.models(claude()).models).toEqual([]);
  });

  it("checks none for a model it doesn't hold, and its rows can still be reached", async () => {
    const card = await open(claude({ model: "claude-opus-9" }));
    const rows = card.all("[role=radio]");
    expect(card.rows()).toEqual(rows.map((row) => row.textContent));
    expect(card.all("[role=radio][tabindex='0']")).toEqual([rows[0]]);
    // one of its models has no efforts, so nobody can say which this one has
    expect(card.all(".vf-effort")).toEqual([]);
  });

  it("hears the run's row when the change was made in its terminal", async () => {
    const card = await open();
    const effort = { value: "low", intent: "observed" };
    act(() => card.chrome.publish(claude({ model: "claude-fable-5-2" }, { effort })));
    expect(card.rows()).toContain("*Fable");
    expect(card.text(".vf-effort-name")).toEqual(["Low"]);
  });

  it("says whether the choice is kept for new sessions, and Max is this session's alone", async () => {
    const card = await open();
    expect(card.text(".vf-header-heading")).toEqual(["ModelAlso for new sessions", "Effort"]);
    card.level("Max");
    expect(card.text(".vf-header-heading")[1]).toBe("EffortThis session only");
    unmountHeaders();
    const other = await open(codex(), async () => listGolden("agent-models.levels"));
    expect(other.text(".vf-header-heading")).toEqual(["Model", "Effort"]);
  });

  it("shows only what the run's offer names", async () => {
    const levels = async () => listGolden("agent-models.levels");
    const effortAlone = await open(codex({}, { model: false }), levels);
    expect(effortAlone.text(".vf-header-heading")).toEqual(["Effort"]);
    unmountHeaders();
    const modelAlone = await open(codex({}, { controls: [] }), levels);
    expect(modelAlone.text(".vf-header-heading")).toEqual(["Model"]);
  });
});

describe("a press", () => {
  it("asks at once and leaves the card open, and both wear it until the row says it", async () => {
    const card = await open();
    card.pick("Sonnet");
    expect(card.calls).toEqual([{ kind: "model", modelId: "sonnet" }]);
    expect(card.rows()).toContain("*Sonnet");
    expect(card.header()?.textContent).toBe("Sonnet·high");
    expect(card.header()?.querySelector("em")?.textContent).toBe("Sonnet");
    await card.say({ status: "sent" });
    card.publish(claude({ model: "claude-sonnet-5-6" }, { model: "Sonnet 5.6" }));
    expect(card.header()?.textContent).toBe("Sonnet 5.6·high");
    expect(card.header()?.querySelector("em")).toBeNull();
    expect(card.rows()).toContain("*Sonnet");
  });

  it("on a level goes after the model it was picked for, whose levels show at once", async () => {
    const card = await open(codex(), async () => listGolden("agent-models.levels"));
    expect(card.text(".vf-effort-names button")).toContain("Ultra");
    card.pick("GPT-6-Luna");
    expect(card.text(".vf-effort-names button")).toEqual([
      "Light",
      "Medium",
      "High",
      "Extra High",
      "Max",
    ]);
    card.level("Max");
    expect(card.calls).toHaveLength(1);
    expect(card.header()?.textContent).toBe("GPT-6-Luna·max");
    await card.say({ status: "sent" });
    expect(card.calls[1]).toEqual({ kind: "control", controlId: "effort", value: "max" });
  });

  it("on a model with no efforts takes Effort away, and the header's word with it", async () => {
    const card = await open();
    card.pick("Haiku");
    expect(card.all(".vf-effort")).toEqual([]);
    expect(card.header()?.textContent).toBe("Haiku");
  });

  it("the second of a double-click asks nothing: the list may have moved another model under it", async () => {
    const card = await open();
    card.pick("Haiku");
    card.pick("Sonnet", 2);
    expect(card.rows()).toContain("*Haiku");
    await card.say({ status: "sent" });
    expect(card.calls).toEqual([{ kind: "model", modelId: "haiku" }]);
  });

  it("the arrows walk the models and ask nothing", async () => {
    const card = await open();
    const at = () => document.activeElement?.textContent;
    const key = (name: string) =>
      act(
        () =>
          void document.activeElement?.dispatchEvent(
            new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }),
          ),
      );
    key("ArrowDown");
    key("ArrowDown");
    key("ArrowDown");
    expect(at()).toBe("Fable");
    expect(card.calls).toEqual([]);
    // the slider's own arrows are not the list's
    act(() => card.all("[role=slider]")[0]?.focus());
    key("ArrowRight");
    expect(card.calls).toEqual([{ kind: "control", controlId: "effort", value: "xhigh" }]);
    expect(document.activeElement).toBe(card.all("[role=slider]")[0]);
  });
});

describe("a model's own line", () => {
  const bubble = () => document.querySelector(".vf-header-bubble")?.textContent;
  const pointer = (at: HTMLElement | undefined, type: "pointerover" | "pointerout") =>
    act(() => void at?.dispatchEvent(new PointerEvent(type, { bubbles: true })));

  it("is said beside its row once it is rested on, and stands until the next row's is", async () => {
    const card = await open();
    const [, opus, fable, sonnet] = card.all("[role=radio]");
    pointer(opus, "pointerover");
    await settle(80);
    expect(bubble()).toBeUndefined();
    await settle(20);
    expect(bubble()).toBe("Opus 5.6 · Best for everyday, complex tasks");
    pointer(opus, "pointerout");
    // a row that is only crossed on the way says nothing
    pointer(sonnet, "pointerover");
    await settle(40);
    pointer(sonnet, "pointerout");
    pointer(fable, "pointerover");
    await settle(80);
    expect(bubble()).toContain("Opus 5.6");
    await settle(20);
    expect(bubble()).toContain("Fable 5.2");
    pointer(fable, "pointerout");
    await settle(130);
    expect(bubble()).toBeUndefined();
    // the keyboard rests as the pointer does, and the bubble goes with its card
    act(() => fable?.focus());
    await settle(100);
    expect(bubble()).toContain("Fable 5.2");
    act(() => card.button("context")?.click());
    expect(bubble()).toBeUndefined();
  });
});

describe("Tab", () => {
  it("stops once at the list, and stays inside the card", async () => {
    const card = await open();
    const tab = (shiftKey: boolean): boolean => {
      const event = new KeyboardEvent("keydown", {
        key: "Tab",
        shiftKey,
        bubbles: true,
        cancelable: true,
      });
      act(() => void document.activeElement?.dispatchEvent(event));
      return event.defaultPrevented;
    };
    const [, opus, fable] = card.all("[role=radio]");
    const slider = card.all("[role=slider]")[0];
    expect(card.all("[role=radio][tabindex='0']")).toEqual([opus]);
    // into the list, and on from any of its rows to the slider: the browser's own way
    expect(tab(false)).toBe(false);
    act(() => fable?.focus());
    expect(tab(false)).toBe(false);
    act(() => slider?.focus());
    expect(tab(false)).toBe(true);
    expect(document.activeElement).toBe(opus);
    expect(tab(true)).toBe(true);
    expect(document.activeElement).toBe(slider);
    // a model with no efforts leaves the list alone in the card
    card.pick("Haiku");
    act(() => fable?.focus());
    expect(tab(true)).toBe(true);
    expect(document.activeElement?.textContent).toBe("Haiku");
  });
});

describe("Ultracode", () => {
  it("is a switch where the agent's list has it, and nowhere else", async () => {
    expect((await open()).all("[role=switch]")).toEqual([]);
    unmountHeaders();
    const card = await open(claude({ controls: { mode: "off" } }), async () => withUltracode());
    const it = card.all("[role=switch]")[0];
    expect(it?.getAttribute("aria-checked")).toBe("false");
    act(() => it?.click());
    expect(card.calls).toEqual([{ kind: "control", controlId: "ultracode", value: "on" }]);
    expect(card.header()?.textContent).toBe("Opus 5.6·high·ultracode");
    expect(card.header()?.querySelector("em")?.textContent).toBe("ultracode");
    expect(it?.getAttribute("aria-checked")).toBe("true");
  });

  it("not known, says so and never off", async () => {
    const card = await open(claude(), async () => withUltracode());
    expect(card.all(".vf-effort-setting")[0]?.hasAttribute("data-unknown")).toBe(true);
    expect(card.all("[role=switch]")[0]?.getAttribute("aria-label")).toBe(
      "Ultracode, not known whether it is on",
    );
  });
});

describe("its foot", () => {
  it("says what waits for the turn's end", async () => {
    const card = await open(claude({}, { status: "working" }));
    card.pick("Fable");
    await card.say({ status: "rejected", reason: "working" });
    expect(card.text(".vf-header-foot p")).toEqual(["Claude Code takes it when this turn ends."]);
    expect(card.rows()).toContain("*Fable");
    card.publish(claude());
    await settle(1_000);
    expect(card.calls).toHaveLength(2);
    expect(card.text(".vf-header-foot p")).toEqual([]);
  });

  it("says a refusal and goes back to what serves, until the card closes", async () => {
    const card = await open();
    card.pick("Fable");
    await card.say({ status: "rejected", reason: "blocked" });
    const said = card.all(".vf-header-foot p")[0];
    expect(said?.textContent).toBe("It's waiting on an answer. Ask again after.");
    expect(said?.hasAttribute("data-refused")).toBe(true);
    expect(card.rows()).toContain("*Opus");
    expect(card.header()?.textContent).toBe("Opus 5.6·high");
    act(() => card.button("model")?.click());
    act(() => card.button("model")?.click());
    await settle();
    expect(card.text(".vf-header-foot p")).toEqual([]);
  });
});

it("goes when its run ends, and another card of it stays", async () => {
  const card = await open();
  card.publish(claude({}, { alive: false }));
  expect(card.card()).toBeNull();
  act(() => card.button("spend")?.click());
  card.publish(claude({}, { alive: false, tokens: 1 }));
  expect(card.card()).not.toBeNull();
});

it("asks fieldd in the contract's own words", async () => {
  const asked: unknown[] = [];
  const port = headerPortOver({
    request: async (method, params) => {
      asked.push([method, params]);
      return method === "agent.models" ? golden("agent-models.resolved") : { status: "sent" };
    },
  });
  const change: AgentSwitchModelChange = { kind: "model", modelId: "opus" };
  expect((await port.models("claude", undefined)).catalog?.models).toHaveLength(5);
  await port.models("claude", "work");
  expect(await port.switchModel("run-1", change)).toEqual({ status: "sent" });
  expect(asked).toEqual([
    ["agent.models", { provider: "claude" }],
    ["agent.models", { provider: "claude", profileSet: "work" }],
    ["agent.switchModel", { runtimeRunId: "run-1", change }],
  ]);
});
