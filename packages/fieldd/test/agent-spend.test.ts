// 2026-12-22 — the one count (agent-spend.ts): what a pane's sessions used, read from rosetta and never worked out here.
// The reader stands over the real `IndexService`; the daemon behind it is the scripted route's own counter
// (fixtures/fake-spend.mjs), so every expected figure is a sum of the requests a row names.
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  AGENT_CATALOG,
  type AgentListResult,
  type AgentSpendAmount,
  type AgentSpendFigure,
  AgentSpendResult,
  createAgentCatalogReaders,
  type IndexCatalogSession,
} from "@vibefield/contracts";
import { PROTOCOL_VERSION } from "@vibefield/rosetta-protocol/protocol-version";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IndexService } from "../src/agent-index";
import { RunLedger } from "../src/agent-run-ledger";
import { type AgentSpendOptions, clipSpend, createAgentSpend, peerSpend } from "../src/agent-spend";
import type { RosettadSupervisor } from "../src/rosettad-supervisor";
import type { SessionBound } from "../src/run-entry";
import { type SpendRequest, type SpendScript, spendAnswer } from "./fixtures/fake-spend.mjs";
import { testRecord } from "./index-record-fixture";

const NOW = Date.UTC(2026, 11, 22, 9, 0, 10);
const SECOND = 1_000;
const MIN = 60 * SECOND;
const HOUR = 60 * MIN;

/** One request of a session, $0.001 a token unless it says otherwise. */
const used = (
  root: string,
  at: number,
  tokens: number,
  over: Partial<SpendRequest> = {},
): SpendRequest => ({
  root,
  at,
  model: "claude-opus-5-6",
  tokens: { output: tokens },
  cost: { output: tokens * 1_000 },
  ...over,
});

let cleanup: Array<() => void> = [];
afterEach(() => {
  for (const fn of cleanup.reverse()) fn();
  cleanup = [];
  vi.useRealTimers();
});

interface Run {
  id: string;
  /** the conversations its ledger line names */
  held?: string[];
  provider?: string;
  profileId?: string;
  bornAt?: number;
  status?: string;
  /** the conversation it is in now */
  sessionId?: string;
  /** what its row's clock says: the time before it, and the whole of it once it has ended */
  beforeMs?: number;
  ranMs?: number;
  /** when its ledger line says the pane was open */
  open?: [fromMs: number, toMs: number][];
  /** the tokens its row says, where that is the run's own count */
  counted?: number;
}

function world(script: SpendScript, runs: Run[] = []) {
  vi.useFakeTimers({ now: NOW, toFake: ["setTimeout", "clearTimeout", "Date"] });
  const dir = mkdtempSync(join(tmpdir(), "vf-agent-spend-"));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));

  const asks: URLSearchParams[] = [];
  let gate: Promise<void> | undefined;
  const health = { phase: "ready", detail: null, pid: 1, protocolVersion: PROTOCOL_VERSION };
  const service = new IndexService({
    supervisor: {
      health: () => health,
      state: () => ({ ...health, origin: "http://127.0.0.1:65011", announce: null }),
    } as unknown as RosettadSupervisor,
    record: testRecord(join(dir, "enrollment.json")),
    expectedProtocolVersion: PROTOCOL_VERSION,
    fetchFn: async (input) => {
      const url = new URL(String(input));
      expect(url.pathname).toBe("/api/spend");
      asks.push(url.searchParams);
      const { status, body } = spendAnswer(script, url.searchParams);
      await gate;
      return new Response(JSON.stringify(body), {
        status,
        headers: { "x-rosetta-protocol-version": String(PROTOCOL_VERSION) },
      });
    },
  });

  const ledger = new RunLedger({ path: join(dir, "run-ledger.json") });
  const rows = new Map<string, IndexCatalogSession>();
  const catalog = Object.assign(new EventEmitter(), {
    ready: true,
    phase: "live" as AgentSpendOptions["catalog"]["phase"],
    sessions: { rows: () => [...rows.values()], get: (id: string) => rows.get(id) },
    runtimeOf: (id: string) => (rows.get(id) as { runtime?: string } | undefined)?.runtime,
  });
  /** rosetta has read this conversation: `s-x` is its id of the agent's own `x` */
  const file = (native: string, over: Partial<IndexCatalogSession> & { runtime?: string } = {}) => {
    const sessionId = over.sessionId ?? `s-${native}`;
    const at = (script.requests ?? []).flatMap((one) => (one.root === sessionId ? [one.at] : []));
    rows.set(sessionId, {
      device: "desk",
      sessionId,
      nativeSessionId: native,
      provider: "claude",
      runtime: "rt-own",
      activity: at.length > 0 ? { firstAt: Math.min(...at), lastAt: Math.max(...at) } : null,
      streamState: "live",
      ...over,
    });
    catalog.emit("changed");
  };

  let shown: Run[] = [];
  let listed = { sessions: [] } as unknown as AgentListResult;
  const foldListeners = new Set<(rows: AgentListResult) => void>();
  const show = (next: Run[]): void => {
    shown = next;
    for (const run of next) {
      ledger.note(run.id, { ranMs: 0 });
      ledger.hold(run.id, run.held ?? []);
      for (const [fromMs, toMs] of run.open ?? [])
        ledger.note(run.id, { ranMs: toMs, open: [{ fromMs, toMs }] });
    }
    listed = {
      sessions: next.map((run) => ({
        runtimeRunId: run.id,
        kind: run.provider ?? "claude",
        ...(run.profileId !== undefined ? { profileId: run.profileId } : {}),
        createdAt: new Date(run.bornAt ?? NOW - HOUR).toISOString(),
        ...(run.beforeMs !== undefined ? { carried: { ranMs: run.beforeMs } } : {}),
        ...(run.ranMs !== undefined ? { ranMs: run.ranMs } : {}),
        status: run.status ?? "idle",
        sessionId: run.sessionId ?? run.held?.at(-1) ?? "",
      })),
    } as unknown as AgentListResult;
    for (const emit of foldListeners) emit(listed);
  };
  show(runs);

  /** the Agent Profile each data folder belongs to; null is the agent's own */
  const profiles: Record<string, string | null> = { "rt-own": null, "rt-work": "work" };
  const bound = new Set<(bound: SessionBound) => void>();
  const raised: Array<[string, number]> = [];
  const start = () => {
    const spend = createAgentSpend({
      fold: {
        list: () => listed,
        subscribe(emit) {
          foldListeners.add(emit);
          return () => foldListeners.delete(emit);
        },
      },
      onSessionBound(listener) {
        bound.add(listener);
        return () => bound.delete(listener);
      },
      ledger,
      raiseClock: (run, ms) => raised.push([run, ms]),
      catalog: catalog as unknown as AgentSpendOptions["catalog"],
      index: {
        spend: (ask) => service.spend(ask),
        profileOf: async (runtime) => profiles[runtime],
      },
      agents: createAgentCatalogReaders(AGENT_CATALOG),
      rowOf: (run) => ({
        title: `row ${run}`,
        project: { name: "billing-api", seq: 4 },
        tokens: { total: shown.find((one) => one.id === run)?.counted },
      }),
      identity: { seq: () => 7 },
    });
    cleanup.push(() => spend.dispose());
    const told: (readonly string[])[] = [];
    spend.onMoved((runs) => told.push(runs));
    return { spend, told: () => told.length, read: () => told.splice(0).flat() };
  };
  const { spend, told, read } = start();
  return {
    spend,
    told,
    /** the runs named by what it said since the last look */
    read,
    start,
    script,
    asks,
    /** answers from now on wait for the returned call */
    holdAnswers: (): (() => void) => {
      let open = (): void => {};
      gate = new Promise((resolve) => {
        open = resolve;
      });
      return () => open();
    },
    file,
    profiles,
    forget: (id: string) => rows.delete(id),
    show,
    bind: (run: string, native: string) => {
      ledger.hold(run, [native]);
      for (const listener of bound)
        listener({ runtimeRunId: run, nativeSessionId: native } as SessionBound);
    },
    moved: (root: string | null) => catalog.emit("usage-moved", root),
    turn: (phase: string) => {
      catalog.phase = phase as typeof catalog.phase;
      catalog.emit("phase", phase);
      if (phase === "live") catalog.emit("usage-moved", null);
    },
    ledger,
    raised,
    catalog,
    after: (ms = 0) => vi.advanceTimersByTimeAsync(ms),
  };
}

const costOf = (requests: readonly SpendRequest[]): number =>
  requests.reduce(
    (all, one) => all + Object.values(one.cost ?? {}).reduce((sum, micro) => sum + micro, 0),
    0,
  );

describe("a pane's figure on its row", () => {
  it("covers every conversation the pane has held and every subagent, as the record counts them", async () => {
    const requests = [
      used("s-a", NOW - 3 * HOUR, 400),
      used("s-a", NOW - 3 * HOUR, 90, { member: "s-a-sub", kind: "Explore", model: "haiku" }),
      used("s-b", NOW - 7 * MIN, 60),
      used("s-b", NOW - 2 * MIN, 30),
      used("s-other", NOW - MIN, 5_000), // a session of no pane
    ];
    const w = world({ requests }, [{ id: "r1", held: ["a", "b"] }]);
    w.file("a");
    w.file("b");
    w.file("other");
    await w.after();
    const mine = requests.slice(0, 4);
    expect(w.spend.recordedOf("r1")).toEqual({
      usd: costOf(mine) / 1e6,
      tokens: 580,
      coverage: "complete",
      // the last five minutes, times twelve
      burnPerHour: (costOf([requests[3] as SpendRequest]) * 12) / 1e6,
      series: {
        stepMs: 30_000,
        lastStepAt: NOW - 10 * SECOND,
        steps: Array.from({ length: 20 }, (_, at) => (at === 5 ? 0.06 : at === 15 ? 0.03 : 0)),
      },
    });
    expect(w.spend.recordedOf("no-such-run")).toBeUndefined();
  });

  it("asks when something moved, once a second for everything that did", async () => {
    const w = world({ requests: [used("s-a", NOW - MIN, 1), used("s-b", NOW - MIN, 2)] }, [
      { id: "r1", held: ["a"] },
      { id: "r2", held: ["b"] },
    ]);
    w.file("a");
    w.file("b");
    await w.after();
    expect(w.asks).toHaveLength(1);
    expect(w.asks[0]?.get("sessions")).toBe("s-a,s-b");
    await w.after(10 * SECOND);
    expect(w.asks).toHaveLength(1);

    w.script.requests?.push(used("s-a", NOW + 10 * SECOND, 40), used("s-b", NOW + 10 * SECOND, 50));
    for (const root of ["s-a", "s-b", "s-a", "s-of-no-pane"]) w.moved(root);
    await w.after();
    for (let at = 0; at < 9; at += 1) {
      w.moved("s-a");
      await w.after(100);
    }
    expect(w.asks).toHaveLength(2);
    expect(w.asks[1]?.get("sessions")).toBe("s-a,s-b");
    await w.after(100);
    expect(w.asks).toHaveLength(3);
    expect(w.asks[2]?.get("sessions")).toBe("s-a");
    expect([w.spend.recordedOf("r1")?.tokens, w.spend.recordedOf("r2")?.tokens]).toEqual([41, 52]);
  });

  it("asks again for what moved while an ask was out, a conversation begun then too", async () => {
    const w = world({ requests: [used("s-a", NOW - HOUR, 1), used("s-b", NOW - HOUR, 2)] }, [
      { id: "r1", held: ["a"] },
    ]);
    w.file("a");
    w.file("b");
    const answer = w.holdAnswers();
    await w.after();
    w.script.requests?.push(used("s-a", NOW, 10));
    w.moved("s-a");
    w.bind("r1", "b");
    answer();
    await w.after();
    expect(w.spend.recordedOf("r1")?.tokens).toBe(1);
    await w.after(SECOND);
    expect(w.spend.recordedOf("r1")).toMatchObject({ tokens: 13, coverage: "complete" });
    expect(w.asks).toHaveLength(2);
  });

  it("is of its own agent and its own data folder: a copied folder holds the same ids", async () => {
    const w = world({ requests: [used("s-own", NOW - MIN, 10), used("s-work", NOW - MIN, 700)] }, [
      { id: "r1", held: ["a"] },
      { id: "r2", held: ["a"], profileId: "work" },
      { id: "r3", held: ["a"], provider: "codex" },
    ]);
    w.file("a", { sessionId: "s-own" });
    w.file("a", { sessionId: "s-work", runtime: "rt-work" });
    await w.after();
    expect(w.spend.recordedOf("r1")?.tokens).toBe(10);
    expect(w.spend.recordedOf("r2")?.tokens).toBe(700);
    expect(w.spend.recordedOf("r3")).toBeUndefined();
  });

  it("names rosetta's session of a conversation it holds, one as new as the ask too", async () => {
    const w = world({}, [
      { id: "r1", held: ["a"] },
      { id: "r2", held: ["a"], profileId: "work" },
    ]);
    w.file("a", { sessionId: "s-own" });
    w.file("a", { sessionId: "s-work", runtime: "rt-work" });
    expect(await w.spend.sessionIdOf("r1", "a")).toBe("s-own");
    expect(await w.spend.sessionIdOf("r2", "a")).toBe("s-work");
    w.bind("r1", "b");
    expect(await w.spend.sessionIdOf("r1", "b")).toBeUndefined();
    w.file("b");
    expect(await w.spend.sessionIdOf("r1", "b")).toBe("s-b");
    // another pane's conversation, and a pane that is not there
    expect(await w.spend.sessionIdOf("r2", "b")).toBeUndefined();
    expect(await w.spend.sessionIdOf("no-such-run", "a")).toBeUndefined();
  });

  it("goes on after /clear, and says `at least` while it works in a conversation the record has not read", async () => {
    const w = world({ requests: [used("s-a", NOW - HOUR, 100)] }, [{ id: "r1", held: ["a"] }]);
    w.file("a");
    await w.after();
    w.bind("r1", "b");
    await w.after(SECOND);
    // a new conversation nothing has been said in yet is no gap
    expect(w.spend.recordedOf("r1")).toMatchObject({ tokens: 100, coverage: "complete" });
    w.show([{ id: "r1", held: ["a", "b"], status: "working" }]);
    expect(w.spend.recordedOf("r1")).toMatchObject({ tokens: 100, coverage: "partial" });
    w.script.requests?.push(used("s-b", NOW, 11));
    w.file("b");
    await w.after(SECOND);
    expect(w.spend.recordedOf("r1")).toMatchObject({ tokens: 111, coverage: "complete" });
  });

  it("stands still at `at least` while rosetta is away, and until it has read what was written meanwhile", async () => {
    const w = world({ requests: [used("s-a", NOW - HOUR, 100)] }, [{ id: "r1", held: ["a"] }]);
    w.file("a");
    await w.after();
    const says = async (tokens: number, coverage: string): Promise<void> => {
      expect(w.spend.recordedOf("r1")).toMatchObject({ usd: tokens / 1e3, tokens, coverage });
      const { sessions } = await w.spend.read(
        { sinceMs: 0, stepMs: MIN, runtimeRunId: "r1" },
        true,
      );
      expect(sessions[0]?.total).toMatchObject({ tokens, coverage });
    };
    await says(100, "complete");
    w.turn("stale");
    await says(100, "partial");
    // back, and not asked yet
    w.turn("live");
    await says(100, "partial");
    // it answers before it has read what was written while it was away
    await w.after(SECOND);
    await says(100, "partial");
    w.script.requests?.push(used("s-a", NOW, 11));
    w.moved("s-a");
    await w.after(SECOND);
    await says(111, "partial");
    await w.after(10 * SECOND);
    await says(111, "complete");
    const asked = w.asks.length;
    await w.after(MIN);
    expect(w.asks).toHaveLength(asked);
    // an answer on its way as the stream breaks says nothing of what comes after
    const letIn = w.holdAnswers();
    w.moved("s-a");
    await w.after(SECOND);
    w.turn("stale");
    letIn();
    await w.after();
    await says(111, "partial");
  });

  it("names the runs it has read more of: at the first match, when one moves, and all when rosetta is back", async () => {
    const w = world({ requests: [used("s-a", NOW - HOUR, 1), used("s-b", NOW - HOUR, 2)] }, [
      { id: "r1", held: ["a"] },
      { id: "r2", held: ["b"] },
      { id: "r3", held: ["c"] },
    ]);
    w.file("a");
    w.file("b");
    await w.after();
    expect(w.read()).toEqual(["r1", "r2"]);
    w.moved("s-b");
    await w.after(SECOND);
    expect(w.read()).toEqual(["r2"]);
    w.turn("stale");
    expect(w.read()).toEqual([]);
    w.turn("live");
    await w.after(SECOND);
    expect(w.read()).toEqual(["r1", "r2"]);
  });

  it("tries a refused ask again, and stands still at `at least` until it is answered", async () => {
    const w = world({ requests: [used("s-a", NOW - HOUR, 100)] }, [{ id: "r1", held: ["a"] }]);
    w.file("a");
    await w.after();
    w.script.status = 503;
    w.moved("s-a");
    await w.after(SECOND);
    expect(w.spend.recordedOf("r1")).toMatchObject({ usd: 0.1, tokens: 100, coverage: "partial" });
    w.script.status = undefined;
    const before = w.asks.length;
    await w.after(4 * SECOND);
    expect(w.asks).toHaveLength(before);
    await w.after(SECOND);
    expect(w.asks).toHaveLength(before + 1);
    expect(w.spend.recordedOf("r1")).toMatchObject({ tokens: 100, coverage: "complete" });
  });

  it("says `at least` for a session whose store is still being read, and the others whole", async () => {
    const w = world(
      { requests: [used("s-a", NOW - HOUR, 1), used("s-b", NOW - HOUR, 2)], withheld: [] },
      [
        { id: "r1", held: ["a"] },
        { id: "r2", held: ["b"] },
      ],
    );
    w.file("a");
    w.file("b");
    await w.after();
    w.script.withheld = ["s-a"];
    w.moved(null);
    await w.after(SECOND);
    expect(w.spend.recordedOf("r1")).toMatchObject({ tokens: 1, coverage: "partial" });
    expect(w.spend.recordedOf("r2")).toMatchObject({ tokens: 2, coverage: "complete" });
    w.script.withheld = [];
    await w.after(5 * SECOND);
    expect(w.spend.recordedOf("r1")).toMatchObject({ tokens: 1, coverage: "complete" });
  });

  it("stands still once the index holds its conversation no more, asks for it no longer, and goes on when it is back", async () => {
    const w = world({ requests: [used("s-a", NOW - MIN, 400)] }, [{ id: "r1", held: ["a"] }]);
    w.file("a");
    await w.after();
    expect(w.spend.recordedOf("r1")).toMatchObject({ tokens: 400, coverage: "complete" });
    // its History is cleared while the pane is open
    w.script.withheld = ["s-a"];
    w.forget("s-a");
    w.catalog.emit("changed");
    w.moved(null);
    await w.after(MIN);
    const asked = w.asks.length;
    await w.after(10 * MIN);
    expect(w.asks.length).toBe(asked);
    expect(w.spend.recordedOf("r1")).toMatchObject({ usd: 0.4, tokens: 400, coverage: "partial" });
    // and rosetta reads it again
    w.script.withheld = [];
    w.script.requests?.push(used("s-a", NOW + 11 * MIN, 50));
    w.file("a");
    await w.after(SECOND);
    expect(w.spend.recordedOf("r1")).toMatchObject({
      usd: 0.45,
      tokens: 450,
      coverage: "complete",
    });
  });

  it("stands at the last figure known after a restart, until each of its conversations is read again", async () => {
    const requests = [used("s-a", NOW - HOUR, 900), used("s-b", NOW - HOUR, 100)];
    const w = world({ requests }, [{ id: "r1", held: ["a", "b"] }]);
    w.file("a");
    w.file("b");
    await w.after();
    expect(w.ledger.read("r1")?.recorded).toEqual({ usd: 1, tokens: 1_000 });

    // the next fieldd, and a rosetta that is reading its folders again
    w.forget("s-a");
    w.forget("s-b");
    const next = w.start();
    expect(next.spend.recordedOf("r1")).toEqual({ usd: 1, tokens: 1_000, coverage: "partial" });
    w.file("b");
    await w.after(SECOND);
    expect(next.spend.recordedOf("r1")).toEqual({ usd: 1, tokens: 1_000, coverage: "partial" });
    expect(w.ledger.read("r1")?.recorded).toEqual({ usd: 1, tokens: 1_000 });
    // read again it may be less: what a fork copied is counted once now
    requests[0] = used("s-a", NOW - HOUR, 700);
    w.file("a");
    await w.after(SECOND);
    expect(next.spend.recordedOf("r1")).toEqual({ usd: 0.8, tokens: 800, coverage: "complete" });
  });

  it("leaves a session two panes have held to the later one: it is counted once", async () => {
    const w = world({ requests: [used("s-a", NOW - HOUR, 100), used("s-b", NOW - HOUR, 7)] }, [
      { id: "later", held: ["a"], bornAt: NOW - MIN },
      { id: "older", held: ["a"], bornAt: NOW - HOUR },
      { id: "both", held: ["b", "a"], bornAt: NOW - 2 * HOUR },
    ]);
    w.file("a");
    w.file("b");
    await w.after();
    expect(w.spend.recordedOf("later")).toMatchObject({ usd: 0.1, tokens: 100 });
    expect(w.spend.recordedOf("both")).toMatchObject({ usd: 0.007, tokens: 7 });
    // nothing is left to it, which is no $0
    expect(w.spend.recordedOf("older")).toEqual({ tokens: 0, coverage: "unavailable" });
  });

  it("says no cost where nothing has a price, and `at least` where part has none or was not recorded", async () => {
    const w = world(
      {
        requests: [
          used("s-a", NOW - HOUR, 100, { cost: undefined }),
          used("s-b", NOW - HOUR, 100, { cost: undefined }),
          used("s-b", NOW - HOUR, 5),
          used("s-c", NOW - HOUR, 5, { unrecorded: true }),
          // a fee that belongs to no token
          used("s-d", NOW - HOUR, 0, { cost: { other: 10_000 } }),
        ],
      },
      ["a", "b", "c", "d", "e"].map((native) => ({ id: `r-${native}`, held: [native] })),
    );
    for (const native of ["a", "b", "c", "d", "e"]) w.file(native);
    await w.after();
    expect(w.spend.recordedOf("r-a")).toEqual({ tokens: 100, coverage: "unavailable" });
    expect(w.spend.recordedOf("r-b")).toEqual({ usd: 0.005, tokens: 105, coverage: "partial" });
    expect(w.spend.recordedOf("r-c")).toEqual({ usd: 0.005, tokens: 5, coverage: "partial" });
    expect(w.spend.recordedOf("r-d")).toEqual({ usd: 0.01, tokens: 0, coverage: "complete" });
    // read, and nothing used: the row says its own
    expect(w.spend.recordedOf("r-e")).toBeUndefined();
  });

  it("lets the rate and the short window pass with the clock alone, and then is quiet", async () => {
    const w = world({ requests: [used("s-a", NOW - 5 * SECOND, 100)] }, [
      { id: "r1", held: ["a"] },
    ]);
    w.file("a");
    await w.after();
    expect(w.spend.recordedOf("r1")).toMatchObject({ burnPerHour: 1.2 });
    const first = w.told();
    await w.after(30 * SECOND);
    expect(w.told()).toBe(first + 1);
    await w.after(4.5 * MIN);
    expect(w.spend.recordedOf("r1")).not.toHaveProperty("burnPerHour");
    expect(w.spend.recordedOf("r1")?.series?.steps.at(-11)).toBe(0.1);
    await w.after(5 * MIN);
    expect(w.spend.recordedOf("r1")).toEqual({ usd: 0.1, tokens: 100, coverage: "complete" });
    const last = w.told();
    await w.after(HOUR);
    expect(w.told()).toBe(last);
    expect(w.asks).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("raises the clock of a session begun outside VibeField to what it worked before its pane", async () => {
    const born = NOW - HOUR;
    const w = world(
      {
        requests: [used("s-a", born - 3 * HOUR, 5), used("s-b", born + MIN, 5)],
        worked: {
          "s-a": [
            [born - 3 * HOUR, born - 2 * HOUR],
            [born - 10 * MIN, born + 10 * MIN],
          ],
          "s-b": [[born + MIN, NOW]],
        },
      },
      [
        { id: "outside", held: ["a"], bornAt: born },
        { id: "ours", held: ["b"], bornAt: born },
      ],
    );
    w.file("a");
    w.file("b");
    await w.after();
    expect(w.raised).toEqual([["outside", 70 * MIN]]);
    w.moved("s-a");
    await w.after(SECOND);
    expect(w.raised).toHaveLength(1);
  });
});

/** Parts laid together, as a reader checks an answer. */
const laid = (parts: readonly AgentSpendAmount[]) => ({
  tokens: parts.reduce((all, one) => all + one.tokens, 0),
  costMicroUsd: parts.reduce((all, one) => all + (one.costMicroUsd ?? 0), 0),
});
const whole = (figure: AgentSpendFigure) => ({
  tokens: figure.tokens,
  costMicroUsd: figure.costMicroUsd,
});

describe("agent.spend", () => {
  const ask = { sinceMs: NOW - 2 * HOUR, untilMs: NOW, stepMs: 5 * MIN };

  it("a pane: its kinds, models, subagents and steps each add up to its window, and its life to its row", async () => {
    const requests = [
      used("s-a", NOW - 5 * HOUR, 1_000),
      used("s-a", NOW - 100 * MIN, 40, {
        tokens: { input: 4, cache_write: 10, cache_write_1h: 6, cache_read: 12, output: 8 },
        cost: { input: 20, cache_write: 160, cache_read: 6, output: 200 },
      }),
      used("s-a", NOW - 90 * MIN, 9, { member: "x", kind: "Explore", model: "haiku" }),
      used("s-a", NOW - 89 * MIN, 0, { member: "x", model: "haiku", cost: { other: 10_000 } }),
      used("s-b", NOW - 20 * MIN, 300),
      used("s-b", NOW - 19 * MIN, 2, { member: "y", kind: "Plan" }),
    ];
    const worked: SpendScript["worked"] = {
      "s-a": [[NOW - 100 * MIN, NOW - 88 * MIN]],
      x: [[NOW - 91 * MIN, NOW - 88 * MIN]],
      "s-b": [[NOW - 20 * MIN, NOW - 15 * MIN]],
      y: [[NOW - 19 * MIN, NOW - 18 * MIN]],
    };
    const w = world({ requests, worked }, [{ id: "r1", held: ["a", "b"] }]);
    w.file("a");
    w.file("b");
    await w.after();
    // the row's ask is its short window alone; the card's is everything the record can say of the pane
    expect(Object.fromEntries(w.asks[0] ?? [])).toEqual({
      since_ms: String(NOW - 10 * SECOND - 19 * 30 * SECOND),
      step_ms: "30000",
      sessions: "s-a,s-b",
    });
    const answer = await w.spend.read({ ...ask, runtimeRunId: "r1" }, true);
    expect(Object.fromEntries(w.asks.at(-1) ?? [])).toEqual({
      since_ms: String(ask.sinceMs),
      until_ms: String(ask.untilMs),
      step_ms: String(ask.stepMs),
      sessions: "s-a,s-b",
      split: "kind",
      members: "true",
      worked: "true",
    });
    expect(AgentSpendResult.parse(answer)).toEqual(answer);
    expect(answer.sessions).toHaveLength(1);
    const pane = answer.sessions[0];
    if (pane === undefined) throw new Error("no session");
    expect(pane).toMatchObject({
      key: "s-a",
      runtimeRunId: "r1",
      provider: "claude",
      title: "row r1",
      project: { name: "billing-api", seq: 4 },
      firstMs: NOW - 5 * HOUR,
      lastMs: NOW - 19 * MIN,
      workedMs: 17 * MIN,
    });
    expect(whole(pane.window)).toEqual({ tokens: 351, costMicroUsd: costOf(requests.slice(1)) });
    // the row and the card say one number
    const row = w.spend.recordedOf("r1");
    expect(whole(pane.total)).toEqual({
      tokens: row?.tokens,
      costMicroUsd: Math.round((row?.usd ?? 0) * 1e6),
    });
    for (const parts of [pane.steps, pane.models, pane.members])
      expect(laid(parts ?? [])).toEqual(whole(pane.window));
    for (const figure of [pane.window, ...(pane.models ?? []), ...(pane.members ?? [])])
      expect(laid(Object.values(figure.byKind ?? {}) as AgentSpendAmount[])).toEqual(whole(figure));
    expect(pane.window.byKind).toMatchObject({
      input: { tokens: 4, costMicroUsd: 20 },
      cacheWrite: { tokens: 16, costMicroUsd: 160 },
      cacheRead: { tokens: 12, costMicroUsd: 6 },
      other: { tokens: 0, costMicroUsd: 10_000 },
    });
    expect(
      pane.members?.map(({ id, root, kind, model, tokens, workedMs }) => [
        id,
        root,
        kind,
        model,
        tokens,
        workedMs,
      ]),
    ).toEqual([
      ["s-a", true, undefined, "claude-opus-5-6", 340, 17 * MIN],
      ["x", false, "Explore", "haiku", 9, 3 * MIN],
      ["y", false, "Plan", "claude-opus-5-6", 2, MIN],
    ]);
    for (const member of pane.members ?? [])
      expect(laid(member.steps ?? [])).toEqual(whole(member));
    expect(pane.steps?.map((step) => step.at)).toEqual(
      [...(pane.steps ?? [])].map((step) => step.at).sort((a, b) => a - b),
    );
    expect(pane.steps?.reduce((all, step) => all + (step.workedMs ?? 0), 0)).toBe(17 * MIN);
  });

  it("says the forty dearest subagents apart, and the rest as one", async () => {
    const requests = Array.from({ length: 45 }, (_, n) =>
      used("s-a", NOW - 30 * MIN, n + 1, { member: `sub-${n}`, kind: "Explore" }),
    );
    const w = world({ requests }, [{ id: "r1", held: ["a"] }]);
    w.file("a");
    await w.after();
    const { sessions } = await w.spend.read({ ...ask, runtimeRunId: "r1" }, true);
    const members = sessions[0]?.members ?? [];
    expect(members).toHaveLength(42);
    expect(members[0]).toMatchObject({ id: "s-a", root: true, tokens: 0 });
    expect(members[1]).toMatchObject({ id: "sub-44", tokens: 45 });
    expect(members.at(-1)).toMatchObject({ others: 5, root: false, tokens: 15 });
    expect(members.at(-1)).not.toHaveProperty("id");
    expect(laid(members)).toEqual(whole(sessions[0]?.window as AgentSpendFigure));
  });

  // Every row's pane was born an hour ago, and its session's first request came at `first`.
  const DAY = 24 * HOUR;
  const born = NOW - HOUR;
  const now = { fromMs: born, toMs: NOW, openMs: HOUR };
  it.each<[says: string, run: Omit<Run, "id">, first: number, open: object[]]>([
    [
      "each run of it, to the moment",
      {
        beforeMs: 3 * HOUR,
        open: [
          [born - 5 * DAY, born - 5 * DAY + HOUR],
          [born - 2 * DAY, born - 2 * DAY + 2 * HOUR],
          [born, NOW - 20_000], // the ledger's line of a run that runs is half a minute old at most
        ],
      },
      born - 5 * DAY + MIN,
      [
        { fromMs: born - 5 * DAY, toMs: born - 5 * DAY + HOUR, openMs: HOUR },
        { fromMs: born - 2 * DAY, toMs: born - 2 * DAY + 2 * HOUR, openMs: 2 * HOUR },
        now,
      ],
    ],
    [
      "a clock from before the ledger kept moments: one stretch, open for part of it, before the runs it knows",
      {
        beforeMs: 7 * HOUR,
        open: [
          [born - 2 * DAY, born - 2 * DAY + 2 * HOUR],
          [born, NOW],
        ],
      },
      born - 9 * DAY,
      [
        { fromMs: born - 9 * DAY, toMs: born - 2 * DAY, openMs: 5 * HOUR },
        { fromMs: born - 2 * DAY, toMs: born - 2 * DAY + 2 * HOUR, openMs: 2 * HOUR },
        now,
      ],
    ],
    [
      "a session begun outside VibeField: the same, up to its pane",
      { beforeMs: 70 * MIN, open: [[born, NOW]] },
      born - 3 * HOUR,
      [{ fromMs: born - 3 * HOUR, toMs: born, openMs: 70 * MIN }, now],
    ],
    [
      "one that went on outside between two of its runs: nothing tells that time from the run before it",
      {
        beforeMs: 90 * MIN,
        open: [
          [born - DAY, born - DAY + HOUR],
          [born, NOW],
        ],
      },
      born - DAY - SECOND, // an agent handed its first prompt records it before fieldd has its pane
      [{ fromMs: born - DAY - SECOND, toMs: born, openMs: 90 * MIN }, now],
    ],
    [
      "a clock longer than its session is old: open all of that time",
      { beforeMs: 2 * HOUR },
      born - HOUR,
      [{ fromMs: born - 2 * HOUR, toMs: born, openMs: 2 * HOUR }, now],
    ],
    [
      "a run that has ended: to its end",
      {
        beforeMs: HOUR,
        ranMs: 100 * MIN,
        open: [
          [born - DAY, born - DAY + HOUR],
          [born, born + 40 * MIN],
        ],
      },
      born - DAY + MIN,
      [
        { fromMs: born - DAY, toMs: born - DAY + HOUR, openMs: HOUR },
        { fromMs: born, toMs: born + 40 * MIN, openMs: 40 * MIN },
      ],
    ],
  ])("says when a pane was open: %s", async (_says, run, first, open) => {
    const w = world({ requests: [used("s-a", first, 5), used("s-a", born + MIN, 5)] }, [
      { id: "r1", held: ["a"], bornAt: born, ...run },
    ]);
    w.file("a");
    await w.after();
    const answer = await w.spend.read({ runtimeRunId: "r1", sinceMs: 0, untilMs: NOW }, true);
    expect(AgentSpendResult.parse(answer)).toEqual(answer);
    expect(answer.sessions[0]?.open).toEqual(open);
    // the window is the pane's life, and that is all of what it used
    expect(answer.sinceMs).toBe(Math.min(first, answer.sessions[0]?.open?.[0]?.fromMs ?? 0));
    expect(answer.sessions[0]?.window.tokens).toBe(10);
    // laid end to end, they are the clock of its header
    expect(answer.sessions[0]?.open?.reduce((all, one) => all + one.openMs, 0)).toBe(
      run.ranMs ?? (run.beforeMs ?? 0) + HOUR,
    );
  });

  it("cuts a pane's whole life in steps no finer than the record gives, and says which", async () => {
    const first = NOW - 50 * HOUR;
    const requests = [used("s-a", first, 7), used("s-a", NOW - MIN, 9)];
    const w = world({ requests }, [{ id: "r1", held: ["a"] }]);
    w.file("a");
    await w.after();
    const read = (sinceMs: number, stepMs?: number, untilMs = NOW) =>
      w.spend.read({ runtimeRunId: "r1", sinceMs, untilMs, stepMs }, true);

    const life = await read(0, SECOND);
    expect(life).toMatchObject({ sinceMs: first, untilMs: NOW, stepMs: 18_000 });
    expect(w.asks.at(-1)?.get("since_ms")).toBe(String(first));
    expect(w.asks.at(-1)?.get("step_ms")).toBe("18000");
    expect(laid(life.sessions[0]?.steps ?? [])).toEqual(
      whole(life.sessions[0]?.total as AgentSpendFigure),
    );
    // one it can give is given, over no more than was asked, and none is made where none was asked for
    expect(await read(NOW - HOUR, SECOND)).toMatchObject({
      sinceMs: NOW - HOUR,
      stepMs: SECOND,
      sessions: [{ window: { tokens: 9 }, total: { tokens: 16 } }],
    });
    expect(await read(0)).not.toHaveProperty("stepMs");
    // a window that ended before the pane began holds nothing of it
    const before = await read(first - 2 * HOUR, SECOND, first - HOUR);
    expect(before).toMatchObject({ sinceMs: first - 2 * HOUR, untilMs: first - HOUR });
    expect(before.sessions[0]).toMatchObject({ window: { tokens: 0 }, total: { tokens: 16 } });
  });

  it("every session: a pane's conversations as one, the dearest first, those of an agent not offered left out", async () => {
    const requests = [
      used("s-a", NOW - 5 * HOUR, 1_000),
      used("s-b", NOW - 20 * MIN, 30),
      used("s-gone", NOW - 30 * MIN, 500),
      used("s-idle", NOW - 6 * HOUR, 9_000),
      used("s-new", NOW - 5 * MIN, 9_000),
    ];
    const runtimes = { "s-gone": "codex", "s-new": "an-agent-of-tomorrow" };
    const w = world({ requests, runtimes }, [{ id: "r1", held: ["a", "b"] }]);
    w.file("a");
    w.file("b");
    w.file("gone", { provider: "codex", title: "Split the writer", cwd: "/work/invoices" });
    await w.after();
    const answer = await w.spend.read(ask, true);
    expect(AgentSpendResult.parse(answer)).toEqual(answer);
    expect(answer).toMatchObject({ ...ask, truncated: false });
    expect(answer.sessions.map((one) => [one.key, one.runtimeRunId, one.window.tokens])).toEqual([
      ["s-gone", undefined, 500],
      ["s-a", "r1", 30],
    ]);
    // the pane's whole life covers the conversation this window does not reach
    expect(answer.sessions[1]?.total.tokens).toBe(1_030);
    expect(answer.sessions[0]).toMatchObject({
      provider: "codex",
      title: "Split the writer",
      project: { name: "invoices", seq: 7 },
    });
    for (const one of answer.sessions) {
      expect(laid(one.steps ?? [])).toEqual(whole(one.window));
      expect(one).not.toHaveProperty("members");
      expect(one).not.toHaveProperty("open");
    }
    // a caller that may not read History sees what runs
    const { sessions } = await w.spend.read(ask, false);
    expect(sessions.map((one) => one.runtimeRunId)).toEqual(["r1"]);
  });

  it("after a restart is whole from its first answer, and says `at least` wherever it holds less than the row", async () => {
    const requests = [used("s-a", NOW - 3 * HOUR, 900), used("s-b", NOW - MIN, 100)];
    const w = world({ requests }, [{ id: "r1", held: ["a", "b"] }]);
    w.file("a");
    w.file("b");
    const said = async (spend: typeof w.spend, runtimeRunId?: string) => {
      const { sessions } = await spend.read({ ...ask, runtimeRunId }, true);
      return sessions.map((one) => [one.runtimeRunId, one.total.tokens, one.total.coverage]);
    };
    // before a figure of the pane was ever kept: every session's answer holds what the window cuts, and no more yet
    expect(await said(w.spend)).toEqual([["r1", 100, "partial"]]);
    await w.after();

    // the next fieldd, before it has asked for its rows
    const next = w.start().spend;
    expect(await said(next, "r1")).toEqual([["r1", 1_000, "complete"]]);
    expect(await said(next)).toEqual([["r1", 100, "partial"]]);
    await w.after(SECOND);
    expect(await said(next)).toEqual([["r1", 1_000, "complete"]]);

    // and one whose rosetta reads its folders again: the row stands at the last figure known, and this is less
    w.forget("s-a");
    const again = w.start().spend;
    await w.after(SECOND);
    expect(again.recordedOf("r1")).toEqual({ usd: 1, tokens: 1_000, coverage: "partial" });
    expect(await said(again, "r1")).toEqual([["r1", 100, "partial"]]);
    expect(await said(again)).toEqual([["r1", 100, "partial"]]);
  });

  it("a pane whose data folder is known late is matched by the ask, and its row follows", async () => {
    const w = world({ requests: [used("s-a", NOW - MIN, 100)] }, [{ id: "r1", held: ["a"] }]);
    w.file("a", { runtime: "rt-new" });
    await w.after(MIN);
    expect(w.spend.recordedOf("r1")).toBeUndefined();
    w.profiles["rt-new"] = null;
    const { sessions } = await w.spend.read({ ...ask, runtimeRunId: "r1" }, true);
    expect(sessions[0]?.total.tokens).toBe(100);
    await w.after(SECOND);
    expect(w.spend.recordedOf("r1")?.tokens).toBe(100);
  });

  it("refuses a run that is not there and an index that has read nothing, and answers no session while what a run has counted is not read", async () => {
    const w = world({ runtimes: { "s-b": "claude-code", "s-c": "claude-code" } }, [
      { id: "r1", held: ["a"], provider: "kimi", counted: 5 },
      { id: "r2", held: ["b"], counted: 5 },
      { id: "r3", held: ["c"] },
    ]);
    await expect(w.spend.read({ ...ask, runtimeRunId: "gone" }, true)).rejects.toMatchObject({
      kind: "NOT_FOUND",
    });
    w.file("b");
    w.file("c");
    await w.after();
    expect(w.asks.at(-1)?.get("sessions")).toBe("s-b,s-c");
    // an agent rosetta does not read, a session whose use it has not read yet, and one that has used nothing
    for (const [runtimeRunId, said] of Object.entries({ r1: [], r2: [], r3: [[0, "complete"]] })) {
      expect(w.spend.recordedOf(runtimeRunId)).toBeUndefined();
      const { sessions } = await w.spend.read({ ...ask, runtimeRunId }, true);
      expect(sessions.map(({ total }) => [total.tokens, total.coverage])).toEqual(said);
    }
    w.catalog.ready = false;
    w.catalog.phase = "connecting";
    await expect(w.spend.read(ask, true)).rejects.toMatchObject({
      kind: "UNAVAILABLE",
      details: { service: "index", state: "connecting" },
    });
  });

  it("another screen reads no colour and a bounded title, and an answer too long keeps those that used the most", async () => {
    const requests = ["a", "b", "c"].map((native, at) => used(`s-${native}`, NOW - MIN, 3 - at));
    const w = world({ requests });
    for (const native of ["a", "b", "c"])
      w.file(native, { title: "long ".repeat(200), cwd: "/work/app" });
    const answer = await w.spend.read(ask, true);
    const cut = peerSpend(answer);
    expect(cut.sessions.map((one) => one.project)).toEqual(
      Array.from({ length: 3 }, () => ({ name: "app" })),
    );
    expect(cut.sessions.every((one) => (one.title?.length ?? 0) <= 280)).toBe(true);
    expect(clipSpend(answer)).toBe(answer);
    const two = clipSpend(answer, 2);
    expect([two.truncated, two.sessions.map((one) => one.key)]).toEqual([true, ["s-a", "s-b"]]);
    const one = Buffer.byteLength(JSON.stringify(answer.sessions[0]));
    expect(clipSpend(answer, 100, one + 5).sessions).toHaveLength(1);
  });
});
