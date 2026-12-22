import {
  AGENT_FIELD,
  AgentDeskRow,
  AgentDeskTerminalRow,
  type AgentModelBoardRow,
  AgentModelDelta,
  AgentModelDeskRow,
  AgentModelSnapshot,
  AgentRemoteRow,
  AgentRemoteSnapshot,
  type AgentSessionSummary,
  AgentSubscribeParams,
  MonitorAgentRow,
} from "@vibefield/contracts";
import type { AgentMonitorState } from "@vibefield/puppeteer-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  localFactsOf,
  peerMonitorRow,
  projectDeskRow,
  projectFieldRow,
  projectRemoteRow,
  refuseBoardAsk,
  windowMonitorRow,
} from "../src/agent-field";
import { createModelSubscription, createRemoteSubscription } from "../src/agent-model-board";
import { modelSwitchOf } from "../src/agent-sessions";
import { upstreamFloor, upstreamProjection } from "../src/mesh-board";
import { managedSummary as summary } from "./agent-field-summary";
import { floorTerminal, stateOf, testMonitor } from "./agent-monitor-fixture";

// MV-3a — THE WIRE (MV-D18, L8, L12, M16, M21): the model's row rides the desk
// row; this desktop's own windows read the `model` board — every run's row
// whole, every bare terminal as a row of its own kind, at the fold's tick with
// urgent changes ahead of it; every other screen reads the remote cut (PG-2,
// the desk cut before it) — no colour sequence, texts bounded — whose own rows
// are `agent-remote-cut.test.ts`'s. EL9: every frame here is parsed with the
// contracts' schemas, as the window's adapter parses it.

const working = summary({
  runtimeRunId: "run-working",
  status: "working",
  cumulativeTokens: 900,
  contextPercent: 41,
  lastAssistantText: "Keeping it greyed; wiring the filter now.",
  git: { branch: "ds/c" },
});
const blocked = summary({ runtimeRunId: "run-blocked", status: "blocked", permissionTool: "Bash" });

const ask = (projection: string, scope?: string) =>
  AgentSubscribeParams.parse({ projection, ...(scope !== undefined ? { scope } : {}) });

afterEach(() => {
  vi.useRealTimers();
});

describe("the model board — this desktop's windows' cut", () => {
  it("every run is a desk row carrying the model's row whole, every bare terminal a row of its own kind; the frames parse on both sides", async () => {
    const monitor = await testMonitor({
      summaries: [working, blocked],
      terminals: [floorTerminal(), floorTerminal({ sessionId: "run-working-pty", cwd: "/repo" })],
    });
    monitor.rows();
    const frames: unknown[] = [];
    const board = createModelSubscription({
      fold: monitor.fold,
      monitor: monitor.service,
      emit: (delta) => frames.push(delta),
      epoch: "boot.1",
    });
    const snapshot = AgentModelSnapshot.parse(board.snapshot);
    expect(snapshot.epoch).toBe("boot.1");
    expect(snapshot.rows.map((row) => `${row.kind}:${row.runtimeRunId}`)).toEqual([
      "claude:run-working",
      "claude:run-blocked",
      "terminal:pty-bare",
    ]);
    const run = AgentDeskRow.parse(snapshot.rows[0]);
    // the field half says what it always said; the model's row rides beside it, whole
    expect(run.status).toBe("working");
    expect(run.lastAssistantMessage?.text).toBe("Keeping it greyed; wiring the filter now.");
    // the board key is the RUN; the model's id is the PTY's — the shell's body
    // carried into the agent (M22); the adapter maps one to the other
    expect(run.runtimeRunId).toBe("run-working");
    expect(run.monitorRow).toMatchObject({
      id: "run-working-pty",
      kind: "agent",
      status: "working",
      project: { name: "repo", branch: "ds/c", seq: 0 },
      reply: { text: "Keeping it greyed; wiring the filter now." },
      device: { id: "this-device", name: "Studio", os: "mac" },
    });
    expect(run.monitorRow !== undefined && "self" in run.monitorRow.device).toBe(false);
    // the terminal row: the model's id is the board key, the pane join is the floor session
    const terminal = AgentDeskTerminalRow.parse(snapshot.rows[2]);
    expect(terminal).toMatchObject({
      runtimeRunId: "pty-bare",
      kind: "terminal",
      device: "this-device",
      terminal: { hosted: "local", runtimeSessionId: "pty-bare", workloadClass: "interactive" },
      monitorRow: { id: "pty-bare", kind: "terminal", detail: "/Users/me/notes" },
    });
    for (const row of snapshot.rows)
      MonitorAgentRow.parse((row as { monitorRow: unknown }).monitorRow);
    board.dispose();
    monitor.service.dispose();
  });

  it("a run's model row that has not been assembled yet leaves the desk row without one; the next tick carries it", async () => {
    const monitor = await testMonitor({ summaries: [working] });
    // before the backend's first tick there is no model row
    const board = createModelSubscription({
      fold: monitor.fold,
      monitor: monitor.service,
      emit: () => undefined,
    });
    const first = AgentModelDeskRow.parse(board.snapshot.rows[0]);
    expect(first.monitorRow).toBeUndefined();
    // MV-3d — the chrome's facts are the fold's, not the backend's: they ride
    // from the first frame (the marker names every run of the fold)
    expect(first.local?.nativeSessionId).toBe("run-working-native");
    board.dispose();
    monitor.service.dispose();
  });

  it("item 464 — `succeeds` never rides this desktop's own cut: its windows pair a hand-off themselves, so the rows of sessions fieldd says succeed others carry their joins as before, while the remote cut of the same sessions says it", async () => {
    const monitor = await testMonitor({
      summaries: [working],
      terminals: [
        floorTerminal(),
        floorTerminal({ sessionId: "pty-next", cwd: "/Users/me/next" }),
        floorTerminal({ sessionId: "pty-old", cwd: "/Users/me/old" }),
        floorTerminal({ sessionId: "run-working-pty", cwd: "/repo" }),
      ],
    });
    monitor.terminals.succeed("run-working-pty", "pty-bare");
    monitor.terminals.succeed("pty-next", "pty-old");
    monitor.rows();
    const model = createModelSubscription({
      fold: monitor.fold,
      monitor: monitor.service,
      emit: () => undefined,
      epoch: "boot.464",
    });
    const remote = createRemoteSubscription({
      fold: monitor.fold,
      monitor: monitor.service,
      emit: () => undefined,
      epoch: "boot.464",
    });
    const window = AgentModelSnapshot.parse(model.snapshot);
    expect(window.rows.map((row) => row.runtimeRunId).sort()).toEqual([
      "pty-bare",
      "pty-next",
      "pty-old",
      "run-working",
    ]);
    for (const row of window.rows) {
      const join = (row as { terminal?: Record<string, unknown> }).terminal;
      expect(join, row.runtimeRunId).toBeDefined();
      expect(join, row.runtimeRunId).not.toHaveProperty("succeeds");
    }
    const said = AgentRemoteSnapshot.parse(remote.snapshot)
      .rows.filter((row) => row.terminal?.succeeds !== undefined)
      .map((row) => row.runtimeRunId)
      .sort();
    expect(said).toEqual(["pty-next", "run-working"]);
    model.dispose();
    remote.dispose();
    monitor.service.dispose();
  });
});

describe("the two cuts of the model's row (M16, M21)", () => {
  it("both say the share the fold's row has where the model has none, which reads the agent alone", async () => {
    const own = summary({ runtimeRunId: "run-own", contextPercent: 41 });
    const said = summary({ runtimeRunId: "run-said" });
    const counted = summary({ runtimeRunId: "run-counted" });
    const none = summary({ runtimeRunId: "run-none" });
    const monitor = await testMonitor({ summaries: [own, said, counted, none] });
    monitor.rows();
    const holding = (row: AgentSessionSummary, context: object) =>
      ({ ...row, monitor: { ...row.monitor, context } }) as AgentSessionSummary;
    const share = { usedTokens: 50_000, capacityTokens: 200_000, usedPercent: 25 };
    const sources = {
      fold: {
        ...monitor.fold,
        list: () => ({
          sessions: [
            holding(own, share),
            holding(said, share),
            // it counts its tokens and names no window
            holding(counted, { usedTokens: 48 }),
            none,
          ],
        }),
      },
      monitor: monitor.service,
      emit: () => undefined,
    };
    const window = createModelSubscription(sources);
    const peer = createRemoteSubscription(sources);
    const shares = (board: { snapshot: { rows: readonly unknown[] } }) =>
      board.snapshot.rows.map((row) => (row as AgentRemoteRow).monitorRow.context);
    const wanted = [{ usedPercent: 41 }, { usedPercent: 25 }, undefined, undefined];
    expect(shares(window)).toEqual(wanted);
    expect(shares(peer)).toEqual(wanted);
    window.dispose();
    peer.dispose();
    monitor.service.dispose();
  });

  it("a peer's cut drops the colour sequence and bounds every text at the desk's bound; the window's keeps both", async () => {
    const long = "x".repeat(AGENT_FIELD.DESK_TEXT_CHARS + 120);
    const monitor = await testMonitor({
      summaries: [summary({ runtimeRunId: "run-long", lastAssistantText: long })],
    });
    const row = monitor.row("run-long");
    // M21 — fieldd passes the backend no bound and the backend's own default is
    // none: the row carries the text as core bounded it
    expect(row.reply?.text).toBe(long);
    const peer = peerMonitorRow(row);
    expect(peer.project.seq).toBeUndefined();
    expect(peer.reply?.text.length).toBe(AGENT_FIELD.DESK_TEXT_CHARS);
    expect(peer.reply?.text.endsWith("…")).toBe(true);
    expect(peer.detail.length).toBeLessThanOrEqual(AGENT_FIELD.DESK_TEXT_CHARS);
    expect("self" in peer.device).toBe(false);
    const window = windowMonitorRow(row);
    expect(window.project.seq).toBe(0);
    expect(window.reply?.text).toBe(long);
    // PF-20 — the session's title is a text of the row: bounded for a peer, whole for the window,
    // and left off a row that has none
    const titled = { ...row, title: long };
    expect(peerMonitorRow(titled).title?.length).toBe(AGENT_FIELD.DESK_TEXT_CHARS);
    expect(peerMonitorRow(titled).title?.endsWith("…")).toBe(true);
    expect(MonitorAgentRow.parse(windowMonitorRow(titled)).title).toBe(long);
    expect("title" in peerMonitorRow(row)).toBe(false);
    // the remote cut carries the peer's cut (PG-2)
    const remote = AgentRemoteRow.parse({
      ...projectRemoteRow(monitor.fold.list().sessions[0]!, row),
      revision: 1,
    });
    expect(remote.monitorRow.project.seq).toBeUndefined();
    expect(remote.monitorRow.id).toBe("run-long");
    // and the window's projection the whole row
    const asWindow = projectDeskRow(monitor.fold.list().sessions[0]!, undefined, row);
    expect(
      (asWindow as { monitorRow?: { project: { seq?: number } } }).monitorRow?.project.seq,
    ).toBe(0);
    MonitorAgentRow.parse(peer);
    MonitorAgentRow.parse(window);
    monitor.service.dispose();
  });

  it("the window's desk row without a backend row carries none (the run before its first tick)", () => {
    const row = projectDeskRow(working);
    expect("monitorRow" in row).toBe(false);
  });

  it("M41 — the home backend's write policy rides both cuts as the contract declares it: writable where a PTY is named, not where none is", async () => {
    const monitor = await testMonitor({
      summaries: [working, summary({ runtimeRunId: "run-headless", noTerminal: true })],
    });
    const named = monitor.row("run-working");
    const headless = monitor.row("run-headless");
    // computed once by the home backend; today it IS attachable's rule
    expect(named).toMatchObject({ attachable: true, writable: true });
    expect(headless).toMatchObject({ attachable: false, writable: false });
    for (const row of [named, headless]) {
      // a peer reads the owner's value, and so does this desktop's own window
      expect(peerMonitorRow(row).writable).toBe(row.writable);
      expect(windowMonitorRow(row).writable).toBe(row.writable);
      // EL9: what the window's adapter parses keeps it, a declared field
      expect(MonitorAgentRow.parse(peerMonitorRow(row)).writable).toBe(row.writable);
    }
    // the remote cut a peer's board is cut with carries it on the remote row (PG-2)
    const session = monitor.fold
      .list()
      .sessions.find((candidate) => candidate.runtimeRunId === "run-headless");
    if (session === undefined) throw new Error("the fold lists the headless run");
    const remote = AgentRemoteRow.parse({ ...projectRemoteRow(session, headless), revision: 1 });
    expect(remote.monitorRow).toMatchObject({ attachable: false, writable: false });
    monitor.service.dispose();
  });

  it("F-M4 (PG-1a) — an owner whose doors are down withholds the model's attach promise with the join on its remote cut (the desk cut until PG-2)", async () => {
    const monitor = await testMonitor({ summaries: [working] });
    // the backend promises an attach: a PTY is named (M41)
    expect(monitor.row("run-working")).toMatchObject({ attachable: true, writable: true });
    const cut = (published: boolean) =>
      createRemoteSubscription({
        fold: monitor.fold,
        monitor: monitor.service,
        emit: () => {},
        epoch: published ? "boot.up" : "boot.down",
        terminalPublished: () => published,
      });
    const up = cut(true);
    const down = cut(false);
    const open = AgentRemoteRow.parse(up.snapshot.rows[0]);
    const held = AgentRemoteRow.parse(down.snapshot.rows[0]);
    expect(open.terminal).toBeDefined();
    expect(open.monitorRow).toMatchObject({ attachable: true, writable: true });
    // doors down: neither the join nor the model's word promises a tap
    expect(held.terminal).toBeUndefined();
    expect(held.monitorRow).toMatchObject({ attachable: false, writable: false });
    // and nothing else of the model's row moves
    expect({ ...held.monitorRow, attachable: true, writable: true }).toEqual(open.monitorRow);
    up.dispose();
    down.dispose();
    monitor.service.dispose();
  });

  it("PG-1d — an idle remote board (the desk board until PG-2) re-presented on a gate flip: ONE snapshot at its revision, the attach promise withdrawn", async () => {
    const monitor = await testMonitor({ summaries: [working] });
    // the backend promises an attach (M41); `row` brings the model's rows up first
    expect(monitor.row("run-working")).toMatchObject({ attachable: true, writable: true });
    const frames: Array<{
      frame: { epoch?: string; revision: number; rows: unknown[] };
      kind: string;
    }> = [];
    let published = true;
    const sub = createRemoteSubscription({
      fold: monitor.fold,
      monitor: monitor.service,
      emit: (frame, kind) => frames.push({ frame: frame as never, kind }),
      epoch: "boot.1",
      terminalPublished: () => published,
    });
    const open = AgentRemoteRow.parse(sub.snapshot.rows[0]);
    expect(open.monitorRow).toMatchObject({ attachable: true, writable: true });

    published = false;
    sub.represent();
    await new Promise((resolve) => setTimeout(resolve, AGENT_FIELD.REMOTE_MIN_INTERVAL_MS + 50));
    expect(frames).toHaveLength(1);
    expect(frames[0]).toMatchObject({
      kind: "snapshot",
      frame: { epoch: "boot.1", revision: sub.snapshot.revision },
    });
    const held = AgentRemoteRow.parse(frames[0]?.frame.rows[0]);
    expect(held.terminal).toBeUndefined();
    expect(held.monitorRow).toMatchObject({ attachable: false, writable: false });
    // nothing else of the model's row moves
    expect({ ...held.monitorRow, attachable: true, writable: true }).toEqual(open.monitorRow);
    sub.dispose();
    monitor.service.dispose();
  });
});

describe("who may ask the model board (MV-D18, M16, L8)", () => {
  it("is refused to a peer daemon and to a phone, like `full` (each reads `remote`); a window asks it at either scope", () => {
    expect(refuseBoardAsk("peer-fieldd", ask("model"))?.kind).toBe("FORBIDDEN_SCOPE");
    expect(refuseBoardAsk("tailnet", ask("model"))?.kind).toBe("FORBIDDEN_SCOPE");
    expect(refuseBoardAsk("peer-fieldd", ask("model", "mesh"))?.kind).toBe("FORBIDDEN_SCOPE");
    expect(refuseBoardAsk("local-token", ask("model"))).toBeNull();
    expect(refuseBoardAsk("local-token", ask("model", "mesh"))).toBeNull();
    // the heartbeat is still asked of one desktop's board only
    expect(
      refuseBoardAsk(
        "local-token",
        AgentSubscribeParams.parse({ projection: "model", scope: "mesh", heartbeatMs: 1000 }),
      )?.kind,
    ).toBe("PRECONDITION_FAILED");
  });

  // Item 100: the gate named the two kinds it refused, so every other kind
  // was served this desktop's deal.
  it("is refused to every kind that is not this desktop's own caller: an agent's MCP session, a plugin, a guest", () => {
    for (const principal of ["mcp-agent", "plugin", "tailnet-guest"] as const) {
      expect(refuseBoardAsk(principal, ask("model"))?.kind, principal).toBe("FORBIDDEN_SCOPE");
      expect(refuseBoardAsk(principal, ask("model", "mesh"))?.kind, principal).toBe(
        "FORBIDDEN_SCOPE",
      );
    }
    expect(refuseBoardAsk("shell-main", ask("model"))).toBeNull();
  });

  it("a model hub asks its peers for their remote boards at the remote floor (PG-2); the phone's hub asks the same at its own", () => {
    expect(upstreamProjection("model")).toBe("remote");
    expect(upstreamProjection("remote")).toBe("remote");
    expect(upstreamProjection("field")).toBe("field");
    expect(upstreamFloor("model", AGENT_FIELD.FULL_TICK_MS)).toBe(
      AGENT_FIELD.REMOTE_MIN_INTERVAL_MS,
    );
    expect(upstreamFloor("model", 250)).toBe(250);
    expect(upstreamFloor("remote", AGENT_FIELD.REMOTE_PHONE_MIN_INTERVAL_MS)).toBe(
      AGENT_FIELD.REMOTE_PHONE_MIN_INTERVAL_MS,
    );
  });
});

describe("cadence (L12): the window's own rows at the fold's tick, urgent changes ahead of it", () => {
  it("a usage-only revision waits the 16 ms floor; a status flip with the floor elapsed goes out at once; inside the floor it waits the window out", async () => {
    vi.useFakeTimers();
    const monitor = await testMonitor({ summaries: [working] });
    monitor.rows();
    const frames: Array<{ at: number; delta: AgentModelDelta }> = [];
    const board = createModelSubscription({
      fold: monitor.fold,
      monitor: monitor.service,
      emit: (delta) => frames.push({ at: Date.now(), delta }),
      epoch: "boot.2",
    });
    expect(board.snapshot.revision).toBe(1);
    const base = stateOf(working);
    const t0 = Date.now();
    // the floor elapses after the open
    vi.advanceTimersByTime(AGENT_FIELD.FULL_TICK_MS + 4);
    // 1. a usage sample: not urgent — the trailing edge
    monitor.runtime.push({
      ...base,
      revision: base.revision + 1,
      usage: { ...base.usage, cumulativeTokens: 1_500 },
    } as AgentMonitorState);
    monitor.scheduler.flush();
    expect(frames).toHaveLength(0);
    vi.advanceTimersByTime(AGENT_FIELD.FULL_TICK_MS - 1);
    expect(frames).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(frames).toHaveLength(1);
    const first = AgentModelDelta.parse(frames[0]?.delta);
    expect(first.since).toBe(1);
    expect(first.upserts).toHaveLength(1);
    expect(
      (first.upserts[0] as { monitorRow: { tokens: { total: number } } }).monitorRow.tokens.total,
    ).toBe(1_500);
    // 2. the floor elapses; a status flip is urgent and goes out NOW, with no timer
    vi.advanceTimersByTime(AGENT_FIELD.FULL_TICK_MS);
    const before = frames.length;
    monitor.runtime.push({
      ...base,
      revision: base.revision + 2,
      status: "idle",
      statusSince: "2026-09-13T10:06:00.000Z",
    } as AgentMonitorState);
    expect(frames).toHaveLength(before + 1);
    const urgentUpsert = frames[before]?.delta.upserts[0] as
      | { monitorRow: { status: string } }
      | undefined;
    expect(urgentUpsert?.monitorRow.status).toBe("idle");
    // 3. a second urgent change inside the same floor waits the window out — one frame per floor
    monitor.runtime.push({
      ...base,
      revision: base.revision + 3,
      status: "working",
      statusSince: "2026-09-13T10:06:01.000Z",
    } as AgentMonitorState);
    expect(frames).toHaveLength(before + 1);
    vi.advanceTimersByTime(AGENT_FIELD.FULL_TICK_MS);
    expect(frames).toHaveLength(before + 2);
    // the chain is unbroken
    let revision = 1;
    for (const { delta } of frames) {
      expect(delta.since).toBe(revision);
      revision = delta.revision;
    }
    expect(frames.at(-1)?.at).toBeGreaterThan(t0);
    board.dispose();
    monitor.service.dispose();
  });
});

describe("EL9 — what the window's adapter parses is what fieldd sends", () => {
  it("a model delta with a terminal leaving and an agent's row changing parses as the contract says", async () => {
    const monitor = await testMonitor({
      summaries: [working],
      terminals: [floorTerminal()],
    });
    monitor.rows();
    const frames: AgentModelDelta[] = [];
    const board = createModelSubscription({
      fold: monitor.fold,
      monitor: monitor.service,
      emit: (delta) => frames.push(delta),
      epoch: "boot.4",
      minIntervalMs: 0,
    });
    monitor.terminals.observe([]);
    monitor.scheduler.flush();
    await new Promise((resolve) => setTimeout(resolve, 2));
    const delta = AgentModelDelta.parse(frames.at(-1));
    expect(delta.removed).toEqual(["pty-bare"]);
    const rows: AgentModelBoardRow[] = delta.upserts;
    expect(rows).toHaveLength(0);
    board.dispose();
    monitor.service.dispose();
  });
});

// MV-3d (M35, M42) — THE CHROME'S FACTS: what the window's chrome reads of a run
// beside the model (the deck's pane frames and launchers, the find sheet, the
// AR-7 marker) rides the run's own row of the model board, so `full` is no
// longer asked while Godview is open. The window's cut carries them; no peer,
// no phone and no model row ever does.

/** A run as core and fieldd report it once its provider has spoken: the
 * session's start, the newest evidence and the context's source in the
 * mirror's own words, typed at a pane's prompt (AR-7). */
function spoken(runtimeRunId: string, cwd: string): AgentSessionSummary {
  const row = summary({ runtimeRunId, status: "working", contextPercent: 41, cwd });
  const monitor = row.monitor;
  if (monitor === undefined) throw new Error("the fixture's run has a mirror");
  return {
    ...row,
    spawnedBy: "user-shell",
    monitor: {
      ...monitor,
      session: { nativeSessionId: `${runtimeRunId}-native`, startedAt: "2026-09-13T09:58:00.000Z" },
    },
  };
}

describe("MV-3d — the chrome's facts ride the window's own run rows (M35, M42)", () => {
  it("the window's cut carries each fact a chrome reader reads; the remote cut, the phone's field row and the model's row carry none", async () => {
    const typed = spoken("run-typed", "/Users/me/src/vibe-field");
    const starting = summary({ runtimeRunId: "run-starting", monitor: false, cwd: "/repo/wt" });
    const exited = summary({ runtimeRunId: "run-exited", exited: true });
    const monitor = await testMonitor({ summaries: [typed, starting, exited] });
    monitor.rows();
    const board = createModelSubscription({
      fold: monitor.fold,
      monitor: monitor.service,
      emit: () => undefined,
      epoch: "boot.5",
    });
    const rows = AgentModelSnapshot.parse(board.snapshot).rows.map((row) =>
      AgentModelDeskRow.parse(row),
    );
    const [run, unspoken, ended] = rows;
    expect(run?.local).toEqual({
      nativeSessionId: "run-typed-native",
      cwd: "/Users/me/src/vibe-field",
      spawnedBy: "user-shell",
      // PF-21 — the chrome's clock fact rides every row of this desktop, spoken or not
      ran: { beforeMs: 0 },
      mirror: {
        alive: true,
        startedAt: "2026-09-13T09:58:00.000Z",
        lastEvidenceAt: "2026-09-13T10:05:00.000Z",
        contextSource: "provider",
      },
    });
    // before the provider speaks: no mirror, and the workspace names the directory
    expect(unspoken?.local).toEqual({
      nativeSessionId: "run-starting-native",
      cwd: "/repo/wt",
      // PF-21 — the chrome's clock fact: a run that continues nothing ran no time before itself
      ran: { beforeMs: 0 },
    });
    // fieldd witnessed the exit; the mirror's own liveness rides beside it, verbatim
    expect(ended?.local).toMatchObject({ exited: true, mirror: { alive: true } });
    expect(ended?.alive).toBe(false);
    // the path is the window's alone (EL7 B1): the model's row names the folder
    expect(run?.monitorRow?.project.name).toBe("vibe-field");
    expect(JSON.stringify(run?.monitorRow)).not.toContain("/Users/me");
    // the phone's field row carries none
    for (const source of [typed, starting, exited])
      expect("local" in projectFieldRow(source)).toBe(false);
    // and the remote board a peer and the phone read, end to end, with the backend behind it
    const peerBoard = createRemoteSubscription({
      fold: monitor.fold,
      monitor: monitor.service,
      emit: () => undefined,
      epoch: "boot.6",
    });
    const peerRows = AgentRemoteSnapshot.parse(peerBoard.snapshot).rows;
    expect(peerRows.length).toBeGreaterThan(0);
    for (const row of peerRows) {
      expect("local" in row).toBe(false);
      expect(JSON.stringify(row)).not.toContain("/Users/me");
    }
    peerBoard.dispose();
    board.dispose();
    monitor.service.dispose();
  });

  it("an empty word is no directory, and a context source that is not a word is none", () => {
    const row = summary({ runtimeRunId: "run-b", cwd: "" });
    const nowhere: AgentSessionSummary = { ...row, workspace: { mode: "direct" } };
    expect(localFactsOf(nowhere).cwd).toBeUndefined();
    const odd: AgentSessionSummary = {
      ...row,
      monitor: {
        ...(row.monitor as NonNullable<AgentSessionSummary["monitor"]>),
        context: { usedTokens: 1, capacityTokens: 2, usedPercent: 50, percentageSource: 7 },
      },
    };
    expect(localFactsOf(odd).mirror).not.toHaveProperty("contextSource");
  });

  it("OB — a run whose door is off says so on the window's cut, and nowhere else", () => {
    const off: AgentSessionSummary = { ...summary({ runtimeRunId: "run-d" }), door: "off" };
    expect(localFactsOf(off).door).toBe("off");
    const cut = AgentModelDeskRow.parse({ ...projectDeskRow(off), revision: 1 });
    expect(cut.local?.door).toBe("off");
    expect(localFactsOf(summary({ runtimeRunId: "run-n" }))).not.toHaveProperty("door");
    expect(JSON.stringify(projectFieldRow(off))).not.toContain('"door"');
  });

  it("Q08 — the run's stop key rides the window's cut for the frame's title; a stop that presses no key says none, and no peer or phone row carries it", () => {
    const keyed: AgentSessionSummary = { ...summary({ runtimeRunId: "run-k" }), stopKey: "escape" };
    expect(localFactsOf(keyed).stopKey).toBe("escape");
    // the row as it rides the window's board: the board stamps the revision when it publishes
    const cut = AgentModelDeskRow.parse({ ...projectDeskRow(keyed), revision: 1 });
    expect(cut.local?.stopKey).toBe("escape");
    expect(localFactsOf(summary({ runtimeRunId: "run-n" }))).not.toHaveProperty("stopKey");
    // the key is the window's chrome alone: the phone's row carries none, and the
    // remote cut no `local` at all (`agent-remote-cut.test.ts`)
    expect(JSON.stringify(projectFieldRow(keyed))).not.toContain("stopKey");
  });

  // 2026-12-22 — an agent's list names its models ("opus") and a row says a display name ("Opus 5.6"): the id joins them
  it("a run's switch says what stands now: the model by its own id, and what its adapter says; what nobody knows is left out", () => {
    const offer = { model: true, controls: ["effort", "mode"], persistence: "default" } as const;
    const now = (said?: Record<string, string>, id?: string) =>
      modelSwitchOf({ modelSwitch: { ...offer, ...(said ? { now: said } : {}) } }, id)?.now;
    expect(modelSwitchOf({ modelSwitch: offer }, undefined)).toEqual(offer);
    expect(now(undefined, "claude-opus-5-6")).toEqual({ model: "claude-opus-5-6" });
    expect(now({ mode: "off" })).toEqual({ controls: { mode: "off" } });
    expect(now({ mode: "on" }, "claude-opus-5-6")).toEqual({
      model: "claude-opus-5-6",
      controls: { mode: "on" },
    });
    // the id comes out of the agent's own process: one no list could hold would leave a window unable to read the row
    for (const id of ["", "x".repeat(1_025)]) expect(now(undefined, id)).toBeUndefined();
    expect(modelSwitchOf({}, "claude-opus-5-6")).toBeUndefined();
  });

  it("a switch that moves alone moves the run's row on both boards: the model, the mode, and the offer taken back", async () => {
    vi.useFakeTimers();
    const base = spoken("run-a", "/Users/me/src/vibe-field");
    const offered = (model: string, mode: string): AgentSessionSummary => ({
      ...base,
      modelSwitch: {
        model: true,
        controls: ["effort", "mode"],
        persistence: "default",
        now: { model, controls: { mode } },
      },
    });
    const monitor = await testMonitor({ summaries: [offered("claude-opus-5-6", "off")] });
    monitor.rows();
    const windows: (AgentSessionSummary["modelSwitch"] | null)[] = [];
    const others: (AgentSessionSummary["modelSwitch"] | null)[] = [];
    const model = createModelSubscription({
      fold: monitor.fold,
      monitor: monitor.service,
      emit: (delta) =>
        windows.push(
          AgentModelDeskRow.parse(AgentModelDelta.parse(delta).upserts[0]).local?.modelSwitch ??
            null,
        ),
    });
    const remote = createRemoteSubscription({
      fold: monitor.fold,
      monitor: monitor.service,
      emit: (delta) =>
        others.push(
          AgentRemoteRow.parse((delta as { upserts: unknown[] }).upserts[0]).modelSwitch ?? null,
        ),
    });
    const publish = (summary: AgentSessionSummary): void => {
      monitor.fold.publish([summary]);
      vi.advanceTimersByTime(AGENT_FIELD.REMOTE_MIN_INTERVAL_MS + 1);
    };
    publish(offered("claude-opus-5-6", "off"));
    expect([windows, others]).toEqual([[], []]);
    publish(offered("claude-sonnet-5-6", "off"));
    publish(offered("claude-sonnet-5-6", "on"));
    publish(base);
    for (const said of [windows, others])
      expect(said.map((one) => one?.now ?? null)).toEqual([
        { model: "claude-sonnet-5-6", controls: { mode: "off" } },
        { model: "claude-sonnet-5-6", controls: { mode: "on" } },
        null,
      ]);
    model.dispose();
    remote.dispose();
    monitor.service.dispose();
  });

  it("a moved fact upserts the run's row in the board's next delta; a republish that moves none sends nothing", async () => {
    vi.useFakeTimers();
    const base = spoken("run-a", "/Users/me/src/vibe-field");
    const monitor = await testMonitor({ summaries: [base] });
    monitor.rows();
    const frames: AgentModelDelta[] = [];
    const board = createModelSubscription({
      fold: monitor.fold,
      monitor: monitor.service,
      emit: (delta) => frames.push(AgentModelDelta.parse(delta)),
      epoch: "boot.7",
    });
    const tick = (): void => {
      vi.advanceTimersByTime(AGENT_FIELD.FULL_TICK_MS + 1);
    };
    const local = (frame: AgentModelDelta | undefined) =>
      AgentModelDeskRow.parse(frame?.upserts[0]).local;
    tick();
    // the same rows again, as new objects: no fact moved, so nothing is sent
    monitor.fold.publish([structuredClone(base)]);
    tick();
    expect(frames).toHaveLength(0);
    // the vendor's own session id learned: only the chrome reads it
    const learned: AgentSessionSummary = { ...base, sessionId: "vendor-session-1" };
    monitor.fold.publish([learned]);
    tick();
    expect(frames).toHaveLength(1);
    expect(frames[0]?.upserts.map((row) => row.runtimeRunId)).toEqual(["run-a"]);
    expect(local(frames[0])?.nativeSessionId).toBe("vendor-session-1");
    // the agent moves to another directory: the path rides the row
    const mirror = learned.monitor as NonNullable<AgentSessionSummary["monitor"]>;
    const moved: AgentSessionSummary = {
      ...learned,
      monitor: { ...mirror, environment: { ...mirror.environment, cwd: "/Users/me/src/rosetta" } },
    };
    monitor.fold.publish([moved]);
    tick();
    expect(frames).toHaveLength(2);
    expect(local(frames[1])?.cwd).toBe("/Users/me/src/rosetta");
    // the run exits while its pane stays on the floor: the marker's `exited`
    const ended: AgentSessionSummary = {
      ...moved,
      continuation: { persisted: true, resumable: true, exited: true },
    };
    monitor.fold.publish([ended]);
    tick();
    expect(frames).toHaveLength(3);
    expect(local(frames[2])?.exited).toBe(true);
    // and still: a republish of what was last sent sends nothing
    monitor.fold.publish([structuredClone(ended)]);
    tick();
    expect(frames).toHaveLength(3);
    // the chain is unbroken
    let revision = board.snapshot.revision;
    for (const frame of frames) {
      expect(frame.since).toBe(revision);
      revision = frame.revision;
    }
    board.dispose();
    monitor.service.dispose();
  });
});

// PG-1f (PU-I, `draft/petitions/PU-I-puppeteer-idle-cost-step.md`) — an idle
// board sends nothing. Until 2026-12-22 the backend's usage ledger stamped a
// clock on a window with nothing in it, so every priced row was sent again at
// each 30 s step; now a window with no spend is no series. The two controls
// keep the row honest both ways: the same harness hears a priced run's new
// spend, and it hears nothing from an unpriced idle run across the same steps.
describe("PG-1f (PU-I) — an idle priced row across the backend's 30 s cost step", () => {
  const STEP_MS = 30_000;
  const IDLE_STEPS = 10;
  const idle = summary({ runtimeRunId: "run-idle", status: "idle", cumulativeTokens: 900 });

  /** The run's state with core's price on it: a total, and its spend in one
   * bucket at `at`'s step (so the window empties once ten minutes pass). Each
   * reading takes its own revision: core never sends one revision twice. */
  const pricedState = (costUsd: number, at: number, bump: number): AgentMonitorState => {
    const state = stateOf(idle);
    return {
      ...state,
      revision: state.revision + bump,
      usage: {
        ...state.usage,
        costUsd,
        costCoverage: "complete",
        costHistory: [{ at: new Date(at).toISOString(), costUsd }],
      },
    } as AgentMonitorState;
  };

  /** The model board over one idle run, settled past the ledger's ten-minute
   * window and every recency horizon, its frames counted from there. */
  async function settledBoard(priced: boolean) {
    vi.useFakeTimers();
    const monitor = await testMonitor({ summaries: [idle] });
    if (priced) monitor.runtime.push(pricedState(0.42, monitor.clock.clock.now(), 1));
    monitor.rows();
    const frames: AgentModelDelta[] = [];
    const board = createModelSubscription({
      fold: monitor.fold,
      monitor: monitor.service,
      emit: (delta) => frames.push(AgentModelDelta.parse(delta)),
      epoch: "boot.pg1f",
    });
    const step = (ms: number): void => {
      monitor.clock.advance(ms);
      monitor.scheduler.flush();
      vi.advanceTimersByTime(AGENT_FIELD.FULL_TICK_MS + 1);
    };
    // an hour of quiet: the spend leaves the window, recency has nothing left to flip
    for (let settled = 0; settled < 120; settled += 1) step(STEP_MS);
    frames.length = 0;
    const idleSteps = (): void => {
      for (let index = 0; index < IDLE_STEPS; index += 1) step(STEP_MS);
    };
    const close = (): void => {
      board.dispose();
      monitor.service.dispose();
    };
    return { monitor, frames, step, idleSteps, close };
  }

  it("the control: a priced run's new spend is heard on the model board", async () => {
    const { monitor, frames, step, close } = await settledBoard(true);
    // the settled board the silent row stands on: priced, with nothing left in its window
    expect(monitor.row("run-idle").cost?.usd).toBe(0.42);
    expect(monitor.row("run-idle").cost?.series).toBeUndefined();
    monitor.runtime.push(pricedState(0.97, monitor.clock.clock.now(), 2));
    step(0);
    const heard = frames.flatMap((frame) => frame.upserts);
    expect(heard.length).toBeGreaterThan(0);
    expect((heard.at(-1) as { monitorRow: { cost?: { usd: number } } }).monitorRow.cost?.usd).toBe(
      0.97,
    );
    close();
  });

  it("the control: an unpriced idle run is silent across ten steps", async () => {
    const { monitor, frames, idleSteps, close } = await settledBoard(false);
    expect(monitor.row("run-idle").cost).toBeUndefined();
    idleSteps();
    expect(frames).toHaveLength(0);
    close();
  });

  it("a priced idle run is silent across ten steps (PU-I)", async () => {
    const { frames, idleSteps, close } = await settledBoard(true);
    idleSteps();
    expect(frames).toHaveLength(0);
    close();
  });
});
