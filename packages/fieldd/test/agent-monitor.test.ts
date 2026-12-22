import {
  AGENT_CATALOG,
  type AgentSessionSummary,
  createAgentCatalogReaders,
  profileSetOfRun,
} from "@vibefield/contracts";
import type { AgentMonitorState } from "@vibefield/puppeteer-core";
import type { MonitorRecordedUsage } from "@vibefield/puppeteer-monitor";
import type { MonitorAgentRow } from "@vibefield/puppeteer-view-sdk/model";
import { describe, expect, it } from "vitest";
import {
  hostProfileSetFrom,
  hostRunFromSummary,
  hostTerminalFrom,
  isUrgentChange,
} from "../src/agent-monitor";
import { managedSummary as summary } from "./agent-field-summary";
import {
  floorTerminal,
  NOW0,
  nativeSet,
  profileSetsFrame,
  stateOf,
  T0,
  testMonitor,
} from "./agent-monitor-fixture";

// MV-3a (MV-D22) — the monitor backend hosted beside the runtime: the fold's
// rows and the runtime's states (puppeteer's real shapes, from
// `agent-field-summary.ts`) in, the model's rows out, through fieldd's own host
// facts. What is tested here is the HOST half — how fieldd's facts reach the
// backend and what the backend makes of them; the backend's own rules are
// puppeteer-monitor's and pinned there.

const working = summary({
  runtimeRunId: "run-working",
  status: "working",
  cumulativeTokens: 900,
  contextPercent: 41,
  effort: { value: "high", intent: "observed" },
  lastAssistantText: "Keeping it greyed; wiring the filter now.",
  git: { branch: "ds/c" },
});
const blocked = summary({ runtimeRunId: "run-blocked", status: "blocked", permissionTool: "Bash" });
const pending = summary({
  runtimeRunId: "run-pending",
  monitor: false,
  pending: "re-attach refused",
});
const exited = {
  ...summary({ runtimeRunId: "run-exited", status: "idle", exited: true }),
  spawnedBy: "user-shell",
};

function asking(base: AgentSessionSummary, prompt: string): AgentSessionSummary {
  const monitor = base.monitor;
  if (monitor === undefined) throw new Error("a question needs a mirror");
  return {
    ...base,
    status: "blocked",
    monitor: {
      ...monitor,
      status: "blocked",
      blockers: [
        {
          id: "q-1",
          kind: "question",
          since: "2026-09-13T10:04:30.000Z",
          detail: "the provider's own sentence about the question",
          questions: [{ header: "Keep?", prompt, options: [{ label: "Keep it" }] }],
        },
      ],
    },
  };
}

describe("hostRunFromSummary — the fold's row as the backend's host record", () => {
  it("joins the PTY and names the project by the workspace; the row's identity is the backend's to carry (M22)", () => {
    const run = hostRunFromSummary(working);
    expect(run).toMatchObject({
      runtimeRunId: "run-working",
      createdAt: T0,
      provider: { id: "claude", label: "Claude Code" },
      terminalSessionId: "run-working-pty",
      projectKey: "/repo",
      workspace: { root: "/repo", sourcePath: "/repo" },
      tier: "managed",
      nativeSessionId: "run-working-native",
    });
    // a mirror exists: the backend reads the runtime's own liveness, so the
    // host says nothing about it
    expect(run.alive).toBeUndefined();
    expect(run.pending).toBeUndefined();
    // fieldd keeps no identity for a PTY across handoffs: the backend's
    // carry-forward decides the row's id, and `rowForRun` asks it (`idOf`)
    expect(run.terminalIdentity).toBeUndefined();
  });

  it("PF-20 — hands the backend the title a run was launched with; the session's own title outranks it on the row", async () => {
    const titled = { ...working, title: "Mend invoices" };
    expect(hostRunFromSummary(titled).title).toBe("Mend invoices");
    expect(hostRunFromSummary(working).title).toBeUndefined();
    expect(hostRunFromSummary({ ...working, title: "  " }).title).toBeUndefined();

    // the backend's row: the launch's title until the session says one, then the session's
    const launched = await testMonitor({ summaries: [titled] });
    expect(launched.row("run-working").title).toBe("Mend invoices");
    launched.service.dispose();
    const state = stateOf(titled);
    const said = await testMonitor({
      summaries: [titled],
      states: [{ ...state, session: { ...state.session, title: "Split the usage ledger" } }],
    });
    expect(said.row("run-working").title).toBe("Split the usage ledger");
    said.service.dispose();
    // and a run with neither has none: its row is named by its project, as before
    const untitled = await testMonitor({ summaries: [working] });
    expect(untitled.row("run-working").title).toBeUndefined();
    untitled.service.dispose();
  });

  it("PF-21 — hands the backend what the session had used before this run, and its row goes on from there", async () => {
    expect(hostRunFromSummary(working).carried).toBeUndefined();
    // a clock alone is no usage: the backend is handed nothing
    expect(hostRunFromSummary({ ...working, carried: { ranMs: 60_000 } }).carried).toBeUndefined();
    const carried = { ranMs: 60_000, usd: 4.5, coverage: "complete", tokens: 250 };
    expect(hostRunFromSummary({ ...working, carried }).carried).toEqual({
      usd: 4.5,
      coverage: "complete",
      tokens: 250,
    });
    // a cost with no coverage said reads complete, and any word but `complete` a floor (the contract's word is open)
    expect(hostRunFromSummary({ ...working, carried: { usd: 1 } }).carried).toEqual({
      usd: 1,
      coverage: "complete",
    });
    expect(
      hostRunFromSummary({ ...working, carried: { usd: 1, coverage: "later-word" } }).carried,
    ).toEqual({ usd: 1, coverage: "partial" });
    // tokens alone carry no coverage: that word is the cost's
    expect(
      hostRunFromSummary({ ...working, carried: { tokens: 7, coverage: "partial" } }).carried,
    ).toEqual({ tokens: 7 });

    // the backend's row: a run that has priced nothing of its own already stands at the cost it carried, and its
    // tokens are its own count (the fixture's 900) on top of the 250 it carried
    const resumed = await testMonitor({ summaries: [{ ...working, carried }] });
    const row = resumed.row("run-working");
    expect(row.cost?.usd).toBe(4.5);
    expect(row.tokens?.total).toBe(1150);
    resumed.service.dispose();
    const fresh = await testMonitor({ summaries: [working] });
    expect(fresh.row("run-working").cost?.usd).not.toBe(4.5);
    expect(fresh.row("run-working").tokens?.total).toBe(900);
    fresh.service.dispose();
  });

  it("2026-12-22 — a row is the record's count, whole: neither what it carried nor its own count is added", async () => {
    let recorded: MonitorRecordedUsage | undefined;
    let told = (): void => undefined;
    const held = await testMonitor({
      summaries: [{ ...working, carried: { usd: 4.5, tokens: 250 } }, blocked],
      spend: {
        recordedOf: (runtimeRunId) => (runtimeRunId === "run-working" ? recorded : undefined),
        onMoved: (listener) => {
          told = () => listener([]);
          return () => undefined;
        },
      },
    });
    // nothing read yet: the run's own count, on what it carried
    expect(held.row("run-working")).toMatchObject({ cost: { usd: 4.5 }, tokens: { total: 1150 } });
    const series = { stepMs: 30_000, steps: [0.25, 0.25], lastStepAt: T0 };
    recorded = { usd: 7.5, coverage: "partial", tokens: 90_000, burnPerHour: 6, series };
    told();
    const { tokens: _tokens, ...cost } = recorded;
    expect(held.row("run-working").cost).toEqual({ ...cost, recorded: true });
    expect(held.row("run-working").tokens).toEqual({ total: 90_000 });
    // none of it has a price: its tokens, and never $0
    recorded = { coverage: "unavailable", tokens: 90_100 };
    told();
    expect(held.row("run-working").cost).toBeUndefined();
    expect(held.row("run-working").tokens).toEqual({ total: 90_100 });
    expect(held.row("run-blocked").tokens?.total).not.toBe(90_100);
    held.service.dispose();
  });

  it("an exited typed run is not alive and claims no PTY — its shell is a bare terminal again (AR-7)", () => {
    const run = hostRunFromSummary(exited);
    expect(run.alive).toBe(false);
    expect(run.terminalSessionId).toBeUndefined();
  });

  it("an exited app run keeps its dedicated PTY claim until the pane releases it", () => {
    const run = hostRunFromSummary(summary({ exited: true }));
    expect(run.alive).toBe(false);
    expect(run.terminalSessionId).toBe("run-1-pty");
  });

  it("a pending run is alive by its PTY and says what drives it (AR-4)", () => {
    const run = hostRunFromSummary(pending);
    expect(run.pending).toBe("resume-when-idle");
    expect(run.alive).toBe(true);
    expect(run.terminalSessionId).toBe("run-pending-pty");
  });

  it("no mirror and no PTY: not alive, as the field row says (ruled 2026-09-13)", () => {
    const run = hostRunFromSummary(
      summary({ runtimeRunId: "run-bare", monitor: false, noTerminal: true }),
    );
    expect(run.alive).toBe(false);
    expect(run.terminalSessionId).toBeUndefined();
  });

  it("AR-4's replaced PTY rides along so the old pane is no phantom terminal", () => {
    const run = hostRunFromSummary(
      summary({
        runtimeRunId: "run-resumed",
        terminal: { hosted: "local", runtimeSessionId: "pty-new", replaced: "pty-old" },
      }),
    );
    expect(run.terminalSessionId).toBe("pty-new");
    expect(run.replacedTerminalSessionId).toBe("pty-old");
  });
});

describe("hostTerminalFrom — the floor's PTY as the backend's host record", () => {
  it("a husk the floor lists exited says so (item 97), the backend's word for no live shell; a live PTY carries no `exited` at all (vf-feed-2)", () => {
    // MF-1g keeps an app run's pane once its process ends; the floor lists it `exited`
    const husk = hostTerminalFrom(floorTerminal({ exited: true, inputUsed: true }), undefined);
    expect(husk).toEqual({
      sessionId: "pty-bare",
      createdAt: T0 - 30_000,
      cwd: "/Users/me/notes",
      title: "zsh",
      workloadClass: "interactive",
      exited: true,
    });
    const live = hostTerminalFrom(floorTerminal({ inputUsed: true }), "work");
    expect(live).toEqual({
      sessionId: "pty-bare",
      inputUsed: true,
      createdAt: T0 - 30_000,
      cwd: "/Users/me/notes",
      title: "zsh",
      profileSet: "work",
      workloadClass: "interactive",
    });
    expect(live).not.toHaveProperty("exited");
  });

  it("a live PTY carries its activity kind alone; a husk or a silent row none (PS-D5)", () => {
    const busy = hostTerminalFrom(
      floorTerminal({ activity: { kind: "foreground-job", source: "process-group" } }),
      undefined,
    );
    expect(busy.activity).toEqual({ kind: "foreground-job" });
    expect(hostTerminalFrom(floorTerminal(), undefined)).not.toHaveProperty("activity");
    const husk = hostTerminalFrom(
      floorTerminal({ exited: true, activity: { kind: "foreground-job" } }),
      undefined,
    );
    expect(husk).not.toHaveProperty("activity");
  });
});

describe("the hosted backend — the model's rows for the fold's fixtures", () => {
  it("derives a working row from the state, the fold's facts and this device", async () => {
    const monitor = await testMonitor({
      summaries: [working],
      profiles: profileSetsFrame([nativeSet()]),
    });
    const row = monitor.row("run-working");
    expect(row).toMatchObject({
      id: "run-working",
      kind: "agent",
      createdAt: T0,
      status: "working",
      alive: true,
      observed: true,
      stale: false,
      project: { name: "repo", branch: "ds/c", seq: 0 },
      provider: { id: "claude", label: "Claude Code" },
      model: "Opus 5",
      effort: { value: "high", intent: "observed" },
      context: { usedPercent: 41 },
      reply: { text: "Keeping it greyed; wiring the filter now.", final: true },
      tokens: { total: 900, perMinute: 120 },
      unread: false,
      device: { id: "this-device", name: "Studio", os: "mac", self: true },
      tier: "managed",
      profileSet: "native",
      attachable: true,
    });
    expect(row.pending).toBeUndefined();
    expect(row.wait).toBeUndefined();
    // the activity line is the state's own
    expect(row.statusSince).toBe(Date.parse("2026-09-13T10:04:00.000Z"));
    monitor.service.dispose();
  });

  it("a permission blocker is a wait with its tool; a question carries header and prompt apart (M2)", async () => {
    const question = asking(summary({ runtimeRunId: "run-asking" }), "Keep the board greyed?");
    const monitor = await testMonitor({ summaries: [blocked, question] });
    const permission = monitor.row("run-blocked");
    expect(permission.status).toBe("blocked");
    expect(permission.wait).toMatchObject({
      kind: "permission",
      tool: "Bash",
      since: Date.parse("2026-09-13T10:04:00.000Z"),
      detail: "Claude wants to run a command",
    });
    expect(permission.wait?.count).toBeUndefined();
    const asked = monitor.row("run-asking");
    expect(asked.wait).toMatchObject({
      kind: "question",
      header: "Keep?",
      question: "Keep the board greyed?",
      detail: "the provider's own sentence about the question",
    });
    monitor.service.dispose();
  });

  it("a pending run is an idle, unobserved row that says so; an exited run is a dead row and its PTY a terminal", async () => {
    const monitor = await testMonitor({
      summaries: [pending, exited],
      terminals: [
        floorTerminal({ sessionId: "run-exited-pty", cwd: "/repo", title: "zsh" }),
        floorTerminal({ sessionId: "run-pending-pty", cwd: "/repo" }),
      ],
    });
    const rows = monitor.rows();
    const pendingRow = monitor.row("run-pending");
    expect(pendingRow).toMatchObject({
      status: "idle",
      alive: true,
      observed: false,
      pending: true,
      detail: "unobserved · resumes when idle",
      attachable: true,
    });
    const exitedRow = monitor.row("run-exited");
    expect(exitedRow).toMatchObject({ alive: false, attachable: false });
    // the exited run's PTY is a bare terminal row; the pending run's is claimed
    const terminals = rows.filter((row) => row.kind === "terminal").map((row) => row.id);
    expect(terminals).toEqual(["run-exited-pty"]);
    expect(monitor.service.terminalRows().map((row) => row.id)).toEqual(["run-exited-pty"]);
    monitor.service.dispose();
  });

  it("a bare terminal is a row of its own: the floor's cwd, title and class, the profile it was born under", async () => {
    const monitor = await testMonitor({
      summaries: [working],
      terminals: [
        floorTerminal(),
        floorTerminal({ sessionId: "run-working-pty", cwd: "/repo" }),
        floorTerminal({ sessionId: "pty-bound", cwd: undefined, title: "" }),
      ],
    });
    monitor.terminals.bind("pty-bound", "work");
    monitor.terminals.observe(monitor.terminals.list());
    const rows = monitor.rows();
    // the agent's row carries its PTY's id — the shell's body is the agent's
    // (the backend's carry-forward, M22); the run is found through `idOf`
    expect(rows.map((row) => `${row.kind}:${row.id}`)).toEqual([
      "agent:run-working-pty",
      "terminal:pty-bare",
      "terminal:pty-bound",
    ]);
    expect(monitor.service.rowForRun("run-working")?.id).toBe("run-working-pty");
    expect(monitor.row("run-working").kind).toBe("agent");
    const bare = rows.find((row) => row.id === "pty-bare");
    expect(bare).toMatchObject({
      kind: "terminal",
      status: "idle",
      alive: true,
      observed: true,
      detail: "/Users/me/notes",
      project: { name: "notes" },
      unread: false,
      attachable: true,
      createdAt: T0 - 30_000,
    });
    expect(bare?.project.seq).toBeUndefined();
    const bound = rows.find((row) => row.id === "pty-bound");
    expect(bound).toMatchObject({ profileSet: "work", detail: "Unassigned terminal" });
    expect(bound?.project.name).toBe("terminal");
    monitor.service.dispose();
  });

  it("deals each project one colour sequence, in row order, from the identity store", async () => {
    const other = summary({ runtimeRunId: "run-other", cwd: "/elsewhere" });
    const monitor = await testMonitor({ summaries: [working, other, blocked] });
    const rows = monitor.rows();
    // dealt in the fold's order (working, other, blocked); the model's rows are
    // in the model's order — agents by birth, ties by id (`compareMonitorRows`)
    expect(rows.map((row) => [row.id, row.project.seq])).toEqual([
      ["run-blocked", 0],
      ["run-other", 1],
      ["run-working", 0],
    ]);
    expect([...monitor.identity.entries()]).toEqual([
      ["/repo", 0],
      ["/elsewhere", 1],
    ]);
    monitor.service.dispose();
  });

  it("the device is read per facts: a renamed roster row reaches every row", async () => {
    const monitor = await testMonitor({ summaries: [working] });
    expect(monitor.row("run-working").device).toEqual({
      id: "this-device",
      name: "Studio",
      os: "mac",
      self: true,
    });
    monitor.devices.rename({ id: "dev-ULID", name: "Studio", platform: "linux" });
    expect(monitor.row("run-working").device).toEqual({
      id: "dev-ULID",
      name: "Studio",
      os: "linux",
      self: true,
    });
    monitor.service.dispose();
  });

  it("the spawn menu reads `reading` until the profiles land, then offers the sets with the catalog's sign-in labels", async () => {
    const monitor = await testMonitor({ summaries: [working] });
    monitor.rows();
    expect(monitor.service.snapshot().spawn?.devices[0]).toMatchObject({
      id: "this-device",
      label: "Studio",
      self: true,
      state: "reading",
    });
    monitor.profiles.publish(
      profileSetsFrame([
        nativeSet(),
        nativeSet({
          id: "work",
          kind: "managed",
          label: "Work",
          glyph: "briefcase",
          default: false,
          personas: [
            {
              profileId: "codex-work",
              provider: "codex",
              label: "Codex",
              kind: "managed",
              createdAt: "2026-09-01T00:00:00.000Z",
              identity: { loggedIn: false, verifiedAt: "2026-09-13T09:00:00.000Z" },
            },
          ],
        }),
      ]),
    );
    monitor.rows();
    const device = monitor.service.snapshot().spawn?.devices[0];
    expect(device?.state).toBe("ready");
    expect(
      device?.profiles?.map((profile) => [profile.id, profile.label, profile.signedIn]),
    ).toEqual([
      ["native", "This Mac", ["Claude Code"]],
      // a managed set lists every persona, signed in or not (vf's rule)
      ["work", "Work", ["Codex"]],
    ]);
    expect(device?.profiles?.[0]?.isDefault).toBe(true);
    expect(device?.profiles?.[1]?.glyph).toBe("briefcase");
    monitor.service.dispose();
  });

  it("hostProfileSetFrom names each persona's provider by the catalog, never the adapter", () => {
    const catalog = createAgentCatalogReaders(AGENT_CATALOG);
    const set = hostProfileSetFrom(nativeSet(), catalog);
    expect(set.personas).toEqual([
      { profileId: "claude-native", providerLabel: catalog.entry("claude")?.label, loggedIn: true },
    ]);
    expect(set.isDefault).toBe(true);
  });
});

// TU-1 (Q3, §12 Q1 (a′)) — the rooms place a run by `profileSetOfRun` over the monitor's persona map, the frame the
// backend places Godview's rows by. The two agree for every run but a persona no profile lists (and, before the first
// frame, a persona's run filed under none), which the backend calls This Mac's and the rule none: the one named
// difference, held here to exactly that. A pin that moves puppeteer-monitor's chain is red here at its EL8 event.
describe("the rooms' rule is Godview's chain (TU-1)", () => {
  const work = nativeSet({
    id: "work",
    kind: "managed",
    label: "Work",
    default: false,
    personas: [
      {
        profileId: "claude-work",
        provider: "claude",
        label: "Claude Code",
        kind: "managed",
        createdAt: "2026-09-01T00:00:00.000Z",
        identity: { loggedIn: true, verifiedAt: "2026-09-13T09:00:00.000Z" },
      },
    ],
  });
  const runs: AgentSessionSummary[] = [
    { ...summary({ runtimeRunId: "run-filed" }), profileSet: "work" },
    { ...summary({ runtimeRunId: "run-persona" }), profileId: "claude-work" },
    { ...summary({ runtimeRunId: "run-orphan" }), profileId: "claude-gone" },
    summary({ runtimeRunId: "run-plain" }),
    // filed under a profile that does not list its persona: the filed set wins
    { ...summary({ runtimeRunId: "run-moved" }), profileSet: "work", profileId: "claude-native" },
  ];
  /** Each run as `[id, Godview's placement, the rooms' placement]`. */
  const placements = (monitor: Awaited<ReturnType<typeof testMonitor>>) =>
    runs.map((run) => [
      run.runtimeRunId,
      monitor.row(run.runtimeRunId).profileSet,
      profileSetOfRun(run, monitor.service.personaSets()),
    ]);

  it("places every run where Godview does, but a persona no profile lists, which Godview calls This Mac's and the rule none", async () => {
    const monitor = await testMonitor({
      summaries: runs,
      profiles: profileSetsFrame([nativeSet(), work]),
    });
    expect(placements(monitor)).toEqual([
      ["run-filed", "work", "work"],
      ["run-persona", "work", "work"],
      ["run-orphan", "native", undefined],
      ["run-plain", "native", "native"],
      ["run-moved", "work", "work"],
    ]);
    monitor.service.dispose();
  });

  it("holds no persona map before the first frame, so a persona's run filed under none is in none; the frame that lands places it", async () => {
    const monitor = await testMonitor({ summaries: runs });
    expect(monitor.service.personaSets()).toBeNull();
    expect(placements(monitor)).toEqual([
      ["run-filed", "work", "work"],
      ["run-persona", "native", undefined],
      ["run-orphan", "native", undefined],
      ["run-plain", "native", "native"],
      ["run-moved", "work", "work"],
    ]);
    monitor.profiles.publish(profileSetsFrame([nativeSet(), work]));
    expect(monitor.service.personaSets()).toEqual(
      new Map([
        ["claude-native", "native"],
        ["claude-work", "work"],
      ]),
    );
    expect(placements(monitor)[1]).toEqual(["run-persona", "work", "work"]);
    // one map per frame, however often the rooms ask
    expect(monitor.service.personaSets()).toBe(monitor.service.personaSets());
    monitor.service.dispose();
  });
});

describe("the hosted backend — the record's past (TL, B-D6 (a))", () => {
  it("joins a fold run with the record by its provider and native id: its past up to statusSince, our gone run ended, a stranger's session none", async () => {
    const MIN = 60_000;
    const asked: unknown[] = [];
    const monitor = await testMonitor({
      summaries: [working],
      history: {
        async read(window, options) {
          asked.push({ window, silenceMs: options.silenceMs });
          return {
            fidelity: "turns",
            partial: false,
            sessions: [
              {
                // the fold's run: `kind` is puppeteer's provider id, `sessionId` the native id
                provider: { id: "claude", label: "Claude Code" },
                nativeSessionId: "run-working-native",
                firstAt: T0 - 60 * MIN,
                lastAt: T0 + 5 * MIN,
                turns: [{ firstAt: T0 - 60 * MIN, lastAt: T0 - 30 * MIN }],
              },
              {
                provider: { id: "claude", label: "Claude Code" },
                nativeSessionId: "gone-native",
                firstAt: T0 - 120 * MIN,
                lastAt: T0 - 90 * MIN,
                projectKey: "/w/gone",
                turns: [{ firstAt: T0 - 120 * MIN, lastAt: T0 - 90 * MIN }],
              },
              {
                // a session this runtime never ran (another terminal app): no lane
                provider: { id: "claude", label: "Claude Code" },
                nativeSessionId: "stranger-native",
                firstAt: T0 - 20 * MIN,
                lastAt: T0 + 5 * MIN,
                turns: [{ firstAt: T0 - 20 * MIN, lastAt: T0 + 5 * MIN }],
              },
            ],
            runs: [
              {
                provider: { id: "claude", label: "Claude Code" },
                nativeSessionId: "gone-native",
                runtimeRunId: "run-gone",
                projectKey: "/w/gone",
                title: "Ship the gone thing",
              },
            ],
          };
        },
      },
    });
    const row = monitor.row("run-working");
    const window = { sinceMs: NOW0 - 24 * 60 * MIN, untilMs: NOW0 };
    const past = (await monitor.service.readPast(window))!;
    expect(asked).toEqual([{ window, silenceMs: 15 * MIN }]);
    expect(past.live).toEqual([
      {
        id: row.id,
        seamAt: row.statusSince,
        spans: [
          { kind: "worked", from: T0 - 60 * MIN, to: T0 - 30 * MIN },
          { kind: "quiet", from: T0 - 30 * MIN, to: row.statusSince },
        ],
      },
    ]);
    expect(past.ended).toMatchObject([
      {
        id: "past:claude:gone-native",
        title: "Ship the gone thing",
        project: { name: "gone" },
        device: { id: "this-device", self: true },
        spans: [{ kind: "worked", from: T0 - 120 * MIN, to: T0 - 90 * MIN }],
      },
    ]);
    // read, never dealt: the gone run's key was never dealt here, so no sequence and no write
    expect(past.ended[0]?.project).not.toHaveProperty("seq");
    expect(monitor.identity.entries().has("/w/gone")).toBe(false);
    monitor.service.dispose();
  });

  it("with no record source there is no past to lend at all (v2 item 9)", async () => {
    const monitor = await testMonitor({ summaries: [working] });
    await expect(
      monitor.service.readPast({ sinceMs: NOW0 - 60_000, untilMs: NOW0 }),
    ).resolves.toBeUndefined();
    monitor.service.dispose();
  });
});

describe("the hosted backend — live changes", () => {
  it("a state push revises the row; a usage-only revision is not urgent, a status flip is", async () => {
    const monitor = await testMonitor({ summaries: [working] });
    monitor.rows();
    const heard: Array<{ ids: string[]; urgent: boolean }> = [];
    const off = monitor.service.subscribe((change, urgent) =>
      heard.push({ ids: change.upserts.map((row) => row.id), urgent }),
    );
    const base = stateOf(working);
    // a usage sample: the mirror revised, nothing a person waits on moved
    monitor.runtime.push({
      ...base,
      revision: base.revision + 1,
      usage: { ...base.usage, cumulativeTokens: 1_200 },
    } as AgentMonitorState);
    monitor.rows();
    expect(heard).toEqual([{ ids: ["run-working"], urgent: false }]);
    expect(monitor.row("run-working").tokens?.total).toBe(1_200);
    // the run goes idle: urgent, and the backend flushed it synchronously
    monitor.runtime.push({
      ...base,
      revision: base.revision + 2,
      status: "idle",
      statusSince: "2026-09-13T10:06:00.000Z",
    } as AgentMonitorState);
    expect(heard[1]).toEqual({ ids: ["run-working"], urgent: true });
    expect(monitor.service.rowForRun("run-working")?.status).toBe("idle");
    off();
    monitor.service.dispose();
  });

  it("a birth and a removal are urgent; the removed run leaves the model", async () => {
    const monitor = await testMonitor({ summaries: [working] });
    monitor.rows();
    const heard: Array<{ upserts: string[]; removed: string[]; urgent: boolean }> = [];
    monitor.service.subscribe((change, urgent) =>
      heard.push({
        upserts: change.upserts.map((row) => row.id),
        removed: [...change.removed],
        urgent,
      }),
    );
    monitor.fold.publish([working, blocked]);
    monitor.runtime.push(stateOf(blocked));
    monitor.rows();
    expect(heard.at(-1)).toMatchObject({ upserts: ["run-blocked"], urgent: true });
    monitor.fold.publish([working]);
    monitor.runtime.remove("run-blocked");
    monitor.rows();
    expect(heard.at(-1)).toMatchObject({ removed: ["run-blocked"], urgent: true });
    expect(monitor.service.rowForRun("run-blocked")).toBeUndefined();
    monitor.service.dispose();
  });

  it("isUrgentChange: what a person waits on, moved", () => {
    const row = (overrides: Partial<MonitorAgentRow>): MonitorAgentRow =>
      ({
        id: "r",
        kind: "agent",
        createdAt: 0,
        status: "working",
        statusSince: 0,
        stale: false,
        alive: true,
        observed: true,
        detail: "",
        project: { name: "p" },
        unread: false,
        device: { id: "d", name: "d", self: true },
        attachable: true,
        ...overrides,
      }) as MonitorAgentRow;
    const held = new Map([["r", row({})]]);
    const change = (upsert: MonitorAgentRow) => ({
      since: 0,
      revision: 1,
      upserts: [upsert],
      removed: [],
    });
    expect(isUrgentChange(held, change(row({ stale: true, unread: true })))).toBe(false);
    expect(isUrgentChange(held, change(row({ status: "blocked" })))).toBe(true);
    expect(isUrgentChange(held, change(row({ alive: false })))).toBe(true);
    expect(isUrgentChange(held, change(row({ pending: true })))).toBe(true);
    expect(
      isUrgentChange(held, change(row({ wait: { kind: "permission", since: 5, tool: "Bash" } }))),
    ).toBe(true);
    expect(isUrgentChange(held, { since: 0, revision: 1, upserts: [], removed: ["r"] })).toBe(true);
    expect(isUrgentChange(held, change(row({ id: "new" })))).toBe(true);
  });

  it("PS-D5 — a bare terminal is working while a job runs, idle when its shell waits", async () => {
    const pane = (kind: string) =>
      floorTerminal({ sessionId: "pty-shell", cwd: "/repo", activity: { kind } });
    const monitor = await testMonitor({ summaries: [], terminals: [pane("foreground-job")] });
    const busy = monitor.rows().find((row) => row.id === "pty-shell");
    expect(busy).toMatchObject({
      kind: "terminal",
      status: "working",
      activity: { kind: "foreground-job" },
    });
    monitor.terminals.observe([pane("shell-idle")]);
    expect(monitor.rows().find((row) => row.id === "pty-shell")?.status).toBe("idle");
    // a floor that says nothing is the reading before PS-D5: idle
    monitor.terminals.observe([floorTerminal({ sessionId: "pty-shell", cwd: "/repo" })]);
    expect(monitor.rows().find((row) => row.id === "pty-shell")?.status).toBe("idle");
    monitor.service.dispose();
  });
});

describe("the hosted backend — screens (L5, M20), and the marks that outlive them (Q05)", () => {
  it("marks a turn that ends while no screen is open; a screen's report clears it; neither a reload nor a closed Godview drops a mark", async () => {
    // Q05 (James, 2026-10-27): fieldd keeps what the person last saw of each
    // session. A reload is a new connection, so its old screen is forgotten and
    // a new one opens (L10); a closed Godview unsubscribes the board, so no
    // screen is open while a turn ends (L10b). Neither resets the ledger.
    const monitor = await testMonitor({ summaries: [working] });
    monitor.rows();
    const id = monitor.row("run-working").id;
    const base = stateOf(working);
    // each flip happens at its own time: the clock moves there first
    const flip = (revision: number, status: "idle" | "working", at: string): void => {
      monitor.clock.advance(Date.parse(at) - monitor.clock.now());
      monitor.runtime.push({
        ...base,
        revision: base.revision + revision,
        status,
        statusSince: at,
      } as AgentMonitorState);
    };
    // no screen has opened yet: a turn that finishes is marked all the same
    flip(1, "idle", "2026-09-13T10:06:00.000Z");
    expect(monitor.row("run-working")).toMatchObject({ status: "idle", unread: true });
    // a report from a screen that is not open is refused, and changes nothing
    expect(monitor.service.reportShown("win-1", [id])).toBe(false);
    expect(monitor.row("run-working").unread).toBe(true);
    // the board opens: its first (empty) report finds the mark
    const close = monitor.service.openScreen("win-1");
    expect(monitor.row("run-working").unread).toBe(true);
    // the pane shows it: cleared now, and a turn that finishes while it shows stays clear
    expect(monitor.service.reportShown("win-1", [id])).toBe(true);
    expect(monitor.row("run-working").unread).toBe(false);
    flip(2, "working", "2026-09-13T10:07:00.000Z");
    flip(3, "idle", "2026-09-13T10:08:00.000Z");
    expect(monitor.row("run-working").unread).toBe(false);
    // the pane shows nothing (an empty report keeps the screen open): the next turn is marked
    expect(monitor.service.reportShown("win-1", [])).toBe(true);
    flip(4, "working", "2026-09-13T10:09:00.000Z");
    flip(5, "idle", "2026-09-13T10:10:00.000Z");
    expect(monitor.row("run-working").unread).toBe(true);
    // the window reloads: the old connection's screen is forgotten (its reports
    // refused from then on), the mark stays, and the new connection's screen finds it
    close();
    expect(monitor.row("run-working").unread).toBe(true);
    expect(monitor.service.reportShown("win-1", [id])).toBe(false);
    const reloaded = monitor.service.openScreen("win-2");
    expect(monitor.row("run-working").unread).toBe(true);
    expect(monitor.service.reportShown("win-2", [id])).toBe(true);
    expect(monitor.row("run-working").unread).toBe(false);
    // Godview closes: a turn that ends while no screen is open is marked, and
    // the board that opens on the return finds it
    reloaded();
    flip(6, "working", "2026-09-13T10:11:00.000Z");
    flip(7, "idle", "2026-09-13T10:12:00.000Z");
    expect(monitor.row("run-working").unread).toBe(true);
    const reopened = monitor.service.openScreen("win-3");
    expect(monitor.row("run-working").unread).toBe(true);
    reopened();
    monitor.service.dispose();
  });
});

describe("the hosted backend — a shell promoted to an agent keeps its body (M22)", () => {
  it.each([true, false])(
    "a launched run keeps one body through manual exit with its PTY initially listed: %s",
    async (initiallyListed) => {
      const live = summary({ runtimeRunId: "run-launched", status: "idle" });
      const pty = floorTerminal({ sessionId: "run-launched-pty", cwd: "/repo" });
      const monitor = await testMonitor({
        summaries: [live],
        terminals: initiallyListed ? [pty] : [],
      });
      const id = monitor.row("run-launched").id;
      monitor.terminals.observe([pty]);
      const dead = summary({ runtimeRunId: "run-launched", status: "idle", exited: true });
      monitor.fold.publish([dead]);
      expect(monitor.rows().map((row) => `${row.kind}:${row.id}`)).toEqual([`agent:${id}`]);
      expect(monitor.row("run-launched")).toMatchObject({ alive: false, attachable: true });
      expect(monitor.service.terminalRows()).toEqual([]);
      monitor.service.dispose();
    },
  );

  it("a launched run that exits cleanly leaves no live terminal behind: once the runtime removes the run, its kept pane, listed exited, is no row (vf-feed-2)", async () => {
    const live = summary({ runtimeRunId: "run-launched", status: "idle" });
    const pty = floorTerminal({ sessionId: "run-launched-pty", cwd: "/repo" });
    const monitor = await testMonitor({ summaries: [live], terminals: [pty] });
    expect(monitor.row("run-launched").id).toBe("run-launched-pty");
    // the agent quits: MF-1g keeps its pane and the floor lists it exited (item 97);
    // the fold stamps the exit and keeps its row (MF-1f)
    monitor.terminals.observe([{ ...pty, exited: true }]);
    const dead = summary({ runtimeRunId: "run-launched", status: "idle", exited: true });
    monitor.fold.publish([dead]);
    // a clean exit leaves no failure to keep: puppeteer removes the run (`removeRunMonitor`)
    monitor.runtime.remove("run-launched", stateOf(live).runtimeEpoch);
    const rows = monitor.rows();
    // the dead PTY is no live, attachable, writable shell beside the ended run
    expect(monitor.service.terminalRows()).toEqual([]);
    // the removed run is no row (M25), and its husk is none either
    expect(rows.map((row) => `${row.kind}:${row.id}`)).toEqual([]);
    expect(monitor.service.rowForRun("run-launched")).toBeUndefined();
    // the fold's own row is untouched: the dead pane keeps its resume verb (MF-1f)
    expect(monitor.fold.list().sessions.map((row) => row.runtimeRunId)).toEqual(["run-launched"]);
    expect(monitor.fold.list().sessions[0]?.continuation?.exited).toBe(true);
    monitor.service.dispose();
  });

  it("the bare terminal's row id becomes the agent's; the terminal row leaves; the run is found through idOf", async () => {
    const monitor = await testMonitor({
      summaries: [],
      terminals: [floorTerminal({ sessionId: "pty-shell", cwd: "/repo", title: "zsh" })],
    });
    expect(monitor.rows().map((row) => `${row.kind}:${row.id}`)).toEqual(["terminal:pty-shell"]);
    // the person types the agent's name in that shell: the fold names a run in the PTY
    const promoted = summary({
      runtimeRunId: "run-typed",
      status: "working",
      terminal: { hosted: "local", runtimeSessionId: "pty-shell", workloadClass: "interactive" },
    });
    monitor.fold.publish([promoted]);
    monitor.runtime.push(stateOf(promoted));
    const rows = monitor.rows();
    expect(rows.map((row) => `${row.kind}:${row.id}`)).toEqual(["agent:pty-shell"]);
    expect(monitor.service.rowForRun("run-typed")?.id).toBe("pty-shell");
    expect(monitor.service.rowForRun("run-typed")?.status).toBe("working");
    // the PTY stays listed by the floor the whole time (the host contract): the
    // backend dedupes it under the run, and nothing was dropped from the facts
    expect(monitor.terminals.list()?.map((info) => info.sessionId)).toEqual(["pty-shell"]);
    // the run ends and leaves the PTY standing: a bare terminal again, same id
    monitor.fold.publish([]);
    monitor.runtime.remove("run-typed");
    expect(monitor.rows().map((row) => `${row.kind}:${row.id}`)).toEqual(["terminal:pty-shell"]);
    expect(monitor.service.rowForRun("run-typed")).toBeUndefined();
    monitor.service.dispose();
  });
});

/** A run as the fold lists it once its process CRASHED: its record stamped
 * (MF-1f keeps the row while the pane is listed) and puppeteer's failure on
 * its mirror — the blocker the runtime publishes at a failed exit, alive no
 * more, worded `Run failed: <code>`. */
function crashed(base: AgentSessionSummary, code = "signal"): AgentSessionSummary {
  const monitor = base.monitor;
  if (monitor === undefined) throw new Error("a crash needs a mirror");
  const at = "2026-09-13T10:05:05.000Z";
  return {
    ...base,
    status: "blocked",
    continuation: { persisted: true, resumable: true, exited: true },
    monitor: {
      ...monitor,
      revision: monitor.revision + 1,
      status: "blocked",
      statusSince: at,
      alive: false,
      blockers: [
        {
          id: "run:runtime",
          kind: "failure",
          since: at,
          detail: `Run failed: ${code}`,
          failure: { code, recoverable: false },
        },
      ],
    },
  };
}

const kinds = (rows: readonly MonitorAgentRow[]): string[] =>
  rows.map((row) => `${row.kind}:${row.id}`).sort();

/** A screen this desktop's own window opened: it looks for the person (the
 * daemon's `ownWindow`), so what it shows acknowledges a failure. */
const WINDOW = { acknowledges: true } as const;

describe("the hosted backend — a crashed run stays until its pane is seen (Q06)", () => {
  it("the failure stays on the row while another pane is shown; once a screen shows its pane, it is acknowledged once and the row leaves the model, the fold's row kept", async () => {
    const live = summary({ runtimeRunId: "run-crashed", status: "working" });
    const monitor = await testMonitor({
      summaries: [live],
      terminals: [floorTerminal({ sessionId: "run-crashed-pty", cwd: "/repo" }), floorTerminal()],
    });
    // born with its PTY listed: the run carries the PTY's id (M22)
    expect(monitor.row("run-crashed").id).toBe("run-crashed-pty");
    monitor.service.openScreen("win-1", WINDOW);
    // the person works in another pane
    expect(monitor.service.reportShown("win-1", ["pty-bare"])).toBe(true);
    // the agent is killed: the fold stamps the exit, the runtime its failure, and
    // the floor lists its kept pane exited (MF-1g, item 97)
    const dead = crashed(live);
    monitor.fold.publish([dead]);
    monitor.runtime.push(stateOf(dead));
    const husk = floorTerminal({ sessionId: "run-crashed-pty", cwd: "/repo", exited: true });
    monitor.terminals.observe([husk, floorTerminal()]);
    expect(monitor.row("run-crashed")).toMatchObject({
      id: "run-crashed-pty",
      alive: false,
      wait: { kind: "failure", code: "signal" },
    });
    expect(monitor.runtime.acknowledged).toEqual([]);
    // another report of the other pane: still not seen
    monitor.service.reportShown("win-1", ["pty-bare"]);
    monitor.rows();
    expect(monitor.runtime.acknowledged).toEqual([]);
    // the person looks at its pane: the failure is acknowledged, the run removed
    monitor.service.reportShown("win-1", ["run-crashed-pty"]);
    await Promise.resolve();
    expect(monitor.runtime.acknowledged).toEqual([["run-crashed", "run:runtime"]]);
    // its dead pane is no row: no bare shell stands where the run ended (vf-feed-2)
    expect(kinds(monitor.rows())).toEqual(["terminal:pty-bare"]);
    expect(monitor.service.rowForRun("run-crashed")).toBeUndefined();
    // the fold's own row is untouched: the dead pane keeps its resume verb (MF-1f)
    expect(monitor.fold.list().sessions.map((row) => row.runtimeRunId)).toEqual(["run-crashed"]);
    // shown again, nothing is asked twice
    monitor.service.reportShown("win-1", ["run-crashed-pty"]);
    expect(monitor.runtime.acknowledged).toHaveLength(1);
    monitor.service.dispose();
  });

  it("a run that fails in the pane already shown is seen at once (A23's non-zero quit), by the pane's own session when the run's row is not its pane's (the fold's join)", async () => {
    const focused = summary({ runtimeRunId: "run-focused", status: "working" });
    // its PTY not yet listed at its birth: the run carries its own id, never its
    // pane's, so the failure is seen by the fold's join (the pane's session the
    // screen shows); its dead PTY, listed exited (item 97), is no row of its own
    const monitor = await testMonitor({ summaries: [focused] });
    expect(monitor.row("run-focused").id).toBe("run-focused");
    monitor.terminals.observe([floorTerminal({ sessionId: "run-focused-pty", cwd: "/repo" })]);
    monitor.rows();
    monitor.service.openScreen("win-1", WINDOW);
    // a live run shown is nothing to acknowledge
    monitor.service.reportShown("win-1", ["run-focused-pty"]);
    expect(monitor.runtime.acknowledged).toEqual([]);
    const dead = crashed(focused, "crash");
    monitor.fold.publish([dead]);
    monitor.runtime.push(stateOf(dead));
    const husk = floorTerminal({ sessionId: "run-focused-pty", cwd: "/repo", exited: true });
    monitor.terminals.observe([husk]);
    monitor.rows();
    // the pane the screen shows is the run's: its failure was seen as it came
    expect(monitor.runtime.acknowledged).toEqual([["run-focused", "run:runtime"]]);
    expect(monitor.service.rowForRun("run-focused")).toBeUndefined();
    monitor.service.dispose();
  });

  it("a closed screen sees nothing, and a run that ended without a failure is never asked", async () => {
    const later = summary({ runtimeRunId: "run-later", status: "working" });
    const monitor = await testMonitor({
      summaries: [later, exited],
      terminals: [
        floorTerminal({ sessionId: "run-later-pty", cwd: "/repo" }),
        floorTerminal({ sessionId: "run-exited-pty", cwd: "/repo" }),
      ],
    });
    monitor.rows();
    const close = monitor.service.openScreen("win-1", WINDOW);
    // the clean exit's pane, shown: a dead row with no failure is not one to take
    monitor.service.reportShown("win-1", ["run-later-pty", "run-exited-pty"]);
    expect(monitor.runtime.acknowledged).toEqual([]);
    // the board closes; then the agent crashes
    close();
    const dead = crashed(later);
    monitor.fold.publish([dead, exited]);
    monitor.runtime.push(stateOf(dead));
    monitor.rows();
    expect(monitor.runtime.acknowledged).toEqual([]);
    expect(monitor.row("run-later")).toMatchObject({ alive: false, wait: { kind: "failure" } });
    // the next screen to show its pane sees it
    monitor.service.openScreen("win-2", WINDOW);
    monitor.service.reportShown("win-2", ["run-later-pty"]);
    expect(monitor.runtime.acknowledged).toEqual([["run-later", "run:runtime"]]);
    monitor.service.dispose();
  });

  it("a screen that does not look for the person (a plugin's, under the same agent.observe) acknowledges nothing it reports, its pane and its row included", async () => {
    const live = summary({ runtimeRunId: "run-crashed", status: "working" });
    const monitor = await testMonitor({
      summaries: [live],
      terminals: [floorTerminal({ sessionId: "run-crashed-pty", cwd: "/repo" })],
    });
    expect(monitor.row("run-crashed").id).toBe("run-crashed-pty");
    monitor.service.openScreen("plugin-screen");
    const dead = crashed(live);
    monitor.fold.publish([dead]);
    monitor.runtime.push(stateOf(dead));
    monitor.rows();
    // the report is a screen's like any other: answered, its marks the backend's
    expect(monitor.service.reportShown("plugin-screen", ["run-crashed-pty"])).toBe(true);
    monitor.rows();
    expect(monitor.runtime.acknowledged).toEqual([]);
    expect(monitor.row("run-crashed")).toMatchObject({ alive: false, wait: { kind: "failure" } });
    // the person's own window, showing the same pane, is the seeing
    monitor.service.openScreen("win-1", WINDOW);
    monitor.service.reportShown("win-1", ["run-crashed-pty"]);
    expect(monitor.runtime.acknowledged).toEqual([["run-crashed", "run:runtime"]]);
    monitor.service.dispose();
  });
});
