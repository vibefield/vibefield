import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  AGENT_CATALOG,
  AGENT_CATALOG_READERS,
  type AgentSessionSummary,
  type BulkId,
  bulkIdOf,
  type CallerContext,
  type IndexCatalogSession,
  LAYOUT,
  type Principal,
  type SessionMarkFacts,
  type SessionTombFacts,
  type SparkRecord,
  type StoreRow,
} from "@vibefield/contracts";
import { createNoopLogger } from "@vibefield/logging";
import type { AgentProfile } from "@vibefield/puppeteer-core";
import type { AgentRuntime, ProfileSetInfo } from "@vibefield/puppeteer-runtime";
import { afterEach, describe, expect, it } from "vitest";
import type { IndexService } from "../src/agent-index";
import { AgentProfileService, type PersonaSessions } from "../src/agent-profiles";
import { HistoryBulks } from "../src/history-bulks";
import {
  admitHistoryWindow,
  ClearedSessions,
  type HistoryRecordModel,
  type HistoryWiringOptions,
  liveRunsOver,
  wireHistory,
} from "../src/history-doors";
import type {
  BulkRecordPort,
  MarksPort,
  ReloadOutcome,
  StoreClientPort,
} from "../src/history-ports";
import { placeOf } from "../src/index-sets";
import { RpcCallError } from "../src/native-link";
import { SparkTranscripts } from "../src/spark-transcripts";
import { profileHomes } from "../src/store-homes";
import { SparkStore } from "../src/tool-plane/sparks";
import { recordEnv, testRecord } from "./index-record-fixture";

// HR-V4 (vh-6, 2026-11-28; S16, S15.7) — History's doors, wired: who they answer (EL7), the runs live now by the bulk
// their session belongs to (`LiveRunsPort` over the runtime), a cleared session's NOT_FOUND, and the bulks' answers
// over the REAL record's model. The daemon registers the four doors, `index.clear` and a profile's delete with
// `admitHistoryWindow` first; their audit is the daemon's `audit.required` around each clear (the booted rows of
// `rosettad-daemon.test.ts` read the ledger). No agent id literal: the rows' agents are the catalog's own.

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const ctx = (
  principal: Principal,
  more: Partial<Omit<CallerContext, "principal">> = {},
): CallerContext => ({ principal, transport: "ws-loopback", receivedAt: 0, ...more });

const WINDOW = ctx({ kind: "local-token", tokenId: "t1", scopes: ["index.manage"] } as Principal, {
  clientKind: "renderer",
});
const SHELL = ctx({ kind: "shell-main" } as Principal);
const REFUSED: Array<[string, CallerContext]> = [
  ["a plugin", ctx({ kind: "plugin", pluginId: "p", scopes: ["index.manage"] } as never)],
  ["an MCP agent", ctx({ kind: "mcp-agent", sessionId: "run-1", scopes: [] } as Principal)],
  [
    "a phone",
    ctx({ kind: "tailnet", login: "me@example.com", self: true } as Principal, {
      clientKind: "ios",
    }),
  ],
  ["a guest", ctx({ kind: "tailnet-guest", login: "x@y.z" } as Principal)],
  ["a peer daemon", ctx({ kind: "peer-fieldd", deviceId: "dev-b" } as Principal)],
  [
    "a peer daemon carrying a window's call",
    ctx(
      { kind: "peer-fieldd", deviceId: "dev-b" } as Principal,
      {
        onBehalfOf: { clientKind: "renderer", deviceId: "dev-a" },
      } as never,
    ),
  ],
  [
    "a local token a renderer did not present",
    ctx({ kind: "local-token", tokenId: "t2", scopes: ["index.manage"] } as Principal, {
      clientKind: "plugin-worker",
    }),
  ],
];
/** every clear, and the two reads, that `admitHistoryWindow` guards in the daemon */
const DOORS = [
  "index.bulks.clear",
  "index.clear",
  "compose.sparks.history.clear",
  "agents.profileSets.delete",
  "index.bulks",
  "compose.sparks.history",
];

const refusedKind = (fn: () => unknown): string | undefined => {
  try {
    fn();
  } catch (error) {
    return error instanceof RpcCallError ? error.kind : "thrown";
  }
  return undefined;
};

describe("who History's doors answer (EL7, S16's head)", () => {
  it("a desktop window and the shell; a plugin, an MCP agent, a phone, a guest and a peer are refused every clear", () => {
    for (const door of DOORS) {
      expect(
        refusedKind(() => admitHistoryWindow(WINDOW, door)),
        door,
      ).toBeUndefined();
      expect(
        refusedKind(() => admitHistoryWindow(SHELL, door)),
        door,
      ).toBeUndefined();
      for (const [who, caller] of REFUSED)
        expect(
          refusedKind(() => admitHistoryWindow(caller, door)),
          `${who} at ${door}`,
        ).toBe("FORBIDDEN_SCOPE");
    }
  });
});

// ── the runs live now ──

const HOMES = ["/stand-in/user/sparks"];
const SPARK = "sp-0a1b2c3d4e5f6a7b";
/** the catalog's first agent that names a rosetta kind, and that kind (never a literal, R23b) */
const ROW = AGENT_CATALOG.find((row) => row.seams.rosetta?.kind !== undefined)!;
const AGENT = ROW.id;
const KIND = ROW.seams.rosetta!.kind;
const HERE_BULK = bulkIdOf({ of: "ran-here", kind: KIND });

const runRow = (
  runtimeRunId: string,
  over: Partial<AgentSessionSummary> & { cwd?: string } = {},
): AgentSessionSummary => {
  const { cwd, ...rest } = over;
  return {
    sessionId: `native-${runtimeRunId}`,
    kind: AGENT,
    label: "Agent",
    device: "dev-a",
    tier: "managed",
    runtimeRunId,
    runtimeEpoch: 1,
    status: "working",
    observationLevel: "native-hooks",
    createdAt: "2026-11-28T10:00:00.000Z",
    stateChangedAt: "2026-11-28T10:00:00.000Z",
    workspace: { mode: "direct", root: cwd ?? `/stand-in/work/${runtimeRunId}` },
    ...rest,
  } as AgentSessionSummary;
};

describe("LiveRunsPort over the runtime (S15.7, vh-6)", () => {
  function port(
    rows: AgentSessionSummary[],
    opts: { stuck?: Set<string>; settled?: boolean } = {},
  ) {
    const live = new Set(rows.map((row) => row.runtimeRunId));
    const ended: string[] = [];
    const runs = liveRunsOver({
      rows: () => rows,
      isLive: (id) => live.has(id),
      endRun: async (id) => {
        ended.push(id);
        if (opts.stuck?.has(id) !== true) live.delete(id);
      },
      settled: () => opts.settled ?? true,
      homes: HOMES,
      sparks: () => [{ id: SPARK, folder: `${HOMES[0]}/vela` }],
      stopWithinMs: 60,
      pollMs: 5,
    });
    return { runs, live, ended };
  }

  it("places each live run's current session by `placeOf`: a spark's, a crew in a spark's folder, This Mac's, a profile's", () => {
    const rows = [
      runRow("r-spark", { spark: SPARK, cwd: `${HOMES[0]}/vela` }),
      runRow("r-crew", { cwd: `${HOMES[0]}/vela/sub` }),
      runRow("r-here"),
      runRow("r-work", { profileSet: "work", profileId: `${AGENT}:work` }),
    ];
    const { runs, live } = port(rows);
    const ids = (bulk: string) => runs.liveIn(bulk as never).map((run) => run.runtimeRunId);
    expect(ids("sparks")).toEqual(["r-spark", "r-crew"]);
    expect(ids(HERE_BULK)).toEqual(["r-here"]);
    expect(ids("profile:work")).toEqual(["r-work"]);
    // a run that is no longer live is in no bulk
    live.delete("r-here");
    expect(ids(HERE_BULK)).toEqual([]);
  });

  it("stopIn ends each run of the bulk, waits for it to be gone, and names each one left with its spark", async () => {
    const rows = [
      runRow("r-spark", { spark: SPARK, cwd: `${HOMES[0]}/vela` }),
      runRow("r-crew", { cwd: `${HOMES[0]}/vela/sub` }),
      runRow("r-here"),
    ];
    const { runs, ended } = port(rows, { stuck: new Set(["r-crew"]) });
    const answer = await runs.stopIn("sparks");
    expect(ended.sort()).toEqual(["r-crew", "r-spark"]);
    // the crew's run names no spark of its own: the spark whose folder holds its folder
    expect(answer).toEqual({
      stopped: 1,
      remaining: 1,
      left: [{ runtimeRunId: "r-crew", spark: SPARK }],
    });
    // This Mac's run was never asked to stop
    expect(ended).not.toContain("r-here");
  });

  it("says whether this boot's re-attach has settled", () => {
    expect(port([], { settled: false }).runs.settled()).toBe(false);
    expect(port([], { settled: true }).runs.settled()).toBe(true);
  });
});

// ── a cleared session's NOT_FOUND ──

describe("a cleared session's NOT_FOUND says so (S16, the third settle's row)", () => {
  function sessions(rows: IndexCatalogSession[]) {
    const held = new Map(rows.map((row) => [row.sessionId, row]));
    const listeners = new Set<(delta: { upserts: readonly IndexCatalogSession[] }) => void>();
    return {
      held,
      table: {
        get: (id: string) => held.get(id),
        onDelta: (listener: (delta: { upserts: readonly IndexCatalogSession[] }) => void) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      },
      upsert: (row: IndexCatalogSession) => {
        held.set(row.sessionId, row);
        for (const listener of listeners) listener({ upserts: [row] });
      },
    };
  }
  const catalogRow = (sessionId: string, native: string): IndexCatalogSession =>
    ({
      device: "dev-a",
      sessionId,
      nativeSessionId: native,
      provider: AGENT,
    }) as IndexCatalogSession;
  const tomb = (session: string): SessionTombFacts =>
    ({ agent: AGENT, session, bulk: HERE_BULK, store: `here-${KIND}`, at: "x" }) as never;
  const notFound = () => new RpcCallError("NOT_FOUND", "History holds no such session", false);

  it("a standing tomb's session answers NOT_FOUND with {reason: cleared}; any other NOT_FOUND carries no reason", async () => {
    const s = sessions([catalogRow("s-cleared", "nat-1"), catalogRow("s-other", "nat-2")]);
    const tombs: SessionTombFacts[] = [tomb("nat-1")];
    const cleared = new ClearedSessions({ sessions: s.table, tombs: () => tombs });
    const failing = async () => {
      throw notFound();
    };
    await expect(cleared.answer("s-cleared", failing)).rejects.toMatchObject({
      kind: "NOT_FOUND",
      details: { reason: "cleared" },
    });
    const other = await cleared.answer("s-other", failing).catch((error: RpcCallError) => error);
    expect(other).toMatchObject({ kind: "NOT_FOUND" });
    expect((other as RpcCallError).details).toBeUndefined();
    // one the catalog never listed: no reason
    const never = await cleared.answer("s-never", failing).catch((error: RpcCallError) => error);
    expect((never as RpcCallError).details).toBeUndefined();
    // an answer, or another refusal, is untouched
    await expect(cleared.answer("s-cleared", async () => "row")).resolves.toBe("row");
    await expect(
      cleared.answer("s-cleared", async () => {
        throw new RpcCallError("UNAVAILABLE", "down", true, { service: "index" });
      }),
    ).rejects.toMatchObject({ kind: "UNAVAILABLE", details: { service: "index" } });
  });

  it("a session the catalog let go after the clear is still said cleared, from what it last said of it", async () => {
    const s = sessions([]);
    const tombs: SessionTombFacts[] = [];
    const cleared = new ClearedSessions({ sessions: s.table, tombs: () => tombs });
    s.upsert(catalogRow("s-gone", "nat-9"));
    // the clear: the tomb stands, and rosetta's delete reaches the catalog, which drops the row
    tombs.push(tomb("nat-9"));
    s.held.delete("s-gone");
    expect(cleared.reasonOf("s-gone")).toEqual({ reason: "cleared" });
    // a later mark revives it (S14.1): no tomb, no reason
    tombs.length = 0;
    expect(cleared.reasonOf("s-gone")).toBeUndefined();
    cleared.dispose();
  });
});

// ── the bulks over the real record's model (HR-V4, vh-6, 2026-11-28; S15.7 as amended: the try's answers) ──

const AT = "2026-11-28T12:00:00.000Z";
const failure = (work: Promise<unknown>) =>
  work.then(
    () => undefined,
    (error: unknown) => error as RpcCallError,
  );

describe("History's bulks over the real record's model (S15.7 as amended, vh-6)", () => {
  /** A written record that keeps the Agent Profile "work": one sign-in root of the catalog's first kind, published
   * and taken. rosetta's list names the profile's store live and read. `refused` is the kinds the daemon refuses now
   * (the record's env), `homes` the sparks' homes the render takes in. */
  function profileWorld() {
    const dir = mkdtempSync(join(tmpdir(), "vf-history-doors-"));
    dirs.push(dir);
    const refused = new Set<string>();
    const homes = [...HOMES];
    const record = testRecord(join(dir, "enrollment.json"), {
      env: () => recordEnv({ homes, refusedKinds: refused }),
      seeded: true,
    });
    record.enrollRoot({
      kind: KIND,
      dataRoot: join(dir, "profiles", "work", "sign-in-1a2b3c4d"),
      set: "work",
    });
    record.publish();
    record.accept();
    const store = record.bulks().find((bulk) => bulk.id === "profile:work")?.store;
    const applied: string[] = [];
    const tombed: string[] = [];
    const deleted: string[] = [];
    const bulks = new HistoryBulks({
      record: {
        ...portOf(record),
        apply: async () => {
          applied.push("apply");
          record.publish();
          return { state: "deferred" };
        },
      },
      client: {
        stores: async () => ({
          format: 2,
          stores:
            store === undefined
              ? []
              : [
                  {
                    name: store,
                    state: "live",
                    named: true,
                    sources: [],
                    sessions: 3,
                    bytes: 3000,
                    canonical_ready: true,
                  },
                ],
          legacy: null,
          split: null,
        }),
        storeSessions: async () => [],
        reloadEnrollment: async () => {
          throw new Error("reloaded outside the record");
        },
        deleteStore: async (name) => {
          deleted.push(name);
          throw new Error("a store was deleted");
        },
      },
      census: async () => [],
      sparks: () => [],
      homes: HOMES,
      marks: {
        live: () => [],
        tombs: () => [],
        tombstone: (rows) => {
          tombed.push(...rows.map((row) => row.session));
          return rows.length;
        },
        isMarked: () => false,
      },
      runs: {
        settled: () => true,
        liveIn: () => [],
        stopIn: async () => ({ stopped: 0, remaining: 0, left: [] }),
      },
      now: () => new Date(AT),
    });
    return { record, bulks, store, refused, homes, applied, tombed, deleted };
  }

  it("a kept profile whose kind the daemon refuses now: its clear is refused reading, retryable, and nothing changes", async () => {
    const w = profileWorld();
    expect(w.store).toBeDefined();
    // read now, the clear's record stands the try
    expect(w.record.wouldPublish("profile:work", [], AT)).toBeUndefined();
    // the kind excused: the profile's store holds a source it takes in by folder that is not read now
    w.refused.add(KIND);
    w.record.publish();
    expect(w.record.wouldPublish("profile:work", [], AT)?.rule).toBe("not-read");
    const error = await failure(w.bulks.clear("profile:work"));
    expect(error).toMatchObject({
      kind: "UNAVAILABLE",
      retryable: true,
      details: { service: "index", state: "reading" },
    });
    // no tomb, no record applied, no store deleted, the profile's bulk on the store it had
    expect(w.tombed).toEqual([]);
    expect(w.applied).toEqual([]);
    expect(w.deleted).toEqual([]);
    expect(w.record.bulks().find((bulk) => bulk.id === "profile:work")?.store).toBe(w.store);
  });

  // HR-V4 (vh-6, 2026-11-28; S15.7 as amended, S16 item 5): a profile's delete with its history tries the record
  // `endProfile(set, "clear")` would publish, in its own ending mode, before anything of the profile changes
  it("a profile's delete with its history is tried in its ending mode: a kind not read now passes it, a render refusal refuses clear-failed, changing nothing", async () => {
    const w = profileWorld();
    w.refused.add(KIND);
    w.record.publish();
    // the clear's own try says not-read here; the ending mode never does: no next generation takes the root in
    expect(w.record.wouldPublish("profile:work", [], AT)?.rule).toBe("not-read");
    await expect(w.bulks.refuseProfileEnd("work")).resolves.toBeUndefined();
    // a render refusal: no sparks' homes for the sparks' store to take in
    w.homes.length = 0;
    expect(await failure(w.bulks.refuseProfileEnd("work"))).toMatchObject({
      kind: "UNAVAILABLE",
      details: { service: "index", state: "clear-failed" },
    });
    expect(w.applied).toEqual([]);
    expect(w.tombed).toEqual([]);
    expect(w.record.bulks().find((bulk) => bulk.id === "profile:work")?.store).toBe(w.store);
  });

  function world() {
    const dir = mkdtempSync(join(tmpdir(), "vf-history-doors-"));
    dirs.push(dir);
    const marks: MarksPort = {
      live: () => [],
      tombs: () => [],
      tombstone: () => 0,
      isMarked: () => false,
    };
    const record = testRecord(join(dir, "enrollment.json"), { marks, seeded: true });
    const applied: string[] = [];
    const port: BulkRecordPort = {
      bulks: () => record.bulks(),
      bringIn: (kinds, at) => record.bringIn(kinds, at),
      wouldPublish: (bulk, rows, at, opts) => record.wouldPublish(bulk, rows, at, opts),
      written: () => record.written(),
      clear: (bulk, at) => record.clear(bulk, at),
      endProfile: (set, mode, at) => record.endProfile(set, mode, at),
      apply: async () => {
        record.publish();
        applied.push("apply");
        return { state: "deferred" };
      },
      members: (bulk) => record.members(bulk),
      unfinished: () => record.unfinished(),
    };
    const client: StoreClientPort = {
      stores: async () => ({ format: 2, stores: [], legacy: null, split: null }),
      storeSessions: async () => [],
      reloadEnrollment: async () => {
        throw new Error("reloaded outside the record");
      },
      deleteStore: async () => {
        throw new Error("a store was deleted");
      },
    };
    const bulks = new HistoryBulks({
      record: port,
      client,
      census: async () => [],
      sparks: () => [],
      homes: HOMES,
      marks,
      runs: {
        settled: () => true,
        liveIn: () => [],
        stopIn: async () => ({ stopped: 0, remaining: 0, left: [] }),
      },
      now: () => new Date("2026-11-28T12:00:00.000Z"),
    });
    return { record, bulks, applied };
  }

  it("a written record with no bulk: clear all has nothing to clear and publishes nothing; a profile's end has no history", async () => {
    const w = world();
    w.record.publish();
    expect(w.record.written()).toBe(true);
    expect(await w.bulks.clearAll()).toEqual({ sessions: 0, bytes: 0 });
    expect(w.applied).toEqual([]);
    await expect(w.bulks.refuseProfileEnd("work")).resolves.toBeUndefined();
    expect(await w.bulks.endProfile("work", "clear")).toEqual({ state: "none" });
  });

  it("a record not written again since it was lost: clear all and a profile's end with its history are refused reading", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vf-history-doors-"));
    dirs.push(dir);
    // a lost record (no file) is not seeded and not written: `written()` is false
    const lost = testRecord(join(dir, "enrollment.json"));
    expect(lost.written()).toBe(false);
    const bulks = new HistoryBulks({
      record: { ...portOf(lost) },
      client: {
        stores: async () => ({ format: 2, stores: [], legacy: null, split: null }),
        storeSessions: async () => [],
        reloadEnrollment: async () => {
          throw new Error("reloaded");
        },
        deleteStore: async () => {
          throw new Error("deleted");
        },
      },
      census: async () => [],
      sparks: () => [],
      homes: HOMES,
      marks: { live: () => [], tombs: () => [], tombstone: () => 0, isMarked: () => false },
      runs: {
        settled: () => true,
        liveIn: () => [],
        stopIn: async () => ({ stopped: 0, remaining: 0, left: [] }),
      },
      now: () => new Date("2026-11-28T12:00:00.000Z"),
    });
    const reading = {
      kind: "UNAVAILABLE",
      retryable: true,
      details: { service: "index", state: "reading" },
    };
    await expect(bulks.clearAll()).rejects.toMatchObject(reading);
    await expect(bulks.refuseProfileEnd("work")).rejects.toMatchObject(reading);
  });

  it("a split in progress refuses a profile's end with its history before anything: splitting", async () => {
    const w = world();
    w.record.publish();
    const bulks = new HistoryBulks({
      record: portOf(w.record),
      client: {
        stores: async () =>
          ({
            format: 2,
            stores: [],
            legacy: null,
            split: { state: "running" },
          }) as never,
        storeSessions: async () => [],
        reloadEnrollment: async () => {
          throw new Error("reloaded");
        },
        deleteStore: async () => {
          throw new Error("deleted");
        },
      },
      census: async () => [],
      sparks: () => [],
      homes: HOMES,
      marks: { live: () => [], tombs: () => [], tombstone: () => 0, isMarked: () => false },
      runs: {
        settled: () => true,
        liveIn: () => [],
        stopIn: async () => ({ stopped: 0, remaining: 0, left: [] }),
      },
      now: () => new Date("2026-11-28T12:00:00.000Z"),
    });
    await expect(bulks.refuseProfileEnd("work")).rejects.toMatchObject({
      kind: "UNAVAILABLE",
      details: { service: "index", state: "splitting" },
    });
  });
});

/** the record's model as the daemon hands it to the bulks: its publish is the test's no-op */
function portOf(record: ReturnType<typeof testRecord>): BulkRecordPort {
  return {
    bulks: () => record.bulks(),
    bringIn: (kinds, at) => record.bringIn(kinds, at),
    wouldPublish: (bulk, rows, at, opts) => record.wouldPublish(bulk, rows, at, opts),
    written: () => record.written(),
    clear: (bulk, at) => record.clear(bulk, at),
    endProfile: (set, mode, at) => record.endProfile(set, mode, at),
    apply: async () => ({ state: "deferred" }),
    members: (bulk) => record.members(bulk),
    unfinished: () => record.unfinished(),
  };
}

// ── the wiring (HR-V4, vh-6, 2026-11-28; S15.3 I8, S16 items 5 and 8): each guard held through `wireHistory` ──
//
// The daemon builds History's bulks, the sparks' service and the Sparks clear through `wireHistory` alone, so each row
// below fails when the wiring drops the guard it names: a wake's wait for a Sparks clear asked
// (`sparkHistoryClear`), a wake's record written first under a committed, unfinished one (`sparkHistoryUnfinishedAt`),
// I8 of a Sparks clear a fieldd left once the runs settle (the Sparks clear's own half, registered before any finish,
// and the settle's hook), I8 at the index daemon's ready, and a profile's delete ending its bulk in the record
// (`profiles.setHistory`). The sparks' records are the real signed store. The sparks' rows keep the record's model as a
// fake with one sparks store, as `spark-history-clear.test.ts` does; the profile's rows read the real record.

const PRINCIPAL = { kind: "local-token" } as never;
const SPARKS_BEFORE = "2026-11-20T10:00:00.000Z";
/** the time the marks record stamps the tombs: its own clock, a little after the clear's */
const TOMBS_AT = "2026-11-28T12:00:00.005Z";
const CLEARING = {
  kind: "UNAVAILABLE",
  retryable: false,
  details: { service: "index", state: "clearing" },
};
const NO_MARKS: MarksPort = {
  live: () => [],
  tombs: () => [],
  tombstone: () => 0,
  isMarked: () => false,
};
const ticks = async (n = 10) => {
  for (let i = 0; i < n; i++) await new Promise((resolve) => setImmediate(resolve));
};
const until = async (holds: () => boolean, what: string) => {
  for (let i = 0; i < 1000 && !holds(); i++) await new Promise((resolve) => setTimeout(resolve, 2));
  if (!holds()) throw new Error(`never: ${what}`);
};
const refusalOf = (work: Promise<unknown>) =>
  work.then(
    () => undefined,
    (error: unknown) => error,
  );

/** What `wireHistory` is given beside the record, the client and the marks: the sparks' service's own options as
 * stubs that say what they were asked, and a runtime of live runs (each one a spark's, by `sparkOf`). */
function wiringParts(root: string) {
  const homes = join(root, "sparks");
  const sparksHome = profileHomes(root).sparks;
  mkdirSync(homes, { recursive: true });
  const sparkStore = new SparkStore({ home: sparksHome, keyPath: join(root, "sparks.key") });
  /** when each line is written */
  const clock = { at: SPARKS_BEFORE };
  const sparkTranscripts = new SparkTranscripts({
    home: sparksHome,
    keyPath: join(root, "spark-files.key"),
    now: () => new Date(clock.at),
  });
  const calls: string[] = [];
  const live = new Set<string>();
  const ended: string[] = [];
  const runtime = {
    settled: true,
    /** the stop of a run waits for this to settle */
    stopHeld: undefined as Promise<void> | undefined,
    sparkOf: new Map<string, string>(),
  };
  const rowOf = (runtimeRunId: string): AgentSessionSummary => {
    const spark = runtime.sparkOf.get(runtimeRunId);
    const folder = spark === undefined ? undefined : sparkStore.get(spark as never)?.folder;
    return runRow(runtimeRunId, {
      ...(spark !== undefined ? { spark: spark as never } : {}),
      ...(folder !== undefined ? { cwd: folder } : {}),
    });
  };
  const options = (
    over: Pick<HistoryWiringOptions, "record" | "apply" | "client" | "marks"> &
      Partial<HistoryWiringOptions>,
  ): HistoryWiringOptions => ({
    census: async () => [],
    homes: [homes],
    runtime: {
      rows: () => [...live].map(rowOf),
      isLive: (runtimeRunId) => live.has(runtimeRunId),
      endRun: async (runtimeRunId) => {
        ended.push(runtimeRunId);
        await runtime.stopHeld;
        live.delete(runtimeRunId);
      },
      settled: () => runtime.settled,
    },
    sparkStore,
    sparksHome,
    sparkTranscripts,
    sparkService: {
      homes,
      requireSupport: () => {},
      profileSets: async () => [],
      runs: () => [],
      spawn: async () => {
        calls.push("spawn");
        return { runtimeRunId: "run-fresh" };
      },
      resume: async (runtimeRunId) => {
        calls.push(`resume ${runtimeRunId}`);
        return { runtimeRunId };
      },
    },
    profiles: { setHistory: () => {} },
    // each fieldd its own index daemon
    daemon: new EventEmitter(),
    seeded: async () => undefined,
    now: () => new Date(AT),
    logger: createNoopLogger(),
    stopWithinMs: 200,
    ...over,
  });
  return { homes, sparksHome, sparkTranscripts, sparkStore, calls, live, ended, runtime, options };
}

/** A user root with one spark, Vela, holding its session `run-vela` and one run's lines from before the clear; the
 * record's model keeps one sparks store, which a clear moves to its next generation. */
function sparksWorld() {
  const root = mkdtempSync(join(tmpdir(), "vf-history-wiring-"));
  dirs.push(root);
  const parts = wiringParts(root);
  const vela = {
    format: 1,
    id: "sp-vela0001",
    name: "Vela",
    face: { seed: 7 },
    agent: AGENT,
    profiles: ["native"],
    thinksUnder: "native",
    folder: join(parts.homes, "vela"),
    createdAt: SPARKS_BEFORE,
    updatedAt: SPARKS_BEFORE,
    turnedAt: SPARKS_BEFORE,
    session: { runtimeRunId: "run-vela" },
  } as SparkRecord;
  mkdirSync(vela.folder, { recursive: true });
  parts.sparkStore.write(vela);
  parts.runtime.sparkOf.set("run-vela", vela.id);
  const runFile = join(parts.sparksHome.files, vela.id, "run-vela.jsonl");
  /** Vela's run, as fieldd wrote its first line before the clear */
  const spoke = () =>
    parts.sparkTranscripts.append(vela.id, "run-vela", {
      kind: "run",
      runtimeRunId: "run-vela",
      fresh: true,
    });
  spoke();

  const log: string[] = [];
  const faults = { clearFails: false };
  const marks = [
    {
      agent: AGENT,
      session: "v1",
      cwd: vela.folder,
      spark: vela.id,
      at: SPARKS_BEFORE,
      learned: "spawn",
      set: "native",
    } as SessionMarkFacts,
  ];
  const tombs: SessionTombFacts[] = [];
  const marksPort: MarksPort = {
    live: () => marks.filter((m) => !tombs.some((t) => t.session === m.session)),
    tombs: () => tombs,
    isMarked: (agent, session) => marks.some((m) => m.agent === agent && m.session === session),
    tombstone: (rows, of) => {
      for (const each of rows)
        tombs.push({ ...each, bulk: of.bulk, store: of.store, at: TOMBS_AT } as SessionTombFacts);
      return rows.length;
    },
  };
  let store = "sparks";
  let next: string | null = null;
  let deleted = "sparks";
  const record: HistoryRecordModel = {
    bulks: () => [{ id: "sparks", store }],
    bringIn: () => {
      throw new Error("brought in");
    },
    clear: (bulk: BulkId) => {
      log.push(`clear ${bulk}`);
      if (faults.clearFails) throw new Error("fieldd died here");
      deleted = store;
      next = `sparks-g${Number(/-g(\d+)$/.exec(store)?.[1] ?? 1) + 1}`;
      return { deleting: deleted, next };
    },
    endProfile: () => {
      throw new Error("a profile ended");
    },
    members: (bulk) =>
      marksPort
        .live()
        .filter((m) => placeOf(m, [parts.homes]) === bulk)
        .map(({ agent, session, set }) => ({
          agent,
          session,
          ...(set !== undefined ? { set } : {}),
        })),
    unfinished: () =>
      tombs.some((t) => t.bulk === "sparks" && t.store === store)
        ? [{ bulk: "sparks", store }]
        : [],
    wouldPublish: () => undefined,
    written: () => true,
    roots: () => [],
  };
  const apply = async (): Promise<ReloadOutcome> => {
    log.push("apply");
    if (next !== null) store = next;
    next = null;
    return {
      state: "applied",
      response: {
        format: 2,
        stores: [{ name: deleted, change: "deleted", sessions: 1, bytes: 4096, removed: true }],
        selected: [],
        removed_sessions: 0,
      },
    } as ReloadOutcome;
  };
  const client: StoreClientPort = {
    stores: async () => ({
      format: 2,
      stores: [
        {
          name: store,
          state: "live",
          named: true,
          sources: [],
          sessions: 1,
          bytes: 4096,
          canonical_ready: true,
        } as StoreRow,
      ],
      legacy: null,
      split: null,
    }),
    storeSessions: async () => [
      {
        kind: KIND,
        root: null,
        runtime_id: "rt-1",
        native_session_id: "v1",
        session_id: "r-v1",
        cwd: vela.folder,
        first_at: null,
        last_at: null,
        bytes: null,
      },
    ],
    reloadEnrollment: async () => {
      throw new Error("reloaded outside the record");
    },
    deleteStore: async () => {
      throw new Error("a store was deleted");
    },
  };
  /** a fieldd: the wiring over this root's record, marks and sparks (a fieldd started again is another one) */
  const wire = (over: Partial<HistoryWiringOptions> = {}) =>
    wireHistory(parts.options({ record, apply, client, marks: marksPort, ...over }));
  return { ...parts, vela, runFile, spoke, log, faults, tombs, wire };
}

/** A Sparks clear a fieldd left committed and unfinished: its tombs written, the record not cleared, and Vela's record
 * and lines as they were (the fieldd died before the sparks' own half was written). */
async function leftUnfinished(w: ReturnType<typeof sparksWorld>): Promise<void> {
  w.faults.clearFails = true;
  expect(await refusalOf(w.wire().sparkHistory.clear())).toMatchObject(CLEARING);
  const { historyClearedAt: _said, ...unsaid } = w.sparkStore.get(
    w.vela.id as never,
  ) as SparkRecord;
  w.sparkStore.write({ ...unsaid, session: { runtimeRunId: "run-vela" } });
  w.spoke();
  w.faults.clearFails = false;
  w.log.length = 0;
}

describe("History's wiring: each guard is handed to the part that needs it (S15.3 I8, S16 item 8)", () => {
  it("a wake asked while a Sparks clear runs waits for it, then starts a new conversation: the cleared session is never resumed", async () => {
    const w = sparksWorld();
    w.live.add("run-vela");
    let release = () => {};
    w.runtime.stopHeld = new Promise<void>((resolve) => {
      release = resolve;
    });
    const h = w.wire();
    const clearing = h.sparkHistory.clear();
    await until(() => w.ended.includes("run-vela"), "the clear stops Vela's run");
    const woke = h.sparks.open(w.vela.id, PRINCIPAL);
    await ticks();
    // the wake waits for the clear asked: no resume of the session it is clearing
    expect(w.calls).toEqual([]);
    release();
    expect(await clearing).toMatchObject({ stopped: 1 });
    await woke;
    expect(w.calls).toEqual(["spawn"]);
    expect(w.sparkStore.get(w.vela.id as never)?.session).toEqual({ runtimeRunId: "run-fresh" });
    expect(w.sparkStore.get(w.vela.id as never)?.historyClearedAt).toBe(TOMBS_AT);
  });

  it("a wake while a Sparks clear is committed and unfinished writes the spark's record first and starts a new conversation: never a resume of what its tombs name", async () => {
    const w = sparksWorld();
    const h = w.wire();
    // Vela's record cannot be written at the clear's commit point: the clear is committed, and not finished
    const real = w.sparkStore.clearHistory.bind(w.sparkStore);
    w.sparkStore.clearHistory = () => {
      throw new Error("ENOSPC: no space left on device");
    };
    expect(await refusalOf(h.sparkHistory.clear())).toMatchObject(CLEARING);
    expect(h.bulks.sparksUnfinishedAt()).toBe(TOMBS_AT);
    expect(w.sparkStore.get(w.vela.id as never)?.session).toEqual({ runtimeRunId: "run-vela" });
    w.sparkStore.clearHistory = real;
    await h.sparks.open(w.vela.id, PRINCIPAL);
    expect(w.calls).toEqual(["spawn"]);
    expect(w.sparkStore.get(w.vela.id as never)?.historyClearedAt).toBe(TOMBS_AT);
    expect(w.sparkStore.get(w.vela.id as never)?.session).toEqual({ runtimeRunId: "run-fresh" });
  });

  it("a Sparks clear a fieldd left committed and unfinished is finished, both halves, once this boot's runs settle; a boot whose runs are settled finishes it at its first finish", async () => {
    const w = sparksWorld();
    await leftUnfinished(w);
    // fieldd starts again; the runs it held are not attached yet
    w.runtime.settled = false;
    const h = w.wire();
    await h.finishAtBoot();
    expect(w.log).toEqual([]);
    expect(h.bulks.clearing("sparks")).toBe(true);
    expect(w.sparkStore.get(w.vela.id as never)?.session).toEqual({ runtimeRunId: "run-vela" });
    expect(existsSync(w.runFile)).toBe(true);
    // the re-attach settles: the settle's hook finishes the clear, the sparks' own half first
    w.runtime.settled = true;
    await h.finishWhenSettled();
    expect(w.log).toEqual(["clear sparks", "apply"]);
    expect(w.sparkStore.get(w.vela.id as never)?.session).toBeUndefined();
    expect(w.sparkStore.get(w.vela.id as never)?.historyClearedAt).toBe(TOMBS_AT);
    expect(existsSync(w.runFile)).toBe(false);
    expect(h.bulks.clearing("sparks")).toBe(false);

    // another fieldd left one, and this boot's runs are settled at its start: its first finish finds the sparks' half
    const again = sparksWorld();
    await leftUnfinished(again);
    const booted = again.wire();
    await booted.finishAtBoot();
    expect(again.log).toEqual(["clear sparks", "apply"]);
    expect(again.sparkStore.get(again.vela.id as never)?.session).toBeUndefined();
    expect(booted.bulks.clearing("sparks")).toBe(false);
  });

  it("at every ready of the index daemon, after a lost record's seed, an unfinished clear is finished; a seed that fails is said, and leaves it", async () => {
    const w = sparksWorld();
    await leftUnfinished(w);
    const daemon = new EventEmitter();
    let seed = (): Promise<void> => Promise.reject(new Error("the seed's publish failed"));
    const h = w.wire({ daemon, seeded: () => seed() });
    daemon.emit("transition", { phase: "starting" });
    daemon.emit("transition", { phase: "ready" });
    await ticks();
    expect(w.log).toEqual([]);
    expect(h.bulks.clearing("sparks")).toBe(true);
    seed = () => Promise.resolve();
    daemon.emit("transition", { phase: "ready" });
    await until(() => w.log.includes("apply"), "the ready's finish publishes");
    expect(w.log).toEqual(["clear sparks", "apply"]);
    expect(h.bulks.clearing("sparks")).toBe(false);
  });
});

// ── a profile's delete, through the wiring, over the real record (S16 item 5) ──

/** A user root with the Agent Profile "work" (one sign-in of the catalog's first agent, its folder on disk), the
 * profiles' service over a registry in memory, and History wired to both over the real record. */
function profileWiring() {
  const root = mkdtempSync(join(tmpdir(), "vf-history-profile-"));
  dirs.push(root);
  const parts = wiringParts(root);
  const directory = join(root, ...LAYOUT.AGENT_PROFILE_SETS_DIR, "work");
  const work: AgentProfile = {
    id: "p-work",
    provider: AGENT,
    label: "work",
    kind: "managed",
    dataRoot: join(directory, "sign-in-0b7e2c4d"),
    createdAt: AT,
    set: "work",
  } as AgentProfile;
  mkdirSync(work.dataRoot, { recursive: true });
  const refused = new Set<string>();
  const homes = [parts.homes];
  const record = testRecord(join(root, "enrollment.json"), {
    env: () => recordEnv({ homes, refusedKinds: refused }),
    seeded: true,
  });
  record.enrollRoot({ kind: KIND, dataRoot: work.dataRoot, set: "work" });
  record.publish();
  record.accept();
  const store = record.bulks().find((bulk) => bulk.id === "profile:work")?.store as string;
  const faults = { listFails: false, applyFails: 0 };
  const hooks: { signedOut?: () => void } = {};
  const calls: string[] = [];
  const apply = async (): Promise<ReloadOutcome> => {
    if (faults.applyFails > 0) {
      faults.applyFails--;
      throw new Error("the record could not be written");
    }
    calls.push("apply");
    record.publish();
    return { state: "deferred" };
  };
  const client: StoreClientPort = {
    stores: async () => {
      if (faults.listFails) throw new Error("the index daemon is restarting");
      return {
        format: 2,
        stores: [
          {
            name: store,
            state: "live",
            named: true,
            sources: [],
            sessions: 3,
            bytes: 3000,
            canonical_ready: true,
          } as StoreRow,
        ],
        legacy: null,
        split: null,
      };
    },
    storeSessions: async () => [],
    reloadEnrollment: async () => {
      throw new Error("reloaded outside the record");
    },
    deleteStore: async () => {
      throw new Error("a store was deleted");
    },
  };
  const state: { sets: ProfileSetInfo[]; profiles: AgentProfile[] } = {
    sets: [
      {
        set: { id: "work", kind: "managed", label: "work", createdAt: AT, directory },
        isDefault: false,
        profiles: [],
      } as unknown as ProfileSetInfo,
    ],
    profiles: [work],
  };
  const runtime = {
    onProfilesChanged: () => () => undefined,
    profileProviders: () => [
      {
        id: AGENT,
        label: ROW.label,
        support: { supported: true, identity: "none", sharedSurfaces: [] },
      },
    ],
    profileSets: async () => state.sets,
    profileSet: async (id: string) => state.sets.find((info) => info.set.id === id),
    profiles: async () => state.profiles,
    profile: async (id: string) => state.profiles.find((profile) => profile.id === id),
    retireProfile: async (id: string) => {
      calls.push("retireProfile");
      const profile = state.profiles.find((entry) => entry.id === id) as AgentProfile;
      profile.retiredAt = AT;
      return profile;
    },
    signOutProfile: async () => {
      calls.push("signOutProfile");
      hooks.signedOut?.();
      return { ran: true };
    },
    removeProfile: async () => true,
    removeProfileSet: async (id: string) => {
      calls.push("removeProfileSet");
      const info = state.sets.find((entry) => entry.set.id === id) as ProfileSetInfo;
      const profiles = state.profiles.filter((entry) => entry.set === id);
      state.sets = state.sets.filter((entry) => entry.set.id !== id);
      state.profiles = state.profiles.filter((entry) => entry.set !== id);
      return { set: info.set, profiles };
    },
    verifyProfile: async () => ({ loggedIn: false, verifiedAt: AT }),
    profileObservationRoot: async () => undefined,
    inspectInstallations: async () => [],
  } as unknown as AgentRuntime;
  const sessions: PersonaSessions = {
    liveUnder: () => 1,
    stopUnder: async () => {
      calls.push("stopUnder");
      return { stopped: 1, remaining: 0 };
    },
    endLogins: async () => undefined,
    forgetUnder: () => undefined,
    signingIn: () => undefined,
    readable: () => undefined,
  };
  const index = {
    runtimeIdsByRoot: async () => new Map<string, string>(),
    record: () => ({ runtimes: [] }),
    retireEnrolled: async () => {
      calls.push("retireEnrolled");
      return {};
    },
    enrollRuntimes: async () => ({}),
    kindsByLayoutRoot: async () => new Map<string, string>(),
  } as unknown as IndexService;
  const profiles = new AgentProfileService({
    runtime,
    catalog: AGENT_CATALOG_READERS,
    index,
    supervisor: null,
    sessions,
    userRoot: root,
    home: "/Users/nobody",
    revealPath: () => null,
    now: () => new Date(AT),
    logger: createNoopLogger(),
  });
  const history = wireHistory(
    parts.options({ record, apply, client, marks: NO_MARKS, homes, profiles }),
  );
  const def = () => record.bulks().find((bulk) => bulk.id === "profile:work");
  return {
    record,
    store,
    faults,
    hooks,
    calls,
    profiles,
    work,
    history,
    refused,
    homes,
    state,
    def,
  };
}

describe("a profile's delete with its history, wired (S16 item 5)", () => {
  it("ends the profile's bulk in the record once its sessions stopped and it is unregistered: its store to delete, its roots out", async () => {
    const w = profileWiring();
    expect(w.def()?.store).toBe(w.store);
    await expect(w.profiles.deleteSet("work", "clear")).resolves.toEqual({
      deleted: true,
      stopped: 1,
      history: { state: "cleared", sessions: 3, bytes: 3000 },
    });
    expect(w.calls).toEqual([
      "retireProfile",
      "stopUnder",
      "signOutProfile",
      "removeProfileSet",
      "apply",
    ]);
    expect(w.def()).toBeUndefined();
    expect(w.record.record()?.delete).toContain(w.store);
    expect(w.record.roots().some((root) => root.set === "work")).toBe(false);
    expect(existsSync(w.work.dataRoot)).toBe(false);
  });

  it("a render refusal in the ending mode refuses the delete before anything: no account retired, no session stopped, nothing signed out or deleted", async () => {
    const w = profileWiring();
    w.homes.length = 0;
    expect(await refusalOf(w.profiles.deleteSet("work", "clear"))).toMatchObject({
      kind: "UNAVAILABLE",
      details: { service: "index", state: "clear-failed" },
    });
    expect(w.calls).toEqual([]);
    expect(w.state.profiles[0]?.retiredAt).toBeUndefined();
    expect(w.state.sets).toHaveLength(1);
    expect(existsSync(w.work.dataRoot)).toBe(true);
    expect(w.def()?.store).toBe(w.store);
  });

  // HR-V4 (vh-6, 2026-11-28; S16 item 5): the delete's own try passed, and the clear then fails before the record's
  // model took it (here rosetta's list, unread once the sign-outs ran). The profile is gone either way: a record that
  // kept reading its roots as a live profile's would name a folder deleted a moment later.
  it("a clear that fails at the end before the record took it ends the profile kept, said kept: its roots retired, its store kept", async () => {
    const w = profileWiring();
    w.hooks.signedOut = () => {
      w.faults.listFails = true;
    };
    await expect(w.profiles.deleteSet("work", "clear")).resolves.toEqual({
      deleted: true,
      stopped: 1,
      history: { state: "kept" },
    });
    expect(w.def()).toMatchObject({ store: w.store, retired: true });
    expect(w.record.record()?.delete ?? []).not.toContain(w.store);
    const roots = w.record.roots().filter((root) => root.set === "work");
    expect(roots.length).toBeGreaterThan(0);
    expect(roots.every((root) => root.retiredAt !== undefined)).toBe(true);
    expect(existsSync(w.work.dataRoot)).toBe(false);
  });

  it("a clear the record's model took, whose publish then failed, is never said kept: the model holds the clear and the next publish carries it", async () => {
    const w = profileWiring();
    w.faults.applyFails = 1;
    await expect(w.profiles.deleteSet("work", "clear")).resolves.toEqual({
      deleted: true,
      stopped: 1,
      history: { state: "unknown" },
    });
    expect(w.record.roots().some((root) => root.set === "work")).toBe(false);
    w.record.publish();
    expect(w.def()).toBeUndefined();
    expect(w.record.record()?.delete).toContain(w.store);
  });
});
