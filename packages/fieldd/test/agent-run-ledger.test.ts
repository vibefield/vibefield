// PF-21 (2026-11-23) — the run ledger: what each run has run and used so far, kept across a resume and a restart.
// The file's own rules (a clock never runs backward, a figure that is no amount is left out, a file that does not
// parse costs the figures and nothing else) and the pure sums the runtime makes with it.
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentMonitorMirror } from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import {
  carriedFrom,
  combineCoverage,
  ownUsage,
  RUN_LEDGER_MAX_RUNS,
  RUN_LEDGER_MAX_STRETCHES,
  RunLedger,
  recordedRanMs,
  runTotals,
} from "../src/agent-run-ledger";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function ledgerAt(now: () => Date = () => new Date("2026-11-23T10:00:00.000Z")): {
  ledger: RunLedger;
  path: string;
} {
  const root = mkdtempSync(join(tmpdir(), "vf-run-ledger-"));
  roots.push(root);
  const path = join(root, "agents", "run-ledger.json");
  return { ledger: new RunLedger({ path, now }), path };
}

function mirror(usage: Record<string, unknown> | undefined): AgentMonitorMirror {
  return {
    schemaVersion: 3,
    runtimeEpoch: 1,
    revision: 1,
    runtimeRunId: "run-1",
    status: "idle",
    statusSince: "2026-11-23T09:00:00.000Z",
    blockers: [],
    alive: true,
    ...(usage !== undefined ? { usage } : {}),
  } as AgentMonitorMirror;
}

const BORN = "2026-11-23T09:00:00.000Z";
const at = (iso: string): number => Date.parse(iso);

describe("PF-21 — a run's totals", () => {
  it("is the run's own time and count when it carries nothing", () => {
    expect(
      runTotals({
        carried: undefined,
        createdAt: BORN,
        untilMs: at("2026-11-23T09:30:00.000Z"),
        own: { usd: 1.25, coverage: "complete", tokens: 500 },
      }),
    ).toEqual({
      ranMs: 30 * 60_000,
      usd: 1.25,
      coverage: "complete",
      tokens: 500,
      open: [{ fromMs: at(BORN), toMs: at("2026-11-23T09:30:00.000Z") }],
    });
  });

  it("goes on from what the run carried in: the clock, the cost and the tokens", () => {
    expect(
      runTotals({
        carried: { ranMs: 2 * 3_600_000, usd: 10, tokens: 2_000_000 },
        createdAt: BORN,
        untilMs: at("2026-11-23T09:05:00.000Z"),
        own: { usd: 0.5, coverage: "complete", tokens: 100 },
      }),
    ).toEqual({
      ranMs: 2 * 3_600_000 + 5 * 60_000,
      usd: 10.5,
      coverage: "complete",
      tokens: 2_000_100,
      // the run's own: when it was open before is the ledger's to know
      open: [{ fromMs: at(BORN), toMs: at("2026-11-23T09:05:00.000Z") }],
    });
  });

  it("has the carried figures before the run has counted anything", () => {
    expect(
      runTotals({
        carried: { ranMs: 60_000, usd: 4.5, coverage: "partial", tokens: 900 },
        createdAt: BORN,
        untilMs: at(BORN),
        own: {},
      }),
    ).toMatchObject({ ranMs: 60_000, usd: 4.5, coverage: "partial", tokens: 900 });
  });

  it("says a floor when either half went unpriced, and no cost at all when neither names one", () => {
    const base = { createdAt: BORN, untilMs: at(BORN) };
    expect(
      runTotals({ ...base, carried: { usd: 3 }, own: { usd: 1, coverage: "partial" } }).coverage,
    ).toBe("partial");
    expect(
      runTotals({
        ...base,
        carried: { usd: 3, coverage: "partial" },
        own: { usd: 1, coverage: "complete" },
      }).coverage,
    ).toBe("partial");
    const unpriced = runTotals({ ...base, carried: { ranMs: 5 }, own: { tokens: 7 } });
    expect(unpriced).toMatchObject({ ranMs: 5, tokens: 7 });
    expect(unpriced).not.toHaveProperty("usd");
    expect(unpriced).not.toHaveProperty("coverage");
  });

  it("counts no time before a birth it cannot read or one the clock has not reached", () => {
    expect(
      runTotals({ carried: { ranMs: 9 }, createdAt: "not a time", untilMs: 5_000, own: {} }),
    ).toEqual({ ranMs: 9 });
    expect(
      runTotals({ carried: undefined, createdAt: BORN, untilMs: at(BORN) - 5_000, own: {} }).ranMs,
    ).toBe(0);
    // a carried figure that is no amount carries nothing
    expect(
      runTotals({
        carried: { ranMs: -4, usd: Number.NaN, tokens: -1 },
        createdAt: BORN,
        untilMs: at(BORN),
        own: {},
      }),
    ).toEqual({ ranMs: 0, open: [{ fromMs: at(BORN), toMs: at(BORN) }] });
  });

  it("reads a mirror's own count, and nothing a mirror does not say", () => {
    expect(ownUsage(undefined)).toEqual({});
    expect(ownUsage(mirror(undefined))).toEqual({});
    expect(
      ownUsage(mirror({ costUsd: 1.5, costCoverage: "complete", cumulativeTokens: 40 })),
    ).toEqual({ usd: 1.5, coverage: "complete", tokens: 40 });
    // tokens no price reached: the whole is a floor
    expect(ownUsage(mirror({ cumulativeTokens: 40 }))).toEqual({ coverage: "partial", tokens: 40 });
    expect(ownUsage(mirror({ costUsd: 2, costCoverage: "unavailable" }))).toEqual({
      usd: 2,
      coverage: "partial",
    });
    expect(ownUsage(mirror({ costUsd: Number.NaN, cumulativeTokens: -3 }))).toEqual({});
  });

  it("joins two coverages", () => {
    expect(combineCoverage(undefined, undefined)).toBeUndefined();
    expect(combineCoverage("complete", undefined)).toBe("complete");
    expect(combineCoverage(undefined, "partial")).toBe("partial");
    expect(combineCoverage("complete", "complete")).toBe("complete");
    expect(combineCoverage("complete", "partial")).toBe("partial");
  });

  it("hands a line on as what the next run carries", () => {
    expect(carriedFrom({ ranMs: 7, usd: 2, coverage: "complete", tokens: 3 })).toEqual({
      ranMs: 7,
      usd: 2,
      coverage: "complete",
      tokens: 3,
    });
    expect(carriedFrom({ ranMs: 7 })).toEqual({ ranMs: 7 });
  });
});

describe("PF-21 — what a record alone can say of its session's time", () => {
  it("is its carried time plus birth to an exit fieldd saw", () => {
    expect(
      recordedRanMs({
        createdAt: BORN,
        carried: { ranMs: 60_000 },
        exited: { at: "2026-11-23T09:10:00.000Z", reason: "exited" },
      }),
    ).toBe(60_000 + 10 * 60_000);
  });

  it("says nothing with no exit, or with an exit a later boot stamped", () => {
    expect(recordedRanMs({ createdAt: BORN })).toBeUndefined();
    expect(
      recordedRanMs({
        createdAt: BORN,
        exited: { at: "2026-11-24T09:00:00.000Z", reason: "unknown" },
      }),
    ).toBeUndefined();
    expect(
      recordedRanMs({
        createdAt: BORN,
        exited: { at: "2026-11-23T08:00:00.000Z", reason: "exited" },
      }),
    ).toBeUndefined();
  });
});

describe("PF-21 — the run ledger's file", () => {
  it("keeps a run's line across a daemon: written 0600, read back by the next", () => {
    const { ledger, path } = ledgerAt();
    expect(ledger.read("run-1")).toBeUndefined();
    ledger.note("run-1", { ranMs: 90_000, usd: 1.5, coverage: "complete", tokens: 400 });
    ledger.note("run-2", { ranMs: 5_000 });
    ledger.flush();
    if (process.platform !== "win32") expect(statSync(path).mode & 0o777).toBe(0o600);
    const next = new RunLedger({ path });
    next.load();
    expect(next.read("run-1")).toEqual({
      ranMs: 90_000,
      usd: 1.5,
      coverage: "complete",
      tokens: 400,
      asOf: "2026-11-23T10:00:00.000Z",
    });
    expect(next.read("run-2")).toEqual({ ranMs: 5_000, asOf: "2026-11-23T10:00:00.000Z" });
    expect(next.size).toBe(2);
  });

  it("never runs a clock backward, and keeps a figure the next totals do not say", () => {
    const { ledger } = ledgerAt();
    ledger.note("run-1", { ranMs: 90_000, usd: 1.5, coverage: "complete", tokens: 400 });
    ledger.note("run-1", { ranMs: 30_000 });
    expect(ledger.read("run-1")).toMatchObject({
      ranMs: 90_000,
      usd: 1.5,
      coverage: "complete",
      tokens: 400,
    });
    // a correction of a figure is taken as said
    ledger.note("run-1", { ranMs: 120_000, usd: 1.2, coverage: "partial", tokens: 410 });
    expect(ledger.read("run-1")).toMatchObject({
      ranMs: 120_000,
      usd: 1.2,
      coverage: "partial",
      tokens: 410,
    });
    // a line that names no time is no line
    ledger.note("run-9", { ranMs: Number.NaN });
    ledger.note("", { ranMs: 5 });
    expect(ledger.read("run-9")).toBeUndefined();
    expect(ledger.size).toBe(1);
  });

  it("keeps the conversations a run has held beside its figures, each once, across a daemon", () => {
    const { ledger, path } = ledgerAt();
    // held before the run has counted anything
    expect(ledger.hold("run-1", ["sess-a"])).toBe(true);
    expect(ledger.hold("run-1", ["sess-a"])).toBe(false);
    ledger.note("run-1", { ranMs: 90_000, usd: 1.5, coverage: "complete", tokens: 400 });
    expect(ledger.hold("run-1", ["sess-a", "sess-b"])).toBe(true);
    ledger.note("run-1", { ranMs: 91_000 });
    ledger.flush();
    const next = new RunLedger({ path });
    next.load();
    expect(next.read("run-1")).toEqual({
      ranMs: 91_000,
      usd: 1.5,
      coverage: "complete",
      tokens: 400,
      conversations: ["sess-a", "sess-b"],
      asOf: "2026-11-23T10:00:00.000Z",
    });
    // what the next run carries is the figures; the list is the ledger's own
    expect(carriedFrom(next.read("run-1")!)).not.toHaveProperty("conversations");
  });

  it("keeps the index's last count beside the run's own and never as it, across a daemon", () => {
    const { ledger, path } = ledgerAt();
    ledger.keepRecorded("run-1", { usd: 9, tokens: 9 }); // no line: a run it never heard of
    ledger.note("run-1", { ranMs: 90_000, usd: 1.5, coverage: "complete", tokens: 400 });
    ledger.keepRecorded("run-1", { usd: 2.25, tokens: 640 });
    ledger.note("run-1", { ranMs: 91_000, usd: 1.75, tokens: 420 });
    ledger.note("run-2", { ranMs: 1 });
    ledger.keepRecorded("run-2", { usd: undefined, tokens: 70 }); // a model with no price
    ledger.flush();
    const next = new RunLedger({ path });
    next.load();
    expect(next.read("run-1")).toMatchObject({
      usd: 1.75,
      tokens: 420,
      recorded: { usd: 2.25, tokens: 640 },
    });
    expect(next.read("run-2")?.recorded).toEqual({ tokens: 70 });
    expect(carriedFrom(next.read("run-1")!)).toEqual({
      ranMs: 91_000,
      usd: 1.75,
      coverage: "complete",
      tokens: 420,
    });
  });

  it("keeps a run's window, model and effort as long as its row has them, across a daemon, and no longer", () => {
    const { ledger, path } = ledgerAt();
    const row = {
      context: { sessionId: "sess-a", usedPercent: 50, usedTokens: 9, capacityTokens: 18 },
      model: { id: "model-a", displayName: "Model A" },
      effort: { value: "medium", intent: "observed" },
    };
    ledger.keepRow("run-9", row); // no line: a run it never heard of
    ledger.note("run-1", { ranMs: 90_000 });
    ledger.keepRow("run-1", row);
    // a run no one can observe moves its clock alone
    ledger.note("run-1", { ranMs: 91_000 });
    ledger.flush();
    const next = new RunLedger({ path });
    next.load();
    expect(next.read("run-1")).toEqual({
      ranMs: 91_000,
      ...row,
      asOf: "2026-11-23T10:00:00.000Z",
    });
    expect(next.size).toBe(1);
    expect(carriedFrom(next.read("run-1")!)).toEqual({ ranMs: 91_000 });
    next.keepRow("run-1", {});
    next.flush();
    expect(readFileSync(path, "utf8")).not.toMatch(/context|model|effort/);
  });

  it("leaves an odd model or effort out alone", () => {
    const { ledger, path } = ledgerAt();
    ledger.note("seed", { ranMs: 1 });
    ledger.flush();
    const [model, effort] = [{ id: "model-a" }, { value: "high" }];
    const odd = [5, null, "model-a", {}, { id: "", value: "" }, { id: 5, value: 5 }];
    const runs = odd.flatMap((one, n) => [
      [`model-${n}`, { ranMs: 1, model: one, effort: { ...effort, intent: 5 } }],
      [`effort-${n}`, { ranMs: 1, model: { ...model, displayName: 5 }, effort: one }],
    ]);
    writeFileSync(path, JSON.stringify({ v: 1, runs: Object.fromEntries(runs) }), { mode: 0o600 });
    const next = new RunLedger({ path });
    next.load();
    for (const n of odd.keys()) {
      expect(next.read(`model-${n}`)).toEqual({ ranMs: 1, effort, asOf: "" });
      expect(next.read(`effort-${n}`)).toEqual({ ranMs: 1, model, asOf: "" });
    }
  });

  it("reads an odd window as none, and one with a share alone as that share", () => {
    const { ledger, path } = ledgerAt();
    ledger.note("seed", { ranMs: 1 });
    ledger.flush();
    const odd = [
      5,
      null,
      { sessionId: "sess-a" },
      { sessionId: "", usedPercent: 5 },
      { usedPercent: 5 },
      { sessionId: "sess-a", usedPercent: -1 },
      { sessionId: "sess-a", usedPercent: "5" },
    ];
    const runs = [...odd, { sessionId: "sess-a", usedPercent: 5, usedTokens: "many" }].map(
      (context, n) => [`run-${n}`, { ranMs: 1, context }],
    );
    writeFileSync(path, JSON.stringify({ v: 1, runs: Object.fromEntries(runs) }), { mode: 0o600 });
    const next = new RunLedger({ path });
    next.load();
    for (const n of odd.keys()) expect(next.read(`run-${n}`)).toEqual({ ranMs: 1, asOf: "" });
    expect(next.read(`run-${odd.length}`)?.context).toEqual({
      sessionId: "sess-a",
      usedPercent: 5,
    });
  });

  it("reads a list tolerantly: what is no id is left out, and a list of none is none", () => {
    const { ledger, path } = ledgerAt();
    ledger.note("seed", { ranMs: 1 });
    ledger.flush();
    writeFileSync(
      path,
      JSON.stringify({
        v: 1,
        runs: {
          mixed: { ranMs: 1, conversations: ["sess-a", 7, "", null, "sess-a", "sess-b"] },
          notAList: { ranMs: 1, conversations: "sess-a" },
          empty: { ranMs: 1, conversations: [] },
        },
      }),
      { mode: 0o600 },
    );
    const next = new RunLedger({ path });
    next.load();
    expect(next.read("mixed")?.conversations).toEqual(["sess-a", "sess-b"]);
    expect(next.read("notAList")).toEqual({ ranMs: 1, asOf: "" });
    expect(next.read("empty")).toEqual({ ranMs: 1, asOf: "" });
  });

  it("keeps when a run was open, and hands it on with all else its line keeps to the run that continues it", () => {
    const { ledger, path } = ledgerAt();
    const ran = (fromMs: number, toMs: number, before = 0) => ({
      ranMs: before + toMs - fromMs,
      open: [{ fromMs, toMs }],
    });
    ledger.note("run-1", ran(1_000, 4_000));
    ledger.note("run-1", ran(1_000, 9_000));
    ledger.note("run-1", ran(1_000, 6_000)); // the machine's clock was set back
    ledger.hold("run-1", ["sess-a"]);
    ledger.keepRecorded("run-1", { usd: 2, tokens: 70 });
    expect(ledger.read("run-1")).toMatchObject(ran(1_000, 9_000));

    ledger.note("run-2", ran(50_000, 50_000, 8_000));
    ledger.handOn("run-1", "run-2");
    ledger.note("run-2", ran(50_000, 57_000, 8_000));
    ledger.handOn("no-such-run", "run-2");
    ledger.flush();
    const next = new RunLedger({ path });
    next.load();
    expect(next.read("run-2")).toEqual({
      ranMs: 15_000,
      open: [
        { fromMs: 1_000, toMs: 9_000 },
        { fromMs: 50_000, toMs: 57_000 },
      ],
      conversations: ["sess-a"],
      recorded: { usd: 2, tokens: 70 },
      asOf: "2026-11-23T10:00:00.000Z",
    });
    // one line alone keeps them: a session resumed every day would write each of them once for every day
    expect(next.read("run-1")).toEqual({
      ranMs: 8_000,
      conversations: ["sess-a"],
      recorded: { usd: 2, tokens: 70 },
      asOf: "2026-11-23T10:00:00.000Z",
    });
  });

  it("keeps the latest stretches of a pane resumed without end, and reads no stretch that is none", () => {
    const { ledger, path } = ledgerAt();
    for (let n = 0; n <= RUN_LEDGER_MAX_STRETCHES; n += 1) {
      ledger.note(`run-${n}`, { ranMs: n, open: [{ fromMs: n * 10, toMs: n * 10 + 1 }] });
      ledger.handOn(`run-${n - 1}`, `run-${n}`);
    }
    const { open = [] } = ledger.read(`run-${RUN_LEDGER_MAX_STRETCHES}`) ?? {};
    expect(open).toHaveLength(RUN_LEDGER_MAX_STRETCHES);
    expect(open[0]).toEqual({ fromMs: 10, toMs: 11 });
    ledger.flush();
    writeFileSync(
      path,
      JSON.stringify({
        v: 1,
        runs: {
          mixed: {
            ranMs: 1,
            open: [
              { fromMs: 1.5, toMs: 4.5, later: 1 },
              { fromMs: 9, toMs: 8 },
              { fromMs: "9", toMs: 10 },
              { toMs: 10 },
              null,
              7,
            ],
          },
          notAList: { ranMs: 1, open: { fromMs: 1, toMs: 2 } },
        },
      }),
      { mode: 0o600 },
    );
    const next = new RunLedger({ path });
    next.load();
    expect(next.read("mixed")?.open).toEqual([{ fromMs: 1, toMs: 4 }]);
    expect(next.read("notAList")).toEqual({ ranMs: 1, asOf: "" });
  });

  it("writes nothing while no line moved", () => {
    const { ledger, path } = ledgerAt();
    ledger.note("run-1", { ranMs: 10 });
    ledger.flush();
    const first = readFileSync(path, "utf8");
    writeFileSync(path, "tampered", { mode: 0o600 });
    ledger.note("run-1", { ranMs: 10 });
    ledger.flush();
    expect(readFileSync(path, "utf8")).toBe("tampered");
    ledger.note("run-1", { ranMs: 11 });
    ledger.flush();
    expect(JSON.parse(readFileSync(path, "utf8"))).toMatchObject({
      v: 1,
      runs: { "run-1": { ranMs: 11 } },
    });
    expect(first).toContain('"run-1"');
  });

  it("reads a file that does not parse as empty, and a line that is no figure as no line", () => {
    const { ledger, path } = ledgerAt();
    ledger.note("seed", { ranMs: 1 });
    ledger.flush();
    writeFileSync(path, "{ not json", { mode: 0o600 });
    const broken = new RunLedger({ path });
    broken.load();
    expect(broken.size).toBe(0);
    writeFileSync(
      path,
      JSON.stringify({
        v: 1,
        runs: {
          good: {
            ranMs: 7.9,
            usd: 2,
            coverage: "complete",
            tokens: 3,
            asOf: "2026-11-23T09:00:00Z",
            later: 1,
          },
          noTime: { usd: 2 },
          badFigures: { ranMs: 4, usd: -1, tokens: "many", coverage: "complete" },
          notAnObject: 5,
        },
      }),
      { mode: 0o600 },
    );
    const tolerant = new RunLedger({ path });
    tolerant.load();
    expect(tolerant.read("good")).toEqual({
      ranMs: 7,
      usd: 2,
      coverage: "complete",
      tokens: 3,
      asOf: "2026-11-23T09:00:00Z",
    });
    expect(tolerant.read("noTime")).toBeUndefined();
    expect(tolerant.read("badFigures")).toEqual({ ranMs: 4, asOf: "" });
    expect(tolerant.read("notAnObject")).toBeUndefined();
    // another version's file is not read
    writeFileSync(path, JSON.stringify({ v: 2, runs: { good: { ranMs: 7 } } }), { mode: 0o600 });
    const other = new RunLedger({ path });
    other.load();
    expect(other.size).toBe(0);
  });

  it("forgets a run, and bounds its lines by dropping the oldest", () => {
    let tick = 0;
    const { ledger, path } = ledgerAt(
      () => new Date(Date.parse("2026-11-23T10:00:00.000Z") + tick++),
    );
    for (let n = 0; n < RUN_LEDGER_MAX_RUNS + 3; n += 1) ledger.note(`run-${n}`, { ranMs: n + 1 });
    ledger.flush();
    expect(ledger.size).toBe(RUN_LEDGER_MAX_RUNS);
    expect(ledger.read("run-0")).toBeUndefined();
    expect(ledger.read("run-2")).toBeUndefined();
    expect(ledger.read("run-3")).toBeDefined();
    ledger.forget("run-3");
    ledger.flush();
    const next = new RunLedger({ path });
    next.load();
    expect(next.read("run-3")).toBeUndefined();
    expect(next.size).toBe(RUN_LEDGER_MAX_RUNS - 1);
  });
});
