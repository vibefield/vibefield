import { readdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import {
  type ComposeSparksHistoryClearResult,
  HISTORY_CLEAR_REFUSALS,
  SparkId,
  type SparkRecord,
} from "@vibefield/contracts";
import { createNoopLogger, type Logger } from "@vibefield/logging";
import { clearingRefusal, type HistoryBulks } from "./history-bulks";
import type { LiveRunsPort } from "./history-ports";
import { RpcCallError } from "./native-link";
import { recordOfSetAside } from "./signed-record";
import { runOfFile } from "./spark-transcript-lines";
import type { SparkTranscripts } from "./spark-transcripts";
import {
  addCleared,
  type Cleared,
  nothingCleared,
  ownFolder,
  removeTree,
} from "./storage-cache-clear";
import type { SparksHome } from "./store-homes";
import { syncParent } from "./vault/metadata";

// HR-V4 (2026-11-26; S16 item 8, HR-D17, HR-D18, HR-D30): CLEARING SPARK HISTORY, the one clear of the Sparks bulk, in
// Settings → Sparks and nowhere else. Every spark's conversations leave VibeField, the ones of sparks you deleted
// included; the sparks themselves stay, with their names, faces, folders and kept records.
//
// In order, under the clears' one lock (`HistoryBulks.sparksClear`):
//   1. refuse `splitting` and `reading` as S15.7 step 2 does, with the record's early try, changing nothing;
//   2. wait, within `wakesWithinMs`, for the sparks' wakes under way, and refuse `sparks-running` when one does not
//      answer; then stop every live run whose current session belongs to the sparks (S15.2's rule: it names a spark,
//      or works in the sparks' homes, so a crew started in a spark's own folder is one), and refuse the whole clear,
//      changing nothing, when one will not stop: UNAVAILABLE {service: "compose", state: "sparks-running", remaining,
//      sparks};
//   3. S15.7 steps 3 to 7 for the Sparks bulk: what its store holds, tombstoned with the sparks' live marks, the
//      record cleared and applied (the next generation of the store starts empty), then every older generation of
//      the sparks' store rosetta lists retired deleted, with no tomb (S16 item 8 step 10); once the store is read
//      the sparks' runs are looked at again, and one that began meanwhile refuses the clear before the try and any
//      tomb;
//   4. VibeField's own lines of each spark (its run files, `<run>.jsonl` in its folder of fieldd's) moved aside
//      together, to `SparksHome.cleared` (the same volume, so each move is one rename, and never in a backup); its
//      kept record (`kept.json`) is never touched;
//   5. for each spark, in one signed write: its `session` dropped (its next message starts a new conversation, never a
//      resume of the cleared one) and `historyClearedAt` set (ISO), which its thread says;
//   6. once the record is published, what was moved aside removed.
// Steps 4 and 5 run at step 3's commit point, as soon as the tombs are durable and before the record changes (HR-V4,
// 2026-11-27): the clear is committed there, and a spark still holding its session could be woken on
// it while the publish is refused, rolled back or never reached, its mark (later than the tomb) would revive the
// session (S14.1) and the next render would read the cleared conversation back. A clear refused before its tombs
// (the stop, the try, the tombs themselves) moves nothing and writes no record. With no sparks store in the record
// the clear is refused `reading` at step 1, by the record's early try (S15.7 as amended, 2026-11-28): there is no
// store to read. A store that lists nothing, with no live mark of the sparks', makes a plan that tombs nothing (after
// any Sparks clear, until a spark talks again): no tomb is written, so nothing commits the clear and I8 has nothing to
// finish, and steps 4 and 5 run at the same point in the other order (HR-V4, 2026-11-28): each spark's record first,
// and its lines only once its record is written, so a spark whose record could not be written keeps its session and
// its lines together for the next clear; with the sparks unread nothing is written or moved and the clear is refused
// `clear-failed`. A clear a fieldd left committed and
// unfinished is finished by I8 (`HistoryBulks.finishInterrupted`), which runs steps 4 and 5 for each spark that
// clear did not record yet, and step 6 once it publishes. I8 stops no run, so it leaves alone a spark born after the
// clear and a spark whose session is live now, and in every folder it moves only the conversations that began before
// the clear, never a live run's (HR-V4, 2026-11-27, 2026-11-28): a conversation begun after the clear is nobody's
// clear, and its lines stay. When one began is its first line's own signed time (2026-12-16; it was the file's time,
// which a vault that moved or came back from a backup does not keep). It waits while the runs this boot held are not
// settled (`HistoryBulks`).
// A spark's record is touched only by step 5's two fields; its home and its kept record never.
// 2026-12-16: the sparks' files may be on a drive that is unplugged, which lists like an empty one. So the home is asked
// at each end of steps 4 to 6, and a home that is gone is a clear that did not finish, never one with nothing to do:
// while tombs stand it keeps the clear from publishing, and I8 finishes it once the drive is back.

/** How long the Sparks clear waits for the sparks' wakes under way before it stops anything (HR-V4, 2026-11-27). A
 * wake that has not answered by then refuses the clear `sparks-running`, changing nothing, so one runtime that hangs
 * holds neither History's clears nor any other spark's wake. A fieldd choice, not a wire figure: room for a spawn. */
export const SPARK_WAKES_WITHIN_MS = 10_000;

export interface SparkHistoryClearOptions {
  /** History's bulks: the clears' one lock and the Sparks bulk's steps */
  readonly bulks: HistoryBulks;
  /** the runs live now, by the bulk their current session belongs to (the daemon wires it over the runtime) */
  readonly runs: LiveRunsPort;
  /** the sparks' records (`SparkStore`): the sparks that exist, and the one write that clears a spark's history */
  readonly store: {
    list(): readonly Pick<SparkRecord, "id" | "historyClearedAt" | "createdAt" | "session">[];
    clearHistory(id: SparkId, at: string): boolean;
  };
  /** where the sparks' folders of fieldd's are, one per spark, named by its id (`files`), and where their lines go
   * before they are removed (`cleared`) */
  readonly home: SparksHome;
  /** when the conversation a run file holds began (`SparkTranscripts.beganAt`) */
  readonly transcripts: Pick<SparkTranscripts, "beganAt">;
  /** the sparks' wakes under way, each (`SparkService.wakesUnderWay`; the daemon wires it): awaited before the stop,
   * so a wake that began before this clear was asked has its run live, and stopped with the rest. A wake asked after
   * it waits for the clear (`HistoryBulks.sparksClearUnderWay`). Bounded by `wakesWithinMs`. */
  wakes?(): readonly Promise<unknown>[];
  /** the bound on that wait (`SPARK_WAKES_WITHIN_MS` by default; a test seam) */
  readonly wakesWithinMs?: number;
  now(): Date;
  readonly logger?: Logger;
}

export class SparkHistoryClear {
  readonly #opts: SparkHistoryClearOptions;
  readonly #logger: Logger;

  constructor(opts: SparkHistoryClearOptions) {
    this.#opts = opts;
    this.#logger = opts.logger ?? createNoopLogger();
    // I8's finish of a Sparks clear runs this clear's own half (HR-V4, 2026-11-27)
    opts.bulks.setSparksOwnHalf({
      committed: (at) => this.#ownHalf(at, true).held === undefined,
      published: () => {
        this.#removeAside();
      },
    });
  }

  /** `compose.sparks.history.clear {}` (S16 item 8). */
  clear(clearToken?: string): Promise<ComposeSparksHistoryClearResult> {
    return this.#opts.bulks.sparksClear(async (steps) => {
      // 1. refuse, changing nothing
      await steps.refuseUnready();
      // a wake under way since before this clear was asked is answered first: its run is then live, and stopped below.
      // One that does not answer within the bound refuses the clear before anything is stopped or tombed, so the
      // clears' lock and the wakes waiting for this clear are let go (HR-V4, 2026-11-27).
      const unanswered = await this.#wakesUnanswered();
      if (unanswered > 0) {
        this.#logger.warn(
          "fieldd.compose.spark_wakes_unanswered",
          "A spark's wake did not answer; spark history was not cleared",
          { wakes: unanswered },
        );
        // one spark per wake: a wake is joined per spark, and a hatch is a spark of its own
        throw sparksRunning(
          "a spark's wake did not answer; nothing was cleared",
          unanswered,
          unanswered,
        );
      }
      // 2. every spark run stopped first (ruled 2026-11-26, Q6), or nothing is removed
      steps.confirmBeforeStop();
      const stop = await this.#opts.runs.stopIn("sparks");
      // a run that began after the stop is as live as one that would not stop: it names no spark here
      const stopped = new Set(stop.left.map((run) => run.runtimeRunId));
      const late = this.#opts.runs
        .liveIn("sparks")
        .filter((run) => !stopped.has(run.runtimeRunId))
        .map((run) => ({ runtimeRunId: run.runtimeRunId }));
      const left: readonly { runtimeRunId: string; spark?: string }[] = [...stop.left, ...late];
      if (stop.remaining > 0 || left.length > 0)
        throw sparksRunning(
          "a spark's run would not stop; nothing was cleared",
          Math.max(stop.remaining, left.length),
          sparksHolding(left),
        );
      const at = this.#opts.now().toISOString();
      // 3. History's half: S15.7 steps 3 to 7 for the Sparks bulk; at its commit point (the tombs durable, the
      // record not yet changed) steps 4 and 5. A failure of History's half before that point moved nothing.
      const own: { ran: boolean; cleared: number; failed: unknown; held: unknown } = {
        ran: false,
        cleared: 0,
        failed: undefined,
        held: undefined,
      };
      let figures: Awaited<ReturnType<typeof steps.commit>>;
      try {
        figures = await steps.commit(
          at,
          (tombedAt, tombed) => {
            if (!tombed) {
              // No tomb (the store listed nothing, and no live mark is the sparks'): nothing commits this clear and
              // I8 has nothing to finish, so a spark keeps its lines with its session. Throws only with the sparks
              // unread, before anything changed; what else it could not do is answered below, once the record is
              // published, which no tomb holds back (HR-V4, 2026-11-28).
              Object.assign(own, { ran: true, ...this.#ownHalfUntombed(tombedAt) });
              return;
            }
            Object.assign(own, { ran: true, ...this.#ownHalf(tombedAt, false) });
            // A spark whose record could not say the clear still holds the session the tombs name: a wake would
            // resume it and revive the tomb. The record is then not changed: the clear stays committed, and I8
            // retries that spark before it publishes (HR-V4, 2026-11-27).
            if (own.held !== undefined) throw own.held;
          },
          () => {
            // History's half has read every page of the sparks' store since the look after the stop. A spark's
            // session resumed through another door meanwhile (one the wake's wait does not hold) is live now: it
            // would be tombstoned and its lines moved from under its run. Refused as a run that would not stop,
            // before the try and any tomb, each such run a spark of its own (HR-V4, 2026-11-28).
            const began = this.#opts.runs.liveIn("sparks");
            if (began.length > 0)
              throw sparksRunning(
                "a spark's run began while its history was read; nothing was cleared",
                began.length,
                sparksHolding(began.map(() => ({}))),
              );
          },
        );
      } catch (error) {
        // what held the publish is in the log where it failed
        if (own.held !== undefined) throw unfinishedRefusal();
        throw error;
      }
      // From here the clear is published. What failed of the sparks' own half (their lines; with no tomb, a spark's
      // record too) is said, never answered as done, and the next clear runs every step again and finishes it.
      let unfinished: unknown = own.ran
        ? own.failed
        : new Error("the sparks' own half did not run");
      // 6. the lines moved aside are removed
      try {
        this.#removeAside();
      } catch (error) {
        unfinished ??= error;
        this.#logger.warn(
          "fieldd.compose.spark_lines_kept",
          "A spark's own lines could not all be removed; the next clear removes them",
          { reason: reasonOf(error) },
        );
      }
      const cleared = own.cleared;
      if (unfinished !== undefined) {
        this.#logger.warn(
          "fieldd.compose.spark_history_unfinished",
          "Spark history's clear was published and did not finish; the next clear finishes it",
          { sparks: cleared, reason: reasonOf(unfinished) },
        );
        throw unfinishedRefusal();
      }
      this.#logger.info("fieldd.compose.spark_history_cleared", "Spark history was cleared", {
        conversations: figures.sessions,
        sparks: cleared,
        stopped: stop.stopped,
      });
      return {
        cleared: { conversations: figures.sessions, bytes: figures.bytes },
        sparks: cleared,
        stopped: stop.stopped,
      };
    }, clearToken);
  }

  /** Steps 4 and 5, at the commit point of the clear whose tombs were written at `at`: the run files moved aside, then
   * the records written, for every spark (`onlyUnrecorded` false: the clear itself, every spark run stopped) or, for
   * I8's finish (true), which stops no run and never touches a conversation begun after the clear, the records of
   * each spark that was born by `at`, whose record does not yet say a clear at or after `at`, and whose session is
   * not live now; in EVERY folder I8 moves only the conversations that began before `at` (HR-V4, 2026-11-28: the
   * clear's own half had moved those at its commit point, so in the folder of a spark it takes, "every file" added
   * exactly the lines written since; and a spark whose record a wake already wrote still has its older lines when
   * fieldd died before the half ran); and I8 never moves the file of a run live now, in any folder. Answers the
   * records written, the first failure, and the first failure that may leave a spark holding the session the tombs
   * name (`held`: the sparks unread, the live runs unread in I8, a record not written), that leaves everything where it
   * was (the sparks' home gone), or that left I8 a line it could not date or move: each keeps the clear from publishing.
   * What failed is logged and the rest still runs. */
  #ownHalf(
    at: string,
    onlyUnrecorded: boolean,
  ): { cleared: number; failed: unknown; held: unknown } {
    let failed: unknown;
    let held: unknown;
    let sparks:
      | readonly Pick<SparkRecord, "id" | "historyClearedAt" | "createdAt" | "session">[]
      | undefined;
    try {
      sparks = this.#opts.store.list();
    } catch (error) {
      failed = error;
      held = error;
      this.#logger.warn(
        "fieldd.compose.spark_history_unread",
        "The sparks could not be read to clear their history",
        { reason: reasonOf(error) },
      );
    }
    // I8's finish stops no run: a spark whose session is live now is talking, and is left as it is
    let live: ReadonlySet<string> = new Set();
    if (onlyUnrecorded && sparks !== undefined)
      try {
        live = new Set(this.#opts.runs.liveIn("sparks").map((run) => run.runtimeRunId));
      } catch (error) {
        failed ??= error;
        held ??= error;
        sparks = undefined;
        this.#logger.warn(
          "fieldd.compose.spark_runs_unread",
          "The sparks' live runs could not be read; the sparks' own half of the clear waits",
          { reason: reasonOf(error) },
        );
      }
    const since = Date.parse(at);
    const due = (sparks ?? []).filter(
      (spark) =>
        !onlyUnrecorded ||
        ((typeof spark.historyClearedAt !== "string" ||
          !(Date.parse(spark.historyClearedAt) >= since)) &&
          // born by the clear: a spark hatched after it has no date of its own, and is no conversation it cleared
          !(Date.parse(spark.createdAt) > since) &&
          (spark.session === undefined || !live.has(spark.session.runtimeRunId))),
    );
    if (onlyUnrecorded)
      for (const spark of sparks ?? [])
        if (spark.session !== undefined && live.has(spark.session.runtimeRunId))
          this.#logger.info(
            "fieldd.compose.spark_history_live_left",
            "A spark talking now was left as it is by the finish of a Sparks clear",
            { spark: spark.id },
          );
    // step 4: the lines; with the sparks or the live runs unread, I8's finish waits, and leaves the lines
    const which = !onlyUnrecorded ? "all" : sparks === undefined ? "none" : "older";
    try {
      this.#moveRunFilesAside(at, which, live);
    } catch (error) {
      failed ??= error;
      // the clear itself answers what it left; I8 answers nobody, so it stays unfinished for the next ready instead
      if (onlyUnrecorded) held ??= error;
      this.#logger.warn(
        "fieldd.compose.spark_lines_kept",
        "A spark's own lines could not all be moved aside; they are tried again later",
        { reason: reasonOf(error) },
      );
    }
    // step 5: each spark's record, its session dropped, the clear's date set
    let cleared = 0;
    for (const spark of due) {
      try {
        if (this.#opts.store.clearHistory(spark.id, at)) cleared += 1;
      } catch (error) {
        failed ??= error;
        held ??= error;
        this.#logger.warn(
          "fieldd.compose.spark_history_unrecorded",
          "A spark's record could not say its history was cleared; its session still stands",
          { spark: spark.id, reason: reasonOf(error) },
        );
      }
    }
    try {
      this.#opts.home.check();
    } catch (error) {
      failed ??= error;
      held ??= error;
      this.#logger.warn(
        "fieldd.compose.spark_history_home_gone",
        "Where the sparks' files are kept is gone; their own half of the clear waits for it",
        { reason: reasonOf(error) },
      );
    }
    return { cleared, failed, held };
  }

  /** Steps 5 and 4, in that order, of a Sparks clear whose plan tombed nothing (HR-V4, 2026-11-28): no tomb commits
   * it and I8 has nothing to finish, so no part of it is left for a finisher. The sparks are read; each spark's record
   * is written; only then are the run files moved aside, in every folder but that of a spark whose record could not
   * be written (a deleted spark's folder moves: the sparks were read). A spark whose record could not be written thus
   * keeps its session and its lines together, and the next clear takes both. Throws only with the sparks unread,
   * having written and moved nothing. Answers the records written and the first failure. */
  #ownHalfUntombed(at: string): { cleared: number; failed: unknown } {
    let sparks: readonly Pick<SparkRecord, "id">[];
    try {
      sparks = this.#opts.store.list();
    } catch (error) {
      this.#logger.warn(
        "fieldd.compose.spark_history_unread",
        "The sparks could not be read to clear their history; nothing of theirs was changed",
        { reason: reasonOf(error) },
      );
      throw error;
    }
    let cleared = 0;
    let failed: unknown;
    const unrecorded = new Set<string>();
    for (const spark of sparks) {
      try {
        if (this.#opts.store.clearHistory(spark.id, at)) cleared += 1;
      } catch (error) {
        failed ??= error;
        unrecorded.add(spark.id);
        this.#logger.warn(
          "fieldd.compose.spark_history_unrecorded",
          "A spark's record could not say its history was cleared; its session and its lines still stand",
          { spark: spark.id, reason: reasonOf(error) },
        );
      }
    }
    try {
      this.#moveRunFilesAside(at, "all", new Set(), unrecorded);
    } catch (error) {
      failed ??= error;
      this.#logger.warn(
        "fieldd.compose.spark_lines_kept",
        "A spark's own lines could not all be moved aside; the next clear removes them",
        { reason: reasonOf(error) },
      );
    }
    return { cleared, failed };
  }

  /** The run files of every spark folder, as `which` says (every one, only the conversations that began before `at`, or
   * none), moved aside together into one folder of `cleared`, each as `<spark>.<file>`, but never the file of a run in
   * `live`, and nothing in the folder of a spark in `skip`. Only regular files named as runs move, with a run file its
   * store set aside (HR-V4, 2026-11-27: it holds the same lines): `kept.json` and anything else stay. A folder whose
   * lines could not be moved does not keep the others'; the first failure is thrown once they are done. One none of
   * whose lines verifies names no time, so I8 leaves it, and the next clear takes it. */
  #moveRunFilesAside(
    at: string,
    which: "all" | "older" | "none",
    live: ReadonlySet<string>,
    skip: ReadonlySet<string> = new Set(),
  ): void {
    if (which === "none") return;
    const { home } = this.#opts;
    const since = Date.parse(at);
    let aside: string | undefined;
    let moved: string | undefined;
    let failed: { readonly error: unknown } | undefined;
    for (const spark of this.#sparks()) {
      if (skip.has(spark)) continue;
      const folder = join(home.files, spark);
      try {
        const runs = entriesOf(folder).filter((entry) => {
          if (!entry.isFile()) return false;
          const run = runOfClearedFile(entry.name);
          if (run === undefined || live.has(run)) return false;
          if (which === "all") return true;
          const began = this.#opts.transcripts.beganAt(spark, run, entry.name);
          return began !== undefined && Date.parse(began) < since;
        });
        if (runs.length === 0) continue;
        aside ??= this.#newAside(since);
        for (const { name } of runs) {
          const to = join(aside, `${spark}.${name}`);
          renameSync(join(folder, name), to);
          moved = to;
        }
      } catch (error) {
        failed ??= { error };
      }
    }
    // On the disk before the record says the clear, so a power cut brings no line back. One flush for every move: the
    // volume's journal carries the renames before it, and a flush each is a fifth of a second on a USB disk.
    if (moved !== undefined) syncParent(moved);
    home.check();
    if (failed !== undefined) throw failed.error;
  }

  /** The sparks' wakes under way, awaited up to `wakesWithinMs`: answers how many had not answered by then. */
  async #wakesUnanswered(): Promise<number> {
    let wakes: readonly Promise<unknown>[];
    try {
      wakes = this.#opts.wakes?.() ?? [];
    } catch {
      wakes = [];
    }
    if (wakes.length === 0) return 0;
    const pending = new Set(wakes);
    for (const wake of wakes)
      void wake.then(
        () => pending.delete(wake),
        () => pending.delete(wake),
      );
    let timer: ReturnType<typeof setTimeout> | undefined;
    const bound = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, this.#opts.wakesWithinMs ?? SPARK_WAKES_WITHIN_MS);
    });
    try {
      await Promise.race([Promise.allSettled(wakes), bound]);
    } finally {
      clearTimeout(timer);
    }
    return pending.size;
  }

  /** Step 6: everything moved aside removed, an earlier clear's too. */
  #removeAside(): void {
    const { home } = this.#opts;
    home.check();
    for (const { name } of entriesOf(home.cleared))
      rmSync(join(home.cleared, name), { recursive: true, force: true });
    home.check();
  }

  /** Settings → Storage's clear (2026-12-19): what earlier clears moved aside and never removed. While a Sparks clear
   * is asked, under way or left to be finished, what is aside is that clear's own: it stays and is counted as kept.
   * The listing and that answer are taken in one turn, and a clear that begins afterwards makes a folder of a name
   * that is not in the listing, so nothing of a running clear is ever removed here. */
  async clearAside(): Promise<Cleared> {
    const { home, bulks } = this.#opts;
    const done = nothingCleared();
    home.check();
    if (!(await ownFolder(home.cleared))) return done;
    const names = entriesOf(home.cleared).map((entry) => entry.name);
    if (bulks.clearing("sparks") || bulks.sparksClearUnderWay() !== undefined) {
      done.kept += names.length;
      return done;
    }
    for (const name of names) addCleared(done, await removeTree(join(home.cleared, name)));
    home.check();
    return done;
  }

  /** The sparks that have a folder of fieldd's own, a deleted spark's included. */
  #sparks(): SparkId[] {
    this.#opts.home.check();
    return entriesOf(this.#opts.home.files).flatMap((entry) =>
      entry.isDirectory() ? (SparkId.safeParse(entry.name).data ?? []) : [],
    );
  }

  /** A new folder in `cleared`, named by the clear's time. */
  #newAside(since: number): string {
    const { home } = this.#opts;
    home.mkdir(home.cleared);
    const taken = new Set(entriesOf(home.cleared).map((entry) => entry.name));
    const stamp = String(Number.isFinite(since) ? since : 0);
    let name = stamp;
    for (let n = 1; taken.has(name); n++) name = `${stamp}-${n}`;
    const aside = join(home.cleared, name);
    home.mkdir(aside);
    return aside;
  }
}

/** "Couldn't stop ‹N› sparks." (S16 item 8, as amended 2026-11-27): the different sparks the runs left name, plus one
 * for each run that names none. */
export function sparksHolding(left: readonly { readonly spark?: string | undefined }[]): number {
  const named = new Set<string>();
  let unnamed = 0;
  for (const run of left) {
    if (run.spark === undefined) unnamed += 1;
    else named.add(run.spark);
  }
  return named.size + unnamed;
}

/** The Sparks clear refused, changing nothing, while a spark's run is live (S16 item 8): `remaining` counts the
 * runs, `sparks` the sparks they are. Retryable. */
function sparksRunning(words: string, remaining: number, sparks: number): RpcCallError {
  return new RpcCallError("UNAVAILABLE", words, true, {
    service: HISTORY_CLEAR_REFUSALS.SERVICE_COMPOSE,
    state: HISTORY_CLEAR_REFUSALS.STATE_SPARKS_RUNNING,
    remaining,
    sparks,
  });
}

/** A run file's run: `<run>.jsonl`, or such a file its store set aside (`<run>.jsonl.<why>-<ms>`, `setAsideFile`),
 * which still holds the run's lines. */
export function runOfClearedFile(name: string): string | undefined {
  return runOfFile(recordOfSetAside(name) ?? name);
}

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The clear's own half that did not finish, from the tombs on (a spark's record not written, the sparks unread, a
 * spark's lines left in place): the clear is committed, and answers `clearing` (S16 item 8 as amended,
 * 2026-11-28; it answered `compose`/`records-unreadable`, and the window said nothing was removed). I8 finishes a
 * clear whose tombs stand unpublished; what is left once the record is published (a spark's lines, or with no tomb
 * a spark's record and its lines), the next clear finishes. What failed is in the log alone (HR-V4, 2026-11-28): a
 * disk's failure names a path under the user's root, and the window reads the state, never the words. */
function unfinishedRefusal(): RpcCallError {
  return clearingRefusal(
    "spark history's clear did not finish; it is finished at the next ready, or by the next clear",
  );
}

function entriesOf(dir: string) {
  try {
    return readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}
