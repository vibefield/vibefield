import {
  type AgentCatalogReaders,
  type AgentSessionSummary,
  type CallerContext,
  type IndexCatalogSession,
  type IndexDiscovery,
  profileSetOfRun,
  type SessionTombFacts,
} from "@vibefield/contracts";
import { createNoopLogger, type Logger } from "@vibefield/logging";
import type { ProfileHistoryPort } from "./agent-profiles";
import { HistoryBulks, type HistoryBulksOptions, within } from "./history-bulks";
import type {
  BulkId,
  BulkRecordPort,
  LiveRunsPort,
  MarksPort,
  ReloadOutcome,
  StoreClientPort,
} from "./history-ports";
import type { IndexRecord } from "./index-record";
import { placeOf } from "./index-sets";
import { RpcCallError } from "./native-link";
import { SparkHistoryClear } from "./spark-history-clear";
import type { SparkTranscripts } from "./spark-transcripts";
import type { SparksHome } from "./store-homes";
import { SparkService, type SparkServiceOptions, type SparkStore } from "./tool-plane/sparks";

// HR-V4 (vh-6, 2026-11-28; S16, S15.7): HISTORY'S DOORS, WIRED. What the daemon's four new doors (`index.bulks`,
// `index.bulks.clear`, `compose.sparks.history`, `compose.sparks.history.clear`), the rewired `index.clear` and a
// profile's delete with its history need beside `history-bulks.ts` and `spark-history-clear.ts`:
//   - who they answer: a desktop window and the shell, never a plugin, an agent's MCP session, a phone, a guest or a
//     peer daemon (EL7; S16's head). The scope (`index.manage`, local) is the first wall; this is the second;
//   - `LiveRunsPort` over the runtime's live runs: which bulk each run's CURRENT session belongs to (`placeOf`, by the
//     run's own facts: its agent, its folder, its set, its spark), and the stop the Sparks clear asks;
//   - a cleared session's NOT_FOUND (S16, the third settle's row): `index.session`, `index.timeline` and
//     `index.session.subscribe` say `{reason: "cleared"}` when a standing tomb names the session, and nothing else;
//   - the wiring itself (`wireHistory`): History's bulks, the Sparks clear and the sparks' service built together,
//     each guard handed to the part that needs it, and the hooks that finish a clear a fieldd left (I8).

/** The client kinds of a desktop's own window (a renderer's token): the person's act at this desktop. */
const WINDOW_CLIENT = "renderer";

/** A history door's caller: a desktop window (a renderer's local token) or the shell. Everyone else is refused,
 * FORBIDDEN_SCOPE, whatever scope it holds: a plugin, an agent's MCP session, a phone, a guest, a peer daemon, and a
 * local token a renderer did not present (EL7). */
export function admitHistoryWindow(ctx: CallerContext, method: string): void {
  const kind = ctx.principal.kind;
  if (kind === "shell-main") return;
  if (kind === "local-token" && ctx.clientKind === WINDOW_CLIENT) return;
  throw new RpcCallError(
    "FORBIDDEN_SCOPE",
    `${method} answers a desktop window of this Mac only: History is cleared and counted by the person, here`,
    false,
    { method, principal: kind },
  );
}

/** How long a Sparks clear waits for the runs it stopped to be gone. A fieldd choice, not a wire figure. */
export const LIVE_RUNS_STOP_WITHIN_MS = 10_000;
const LIVE_RUNS_POLL_MS = 50;

export interface LiveRunsOptions {
  /** the runtime's rows (`AgentRuntimeService.list().sessions`) */
  rows(): readonly AgentSessionSummary[];
  /** whether the run is live under this fieldd (`AgentRuntimeService.isLive`) */
  isLive(runtimeRunId: string): boolean;
  /** ends one run (`AgentRuntimeService.endRun`) */
  endRun(runtimeRunId: string): Promise<void>;
  /** this boot has re-attached, or given up on, every run it held (`AgentRuntimeService.reattachSettled`) */
  settled(): boolean;
  /** the sparks' homes folder, as spelled and as realpath'd */
  readonly homes: readonly string[];
  /** the sparks that exist, each with its own folder (`SparkStore.list`) */
  sparks(): readonly { readonly id: string; readonly folder: string }[];
  /** the catalog's agent → kind (default: THE table's, `placeOf`'s own) */
  kindOf?(agent: string): string | undefined;
  readonly stopWithinMs?: number;
  readonly pollMs?: number;
  readonly logger?: Logger;
}

/** A live run's facts as `placeOf` reads them: its CURRENT session's agent, its folder, its set (This Mac's for a run
 * with no persona) and the spark it is the own session of. */
function factsOf(row: AgentSessionSummary): {
  agent: string;
  cwd?: string;
  set?: string;
  spark?: string;
} {
  const cwd = row.workspace?.root ?? row.workspace?.sourcePath;
  const set = profileSetOfRun({ profileSet: row.profileSet, profileId: row.profileId }, null);
  return {
    agent: row.kind,
    ...(cwd !== undefined ? { cwd } : {}),
    ...(set !== undefined ? { set } : {}),
    ...(row.spark !== undefined ? { spark: row.spark } : {}),
  };
}

/** `LiveRunsPort` over the runtime (S15.7; vh-6): the runs live now, by the bulk their current session belongs to
 * (`placeOf`, S15.2: a run that names a spark, or works in the sparks' homes, is the sparks'), the stop of the Sparks
 * clear, and whether this boot's re-attach has settled. */
export function liveRunsOver(opts: LiveRunsOptions): LiveRunsPort {
  const logger = opts.logger ?? createNoopLogger();
  const live = (bulk: BulkId): AgentSessionSummary[] =>
    opts
      .rows()
      .filter(
        (row) =>
          opts.isLive(row.runtimeRunId) && placeOf(factsOf(row), opts.homes, opts.kindOf) === bulk,
      );
  const sparkOf = (row: AgentSessionSummary): string | undefined => {
    if (row.spark !== undefined) return row.spark;
    const cwd = factsOf(row).cwd;
    if (cwd === undefined) return undefined;
    try {
      return opts.sparks().find((spark) => within(cwd, spark.folder) !== undefined)?.id;
    } catch (error) {
      logger.warn("fieldd.history.sparks_unread", "The sparks could not be read for a run left", {
        reason: error instanceof Error ? error.message : String(error),
      });
      return undefined;
    }
  };
  return {
    settled: () => opts.settled(),
    liveIn: (bulk) => live(bulk).map((row) => ({ runtimeRunId: row.runtimeRunId })),
    stopIn: async (bulk) => {
      const targets = live(bulk);
      await Promise.all(
        targets.map(async (row) => {
          try {
            await opts.endRun(row.runtimeRunId);
          } catch (error) {
            logger.warn("fieldd.history.run_unstopped", "A run would not stop for a clear", {
              runtimeRunId: row.runtimeRunId,
              reason: error instanceof Error ? error.message : String(error),
            });
          }
        }),
      );
      const deadline = Date.now() + (opts.stopWithinMs ?? LIVE_RUNS_STOP_WITHIN_MS);
      let left = targets.filter((row) => opts.isLive(row.runtimeRunId));
      while (left.length > 0 && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, opts.pollMs ?? LIVE_RUNS_POLL_MS));
        left = left.filter((row) => opts.isLive(row.runtimeRunId));
      }
      return {
        stopped: targets.length - left.length,
        remaining: left.length,
        left: left.map((row) => {
          const spark = sparkOf(row);
          return { runtimeRunId: row.runtimeRunId, ...(spark !== undefined ? { spark } : {}) };
        }),
      };
    },
  };
}

/** The most sessions remembered after the catalog let them go, so a NOT_FOUND after a clear can still name them. */
const REMEMBERED_MAX = 100_000;

export interface ClearedSessionsOptions {
  /** the local catalog's sessions (`IndexCatalog.sessions`): rosetta's id → the agent and its own id */
  readonly sessions: {
    get(sessionId: string): IndexCatalogSession | undefined;
    onDelta(listener: (delta: { upserts: readonly IndexCatalogSession[] }) => void): () => void;
  };
  /** the standing tombs (`SessionMarks.tombs`) */
  tombs(): readonly SessionTombFacts[];
}

/** A cleared session's NOT_FOUND (S16, the third settle's row, B4): rosetta's session id is read back to the agent and
 * its own id through the local catalog (or, once the catalog let the row go, what it last said of it, in memory), and
 * a standing tomb of that pair makes the answer say `{reason: "cleared"}`. A session the catalog never listed this
 * boot, or one no tomb names, answers as before, with no reason: "not found for a reason unknown". */
export class ClearedSessions {
  readonly #opts: ClearedSessionsOptions;
  readonly #remembered = new Map<string, { agent: string; native: string }>();
  readonly #off: () => void;

  constructor(opts: ClearedSessionsOptions) {
    this.#opts = opts;
    this.#off = opts.sessions.onDelta((delta) => {
      for (const row of delta.upserts) this.#remember(row);
    });
  }

  dispose(): void {
    this.#off();
  }

  /** `{reason: "cleared"}` when a standing tomb names the session, else undefined. Never throws. */
  reasonOf(sessionId: string): { readonly reason: "cleared" } | undefined {
    try {
      const held = this.#opts.sessions.get(sessionId);
      if (held !== undefined) this.#remember(held);
      const pair = this.#remembered.get(sessionId);
      if (pair === undefined) return undefined;
      const tombed = this.#opts
        .tombs()
        .some((tomb) => tomb.agent === pair.agent && tomb.session === pair.native);
      return tombed ? { reason: "cleared" } : undefined;
    } catch {
      return undefined;
    }
  }

  /** Runs a session door's read; its NOT_FOUND carries `{reason: "cleared"}` when a standing tomb names the session. */
  async answer<T>(sessionId: string, read: () => Promise<T>): Promise<T> {
    try {
      return await read();
    } catch (error) {
      if (!(error instanceof RpcCallError) || error.kind !== "NOT_FOUND") throw error;
      const reason = this.reasonOf(sessionId);
      if (reason === undefined) throw error;
      const details =
        typeof error.details === "object" && error.details !== null ? error.details : {};
      throw new RpcCallError(
        "NOT_FOUND",
        error.message,
        false,
        { ...details, ...reason },
        error.code,
      );
    }
  }

  #remember(row: IndexCatalogSession): void {
    if (row.provider === undefined || row.nativeSessionId === "") return;
    this.#remembered.delete(row.sessionId);
    this.#remembered.set(row.sessionId, { agent: row.provider, native: row.nativeSessionId });
    if (this.#remembered.size > REMEMBERED_MAX) {
      const oldest = this.#remembered.keys().next().value;
      if (oldest !== undefined) this.#remembered.delete(oldest);
    }
  }
}

// ── the wiring ──

/** The record's model as the wiring reads it: `IndexRecord`, which implements the clears' port but for its
 * publish-and-reload (the index service's `apply`), and the sign-in roots it reads now. */
export type HistoryRecordModel = Omit<BulkRecordPort, "apply"> & Pick<IndexRecord, "roots">;

export interface HistoryWiringOptions {
  readonly record: HistoryRecordModel;
  readonly managed?: HistoryBulksOptions["managed"];
  /** the record published and reloaded (`IndexService.apply`) */
  apply(): Promise<ReloadOutcome>;
  /** rosetta's store routes (S2 to S4), on the index service */
  readonly client: StoreClientPort;
  /** the roll call (`IndexService.discoveries`) */
  census(): Promise<readonly IndexDiscovery[]>;
  /** the sparks' homes folder, as spelled and as realpath'd (the record's env) */
  readonly homes: readonly string[];
  /** the catalog (default: THE table's readers) */
  readonly catalog?: AgentCatalogReaders;
  /** the marks record (S14) */
  readonly marks: MarksPort;
  /** the runtime's runs (`AgentRuntimeService`); `LiveRunsPort` is made over them here */
  readonly runtime: Pick<LiveRunsOptions, "rows" | "isLive" | "endRun" | "settled">;
  /** the sparks' signed records */
  readonly sparkStore: SparkStore;
  /** where the sparks' folders of fieldd's are (store-homes.ts) */
  readonly sparksHome: SparksHome;
  /** the sparks' conversations: when each began */
  readonly sparkTranscripts: Pick<SparkTranscripts, "beganAt">;
  /** the sparks' service's own options; its store, its clock, its log and History's two guards are the wiring's */
  readonly sparkService: Omit<
    SparkServiceOptions,
    "store" | "sparkHistoryClear" | "sparkHistoryUnfinishedAt" | "now" | "logger"
  >;
  /** the profiles' service, whose delete asks History what becomes of a profile's history (S16 item 5) */
  readonly profiles: { setHistory(history: ProfileHistoryPort): void };
  /** the index daemon's supervisor, whose `transition` to `ready` finishes what is unfinished; null with none */
  readonly daemon: {
    on(event: "transition", listener: (state: { phase: string }) => void): unknown;
  } | null;
  /** resolves once a lost record's seed that a ready began has published (`IndexService.seeded`) */
  seeded(): Promise<unknown>;
  now(): Date;
  readonly logger: Logger;
  /** test seams: the Sparks clear's bounds on the stop and on the wakes under way */
  readonly stopWithinMs?: number;
  readonly wakesWithinMs?: number;
}

export interface HistoryWiring {
  /** the two reads and the clears of Settings → History and Settings → Sparks (history-bulks.ts) */
  readonly bulks: HistoryBulks;
  /** the runs live now, by the bulk their current session belongs to */
  readonly runs: LiveRunsPort;
  /** the sparks' service: its wakes and hatches wait for a Sparks clear asked, and write a spark's record first under
   * one committed and unfinished */
  readonly sparks: SparkService;
  /** the Sparks bulk's one clear (spark-history-clear.ts), its own half registered with the bulks */
  readonly sparkHistory: SparkHistoryClear;
  /** I8 before the boot's first publish; awaited by the boot, which fails as before if it throws */
  finishAtBoot(): Promise<void>;
  /** I8 once this boot's re-attach has settled (the needs queue's settle joiner); never rejects */
  finishWhenSettled(): Promise<void>;
}

/** HR-V4 (vh-6, 2026-11-28; S15.3 I8, S15.7, S16 items 5 and 8): History's bulks, the Sparks clear and the sparks'
 * service, wired in one place so each guard is held by a row (`test/history-doors.test.ts`):
 *   - a spark's wake or hatch waits for a Sparks clear asked (`sparkHistoryClear`), and under one committed and
 *     unfinished writes the spark's record first (`sparkHistoryUnfinishedAt`);
 *   - the Sparks clear's own half is registered with the bulks before any finish can run: I8 of a Sparks clear a
 *     fieldd left needs it, and runs once this boot's re-attach has settled (`finishWhenSettled`), at every ready of
 *     the index daemon after a lost record's seed, and before the boot's first publish (`finishAtBoot`);
 *   - a profile's delete asks History what becomes of its history (`profiles.setHistory`). */
export function wireHistory(opts: HistoryWiringOptions): HistoryWiring {
  const logger = opts.logger;
  const record: BulkRecordPort = {
    bulks: () => opts.record.bulks(),
    bringIn: (kinds, at) => opts.record.bringIn(kinds, at),
    wouldPublish: (bulk, rows, at, more) => opts.record.wouldPublish(bulk, rows, at, more),
    written: () => opts.record.written(),
    clear: (bulk, at) => opts.record.clear(bulk, at),
    endProfile: (set, mode, at) => opts.record.endProfile(set, mode, at),
    apply: () => opts.apply(),
    members: (bulk) => opts.record.members(bulk),
    unfinished: () => opts.record.unfinished(),
  };
  const runs = liveRunsOver({
    rows: () => opts.runtime.rows(),
    isLive: (runtimeRunId) => opts.runtime.isLive(runtimeRunId),
    endRun: (runtimeRunId) => opts.runtime.endRun(runtimeRunId),
    settled: () => opts.runtime.settled(),
    homes: opts.homes,
    sparks: () => opts.sparkStore.list(),
    ...(opts.stopWithinMs !== undefined ? { stopWithinMs: opts.stopWithinMs } : {}),
    logger: logger.child({ component: "history_runs" }),
  });
  const bulks = new HistoryBulks({
    record,
    ...(opts.managed && { managed: opts.managed }),
    client: opts.client,
    census: () => opts.census(),
    sparks: () => opts.sparkStore.list(),
    homes: opts.homes,
    ...(opts.catalog !== undefined ? { catalog: opts.catalog } : {}),
    marks: opts.marks,
    runs,
    now: () => opts.now(),
    logger: logger.child({ component: "history_bulks" }),
  });
  // A profile's end once its sessions stopped and it is unregistered (S16 item 5). A clear that fails BEFORE the
  // record's model took it (rosetta's list unread, a split begun or the record refusing the end, met after the
  // delete's own try passed) still ends the profile, kept: its folder is deleted next, and a record that kept reading
  // its roots as a live profile's would name a folder no longer there. Answered `kept`, what became of it. A clear the
  // model took (its publish failed or was refused) is never said kept: the model holds it, the next publish carries
  // it, and the failure is the answer (the model no longer holds a root of the set). HR-V4, vh-6, 2026-11-28.
  const endProfile = async (set: string, mode: "clear" | "keep") => {
    try {
      return await bulks.endProfile(set, mode);
    } catch (error) {
      if (mode !== "clear" || !opts.record.roots().some((root) => root.set === set)) throw error;
      logger.warn(
        "fieldd.history.profile_end_kept",
        "A deleted profile's history could not be cleared now; the profile is ended with its history kept",
        { set, reason: error instanceof Error ? error.message : String(error) },
      );
      return await bulks.endProfile(set, "keep");
    }
  };
  opts.profiles.setHistory({
    refuseEnd: (set) => bulks.refuseProfileEnd(set),
    end: (set, mode) => endProfile(set, mode),
  });
  const sparks = new SparkService({
    ...opts.sparkService,
    store: opts.sparkStore,
    sparkHistoryClear: () => bulks.sparksClearUnderWay(),
    sparkHistoryUnfinishedAt: () => bulks.sparksUnfinishedAt(),
    now: () => opts.now(),
    logger: logger.child({ component: "compose.sparks" }),
  });
  // built before any finish below can run, so I8 finds the sparks' own half registered
  const sparkHistory = new SparkHistoryClear({
    bulks,
    runs,
    store: opts.sparkStore,
    home: opts.sparksHome,
    transcripts: opts.sparkTranscripts,
    wakes: () => sparks.wakesUnderWay(),
    ...(opts.wakesWithinMs !== undefined ? { wakesWithinMs: opts.wakesWithinMs } : {}),
    now: () => opts.now(),
    logger: logger.child({ component: "compose.spark_history" }),
  });
  const unfinished = (when: string, error: unknown): void => {
    logger.warn("fieldd.history.finish_failed", "Unfinished clears were not finished now", {
      when,
      reason: error instanceof Error ? error.message : String(error),
    });
  };
  const finish = (when: string): Promise<void> =>
    bulks.finishInterrupted().then(
      () => undefined,
      (error: unknown) => unfinished(when, error),
    );
  opts.daemon?.on("transition", (state) => {
    if (state.phase !== "ready") return;
    // the seed a ready began comes first; a seed that fails is said here, never left unhandled
    void opts.seeded().then(
      () => finish("ready"),
      (error: unknown) => unfinished("ready", error),
    );
  });
  return {
    bulks,
    runs,
    sparks,
    sparkHistory,
    finishAtBoot: async () => {
      await bulks.finishInterrupted();
    },
    finishWhenSettled: () => finish("settled"),
  };
}
