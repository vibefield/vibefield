import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type AgentSessionRecord,
  LAYOUT,
  type SparkId,
  type TerminalInfo,
} from "@vibefield/contracts";
import type { LogFields, Logger } from "@vibefield/logging";
import type { AgentHost, AgentMonitorState } from "@vibefield/puppeteer-core";
import type {
  Agent,
  AgentRuntimeOptions,
  AgentSessionInfo,
  RuntimeAgentEventEnvelope,
} from "@vibefield/puppeteer-runtime";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IndexService } from "../src/agent-index";
import { AgentRuntimeService } from "../src/agent-runtime";
import { SessionRecordStore } from "../src/agent-sessions";
import type { SecretStore } from "../src/plugin-settings";
import { isBoundSession, type SessionBound } from "../src/run-entry";
import { SCRIPTED_ROW } from "./agent-catalog-fixture";

// HR-V1 (2026-11-26) — the runtime says, in one place, that a run holds an agent session (`onSessionBound`): (a) when
// the run enters, after its record is written, learned as it began; (b) when the continuation's refresh sees the run's
// session change, or its id become bound, once per change; (c) at every `session:started` of the run, a replayed one
// too. Never a placeholder, a provisional or an unwritten id, nor a child's, nor one the index's grammar refuses.
// `markableRecords` reads the same statements back from the verified session records, for the marks' seed.
//
// The service is built as fieldd builds it, over a temp user root with no floor; a run enters through the fold's own
// `enter`, as the door's spawn, resume, adoption and the boot's re-attach call it, and its monitor states come through
// the fold's own `onMonitorState`, as puppeteer's runtime calls it (the state is a stand-in: these rows read only the
// continuation refresh each state ends with). The agent is a fake that does what puppeteer's dispatch does: it revises
// the run's id first and then tells its listeners, the Agent's and then the runtime's own rail (`onEvent`). (c) is heard
// on that rail, which puppeteer feeds from the moment it holds a run: a start it replays while it attaches a run, before
// fieldd holds the run's Agent, is heard there and nowhere else. puppeteer's own runtime is built; its rail and the run
// info it answers (`sessionInfo`) are opened to this file's fake runs. No agent id literal: the provider is the
// scripted test row's.

/** Each runtime the service builds: the listeners on its run rail, and the fake runs it holds (by terminal id). */
type Rail = {
  listeners: Set<(terminalSessionId: string, envelope: RuntimeAgentEventEnvelope) => void>;
  held: Map<string, () => AgentSessionInfo>;
};
const rails = vi.hoisted(() => new WeakMap<object, Rail>());

vi.mock("@vibefield/puppeteer-runtime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@vibefield/puppeteer-runtime")>();
  return {
    ...actual,
    createAgentRuntime: (options: AgentRuntimeOptions) => {
      const runtime = actual.createAgentRuntime(options);
      const rail: Rail = { listeners: new Set(), held: new Map() };
      rails.set(runtime, rail);
      const subscribe = runtime.onEvent.bind(runtime);
      const infoOf = runtime.sessionInfo.bind(runtime);
      runtime.onEvent = (listener) => {
        rail.listeners.add(listener);
        const off = subscribe(listener);
        return () => {
          rail.listeners.delete(listener);
          off();
        };
      };
      runtime.sessionInfo = (terminalSessionId) =>
        rail.held.get(terminalSessionId)?.() ?? infoOf(terminalSessionId);
      return runtime;
    },
  };
});

const PROVIDER = SCRIPTED_ROW.id;
const T0 = "2026-11-26T06:00:00.000Z";
/** a session start an attach replays: the move was made while no fieldd ran, before this service's clock */
const EARLIER = "2026-11-26T05:12:34.000Z";
const CWD = "/stand-in/work/app";
const SPARK = "sp-abc123" as SparkId;

const roots: string[] = [];
const services: AgentRuntimeService[] = [];
afterEach(async () => {
  for (const service of services.splice(0)) await service.dispose();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** A keychain in a map, so no row reaches the machine's. */
function memoryKeychain(): SecretStore {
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

type Logged = { event: string; attrs: LogFields | undefined };

function capture(events: Logged[]): Logger {
  const logger: Logger = {
    child: () => logger,
    trace: () => undefined,
    debug: () => undefined,
    info: () => undefined,
    warn: (event, _m, attrs) => void events.push({ event, attrs }),
    error: (event, _m, _e, attrs) => void events.push({ event, attrs }),
    fatal: () => undefined,
    isLevelEnabled: () => true,
  };
  return logger;
}

/** What this file drives of the fold: a run entering, puppeteer's monitor state for it, and the run ledger's beat. */
type Fold = {
  enter(agent: Agent, launch: Record<string, unknown>): unknown;
  onMonitorState(state: AgentMonitorState): void;
  onMonitorRemoved(runtimeRunId: string): void;
  /** the run ledger's beat, which this harness arms no timer for */
  keepLedger(): void;
};

interface Harness {
  root: string;
  service: AgentRuntimeService;
  fold: Fold;
  heard: SessionBound[];
  logged: Logged[];
  /** the session records as fieldd keeps them (the same folder and key) */
  records: SessionRecordStore;
  /** a monitor state for the run, as puppeteer's runtime pushes one */
  state(runtimeRunId: string): void;
  /** the runtime holds a run from here: its `sessionInfo` answers the run's info, as puppeteer's does once it holds it */
  hold(terminalSessionId: string, info: () => AgentSessionInfo): void;
  /** an event on the runtime's run rail, to every listener of it (`onEvent`) */
  publish(terminalSessionId: string, envelope: RuntimeAgentEventEnvelope): void;
}

function harness(root?: string): Harness {
  const userRoot = root ?? mkdtempSync(join(tmpdir(), "vf-bound-"));
  if (root === undefined) roots.push(userRoot);
  mkdirSync(join(userRoot, "bin"), { recursive: true });
  const refuse = () => {
    throw new Error("this file's host starts no terminal");
  };
  const logged: Logged[] = [];
  const service = new AgentRuntimeService({
    userRoot,
    vibefieldRoot: null,
    index: {} as unknown as IndexService,
    supervisor: null,
    host: { spawnTerminal: refuse, automateTerminal: refuse } as unknown as AgentHost,
    providers: () => [],
    home: userRoot,
    searchPath: join(userRoot, "bin"),
    installHome: userRoot,
    secretStore: memoryKeychain(),
    runLedgerWriteMs: 0,
    now: () => new Date(T0),
    logger: capture(logged),
  });
  services.push(service);
  const heard: SessionBound[] = [];
  service.onSessionBound((bound) => heard.push(bound));
  const fold = service as unknown as Fold;
  const rail = rails.get(service.runtime);
  if (rail === undefined)
    throw new Error("the service built no runtime through puppeteer's factory");
  return {
    root: userRoot,
    service,
    fold,
    heard,
    logged,
    records: recordStore(userRoot),
    state: (runtimeRunId) =>
      fold.onMonitorState({ runtimeRunId, schemaVersion: 0 } as unknown as AgentMonitorState),
    hold: (terminalSessionId, info) => void rail.held.set(terminalSessionId, info),
    publish: (terminalSessionId, envelope) => {
      for (const listener of [...rail.listeners]) listener(terminalSessionId, envelope);
    },
  };
}

function recordStore(root: string): SessionRecordStore {
  return new SessionRecordStore({
    dir: join(root, ...LAYOUT.AGENT_SESSIONS_DIR),
    keyPath: join(root, ...LAYOUT.AGENT_SESSIONS_KEY_FILE),
    now: () => new Date(T0),
  });
}

type Flags = { resumable?: boolean; provisional?: boolean };

interface FakeRun {
  agent: Agent;
  runtimeRunId: string;
  /** puppeteer's revision of the run's session (`updateNativeSession`): the id and its continuation's flags */
  rebind(nativeSessionId: string, flags?: Flags): void;
  /** a `session:started` on the run's rails; the run's id is revised first, as puppeteer's dispatch does, and the
   * envelope's time is the producer's (`timestamp`, T0 unless named) */
  started(
    nativeSessionId: string | undefined,
    envelope?: {
      nativeSessionId?: string;
      replay?: boolean;
      agentId?: string;
      revise?: boolean;
      timestamp?: string;
    },
  ): void;
  /** HR-V1b — a `session:forked` on the runtime's rail: a session forked from the run started under its own id; the
   * run keeps its own (puppeteer revises nothing), and the envelope names the session the run observes */
  forked(nativeSessionId: string, envelope?: { agentId?: string; timestamp?: string }): void;
}

/** A run puppeteer holds in `h`'s runtime from here (as it does from its spawn or its attach, before fieldd enters it). */
function fakeRun(
  h: Harness,
  runtimeRunId: string,
  nativeSessionId: string,
  opts: Flags & { profileId?: string; profileSetId?: string } = {},
): FakeRun {
  const terminalSessionId = `term-${runtimeRunId}`;
  const continuationOf = (id: string, flags: Flags) => ({
    providerId: PROVIDER,
    nativeSessionId: id,
    implementation: "native",
    ...(flags.resumable !== undefined ? { resumable: flags.resumable } : {}),
    ...(flags.provisional !== undefined ? { provisional: flags.provisional } : {}),
  });
  let revision = 1;
  const info = {
    provider: { id: PROVIDER, label: SCRIPTED_ROW.label },
    agent: PROVIDER,
    runtimeRunId,
    runtimeEpoch: 1,
    terminalSessionId,
    nativeSession: {
      namespace: PROVIDER,
      id: nativeSessionId,
      basis: "observed",
      quality: "exact",
    },
    nativeSessionRevision: revision,
    continuation: continuationOf(nativeSessionId, opts),
    externalRefs: [],
    sessionId: nativeSessionId,
    runtimeSessionId: terminalSessionId,
    workspace: { mode: "direct", root: CWD, sourcePath: CWD },
    ...(opts.profileId !== undefined ? { profileId: opts.profileId } : {}),
    ...(opts.profileSetId !== undefined ? { profileSetId: opts.profileSetId } : {}),
  } as unknown as AgentSessionInfo;
  h.hold(terminalSessionId, () => structuredClone(info));
  const listeners = new Map<string, Set<(envelope: unknown) => void>>();
  let sequence = 0;
  const agent = {
    get info() {
      return structuredClone(info);
    },
    get runtimeRunId() {
      return runtimeRunId;
    },
    state: { lifecycle: "running" },
    observationLevel: "unknown",
    on(selector: string, listener: (envelope: unknown) => void) {
      const set = listeners.get(selector) ?? new Set();
      set.add(listener);
      listeners.set(selector, set);
      return () => set.delete(listener);
    },
  } as unknown as Agent;
  const rebind = (id: string, flags: Flags = {}): void => {
    revision += 1;
    Object.assign(info, {
      nativeSession: { ...info.nativeSession, id },
      nativeSessionRevision: revision,
      continuation: continuationOf(id, flags),
      sessionId: id,
    });
  };
  return {
    agent,
    runtimeRunId,
    rebind,
    started(id, envelope = {}) {
      const revised = envelope.nativeSessionId ?? id;
      if (envelope.revise !== false && envelope.agentId === undefined && revised !== undefined)
        rebind(revised);
      sequence += 1;
      const published = {
        eventId: `${runtimeRunId}-e${sequence}`,
        type: "session:started",
        category: "session",
        runtimeRunId,
        runtimeEpoch: 1,
        sequence,
        sessionId: terminalSessionId,
        ...(envelope.nativeSessionId !== undefined
          ? { nativeSessionId: envelope.nativeSessionId }
          : {}),
        ...(envelope.agentId !== undefined ? { agentId: envelope.agentId } : {}),
        ...(envelope.replay === true ? { replay: true } : {}),
        timestamp: envelope.timestamp ?? T0,
        monotonicTime: sequence,
        source: "native-hook",
        confidence: "exact",
        event: { type: "session:started", ...(id !== undefined ? { nativeSessionId: id } : {}) },
      } as unknown as RuntimeAgentEventEnvelope;
      // the Agent's listeners, then the runtime's rail, with one envelope (puppeteer's `dispatch`)
      for (const listener of [...(listeners.get("session:started") ?? [])]) listener(published);
      h.publish(terminalSessionId, published);
    },
    forked(id, envelope = {}) {
      sequence += 1;
      const published = {
        eventId: `${runtimeRunId}-e${sequence}`,
        type: "session:forked",
        category: "session",
        runtimeRunId,
        runtimeEpoch: 1,
        sequence,
        sessionId: terminalSessionId,
        nativeSessionId: info.nativeSession.id,
        ...(envelope.agentId !== undefined ? { agentId: envelope.agentId } : {}),
        timestamp: envelope.timestamp ?? T0,
        monotonicTime: sequence,
        source: "native-hook",
        confidence: "exact",
        event: { type: "session:forked", nativeSessionId: id, startSource: "fork" },
      } as unknown as RuntimeAgentEventEnvelope;
      for (const listener of [...(listeners.get("session:forked") ?? [])]) listener(published);
      h.publish(terminalSessionId, published);
    },
  };
}

/** What a run says, reduced to the facts a row asserts. */
const said = (heard: readonly SessionBound[]) =>
  heard.map((bound) => [bound.runtimeRunId, bound.nativeSessionId, bound.learned]);

const birth = { cwd: CWD, turnedAt: null };

describe("isBoundSession — whether the run's id names the session it holds (HR-V1)", () => {
  const facts = (id: string, continuation: Record<string, unknown> = {}) =>
    ({
      nativeSession: { namespace: PROVIDER, id, basis: "observed", quality: "exact" },
      continuation: {
        providerId: PROVIDER,
        nativeSessionId: id,
        implementation: "native",
        ...continuation,
      },
    }) as unknown as Pick<AgentSessionInfo, "nativeSession" | "continuation">;

  it("binds an id the agent has written, and no placeholder, provisional or unwritten one", () => {
    expect(isBoundSession(facts("9b1d4f2e-1c3a-4e5f-8a7b-0c1d2e3f4a5b"))).toBe(true);
    expect(isBoundSession(facts("0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b", { resumable: true }))).toBe(
      true,
    );
    expect(isBoundSession(facts("scripted-pending-3f2a"))).toBe(false);
    expect(isBoundSession(facts("x2-pending-1"))).toBe(false);
    expect(isBoundSession(facts("sess-1", { resumable: false }))).toBe(false);
    // puppeteer's flag, read by name: the pin this tree builds on never writes it
    expect(isBoundSession(facts("sess-1", { provisional: true }))).toBe(false);
    expect(isBoundSession(facts("sess-1", { provisional: false }))).toBe(true);
    // the shape is a lowercase word then `-pending-`; an id that only contains the word is bound
    expect(isBoundSession(facts("pending-1"))).toBe(true);
    expect(isBoundSession(facts("Scripted-pending-1"))).toBe(true);
    expect(isBoundSession(facts("sess-pending"))).toBe(true);
  });
});

describe("a run says it holds its session as it enters (HR-V1, emit point a)", () => {
  it("a spawn says spawn, after its record is written, with the record's folder, spark and set", () => {
    const h = harness();
    const onDisk: Array<string | undefined> = [];
    h.service.onSessionBound((bound) => {
      onDisk.push(h.records.read(bound.runtimeRunId)?.continuation.nativeSessionId);
    });
    const run = fakeRun(h, "r-spawn", "sess-1");
    h.fold.enter(run.agent, { ...birth, spark: SPARK });
    expect(h.heard).toEqual([
      {
        runtimeRunId: "r-spawn",
        provider: PROVIDER,
        nativeSessionId: "sess-1",
        cwd: CWD,
        profileSet: "native",
        spark: SPARK,
        at: T0,
        learned: "spawn",
      },
    ]);
    expect(onDisk, "the record held the id when it was said").toEqual(["sess-1"]);
  });

  it("a resume says resume and an adoption says adopt; a profile's run carries its persona and set", () => {
    const h = harness();
    h.fold.enter(fakeRun(h, "r-resume", "sess-2").agent, { ...birth, resumed: true });
    h.fold.enter(
      fakeRun(h, "r-adopt", "sess-3", { profileId: "scripted:work", profileSetId: "work" }).agent,
      { ...birth, adopted: { process: { pid: 4242, startedAt: T0 } } },
    );
    expect(said(h.heard)).toEqual([
      ["r-resume", "sess-2", "resume"],
      ["r-adopt", "sess-3", "adopt"],
    ]);
    expect(h.heard[0]?.profileSet).toBe("native");
    expect(h.heard[1]).toMatchObject({ profileId: "scripted:work", profileSet: "work" });
    expect(h.heard[1]?.spark).toBeUndefined();
  });

  it("a re-attach says reattach with its record's id, folder, spark and set", async () => {
    const root = mkdtempSync(join(tmpdir(), "vf-bound-"));
    roots.push(root);
    // the run as the last fieldd left it, and that fieldd stopped
    const first = harness(root);
    first.fold.enter(
      fakeRun(first, "r-again", "sess-4", { profileId: "scripted:work", profileSetId: "work" })
        .agent,
      { cwd: "/stand-in/work/kept", turnedAt: null, spark: SPARK },
    );
    await first.service.dispose();
    const record = first.records.read("r-again");
    expect(record?.continuation.nativeSessionId).toBe("sess-4");
    // this fieldd attaches it: puppeteer hands back the record's own id
    const h = harness(root);
    const terminal = { sessionId: "term-r-again" } as unknown as TerminalInfo;
    h.fold.enter(
      fakeRun(h, "r-again", "sess-4", { profileId: "scripted:work", profileSetId: "work" }).agent,
      { cwd: "/stand-in/work/kept", reattached: { record, terminal } },
    );
    expect(h.heard).toEqual([
      {
        runtimeRunId: "r-again",
        provider: PROVIDER,
        nativeSessionId: "sess-4",
        cwd: "/stand-in/work/kept",
        profileId: "scripted:work",
        profileSet: "work",
        spark: SPARK,
        at: T0,
        learned: "reattach",
      },
    ]);
  });
});

describe("a change of the run's session is said once (HR-V1, emit point b)", () => {
  it("says change at the state that brings a new id, after the record's write, and not at every state", () => {
    const h = harness();
    const onDisk: Array<string | undefined> = [];
    h.service.onSessionBound((bound) => {
      onDisk.push(h.records.read(bound.runtimeRunId)?.continuation.nativeSessionId);
    });
    const run = fakeRun(h, "r-change", "sess-a");
    h.fold.enter(run.agent, birth);
    h.state("r-change");
    h.state("r-change");
    run.rebind("sess-b");
    h.state("r-change");
    h.state("r-change");
    h.state("r-change");
    expect(said(h.heard)).toEqual([
      ["r-change", "sess-a", "spawn"],
      ["r-change", "sess-b", "change"],
    ]);
    expect(onDisk).toEqual(["sess-a", "sess-b"]);
    expect(h.records.read("r-change")?.continuation.nativeSessionId).toBe("sess-b");
  });

  it("a placeholder, a provisional id and an unwritten one say nothing until the run binds, then say it once", () => {
    const h = harness();
    const placeholder = fakeRun(h, "r-pending", "scripted-pending-3f2a");
    const provisional = fakeRun(h, "r-provisional", "c0ffee00-0000-4000-8000-000000000001", {
      provisional: true,
    });
    const unwritten = fakeRun(h, "r-unwritten", "sess-u0", { resumable: false });
    for (const run of [placeholder, provisional, unwritten]) h.fold.enter(run.agent, birth);
    for (const run of [placeholder, provisional, unwritten]) h.state(run.runtimeRunId);
    // the placeholder's own start is not a binding either
    placeholder.started("scripted-pending-3f2a");
    expect(h.heard, "nothing is said before a run binds").toEqual([]);
    // each binds to the session its agent found, and the monitor brings it
    placeholder.rebind("sess-p", { resumable: false });
    h.state("r-pending");
    expect(h.heard, "found, and not written yet").toEqual([]);
    placeholder.rebind("sess-p");
    provisional.rebind("sess-q");
    unwritten.rebind("sess-u");
    for (const run of [placeholder, provisional, unwritten]) {
      h.state(run.runtimeRunId);
      h.state(run.runtimeRunId);
    }
    expect(said(h.heard)).toEqual([
      ["r-pending", "sess-p", "change"],
      ["r-provisional", "sess-q", "change"],
      ["r-unwritten", "sess-u", "change"],
    ]);
  });

  it("a resumable flip under the same id says it once", () => {
    const h = harness();
    const run = fakeRun(h, "r-flip", "sess-f", { resumable: false });
    h.fold.enter(run.agent, birth);
    h.state("r-flip");
    expect(h.heard).toEqual([]);
    run.rebind("sess-f", { resumable: true });
    h.state("r-flip");
    h.state("r-flip");
    expect(said(h.heard)).toEqual([["r-flip", "sess-f", "change"]]);
    // a provisional flag dropped under the same id is the same binding
    const flagged = fakeRun(h, "r-flag", "sess-g", { provisional: true });
    h.fold.enter(flagged.agent, birth);
    flagged.rebind("sess-g");
    h.state("r-flag");
    h.state("r-flag");
    expect(said(h.heard).slice(1)).toEqual([["r-flag", "sess-g", "change"]]);
  });
});

describe("every session the agent starts inside the run is said (HR-V1, emit point c)", () => {
  it("two starts with two ids between two monitor states are both said, in order", () => {
    const h = harness();
    const run = fakeRun(h, "r-two", "sess-0");
    h.fold.enter(run.agent, birth);
    h.state("r-two");
    run.started("sess-1");
    run.started("sess-2");
    h.state("r-two");
    expect(said(h.heard)).toEqual([
      ["r-two", "sess-0", "spawn"],
      ["r-two", "sess-1", "started"],
      ["r-two", "sess-2", "started"],
      // the refresh sees the last alone
      ["r-two", "sess-2", "change"],
    ]);
    expect(h.heard.slice(1).every((bound) => bound.cwd === CWD && bound.at === T0)).toBe(true);
  });

  it("a replayed start is said too, and so is one whose id rides only its envelope", () => {
    const h = harness();
    const run = fakeRun(h, "r-replay", "sess-0");
    h.fold.enter(run.agent, { ...birth, spark: SPARK });
    run.started("sess-r", { replay: true, revise: false });
    run.started(undefined, { nativeSessionId: "sess-e" });
    expect(said(h.heard)).toEqual([
      ["r-replay", "sess-0", "spawn"],
      ["r-replay", "sess-r", "started"],
      ["r-replay", "sess-e", "started"],
    ]);
    // the folder and the spark are the run's record's, never the event's
    expect(h.heard.every((bound) => bound.cwd === CWD && bound.spark === SPARK)).toBe(true);
  });

  it("a start is said at its own time: a replayed one at the time of the move, never of the hearing", () => {
    const h = harness();
    const run = fakeRun(h, "r-when", "sess-0");
    h.fold.enter(run.agent, birth);
    // a rotation the agent made while no fieldd ran, replayed with its own time, and the run's id revised to it
    run.started("sess-r2", { replay: true, timestamp: EARLIER });
    // a producer's time without milliseconds is said in the records' own form
    run.started("sess-r3", { timestamp: "2026-11-26T05:30:00Z" });
    // a time no clock reads: the hearing's
    run.started("sess-r4", { timestamp: "not a time" });
    expect(h.heard.map((bound) => [bound.nativeSessionId, bound.learned, bound.at])).toEqual([
      ["sess-0", "spawn", T0],
      ["sess-r2", "started", EARLIER],
      ["sess-r3", "started", "2026-11-26T05:30:00.000Z"],
      ["sess-r4", "started", T0],
    ]);
  });

  it("a start replayed while a run is attached, before this fieldd enters it, is said from the run's record", async () => {
    const root = mkdtempSync(join(tmpdir(), "vf-bound-"));
    roots.push(root);
    // the run as the last fieldd left it, and that fieldd stopped
    const first = harness(root);
    first.fold.enter(
      fakeRun(first, "r-attach", "sess-1", { profileId: "scripted:work", profileSetId: "work" })
        .agent,
      { cwd: "/stand-in/work/kept", turnedAt: null, spark: SPARK },
    );
    await first.service.dispose();
    const record = first.records.read("r-attach");
    expect(record?.continuation.nativeSessionId).toBe("sess-1");
    // this fieldd attaches it: puppeteer holds the run and, before it hands the Agent back, replays the session the
    // agent moved to while no fieldd ran
    const h = harness(root);
    const run = fakeRun(h, "r-attach", "sess-1", {
      profileId: "scripted:work",
      profileSetId: "work",
    });
    run.started("sess-2", { replay: true, timestamp: EARLIER });
    expect(h.heard).toEqual([
      {
        runtimeRunId: "r-attach",
        provider: PROVIDER,
        nativeSessionId: "sess-2",
        cwd: "/stand-in/work/kept",
        profileId: "scripted:work",
        profileSet: "work",
        spark: SPARK,
        at: EARLIER,
        learned: "started",
      },
    ]);
    // the attach returns and the run enters, holding the session it moved to
    const terminal = { sessionId: "term-r-attach" } as unknown as TerminalInfo;
    h.fold.enter(run.agent, { cwd: "/stand-in/work/kept", reattached: { record, terminal } });
    expect(said(h.heard)).toEqual([
      ["r-attach", "sess-2", "started"],
      ["r-attach", "sess-2", "reattach"],
    ]);
    expect(h.records.read("r-attach")?.continuation.nativeSessionId).toBe("sess-2");
  });

  // HR-V1b (vfm-5, 2026-11-28; S14.2) — changed in the open: a start before a fresh run's first record was said by
  // nothing but the entry's (a), so a session the agent left before the entry was never marked. It is kept now, and
  // said with its own time right after (a).
  it("starts before a fresh run's first record are kept, and said after its entry, each at its own time", () => {
    const h = harness();
    const run = fakeRun(h, "r-early", "sess-0");
    const LATER = "2026-11-26T05:40:00.000Z";
    run.started("sess-1", { timestamp: EARLIER });
    run.started("sess-2", { timestamp: LATER });
    expect(h.heard).toEqual([]);
    expect(h.logged.filter((line) => line.event === "fieldd.agents.started_unsaid")).toEqual([]);
    h.fold.enter(run.agent, { ...birth, spark: SPARK });
    expect(h.heard.map((bound) => [bound.nativeSessionId, bound.learned, bound.at])).toEqual([
      // (a): the session the run holds as it enters, at the entry's time
      ["sess-2", "spawn", T0],
      // then each start heard before it, in the order heard, at the time of its move
      ["sess-1", "started", EARLIER],
      ["sess-2", "started", LATER],
    ]);
    // from the record the entry wrote: the run's folder and spark
    expect(h.heard.every((bound) => bound.cwd === CWD && bound.spark === SPARK)).toBe(true);
    // once entered, a start is said as it is heard, and nothing kept is said again
    run.started("sess-3", { timestamp: LATER });
    expect(said(h.heard.slice(3))).toEqual([["r-early", "sess-3", "started"]]);
  });

  it("at most eight starts are kept for a run before its entry, one per id, the oldest going first", () => {
    const h = harness();
    const run = fakeRun(h, "r-many", "sess-0");
    for (let n = 1; n <= 10; n += 1) run.started(`sess-${n}`, { timestamp: EARLIER });
    // the same id heard again is kept once, at its first hearing
    run.started("sess-10", { timestamp: T0 });
    h.fold.enter(run.agent, birth);
    expect(said(h.heard)).toEqual([
      ["r-many", "sess-10", "spawn"],
      ...[3, 4, 5, 6, 7, 8, 9, 10].map((n) => ["r-many", `sess-${n}`, "started"]),
    ]);
    expect(h.heard.slice(1).every((bound) => bound.at === EARLIER)).toBe(true);
  });

  it("a run puppeteer withdraws before its entry keeps nothing, and no placeholder or child start is kept", () => {
    const h = harness();
    const gone = fakeRun(h, "r-gone", "sess-0");
    gone.started("sess-1");
    h.fold.onMonitorRemoved("r-gone");
    h.fold.enter(gone.agent, birth);
    expect(said(h.heard)).toEqual([["r-gone", "sess-1", "spawn"]]);
    const run = fakeRun(h, "r-held", "sess-0");
    run.started("sess-child", { agentId: "child-7" });
    run.started("scripted-pending-3f2a", { revise: false });
    run.started("a/b", { revise: false });
    h.fold.enter(run.agent, birth);
    expect(said(h.heard.slice(1))).toEqual([["r-held", "sess-0", "spawn"]]);
  });

  it("a child's start is never said; a start under the run's own unwritten id waits for its binding", () => {
    const h = harness();
    const run = fakeRun(h, "r-child", "sess-0");
    h.fold.enter(run.agent, birth);
    run.started("sess-child", { agentId: "child-7" });
    expect(said(h.heard)).toEqual([["r-child", "sess-0", "spawn"]]);
    // a session found and not yet written: its start says nothing, its first write says it once
    run.started("sess-new");
    run.rebind("sess-late", { resumable: false });
    run.started("sess-late", { revise: false });
    run.rebind("sess-late");
    h.state("r-child");
    expect(said(h.heard)).toEqual([
      ["r-child", "sess-0", "spawn"],
      ["r-child", "sess-new", "started"],
      ["r-child", "sess-late", "change"],
    ]);
  });
});

describe("a session forked from the run is said fork (HR-V1b, emit point d)", () => {
  it("by the fork's own id, from the run's record, with no spark; the run keeps its own session", () => {
    const h = harness();
    const run = fakeRun(h, "r-fork", "sess-0", {
      profileId: "scripted:work",
      profileSetId: "work",
    });
    h.fold.enter(run.agent, { ...birth, spark: SPARK });
    run.forked("sess-fork", { timestamp: EARLIER });
    expect(h.heard[1]).toEqual({
      runtimeRunId: "r-fork",
      provider: PROVIDER,
      nativeSessionId: "sess-fork",
      cwd: CWD,
      profileId: "scripted:work",
      profileSet: "work",
      at: EARLIER,
      learned: "fork",
    });
    // the run's own conversation is unchanged: its record, and what a later state says
    expect(h.records.read("r-fork")?.continuation.nativeSessionId).toBe("sess-0");
    h.state("r-fork");
    expect(said(h.heard)).toEqual([
      ["r-fork", "sess-0", "spawn"],
      ["r-fork", "sess-fork", "fork"],
    ]);
  });

  it("never a child's fork, a placeholder, or an id the index refuses; a fork before the entry waits for it", () => {
    const h = harness();
    const run = fakeRun(h, "r-forks", "sess-0");
    // before the entry: kept, and said after it
    run.forked("sess-early", { timestamp: EARLIER });
    h.fold.enter(run.agent, { ...birth, spark: SPARK });
    run.forked("sess-child-fork", { agentId: "child-7" });
    run.forked("scripted-pending-9c");
    run.forked("x".repeat(257));
    expect(said(h.heard)).toEqual([
      ["r-forks", "sess-0", "spawn"],
      ["r-forks", "sess-early", "fork"],
    ]);
    expect(h.heard[1]?.at).toBe(EARLIER);
    expect(h.heard[1]?.spark).toBeUndefined();
    expect(h.heard[0]?.spark).toBe(SPARK);
  });
});

describe("an id the index refuses is never said (HR-V1)", () => {
  it("at entry, at a change and at a start, and the run enters all the same", () => {
    const h = harness();
    const slashed = fakeRun(h, "r-slash", "a/b");
    expect(() => h.fold.enter(slashed.agent, birth)).not.toThrow();
    const run = fakeRun(h, "r-long", "sess-0");
    h.fold.enter(run.agent, birth);
    run.rebind("x".repeat(257));
    h.state("r-long");
    run.started("nul\u0000id");
    run.started("é".repeat(129));
    run.started("y".repeat(256));
    expect(said(h.heard)).toEqual([
      ["r-long", "sess-0", "spawn"],
      ["r-long", "y".repeat(256), "started"],
    ]);
    expect(
      h.logged.filter((line) => line.event === "fieldd.agents.session_unsayable"),
    ).toHaveLength(4);
    // the id is never written into the log
    for (const line of h.logged) expect(JSON.stringify(line.attrs ?? {})).not.toContain("a/b");
  });
});

describe("markableRecords — the marks' seed from the verified session records (HR-V1)", () => {
  it("one per verified record with a bound id, learned seed, at its birth, with its folder, spark and set", () => {
    const h = harness();
    const store = h.records;
    const record = (
      runtimeRunId: string,
      nativeSessionId: string,
      extra: Omit<Partial<AgentSessionRecord>, "continuation"> & {
        continuation?: Record<string, unknown>;
      } = {},
    ): AgentSessionRecord => {
      const { continuation, ...rest } = extra;
      return {
        format: 1,
        runtimeRunId,
        runtimeEpoch: 1,
        provider: PROVIDER,
        cwd: `/stand-in/${runtimeRunId}`,
        continuation: { providerId: PROVIDER, nativeSessionId, ...continuation },
        createdAt: T0,
        updatedAt: T0,
        ...rest,
      } as AgentSessionRecord;
    };
    store.write(
      record("r-mac", "sess-mac", { spark: SPARK, createdAt: "2026-11-20T01:00:00.000Z" }),
    );
    store.write(
      record("r-work", "sess-work", {
        profileId: "scripted:work",
        profileSet: "work",
        createdAt: "2026-11-21T01:00:00.000Z",
      }),
    );
    // a persona no profile was filed for: its set is unknown, never This Mac's
    store.write(
      record("r-old", "sess-old", {
        profileId: "scripted:old",
        createdAt: "2026-11-22T01:00:00.000Z",
      }),
    );
    store.write(record("r-provisional", "sess-prov", { continuation: { provisional: true } }));
    store.write(record("r-placeholder", "scripted-pending-9"));
    store.write(record("r-unwritten", "sess-unw", { continuation: { resumable: false } }));
    store.write(record("r-slash", "a/b"));
    // a record no fieldd signed: never listed
    writeFileSync(
      join(h.root, ...LAYOUT.AGENT_SESSIONS_DIR, "r-forged.json"),
      `${JSON.stringify(record("r-forged", "sess-forged"))}\n`,
      { mode: 0o600 },
    );
    const seeded = h.service
      .markableRecords()
      .sort((a, b) => a.runtimeRunId.localeCompare(b.runtimeRunId));
    expect(seeded).toEqual([
      {
        runtimeRunId: "r-mac",
        provider: PROVIDER,
        nativeSessionId: "sess-mac",
        cwd: "/stand-in/r-mac",
        profileSet: "native",
        spark: SPARK,
        at: "2026-11-20T01:00:00.000Z",
        learned: "seed",
      },
      {
        runtimeRunId: "r-old",
        provider: PROVIDER,
        nativeSessionId: "sess-old",
        cwd: "/stand-in/r-old",
        profileId: "scripted:old",
        at: "2026-11-22T01:00:00.000Z",
        learned: "seed",
      },
      {
        runtimeRunId: "r-work",
        provider: PROVIDER,
        nativeSessionId: "sess-work",
        cwd: "/stand-in/r-work",
        profileId: "scripted:work",
        profileSet: "work",
        at: "2026-11-21T01:00:00.000Z",
        learned: "seed",
      },
    ]);
    // reading the seed says nothing to the listeners
    expect(h.heard).toEqual([]);
  });

  it("a run bound since its record was written is seeded under its bound id", () => {
    const h = harness();
    const run = fakeRun(h, "r-later", "scripted-pending-1");
    h.fold.enter(run.agent, birth);
    expect(h.service.markableRecords()).toEqual([]);
    run.rebind("sess-later");
    h.state("r-later");
    expect(said(h.service.markableRecords())).toEqual([["r-later", "sess-later", "seed"]]);
  });
});

describe("a listener that throws (HR-V1)", () => {
  it("does not stop the entry, and the next listener still hears it; an unsubscribed one hears nothing", () => {
    const h = harness();
    const after: SessionBound[] = [];
    const gone: SessionBound[] = [];
    h.service.onSessionBound(() => {
      throw new Error("a listener's fault");
    });
    h.service.onSessionBound((bound) => after.push(bound));
    const off = h.service.onSessionBound((bound) => gone.push(bound));
    off();
    const run = fakeRun(h, "r-throws", "sess-t");
    let entered: unknown;
    expect(() => {
      entered = h.fold.enter(run.agent, birth);
    }).not.toThrow();
    expect(entered).toBeDefined();
    run.started("sess-t2");
    expect(said(after)).toEqual([
      ["r-throws", "sess-t", "spawn"],
      ["r-throws", "sess-t2", "started"],
    ]);
    expect(said(h.heard)).toEqual(said(after));
    expect(gone).toEqual([]);
    const faults = h.logged.filter((line) => line.event === "fieldd.agents.bound_listener_failed");
    expect(faults.map((line) => line.attrs?.["learned"])).toEqual(["spawn", "started"]);
    // the run entered whole: its record was written, and it can be continued
    expect(h.records.read("r-throws")?.continuation.nativeSessionId).toBe("sess-t");
    expect(h.service.continuable("r-throws")).toBe(true);
  });
});

// 2026-12-22 — a pane's time, tokens and cost cover every conversation it has held, so its line of the run ledger keeps
// their ids: from the same statements the marks are made of, written at once (this harness arms no timer).
describe("the run ledger keeps every conversation a pane has held", () => {
  const held = (h: Harness, runtimeRunId: string): unknown =>
    (
      JSON.parse(readFileSync(join(h.root, ...LAYOUT.AGENT_RUN_LEDGER_FILE), "utf8")) as {
        runs: Record<string, { conversations?: unknown }>;
      }
    ).runs[runtimeRunId]?.conversations;

  it("the one it began with, each one its agent moved on to, and a fork of one; each once, oldest first", () => {
    const h = harness();
    const run = fakeRun(h, "r-pane", "sess-a");
    h.fold.enter(run.agent, birth);
    expect(held(h, "r-pane")).toEqual(["sess-a"]);
    // `/clear`: heard on the rail, and again at the state after it
    run.started("sess-b");
    h.state("r-pane");
    expect(held(h, "r-pane")).toEqual(["sess-a", "sess-b"]);
    // a branch goes on under an id of its own while the run keeps its own
    run.forked("sess-c");
    expect(held(h, "r-pane")).toEqual(["sess-a", "sess-b", "sess-c"]);
    // back to one it held before
    run.started("sess-a");
    h.state("r-pane");
    expect(held(h, "r-pane")).toEqual(["sess-a", "sess-b", "sess-c"]);
  });

  it("no id that names no session yet, and no subagent's", () => {
    const h = harness();
    const run = fakeRun(h, "r-young", "scripted-pending-1");
    h.fold.enter(run.agent, birth);
    run.started("sess-child", { agentId: "child-1" });
    run.started("sess-y");
    expect(held(h, "r-young")).toEqual(["sess-y"]);
  });

  it("a resume goes on from the list of the run it continues, and so does the next one", () => {
    const h = harness();
    const run = fakeRun(h, "r-1", "sess-a");
    h.fold.enter(run.agent, birth);
    run.started("sess-b");
    h.fold.enter(fakeRun(h, "r-2", "sess-b").agent, {
      ...birth,
      resumed: true,
      continues: h.records.read("r-1"),
    });
    expect(held(h, "r-2")).toEqual(["sess-a", "sess-b"]);
    h.fold.enter(fakeRun(h, "r-3", "sess-b2").agent, {
      ...birth,
      resumed: true,
      continues: h.records.read("r-2"),
    });
    expect(held(h, "r-3")).toEqual(["sess-a", "sess-b", "sess-b2"]);
    // the runs it continued keep their own
    expect(held(h, "r-1")).toEqual(["sess-a", "sess-b"]);
  });

  it("a resume shows the index's last count of the run it continues until the index is asked again", () => {
    const h = harness();
    h.fold.enter(fakeRun(h, "r-1", "sess-a").agent, birth);
    h.service.ledger.keepRecorded("r-1", { usd: 4.5, tokens: 900 });
    h.fold.enter(fakeRun(h, "r-2", "sess-a").agent, {
      ...birth,
      resumed: true,
      continues: h.records.read("r-1"),
    });
    expect(h.service.ledger.read("r-2")?.recorded).toEqual({ usd: 4.5, tokens: 900 });
  });

  it("a clock is raised to what the session had worked before its pane, and never lowered", () => {
    const h = harness();
    h.fold.enter(fakeRun(h, "r-old", "sess-a").agent, birth);
    const before = () =>
      h.service.list().sessions.find((row) => row.runtimeRunId === "r-old")?.carried?.ranMs;
    expect(before()).toBeUndefined();
    h.service.raiseClock("r-old", 3 * 3_600_000);
    expect(before()).toBe(3 * 3_600_000);
    h.service.raiseClock("r-old", 60_000);
    expect(before()).toBe(3 * 3_600_000);
    h.service.raiseClock("no-such-run", 1); // a run that ended meanwhile
  });

  it("a run met again after a restart keeps its list", async () => {
    const root = mkdtempSync(join(tmpdir(), "vf-bound-"));
    roots.push(root);
    const first = harness(root);
    const run = fakeRun(first, "r-again", "sess-a");
    first.fold.enter(run.agent, birth);
    run.started("sess-b");
    first.state("r-again");
    await first.service.dispose();
    const h = harness(root);
    h.fold.enter(fakeRun(h, "r-again", "sess-b").agent, {
      cwd: CWD,
      reattached: {
        record: first.records.read("r-again"),
        terminal: { sessionId: "term-r-again" } as unknown as TerminalInfo,
      },
    });
    expect(held(h, "r-again")).toEqual(["sess-a", "sess-b"]);
  });
});

// 2026-12-22 — how full a run's window is stands on its row after a restart: its line of the run ledger keeps the row's
// own figures with the conversation they are of, for the run that goes on from there. A run met again, which is the same
// process, has its model and its effort from there too.
describe("a run's window stands after VibeField was quit or fieldd was killed, until its agent says its own", () => {
  const HALF = { usedTokens: 100_000, capacityTokens: 200_000, usedPercent: 50 };
  /** The run's state, with what its agent says of its window. */
  const says = (h: Harness, runtimeRunId: string, more: object = {}): void =>
    h.fold.onMonitorState({
      schemaVersion: 3,
      runtimeEpoch: 1,
      revision: 1,
      runtimeRunId,
      status: "idle",
      statusSince: T0,
      blockers: [],
      alive: true,
      compaction: { active: false, count: 0 },
      ...more,
    } as unknown as AgentMonitorState);
  const share = (h: Harness, runtimeRunId: string) =>
    h.service.list().sessions.find((row) => row.runtimeRunId === runtimeRunId)?.monitor?.context;
  const line = (h: Harness, runtimeRunId: string) => h.service.ledger.read(runtimeRunId)?.context;
  const resume = (h: Harness, from: string, to: string, sessionId: string) =>
    h.fold.enter(fakeRun(h, to, sessionId).agent, {
      ...birth,
      resumed: true,
      continues: h.records.read(from),
    });
  const meet = (h: Harness, runtimeRunId: string, sessionId: string) =>
    h.fold.enter(fakeRun(h, runtimeRunId, sessionId).agent, {
      cwd: CWD,
      reattached: {
        record: h.records.read(runtimeRunId),
        terminal: { sessionId: `term-${runtimeRunId}` } as unknown as TerminalInfo,
      },
    });

  it("a Quit and a Resume: until the agent's own share, or a compaction, and never again after", async () => {
    const first = harness();
    for (const id of ["r-1", "r-2"]) {
      first.fold.enter(fakeRun(first, id, `sess-${id}`).agent, birth);
      says(first, id, { context: HALF });
    }
    await first.service.dispose();

    const h = harness(first.root);
    resume(h, "r-1", "r-3", "sess-r-1");
    resume(h, "r-2", "r-4", "sess-r-2");
    for (const id of ["r-3", "r-4"]) {
      says(h, id);
      expect(share(h, id)).toMatchObject(HALF);
    }
    says(h, "r-3", { context: { ...HALF, usedPercent: 53 } });
    expect(share(h, "r-3")?.usedPercent).toBe(53);
    says(h, "r-4", { compaction: { active: true, count: 0 } });
    for (const id of ["r-3", "r-4"]) {
      says(h, id, { compaction: { active: false, count: 1 } });
      expect(share(h, id)).toBeUndefined();
    }
    await h.service.dispose();
    for (const id of ["r-3", "r-4"]) expect(line(h, id)).toBeUndefined();
  });

  it("a run met again has the model and the effort its row had, until its agent names a model; a resumed one hasn't", () => {
    const words = (h: Harness, runtimeRunId: string) => {
      const row = h.service.list().sessions.find((one) => one.runtimeRunId === runtimeRunId);
      return { model: row?.monitor?.model, effort: row?.monitor?.["effort"] };
    };
    const had = {
      model: { id: "model-a", displayName: "Model A" },
      effort: { value: "medium", intent: "observed" },
    };
    const first = harness();
    for (const id of ["r-1", "r-2"]) {
      first.fold.enter(fakeRun(first, id, `sess-${id}`).agent, birth);
      says(first, id, {
        model: { ...had.model, configured: { id: "a" }, intent: "observed", asOf: T0 },
        effort: { ...had.effort, asOf: T0 },
      });
    }
    first.fold.keepLedger();

    const h = harness(first.root);
    resume(h, "r-1", "r-3", "sess-r-1");
    says(h, "r-3");
    expect(words(h, "r-3")).toEqual({});
    // the process is the same whatever conversation it is in by now, and however often fieldd was killed meanwhile
    meet(h, "r-2", "sess-later");
    h.fold.keepLedger();
    const again = harness(first.root);
    meet(again, "r-2", "sess-later");
    says(again, "r-2");
    expect(words(again, "r-2")).toEqual(had);
    // an effort its agent says first stands over the old one; a model ends both, for good
    says(again, "r-2", { effort: { value: "high" } });
    expect(words(again, "r-2")).toEqual({ model: had.model, effort: { value: "high" } });
    says(again, "r-2", { model: { id: "model-b" } });
    expect(words(again, "r-2")).toEqual({ model: { id: "model-b" } });
    says(again, "r-2");
    expect(words(again, "r-2")).toEqual({});
    again.fold.keepLedger();
    expect(again.service.ledger.read("r-2")).toMatchObject({ model: undefined, effort: undefined });
  });

  it("a compaction ends them where only its end is heard, and ends nothing recorded after it", () => {
    const first = harness();
    first.fold.enter(fakeRun(first, "r-1", "sess-a").agent, birth);
    says(first, "r-1", { context: HALF });
    first.fold.keepLedger();
    // killed while the agent compacts: the next fieldd never hears that it began
    const h = harness(first.root);
    meet(h, "r-1", "sess-a");
    says(h, "r-1");
    expect(share(h, "r-1")).toMatchObject(HALF);
    const over = { active: false, count: 0, lastAt: T0, lastOutcome: "completed" };
    says(h, "r-1", { compaction: over });
    expect(share(h, "r-1")).toBeUndefined();
    // or its end stands in the first state heard
    const late = harness(first.root);
    meet(late, "r-1", "sess-a");
    expect(line(late, "r-1")).toMatchObject(HALF);
    says(late, "r-1", { compaction: over });
    expect(share(late, "r-1")).toBeUndefined();
    const [row] = h.service.list().sessions;
    h.service.keepContext(row!, { usedTokens: 20_000, windowTokens: 200_000, parts: [] });
    says(h, "r-1", { compaction: over });
    expect(share(h, "r-1")?.usedPercent).toBe(10);
  });

  it("a killed fieldd: the run is met again with what its last line has, however often", () => {
    const first = harness();
    first.fold.enter(fakeRun(first, "r-1", "sess-a").agent, birth);
    says(first, "r-1", { context: HALF });
    first.fold.keepLedger();
    // no fieldd here is stopped; the second is killed before the agent has said anything to it
    const second = harness(first.root);
    meet(second, "r-1", "sess-a");
    second.fold.keepLedger();
    const third = harness(first.root);
    meet(third, "r-1", "sess-a");
    says(third, "r-1");
    expect(share(third, "r-1")).toMatchObject(HALF);
  });

  it("the line has none where the row has none: once compacted, and in a conversation begun since", async () => {
    const first = harness();
    const [compacted, cleared] = [fakeRun(first, "r-1", "sess-a"), fakeRun(first, "r-2", "sess-b")];
    for (const run of [compacted, cleared]) {
      first.fold.enter(run.agent, birth);
      says(first, run.runtimeRunId, { context: HALF });
    }
    first.fold.keepLedger();
    expect(line(first, "r-1")).toEqual({ sessionId: "sess-a", ...HALF });
    expect(line(first, "r-2")).toEqual({ sessionId: "sess-b", ...HALF });
    says(first, "r-1");
    cleared.started("sess-c");
    says(first, "r-2");
    await first.service.dispose();

    const h = harness(first.root);
    resume(h, "r-1", "r-3", "sess-a");
    resume(h, "r-2", "r-4", "sess-c");
    for (const id of ["r-3", "r-4"]) {
      says(h, id);
      expect(share(h, id)).toBeUndefined();
    }
  });

  it("figures of one conversation are never another's: an agent that resumes under a new id has none", async () => {
    const first = harness();
    first.fold.enter(fakeRun(first, "r-1", "sess-a").agent, birth);
    says(first, "r-1", { context: HALF });
    await first.service.dispose();
    const h = harness(first.root);
    resume(h, "r-1", "r-2", "sess-forked");
    says(h, "r-2");
    expect(line(h, "r-1")).toEqual({ sessionId: "sess-a", ...HALF });
    expect(share(h, "r-2")).toBeUndefined();
    expect(line(h, "r-2")).toBeUndefined();
  });
});
