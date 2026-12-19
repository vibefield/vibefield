import fs, {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  AGENT_CATALOG_READERS,
  type BulkId,
  ComposeSparksHistoryClearResult,
  type SessionMarkFacts,
  type SessionTombFacts,
  type SparkRecord,
  type StoreSessionRow,
} from "@vibefield/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HistoryBulks } from "../src/history-bulks";
import type {
  BulkDef,
  BulkRecordPort,
  LiveRunsPort,
  MarksPort,
  ReloadOutcome,
  StoreClientPort,
} from "../src/history-ports";
import { placeOf } from "../src/index-sets";
import { RpcCallError } from "../src/native-link";
import { runOfClearedFile, SparkHistoryClear, sparksHolding } from "../src/spark-history-clear";
import { SparkTranscripts } from "../src/spark-transcripts";
import { profileHomes, type SparksHome } from "../src/store-homes";
import { SparkService, SparkStore } from "../src/tool-plane/sparks";
import { privateTempDir, restrictDirectory } from "./native-fs";

// HR-V4 (2026-11-26; S16 items 8 and 9, Q6) — clearing spark history: every spark run stopped first, or
// nothing is removed; the Sparks bulk cleared by S15.7's steps; each spark's own lines removed with its kept record
// left; each spark's record losing its session and gaining the clear's date, and nothing else. The sparks' records are
// the real signed store on a temp root; History's ports are fakes that record the order of every call.

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const CATALOG = AGENT_CATALOG_READERS;
const CC = "claude-code";
const CLAUDE = CATALOG.idForKind(CC) ?? "";
const AT = "2026-11-27T06:30:00.000Z";
/** the time the marks record stamps the tombs: its own clock, a little after the clear's (session-marks.ts'
 * `tombstone`), which the sparks' records take as the clear's date (HR-V4, 2026-11-27) */
const TOMBS_AT = "2026-11-27T06:30:00.005Z";
/** a spark hatched after the clear */
const AFTER = "2026-11-27T07:00:00.000Z";
const BEFORE = "2026-11-20T10:00:00.000Z";
const keyOf = (agent: string, session: string) => JSON.stringify([agent, session]);

const row = (session: string, cwd: string | null): StoreSessionRow => ({
  kind: CC,
  root: null,
  runtime_id: "rt-cc",
  native_session_id: session,
  session_id: `r-${session}`,
  cwd,
  first_at: null,
  last_at: null,
  bytes: null,
});

interface Setup {
  enrollment?: () => string;
  /** the sparks store's name in the record, or none yet */
  store?: string | null;
  listed?: StoreSessionRow[];
  /** runs live in the sparks' bulk before the stop, and those that will not stop */
  live?: string[];
  stubborn?: string[];
  settled?: boolean;
  split?: boolean;
  building?: boolean;
  /** the sparks' live marks (v1 in Vela's folder, c1 a crew in Orion's); false leaves This Mac's r1 alone */
  sparkMarks?: boolean;
  /** the Sparks clear's bound on the wakes under way */
  wakesWithinMs?: number;
  /** what the sparks' home does instead of the profile's (store-homes.ts) */
  home?: Partial<SparksHome>;
  /** a store folder of this name that rosetta serves as retired while the record names no sparks store (`store:
   * null`): a lost record not yet written again (HR-V4, 2026-11-28) */
  orphan?: string;
  /** store folders rosetta lists as retired beside the record's sparks store, each with its sessions; the delete
   * door deletes these alone (HR-V4, 2026-11-28) */
  retired?: Record<string, number>;
}

/** What History's half does wrong, when told (HR-V4, 2026-11-27). */
interface Faults {
  /** the try with the rows the clear would tombstone passes S1's bound (a try with none never meets it) */
  tryRefused: boolean;
  /** every try's answer, by S15.7's words as amended (2026-11-28): `not-read`, `unseeded`,
   * `bulk-unknown`, or a rule of the render's */
  tryAnswer?: { rule: string; message: string };
  tombsFail: boolean;
  clearFails: boolean;
  apply: "applied" | "rolled-back" | "throw";
}

function env(setup: Setup = {}) {
  const root = privateTempDir(join(tmpdir(), "vf-spark-history-clear-"));
  roots.push(root);
  const homes = join(root, "sparks");
  const home: SparksHome = { ...profileHomes(root).sparks, ...setup.home };
  const filesDir = home.files;
  const log: string[] = [];
  const sparkStore = new SparkStore({ home, keyPath: join(root, "sparks.key") });
  const clock = { at: BEFORE };
  const transcripts = new SparkTranscripts({
    home,
    keyPath: join(root, "spark-files.key"),
    now: () => new Date(clock.at),
  });
  /** one run's lines in a spark's folder of fieldd's, as fieldd writes them, the first of them at `at` */
  const runFile = (id: string, run: string, at: string) => {
    clock.at = at;
    expect(
      transcripts.append(id, run, { kind: "run", runtimeRunId: run, fresh: true }),
    ).toBeDefined();
  };
  const spark = (id: string, name: string, over: Partial<SparkRecord> = {}): SparkRecord => {
    const record: SparkRecord = {
      format: 1,
      id,
      name,
      face: { seed: 7 },
      agent: CLAUDE,
      profiles: ["native"],
      thinksUnder: "native",
      folder: join(homes, name.toLowerCase()),
      createdAt: BEFORE,
      updatedAt: BEFORE,
      turnedAt: BEFORE,
      session: { runtimeRunId: `run-${name.toLowerCase()}` },
      ...over,
    };
    mkdirSync(record.folder, { recursive: true });
    writeFileSync(join(record.folder, "CLAUDE.md"), `# ${name}\n`);
    sparkStore.write(record);
    return record;
  };
  const vela = spark("sp-vela0001", "Vela");
  const orion = spark("sp-orion002", "Orion");

  // fieldd's own folder of each spark: two runs' lines and its kept record; a deleted spark's folder with one run
  const kept = (id: string) => join(filesDir, id, "kept.json");
  for (const [id, runs] of [
    [vela.id, ["run-vela", "run-vela-2"]],
    [orion.id, ["run-orion"]],
    ["sp-gone0003", ["run-gone"]],
  ] as const) {
    // begun before the clear, as a run is that the clear finds
    for (const run of runs) runFile(id, run, BEFORE);
    writeFileSync(kept(id), `{"format":1,"id":"${id}","crews":[]}\n`);
    writeFileSync(join(filesDir, id, "notes.txt"), "not a run's file\n");
  }

  // History's half: the marks, the record, the stores, the runs
  const marks: SessionMarkFacts[] = [
    ...(setup.sparkMarks === false
      ? []
      : [
          {
            agent: CLAUDE,
            session: "v1",
            cwd: vela.folder,
            spark: vela.id,
            at: BEFORE,
            learned: "spawn",
            set: "native",
          },
          {
            agent: CLAUDE,
            session: "c1",
            cwd: join(orion.folder, "crew"),
            at: BEFORE,
            learned: "spawn",
            set: "native",
          },
        ]),
    { agent: CLAUDE, session: "r1", cwd: "/w/app", at: BEFORE, learned: "spawn", set: "native" },
  ];
  const faults: Faults = {
    tryRefused: false,
    tombsFail: false,
    clearFails: false,
    apply: "applied",
  };
  const tombs: SessionTombFacts[] = [];
  const hooks: {
    stopHeld?: Promise<void>;
    /** the sparks store's sessions are answered once this settles */
    sessionsHeld?: Promise<void>;
    wakes?: () => readonly Promise<unknown>[];
    /** the marks record does not answer for its tombs */
    tombsUnread?: boolean;
  } = {};
  const markPort: MarksPort = {
    live: () =>
      marks.filter(
        (m) => !tombs.some((t) => keyOf(t.agent, t.session) === keyOf(m.agent, m.session)),
      ),
    tombs: () => {
      if (hooks.tombsUnread) throw new Error("EIO: the marks record did not answer");
      return tombs;
    },
    isMarked: (agent, session) => marks.some((m) => m.agent === agent && m.session === session),
    tombstone: (rows, of) => {
      log.push(`tombstone ${of.bulk} ${of.store} ${rows.map((r) => r.session).join(",")}`);
      if (faults.tombsFail) throw new Error("ENOSPC: the marks record could not be made durable");
      for (const each of rows)
        tombs.push({ ...each, bulk: of.bulk, store: of.store, at: TOMBS_AT });
      return rows.length;
    },
  };
  // the store the record rosetta last took names (what `bulks()` reads, as the record's model reads what it wrote),
  // and the one a clear moved the model to, which a publish makes the record's
  let storeName = setup.store === undefined ? "sparks" : setup.store;
  let next: string | null = null;
  let deleted = "sparks";
  const retired = new Map(Object.entries(setup.retired ?? {}));
  const listed = setup.listed ?? [row("v1", vela.folder), row("v0", join(homes, "gone"))];
  const record: BulkRecordPort = {
    bulks: () => (storeName === null ? [] : [{ id: "sparks", store: storeName } satisfies BulkDef]),
    bringIn: () => {
      throw new Error("brought in");
    },
    clear: (bulk: BulkId) => {
      log.push(`clear ${bulk}`);
      if (faults.clearFails) throw new Error("fieldd died here");
      const deleting = storeName ?? "";
      // the next generation's name: `sparks`, then `sparks-g2`, `sparks-g3` …
      const generation = /-g(\d+)$/.exec(deleting)?.[1];
      next = `sparks-g${generation === undefined ? 2 : Number(generation) + 1}`;
      deleted = deleting;
      return { deleting, next };
    },
    endProfile: () => {
      throw new Error("a profile ended");
    },
    apply: async (): Promise<ReloadOutcome> => {
      log.push("apply");
      if (faults.apply === "throw") throw new Error("the record could not be written");
      if (faults.apply === "rolled-back")
        return { state: "rolled-back", reason: "rosetta refused the record" };
      if (next !== null) storeName = next;
      next = null;
      return {
        state: "applied",
        response: {
          format: 2,
          stores: [
            {
              name: deleted,
              change: "deleted",
              sessions: listed.length,
              bytes: 4096,
              removed: true,
            },
          ],
          selected: [],
          removed_sessions: 0,
        },
      };
    },
    members: (bulk) =>
      markPort
        .live()
        .filter((m) => placeOf(m, [homes], (agent) => CATALOG.kindFor(agent)) === bulk)
        .map(({ agent, session, set }) => ({
          agent,
          session,
          ...(set !== undefined ? { set } : {}),
        })),
    // I8: the sparks' store the record still lists, named by a tomb of the Sparks bulk; the tombs read from the
    // marks, as the record's model reads them (HR-V4, 2026-11-28)
    unfinished: () =>
      storeName !== null &&
      markPort.tombs().some((t) => t.bulk === "sparks" && t.store === storeName)
        ? [{ bulk: "sparks", store: storeName }]
        : [],
    wouldPublish: (bulk, rows) => {
      log.push(`wouldPublish ${bulk} ${rows.length}`);
      if (faults.tryAnswer !== undefined) return faults.tryAnswer;
      // as the record's model answers: a record that holds no store of the bulk (HR-V4, 2026-11-28)
      if (storeName === null)
        return { rule: "bulk-unknown", message: "the record holds no store of this bulk" };
      // S1's bound on the tombs is passed by the rows the clear would tombstone: the try before the stop has none
      // (HR-V4, 2026-11-28)
      return faults.tryRefused && rows.length > 0
        ? { rule: "bounds", message: "exclude.sessions holds 100001, over 100000" }
        : undefined;
    },
    // a retired store served while the record names no sparks store is a lost record not yet written again
    // (2026-11-28); every other setup holds a record it wrote
    written: () => setup.orphan === undefined,
  };
  const client: StoreClientPort = {
    stores: async () => {
      log.push("stores");
      return {
        format: 2,
        stores:
          storeName === null
            ? setup.orphan === undefined
              ? []
              : [
                  {
                    name: setup.orphan,
                    state: "retired",
                    named: false,
                    sources: [],
                    sessions: listed.length,
                    bytes: 4096,
                    canonical_ready: true,
                  },
                ]
            : [
                {
                  name: storeName,
                  state: setup.building ? "building" : "live",
                  named: true,
                  sources: [],
                  sessions: listed.length,
                  bytes: 4096,
                  canonical_ready: !setup.building,
                },
                ...[...retired].map(([name, sessions]) => ({
                  name,
                  state: "retired" as const,
                  named: false,
                  sources: [],
                  sessions,
                  bytes: sessions * 1000,
                  canonical_ready: true,
                })),
              ],
        split: setup.split ? { state: "running" } : null,
      };
    },
    storeSessions: async (name) => {
      log.push(`storeSessions ${name}`);
      await hooks.sessionsHeld;
      return listed;
    },
    reloadEnrollment: async () => {
      throw new Error("reloaded outside the record");
    },
    deleteStore: async (name) => {
      const sessions = retired.get(name);
      if (sessions === undefined) throw new Error("deleted outside the record");
      log.push(`deleteStore ${name}`);
      retired.delete(name);
      return { deleted: name, sessions, bytes: sessions * 1000, removed: true };
    },
  };
  let live = [...(setup.live ?? [])];
  const stubborn = new Set(setup.stubborn ?? []);
  const late: string[] = [];
  // the spark each run belongs to, as the runtime answers it (a crew's run in Orion's folder is Orion's)
  const sparkOf = (run: string) =>
    run.startsWith("run-vela") ? vela.id : run.startsWith("crew-orion") ? orion.id : undefined;
  const runs: LiveRunsPort = {
    settled: () => setup.settled ?? true,
    liveIn: (bulk) => (bulk === "sparks" ? live.map((runtimeRunId) => ({ runtimeRunId })) : []),
    stopIn: async (bulk) => {
      log.push(`stopIn ${bulk}`);
      await hooks.stopHeld;
      const before = live.length;
      live = live.filter((run) => stubborn.has(run));
      const left = [...live];
      live.push(...late);
      return {
        stopped: before - left.length,
        remaining: left.length,
        left: left.map((runtimeRunId) => {
          const spark = sparkOf(runtimeRunId);
          return { runtimeRunId, ...(spark !== undefined ? { spark } : {}) };
        }),
      };
    },
  };
  // History's bulks over these fakes: one per fieldd, so a restart is a new one over the same record and marks (its
  // runs as `over` says, where it says)
  const bulksOver = (over: Partial<LiveRunsPort> = {}) =>
    new HistoryBulks({
      ...(setup.enrollment && {
        managed: { enrollment: setup.enrollment, checkStorage: () => {} },
      }),
      record,
      client,
      census: async () => [],
      sparks: () => sparkStore.list(),
      homes: [homes],
      marks: markPort,
      runs: { ...runs, ...over },
      now: () => new Date(AT),
    });
  const bulks = bulksOver();
  const writes: string[] = [];
  const clearerOn = (over: HistoryBulks) =>
    new SparkHistoryClear({
      bulks: over,
      runs,
      store: {
        list: () => sparkStore.list(),
        clearHistory: (id, at) => {
          writes.push(id);
          log.push(`record ${id}`);
          return sparkStore.clearHistory(id, at);
        },
      },
      home,
      transcripts,
      wakes: () => hooks.wakes?.() ?? [],
      ...(setup.wakesWithinMs !== undefined ? { wakesWithinMs: setup.wakesWithinMs } : {}),
      now: () => new Date(AT),
    });
  const clearer = clearerOn(bulks);
  const files = () =>
    Object.fromEntries(
      readdirSync(filesDir)
        .filter((name) => name !== ".cleared")
        .sort()
        .map((id) => [id, readdirSync(join(filesDir, id)).sort()]),
    );
  /** what a clear moved aside and has not removed, as `<clear>/<spark>.<file>` */
  const asides = () =>
    existsSync(home.cleared)
      ? readdirSync(home.cleared, { recursive: true, withFileTypes: true })
          .filter((entry) => entry.isFile())
          .map((entry) => join(entry.parentPath, entry.name).slice(home.cleared.length + 1))
          .sort()
      : [];
  return {
    root,
    homes,
    home,
    transcripts,
    filesDir,
    asides,
    log,
    /** the record's model, for a publish that comes by another path */
    record,
    sparkStore,
    vela,
    orion,
    kept,
    clearer,
    files,
    tombs,
    writes,
    bulks,
    faults,
    hooks,
    /** a fieldd started again: History's bulks over the same record and marks, no Sparks clear built on them yet */
    bulksOver,
    /** the Sparks clear built on `over`, which registers the sparks' own half there */
    clearerOn,
    /** a spark's record written, with its home */
    addSpark: spark,
    runFile,
    /** a run the runtime starts between the stop and the look after it */
    lateRun: (run: string) => {
      late.push(run);
    },
    /** a run live in the sparks' bulk now */
    goLive: (run: string) => {
      live.push(run);
    },
  };
}

/** A spark's run files as they lie in its folder (not what a clear moved aside). */
const runFiles = (e: ReturnType<typeof env>) =>
  Object.fromEntries(
    Object.entries(e.files()).map(([id, names]) => [
      id,
      names.filter((name) => name.endsWith(".jsonl")),
    ]),
  );

const ticks = async (n = 10) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r));
};

/** A clear committed (its tombs durable) that did not finish (S16 items 2, 3 and 8 as amended,
 * 2026-11-28): I8 finishes it. */
const CLEARING = {
  kind: "UNAVAILABLE",
  retryable: false,
  details: { service: "index", state: "clearing" },
} as const;

/** A clear refused while History cannot yet list what it would remove, changing nothing (S15.7 as amended,
 * 2026-11-28): the Sparks clear's answer when the record names no sparks store, its early try's `bulk-unknown`. */
const READING = {
  kind: "UNAVAILABLE",
  retryable: true,
  details: { service: "index", state: "reading" },
} as const;

const refusedWith = async (work: Promise<unknown>) => {
  const error = await work.then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  expect(error).toBeInstanceOf(RpcCallError);
  const { kind, retryable, details } = error as RpcCallError;
  return { kind, retryable, details };
};

describe("clearing spark history (S16 item 8)", () => {
  it("requires a fresh confirmation if a wake changes enrollment before the stop", async () => {
    let revision = "first";
    const e = env({ enrollment: () => revision, live: ["wake"] });
    const { clearToken } = await e.bulks.sparks();
    e.hooks.wakes = () => [
      Promise.resolve().then(() => {
        revision = "second";
      }),
    ];
    expect(await refusedWith(e.clearer.clear(clearToken))).toEqual({
      kind: "PRECONDITION_FAILED",
      retryable: false,
      details: { reason: "stale-confirmation" },
    });
    expect(e.log).not.toContain("stopIn sparks");
    expect(e.writes).toEqual([]);
    const next = await e.bulks.sparks();
    await e.clearer.clear(next.clearToken);
    expect(e.log).toContain("stopIn sparks");
  });

  // Changed in the open (HR-V4, 2026-11-27): the sparks' own half (each spark's lines moved aside,
  // then its record) runs as soon as the tombs are durable, before the record changes, so no spark keeps the session
  // a committed clear tombstoned while its publish is refused or never reached; the aside lines go once published.
  it("stops the sparks' runs first, then History's steps; each spark's own lines and record go once the tombs are durable, before the record changes", async () => {
    const e = env({ live: ["run-vela", "crew-orion-1"] });
    const answer = await e.clearer.clear();
    expect(ComposeSparksHistoryClearResult.parse(answer)).toEqual(answer);
    expect(answer).toEqual({ cleared: { conversations: 2, bytes: 4096 }, sparks: 2, stopped: 2 });
    // Changed in the open (HR-V4, 2026-11-28; S15.7 as amended): the record is tried with no
    // rows among the refusals, before the stop, then again with the rows before the tombs.
    expect(e.log.slice(0, 6)).toEqual([
      "stores",
      "wouldPublish sparks 0",
      "stopIn sparks",
      "storeSessions sparks",
      "wouldPublish sparks 3",
      // what the store holds (v1, v0) with the sparks' live marks (v1, and the crew's c1 in a spark's folder); This
      // Mac's r1 is no spark's and stays
      "tombstone sparks sparks v1,v0,c1",
    ]);
    // then each spark's record, in the store's own order, and only then the record cleared and applied
    expect(e.log.slice(6, 8).sort()).toEqual(
      [`record ${e.orion.id}`, `record ${e.vela.id}`].sort(),
    );
    expect(e.log.slice(8)).toEqual(["clear sparks", "apply"]);
    // the lines are gone, and so is the folder they were moved aside into
    expect(e.files()[e.vela.id]).toEqual(["kept.json", "notes.txt"]);
    expect(readdirSync(e.home.cleared)).toEqual([]);
  });

  it("History's half refused after the stop (the try, or tombs that cannot be made durable) is clear-failed and moves nothing: every run file, session and date as it was", async () => {
    for (const fault of ["tryRefused", "tombsFail"] as const) {
      const e = env({ live: ["run-vela"] });
      e.faults[fault] = true;
      const filesBefore = e.files();
      expect(await refusedWith(e.clearer.clear()), fault).toEqual({
        kind: "UNAVAILABLE",
        retryable: true,
        details: { service: "index", state: "clear-failed" },
      });
      // the runs were stopped: the refusal came after
      expect(e.log, fault).toContain("stopIn sparks");
      expect(e.tombs, fault).toEqual([]);
      expect(
        e.log.filter((line) => /^(record|clear|apply)/.test(line)),
        fault,
      ).toEqual([]);
      expect(e.files(), fault).toEqual(filesBefore);
      for (const spark of [e.vela, e.orion]) {
        expect(e.sparkStore.get(spark.id)?.session, fault).toEqual(spark.session);
        expect(e.sparkStore.get(spark.id)?.historyClearedAt, fault).toBeUndefined();
      }
    }
  });

  it("a clear committed and not published (rosetta refused the record, the record not written, the record not cleared) answers clearing and keeps no spark's session; I8 then finishes it, the lines included, and leaves a conversation begun since", async () => {
    for (const fault of ["rolled-back", "throw", "clearFails"] as const) {
      const e = env();
      if (fault === "clearFails") e.faults.clearFails = true;
      else e.faults.apply = fault;
      // committed: clearing, never clear-failed (changed in the open, HR-V4 2026-11-28)
      expect(await refusedWith(e.clearer.clear()), fault).toEqual(CLEARING);
      // committed: the tombs stand, every spark's session is dropped and its date set, the lines are out of reach
      expect(
        e.tombs.map((t) => t.session),
        fault,
      ).toEqual(["v1", "v0", "c1"]);
      for (const spark of [e.vela, e.orion]) {
        expect(e.sparkStore.get(spark.id)?.session, fault).toBeUndefined();
        expect(e.sparkStore.get(spark.id)?.historyClearedAt, fault).toBe(TOMBS_AT);
      }
      expect(runFiles(e), fault).toEqual({
        "sp-gone0003": [],
        [e.orion.id]: [],
        [e.vela.id]: [],
      });
      // Vela is woken: a new conversation, its own run file, after the clear
      const vela = e.sparkStore.get(e.vela.id) as SparkRecord;
      e.sparkStore.write({ ...vela, session: { runtimeRunId: "run-new" } });
      e.runFile(e.vela.id, "run-new", AFTER);
      // the next ready: History's half finished, the aside lines removed, the new conversation left as it is
      e.faults.apply = "applied";
      e.faults.clearFails = false;
      expect(await e.bulks.finishInterrupted(), fault).toEqual([
        { bulk: "sparks", store: "sparks" },
      ]);
      expect(e.files(), fault).toEqual({
        "sp-gone0003": ["kept.json", "notes.txt"],
        [e.orion.id]: ["kept.json", "notes.txt"],
        [e.vela.id]: ["kept.json", "notes.txt", "run-new.jsonl"],
      });
      expect(e.sparkStore.get(e.vela.id)?.session, fault).toEqual({ runtimeRunId: "run-new" });
      expect(e.sparkStore.get(e.vela.id)?.historyClearedAt, fault).toBe(TOMBS_AT);
    }
  });

  // HR-V4 (2026-11-27): I8 stops no run, so its finish of a Sparks clear leaves a spark hatched after the clear, a
  // spark talking now, and the run files a deleted spark wrote after the clear. Before, each was taken for a spark the
  // clear had not recorded: its session dropped, its date set before its birth, its lines moved from under its run.
  it("I8's finish of a committed Sparks clear leaves a spark hatched since, a spark talking now, and a deleted spark's lines written since", async () => {
    for (const fault of ["rolled-back", "throw", "clearFails"] as const) {
      const e = env();
      if (fault === "clearFails") e.faults.clearFails = true;
      else e.faults.apply = fault;
      // committed: clearing, never clear-failed (changed in the open, HR-V4 2026-11-28)
      expect(await refusedWith(e.clearer.clear()), fault).toEqual(CLEARING);
      // the clear has answered: hatches and wakes go on. Nova is hatched and talks
      const nova = e.addSpark("sp-nova0004", "Nova", {
        createdAt: AFTER,
        updatedAt: AFTER,
        turnedAt: null,
        session: { runtimeRunId: "run-nova" },
      });
      e.runFile(nova.id, "run-nova", AFTER);
      // Orion's record never said the clear (its write failed), and Orion is woken and talking now
      const { historyClearedAt: _h, ...orion } = e.sparkStore.get(e.orion.id) as SparkRecord;
      e.sparkStore.write({ ...orion, session: { runtimeRunId: "run-orion-live" } });
      e.runFile(e.orion.id, "run-orion-live", AFTER);
      e.goLive("run-orion-live");
      // a spark hatched after the clear and deleted since left its lines
      e.runFile("sp-late0005", "run-late", AFTER);
      e.faults.apply = "applied";
      e.faults.clearFails = false;
      expect(await e.bulks.finishInterrupted(), fault).toEqual([
        { bulk: "sparks", store: "sparks" },
      ]);
      expect(e.sparkStore.get(nova.id)?.session, fault).toEqual({ runtimeRunId: "run-nova" });
      expect(e.sparkStore.get(nova.id)?.historyClearedAt, fault).toBeUndefined();
      expect(e.sparkStore.get(e.orion.id)?.session, fault).toEqual({
        runtimeRunId: "run-orion-live",
      });
      expect(e.sparkStore.get(e.orion.id)?.historyClearedAt, fault).toBeUndefined();
      // the finish ran (the aside folders are gone) and moved none of the lines written since
      expect(e.files(), fault).toEqual({
        "sp-gone0003": ["kept.json", "notes.txt"],
        "sp-late0005": ["run-late.jsonl"],
        [nova.id]: ["run-nova.jsonl"],
        [e.orion.id]: ["kept.json", "notes.txt", "run-orion-live.jsonl"],
        [e.vela.id]: ["kept.json", "notes.txt"],
      });
    }
  });

  it("a fieldd that died between the tombs and the sparks' own half: I8 drops each session at the tombs' date and removes the lines before it publishes", async () => {
    const e = env();
    const TOMBED = "2026-11-27T06:00:00.000Z";
    // the Sparks clear's tombs stand; nothing of the sparks' own half ran
    e.tombs.push(
      { agent: CLAUDE, session: "v1", bulk: "sparks", store: "sparks", at: TOMBED },
      { agent: CLAUDE, session: "c1", bulk: "sparks", store: "sparks", at: TOMBED },
    );
    expect(await e.bulks.finishInterrupted()).toEqual([{ bulk: "sparks", store: "sparks" }]);
    expect(e.log.filter((line) => /^(record|clear|apply)/.test(line)).slice(-2)).toEqual([
      "clear sparks",
      "apply",
    ]);
    expect(e.log.filter((line) => line.startsWith("record")).sort()).toEqual(
      [`record ${e.orion.id}`, `record ${e.vela.id}`].sort(),
    );
    for (const spark of [e.vela, e.orion]) {
      expect(e.sparkStore.get(spark.id)?.session).toBeUndefined();
      expect(e.sparkStore.get(spark.id)?.historyClearedAt).toBe(TOMBED);
    }
    expect(e.files()).toEqual({
      "sp-gone0003": ["kept.json", "notes.txt"],
      [e.orion.id]: ["kept.json", "notes.txt"],
      [e.vela.id]: ["kept.json", "notes.txt"],
    });
  });

  it("drops each spark's session and sets the clear's date in one signed write; nothing else of the record moves", async () => {
    const e = env();
    const before = e.sparkStore.get(e.vela.id);
    await e.clearer.clear();
    const after = e.sparkStore.get(e.vela.id);
    expect(after?.session).toBeUndefined();
    expect(after?.historyClearedAt).toBe(TOMBS_AT);
    const { session: _s, ...was } = before as SparkRecord;
    const { historyClearedAt: _h, ...is } = after as SparkRecord;
    expect(is).toEqual(was);
    expect(after?.updatedAt).toBe(BEFORE);
  });

  it("removes every spark's run files, a deleted spark's too, and leaves its kept record, its other files and its home", async () => {
    const e = env();
    const keptBefore = readFileSync(e.kept(e.vela.id), "utf8");
    await e.clearer.clear();
    expect(e.files()).toEqual({
      "sp-gone0003": ["kept.json", "notes.txt"],
      [e.orion.id]: ["kept.json", "notes.txt"],
      [e.vela.id]: ["kept.json", "notes.txt"],
    });
    expect(readFileSync(e.kept(e.vela.id), "utf8")).toBe(keptBefore);
    expect(readFileSync(join(e.vela.folder, "CLAUDE.md"), "utf8")).toBe("# Vela\n");
  });

  it("a run that will not stop refuses the whole clear, its sparks counted once each, and removes nothing: files, records, store", async () => {
    const e = env({
      live: ["run-vela", "run-vela-x", "crew-orion-1", "stray-1"],
      stubborn: ["run-vela", "run-vela-x", "crew-orion-1", "stray-1"],
    });
    const filesBefore = e.files();
    expect(await refusedWith(e.clearer.clear())).toEqual({
      kind: "UNAVAILABLE",
      retryable: true,
      // four runs would not stop: Vela's two count once, the crew's run in Orion's folder counts as Orion, and the run
      // that names no spark counts one of its own (S16 item 8 as amended)
      details: { service: "compose", state: "sparks-running", remaining: 4, sparks: 3 },
    });
    // the record tried with no rows before the stop (changed in the open, HR-V4 2026-11-28)
    expect(e.log).toEqual(["stores", "wouldPublish sparks 0", "stopIn sparks"]);
    expect(e.tombs).toEqual([]);
    expect(e.files()).toEqual(filesBefore);
    expect(e.sparkStore.get(e.vela.id)?.session).toEqual({ runtimeRunId: "run-vela" });
    expect(e.sparkStore.get(e.vela.id)?.historyClearedAt).toBeUndefined();
  });

  it("a run that began after the stop refuses the clear too, counted as a spark of its own", async () => {
    const e = env({ live: ["run-vela"] });
    // the runtime starts a run between the stop and the look after it
    e.lateRun("run-late");
    expect((await refusedWith(e.clearer.clear())).details).toEqual({
      service: "compose",
      state: "sparks-running",
      remaining: 1,
      sparks: 1,
    });
    expect(e.tombs).toEqual([]);
  });

  // HR-V4 (2026-11-28): the look after the stop was the last one, before History's half awaited every page of the
  // sparks' store. A spark's session resumed through another door in that window (one the wake's wait does not hold)
  // was tombstoned, its lines moved from under its run and its session dropped.
  it("a spark run that goes live while the store's sessions are read refuses the clear too, before the try and any tomb: files, records and store as they were", async () => {
    const e = env({ live: ["run-vela"] });
    let release = () => {};
    e.hooks.sessionsHeld = new Promise<void>((resolve) => {
      release = resolve;
    });
    const filesBefore = e.files();
    const clearing = e.clearer.clear();
    while (!e.log.includes("storeSessions sparks")) await ticks(1);
    e.goLive("run-orion");
    release();
    expect(await refusedWith(clearing)).toEqual({
      kind: "UNAVAILABLE",
      retryable: true,
      details: { service: "compose", state: "sparks-running", remaining: 1, sparks: 1 },
    });
    // the record tried with no rows before the stop (changed in the open, HR-V4 2026-11-28); never with the rows
    expect(e.log).toEqual([
      "stores",
      "wouldPublish sparks 0",
      "stopIn sparks",
      "storeSessions sparks",
    ]);
    expect(e.tombs).toEqual([]);
    expect(e.files()).toEqual(filesBefore);
    for (const spark of [e.vela, e.orion]) {
      expect(e.sparkStore.get(spark.id)?.session).toEqual(spark.session);
      expect(e.sparkStore.get(spark.id)?.historyClearedAt).toBeUndefined();
    }
  });

  it("sparksHolding: the different sparks named, plus one for each run that names none", () => {
    expect(sparksHolding([])).toBe(0);
    expect(
      sparksHolding([{ spark: "sp-a00000" }, { spark: "sp-a00000" }, { spark: "sp-b00000" }]),
    ).toBe(2);
    expect(sparksHolding([{ spark: "sp-a00000" }, {}, {}])).toBe(3);
  });

  it("refuses splitting and reading as every clear does, before it stops a run, and removes nothing", async () => {
    for (const [setup, state] of [
      [{ split: true }, "splitting"],
      [{ building: true }, "reading"],
      [{ settled: false }, "reading"],
    ] as const) {
      const e = env({ ...setup, live: ["run-vela"] });
      const filesBefore = e.files();
      expect((await refusedWith(e.clearer.clear())).details, state).toEqual({
        service: "index",
        state,
      });
      expect(e.log, state).toEqual(["stores"]);
      expect(e.files(), state).toEqual(filesBefore);
      expect(e.sparkStore.get(e.vela.id)?.session, state).toEqual({ runtimeRunId: "run-vela" });
    }
  });

  // HR-V4 (2026-11-28; S15.7 as amended): the Sparks clear tries its record among its refusals,
  // before it stops anything. A refusal that needs no rows (a source the sparks' store takes in by folder not read
  // now, a lost record not seeded yet) was met only by the try with the rows, after every spark's run was stopped.
  it("tries its record before any stop: refused there it stops no run and changes nothing; `not-read`, `unseeded` and `bulk-unknown` are reading, a rule of the render's clear-failed", async () => {
    for (const [rule, state] of [
      ["not-read", "reading"],
      ["unseeded", "reading"],
      ["bulk-unknown", "reading"],
      ["I7", "clear-failed"],
    ] as const) {
      const e = env({ live: ["run-vela"] });
      e.faults.tryAnswer = { rule, message: `the try answered ${rule}` };
      const filesBefore = e.files();
      expect(await refusedWith(e.clearer.clear()), rule).toEqual({
        kind: "UNAVAILABLE",
        retryable: true,
        details: { service: "index", state },
      });
      // tried with no rows, and nothing after it: no stop, no read of the store, no tomb
      expect(e.log, rule).toEqual(["stores", "wouldPublish sparks 0"]);
      expect(e.tombs, rule).toEqual([]);
      expect(e.writes, rule).toEqual([]);
      expect(e.files(), rule).toEqual(filesBefore);
      expect(e.sparkStore.get(e.vela.id)?.session, rule).toEqual({ runtimeRunId: "run-vela" });
      for (const spark of [e.vela, e.orion])
        expect(e.sparkStore.get(spark.id)?.historyClearedAt, rule).toBeUndefined();
    }
  });

  // Changed in the open (HR-V4, 2026-11-27): this row had the sparks' live marks v1 and c1 with no
  // sparks store, and asserted no tomb; the next render would have made the store with v1 and c1 in it, reading back
  // what was just cleared. With no store and the sparks' sessions marked, the clear is refused `reading` before the
  // stop, before its early try; with none marked the early try refuses it the same way (the row after).
  it("with no sparks store yet and the sparks' sessions marked, refused reading before any stop, changing nothing", async () => {
    const e = env({ store: null, live: ["run-vela"] });
    const filesBefore = e.files();
    expect(await refusedWith(e.clearer.clear())).toEqual({
      kind: "UNAVAILABLE",
      retryable: true,
      details: { service: "index", state: "reading" },
    });
    expect(e.log).toEqual(["stores"]);
    expect(e.tombs).toEqual([]);
    expect(e.files()).toEqual(filesBefore);
    expect(e.sparkStore.get(e.vela.id)?.session).toEqual({ runtimeRunId: "run-vela" });
  });

  // Changed in the open (HR-V4, 2026-11-28; S15.7 as amended): with no sparks store
  // and no spark's session marked this row asserted an answer of 0 conversations, every spark's session dropped and
  // its lines removed. The Sparks clear now asks its early try with no condition; the record names no store of the
  // Sparks bulk, so the try answers `bulk-unknown`, which the Sparks clear answers `reading`, and nothing is stopped,
  // written or moved. Such a clear wrote no tomb, so nothing committed it and nothing could finish a part of it.
  it("with no sparks store yet and no spark's session marked, the early try refuses reading before any stop: no record written, no line moved", async () => {
    const e = env({ store: null, sparkMarks: false, live: ["run-vela"] });
    const filesBefore = e.files();
    expect(await refusedWith(e.clearer.clear())).toEqual(READING);
    expect(e.log).toEqual(["stores", "wouldPublish sparks 0"]);
    expect(e.tombs).toEqual([]);
    expect(e.writes).toEqual([]);
    expect(e.files()).toEqual(filesBefore);
    expect(e.bulks.clearing("sparks")).toBe(false);
    expect(e.bulks.sparksUnfinishedAt()).toBeUndefined();
    for (const spark of [e.vela, e.orion]) {
      expect(e.sparkStore.get(spark.id)?.session).toEqual(spark.session);
      expect(e.sparkStore.get(spark.id)?.historyClearedAt).toBeUndefined();
    }
  });

  // Changed in the open (HR-V4, 2026-11-28; S15.7 as amended): the three rows below held the half of a Sparks clear
  // that wrote no tomb (the record names no sparks store), which wrote each spark's record and then moved its lines,
  // and answered a part it could not do `compose`/`records-unreadable`, retryable, which the window read as "Couldn't
  // clear. Nothing was removed." while other sparks' records were written and their lines removed. With the early try
  // asked always that half is gone: each world it was proven in is now refused `reading` by the try, before the stop
  // and before the sparks, their records or their lines are touched, so no part of it is ever done.
  it("with no sparks store in the record, a spark's record the disk will not take is never reached: refused reading before any stop, no spark's session or line touched", async () => {
    const e = env({ store: null, sparkMarks: false });
    const filesBefore = e.files();
    const real = e.sparkStore.clearHistory.bind(e.sparkStore);
    e.sparkStore.clearHistory = (id, at) => {
      if (id === e.vela.id) throw new Error("ENOSPC: no space left on device");
      return real(id, at);
    };
    expect(await refusedWith(e.clearer.clear())).toEqual(READING);
    expect(e.log).toEqual(["stores", "wouldPublish sparks 0"]);
    expect(e.tombs).toEqual([]);
    expect(e.writes).toEqual([]);
    expect(e.files()).toEqual(filesBefore);
    expect(e.bulks.clearing("sparks")).toBe(false);
    expect(e.bulks.sparksUnfinishedAt()).toBeUndefined();
    for (const spark of [e.vela, e.orion]) {
      expect(e.sparkStore.get(spark.id)?.session).toEqual(spark.session);
      expect(e.sparkStore.get(spark.id)?.historyClearedAt).toBeUndefined();
    }
  });

  it("with no sparks store in the record and the sparks unread: refused reading before any stop; the sparks are not asked, no record written and no line moved", async () => {
    const e = env({ store: null, sparkMarks: false });
    const filesBefore = e.files();
    const real = e.sparkStore.list.bind(e.sparkStore);
    let fail = true;
    let asked = 0;
    e.sparkStore.list = () => {
      asked += 1;
      if (fail) throw new Error("EIO: the sparks could not be read");
      return real();
    };
    expect(await refusedWith(e.clearer.clear())).toEqual(READING);
    fail = false;
    expect(asked).toBe(0);
    expect(e.log).toEqual(["stores", "wouldPublish sparks 0"]);
    expect(e.tombs).toEqual([]);
    expect(e.writes).toEqual([]);
    expect(e.files()).toEqual(filesBefore);
    expect(e.bulks.clearing("sparks")).toBe(false);
    for (const spark of [e.vela, e.orion]) {
      expect(e.sparkStore.get(spark.id)?.session).toEqual(spark.session);
      expect(e.sparkStore.get(spark.id)?.historyClearedAt).toBeUndefined();
    }
  });

  it("with no sparks store in the record and lines it could not move aside: refused reading before any stop, every spark's record and line as it was", async () => {
    const e = env({ store: null, sparkMarks: false });
    const filesBefore = e.files();
    const vela = join(e.filesDir, e.vela.id);
    const restore = restrictDirectory(vela, 0o555);
    try {
      expect(await refusedWith(e.clearer.clear())).toEqual(READING);
    } finally {
      restore();
    }
    expect(e.log).toEqual(["stores", "wouldPublish sparks 0"]);
    expect(e.writes).toEqual([]);
    expect(e.files()).toEqual(filesBefore);
    expect(e.bulks.clearing("sparks")).toBe(false);
    for (const spark of [e.vela, e.orion]) {
      expect(e.sparkStore.get(spark.id)?.session).toEqual(spark.session);
      expect(e.sparkStore.get(spark.id)?.historyClearedAt).toBeUndefined();
    }
  });

  // HR-V4 (2026-11-28): the record names no sparks store and its try stands (a record port that answers no
  // refusal for a bulk it holds no store of). There is no store to read: such a clear is refused `reading` as
  // `bulk-unknown` is, before any stop, and nothing of the sparks is touched.
  it("with no sparks store in the record and a try that stands, still refused reading before any stop: no clear runs with no store to tomb", async () => {
    const e = env({ store: null, sparkMarks: false, live: ["run-vela"] });
    e.record.wouldPublish = (bulk, rows) => {
      e.log.push(`wouldPublish ${bulk} ${rows.length}`);
      return undefined;
    };
    const filesBefore = e.files();
    expect(await refusedWith(e.clearer.clear())).toEqual(READING);
    expect(e.log).toEqual(["stores", "wouldPublish sparks 0"]);
    expect(e.tombs).toEqual([]);
    expect(e.writes).toEqual([]);
    expect(e.files()).toEqual(filesBefore);
    expect(e.sparkStore.get(e.vela.id)?.session).toEqual({ runtimeRunId: "run-vela" });
  });

  // HR-V4 (2026-11-28): while a lost record is not yet written again it names no sparks store, and rosetta serves the
  // sparks' store as retired. With no spark's session marked the clear found "nothing in History", dropped every
  // spark's session, removed its lines and answered done with 0 conversations; the record's first publish then named
  // that store again, with every conversation still in it.
  it("with no sparks store in the record while rosetta serves a retired store of the sparks' name, refused reading before any stop, changing nothing: History's half is not nothing", async () => {
    for (const orphan of ["sparks", "sparks-g4"]) {
      const e = env({ store: null, sparkMarks: false, orphan, live: ["run-vela"] });
      const filesBefore = e.files();
      expect(await refusedWith(e.clearer.clear()), orphan).toEqual({
        kind: "UNAVAILABLE",
        retryable: true,
        details: { service: "index", state: "reading" },
      });
      expect(e.log, orphan).toEqual(["stores"]);
      expect(e.tombs, orphan).toEqual([]);
      expect(e.files(), orphan).toEqual(filesBefore);
      expect(e.sparkStore.get(e.vela.id)?.session, orphan).toEqual({ runtimeRunId: "run-vela" });
      expect(e.sparkStore.get(e.orion.id)?.historyClearedAt, orphan).toBeUndefined();
    }
    // A retired store whose name only looks like the sparks' is no store of the Sparks bulk, so this refusal lets it
    // by; the record still names no sparks store, and the early try refuses `reading` (changed in the open,
    // 2026-11-28, S15.7 as amended: this phase answered 0 conversations and removed every spark's lines)
    const e = env({ store: null, sparkMarks: false, orphan: "sparks-old" });
    const filesBefore = e.files();
    expect(await refusedWith(e.clearer.clear())).toEqual(READING);
    expect(e.log).toEqual(["stores", "wouldPublish sparks 0"]);
    expect(e.writes).toEqual([]);
    expect(e.files()).toEqual(filesBefore);
  });

  // HR-V4 (2026-11-28; S16 items 2 and 8 as amended): a clear published with a spark's lines
  // left in place answered `compose`/`records-unreadable`; from the tombs on a clear that does not finish answers
  // `clearing`, and the next clear moves what was left.
  it("lines it could not move aside, the record published all the same: answered clearing, every spark's session dropped; the next clear moves what was left", async () => {
    const e = env();
    // Inject the exact failure. A permission change is not a reliable
    // way to keep a file where it is for every Windows test token.
    const original = fs.renameSync;
    const move = vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
      if (String(to).startsWith(e.home.cleared) && String(from).includes(e.vela.id))
        throw Object.assign(new Error("EACCES"), { code: "EACCES" });
      original(from, to);
    });
    try {
      syncBuiltinESMExports();
      expect(await refusedWith(e.clearer.clear())).toEqual(CLEARING);
    } finally {
      move.mockRestore();
      syncBuiltinESMExports();
    }
    expect(e.log.filter((line) => /^(clear|apply)/.test(line))).toEqual(["clear sparks", "apply"]);
    for (const spark of [e.vela, e.orion]) {
      expect(e.sparkStore.get(spark.id)?.session).toBeUndefined();
      expect(e.sparkStore.get(spark.id)?.historyClearedAt).toBe(TOMBS_AT);
    }
    expect(runFiles(e)[e.vela.id]).toEqual(["run-vela-2.jsonl", "run-vela.jsonl"]);
    // one folder's failure keeps no other spark's lines
    expect(runFiles(e)[e.orion.id]).toEqual([]);
    await e.clearer.clear();
    expect(runFiles(e)[e.vela.id]).toEqual([]);
  });

  // HR-V4 (2026-11-28): the record names the sparks' store and the store lists nothing, and no live mark is the
  // sparks' (after any Sparks clear, until a spark talks again): the plan tombs nothing and no tomb is written, so
  // nothing commits the clear and I8 has nothing to finish. The sparks' own half still ran as if committed: every
  // spark's lines moved aside first, then the records, and a record the disk would not take held the publish and
  // answered `clearing`. That spark kept its session, and the next ready removed its lines.
  it("a clear whose store lists nothing writes no tomb: a spark's record the disk will not take keeps that spark's session and its lines together, the others are cleared and the record published; answered clearing, and the next clear finishes it", async () => {
    const e = env({ listed: [], sparkMarks: false });
    const real = e.sparkStore.clearHistory.bind(e.sparkStore);
    let fail = true;
    e.sparkStore.clearHistory = (id, at) => {
      if (fail && id === e.vela.id) throw new Error("ENOSPC: no space left on device");
      return real(id, at);
    };
    expect(await refusedWith(e.clearer.clear())).toEqual(CLEARING);
    // no tomb: the store listed nothing and no live mark is the sparks'
    expect(e.tombs).toEqual([]);
    expect(e.log.some((line) => line.startsWith("tombstone"))).toBe(false);
    // each spark's record before its lines; Vela's, refused, keeps her session and her lines
    expect(e.sparkStore.get(e.vela.id)?.session).toEqual({ runtimeRunId: "run-vela" });
    expect(e.sparkStore.get(e.vela.id)?.historyClearedAt).toBeUndefined();
    expect(runFiles(e)[e.vela.id]).toEqual(["run-vela-2.jsonl", "run-vela.jsonl"]);
    // Orion's record says the clear (its own time: no tomb gave one) and his lines are gone, a deleted spark's too
    expect(e.sparkStore.get(e.orion.id)?.session).toBeUndefined();
    expect(e.sparkStore.get(e.orion.id)?.historyClearedAt).toBe(AT);
    expect(e.files()[e.orion.id]).toEqual(["kept.json", "notes.txt"]);
    expect(e.files()["sp-gone0003"]).toEqual(["kept.json", "notes.txt"]);
    // no tomb names a session a spark could revive, so the record is published all the same
    expect(e.log.filter((line) => /^(clear|apply)/.test(line))).toEqual(["clear sparks", "apply"]);
    // nothing reads the clear as under way or unfinished, and I8 has nothing to finish: Vela as she was
    expect(e.bulks.clearing("sparks")).toBe(false);
    expect(e.bulks.sparksUnfinishedAt()).toBeUndefined();
    expect((await e.bulks.list()).bulks.find((bulk) => bulk.id === "sparks")?.state).toBe("kept");
    expect(await e.bulks.finishInterrupted()).toEqual([]);
    expect(runFiles(e)[e.vela.id]).toEqual(["run-vela-2.jsonl", "run-vela.jsonl"]);
    expect(e.sparkStore.get(e.vela.id)?.session).toEqual({ runtimeRunId: "run-vela" });
    // the disk back: the next clear finishes Vela
    fail = false;
    expect(await e.clearer.clear()).toEqual({
      cleared: { conversations: 0, bytes: 4096 },
      sparks: 2,
      stopped: 0,
    });
    expect(e.sparkStore.get(e.vela.id)?.session).toBeUndefined();
    expect(e.sparkStore.get(e.vela.id)?.historyClearedAt).toBe(AT);
    expect(e.files()[e.vela.id]).toEqual(["kept.json", "notes.txt"]);
  });

  // HR-V4 (2026-11-28): with no tomb and the sparks unread, the own half moved every spark's lines aside all the same
  // and wrote no record, and the next ready removed them while every spark kept its session.
  it("a clear whose store lists nothing and the sparks unread: refused clear-failed, retryable, before anything changed: no record written, no line moved, nothing published", async () => {
    const e = env({ listed: [], sparkMarks: false });
    const filesBefore = e.files();
    const real = e.sparkStore.list.bind(e.sparkStore);
    let fail = true;
    e.sparkStore.list = () => {
      if (fail) throw new Error("EIO: the sparks could not be read");
      return real();
    };
    expect(await refusedWith(e.clearer.clear())).toEqual({
      kind: "UNAVAILABLE",
      retryable: true,
      details: { service: "index", state: "clear-failed" },
    });
    fail = false;
    expect(e.tombs).toEqual([]);
    expect(e.writes).toEqual([]);
    expect(e.log.filter((line) => /^(record|clear|apply)/.test(line))).toEqual([]);
    expect(e.files()).toEqual(filesBefore);
    for (const spark of [e.vela, e.orion]) {
      expect(e.sparkStore.get(spark.id)?.session).toEqual(spark.session);
      expect(e.sparkStore.get(spark.id)?.historyClearedAt).toBeUndefined();
    }
    expect(await e.bulks.finishInterrupted()).toEqual([]);
    expect(e.files()).toEqual(filesBefore);
  });

  // HR-V4 (2026-11-28): the same clear, its own half done and its record not published (thrown, or refused): no tomb
  // stands, so I8 has nothing to finish and the next publish carries the record's clear; every spark's record says
  // the clear, and the next ready lets the lines it moved aside go.
  it("a clear whose store lists nothing and whose record is not published: answered clearing, every spark's record written; nothing is unfinished, and the next ready removes the lines it moved aside", async () => {
    for (const fault of ["throw", "rolled-back"] as const) {
      const e = env({ listed: [], sparkMarks: false });
      e.faults.apply = fault;
      expect(await refusedWith(e.clearer.clear()), fault).toEqual(CLEARING);
      expect(e.tombs, fault).toEqual([]);
      expect(
        e.log.filter((line) => /^(clear|apply)/.test(line)),
        fault,
      ).toEqual(["clear sparks", "apply"]);
      for (const spark of [e.vela, e.orion]) {
        expect(e.sparkStore.get(spark.id)?.session, fault).toBeUndefined();
        expect(e.sparkStore.get(spark.id)?.historyClearedAt, fault).toBe(AT);
      }
      expect(runFiles(e), fault).toEqual({ "sp-gone0003": [], [e.orion.id]: [], [e.vela.id]: [] });
      expect(e.bulks.clearing("sparks"), fault).toBe(false);
      expect(e.bulks.sparksUnfinishedAt(), fault).toBeUndefined();
      expect(await e.bulks.finishInterrupted(), fault).toEqual([]);
      expect(e.files(), fault).toEqual({
        "sp-gone0003": ["kept.json", "notes.txt"],
        [e.orion.id]: ["kept.json", "notes.txt"],
        [e.vela.id]: ["kept.json", "notes.txt"],
      });
    }
  });

  it("a clear whose store lists nothing answers done with no conversation: each spark's record says the clear, its lines are removed, the record is published", async () => {
    const e = env({ listed: [], sparkMarks: false, live: ["run-vela"] });
    expect(await e.clearer.clear()).toEqual({
      cleared: { conversations: 0, bytes: 4096 },
      sparks: 2,
      stopped: 1,
    });
    expect(e.tombs).toEqual([]);
    expect(e.log.filter((line) => /^(clear|apply)/.test(line))).toEqual(["clear sparks", "apply"]);
    for (const spark of [e.vela, e.orion]) {
      expect(e.sparkStore.get(spark.id)?.session).toBeUndefined();
      expect(e.sparkStore.get(spark.id)?.historyClearedAt).toBe(AT);
    }
    expect(e.files()).toEqual({
      "sp-gone0003": ["kept.json", "notes.txt"],
      [e.orion.id]: ["kept.json", "notes.txt"],
      [e.vela.id]: ["kept.json", "notes.txt"],
    });
  });

  // HR-V4 (2026-11-28; S16 item 8 step 10): a lost record leaves an older generation of the
  // sparks' store served as retired while the record names a later one, and nothing removed it: "clear all" never
  // deletes a store by the sparks' name (I7), and the Sparks clear deleted only the bulk's own store.
  it("deletes, after its own store, each older generation of the sparks' store rosetta lists retired: no tomb, its figures in what it cleared; a store that only looks like one stays", async () => {
    const e = env({ store: "sparks-g2", retired: { sparks: 3, "sparks-old": 1 } });
    const answer = await e.clearer.clear();
    // the bulk's own store's 2 conversations and 4096 bytes, and the older generation's 3 and 3000
    expect(answer).toEqual({
      cleared: { conversations: 2 + 3, bytes: 4096 + 3000 },
      sparks: 2,
      stopped: 0,
    });
    expect(e.log.filter((line) => /^(clear|apply|deleteStore)/.test(line))).toEqual([
      "clear sparks",
      "apply",
      "deleteStore sparks",
    ]);
    expect(new Set(e.tombs.map((t) => t.store))).toEqual(new Set(["sparks-g2"]));
  });

  it("an aside folder a clear left half-moved is removed at the next clear, its lines with it", async () => {
    const e = env();
    const aside = join(e.home.cleared, "1764000000000");
    mkdirSync(aside, { recursive: true });
    writeFileSync(join(aside, `${e.vela.id}.run-old.jsonl`), "{}\n");
    await e.clearer.clear();
    expect(existsSync(aside)).toBe(false);
    expect(e.files()[e.vela.id]).toEqual(["kept.json", "notes.txt"]);
  });

  it("Storage's clear removes what an earlier clear left aside, and nothing of a clear that is not finished", async () => {
    const e = env();
    const aside = join(e.home.cleared, "1764000000000");
    mkdirSync(aside, { recursive: true });
    writeFileSync(join(aside, `${e.vela.id}.run-old.jsonl`), Buffer.alloc(4096, 1));
    const done = await e.clearer.clearAside();
    expect(done.kept).toBe(0);
    expect(done.freed).toBeGreaterThan(0);
    expect(readdirSync(e.home.cleared)).toEqual([]);
    // every spark's own lines, records and folders are as they were
    expect(e.files()[e.vela.id]).toContain("kept.json");
    expect(await e.clearer.clearAside()).toEqual({ freed: 0, kept: 0 });

    // a clear committed and not published: what it moved aside is its own until it is finished
    const held = env();
    held.faults.apply = "rolled-back";
    expect(await refusedWith(held.clearer.clear())).toEqual(CLEARING);
    const waiting = readdirSync(held.home.cleared);
    expect(waiting.length).toBeGreaterThan(0);
    expect(await held.clearer.clearAside()).toEqual({ freed: 0, kept: waiting.length });
    expect(readdirSync(held.home.cleared)).toEqual(waiting);
  });

  it("Storage's clear refuses an aside folder that is a link to another, and removes nothing through it", async () => {
    const e = env();
    const elsewhere = `${e.home.cleared}-elsewhere`;
    mkdirSync(join(elsewhere, "a person's own"), { recursive: true });
    writeFileSync(join(elsewhere, "a person's own", "file"), "kept");
    mkdirSync(join(e.home.cleared, ".."), { recursive: true });
    symlinkSync(elsewhere, e.home.cleared, "junction");
    await expect(e.clearer.clearAside()).rejects.toThrow();
    expect(readFileSync(join(elsewhere, "a person's own", "file"), "utf8")).toBe("kept");
  });

  // Changed in the open (HR-V4, 2026-11-27): the clear went on to publish while Vela still held the session its tombs
  // name. A wake then resumed that session, its mark revived the tomb, and I8 had nothing left to finish (the tombs
  // named a store no longer listed). Now the record does not change while a spark may hold such a session: the clear
  // stays committed and unpublished, and I8, or the next clear, writes that spark's record before it publishes.
  it("a spark record it cannot write keeps the clear from publishing: answered clearing, never as done; I8, or the next clear, writes it first and then publishes", async () => {
    for (const finisher of ["I8", "the next clear"] as const) {
      const e = env();
      const real = e.sparkStore.clearHistory.bind(e.sparkStore);
      let fail = true;
      e.sparkStore.clearHistory = (id, at) => {
        if (fail && id === e.vela.id) throw new Error("EIO: the disk did not answer");
        return real(id, at);
      };
      const published = () => e.log.filter((line) => /^(clear|apply)/.test(line));
      // committed: clearing (changed in the open, HR-V4 2026-11-28; it answered `compose`/`records-unreadable`)
      expect(await refusedWith(e.clearer.clear()), finisher).toEqual(CLEARING);
      // committed and not published: the tombs stand, the record has not changed, the others are written
      expect(
        e.tombs.map((t) => t.session),
        finisher,
      ).toEqual(["v1", "v0", "c1"]);
      expect(published(), finisher).toEqual([]);
      expect(e.bulks.clearing("sparks"), finisher).toBe(true);
      expect(e.sparkStore.get(e.orion.id)?.session, finisher).toBeUndefined();
      expect(e.sparkStore.get(e.vela.id)?.session, finisher).toEqual({ runtimeRunId: "run-vela" });
      // a ready while the disk still does not answer: Vela may still hold its session, so nothing is published
      expect(await e.bulks.finishInterrupted(), finisher).toEqual([]);
      expect(published(), finisher).toEqual([]);
      expect(e.bulks.clearing("sparks"), finisher).toBe(true);
      fail = false;
      if (finisher === "I8")
        expect(await e.bulks.finishInterrupted(), finisher).toEqual([
          { bulk: "sparks", store: "sparks" },
        ]);
      else
        expect(await e.clearer.clear(), finisher).toEqual({
          cleared: { conversations: 2, bytes: 4096 },
          sparks: 2,
          stopped: 0,
        });
      expect(published(), finisher).toEqual(["clear sparks", "apply"]);
      expect(e.sparkStore.get(e.vela.id)?.session, finisher).toBeUndefined();
      expect(e.sparkStore.get(e.vela.id)?.historyClearedAt, finisher).toBe(TOMBS_AT);
      expect(e.files()[e.vela.id], finisher).toEqual(["kept.json", "notes.txt"]);
      expect(e.bulks.clearing("sparks"), finisher).toBe(false);
    }
  });

  // HR-V4 (2026-11-28): the other two causes that leave a spark holding a session the tombs name, each held as the
  // unwritten record is above. Published all the same, every spark would keep its old session, a wake would resume
  // it, its mark would revive the tomb, and I8 would have nothing left to finish.
  it("the sparks unread at the commit point keep the clear from publishing: answered clearing, no record is written, every spark keeps its session, and I8 finishes it once they read", async () => {
    const e = env();
    const real = e.sparkStore.list.bind(e.sparkStore);
    let fail = true;
    e.sparkStore.list = () => {
      if (fail) throw new Error("EIO: the sparks could not be read");
      return real();
    };
    const published = () => e.log.filter((line) => /^(clear|apply)/.test(line));
    // committed: clearing (changed in the open, HR-V4 2026-11-28; it answered `compose`/`records-unreadable`)
    expect(await refusedWith(e.clearer.clear())).toEqual(CLEARING);
    fail = false;
    expect(e.tombs.map((t) => t.session)).toEqual(["v1", "v0", "c1"]);
    expect(published()).toEqual([]);
    expect(e.writes).toEqual([]);
    expect(e.bulks.clearing("sparks")).toBe(true);
    for (const spark of [e.vela, e.orion]) {
      expect(e.sparkStore.get(spark.id)?.session).toEqual(spark.session);
      expect(e.sparkStore.get(spark.id)?.historyClearedAt).toBeUndefined();
    }
    // the next ready, the sparks readable again: each record written first, then the record published
    expect(await e.bulks.finishInterrupted()).toEqual([{ bulk: "sparks", store: "sparks" }]);
    expect(e.log.filter((line) => /^(record|clear|apply)/.test(line)).slice(-2)).toEqual([
      "clear sparks",
      "apply",
    ]);
    for (const spark of [e.vela, e.orion]) {
      expect(e.sparkStore.get(spark.id)?.session).toBeUndefined();
      expect(e.sparkStore.get(spark.id)?.historyClearedAt).toBe(TOMBS_AT);
    }
    expect(e.bulks.clearing("sparks")).toBe(false);
  });

  it("I8 with the sparks' live runs unread leaves a Sparks clear unfinished and unpublished: it cannot tell a spark talking now, and waits for a ready that can", async () => {
    const e = env();
    const real = e.sparkStore.clearHistory.bind(e.sparkStore);
    let fail = true;
    e.sparkStore.clearHistory = (id, at) => {
      if (fail && id === e.vela.id) throw new Error("EIO: the disk did not answer");
      return real(id, at);
    };
    await refusedWith(e.clearer.clear());
    fail = false;
    expect(e.sparkStore.get(e.vela.id)?.session).toEqual({ runtimeRunId: "run-vela" });
    // fieldd starts again; its runtime does not answer for the sparks' live runs
    let answers = false;
    const restarted = e.bulksOver();
    new SparkHistoryClear({
      bulks: restarted,
      runs: {
        settled: () => true,
        liveIn: () => {
          if (!answers) throw new Error("the runtime did not answer");
          return [];
        },
        stopIn: async () => ({ stopped: 0, remaining: 0, left: [] }),
      },
      store: e.sparkStore,
      home: e.home,
      transcripts: e.transcripts,
      now: () => new Date(AT),
    });
    e.log.length = 0;
    expect(await restarted.finishInterrupted()).toEqual([]);
    expect(e.log.filter((line) => /^(clear|apply)/.test(line))).toEqual([]);
    expect(e.sparkStore.get(e.vela.id)?.session).toEqual({ runtimeRunId: "run-vela" });
    expect(restarted.clearing("sparks")).toBe(true);
    answers = true;
    expect(await restarted.finishInterrupted()).toEqual([{ bulk: "sparks", store: "sparks" }]);
    expect(e.sparkStore.get(e.vela.id)?.session).toBeUndefined();
    expect(restarted.clearing("sparks")).toBe(false);
  });

  // HR-V4 (2026-11-28): the two waits of I8's half that had no row.
  it("I8 leaves a Sparks clear a fieldd left unfinished, its lines where they are, while the runs cannot say they are settled or which are live", async () => {
    for (const fault of ["settled", "liveIn"] as const) {
      const e = env();
      // the Sparks clear's tombs stand; nothing of the sparks' own half ran
      e.tombs.push(
        { agent: CLAUDE, session: "v1", bulk: "sparks", store: "sparks", at: TOMBS_AT },
        { agent: CLAUDE, session: "c1", bulk: "sparks", store: "sparks", at: TOMBS_AT },
      );
      const filesBefore = e.files();
      // History's bulks ask the runtime whether its runs are settled; the sparks' own half, which are live
      const restarted = e.bulksOver(
        fault === "settled"
          ? {
              settled: () => {
                throw new Error("the runtime did not answer");
              },
            }
          : {},
      );
      new SparkHistoryClear({
        bulks: restarted,
        runs: {
          settled: () => true,
          liveIn: () => {
            if (fault === "liveIn") throw new Error("the runtime did not answer");
            return [];
          },
          stopIn: async () => ({ stopped: 0, remaining: 0, left: [] }),
        },
        store: e.sparkStore,
        home: e.home,
        transcripts: e.transcripts,
        now: () => new Date(AT),
      });
      e.log.length = 0;
      expect(await restarted.finishInterrupted(), fault).toEqual([]);
      expect(
        e.log.filter((line) => /^(record|clear|apply)/.test(line)),
        fault,
      ).toEqual([]);
      expect(e.files(), fault).toEqual(filesBefore);
      for (const spark of [e.vela, e.orion])
        expect(e.sparkStore.get(spark.id)?.session, fault).toEqual(spark.session);
      expect(restarted.clearing("sparks"), fault).toBe(true);
    }
  });

  // HR-V4 (2026-11-28): a committed Sparks clear whose own publish failed was
  // carried to rosetta by another publish; its tombs then named a store no longer listed, I8 never saw it, and the
  // lines it had moved aside stayed on disk until the next Sparks clear.
  it("the lines a committed clear moved aside go at the next ready once no Sparks clear is unfinished, the clear published by another path", async () => {
    const e = env();
    e.faults.apply = "throw";
    expect(await refusedWith(e.clearer.clear())).toEqual(CLEARING);
    const stamp = Date.parse(TOMBS_AT);
    expect(e.asides()).toEqual(
      [
        "sp-gone0003.run-gone.jsonl",
        `${e.orion.id}.run-orion.jsonl`,
        `${e.vela.id}.run-vela-2.jsonl`,
        `${e.vela.id}.run-vela.jsonl`,
      ].map((file) => `${stamp}/${file}`),
    );
    // another path publishes the model, which holds the clear
    e.faults.apply = "applied";
    await e.record.apply();
    expect(e.bulks.clearing("sparks")).toBe(false);
    expect(await e.bulks.finishInterrupted()).toEqual([]);
    expect(e.asides()).toEqual([]);
    expect(e.files()[e.vela.id]).toEqual(["kept.json", "notes.txt"]);
  });

  // HR-V4 (2026-11-28): in the folder of a spark whose record did not yet say the clear, I8 moved EVERY run file. The
  // files from before the clear were already moved at the commit point, so "every" added exactly the lines written
  // after it: the conversation the person went on with, moved aside and removed at the publish.
  it("I8's finish of a spark whose record did not say the clear moves only its lines from before the clear: what its run wrote since stays", async () => {
    const e = env();
    const real = e.sparkStore.clearHistory.bind(e.sparkStore);
    let fail = true;
    e.sparkStore.clearHistory = (id, at) => {
      if (fail && id === e.vela.id) throw new Error("EIO: the disk did not answer");
      return real(id, at);
    };
    await refusedWith(e.clearer.clear());
    fail = false;
    // Vela's session was resumed through another door after the clear answered; its run wrote its lines, then slept
    e.runFile(e.vela.id, "run-vela", AFTER);
    expect(await e.bulks.finishInterrupted()).toEqual([{ bulk: "sparks", store: "sparks" }]);
    expect(e.files()[e.vela.id]).toEqual(["kept.json", "notes.txt", "run-vela.jsonl"]);
    // the spark's own record is finished as the clear meant it: the session the tombs name is dropped
    expect(e.sparkStore.get(e.vela.id)?.session).toBeUndefined();
    expect(e.sparkStore.get(e.vela.id)?.historyClearedAt).toBe(TOMBS_AT);
  });

  // HR-V4 (2026-11-28): I8 is called before a boot's first publish, when the runs field-native kept are not yet
  // attached again and `liveIn` cannot see them. A spark talking across the restart was then taken for one asleep:
  // its live run's file moved and removed, its session dropped. Every clear refuses `reading` in that window.
  it("I8's finish of a Sparks clear waits while the runs are not settled: a spark talking across a restart keeps its session and its run's file, then and after", async () => {
    const setup: Setup = {};
    const e = env(setup);
    const real = e.sparkStore.clearHistory.bind(e.sparkStore);
    let fail = true;
    e.sparkStore.clearHistory = (id, at) => {
      if (fail && id === e.vela.id) throw new Error("EIO: the disk did not answer");
      return real(id, at);
    };
    await refusedWith(e.clearer.clear());
    fail = false;
    // Vela talks in a run begun after the clear; fieldd restarts, and field-native keeps Vela's run
    const vela = e.sparkStore.get(e.vela.id) as SparkRecord;
    e.sparkStore.write({ ...vela, session: { runtimeRunId: "run-vela-live" } });
    e.runFile(e.vela.id, "run-vela-live", AFTER);
    setup.settled = false;
    const restarted = e.bulksOver();
    e.clearerOn(restarted);
    e.log.length = 0;
    expect(await restarted.finishInterrupted()).toEqual([]);
    expect(e.log.filter((line) => /^(record|clear|apply)/.test(line))).toEqual([]);
    expect(restarted.clearing("sparks")).toBe(true);
    expect(e.files()[e.vela.id]).toContain("run-vela-live.jsonl");
    expect(e.sparkStore.get(e.vela.id)?.session).toEqual({ runtimeRunId: "run-vela-live" });
    // the runs are attached again: Vela's is live, and the finish leaves her as she is
    setup.settled = true;
    e.goLive("run-vela-live");
    expect(await restarted.finishInterrupted()).toEqual([{ bulk: "sparks", store: "sparks" }]);
    expect(e.files()[e.vela.id]).toEqual(["kept.json", "notes.txt", "run-vela-live.jsonl"]);
    expect(e.sparkStore.get(e.vela.id)?.session).toEqual({ runtimeRunId: "run-vela-live" });
    expect(restarted.clearing("sparks")).toBe(false);
  });

  // HR-V4 (2026-11-27): a fieldd started again finishes clears before the Sparks clear is built on its bulks. It
  // published the sparks' clear with nobody to drop the sparks' sessions; the tombs then named a store no longer
  // listed, no later ready saw the clear, and a wake resumed what was cleared.
  it("a Sparks clear a fieldd left unfinished waits until the sparks' own half is there: nothing is published before, and both halves are finished after", async () => {
    const e = env();
    e.faults.clearFails = true;
    await refusedWith(e.clearer.clear());
    // Vela's record never said the clear (as when fieldd died before it was written)
    const { historyClearedAt: _h, ...vela } = e.sparkStore.get(e.vela.id) as SparkRecord;
    e.sparkStore.write({ ...vela, session: { runtimeRunId: "run-vela" } });
    e.faults.clearFails = false;
    e.log.length = 0;
    // fieldd starts again: History's bulks over the same record and marks, and no Sparks clear on them yet
    const restarted = e.bulksOver();
    expect(await restarted.finishInterrupted()).toEqual([]);
    expect(e.log).toEqual([]);
    expect(restarted.clearing("sparks")).toBe(true);
    expect(e.sparkStore.get(e.vela.id)?.session).toEqual({ runtimeRunId: "run-vela" });
    e.clearerOn(restarted);
    expect(await restarted.finishInterrupted()).toEqual([{ bulk: "sparks", store: "sparks" }]);
    expect(e.log).toEqual([`record ${e.vela.id}`, "clear sparks", "apply"]);
    expect(e.sparkStore.get(e.vela.id)?.session).toBeUndefined();
    expect(e.sparkStore.get(e.vela.id)?.historyClearedAt).toBe(TOMBS_AT);
    expect(restarted.clearing("sparks")).toBe(false);
  });

  // HR-V4 (2026-11-27): a run file its store set aside (`<run>.jsonl.<why>-<ms>`) holds the same conversation, and
  // stayed in the spark's folder for good
  it("removes a run file its store set aside with the rest; a file that only looks like one stays", async () => {
    const e = env();
    const folder = join(e.filesDir, e.vela.id);
    writeFileSync(join(folder, "run-old.jsonl.exposed-1764000000000"), '{"seq":1}\n');
    writeFileSync(join(folder, "kept.json.unreadable-1764000000000"), "{}\n");
    await e.clearer.clear();
    expect(e.files()[e.vela.id]).toEqual([
      "kept.json",
      "kept.json.unreadable-1764000000000",
      "notes.txt",
    ]);
    expect(runOfClearedFile("run-old.jsonl")).toBe("run-old");
    expect(runOfClearedFile("run-old.jsonl.exposed-1764000000000")).toBe("run-old");
    expect(runOfClearedFile("run.v2-7.jsonl.unreadable-1764000000000")).toBe("run.v2-7");
    expect(runOfClearedFile("kept.json")).toBeUndefined();
    expect(runOfClearedFile("kept.json.unreadable-1764000000000")).toBeUndefined();
    expect(runOfClearedFile("run-old.jsonl.bak")).toBeUndefined();
  });

  // 2026-12-16: I8 went by each file's time. A vault that moved or came back from a backup has files written at the
  // copy, so a clear a fieldd left unfinished kept every cleared conversation, and published
  it("I8's finish goes by when each conversation began, never by its file's time: a vault moved since keeps none", async () => {
    const e = env();
    const TOMBED = "2026-11-27T06:00:00.000Z";
    e.tombs.push({ agent: CLAUDE, session: "v1", bulk: "sparks", store: "sparks", at: TOMBED });
    e.runFile(e.vela.id, "run-new", AFTER);
    // a file the store set aside holds its run's lines, and one with no line that verifies says no time
    const old = join(e.filesDir, e.vela.id, "run-vela-2.jsonl");
    renameSync(old, `${old}.exposed-1764000000000`);
    writeFileSync(join(e.filesDir, e.vela.id, "run-torn.jsonl"), '{"kind":"ru');
    for (const [id, name, at] of [
      [e.vela.id, "run-vela.jsonl", "2030-01-01T00:00:00.000Z"],
      [e.orion.id, "run-orion.jsonl", "2030-01-01T00:00:00.000Z"],
      [e.vela.id, "run-new.jsonl", BEFORE],
    ] as const)
      utimesSync(join(e.filesDir, id, name), new Date(at), new Date(at));
    expect(await e.bulks.finishInterrupted()).toEqual([{ bulk: "sparks", store: "sparks" }]);
    expect(e.files()).toEqual({
      "sp-gone0003": ["kept.json", "notes.txt"],
      [e.orion.id]: ["kept.json", "notes.txt"],
      [e.vela.id]: ["kept.json", "notes.txt", "run-new.jsonl", "run-torn.jsonl"],
    });
    await e.clearer.clear();
    expect(runFiles(e)[e.vela.id]).toEqual([]);
  });

  it("I8 leaves a Sparks clear unfinished while it cannot say when a conversation began: the next ready finishes it", async () => {
    const e = env();
    e.tombs.push({ agent: CLAUDE, session: "v1", bulk: "sparks", store: "sparks", at: TOMBS_AT });
    const real = e.transcripts.beganAt.bind(e.transcripts);
    e.transcripts.beganAt = (id, run, name) => {
      if (run === "run-vela") throw new Error("EIO: the disk did not answer");
      return real(id, run, name);
    };
    expect(await e.bulks.finishInterrupted()).toEqual([]);
    expect(e.bulks.clearing("sparks")).toBe(true);
    expect(e.log).not.toContain("apply");
    // the one it could not read keeps no other spark's lines
    expect(runFiles(e)).toEqual({
      "sp-gone0003": [],
      [e.orion.id]: [],
      [e.vela.id]: ["run-vela-2.jsonl", "run-vela.jsonl"],
    });
    e.transcripts.beganAt = real;
    expect(await e.bulks.finishInterrupted()).toEqual([{ bulk: "sparks", store: "sparks" }]);
    expect(runFiles(e)[e.vela.id]).toEqual([]);
    expect(e.asides()).toEqual([]);
  });

  // HR-V4 (2026-11-27): I8 stops no run, so it never moves the lines a live run is writing, in whichever folder they lie
  it("I8's finish never moves a live run's file: not in a spark's folder it clears, not in a deleted spark's", async () => {
    const e = env();
    const TOMBED = "2026-11-27T06:00:00.000Z";
    e.tombs.push({ agent: CLAUDE, session: "v1", bulk: "sparks", store: "sparks", at: TOMBED });
    // Vela's session (run-vela) sleeps; another run in its folder, and the run of a spark deleted since, are live
    e.goLive("run-vela-2");
    e.goLive("run-gone");
    expect(await e.bulks.finishInterrupted()).toEqual([{ bulk: "sparks", store: "sparks" }]);
    expect(e.sparkStore.get(e.vela.id)?.session).toBeUndefined();
    expect(e.files()).toEqual({
      "sp-gone0003": ["kept.json", "notes.txt", "run-gone.jsonl"],
      [e.orion.id]: ["kept.json", "notes.txt"],
      [e.vela.id]: ["kept.json", "notes.txt", "run-vela-2.jsonl"],
    });
  });
});

// 2026-12-16: the sparks' records and lines may be on a drive that is unplugged. What is not there then lists like what
// was never there: a clear found no spark and no line, answered done, and published; the drive came back with every
// conversation on it, its sessions ready to be resumed.
describe("a Sparks clear whose drive goes away", () => {
  /** the sparks' home on a drive that can be unplugged, and put back */
  function unpluggable(setup: Setup = {}) {
    let gone = false;
    const e = env({
      ...setup,
      home: {
        check: () => {
          if (gone) throw new Error("Vault unavailable or attachment expired");
        },
      },
    });
    const drive = join(e.root, "fieldd");
    return {
      e,
      drive,
      unplug: () => {
        renameSync(drive, `${drive}.unplugged`);
        gone = true;
      },
      plug: () => {
        renameSync(`${drive}.unplugged`, drive);
        gone = false;
      },
    };
  }
  const untouched = (e: ReturnType<typeof env>) => {
    for (const spark of [e.vela, e.orion]) {
      expect(e.sparkStore.get(spark.id)?.session).toEqual(spark.session);
      expect(e.sparkStore.get(spark.id)?.historyClearedAt).toBeUndefined();
    }
  };

  it("once its tombs stand: answered clearing and never published, nothing made where the drive was; I8 finishes it when the drive is back", async () => {
    for (const when of ["before its own half", "once the sparks were listed"] as const) {
      const { e, drive, unplug, plug } = unpluggable();
      const filesBefore = e.files();
      const tried = e.record.wouldPublish;
      const list = e.sparkStore.list.bind(e.sparkStore);
      e.record.wouldPublish = (bulk, rows, ...rest) => {
        // the try with the rows comes right before the tombs
        if (rows.length > 0) {
          if (when === "before its own half") unplug();
          else
            e.sparkStore.list = () => {
              const sparks = list();
              unplug();
              return sparks;
            };
        }
        return tried(bulk, rows, ...rest);
      };
      expect(await refusedWith(e.clearer.clear()), when).toEqual(CLEARING);
      expect(e.tombs.length, when).toBeGreaterThan(0);
      expect(
        e.log.filter((line) => /^(clear|apply)/.test(line)),
        when,
      ).toEqual([]);
      expect(existsSync(drive), when).toBe(false);
      // a ready while it is away finishes nothing
      e.sparkStore.list = list;
      expect(await e.bulks.finishInterrupted(), when).toEqual([]);
      plug();
      expect(e.files(), when).toEqual(filesBefore);
      untouched(e);
      // fieldd starts again with the drive
      const restarted = e.bulksOver();
      e.clearerOn(restarted);
      expect(await restarted.finishInterrupted(), when).toEqual([
        { bulk: "sparks", store: "sparks" },
      ]);
      expect(e.sparkStore.get(e.vela.id)?.session, when).toBeUndefined();
      expect(e.sparkStore.get(e.vela.id)?.historyClearedAt, when).toBe(TOMBS_AT);
      expect(runFiles(e), when).toEqual({
        "sp-gone0003": [],
        [e.orion.id]: [],
        [e.vela.id]: [],
      });
      expect(e.asides(), when).toEqual([]);
    }
  });

  it("with no spark left to write a record for, only a deleted one's lines: still never published", async () => {
    const { e, unplug, plug } = unpluggable();
    const tried = e.record.wouldPublish;
    e.record.wouldPublish = (bulk, rows, ...rest) => {
      if (rows.length > 0)
        e.sparkStore.list = () => {
          unplug();
          return [];
        };
      return tried(bulk, rows, ...rest);
    };
    expect(await refusedWith(e.clearer.clear())).toEqual(CLEARING);
    expect(e.log.filter((line) => /^(clear|apply)/.test(line))).toEqual([]);
    plug();
    expect(runFiles(e)["sp-gone0003"]).toEqual(["run-gone.jsonl"]);
  });

  it("with no tomb to write: refused clear-failed, retryable, having changed nothing", async () => {
    const { e, unplug, plug } = unpluggable({ listed: [], sparkMarks: false });
    const filesBefore = e.files();
    const tried = e.record.wouldPublish;
    let tries = 0;
    e.record.wouldPublish = (...asked) => {
      if (++tries === 2) unplug();
      return tried(...asked);
    };
    expect(await refusedWith(e.clearer.clear())).toEqual({
      kind: "UNAVAILABLE",
      retryable: true,
      details: { service: "index", state: "clear-failed" },
    });
    expect(e.log.filter((line) => /^(clear|apply)/.test(line))).toEqual([]);
    plug();
    expect(e.files()).toEqual(filesBefore);
    untouched(e);
  });

  it("after it published: answered clearing, what it moved aside kept until the next ready removes it", async () => {
    const { e, unplug, plug } = unpluggable();
    const apply = e.record.apply;
    e.record.apply = async () => {
      const outcome = await apply();
      unplug();
      return outcome;
    };
    expect(await refusedWith(e.clearer.clear())).toEqual(CLEARING);
    plug();
    e.record.apply = apply;
    expect(e.asides()).toHaveLength(4);
    expect(await e.bulks.finishInterrupted()).toEqual([]);
    expect(e.asides()).toEqual([]);
  });
});

describe("a spark's wake and the Sparks clear (HR-V4, 2026-11-27)", () => {
  const principal = { kind: "local-token" } as never;
  const service = (
    e: ReturnType<typeof env>,
    calls: string[],
    resumeHeld: (run: string) => Promise<void> = () => Promise.resolve(),
    /** History's bulks the service is wired to (a fieldd started again has its own), and its clock */
    on: { over?: HistoryBulks; now?: string } = {},
  ) =>
    new SparkService({
      store: e.sparkStore,
      homes: e.homes,
      requireSupport: () => {},
      // This Mac's set, signed in to the sparks' agent: what a hatch reads
      profileSets: async () => [
        {
          id: "native",
          kind: "native",
          label: "This Mac",
          default: true,
          createdAt: BEFORE,
          personas: [
            {
              profileId: `${CLAUDE}:native`,
              provider: CLAUDE,
              label: CLAUDE,
              kind: "managed",
              createdAt: BEFORE,
              identity: { loggedIn: true, verifiedAt: BEFORE },
            },
          ],
        },
      ],
      runs: () => [],
      spawn: async () => {
        calls.push("spawn");
        return { runtimeRunId: "run-fresh" };
      },
      resume: async (run) => {
        calls.push(`resume ${run}`);
        await resumeHeld(run);
        return { runtimeRunId: run };
      },
      sparkHistoryClear: () => (on.over ?? e.bulks).sparksClearUnderWay(),
      sparkHistoryUnfinishedAt: () => (on.over ?? e.bulks).sparksUnfinishedAt(),
      now: () => new Date(on.now ?? AT),
    });

  it("a wake asked while the clear runs waits for it, and starts a new conversation: the cleared session is never resumed", async () => {
    const e = env({ live: ["run-vela"] });
    let release = () => {};
    e.hooks.stopHeld = new Promise<void>((resolve) => {
      release = resolve;
    });
    const calls: string[] = [];
    const sparks = service(e, calls);
    e.hooks.wakes = () => sparks.wakesUnderWay();
    const clearing = e.clearer.clear();
    while (!e.log.includes("stopIn sparks")) await ticks(1);
    const woke = sparks.open(e.vela.id, principal);
    await ticks();
    expect(calls).toEqual([]);
    release();
    await clearing;
    await woke;
    expect(calls).toEqual(["spawn"]);
    expect(e.sparkStore.get(e.vela.id)?.session).toEqual({ runtimeRunId: "run-fresh" });
    expect(e.sparkStore.get(e.vela.id)?.historyClearedAt).toBe(TOMBS_AT);
  });

  it("a wake under way when the clear is asked is answered before the stop, and its run is stopped and its session dropped", async () => {
    const e = env();
    let release = () => {};
    const resumeHeld = new Promise<void>((resolve) => {
      release = resolve;
    });
    const calls: string[] = [];
    const sparks = service(e, calls, () => resumeHeld);
    e.hooks.wakes = () => sparks.wakesUnderWay();
    const woke = sparks.open(e.vela.id, principal);
    await ticks();
    expect(calls).toEqual(["resume run-vela"]);
    const clearing = e.clearer.clear();
    await ticks();
    expect(e.log).not.toContain("stopIn sparks");
    // the resumed run is live by the time it is answered
    e.goLive("run-vela");
    release();
    await woke;
    const answer = await clearing;
    expect(answer.stopped).toBe(1);
    expect(e.sparkStore.get(e.vela.id)?.session).toBeUndefined();
    expect(e.sparkStore.get(e.vela.id)?.historyClearedAt).toBe(TOMBS_AT);
  });

  it("a hatch asked while the clear runs waits for it: the new spark's first session is never dropped", async () => {
    const e = env({ live: ["run-vela"] });
    let release = () => {};
    e.hooks.stopHeld = new Promise<void>((resolve) => {
      release = resolve;
    });
    const calls: string[] = [];
    const sparks = service(e, calls);
    e.hooks.wakes = () => sparks.wakesUnderWay();
    const clearing = e.clearer.clear();
    while (!e.log.includes("stopIn sparks")) await ticks(1);
    const hatched = sparks.hatch(
      {
        name: "Nova",
        face: { seed: 3 },
        agent: CLAUDE,
        profiles: ["native"],
        thinksUnder: "native",
      },
      principal,
    );
    await ticks();
    expect(calls).toEqual([]);
    release();
    await clearing;
    const nova = await hatched;
    expect(calls).toEqual(["spawn"]);
    expect(e.sparkStore.get(nova.id)?.session).toEqual({ runtimeRunId: "run-fresh" });
    expect(e.sparkStore.get(nova.id)?.historyClearedAt).toBeUndefined();
  });

  // HR-V4 (2026-11-27): both hatches passed the name's check before they waited for the clear, and both were written
  it("two hatches of one name asked while the clear runs: one spark is hatched, the other is refused name-taken", async () => {
    const e = env({ live: ["run-vela"] });
    let release = () => {};
    e.hooks.stopHeld = new Promise<void>((resolve) => {
      release = resolve;
    });
    const calls: string[] = [];
    const sparks = service(e, calls);
    e.hooks.wakes = () => sparks.wakesUnderWay();
    const clearing = e.clearer.clear();
    while (!e.log.includes("stopIn sparks")) await ticks(1);
    const ask = () =>
      sparks.hatch(
        {
          name: "Nova",
          face: { seed: 3 },
          agent: CLAUDE,
          profiles: ["native"],
          thinksUnder: "native",
        },
        principal,
      );
    const both = [ask(), ask()] as const;
    const settled = Promise.allSettled(both);
    await ticks();
    expect(e.sparkStore.list().filter((spark) => spark.name === "Nova")).toEqual([]);
    release();
    await clearing;
    const [first, second] = await settled;
    expect(first.status).toBe("fulfilled");
    expect(second.status).toBe("rejected");
    const refusal = (second as PromiseRejectedResult).reason as RpcCallError;
    expect(refusal).toBeInstanceOf(RpcCallError);
    expect([refusal.kind, refusal.details]).toEqual([
      "PRECONDITION_FAILED",
      { reason: "name-taken" },
    ]);
    expect(e.sparkStore.list().filter((spark) => spark.name === "Nova")).toHaveLength(1);
    expect(calls).toEqual(["spawn"]);
  });

  // HR-V4 (2026-11-27): the clear's wait for the wakes under way is bounded. A wake that never answers (a resume or a
  // spawn that hangs) refuses the clear before anything is stopped or tombed, and lets go of the clears' lock and of
  // the wakes waiting for the clear.
  it("a wake that does not answer refuses the clear sparks-running within its bound, changing nothing; I8 and another spark's wake then go ahead", async () => {
    const e = env({ wakesWithinMs: 50 });
    const calls: string[] = [];
    const sparks = service(e, calls, (run) =>
      run === "run-vela" ? new Promise<void>(() => {}) : Promise.resolve(),
    );
    e.hooks.wakes = () => sparks.wakesUnderWay();
    void sparks.open(e.vela.id, principal);
    await ticks();
    expect(calls).toEqual(["resume run-vela"]);
    const filesBefore = e.files();
    const clearing = e.clearer.clear();
    const finishing = e.bulks.finishInterrupted();
    const orion = sparks.open(e.orion.id, principal);
    expect(await refusedWith(clearing)).toEqual({
      kind: "UNAVAILABLE",
      retryable: true,
      details: { service: "compose", state: "sparks-running", remaining: 1, sparks: 1 },
    });
    // the record tried with no rows among the refusals, before the wait (changed in the open, HR-V4 2026-11-28)
    expect(e.log).toEqual(["stores", "wouldPublish sparks 0"]);
    expect(e.tombs).toEqual([]);
    expect(e.files()).toEqual(filesBefore);
    expect(await finishing).toEqual([]);
    await orion;
    expect(calls).toEqual(["resume run-vela", "resume run-orion"]);
    expect(e.sparkStore.get(e.vela.id)?.session).toEqual({ runtimeRunId: "run-vela" });
    expect(e.sparkStore.get(e.orion.id)?.session).toEqual({ runtimeRunId: "run-orion" });
  });

  // HR-V4 (2026-11-28): the wake's wait holds only while a Sparks clear is ASKED. A clear that answered and stays
  // committed and unfinished (a spark's record not written, the sparks unread, a fieldd that died after the tombs, an
  // I8 that waits) left that spark's wake free to resume the session the tombs name: the resumed run's mark is later
  // than the tomb and revives it, and the next generation reads the cleared conversation back.
  it("a wake while a Sparks clear is committed and unfinished never resumes the session its tombs name: the spark's record says the clear first, then a new conversation starts, which I8 leaves", async () => {
    const e = env();
    const real = e.sparkStore.clearHistory.bind(e.sparkStore);
    let fail = true;
    e.sparkStore.clearHistory = (id, at) => {
      if (fail && id === e.vela.id) throw new Error("ENOSPC: no space left on device");
      return real(id, at);
    };
    expect(e.bulks.sparksUnfinishedAt()).toBeUndefined();
    // the clear is committed and unfinished: clearing (changed in the open, HR-V4 2026-11-28); the wake's own
    // refusal below stays `compose`/`records-unreadable`
    expect(await refusedWith(e.clearer.clear())).toEqual(CLEARING);
    expect(e.tombs.map((t) => t.session)).toContain("v1");
    expect(e.bulks.sparksUnfinishedAt()).toBe(TOMBS_AT);
    const calls: string[] = [];
    const sparks = service(e, calls, undefined, { now: AFTER });
    e.hooks.wakes = () => sparks.wakesUnderWay();
    // the disk still does not answer: the wake is refused, never a resume of what was cleared
    expect(await refusedWith(sparks.open(e.vela.id, principal))).toEqual({
      kind: "UNAVAILABLE",
      retryable: true,
      details: { service: "compose", state: "records-unreadable" },
    });
    expect(calls).toEqual([]);
    expect(e.sparkStore.get(e.vela.id)?.session).toEqual({ runtimeRunId: "run-vela" });
    // the disk answers: the record says the clear, the session it named is dropped, a new conversation starts
    fail = false;
    await sparks.open(e.vela.id, principal);
    expect(calls).toEqual(["spawn"]);
    expect(e.sparkStore.get(e.vela.id)?.session).toEqual({ runtimeRunId: "run-fresh" });
    expect(e.sparkStore.get(e.vela.id)?.historyClearedAt).toBe(TOMBS_AT);
    // a spark whose record already says the clear is woken as ever: Vela again resumes its new conversation
    await sparks.open(e.vela.id, principal);
    expect(calls).toEqual(["spawn", "resume run-fresh"]);
    // the person talks; the next ready finishes the clear and leaves the new conversation and its lines
    e.runFile(e.vela.id, "run-fresh", AFTER);
    expect(await e.bulks.finishInterrupted()).toEqual([{ bulk: "sparks", store: "sparks" }]);
    expect(e.bulks.sparksUnfinishedAt()).toBeUndefined();
    expect(e.sparkStore.get(e.vela.id)?.session).toEqual({ runtimeRunId: "run-fresh" });
    expect(e.files()[e.vela.id]).toEqual(["kept.json", "notes.txt", "run-fresh.jsonl"]);
  });

  it("a fieldd that died between the tombs and the sparks' own half: a wake before I8 starts a new conversation, a spark hatched since is woken as ever, and I8 then removes the lines from before the clear", async () => {
    const e = env();
    const TOMBED = "2026-11-27T06:00:00.000Z";
    e.tombs.push({ agent: CLAUDE, session: "v1", bulk: "sparks", store: "sparks", at: TOMBED });
    const restarted = e.bulksOver();
    e.clearerOn(restarted);
    expect(restarted.clearing("sparks")).toBe(true);
    expect(restarted.sparksUnfinishedAt()).toBe(TOMBED);
    const nova = e.addSpark("sp-nova0004", "Nova", {
      createdAt: AFTER,
      updatedAt: AFTER,
      turnedAt: null,
      session: { runtimeRunId: "run-nova" },
    });
    const calls: string[] = [];
    const sparks = service(e, calls, undefined, { over: restarted, now: AFTER });
    await sparks.open(e.vela.id, principal);
    expect(calls).toEqual(["spawn"]);
    expect(e.sparkStore.get(e.vela.id)?.session).toEqual({ runtimeRunId: "run-fresh" });
    expect(e.sparkStore.get(e.vela.id)?.historyClearedAt).toBe(TOMBED);
    // Nova was hatched after the clear: no conversation of hers was cleared
    await sparks.open(nova.id, principal);
    expect(calls).toEqual(["spawn", "resume run-nova"]);
    expect(e.sparkStore.get(nova.id)?.historyClearedAt).toBeUndefined();
    e.runFile(e.vela.id, "run-fresh", AFTER);
    // I8: Orion's session dropped; Vela's record already says the clear, so her new session stays, and the lines
    // both wrote before the clear go, which nobody moved when fieldd died
    expect(await restarted.finishInterrupted()).toEqual([{ bulk: "sparks", store: "sparks" }]);
    expect(e.sparkStore.get(e.orion.id)?.session).toBeUndefined();
    expect(e.sparkStore.get(e.vela.id)?.session).toEqual({ runtimeRunId: "run-fresh" });
    expect(e.files()).toEqual({
      "sp-gone0003": ["kept.json", "notes.txt"],
      [e.orion.id]: ["kept.json", "notes.txt"],
      [e.vela.id]: ["kept.json", "notes.txt", "run-fresh.jsonl"],
    });
  });

  // HR-V4 (2026-11-28): the wake writes the clear on the record of a spark that has NO session too. Left unrecorded,
  // such a spark is one I8's finish takes as due (born by the tombs' time, its record not saying the clear), and the
  // finish would drop the session the spark began after the clear.
  it("a spark with no session, woken while a Sparks clear is committed and unfinished, has the clear written on its record first: I8 leaves the conversation it then began", async () => {
    const e = env();
    const TOMBED = "2026-11-27T06:00:00.000Z";
    e.tombs.push({ agent: CLAUDE, session: "v1", bulk: "sparks", store: "sparks", at: TOMBED });
    const restarted = e.bulksOver();
    e.clearerOn(restarted);
    const lyra = e.addSpark("sp-lyra0005", "Lyra");
    // Lyra never talked: her record names no session
    const { session: _none, ...bare } = e.sparkStore.get(lyra.id) as SparkRecord;
    e.sparkStore.write(bare);
    expect(e.sparkStore.get(lyra.id)?.session).toBeUndefined();
    const calls: string[] = [];
    const sparks = service(e, calls, undefined, { over: restarted, now: AFTER });
    await sparks.open(lyra.id, principal);
    expect(calls).toEqual(["spawn"]);
    expect(e.sparkStore.get(lyra.id)?.session).toEqual({ runtimeRunId: "run-fresh" });
    expect(e.sparkStore.get(lyra.id)?.historyClearedAt).toBe(TOMBED);
    // the person talks, the run sleeps; the next ready finishes the clear and leaves what she began since
    e.runFile(lyra.id, "run-fresh", AFTER);
    expect(await restarted.finishInterrupted()).toEqual([{ bulk: "sparks", store: "sparks" }]);
    expect(e.sparkStore.get(lyra.id)?.session).toEqual({ runtimeRunId: "run-fresh" });
    expect(e.sparkStore.get(lyra.id)?.historyClearedAt).toBe(TOMBED);
    expect(e.files()[lyra.id]).toEqual(["run-fresh.jsonl"]);
  });

  it("the tombs of an unfinished Sparks clear unread: a wake is refused, never a resume; with no clear unfinished a wake resumes as ever", async () => {
    const e = env();
    const calls: string[] = [];
    const sparks = service(e, calls, undefined, { now: AFTER });
    await sparks.open(e.orion.id, principal);
    expect(calls).toEqual(["resume run-orion"]);
    e.tombs.push({ agent: CLAUDE, session: "v1", bulk: "sparks", store: "sparks", at: TOMBS_AT });
    e.hooks.tombsUnread = true;
    expect(await refusedWith(sparks.open(e.vela.id, principal))).toEqual({
      kind: "UNAVAILABLE",
      retryable: true,
      details: { service: "compose", state: "records-unreadable" },
    });
    expect(calls).toEqual(["resume run-orion"]);
    expect(e.sparkStore.get(e.vela.id)?.session).toEqual({ runtimeRunId: "run-vela" });
  });
});
