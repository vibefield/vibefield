// IL-D5 (a) (`draft/thinking-inventory-latency.md` §5; ruled 2026-10-19) — the
// agent runtime never acts on a run's PTY from an inventory older than its
// bound. A resume, and the replacement a resume of a pending run is, ask
// before anything is ended or born: a record whose PTY is listed in a stale
// cell, or listed nowhere while any cell is stale, is refused UNAVAILABLE
// {terminal, inventory_stale}, retryable — never PRECONDITION_FAILED
// `terminal-alive` from a row that may have gone, never a successor born
// beside a conversation that may still run. The boot sweep stamps no "exited
// unknown" while any cell is stale, and sweeps again on the observation that
// clears it. What the last run left (`agent.lastRun`) is not judged from a
// stale list either: a session a stale cell has not listed yet is not gone.
//
// The daemon runs over the mock floor (no cargo) with the contracts' two-cell
// fixtures; the records are staged through the product's own store, so they
// verify. A scripted agent counts its births. No cell answers behind the
// routes, so a birth or a terminate that goes ahead fails at the cell's paper
// socket: these rows read whether one was ASKED (spies on the terminal
// service), never what a cell would have answered.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { SessionExitedEvent } from "@vibecook/ghosttea-client";
import {
  AgentLastRunResult,
  type AgentSessionRecord,
  LAYOUT,
  SOCKETS,
  TerminalInventoryStaleDetails,
} from "@vibefield/contracts";
import { type AgentAdapterBinding, AgentAttachRefusedError } from "@vibefield/puppeteer-core";
import {
  type AgentProvider,
  type AgentProviderSessionOptions,
  type AttachProviderSessionOptions,
  createFileCreationRequestRegistry,
} from "@vibefield/puppeteer-runtime";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import WebSocket from "ws";
import { LAST_RUN_SETTLE_MS } from "../src/agent-last-run";
import { ASKED_EXIT_GRACE_MS, EXIT_GRACE_MS } from "../src/agent-runtime";
import { bootstrap, type FielddConfig, type FielddDaemon, SessionRecordStore } from "../src/index";
import { RpcCallError } from "../src/native-link";
import type { SecretStore } from "../src/plugin-settings";
import { MockMgmtServer } from "../src/testing/mock-mgmt";
import { SCRIPTED_CATALOG } from "./agent-catalog-fixture";
import {
  CELL_1,
  CELL_2_SINCE,
  CLAUDE,
  fixture,
  fixtureRoutes,
  floorStale,
  freshFloor,
  ZSH,
} from "./inventory-age-fixture";
import { nativeEndpoint } from "./native-harness";
import { helloAs, until, WsRpc } from "./ws-rpc";

let cleanup: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  const fns = cleanup.reverse();
  cleanup = [];
  for (const fn of fns) {
    try {
      await fn();
    } catch {
      /* already stopped */
    }
  }
});

/** Past the boot's grace for a record whose PTY the first inventory lacked:
 * EXIT_GRACE_MS (1.5 s), its sweep at that deadline, with room for a loaded
 * host's late timer. */
const PAST_THE_BOOT_GRACE_MS = 3_000;

/** The scripted agent: it counts its births (the native id each resumes, or
 * "fresh") and asks the host for a PTY the way every adapter does. It never
 * returns a binding: the mock floor has no cell to birth in, so the host's
 * spawn refuses first. */
function countingAgent(births: string[]): AgentProvider {
  return {
    descriptor: { id: "scripted", label: "Scripted" },
    async createSession(options: AgentProviderSessionOptions): Promise<AgentAdapterBinding> {
      births.push(options.resume ?? "fresh");
      await options.host.spawnTerminal({
        command: process.execPath,
        args: ["-e", "process.stdin.pipe(process.stdout)"],
        cwd: options.cwd,
        env: {},
      });
      throw new Error("the scripted agent holds no binding: the mock floor births nothing");
    },
  };
}

/** AR-S4d — a keychain in a map: no row here writes the machine's. */
function keychainInMemory(): SecretStore {
  const entries = new Map<string, string>();
  return {
    get: async (service, account) => entries.get(`${service}/${account}`) ?? null,
    set: async (service, account, value) => {
      entries.set(`${service}/${account}`, value);
    },
    delete: async (service, account) => {
      entries.delete(`${service}/${account}`);
    },
  };
}

/** A record of the scripted agent's run as the runtime writes one: born in
 * `pty`, no exit stamped. */
function runRecord(
  runtimeRunId: string,
  pty: string,
  cwd: string,
  extra: Partial<AgentSessionRecord> = {},
): AgentSessionRecord {
  const at = new Date().toISOString();
  return {
    format: 1,
    runtimeRunId,
    runtimeEpoch: 1,
    provider: "scripted",
    cwd,
    terminalSessionId: pty,
    continuation: { providerId: "scripted", nativeSessionId: `native-${runtimeRunId}` },
    createdAt: at,
    updatedAt: at,
    ...extra,
  };
}

interface AgentFloor {
  dataDir: string;
  mock: MockMgmtServer;
  daemon: FielddDaemon;
  rpc: WsRpc;
  /** the product's own record store over this root (the same key) */
  records: SessionRecordStore;
  /** the scripted agent's births, in order */
  births: string[];
}

/** What a row may hand the daemon beside its floor and its records. */
interface AgentDaemonSeams {
  /** the last run's picture of the board */
  lastBoard?: Array<Record<string, unknown>>;
  /** the process table a typed run is proven against (default: the kit's one `ps` read) */
  processTable?: NonNullable<FielddConfig["agentGateway"]>["processTable"];
  /** the root as the disk holds it when fieldd starts, made after the staged records are written */
  beforeBoot?: (dataDir: string) => void | Promise<void>;
  /** Q17's seam: the signal a typed run's end sends, recorded by the row instead of sent */
  kill?: NonNullable<FielddConfig["agentGateway"]>["kill"];
  /** fieldd's own log under `<dataDir>/logs` (none by default: the runtime's logger is a no-op) */
  logs?: boolean;
  /** item 306: the idle poll a row drives itself (default: it never fires inside a row) */
  resumeWhenIdle?: { afterMs: number; pollMs: number };
  /** item 306: the scripted agent a row composes instead (default: `countingAgent`, which cannot attach) */
  provider?: (births: string[]) => AgentProvider;
}

/** A daemon over the mock floor answering `observedState` on the fixtures'
 * routes, its agent runtime composing the scripted agent, `staged(dataDir)`
 * written as signed records before it boots, and the seams it is handed (the
 * last run's picture of the board, the process table, the root as the disk
 * holds it at boot); and a connection that may resume (`agent.spawn`) and read
 * the fold. */
async function agentDaemonOn(
  observedState: unknown,
  staged: (dataDir: string) => AgentSessionRecord[],
  seams: AgentDaemonSeams = {},
): Promise<AgentFloor> {
  const { lastBoard, processTable, beforeBoot, kill, logs, resumeWhenIdle, provider } = seams;
  const dataDir = mkdtempSync(join(tmpdir(), "vf-agent-age-"));
  cleanup.push(() => rmSync(dataDir, { recursive: true, force: true }));
  mkdirSync(join(dataDir, "native", "run"), { recursive: true });
  writeFileSync(join(dataDir, "native", "pairing"), "ab".repeat(32));
  const records = new SessionRecordStore({
    dir: join(dataDir, ...LAYOUT.AGENT_SESSIONS_DIR),
    keyPath: join(dataDir, ...LAYOUT.AGENT_SESSIONS_KEY_FILE),
    now: () => new Date(),
  });
  for (const record of staged(dataDir)) records.write(record);
  if (lastBoard !== undefined) {
    const path = join(dataDir, ...LAYOUT.AGENT_LAST_BOARD_FILE);
    mkdirSync(dirname(path), { recursive: true });
    const picture = {
      v: 1,
      asOf: "2026-10-19T18:00:00.000Z",
      board: { revision: 7, rows: lastBoard },
    };
    writeFileSync(path, `${JSON.stringify(picture)}\n`);
  }
  await beforeBoot?.(dataDir);
  const mock = new MockMgmtServer(nativeEndpoint(dataDir, SOCKETS.MGMT));
  mock.observedState = observedState;
  mock.terminalRoutes = fixtureRoutes();
  await mock.start();
  cleanup.push(() => mock.stop());
  const births: string[] = [];
  const daemon = await bootstrap({
    dataDir,
    ...(logs === true ? { logRoot: join(dataDir, "logs") } : {}),
    controlPort: 0,
    dataPort: 0,
    secretStore: keychainInMemory(),
    agentCatalog: SCRIPTED_CATALOG,
    // the scripted agent alone: no built-in agent's readers run on this machine
    agentProviders: () => [(provider ?? countingAgent)(births)],
    // no gateway; a typed run's record is proven against the row's process table, when it hands one
    agentGateway: {
      enabled: false,
      ...(processTable !== undefined ? { processTable } : {}),
      ...(kill !== undefined ? { kill } : {}),
    },
    // a pending run's idle poll never fires inside a row (the door is the subject), unless the row drives it
    agentResumeWhenIdle: resumeWhenIdle ?? { afterMs: 600_000, pollMs: 600_000 },
  });
  cleanup.push(() => daemon.stop());
  const grant = daemon.tokens.mint(["agent.spawn", "agent.observe"], "agent-age");
  const ws = new WebSocket(`ws://127.0.0.1:${daemon.controlPort}`);
  cleanup.push(() => ws.close());
  await new Promise<void>((resolve, reject) => {
    ws.once("open", () => resolve());
    ws.once("error", reject);
  });
  const rpc = new WsRpc(ws);
  await helloAs(rpc, grant.token);
  return { dataDir, mock, daemon, rpc, records, births };
}

/** What a door answered, in the EL9 fixture's terms. */
function answerOf(err: { data?: { kind?: string; retryable?: boolean; details?: unknown } }) {
  return { kind: err.data?.kind, retryable: err.data?.retryable, details: err.data?.details };
}

describe("an agent's run over an old inventory (IL-D5 (a); the mock floor)", () => {
  it("a pending run is never replaced over its stale cell: nothing is ended or born, and the refusal is retryable; once the cell is fresh the replacement ends the old PTY first, as before", async () => {
    const run = "run-pending-on-cell-2";
    const { mock, daemon, rpc, records, births } = await agentDaemonOn(
      fixture("observed-state.stale-cell.json"),
      (dataDir) => [runRecord(run, CLAUDE, dataDir)],
    );
    // the first inventory lists its PTY on the agent cell; the record predates
    // the durable identity, so it is held pending
    await until(
      () => daemon.agents.list().sessions.some((row) => row.runtimeRunId === run),
      5_000,
      "held pending",
    );
    const terminate = vi.spyOn(daemon.terminals, "terminate");
    const spawn = vi.spyOn(daemon.terminals, "spawn");

    const refused = await rpc.callErr("agent.resume", { runtimeRunId: run });
    expect(answerOf(refused), "the stale cell it lists the PTY in").toEqual(
      fixture("error-data.terminal-inventory-stale.json"),
    );
    expect(TerminalInventoryStaleDetails.safeParse(refused.data?.details).success).toBe(true);
    expect(terminate, "nothing is ended").not.toHaveBeenCalled();
    expect(spawn, "nothing is born").not.toHaveBeenCalled();
    expect(births).toEqual([]);
    expect(records.read(run)?.reattach?.state, "the record is as the hold left it").toBe("failed");
    expect(records.read(run)?.exited).toBeUndefined();
    expect(daemon.agents.list().sessions.map((row) => row.runtimeRunId)).toEqual([run]);

    mock.pushObserved(freshFloor());
    await until(() => daemon.terminals.staleCells().length === 0, 5_000, "fresh");
    const asked = await rpc.callErr("agent.resume", { runtimeRunId: run });
    expect(terminate, "the old PTY is ended first, as before").toHaveBeenCalledWith(CLAUDE);
    expect(answerOf(asked).details, "the paper cell's socket answers nothing").toMatchObject({
      service: "terminal",
      state: "unreachable",
    });
    expect(spawn, "a PTY that did not end is never replaced").not.toHaveBeenCalled();
    expect(births).toEqual([]);
  });

  it("a run listed in a stale cell is refused retryably, never terminal-alive; listed in a fresh cell it is terminal-alive as before", async () => {
    const run = "run-listed-on-cell-1";
    const { mock, daemon, rpc, births } = await agentDaemonOn(
      fixture("observed-state.stale-cell.json"),
      // a record naming the shell on the interactive cell: the re-attach
      // neither attaches nor holds it, and nothing stamps it — a run its record
      // says is running, whose PTY the inventory lists
      (dataDir) => [runRecord(run, ZSH, dataDir)],
    );
    await until(() => daemon.agents.reattachSettled(), 5_000, "the re-attach ran");
    const spawn = vi.spyOn(daemon.terminals, "spawn");

    const alive = await rpc.callErr("agent.resume", { runtimeRunId: run });
    expect(alive.data?.kind, "cell 1 is fresh: its row is the truth").toBe("PRECONDITION_FAILED");
    expect(alive.data?.details).toMatchObject({ runtimeRunId: run, state: "terminal-alive" });

    mock.pushObserved(floorStale([CELL_1]));
    await until(
      () => daemon.terminals.staleCells().some((cell) => cell.cellInstanceId === 1),
      5_000,
      "cell 1 stale",
    );
    const refused = await rpc.callErr("agent.resume", { runtimeRunId: run });
    expect(answerOf(refused), "a row that may have gone is not the truth").toEqual({
      kind: "UNAVAILABLE",
      retryable: true,
      details: {
        service: "terminal",
        state: "inventory_stale",
        cells: [{ ...CELL_1, since: CELL_2_SINCE }],
      },
    });
    expect(spawn).not.toHaveBeenCalled();
    expect(births).toEqual([]);
  });

  it("a run no inventory lists while a cell is stale: the boot sweep stamps nothing and resume births nothing; the observation that clears it stamps the records, and the resume goes on", async () => {
    const unplaced = "run-unlisted";
    const underPersona = "run-unlisted-under-persona";
    const { mock, daemon, rpc, records, births } = await agentDaemonOn(
      fixture("observed-state.stale-cell.json"),
      (dataDir) => [
        runRecord(unplaced, "pty-not-listed-1", dataDir),
        runRecord(underPersona, "pty-not-listed-2", dataDir, { profileId: "persona-x" }),
      ],
    );
    await new Promise((resolve) => setTimeout(resolve, PAST_THE_BOOT_GRACE_MS));
    expect(records.read(unplaced)?.exited, "past the grace, and not stamped").toBeUndefined();
    expect(records.read(underPersona)?.exited).toBeUndefined();
    expect(daemon.agents.reattachSettled(), "the records are still held").toBe(false);
    const held = daemon.agents.liveUnder(new Set(["persona-x"]));
    expect(held, "and the persona's still counts as running").toBe(1);
    const spawn = vi.spyOn(daemon.terminals, "spawn");

    const refused = await rpc.callErr("agent.resume", { runtimeRunId: unplaced });
    expect(answerOf(refused), "every stale cell, where its PTY may run").toEqual(
      fixture("error-data.terminal-inventory-stale.json"),
    );
    expect(spawn, "no successor beside a conversation that may run").not.toHaveBeenCalled();
    expect(births).toEqual([]);

    mock.pushObserved(freshFloor());
    await until(
      () =>
        records.read(unplaced)?.exited !== undefined &&
        records.read(underPersona)?.exited !== undefined,
      5_000,
      "stamped on the clearing observation",
    );
    expect(records.read(unplaced)?.exited?.reason).toBe("unknown");
    expect(daemon.agents.reattachSettled()).toBe(true);
    expect(daemon.agents.liveUnder(new Set(["persona-x"]))).toBe(0);

    const asked = await rpc.callErr("agent.resume", { runtimeRunId: unplaced });
    expect(births, "the stamped run resumes into a new birth, as before").toEqual([
      `native-${unplaced}`,
    ]);
    expect(spawn).toHaveBeenCalledTimes(1);
    // the birth reached the floor, whose paper cell answers nothing: refused in
    // the floor's own words, which are no longer the inventory's age
    expect(asked.data?.kind).toBe("UNAVAILABLE");
    expect((asked.data?.details as { state?: unknown } | undefined)?.state).not.toBe(
      "inventory_stale",
    );
  });
});

/** The last run's picture of a bare shell (agent-last-run.left.json's terminal
 * row), as the pane of `sessionId`. */
function shellRow(sessionId: string): Record<string, unknown> {
  const board = fixture("agent-last-run.left.json")["board"] as {
    rows: Array<Record<string, unknown>>;
  };
  const shell = board.rows.find((row) => row["kind"] === "terminal") ?? {};
  return {
    ...shell,
    runtimeRunId: sessionId,
    terminal: { ...(shell["terminal"] as Record<string, unknown>), runtimeSessionId: sessionId },
    monitorRow: { ...(shell["monitorRow"] as Record<string, unknown>), id: sessionId },
  };
}

describe("what the last run left, over an old inventory (IL-D5 (a); the mock floor)", () => {
  it("agent.lastRun waits while a cell is stale — a session it has not listed yet is not gone — and once fresh names only what is", async () => {
    const late = "pty-born-before-the-cell-last-reconciled";
    const gone = "pty-that-did-not-survive";
    const { mock, daemon, rpc } = await agentDaemonOn(
      fixture("observed-state.stale-cell.json"),
      () => [],
      { lastBoard: [shellRow(late), shellRow(gone)] },
    );
    await until(() => daemon.agents.reattachSettled(), 5_000, "the re-attach ran");
    // past the picture's settle, so only the inventory's age can hold the answer
    await new Promise((resolve) => setTimeout(resolve, LAST_RUN_SETTLE_MS + 500));

    const waiting = await rpc.callErr("agent.lastRun", {});
    expect(answerOf(waiting), "an old list is an unobserved one").toEqual({
      kind: "UNAVAILABLE",
      retryable: true,
      details: { service: "agent-last-run", state: "starting" },
    });

    // the cell answers again, and its list holds the session born late
    const fresh = freshFloor();
    const rows = fresh["terminals"] as Array<Record<string, unknown>>;
    const agentCellRow = rows.find((row) => row["sessionId"] === CLAUDE);
    mock.pushObserved({
      ...fresh,
      terminals: [...rows, { ...agentCellRow, sessionId: late, pid: 50_001 }],
    });
    await until(() => daemon.terminals.staleCells().length === 0, 5_000, "fresh");
    const read = AgentLastRunResult.parse(await rpc.call("agent.lastRun", {}));
    expect(read.state).toBe("left");
    if (read.state === "left")
      expect(read.gone, "the late session lives; only the one that did not is left").toEqual([
        { id: gone, kind: "terminal", sessionId: gone },
      ]);
  });
});

// Item 59 — a run's exit after a termination fieldd asked for. ghosttea's
// terminate path "removes the entry at once and reports `exited` when the
// session concludes" (its service.rs), so the floor's inventory can drop a
// terminated PTY a whole ladder before its `session-exited`: an interactive sh
// ignores SIGTERM and concludes at the ladder's SIGKILL, some 4 s in. The
// runtime's backstop waits that out for a termination fieldd asked for
// (`TerminalService.terminationAskedAt`, whose own rows are terminal-service's)
// and keeps its ordinary grace for a PTY that left on its own. These rows hold
// the PENDING arm on the mock floor (a run re-attached at boot that its adapter
// cannot attach is held pending); agent-gateway's row 3 holds the managed arm on
// the real floor. The mock floor has no cell to take a real terminate, so the
// ask is the terminal service's answer (spied), and the exit is the floor's
// own event handed to the runtime as daemon.ts wires it. Real time: the daemon's
// sockets ride the same clock, and each gap below is generous against the
// constants (EXIT_GRACE_MS 1.5 s, ASKED_EXIT_GRACE_MS 6.5 s), never equal.
// The held run and the floor's words below are item 59's, and item 201's rows
// after them read the same run.
const RUN = "run-terminated";
/** freshFloor() without CLAUDE's row: the floor has stopped listing the PTY */
const withoutClaude = (): Record<string, unknown> => {
  const floor = freshFloor();
  const terminals = (floor["terminals"] as Array<{ sessionId: string }>).filter(
    (row) => row.sessionId !== CLAUDE,
  );
  return { ...floor, generation: Number(floor["generation"]) + 1, terminals };
};
/** the run re-attached at boot over a fresh floor that lists its PTY, held pending */
const heldRun = async () => {
  const box = await agentDaemonOn(freshFloor(), (dataDir) => [runRecord(RUN, CLAUDE, dataDir)]);
  await until(
    () => box.records.read(RUN)?.reattach !== undefined,
    10_000,
    "the run held pending at boot",
  );
  expect(box.records.read(RUN)?.exited, "held, not stamped").toBeUndefined();
  return box;
};
/** the floor's own `session-exited` for the PTY, as a terminate fieldd asked for ends it */
const exited = (): SessionExitedEvent => ({
  requestId: 0,
  type: "session-exited",
  sessionId: CLAUDE,
  exitCode: null,
  exitSignal: "SIGKILL",
  requestedTermination: "application",
  exitOutcome: "application-terminated",
});

describe("item 59 — a run's exit after a termination fieldd asked for (the mock floor)", () => {
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  it("asked: the floor drops the PTY first and its exit comes 3 s later — the record carries the terminal's word", async () => {
    const { mock, daemon, records } = await heldRun();
    const askedAt = Date.now();
    vi.spyOn(daemon.terminals, "terminationAskedAt").mockImplementation((id) =>
      id === CLAUDE ? askedAt : undefined,
    );
    mock.pushObserved(withoutClaude());
    // twice the ordinary grace: the old backstop would have stamped "unknown" by now
    await sleep(3_000);
    expect(
      records.read(RUN)?.exited,
      "nothing stamped while the asked exit is owed",
    ).toBeUndefined();
    const exitAt = Date.now();
    await daemon.agents.handleTerminalExit(exited());
    await until(() => records.read(RUN)?.exited !== undefined, 5_000, "the exit stamping the run");
    // the measured gaps, against EXIT_GRACE_MS 1.5 s and ASKED_EXIT_GRACE_MS 6.5 s
    console.log(
      `ITEM59_GAP ${JSON.stringify({ row: "asked", askToExitMs: exitAt - askedAt, askToStampMs: Date.now() - askedAt })}`,
    );
    expect(records.read(RUN)?.exited?.reason).toBe("application-terminated");
    // and the backstop's later turn changes nothing
    await sleep(4_500);
    expect(records.read(RUN)?.exited?.reason).toBe("application-terminated");
  }, 30_000);

  it("unasked: a PTY that left on its own is closed unknown after the ordinary grace, as before, and a late exit changes nothing", async () => {
    const { mock, daemon, records } = await heldRun();
    const droppedAt = Date.now();
    mock.pushObserved(withoutClaude());
    await until(
      () => records.read(RUN)?.exited !== undefined,
      10_000,
      "the backstop stamping the run",
    );
    console.log(
      `ITEM59_GAP ${JSON.stringify({ row: "unasked", dropToStampMs: Date.now() - droppedAt })}`,
    );
    expect(Date.now() - droppedAt, "never before the ordinary grace").toBeGreaterThanOrEqual(1_400);
    expect(Date.now() - droppedAt, "and not held for an ask nobody made").toBeLessThan(6_000);
    expect(records.read(RUN)?.exited?.reason).toBe("unknown");
    await daemon.agents.handleTerminalExit(exited());
    expect(records.read(RUN)?.exited?.reason).toBe("unknown");
  }, 30_000);

  it("asked, and the exit never comes: closed unknown only past the asked bound, counted from the ask", async () => {
    const { mock, daemon, records } = await heldRun();
    const askedAt = Date.now();
    vi.spyOn(daemon.terminals, "terminationAskedAt").mockImplementation((id) =>
      id === CLAUDE ? askedAt : undefined,
    );
    mock.pushObserved(withoutClaude());
    await sleep(4_500);
    expect(records.read(RUN)?.exited, "still owed well past the ordinary grace").toBeUndefined();
    await until(
      () => records.read(RUN)?.exited !== undefined,
      15_000,
      "the asked bound stamping the run",
    );
    console.log(
      `ITEM59_GAP ${JSON.stringify({ row: "asked-no-exit", askToStampMs: Date.now() - askedAt })}`,
    );
    expect(Date.now() - askedAt, "never before the asked bound").toBeGreaterThanOrEqual(6_000);
    expect(records.read(RUN)?.exited?.reason).toBe("unknown");
  }, 30_000);

  // Item 201 (RV #43, vf-runtime-3) — the replacement a resume of a held run is: the old PTY has EXITED, by the
  // floor's own `session-exited`, before its successor is born. Its leaving the inventory is not that word: the floor
  // drops a row whose termination fieldd asked for at once, and reports the exit when the session concludes, a ladder
  // later (the rows above). Past the asked bound the replacement refuses retryably, and an exit it heard while it held
  // the row closes the row with the floor's outcome. The terminate is the floor's answer (spied), as above.
  it("a replacement waits for the floor's exit, not the inventory's absence: nothing is born while the asked exit is owed, and the birth follows the exit", async () => {
    const { mock, daemon, rpc, births } = await heldRun();
    const askedAt = Date.now();
    vi.spyOn(daemon.terminals, "terminationAskedAt").mockImplementation((id) =>
      id === CLAUDE ? askedAt : undefined,
    );
    // the terminate the floor takes: the PTY leaves the inventory at once, and its exit is owed
    vi.spyOn(daemon.terminals, "terminate").mockImplementation(async () => {
      mock.pushObserved(withoutClaude());
      return { terminated: true };
    });
    const spawnedAt: number[] = [];
    const spawn = daemon.terminals.spawn.bind(daemon.terminals);
    vi.spyOn(daemon.terminals, "spawn").mockImplementation((spec) => {
      spawnedAt.push(Date.now());
      return spawn(spec);
    });
    const asked = rpc.callErr("agent.resume", { runtimeRunId: RUN });
    await until(
      () => daemon.terminals.get(CLAUDE) === undefined,
      5_000,
      "the PTY left the inventory",
    );
    // the old process's ladder, while its exit is owed: an idle TUI outlives the first ^C until SIGTERM at 2 s
    await sleep(1_500);
    expect(births, "nothing born while the asked exit is owed").toEqual([]);
    const exitAt = Date.now();
    await daemon.agents.handleTerminalExit(exited());
    await asked;
    expect(births, "the birth follows the floor's exit").toEqual([`native-${RUN}`]);
    expect(spawnedAt[0], "the successor asked for after it").toBeGreaterThanOrEqual(exitAt);
  }, 30_000);

  it("a replacement whose asked exit never comes refuses retryably at the asked bound and births nothing; the backstop closes the row unknown, with no inventory after the drop", async () => {
    const { mock, daemon, rpc, records, births } = await heldRun();
    const askedAt = Date.now();
    vi.spyOn(daemon.terminals, "terminationAskedAt").mockImplementation((id) =>
      id === CLAUDE ? askedAt : undefined,
    );
    vi.spyOn(daemon.terminals, "terminate").mockImplementation(async () => {
      mock.pushObserved(withoutClaude());
      return { terminated: true };
    });
    const spawn = vi.spyOn(daemon.terminals, "spawn");
    const refused = await rpc.callErr("agent.resume", { runtimeRunId: RUN });
    const refusedAfterMs = Date.now() - askedAt;
    expect(births, "nothing born without the floor's word").toEqual([]);
    expect(spawn).not.toHaveBeenCalled();
    expect(answerOf(refused), "the replacement's own refusal, at the asked bound").toEqual({
      kind: "PRECONDITION_FAILED",
      retryable: true,
      details: {
        runtimeRunId: RUN,
        sessionId: CLAUDE,
        state: "terminal-alive",
        graceMs: ASKED_EXIT_GRACE_MS,
      },
    });
    // as item 59's row reads its bound: a timer's ms rounding never decides it
    expect(refusedAfterMs, "at the asked bound").toBeGreaterThanOrEqual(ASKED_EXIT_GRACE_MS - 500);
    // the refusal judges the backstop again (the replacement had held it off), and no inventory comes to arm it
    await until(
      () => records.read(RUN)?.exited?.reason === "unknown",
      5_000,
      "the backstop closing the row after the refusal",
    );
    expect(births).toEqual([]);
  }, 30_000);

  it("an exit heard during a replacement that is then refused closes the row with the floor's own outcome, and nothing is born", async () => {
    const { daemon, rpc, records, births } = await heldRun();
    // the floor's exit comes in the terminate's own read, and its connection dies before the answer
    vi.spyOn(daemon.terminals, "terminate").mockImplementation(async () => {
      await daemon.agents.handleTerminalExit(exited());
      throw new RpcCallError("UNAVAILABLE", "the terminal floor died mid-terminate", true, {
        service: "terminal",
        state: "unreachable",
      });
    });
    const refused = await rpc.callErr("agent.resume", { runtimeRunId: RUN });
    expect(refused.data?.kind).toBe("UNAVAILABLE");
    expect(records.read(RUN)?.exited?.reason, "the floor's word").toBe("application-terminated");
    expect(births).toEqual([]);
  }, 30_000);
});

// Item 201 (RV #17, gap2-6) — a held run's end reaches the run-ended listeners (`onRunEnded`) as a managed run's
// does. daemon.ts hangs the crews, the waker, the needs and the input queues there, and a pending run that ended
// told none of them: its kept words, held sends, crew member and watch stood until the next restart's settle
// reconcile. A held run ends through `closePending` (the floor's exit, the inventory's backstop, a typed run's
// watch, a withdrawal, a supersession) or through its replacement, at the point of no return. Each end is heard
// once, and a replacement's before its successor is born. The listener writes into the scripted agent's births, so
// one list orders the two.
describe("gap2-6 — a held run's end reaches its listeners (item 201; the mock floor)", () => {
  it("the floor's exit: the run is stamped, and its end is heard once", async () => {
    const { daemon, records, births: events } = await heldRun();
    daemon.agents.onRunEnded((id) => events.push(`ended:${id}`));
    await daemon.agents.handleTerminalExit(exited());
    expect(records.read(RUN)?.exited?.reason).toBe("application-terminated");
    expect(events, "heard once, and nothing born").toEqual([`ended:${RUN}`]);
  });

  it("its replacement: a person's resume ends the held run once, heard before its successor is born", async () => {
    const { mock, daemon, rpc, records, births: events } = await heldRun();
    daemon.agents.onRunEnded((id) => events.push(`ended:${id}`));
    // the terminate the floor would take: the ask stands from its call (item 59), and the PTY leaves the inventory
    let askedAt: number | undefined;
    vi.spyOn(daemon.terminals, "terminationAskedAt").mockImplementation((id) =>
      id === CLAUDE ? askedAt : undefined,
    );
    vi.spyOn(daemon.terminals, "terminate").mockImplementation(async () => {
      askedAt = Date.now();
      mock.pushObserved(withoutClaude());
      return { terminated: true };
    });
    const asked = rpc.callErr("agent.resume", { runtimeRunId: RUN });
    await until(
      () => daemon.terminals.get(CLAUDE) === undefined,
      5_000,
      "the PTY left the inventory",
    );
    // and the floor's exit for it, which the replacement holds: it closes nothing on its own
    await daemon.agents.handleTerminalExit(exited());
    await asked;
    expect(
      records.read(RUN)?.exited?.reason,
      "past the point of no return: the paper cell refused the successor's birth",
    ).toBe("replace-failed");
    expect(events, "the end, once, then the successor's birth").toEqual([
      `ended:${RUN}`,
      `native-${RUN}`,
    ]);
  }, 30_000);

  it("the inventory's backstop: a PTY that left on its own ends the run once, and the floor's late exit tells no one again", async () => {
    const { mock, daemon, records, births: events } = await heldRun();
    daemon.agents.onRunEnded((id) => events.push(`ended:${id}`));
    mock.pushObserved(withoutClaude());
    await until(
      () => records.read(RUN)?.exited !== undefined,
      10_000,
      "the backstop stamping the run",
    );
    expect(records.read(RUN)?.exited?.reason).toBe("unknown");
    expect(events, "heard once, at the backstop").toEqual([`ended:${RUN}`]);
    await daemon.agents.handleTerminalExit(exited());
    await daemon.agents.handleTerminalExit(exited());
    expect(records.read(RUN)?.exited?.reason, "the late exit changes nothing").toBe("unknown");
    expect(events, "and nobody hears it").toEqual([`ended:${RUN}`]);
  }, 30_000);
});

// Item 97 — a kept pane whose process ended stays listed (MF-1g), so its leaving the inventory is not how its end is
// told: the floor lists it `exited` (the contracts' husk fixture, ObservedTerminal.exited). The mock floor has no cell,
// so no `session-exited` exists here at all: the row is the only word. A run's record held pending (it predates the
// durable identity) is stamped from it, after the grace the floor's own exit would get to carry the outcome first.
describe("a husk the floor lists exited (item 97; the mock floor)", () => {
  /** observed-state.exited-husk.json's kept pane, on the agent cell */
  const HUSK = "5e6f7a8b-9c0d-4e1f-a2b3-c4d5e6f7a8b9";
  /** the husk fixture as its floor said it before the process ended: no row says `exited` */
  const beforeTheExit = () => {
    const husk = fixture("observed-state.exited-husk.json");
    const rows = husk["terminals"] as Array<Record<string, unknown>>;
    return { ...husk, terminals: rows.map(({ exited: _exited, ...row }) => row) };
  };
  /** the husk fixture once a terminate has removed the kept pane: the floor drops a husk's entry at once (ghosttea's
   * `Command::Terminate`), and the exit it told when the process ended is not told again */
  const withoutHusk = (): Record<string, unknown> => {
    const husk = fixture("observed-state.exited-husk.json");
    const rows = husk["terminals"] as Array<{ sessionId: string }>;
    return {
      ...husk,
      generation: Number(husk["generation"]) + 1,
      terminals: rows.filter((row) => row.sessionId !== HUSK),
    };
  };
  /** The grace, and the 5 s every row here gives an observation to land. */
  const STAMPED_WITHIN_MS = EXIT_GRACE_MS + 5_000;

  it("a pending run whose PTY is listed exited is stamped exited after the grace, with no exit event, and its row stays over the kept pane", async () => {
    const run = "run-pending-husk";
    const { mock, daemon, records } = await agentDaemonOn(beforeTheExit(), (dataDir) => [
      runRecord(run, HUSK, dataDir),
    ]);
    await until(
      () => daemon.agents.list().sessions.some((row) => row.runtimeRunId === run),
      5_000,
      "held pending",
    );
    expect(
      records.read(run)?.reattach?.state,
      "held: its record predates the durable identity",
    ).toBe("failed");
    expect(records.read(run)?.exited).toBeUndefined();

    mock.pushObserved(fixture("observed-state.exited-husk.json"));
    await until(() => daemon.terminals.get(HUSK)?.exited === true, 5_000, "the husk's row heard");
    await until(
      () => records.read(run)?.exited !== undefined,
      STAMPED_WITHIN_MS,
      "stamped exited from the husk's row",
    );
    expect(records.read(run)?.exited).toMatchObject({
      exitCode: null,
      signal: null,
      reason: "unknown",
    });
    // MF-1f — the pane is kept, so the row stays over it, exited (`closePending`'s hold)
    const row = daemon.agents.list().sessions.find((r) => r.runtimeRunId === run);
    expect(row?.continuation?.exited).toBe(true);
  });

  // Item 201 (RV #43, vf-runtime-3) — a replacement waits for the floor's word that the PTY it ended has exited, and
  // a husk's row is that word, said before the replacement asked: the floor told the exit when the process ended,
  // and a terminate of the kept pane does not tell it again. A guard: green on the inventory's absence before item
  // 201 (the terminate removes the pane), and on the husk's row after it.
  it("a person's resume of a pending run whose PTY is listed exited replaces it at once: the floor's row is its word that the process ended, and no exit is waited for", async () => {
    const run = "run-pending-husk-resumed";
    const { mock, daemon, rpc, records, births } = await agentDaemonOn(
      beforeTheExit(),
      (dataDir) => [runRecord(run, HUSK, dataDir)],
    );
    await until(
      () => daemon.agents.list().sessions.some((row) => row.runtimeRunId === run),
      5_000,
      "held pending",
    );
    // the terminate the floor takes on a kept pane: the ask stands from its call (item 59), the pane leaves the
    // inventory at once, and the answer is Ok
    let askedAt: number | undefined;
    vi.spyOn(daemon.terminals, "terminationAskedAt").mockImplementation((id) =>
      id === HUSK ? askedAt : undefined,
    );
    vi.spyOn(daemon.terminals, "terminate").mockImplementation(async () => {
      askedAt = Date.now();
      mock.pushObserved(withoutHusk());
      return { terminated: true };
    });
    mock.pushObserved(fixture("observed-state.exited-husk.json"));
    await until(() => daemon.terminals.get(HUSK)?.exited === true, 5_000, "the husk's row heard");
    // asked within the husk's grace (EXIT_GRACE_MS), before the backstop it arms could close the row
    const asked = await rpc.callErr("agent.resume", { runtimeRunId: run });
    expect(
      (asked.data?.details as { state?: unknown } | undefined)?.state,
      "never refused as alive: the husk's process has ended",
    ).not.toBe("terminal-alive");
    expect(births, "the successor is born, with no wait for an exit already told").toEqual([
      `native-${run}`,
    ]);
    expect(
      records.read(run)?.exited?.reason,
      "past the point of no return: the paper cell refused the successor's birth",
    ).toBe("replace-failed");
  }, 30_000);

  it("a restart across the exit: a record whose pane the FIRST inventory lists exited is stamped after the boot's grace, never held as running", async () => {
    // fieldd was down while the agent ended; the floor kept its pane, listed `exited`, and has no exit event to give
    const run = "run-ended-while-fieldd-was-down";
    const { daemon, records } = await agentDaemonOn(
      fixture("observed-state.exited-husk.json"),
      (dataDir) => [runRecord(run, HUSK, dataDir)],
    );
    await until(
      () => records.read(run)?.exited !== undefined,
      STAMPED_WITHIN_MS,
      "stamped by the boot sweep",
    );
    expect(records.read(run)?.exited).toMatchObject({
      exitCode: null,
      signal: null,
      reason: "unknown",
    });
    expect(records.read(run)?.reattach, "never held: no attach was tried").toBeUndefined();
    await until(() => daemon.agents.reattachSettled(), 5_000, "the re-attach settled");
    // MF-1f — on THIS boot, the row is back over the kept pane, exited (never a blank until the next)
    const row = daemon.agents.list().sessions.find((r) => r.runtimeRunId === run);
    expect(row?.continuation?.exited).toBe(true);
  });
});

// Item 201 (RV #49, vf-runtime-8) — a record whose PTY the first inventory lacked waits the boot's grace, then is
// stamped as a PTY that did not survive (AR-4b). The re-attach holds such records one at a time, and between two of
// them it awaits a listed record's attach (a claim, the audit, puppeteer's attach, a typed run's read of the process
// table), so one batch's records are held at different moments, each with its own deadline. field-native publishes
// only on a change: on a quiet floor no inventory comes to sweep a record the boot's own timer does not, and one left
// unswept keeps the re-attach unsettled, its persona counted as running and a husk without its exited row. The await
// here is a typed run's proof, slowed by the row's process table, which then says its process is gone.
describe("the boot's grace, per record (item 201, vf-runtime-8; the mock floor)", () => {
  /** B is held this long after A: past the moment A's grace began, and well before A's sweep fires (EXIT_GRACE_MS
   * after A, and 100 ms more before item 201), some 700 ms from either edge. */
  const SLOW_PROOF_MS = (EXIT_GRACE_MS + 100) / 2;
  /** The grace, and the 5 s every row here gives an observation to land. */
  const STAMPED_WITHIN_MS = EXIT_GRACE_MS + 5_000;

  it("two records no inventory lists, held either side of a slow typed proof, are each stamped at their own grace, with no inventory after the first", async () => {
    const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
    const { daemon, records } = await agentDaemonOn(
      freshFloor(),
      // newest first (`SessionRecordStore.list`): A, the typed run on the listed shell, then B
      (dataDir) => [
        runRecord("run-a", "pty-not-listed-a", dataDir, { updatedAt: ago(1_000) }),
        runRecord("run-t", ZSH, dataDir, {
          spawnedBy: "user-shell",
          process: { pid: 999_999, startedAt: ago(60_000) },
          updatedAt: ago(2_000),
        }),
        runRecord("run-b", "pty-not-listed-b", dataDir, {
          profileId: "persona-b",
          updatedAt: ago(3_000),
        }),
      ],
      {
        // the typed run's proof reads the table late and finds its process gone (read, so not retried)
        processTable: async () => {
          await new Promise((resolve) => setTimeout(resolve, SLOW_PROOF_MS));
          return new Map();
        },
      },
    );
    await until(
      () => records.read("run-a")?.exited !== undefined,
      STAMPED_WITHIN_MS,
      "A stamped by its sweep",
    );
    expect(
      records.read("run-t")?.exited?.reason,
      "the typed run's slow proof ran, so B was held after it",
    ).toBe("unknown");
    // no inventory is pushed: B's own grace is the only thing that can end its wait
    await until(
      () => records.read("run-b")?.exited !== undefined,
      STAMPED_WITHIN_MS,
      "B stamped by its own grace",
    );
    expect(records.read("run-b")?.exited?.reason).toBe("unknown");
    expect(daemon.agents.reattachSettled(), "no record is held past its grace").toBe(true);
    expect(
      daemon.agents.liveUnder(new Set(["persona-b"])),
      "and no phantom counts under B's persona",
    ).toBe(0);
  });
});

// Item 201 (RV #48, vf-runtime-5) — the boot's re-attach reads the records the last fieldd left (AR-4). One that could
// not list them (here a same-uid file where their folder is, B177's shape in agent-session.test.ts) says so in
// fieldd's log and goes on with none (DESIGN.md §9, item 177), and it has not run: a run the fold lacks may still be
// a live PTY no map holds. So nothing is settled on records it could not read: the settle joiners (needs, inputs,
// crews) and the last run's picture wait, fieldd's own stop census is unread, and a sign-out counts every un-exited
// record under its sign-in as running. The signing key sits beside the folder (`LAYOUT.AGENT_SESSIONS_KEY_FILE`), so
// the records verify once the folder is back. The boot feeds the re-attach its first inventory before `bootstrap`
// answers, and the list refuses before the re-attach's first await, so its state is read right after the boot.
describe("records the re-attach could not read (item 201, vf-runtime-5; the mock floor)", () => {
  /** the sessions' folder moved aside, and a same-uid file where it was: every list refuses (item 177) */
  const unreadable = (dataDir: string): void => {
    const sessions = join(dataDir, ...LAYOUT.AGENT_SESSIONS_DIR);
    renameSync(sessions, `${sessions}.away`);
    writeFileSync(sessions, "not a folder", { mode: 0o600 });
  };
  /** the file gone and the folder back where it was, its records as the last fieldd left them */
  const readableAgain = (dataDir: string): void => {
    const sessions = join(dataDir, ...LAYOUT.AGENT_SESSIONS_DIR);
    rmSync(sessions, { force: true });
    renameSync(`${sessions}.away`, sessions);
  };

  it("a re-attach that could not list the records settles nothing: fieldd's stop census is unread, and once they read again, before any re-attach has, a sign-out counts their run as running", async () => {
    const run = "run-unread-under-persona";
    const { daemon, dataDir } = await agentDaemonOn(
      freshFloor(),
      // a run under a sign-in whose PTY this floor does not list: one a re-attach that read it would hold
      (dir) => [runRecord(run, "pty-not-listed-unread", dir, { profileId: "persona-u" })],
      { beforeBoot: unreadable },
    );
    await until(() => daemon.terminals.observation() !== undefined, 5_000, "the first inventory");
    expect(daemon.agents.reattachSettled(), "nothing is settled on unread records").toBe(false);
    expect(daemon.agents.plainStopCensus(), "fieldd's own stop cannot say what it ends").toEqual({
      settled: false,
    });

    // the folder answers again, and no inventory has come since
    readableAgain(dataDir);
    expect(
      daemon.agents.liveUnder(new Set(["persona-u"])),
      "a record no re-attach has read may be a live PTY: its run counts as running",
    ).toBe(1);
  });

  // At the lean of rv-s9-records (B, which James ruled 11-06): the re-attach asks the records again at the floor's
  // next inventory, its own next ask (DESIGN.md §9: the records are read again at each ask). No timer reads them, so a
  // quiet floor waits, unsettled.
  it("the floor's next inventory asks the records again: no timer reads them, and once read the run the last fieldd left is held and the re-attach settles", async () => {
    const run = "run-left-by-the-last-fieldd";
    const { mock, daemon, dataDir } = await agentDaemonOn(
      freshFloor(),
      // its PTY listed on the agent cell, the record from before the durable identity: a re-attach holds it pending
      (dir) => [runRecord(run, CLAUDE, dir)],
      { beforeBoot: unreadable },
    );
    await until(() => daemon.terminals.observation() !== undefined, 5_000, "the first inventory");
    expect(daemon.agents.reattachSettled(), "nothing is settled on unread records").toBe(false);

    readableAgain(dataDir);
    expect(
      daemon.agents.reattachSettled(),
      "no timer reads them again: the next ask is the floor's next inventory",
    ).toBe(false);
    expect(daemon.agents.list().sessions.some((row) => row.runtimeRunId === run)).toBe(false);

    const floor = freshFloor();
    mock.pushObserved({ ...floor, generation: Number(floor["generation"]) + 1 });
    await until(
      () => daemon.agents.list().sessions.some((row) => row.runtimeRunId === run),
      5_000,
      "the run held by the re-attach's next ask",
    );
    await until(() => daemon.agents.reattachSettled(), 5_000, "the re-attach settled");
    expect(daemon.agents.plainStopCensus(), "a held run is no run its stop ends").toEqual({
      settled: true,
      runs: [],
      births: 0,
    });
  });
});

// Q17's leg (2026-11-10). EVERY PID AND THE KILL ARE FAKED; NO PROCESS IS SIGNALLED.
// A Stop reaches a run this boot holds PENDING (`endRun`) by its provenance, as `endLive` ends a
// managed one: a run in its own PTY by that PTY, a run TYPED in the person's shell (AR-7) by its
// process (`endTypedRun`, on the proof its record carries), and never by its terminal, which is the
// person's shell. Before it, `endRun` read `managed` alone, and a held run's Stop ended nothing.
//
// What is faked, and why each is safe:
//  · the floor is the mock (no cell behind it), and its terminate is spied, as the rows above do;
//  · the process table is the row's (`processTable`), and the kill is a recorder (`kill`, Q17's
//    seam): `process.kill` with a signal is never reached;
//  · the typed run's pid is this worker's OWN. AR-7c's hold asks the system whether it lives
//    (`processIsGone`, signal 0, which sends nothing) and closes at once a run whose pid is
//    gone, so the pid must answer alive; and a seam that leaked could reach no process but this
//    worker;
//  · the shell's pid is the fixtures' (51207), a number only the row's table holds: B1 refuses it
//    and the walk never descends to it, and nothing is sent to any pid.
// The run's own exit (the pid watch, AR-7c) is not read here: this worker's pid never leaves. Its
// first real read is agent-gateway's floor rows, on V.
//
// THE NET, a guard beside the recorder, never the assertion of what fieldd does: the rows' safety
// rests on daemon.ts's one line threading `agentGateway.kill` → `typedKill`. Were it ever lost, the
// default `process.kill` would signal this worker. So here `process.kill` passes signal 0 (the pid
// watch's existence probe) through to the system and THROWS for any other signal, and each row
// ends by reading that no other signal was ever asked of it. The net is restored in this
// describe's own afterEach, which runs before the file's afterEach stops the daemon (vitest 3.2.7
// runs after-hooks in stack order), so it does not cover the teardown. The recorder does, since
// the daemon keeps its seam until it stops. And the teardown cannot reach `endTypedRun`, by read:
// its one caller is `endLive`, whose callers are `endRun` (talk's `end`, and FlowRuns, unbound at
// this tree) and a Stop's escalation, which never takes a typed run.
describe("Q17's leg — a Stop ends a run this boot holds pending, by its provenance", () => {
  const TYPED = "run-typed-held";
  const SHELL_STARTED = "2026-11-10T09:00:00.000Z";
  const AGENT_STARTED = "2026-11-10T09:05:00.000Z";
  const realKill = process.kill.bind(process);
  let net: MockInstance<typeof process.kill> | undefined;
  beforeEach(() => {
    net = vi.spyOn(process, "kill").mockImplementation((pid, signal) => {
      if (signal === 0) return realKill(pid, 0);
      throw new Error("Q17: a real signal was about to be sent");
    });
  });
  afterEach(() => {
    net?.mockRestore();
    net = undefined;
  });
  /** every signal but 0 asked of `process.kill` while the row ran (the net threw for each) */
  const realSignals = () => (net?.mock.calls ?? []).filter(([, signal]) => signal !== 0);
  /** the typed run's pid: this worker's own (the head says why) */
  const AGENT = process.pid;
  /** the person's shell: the fixtures' ZSH row, as the floor lists it */
  const SHELL = (freshFloor()["terminals"] as Array<{ sessionId: string; pid: number }>).find(
    (row) => row.sessionId === ZSH,
  )?.pid as number;

  /** What this row's fieldd said of a typed run's end, in order: [severity, end]. */
  const typedEnds = (dataDir: string, runtimeRunId: string): Array<[string, unknown]> => {
    const file = join(dataDir, "logs", "system", "fieldd.ndjson");
    if (!existsSync(file)) return [];
    return readFileSync(file, "utf8")
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map(
        (line) =>
          JSON.parse(line) as { event: string; severity: string; attrs?: Record<string, unknown> },
      )
      .filter(
        (line) =>
          line.event === "fieldd.agents.typed_run_end" &&
          line.attrs?.["runtimeRunId"] === runtimeRunId,
      )
      .map((line) => [line.severity, line.attrs?.["end"]]);
  };

  /** A typed run the last fieldd adopted in the person's shell, held pending by this boot: its
   * record predates the durable identity, so no attach is asked, and its proof is the row's table
   * (its process under the shell, started when the record says). `obeys`: the recorder takes the
   * process out of the table at its SIGTERM, as an agent that ends leaves the grace's second
   * read. */
  async function heldTyped(obeys = false) {
    const signals: Array<[number, NodeJS.Signals]> = [];
    const table = {
      readable: true,
      rows: new Map<number, { pid: number; parentPid: number; startedAt: string | undefined }>([
        [SHELL, { pid: SHELL, parentPid: 1, startedAt: SHELL_STARTED }],
        [AGENT, { pid: AGENT, parentPid: SHELL, startedAt: AGENT_STARTED }],
      ]),
    };
    const kill = (pid: number, signal: NodeJS.Signals): void => {
      signals.push([pid, signal]);
      if (obeys && pid === AGENT && signal === "SIGTERM") table.rows.delete(AGENT);
    };
    const box = await agentDaemonOn(
      freshFloor(),
      (dataDir) => [
        runRecord(TYPED, ZSH, dataDir, {
          spawnedBy: "user-shell",
          process: { pid: AGENT, startedAt: AGENT_STARTED },
        }),
      ],
      { logs: true, kill, processTable: async () => (table.readable ? table.rows : undefined) },
    );
    await until(
      () => box.daemon.agents.list().sessions.some((row) => row.runtimeRunId === TYPED),
      10_000,
      "the typed run held pending",
    );
    expect(box.records.read(TYPED)?.exited, "held, not stamped").toBeUndefined();
    // the floor's terminate, asked of no cell: a call here is the person's shell
    const terminate = vi
      .spyOn(box.daemon.terminals, "terminate")
      .mockResolvedValue({ terminated: true });
    return { ...box, table, signals, terminate };
  }

  it("a typed run held pending ends by its PROCESS: SIGTERM on the pid its record proves, never its terminal", async () => {
    const box = await heldTyped(true);
    await box.daemon.agents.endRun(TYPED);
    // before Q17's leg `endRun` read `managed` alone, and this Stop ended nothing (received: [])
    expect(box.signals, "its process, by its proof, and no more once it left").toEqual([
      [AGENT, "SIGTERM"],
    ]);
    expect(box.terminate, "never the terminal: it is the person's shell").not.toHaveBeenCalled();
    await until(() => typedEnds(box.dataDir, TYPED).length === 1, 5_000, "the end, logged");
    expect(typedEnds(box.dataDir, TYPED)).toEqual([["INFO", "signalled"]]);
    expect(realSignals(), "the net: no real signal was asked").toEqual([]);
  }, 30_000);

  it("an untyped run held pending ends by its own PTY: the floor's terminate on the session its record names", async () => {
    const { daemon, records } = await heldRun();
    const terminate = vi
      .spyOn(daemon.terminals, "terminate")
      .mockResolvedValue({ terminated: true });
    await daemon.agents.endRun(RUN);
    // before Q17's leg: no call (Number of calls: 0)
    expect(terminate, "its own PTY, on the agent cell").toHaveBeenCalledWith(CLAUDE);
    expect(terminate).toHaveBeenCalledTimes(1);
    // and the run closes as that PTY's exit, as any held run's does
    await daemon.agents.handleTerminalExit(exited());
    expect(records.read(RUN)?.exited?.reason).toBe("application-terminated");
    expect(realSignals(), "the net: no real signal was asked").toEqual([]);
  }, 30_000);

  it("a typed run held pending whose process the table does not prove gets no end, and the log says so at warn", async () => {
    const box = await heldTyped();
    // the pid handed on: a later process holds it (`not-it`)
    box.table.rows.set(AGENT, {
      pid: AGENT,
      parentPid: SHELL,
      startedAt: "2026-11-10T10:00:00.000Z",
    });
    await box.daemon.agents.endRun(TYPED);
    // and a table that cannot be read (`unknown`)
    box.table.readable = false;
    await box.daemon.agents.endRun(TYPED);
    expect(box.signals, "nothing signalled").toEqual([]);
    expect(box.terminate, "nothing terminated").not.toHaveBeenCalled();
    // before Q17's leg nothing was said: the until's own timeout is the red
    await until(() => typedEnds(box.dataDir, TYPED).length === 2, 5_000, "the two warns");
    expect(typedEnds(box.dataDir, TYPED)).toEqual([
      ["WARN", "not-it"],
      ["WARN", "unknown"],
    ]);
    expect(box.records.read(TYPED)?.exited, "the run stands").toBeUndefined();
    expect(box.daemon.agents.list().sessions.some((row) => row.runtimeRunId === TYPED)).toBe(true);
    expect(realSignals(), "the net: no real signal was asked").toEqual([]);
  }, 30_000);
});

// Q29 (i) (ruled 2026-11-08; built at the re-cut 2026-11-10) — `replacing(id)`, the runtime's one public
// read of a replacement in flight, read SYNCHRONOUSLY at the end's tell (`onRunEnded`), as FlowRuns reads it: a
// step whose session a replacement took waits for `begun: "resume"`, and mints no false card. True from the
// replacement's entry until the successor has entered or the replacement failed; the end a replacement tells at its
// point of no return reads it TRUE. A replacement refused before that point, and a held run's own end, read FALSE
// at their tells, so the next wake mints the true card. The mock floor's paper cell refuses every successor's
// birth, so the successor's own entry is not read here (the replacement ends `replace-failed`); it is read where
// a cell answers.
describe("Q29 (i) — `replacing(id)`, read at a held run's end (the mock floor)", () => {
  // THE NET, as Q17's rows carry it: no row here signals anything, and none may. `process.kill` passes signal 0
  // through and THROWS for any other signal while a row runs; each row ends by reading that none was asked.
  const realKill = process.kill.bind(process);
  let net: MockInstance<typeof process.kill> | undefined;
  beforeEach(() => {
    net = vi.spyOn(process, "kill").mockImplementation((pid, signal) => {
      if (signal === 0) return realKill(pid, 0);
      throw new Error("Q17: a real signal was about to be sent");
    });
  });
  afterEach(() => {
    net?.mockRestore();
    net = undefined;
  });
  /** every signal but 0 asked of `process.kill` while the row ran (the net threw for each) */
  const realSignals = () => (net?.mock.calls ?? []).filter(([, signal]) => signal !== 0);

  it("a replacement's end, told at its point of no return, reads replacing TRUE, and the span ends with it", async () => {
    const { mock, daemon, rpc, records } = await heldRun();
    const told: Array<[string, boolean]> = [];
    daemon.agents.onRunEnded((id) => told.push([id, daemon.agents.replacing(id)]));
    let askedAt: number | undefined;
    vi.spyOn(daemon.terminals, "terminationAskedAt").mockImplementation((id) =>
      id === CLAUDE ? askedAt : undefined,
    );
    vi.spyOn(daemon.terminals, "terminate").mockImplementation(async () => {
      askedAt = Date.now();
      mock.pushObserved(withoutClaude());
      return { terminated: true };
    });
    expect(daemon.agents.replacing(RUN), "held, no replacement yet").toBe(false);
    const asked = rpc.callErr("agent.resume", { runtimeRunId: RUN });
    await until(
      () => daemon.terminals.get(CLAUDE) === undefined,
      5_000,
      "the PTY left the inventory",
    );
    // in flight: the replacement waits on the floor's exit for the PTY it ended
    expect(daemon.agents.replacing(RUN), "a replacement in flight").toBe(true);
    await daemon.agents.handleTerminalExit(exited());
    await asked;
    expect(records.read(RUN)?.exited?.reason, "the paper cell refused the successor").toBe(
      "replace-failed",
    );
    expect(told, "the end, once, told while the replacement held it").toEqual([[RUN, true]]);
    expect(daemon.agents.replacing(RUN), "failed past its point of no return: the span ended").toBe(
      false,
    );
    expect(realSignals(), "the net: no real signal was asked").toEqual([]);
  }, 30_000);

  it("a replacement refused before its point of no return tells its end with replacing FALSE", async () => {
    const { daemon, rpc, records } = await heldRun();
    const told: Array<[string, boolean]> = [];
    daemon.agents.onRunEnded((id) => told.push([id, daemon.agents.replacing(id)]));
    // the floor's exit comes in the terminate's own read, and its connection dies before the answer
    vi.spyOn(daemon.terminals, "terminate").mockImplementation(async () => {
      await daemon.agents.handleTerminalExit(exited());
      throw new RpcCallError("UNAVAILABLE", "the terminal floor died mid-terminate", true, {
        service: "terminal",
        state: "unreachable",
      });
    });
    const refused = await rpc.callErr("agent.resume", { runtimeRunId: RUN });
    expect(refused.data?.kind).toBe("UNAVAILABLE");
    expect(records.read(RUN)?.exited?.reason, "the floor's word").toBe("application-terminated");
    expect(told, "restored, then closed by the exit it heard: no replacement at the tell").toEqual([
      [RUN, false],
    ]);
    expect(daemon.agents.replacing(RUN)).toBe(false);
    expect(realSignals(), "the net: no real signal was asked").toEqual([]);
  }, 30_000);

  it("a held run's own end (the floor's exit) reads replacing FALSE at its tell", async () => {
    const { daemon, records } = await heldRun();
    const told: Array<[string, boolean]> = [];
    daemon.agents.onRunEnded((id) => told.push([id, daemon.agents.replacing(id)]));
    await daemon.agents.handleTerminalExit(exited());
    expect(records.read(RUN)?.exited?.reason).toBe("application-terminated");
    expect(told).toEqual([[RUN, false]]);
    expect(realSignals(), "the net: no real signal was asked").toEqual([]);
  });
});

// Item 306 (2026-11-10) — a person's Stop of a held run is not undone by the idle poll. Q17's leg ends an untyped
// held run by its own PTY (the floor's terminate), and the run stays held until the floor's exit, a ladder later.
// Before 306 an idle poll in that window could start a replacement: it asks the floor's terminate again, waits for
// the SAME exit, and births a successor, so the Stop is undone. The row drives the poll itself (every 50 ms, never a
// 600 s wait), and the index says the conversation is idle only once the Stop is placed. No pid is touched and no
// process is signalled: the end is the floor's terminate, spied, as every row here, under the same net as Q17's.
describe("item 306 — a Stop of a held run is not undone by the idle poll (the mock floor)", () => {
  const realKill = process.kill.bind(process);
  let net: MockInstance<typeof process.kill> | undefined;
  beforeEach(() => {
    net = vi.spyOn(process, "kill").mockImplementation((pid, signal) => {
      if (signal === 0) return realKill(pid, 0);
      throw new Error("Q17: a real signal was about to be sent");
    });
  });
  afterEach(() => {
    net?.mockRestore();
    net = undefined;
  });
  /** every signal but 0 asked of `process.kill` while the row ran (the net threw for each) */
  const realSignals = () => (net?.mock.calls ?? []).filter(([, signal]) => signal !== 0);

  it("between a held run's terminate and the floor's exit, no replacement starts: the Stop stands", async () => {
    const { daemon, records, births } = await agentDaemonOn(
      freshFloor(),
      (dataDir) => [runRecord(RUN, CLAUDE, dataDir)],
      { resumeWhenIdle: { afterMs: 1, pollMs: 50 } },
    );
    // the index answers every poll; the conversation is idle only once the Stop is placed
    let idle = false;
    const asked = vi
      .spyOn(daemon.index, "sessionByNativeId")
      .mockImplementation(async (nativeSessionId) => ({
        id: "idx-306",
        nativeSessionId,
        activity: idle ? { firstAt: 1, lastAt: 1 } : null,
        streamState: "ready",
      }));
    await until(
      () => records.read(RUN)?.reattach !== undefined,
      10_000,
      "the run held pending at boot",
    );
    // the poll asks at its own cadence before the Stop, and finds the conversation working: no false green
    await until(() => asked.mock.calls.length >= 2, 5_000, "the idle poll asking at its cadence");
    const terminate = vi
      .spyOn(daemon.terminals, "terminate")
      .mockResolvedValue({ terminated: true });
    await daemon.agents.endRun(RUN);
    expect(terminate, "the Stop: its own PTY").toHaveBeenCalledTimes(1);
    // the conversation goes idle while the floor's ladder runs, and the poll asks again and again
    idle = true;
    await new Promise((resolve) => setTimeout(resolve, 600));
    // before 306 the idle poll's replacement asked the floor's terminate again (calls: 2)
    expect(terminate, "no replacement asked the floor again").toHaveBeenCalledTimes(1);
    expect(daemon.agents.replacing(RUN), "and none is in flight").toBe(false);
    // the floor's exit for the Stop's own terminate
    await daemon.agents.handleTerminalExit(exited());
    await until(() => records.read(RUN)?.exited !== undefined, 5_000, "the run closed");
    expect(records.read(RUN)?.exited?.reason, "closed by the Stop's own exit").toBe(
      "application-terminated",
    );
    expect(births, "nothing born: the Stop stands").toEqual([]);
    expect(realSignals(), "the net: no real signal was asked").toEqual([]);
  }, 30_000);
});

// Item 306, its second road (2026-11-10) — G5's attach retry. A held run whose adapter called its attach failure
// transient (`next: "retry"`) is asked again after `ATTACH_RETRY_MS` (1 s, doubled per attempt). That road, too,
// must not act on a run whose Stop is owed: an attach that lands re-attaches the PTY the Stop is ending, and one that
// fails again re-holds the run with the idle poll armed, so the race comes back. These rows stage the durable claim
// (`agents/runs`, puppeteer's registry) so its attach reaches a scripted adapter the row composes. Its first attach
// is refused `retry`; each later one answers as the row says. The retry's 1 s is the product's constant, waited
// (no seam). No pid is touched and no process is signalled, under the same net.
describe("item 306 — a Stop of a held run and G5's attach retry (the mock floor)", () => {
  const realKill = process.kill.bind(process);
  let net: MockInstance<typeof process.kill> | undefined;
  beforeEach(() => {
    net = vi.spyOn(process, "kill").mockImplementation((pid, signal) => {
      if (signal === 0) return realKill(pid, 0);
      throw new Error("Q17: a real signal was about to be sent");
    });
  });
  afterEach(() => {
    net?.mockRestore();
    net = undefined;
  });
  /** every signal but 0 asked of `process.kill` while the row ran (the net threw for each) */
  const realSignals = () => (net?.mock.calls ?? []).filter(([, signal]) => signal !== 0);

  const CREATION = "q306-retry-creation";
  /** A held run whose boot attach was refused `retry`: its claim staged, its adapter the row's. `later` answers
   * every attach after the first. `seams` adds the idle poll a row drives (item 312). */
  async function heldWithRetry(
    later: () => Promise<AgentAdapterBinding>,
    seams: Pick<AgentDaemonSeams, "resumeWhenIdle"> = {},
  ) {
    const attaches: string[] = [];
    const box = await agentDaemonOn(
      freshFloor(),
      (dataDir) => [runRecord(RUN, CLAUDE, dataDir, { creationRequestId: CREATION })],
      {
        ...seams,
        beforeBoot: async (dataDir) => {
          await createFileCreationRequestRegistry({
            directory: join(dataDir, ...LAYOUT.AGENT_RUNS_DIR),
          }).claim({
            creationRequestId: CREATION,
            canonicalFingerprint: "q306-retry",
            proposedRuntimeRunId: RUN,
            operation: "create",
          });
        },
        provider: (births) => ({
          ...countingAgent(births),
          async attachSession(options: AttachProviderSessionOptions): Promise<AgentAdapterBinding> {
            attaches.push(options.runtimeSessionId);
            if (attaches.length === 1) {
              throw new AgentAttachRefusedError("retry", "scripted: retry");
            }
            return later();
          },
        }),
      },
    );
    await until(
      () => box.records.read(RUN)?.reattach?.next === "retry",
      10_000,
      "the boot's attach refused `retry`: the run held, its retry armed",
    );
    const terminate = vi
      .spyOn(box.daemon.terminals, "terminate")
      .mockResolvedValue({ terminated: true });
    return { ...box, attaches, terminate };
  }

  it("a Stop while the retry's attach is in flight is refused retryably, and nothing is ended", async () => {
    let fail: (error: Error) => void = () => undefined;
    const box = await heldWithRetry(
      () =>
        new Promise<AgentAdapterBinding>((_resolve, reject) => {
          fail = reject;
        }),
    );
    await until(() => box.attaches.length === 2, 5_000, "the retry's attach, in flight");
    // the held attach is released before the daemon stops, however the row ends (the stop waits on it)
    cleanup.push(() => fail(new Error("scripted: released at the row's end")));
    // before 306's second road the Stop went ahead: the floor's terminate on the PTY the attach may bind
    const stop = box.daemon.agents.endRun(RUN);
    await expect(stop, "the attach's outcome comes first").rejects.toMatchObject({
      kind: "PRECONDITION_FAILED",
      retryable: true,
      details: { state: "attaching" },
    });
    expect(box.terminate, "nothing ended").not.toHaveBeenCalled();
    // the attach fails for good: the run is held again, as it was, with no Stop standing
    fail(new Error("scripted: the attach did not land"));
    await until(
      () => box.records.read(RUN)?.reattach?.next === undefined,
      5_000,
      "held again after the failed attach",
    );
    expect(box.records.read(RUN)?.exited, "the run stands").toBeUndefined();
    expect(box.terminate, "still nothing ended").not.toHaveBeenCalled();
    expect(realSignals(), "the net: no real signal was asked").toEqual([]);
  }, 30_000);

  it("a Stop placed while the retry is armed: the retry asks no attach while the floor's exit is owed", async () => {
    const box = await heldWithRetry(() =>
      Promise.reject(new Error("scripted: the attach did not land")),
    );
    await box.daemon.agents.endRun(RUN);
    expect(box.terminate, "the Stop: its own PTY").toHaveBeenCalledTimes(1);
    // past the retry's first delay (1 s): before 306's second road it attached again (calls: 2)
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    expect(box.attaches, "the boot's attach alone").toHaveLength(1);
    // the floor's exit for the Stop's own terminate
    await box.daemon.agents.handleTerminalExit(exited());
    await until(() => box.records.read(RUN)?.exited !== undefined, 5_000, "the run closed");
    expect(box.records.read(RUN)?.exited?.reason, "closed by the Stop's own exit").toBe(
      "application-terminated",
    );
    expect(box.births, "nothing born").toEqual([]);
    expect(realSignals(), "the net: no real signal was asked").toEqual([]);
  }, 30_000);

  // Item 312 (2026-11-10) — G5's retry and the idle poll are never armed together: no replacement races an attach
  // that may still land (`retryAttach`'s own doc). A Stop that places nothing re-arms the poll (306's `finally`), and
  // before 312 it did so beside an armed retry. The row drives the poll every 50 ms with the index answering
  // "working", so no replacement runs either way, and counts every ask made while the retry is still armed (its
  // attach not yet asked again). The floor answers the Stop's terminate `terminated: false` for the PTY it lists,
  // which places nothing.
  it("item 312 — a Stop that places nothing while the retry is armed arms no idle poll beside it, and the retry asks its attach", async () => {
    const box = await heldWithRetry(
      () => Promise.reject(new Error("scripted: the attach did not land")),
      { resumeWhenIdle: { afterMs: 1, pollMs: 50 } },
    );
    const besideRetry: string[] = [];
    vi.spyOn(box.daemon.index, "sessionByNativeId").mockImplementation(async (nativeSessionId) => {
      if (box.attaches.length === 1) besideRetry.push(nativeSessionId);
      return { id: "idx-312", nativeSessionId, activity: null, streamState: "ready" };
    });
    box.terminate.mockResolvedValue({ terminated: false });
    await box.daemon.agents.endRun(RUN);
    expect(box.terminate, "the Stop: its own PTY, asked once").toHaveBeenCalledTimes(1);
    expect(box.attaches, "the Stop inside the retry's delay").toHaveLength(1);
    expect(box.records.read(RUN)?.exited, "nothing placed: the run stands").toBeUndefined();
    // the retry stands: its attach is asked at its own delay (1 s from the hold)
    await until(() => box.attaches.length === 2, 5_000, "the retry's attach, asked");
    // before 312 the poll the Stop re-armed asked the index every 50 ms until then
    expect(besideRetry, "no idle poll asked while the retry was armed").toEqual([]);
    expect(box.terminate, "nothing more ended").toHaveBeenCalledTimes(1);
    expect(box.births, "nothing born").toEqual([]);
    expect(realSignals(), "the net: no real signal was asked").toEqual([]);
  }, 30_000);
});

// Item 310 (2026-11-10) — the idle road's replacement is audited (`audited` → the audit's `requiredSystem`), and
// the audit writes its `attempt` BEFORE the replacement's work runs. An audit that refuses there runs neither the
// work nor its `restore`, so before 310 the held run stayed `resuming` until a restart: no poll asked again, a
// person's resume was refused "being resumed already", and the floor's exit went to a replacement that no longer
// ran, so the run never closed. The row makes the audit refuse that one attempt (its `requiredSystem`, spied,
// rejecting without running the effect, as a refused `attempt` append does) and reads the third: the floor's exit
// then closes the run.
// No pid is touched and no process is signalled, under the same net.
describe("item 310 — an audit-refused idle replacement leaves the run held (mock floor)", () => {
  const realKill = process.kill.bind(process);
  let net: MockInstance<typeof process.kill> | undefined;
  beforeEach(() => {
    net = vi.spyOn(process, "kill").mockImplementation((pid, signal) => {
      if (signal === 0) return realKill(pid, 0);
      throw new Error("Q17: a real signal was about to be sent");
    });
  });
  afterEach(() => {
    net?.mockRestore();
    net = undefined;
  });
  /** every signal but 0 asked of `process.kill` while the row ran (the net threw for each) */
  const realSignals = () => (net?.mock.calls ?? []).filter(([, signal]) => signal !== 0);

  it("the audit refuses the idle replacement's attempt: the run is held again, and the floor's exit closes it", async () => {
    const { daemon, records, births } = await agentDaemonOn(
      freshFloor(),
      (dataDir) => [runRecord(RUN, CLAUDE, dataDir)],
      { resumeWhenIdle: { afterMs: 1, pollMs: 50 } },
    );
    // the conversation is idle until the audit has refused once, then working again
    let idle = true;
    vi.spyOn(daemon.index, "sessionByNativeId").mockImplementation(async (nativeSessionId) => ({
      id: "idx-310",
      nativeSessionId,
      activity: idle ? { firstAt: 1, lastAt: 1 } : null,
      streamState: "ready",
    }));
    // the audit refuses the idle replacement's attempt once, before its work runs
    const refused = vi.spyOn(daemon.audit, "requiredSystem").mockImplementationOnce(async () => {
      idle = false;
      throw new Error("the audit log refused the attempt");
    });
    const terminate = vi
      .spyOn(daemon.terminals, "terminate")
      .mockResolvedValue({ terminated: true });
    await until(() => refused.mock.calls.length >= 1, 10_000, "the idle replacement, audited");
    expect(refused.mock.calls[0]?.[0]?.action, "the idle road's own audit").toBe(
      "agent.session.resume",
    );
    expect(terminate, "refused before its work: nothing was ended").not.toHaveBeenCalled();
    expect(daemon.agents.replacing(RUN), "no replacement in flight").toBe(false);
    // the floor's exit for the PTY (its process ended on its own): the held run closes by it
    await daemon.agents.handleTerminalExit(exited());
    // before 310 the exit went to a replacement that never ran, and the run stood (received: undefined)
    expect(records.read(RUN)?.exited?.reason, "closed by the floor's exit").toBe(
      "application-terminated",
    );
    expect(births, "nothing born").toEqual([]);
    expect(realSignals(), "the net: no real signal was asked").toEqual([]);
  }, 30_000);

  it("after the refusal the poll asks again: the run is held as it was, and a replacement can begin", async () => {
    const { daemon, records, births } = await agentDaemonOn(
      freshFloor(),
      (dataDir) => [runRecord(RUN, CLAUDE, dataDir)],
      { resumeWhenIdle: { afterMs: 1, pollMs: 50 } },
    );
    let idle = true;
    vi.spyOn(daemon.index, "sessionByNativeId").mockImplementation(async (nativeSessionId) => ({
      id: "idx-310",
      nativeSessionId,
      activity: idle ? { firstAt: 1, lastAt: 1 } : null,
      streamState: "ready",
    }));
    // the first idle replacement's attempt is refused; every later one is audited for real
    const audited = vi.spyOn(daemon.audit, "requiredSystem").mockImplementationOnce(async () => {
      idle = false;
      throw new Error("the audit log refused the attempt");
    });
    const terminate = vi
      .spyOn(daemon.terminals, "terminate")
      .mockResolvedValue({ terminated: true });
    await until(() => audited.mock.calls.length >= 1, 10_000, "the idle replacement, refused");
    // the conversation is idle again: a held run's poll asks, and its replacement begins
    idle = true;
    // before 310 the run stayed `resuming`: no poll asked again, and nothing began (the until's timeout)
    await until(
      () => terminate.mock.calls.length >= 1,
      5_000,
      "a replacement began: the floor's terminate asked",
    );
    expect(audited.mock.calls.length, "audited again, for real").toBeGreaterThanOrEqual(2);
    expect(daemon.agents.replacing(RUN), "a replacement in flight").toBe(true);
    // the floor's exit lets it pass its point of no return; the paper cell refuses the successor. The record says
    // "replaced" at that point, before the successor's birth is asked, so the row waits for the span's end: the
    // refusal is written in the same synchronous step
    await daemon.agents.handleTerminalExit(exited());
    await until(() => !daemon.agents.replacing(RUN), 10_000, "the replacement ended");
    expect(records.read(RUN)?.exited?.reason).toBe("replace-failed");
    expect(births, "the successor's birth, asked once").toEqual([`native-${RUN}`]);
    expect(realSignals(), "the net: no real signal was asked").toEqual([]);
  }, 30_000);
});
