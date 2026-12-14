import { realpathSync } from "node:fs";
import type {
  ReloadSelectedRow,
  SessionMarkFacts,
  SparkId,
  SparkTranscriptRun,
  StoreSessionRow,
} from "@vibefield/contracts";
import { createNoopLogger, type Logger } from "@vibefield/logging";
import type { SessionBound } from "./run-entry";
import type { SpineWrite } from "./spark-transcripts";

// HR-V2 (vfs-6, 2026-11-28; S17 items 1, 2, 3 and 5) — THE THREAD'S SPINE, WRITTEN. A spark's thread reads its
// conversation from rosetta, and the record says which of rosetta's sessions make it: a `session` line in a spark
// run's own file, naming rosetta's id (never the agent's own, AR-L1), written when rosetta comes to hold a session of
// the run (spark-transcripts.ts, the recorder's `session()`).
//
// - A move is a statement that the run holds a session (`SessionBound`): its start, each change of its id, a session
//   its agent started inside it. Its line's `at` is the time of the move, never of rosetta's listing, and the moves of
//   one run are written in the order they came while rosetta lists each. A move rosetta does not list does not hold
//   back a later one it lists (HR-V2, vfs-6, 2026-11-28: a run bound at its spawn that moved on before its agent
//   wrote a file holds a session that is never listed): the later line is written at once at its own time, the
//   earlier one waits and is written if it is listed, and the chain's order (`at`, S17 item 3) keeps the session the
//   run is in now last. An earlier line written after a later one is followed by the run's latest line again (the
//   recorder's `session()`; HR-V2, vfs-6, 2026-11-28), so a reader of the file in order meets the session
//   the run is in last too. The same id is never written twice in a row in one run.
// - rosetta's id is found from the reload's `selected[]` (its `listed` rows), else from the sparks store's own
//   listing (S2.2, read for item 5 below), else from the catalog's rows, by the agent's kind and native id. An id not
//   listed yet waits in memory, and at the next boot it is asked again from the marks (session-marks.ts): every live
//   mark of a spark's own run is a move, the seeded ones (`learned: "seed"`, a session record's last id at the
//   record's birth) included. A seeded move's time is not the move's: it waits for a listing that times the session
//   (the sparks store's or the catalog's, never a reload's row alone) and is written at the session's first activity
//   when that is later, so the session a run is in now stands last in its chain, after a conversation before it.
// - Sessions no line names (item 5): at every ready and whenever the sparks store's listing changes, its sessions under
//   each spark's folder that no mark names (a conversation from before the upgrade, or one begun where VibeField could
//   not see it start) and that no `session` line of that spark names get one, in the kept run whose span holds the
//   session's `first_at` (else the spark's earliest kept run), at that `first_at`. A session a mark names is a move's:
//   the spark's own run writes it, and a crew started in the spark's folder is never the spark's conversation.
//   What the sparks store does not hold stays out of the thread (HR-D13).
// - The ticket says this desktop writes the spine (`withSpine`, S17 item 2).
//
// Nothing here throws into its caller: a read that fails is logged, and the next trigger asks again.

/** The most moves one run holds while they wait to be listed; the oldest goes first (the next boot asks again). */
const MOVES_PER_RUN_MAX = 32;
/** The most runs that wait at once (a boot restores every spark run the marks name); the one waiting longest goes
 * first. */
const RUNS_WAITING_MAX = 4096;
/** The most runs' files one drain reads before it gives the loop back (a boot's restore reads each run once). */
const DRAIN_RUNS_MAX = 32;
/** The most ids the reloads' `selected[]` rows are kept for. */
const SELECTED_KEPT_MAX = 4096;
/** A burst of listing changes is read as one, at most once in this many ms. */
const SWEEP_SPACING_MS = 2_000;

/** One move of a run to a session, as it waits for rosetta's id: the agent's own id, never written. */
interface Move {
  readonly kind: string;
  readonly native: string;
  /** ISO: the time of the move */
  readonly at: string;
  /** a session record's id at its birth, not the time of a move */
  readonly seeded: boolean;
  /** listed, but the run's last line names its id while an earlier move waits: owed once one of those is written */
  behind: boolean;
  /** a later move of the run was written while this one waited: the same session said again is a move again */
  passed: boolean;
}

interface Waiting {
  readonly spark: SparkId;
  readonly run: string;
  readonly moves: Move[];
}

/** rosetta's id of a session, and its first activity (epoch ms) when the listing says it. */
interface Listed {
  readonly id: string;
  readonly firstAt?: number | undefined;
}

/** A row of the catalog's sessions table, as far as the spine reads it. */
export interface SpineCatalogRow {
  readonly kind?: string | undefined;
  readonly nativeSessionId: string;
  readonly sessionId: string;
  readonly startedAt?: number | undefined;
  readonly activity?: { readonly firstAt: number } | null | undefined;
}

export interface SparkSpineOptions {
  /** the recorder's `session()` (spark-transcripts.ts) */
  readonly recorder: {
    session(spark: SparkId, runtimeRunId: string, session: string, at: string): SpineWrite;
  };
  /** the spark's kept runs, oldest first, and one run's lines (`SparkTranscripts.runs` / `read`) */
  readonly transcripts: {
    runs(spark: SparkId): { readonly runs: readonly SparkTranscriptRun[] };
    read(
      spark: SparkId,
      run: string,
    ):
      | { readonly lines: readonly { readonly kind: string; readonly session?: unknown }[] }
      | { readonly absent: true }
      | { readonly unavailable: string };
  };
  /** the catalog id → rosetta's agent kind (the catalog's reader) */
  readonly kindOf: (agent: string) => string | undefined;
  /** the catalog's session rows, as they stand */
  readonly catalogRows: () => Iterable<SpineCatalogRow>;
  /** the sparks store's sessions, every page (S2.2); null while the record names no sparks store. May throw (the
   * daemon not ready, a refusal): the next trigger asks again. */
  readonly sparksSessions: () => Promise<readonly StoreSessionRow[] | null>;
  /** this desktop's sparks: each id and its folder. May throw (its store unreadable). */
  readonly sparks: () => readonly { readonly id: SparkId; readonly folder: string }[];
  /** the live marks (S14.3) */
  readonly marks: () => readonly SessionMarkFacts[];
  readonly sweepSpacingMs?: number | undefined;
  readonly logger?: Logger | undefined;
}

const pairOf = (kind: string, native: string): string => `${kind}\u0000${native}`;

/** An epoch-ms time as ISO, or undefined for one that is no time. */
function isoOf(ms: number | null | undefined): string | undefined {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return undefined;
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

/** Whether `path` is `folder` or lies inside it, on component boundaries. */
function under(path: string, folder: string): boolean {
  // Rosetta may use / for a Windows cwd while the native home uses backslashes.
  const child = process.platform === "win32" ? path.replaceAll("\\", "/") : path;
  const parent = process.platform === "win32" ? folder.replaceAll("\\", "/") : folder;
  if (child === parent) return true;
  return child.startsWith(parent.endsWith("/") ? parent : `${parent}/`);
}

/** The folder as spelled and as the disk resolves it: rosetta keeps the agent's own spelling of its cwd. */
function spellings(folder: string): readonly string[] {
  try {
    const real = realpathSync(folder);
    return real === folder ? [folder] : [folder, real];
  } catch {
    return [folder];
  }
}

/** S17 item 5 — the kept run whose span (its first line's time up to the next run's) holds `firstAt`, else the
 * spark's earliest kept run; and the line's time, `firstAt` itself (a session rosetta cannot time takes its run's). */
function placeOf(
  runs: readonly SparkTranscriptRun[],
  firstAt: number | null | undefined,
): { readonly run: string; readonly at: string } | undefined {
  const earliest = runs[0];
  if (earliest === undefined) return undefined;
  const at = isoOf(firstAt);
  if (at === undefined || typeof firstAt !== "number")
    return { run: earliest.runtimeRunId, at: earliest.startedAt };
  let held = earliest;
  for (const run of runs) if (Date.parse(run.startedAt) <= firstAt) held = run;
  return { run: held.runtimeRunId, at };
}

/** S17 item 2 — the transcript ticket of a desktop that writes the spine says so. */
export function withSpine<T extends object>(ticket: T): T & { readonly spine: true } {
  return { ...ticket, spine: true };
}

export class SparkSpine {
  readonly #opts: SparkSpineOptions;
  readonly #logger: Logger;
  readonly #spacingMs: number;
  /** the runs whose moves wait for rosetta's id, by `spark/run`, in the order their first move came */
  readonly #waiting = new Map<string, Waiting>();
  /** rosetta's ids the reloads' `selected[]` rows gave (`listed`), by kind and native id */
  readonly #selected = new Map<string, Listed>();
  /** the sparks store's rows at its last read, by kind and native id */
  #stored = new Map<string, Listed>();
  /** per spark, the sessions its kept runs' `session` lines name, as last read or written (item 5) */
  readonly #named = new Map<SparkId, Set<string>>();
  #timer: NodeJS.Timeout | null = null;
  /** the rest of a drain, on the loop's next turn */
  #later: NodeJS.Immediate | null = null;
  #flight: Promise<void> | null = null;
  #queued = false;
  /** a drain was asked while a pass was under way: one more pass after it */
  #again = false;
  #disposed = false;

  constructor(opts: SparkSpineOptions) {
    this.#opts = opts;
    this.#logger = opts.logger ?? createNoopLogger();
    this.#spacingMs = opts.sweepSpacingMs ?? SWEEP_SPACING_MS;
  }

  /** At boot: every live mark of a spark's own run is a move again, by run, in the order of its time. What is written
   * already is passed over as it is reached (the recorder's `session()`). */
  restore(): void {
    if (this.#disposed) return;
    let marks: readonly SessionMarkFacts[];
    try {
      marks = this.#opts.marks();
    } catch (error) {
      this.#logger.warn("fieldd.spine.marks_unread", "The marks could not be read for the spine", {
        reason: error instanceof Error ? error.message : String(error),
      });
      return;
    }
    const own = marks
      .filter((mark) => mark.spark !== undefined && mark.run !== undefined)
      .map((mark, place) => ({ mark, place, at: Date.parse(mark.at) }))
      .sort((a, b) =>
        a.at === b.at || Number.isNaN(a.at - b.at) ? a.place - b.place : a.at - b.at,
      );
    for (const { mark } of own)
      this.#enqueue(
        mark.spark as SparkId,
        mark.run as string,
        mark.agent,
        mark.session,
        mark.at,
        mark.learned === "seed",
      );
    this.drain();
  }

  /** A run holds a session (`AgentRuntimeService.onSessionBound`): a spark's own run's move. */
  bound(bound: SessionBound): void {
    if (this.#disposed || bound.spark === undefined) return;
    this.#enqueue(
      bound.spark,
      bound.runtimeRunId,
      bound.provider,
      bound.nativeSessionId,
      bound.at,
      bound.learned === "seed",
    );
    this.drain();
  }

  /** A reload's `selected[]` rows (`IndexService.onSelected`): each `listed` one names rosetta's id. */
  selected(rows: readonly ReloadSelectedRow[]): void {
    if (this.#disposed) return;
    for (const row of rows) {
      if (row.state !== "listed") continue;
      const pair = pairOf(row.kind, row.native_session_id);
      this.#selected.delete(pair);
      this.#selected.set(pair, { id: row.session_id });
      if (this.#selected.size > SELECTED_KEPT_MAX) {
        const oldest = this.#selected.keys().next().value;
        if (oldest !== undefined) this.#selected.delete(oldest);
      }
    }
    this.drain();
    if (rows.length > 0) this.listingChanged();
  }

  /** rosetta's listing moved (a ready, the catalog's sessions, a reload): the sparks store is read again, once per
   * burst, one read at a time. Never throws. */
  listingChanged(): void {
    if (this.#disposed) return;
    if (this.#flight !== null) {
      this.#queued = true;
      return;
    }
    if (this.#timer !== null) return;
    this.#timer = setTimeout(() => {
      this.#timer = null;
      this.#fly();
    }, this.#spacingMs);
  }

  /** Every waiting run's moves, written as far as rosetta lists them (`#drainRun`). Cheap when nothing waits; at most
   * DRAIN_RUNS_MAX runs' files are read before the loop is given back, and the pass goes on from the next run on the
   * loop's next turn (never from the first again: a run whose move cannot be written yet would hold the rest). A drain
   * asked while a pass is under way runs one more pass after it. */
  drain(): void {
    if (this.#disposed || this.#waiting.size === 0) return;
    if (this.#later !== null) {
      this.#again = true;
      return;
    }
    this.#pass([...this.#waiting.keys()], 0);
  }

  #pass(keys: readonly string[], from: number): void {
    const catalog = this.#fromCatalog();
    let read = 0;
    for (let at = from; at < keys.length; at += 1) {
      if (read >= DRAIN_RUNS_MAX) {
        this.#later = setImmediate(() => {
          this.#later = null;
          if (!this.#disposed) this.#pass(keys, at);
        });
        return;
      }
      const key = keys[at] as string;
      const waiting = this.#waiting.get(key);
      if (waiting === undefined) continue;
      if (this.#drainRun(waiting, catalog)) read += 1;
      if (waiting.moves.length === 0) this.#waiting.delete(key);
    }
    if (this.#again) {
      this.#again = false;
      this.drain();
    }
  }

  /** One run's moves (S17 item 1; HR-V2, vfs-6, 2026-11-28): written in their order while rosetta lists each. A
   * move it does not list waits, and a later move it lists is written all the same, at its own time: an earlier
   * session that is never listed holds nothing back, and one listed later is written then, after it in the file and
   * before it by `at`, which is the chain's order (item 3), and the run's latest line follows it again (the recorder's
   * `session()`, so the file's last line is the session the run is in). A later move whose id the run's last line names
   * (`repeated`) waits behind the earlier ones: it says nothing now, and it is owed once one of them is written between
   * the two (a line written moves the run's last line, so every later move behind it is asked again: HR-V2, vfs-6,
   * 2026-11-28). Two moves of one session that come side by side as the ones between them are written stand as the
   * later one (the chain keeps an id's last line). The run stops at a file that holds no line yet. Answers whether the
   * run's file was read. */
  #drainRun(waiting: Waiting, catalog: ReadonlyMap<string, Listed>): boolean {
    let read = false;
    let at = 0;
    while (at < waiting.moves.length) {
      const move = waiting.moves[at] as Move;
      // every move before `at` waits: not listed, or behind one that is not
      const earlier = at > 0;
      const listed = earlier && move.behind ? undefined : this.#listedOf(move, catalog);
      if (listed === undefined) {
        at += 1;
        continue;
      }
      read = true;
      const wrote = this.#opts.recorder.session(
        waiting.spark,
        waiting.run,
        listed.id,
        this.#atOf(move, listed),
      );
      if (wrote === "absent") break;
      if (wrote === "repeated" && earlier) {
        move.behind = true;
        at += 1;
        continue;
      }
      waiting.moves.splice(at, 1);
      if (wrote !== "unwritten") {
        this.#named.get(waiting.spark)?.add(listed.id);
        for (let held = 0; held < at; held += 1) (waiting.moves[held] as Move).passed = true;
      }
      // the run's last line is this one now: a later move held behind the line before it is owed again
      if (wrote === "written")
        for (let later = at; later < waiting.moves.length; later += 1)
          (waiting.moves[later] as Move).behind = false;
      const before = waiting.moves[at - 1];
      const after = waiting.moves[at];
      if (
        before !== undefined &&
        after !== undefined &&
        before.kind === after.kind &&
        before.native === after.native
      ) {
        waiting.moves.splice(at - 1, 1);
        at -= 1;
      }
    }
    return read;
  }

  /** rosetta's id of a waiting move. A seeded move's time is the record's birth, not the move's: it waits for a
   * listing that times the session (the sparks store's, or the catalog's), never a reload's row alone. */
  #listedOf(move: Move, catalog: ReadonlyMap<string, Listed>): Listed | undefined {
    const pair = pairOf(move.kind, move.native);
    return move.seeded
      ? (this.#stored.get(pair) ?? catalog.get(pair))
      : (this.#selected.get(pair) ?? this.#stored.get(pair) ?? catalog.get(pair));
  }

  /** Resolves once no read of the listing and no drain waits or runs. */
  async idle(): Promise<void> {
    for (;;) {
      if (this.#flight !== null) await this.#flight;
      else if (this.#timer !== null)
        await new Promise((resolve) => setTimeout(resolve, this.#spacingMs));
      else if (this.#later !== null) await new Promise((resolve) => setImmediate(resolve));
      else return;
    }
  }

  /** How many moves wait for rosetta's id. */
  waiting(): number {
    let count = 0;
    for (const waiting of this.#waiting.values()) count += waiting.moves.length;
    return count;
  }

  /** Stop: what waits is dropped (the next boot asks again from the marks); a read in flight ends on its own. */
  dispose(): void {
    this.#disposed = true;
    if (this.#timer !== null) clearTimeout(this.#timer);
    this.#timer = null;
    if (this.#later !== null) clearImmediate(this.#later);
    this.#later = null;
    this.#queued = false;
    this.#again = false;
    this.#waiting.clear();
  }

  #enqueue(
    spark: SparkId,
    run: string,
    agent: string,
    native: string,
    at: string,
    seeded: boolean,
  ): void {
    const kind = this.#opts.kindOf(agent);
    if (kind === undefined) {
      this.#logger.debug(
        "fieldd.spine.kind_unknown",
        "A spark run's session has no kind to ask by",
        {
          spark,
          run,
        },
      );
      return;
    }
    const key = `${spark}/${run}`;
    let waiting = this.#waiting.get(key);
    if (waiting === undefined) {
      if (this.#waiting.size >= RUNS_WAITING_MAX) {
        const [oldest] = this.#waiting.keys();
        if (oldest !== undefined) {
          this.#waiting.delete(oldest);
          this.#logger.warn(
            "fieldd.spine.run_dropped",
            "Too many spark runs wait for their sessions to be listed; the oldest waits for the next boot",
            { waiting: RUNS_WAITING_MAX },
          );
        }
      }
      waiting = { spark, run, moves: [] };
      this.#waiting.set(key, waiting);
    }
    const moved: Move = { kind, native, at, seeded, behind: false, passed: false };
    const last = waiting.moves[waiting.moves.length - 1];
    if (last !== undefined && last.kind === kind && last.native === native) {
      // the same session said again (at an entry, a reattach) is no move; once a later move of the run was written
      // while it waited, it is one again, and the later of the two stands for both (the chain keeps an id's last line)
      if (last.passed) waiting.moves[waiting.moves.length - 1] = moved;
      return;
    }
    waiting.moves.push(moved);
    if (waiting.moves.length > MOVES_PER_RUN_MAX) {
      waiting.moves.shift();
      this.#logger.warn(
        "fieldd.spine.move_dropped",
        "A spark run's moves wait past the bound; the oldest waits for the next boot",
        { spark, run },
      );
    }
  }

  /** A move's line time: the move's own, or for a seeded one the session's first activity when that is later. */
  #atOf(move: Move, listed: Listed): string {
    if (!move.seeded || listed.firstAt === undefined) return move.at;
    const first = isoOf(listed.firstAt);
    const seededAt = Date.parse(move.at);
    return first !== undefined && (Number.isNaN(seededAt) || listed.firstAt > seededAt)
      ? first
      : move.at;
  }

  /** rosetta's ids of the waiting moves the reloads (for a seeded move, which a reload's row does not time) and the
   * sparks store did not name, from the catalog's rows: read once per drain, only while such a move waits. */
  #fromCatalog(): Map<string, Listed> {
    const wanted = new Set<string>();
    for (const waiting of this.#waiting.values())
      for (const move of waiting.moves) {
        const pair = pairOf(move.kind, move.native);
        if (this.#stored.has(pair)) continue;
        if (move.seeded || !this.#selected.has(pair)) wanted.add(pair);
      }
    const found = new Map<string, Listed>();
    if (wanted.size === 0) return found;
    try {
      for (const row of this.#opts.catalogRows()) {
        if (row.kind === undefined) continue;
        const pair = pairOf(row.kind, row.nativeSessionId);
        if (!wanted.has(pair)) continue;
        found.set(pair, {
          id: row.sessionId,
          firstAt: row.activity?.firstAt ?? row.startedAt,
        });
      }
    } catch (error) {
      this.#logger.warn("fieldd.spine.catalog_unread", "The catalog's rows could not be read", {
        reason: error instanceof Error ? error.message : String(error),
      });
    }
    return found;
  }

  #fly(): void {
    if (this.#disposed) return;
    this.#flight = this.#sweep().finally(() => {
      this.#flight = null;
      if (this.#queued && !this.#disposed) {
        this.#queued = false;
        this.listingChanged();
      }
    });
  }

  /** One read of the sparks store: its ids name what waits, then the sessions no line names are attached. */
  async #sweep(): Promise<void> {
    let rows: readonly StoreSessionRow[] | null;
    try {
      rows = await this.#opts.sparksSessions();
    } catch (error) {
      this.#logger.debug(
        "fieldd.spine.sparks_unread",
        "The sparks store's sessions could not be read; the next change asks again",
        { reason: error instanceof Error ? error.message : String(error) },
      );
      return;
    }
    if (this.#disposed || rows === null) return;
    const stored = new Map<string, Listed>();
    for (const row of rows) {
      const firstAt = typeof row.first_at === "number" ? row.first_at : undefined;
      stored.set(pairOf(row.kind, row.native_session_id), { id: row.session_id, firstAt });
    }
    this.#stored = stored;
    try {
      this.drain();
      this.#attach(rows);
    } catch (error) {
      this.#logger.warn(
        "fieldd.spine.sweep_failed",
        "The spine's read of the sparks store failed",
        {
          reason: error instanceof Error ? error.message : String(error),
        },
      );
    }
  }

  /** S17 item 5 — the sessions of the sparks store under each spark's folder that no mark and no line names. */
  #attach(rows: readonly StoreSessionRow[]): void {
    let sparks: readonly { readonly id: SparkId; readonly folder: string }[];
    try {
      sparks = this.#opts.sparks();
    } catch (error) {
      this.#logger.warn("fieldd.spine.sparks_unlisted", "The sparks could not be listed", {
        reason: error instanceof Error ? error.message : String(error),
      });
      return;
    }
    const marked = new Set<string>();
    for (const mark of this.#opts.marks()) {
      const kind = this.#opts.kindOf(mark.agent);
      if (kind !== undefined) marked.add(pairOf(kind, mark.session));
    }
    for (const spark of sparks) {
      const folders = spellings(spark.folder);
      const known = this.#named.get(spark.id);
      const candidates = rows.filter(
        (row) =>
          typeof row.cwd === "string" &&
          folders.some((folder) => under(row.cwd as string, folder)) &&
          !marked.has(pairOf(row.kind, row.native_session_id)) &&
          known?.has(row.session_id) !== true,
      );
      if (candidates.length === 0) continue;
      const runs = this.#runsOf(spark.id);
      if (runs === undefined || runs.length === 0) continue;
      const named = this.#namedIn(spark.id, runs);
      if (named === undefined) continue;
      const ordered = [...candidates].sort(
        (a, b) =>
          (a.first_at ?? Number.NEGATIVE_INFINITY) - (b.first_at ?? Number.NEGATIVE_INFINITY) ||
          a.session_id.localeCompare(b.session_id),
      );
      for (const row of ordered) {
        if (named.has(row.session_id)) continue;
        const place = placeOf(runs, row.first_at);
        if (place === undefined) break;
        const wrote = this.#opts.recorder.session(spark.id, place.run, row.session_id, place.at);
        if (wrote === "written" || wrote === "named" || wrote === "repeated")
          named.add(row.session_id);
      }
    }
  }

  #runsOf(spark: SparkId): readonly SparkTranscriptRun[] | undefined {
    try {
      return this.#opts.transcripts.runs(spark).runs;
    } catch (error) {
      this.#logger.warn("fieldd.spine.runs_unread", "A spark's runs could not be read", {
        spark,
        reason: error instanceof Error ? error.message : String(error),
      });
      return undefined;
    }
  }

  /** The sessions the spark's kept runs' lines name, read again; undefined when a run's file does not answer (nothing
   * is attached to a spark whose lines cannot all be read). */
  #namedIn(spark: SparkId, runs: readonly SparkTranscriptRun[]): Set<string> | undefined {
    const named = new Set<string>();
    for (const run of runs) {
      const read = this.#opts.transcripts.read(spark, run.runtimeRunId);
      if ("unavailable" in read) return undefined;
      if ("absent" in read) continue;
      for (const line of read.lines)
        if (line.kind === "session" && typeof line.session === "string") named.add(line.session);
    }
    this.#named.set(spark, named);
    return named;
  }
}
