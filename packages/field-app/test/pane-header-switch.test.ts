/**
 * WHAT A RUN'S MODEL AND EFFORT STAND AT, AND HOW A CHANGE IS ASKED (DESIGN.md §8 "Model and effort"): the agent's own list
 * against the run's own row, and one ask for each part of a run, one of them on its way at a time.
 */
import type { AgentSwitchModelChange, AgentSwitchModelResult } from "@vibefield/contracts";
import { FielddClient } from "@vibefield/fieldd-client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChromeRun } from "../src/godview/monitor/chrome-facts";
import { type HeaderPort, headerPortOver } from "../src/godview/pane-header/header-port";
import { createPaneHeader } from "../src/godview/pane-header/header-store";
import {
  askModel,
  askValue,
  controlOf,
  MODEL,
  servingOf,
  standsAt,
} from "../src/godview/pane-header/switch-rules";
import {
  headerRun,
  listGolden,
  quietPort,
  type RunFacts,
  SWITCH,
  scriptedChrome,
} from "./pane-header-fixture";

const CLAUDE = listGolden("agent-models.resolved").catalog?.models ?? [];
const CODEX = listGolden("agent-models.levels").catalog?.models ?? [];

const listed = (models: typeof CLAUDE, id: string) => {
  const found = models.find((model) => model.id === id);
  if (found === undefined) throw new Error(`${id} is not in the golden`);
  return found;
};
const runs = (model: string | undefined, facts: RunFacts = {}): ChromeRun =>
  headerRun({ ...facts, modelSwitch: { ...SWITCH, ...(model ? { now: { model } } : {}) } });

describe("which listed model serves", () => {
  it("is the last one the run's own id names, whatever its row calls it", () => {
    // Claude Code lists "default" and "opus", and both run it
    expect(servingOf(CLAUDE, runs("claude-opus-5-6"))?.id).toBe("opus");
    expect(servingOf(CODEX, runs("gpt-6-luna", { model: "gpt-6.1-sol" }))?.id).toBe("gpt-6-luna");
    expect(servingOf(CODEX, runs("gpt-9", { model: "GPT-6-Luna" }))).toBeUndefined();
  });

  it("is the one the row's word names where the id isn't said", () => {
    expect(servingOf(CODEX, runs(undefined, { model: "gpt-6-luna" }))?.id).toBe("gpt-6-luna");
    expect(servingOf(CLAUDE, runs(undefined, { model: "Opus 5.6" }))).toBeUndefined();
  });

  it("not known, its effort is offered only where every listed model has the same levels", () => {
    const luna = listed(CODEX, "gpt-6-luna");
    expect(controlOf(CODEX, luna, "effort")?.values).toHaveLength(5);
    expect(controlOf(CODEX, undefined, "effort")).toBeUndefined();
    expect(controlOf([luna, { ...luna, id: "gpt-6-luna-fast" }], undefined, "effort")?.id).toBe(
      "effort",
    );
  });
});

describe("what a part of a run stands at", () => {
  const sol = listed(CODEX, "gpt-6.1-sol");
  const luna = listed(CODEX, "gpt-6-luna");
  const at = (level: string) => runs("gpt-6.1-sol", { effort: { value: level, intent: "seen" } });
  const effort = controlOf(CODEX, sol, "effort");
  if (effort === undefined) throw new Error("the golden's Sol lists its efforts");

  it("is its row's word, and what was asked for in its place", () => {
    expect(standsAt("effort", at("low"), CODEX, [])).toEqual({ value: "low", asked: false });
    expect(standsAt("effort", at("low"), CODEX, [askValue(effort, "ultra")])).toEqual({
      value: "ultra",
      asked: true,
    });
    expect(standsAt("mode", at("low"), CODEX, [])).toBeUndefined();
  });

  it("is a level the model asked for has: the row's where it has it, else its own default", () => {
    const asks = [askModel(luna)];
    expect(standsAt("effort", at("high"), CODEX, asks)).toEqual({ value: "high", asked: false });
    expect(standsAt("effort", at("ultra"), CODEX, asks)).toEqual({ value: "medium", asked: true });
    expect(
      standsAt("effort", at("high"), CLAUDE, [askModel(listed(CLAUDE, "haiku"))]),
    ).toBeUndefined();
  });
});

const SENT: AgentSwitchModelResult = { status: "sent" };
const no = (reason: string): AgentSwitchModelResult => ({ status: "rejected", reason });

describe("asking", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  /** One run whose agent's list is read, and the calls its window makes, answered by hand or by `door`. */
  async function ask(list: string, run: ChromeRun, door: Partial<HeaderPort> = {}) {
    const calls: AgentSwitchModelChange[] = [];
    const waiting: { resolve(answer: AgentSwitchModelResult): void; reject(why: Error): void }[] =
      [];
    const header = createPaneHeader({
      ...quietPort(),
      models: async () => listGolden(list),
      switchModel: (_id, change) => {
        calls.push(change);
        return new Promise((resolve, reject) => waiting.push({ resolve, reject }));
      },
      ...door,
    });
    const chrome = scriptedChrome(run);
    header.follow(chrome);
    header.readModels(run);
    await vi.advanceTimersByTimeAsync(0);
    const models = listGolden(list).catalog?.models ?? [];
    return {
      header,
      chrome,
      model: (id: string) => header.ask(run.runtimeRunId, askModel(listed(models, id))),
      effort: (level: string, of: string) => {
        const control = controlOf(models, listed(models, of), "effort");
        if (control) header.ask(run.runtimeRunId, askValue(control, level));
      },
      asked: () => header.asks(run.runtimeRunId).map((one) => `${one.value} ${one.state}`),
      refused: () => header.refused(run.runtimeRunId),
      calls: () => calls.map((change) => (change.kind === "model" ? change.modelId : change.value)),
      answer: async (said: AgentSwitchModelResult | Error) => {
        const next = waiting.shift();
        if (said instanceof Error) next?.reject(said);
        else next?.resolve(said);
        await vi.advanceTimersByTimeAsync(0);
      },
    };
  }

  it("sends one thing at a time, a level after the model picked before it", async () => {
    const {
      model,
      effort,
      asked,
      calls,
      answer: say,
    } = await ask("agent-models.levels", runs("gpt-6-luna"));
    model("gpt-6.1-sol");
    effort("ultra", "gpt-6.1-sol");
    expect(asked()).toEqual(["gpt-6.1-sol sending", "ultra queued"]);
    expect(calls()).toEqual(["gpt-6.1-sol"]);
    await say(SENT);
    expect(asked()).toEqual(["gpt-6.1-sol sent", "ultra sending"]);
    expect(calls()).toEqual(["gpt-6.1-sol", "ultra"]);
  });

  it("wears an ask until the row says it", async () => {
    const run = runs("claude-opus-5-6");
    const { model, effort, asked, chrome, answer: say } = await ask("agent-models.resolved", run);
    model("sonnet");
    await say(SENT);
    effort("max", "sonnet");
    await say(SENT);
    chrome.publish(runs("claude-opus-5-6", { tokens: 215_000 }));
    expect(asked()).toEqual(["sonnet sent", "max sent"]);
    chrome.publish(runs("claude-sonnet-5-6"));
    expect(asked()).toEqual(["max sent"]);
    chrome.publish(runs("claude-sonnet-5-6", { effort: { value: "max", intent: "seen" } }));
    expect(asked()).toEqual([]);
  });

  it("asks for a listed default though its model serves already, and wears it no longer than the asking", async () => {
    const {
      model,
      asked,
      calls,
      answer: say,
    } = await ask("agent-models.resolved", runs("claude-opus-5-6"));
    model("default");
    expect(asked()).toEqual(["default sending"]);
    await say(SENT);
    expect(calls()).toEqual(["default"]);
    expect(asked()).toEqual([]);
  });

  it("or for 30 s after it was sent, however long it waited before", async () => {
    const run = runs("claude-opus-5-6", { status: "working" });
    const { model, asked, chrome, answer: say } = await ask("agent-models.resolved", run);
    model("sonnet");
    await say(no("working"));
    await vi.advanceTimersByTimeAsync(600_000);
    expect(asked()).toEqual(["sonnet waits"]);
    chrome.publish(runs("claude-opus-5-6"));
    await say(SENT);
    await vi.advanceTimersByTimeAsync(29_900);
    expect(asked()).toEqual(["sonnet sent"]);
    await vi.advanceTimersByTimeAsync(200);
    expect(asked()).toEqual([]);
  });

  it("asks again when the turn ends, and not while it waits on an answer", async () => {
    const working = runs("claude-opus-5-6", { status: "working" });
    const {
      model,
      effort,
      asked,
      calls,
      refused,
      chrome,
      answer: say,
    } = await ask("agent-models.resolved", working);
    effort("max", "opus");
    await say(no("working"));
    model("sonnet");
    expect(refused()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(5_000);
    chrome.publish(runs("claude-opus-5-6", { status: "blocked" }));
    chrome.publish(working);
    expect(calls()).toEqual(["max", "sonnet"]);
    await say(no("working"));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(asked()).toEqual(["sonnet waits", "max waits"]);
    chrome.publish(runs("claude-opus-5-6", { status: "blocked" }));
    expect(calls()).toHaveLength(2);
    chrome.publish(runs("claude-opus-5-6"));
    await say(SENT);
    expect(calls()).toEqual(["max", "sonnet", "sonnet", "max"]);
  });

  it("asks again a second later where the refusal and the row disagree", async () => {
    const {
      model,
      calls,
      chrome,
      answer: say,
    } = await ask("agent-models.resolved", runs("claude-opus-5-6"));
    model("sonnet");
    await say(no("working"));
    chrome.publish(runs("claude-opus-5-6", { tokens: 1 }));
    chrome.publish(runs("claude-opus-5-6", { tokens: 2 }));
    expect(calls()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(calls()).toHaveLength(2);
  });

  it("and though the clock says that the second isn't over as its timer fires", async () => {
    const {
      model,
      calls,
      answer: say,
    } = await ask("agent-models.resolved", runs("claude-opus-5-6"));
    model("sonnet");
    await say(no("working"));
    const clock = Date.now;
    vi.spyOn(Date, "now").mockImplementation(() => clock() - 1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(calls()).toHaveLength(2);
  });

  it("says any other refusal in the phone's words, until the next ask", async () => {
    const {
      model,
      asked,
      refused,
      answer: say,
    } = await ask("agent-models.resolved", runs("claude-opus-5-6"));
    model("sonnet");
    await say(no("blocked"));
    expect(asked()).toEqual([]);
    expect(refused()).toBe("It's waiting on an answer. Ask again after.");
    model("fable");
    expect(refused()).toBeUndefined();
    await say(no("The model is not on this plan."));
    expect(refused()).toBe("It couldn't take that: The model is not on this plan.");
    model("fable");
    await say({ status: "rejected", reason: "working", retryable: false });
    expect(refused()).toBe("It's mid-turn. Ask again when it's idle.");
    model("fable");
    await say(new Error("the socket closed"));
    expect(refused()).toBe("VibeField isn't answering.");
    expect(asked()).toEqual([]);
  });

  it("drops a level with the refused model that alone had it, and asks for one that stands without it", async () => {
    const first = await ask("agent-models.levels", runs("gpt-6-luna"));
    first.model("gpt-6.1-sol");
    first.effort("ultra", "gpt-6.1-sol");
    await first.answer(no("blocked"));
    expect(first.asked()).toEqual([]);
    expect(first.calls()).toEqual(["gpt-6.1-sol"]);

    const second = await ask("agent-models.levels", runs("gpt-6-luna"));
    second.model("gpt-6.1-sol");
    second.effort("max", "gpt-6.1-sol");
    await second.answer(no("blocked"));
    expect(second.calls()).toEqual(["gpt-6.1-sol", "max"]);
  });

  it("30 s with nobody to answer end it, and all that waited behind it", async () => {
    // with its daemon gone, a client holds a call until it is back
    const gone = class {
      readyState = 0;
      send() {}
      close() {}
      addEventListener() {}
    };
    const client = new FielddClient({ url: "ws://gone", token: "t", webSocket: gone });
    const run = runs("gpt-6-luna");
    const { model, effort, asked, refused } = await ask("agent-models.levels", run, {
      switchModel: headerPortOver(client).switchModel,
    });
    model("gpt-6.1-sol");
    effort("max", "gpt-6.1-sol");
    await vi.advanceTimersByTimeAsync(29_900);
    expect(asked()).toEqual(["gpt-6.1-sol sending", "max queued"]);
    // a second thought takes the first one's place, and is told the same
    model("gpt-6-luna");
    expect(asked()).toEqual(["gpt-6-luna queued", "max queued"]);
    await vi.advanceTimersByTimeAsync(200);
    expect(asked()).toEqual([]);
    expect(refused()).toBe("VibeField isn't answering.");
  });

  it("a later choice takes the earlier one's place", async () => {
    const {
      model,
      asked,
      calls,
      answer: say,
    } = await ask("agent-models.resolved", runs("claude-opus-5-6"));
    model("sonnet");
    model("haiku");
    model("fable");
    expect(asked()).toEqual(["fable queued"]);
    expect(calls()).toEqual(["sonnet"]);
    await say(SENT);
    expect(calls()).toEqual(["sonnet", "fable"]);
    // the one already on its way may still land, so what stands now is asked for too
    model("opus");
    await say(SENT);
    expect(calls()).toEqual(["sonnet", "fable", "opus"]);
  });

  it("choosing what stands takes back an ask that has not gone, and otherwise asks nothing", async () => {
    const {
      model,
      asked,
      calls,
      chrome,
      answer: say,
    } = await ask("agent-models.resolved", runs("claude-opus-5-6", { status: "working" }));
    model("opus");
    expect(calls()).toEqual([]);
    model("sonnet");
    await say(no("working"));
    model("opus");
    expect(asked()).toEqual([]);
    chrome.publish(runs("claude-opus-5-6"));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(calls()).toEqual(["sonnet"]);
  });

  it("a model that has no such level takes a level's ask away", async () => {
    const {
      model,
      effort,
      asked,
      answer: say,
    } = await ask("agent-models.levels", runs("gpt-6.1-sol", { status: "working" }));
    effort("ultra", "gpt-6.1-sol");
    await say(no("working"));
    model("gpt-6-luna");
    expect(asked()).toEqual(["gpt-6-luna sending"]);
  });

  it("goes with its run, and stays while Godview is closed", async () => {
    const working = runs("claude-opus-5-6", { status: "working" });
    const {
      model,
      header,
      asked,
      calls,
      chrome,
      answer: say,
    } = await ask("agent-models.resolved", working);
    model("sonnet");
    await say(no("working"));
    header.follow(null);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(asked()).toEqual(["sonnet waits"]);
    chrome.publish(runs("claude-opus-5-6"));
    header.follow(chrome);
    expect(calls()).toEqual(["sonnet", "sonnet"]);
    chrome.publish(runs("claude-opus-5-6", { alive: false }));
    expect(asked()).toEqual([]);
    await say(SENT);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(asked()).toEqual([]);
    expect(calls()).toHaveLength(2);
  });

  it("tells its readers only when an ask moves", async () => {
    const run = runs("claude-opus-5-6");
    const { model, header, chrome, answer: say } = await ask("agent-models.resolved", run);
    model("sonnet");
    await say(SENT);
    const before = header.asks(run.runtimeRunId);
    chrome.publish(runs("claude-opus-5-6", { tokens: 999 }));
    expect(header.asks(run.runtimeRunId)).toBe(before);
    expect(before[0]?.part).toBe(MODEL);
  });
});
