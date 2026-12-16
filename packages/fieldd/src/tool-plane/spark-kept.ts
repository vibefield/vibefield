import { chmodSync } from "node:fs";
import { basename, join } from "node:path";
import {
  RECORD_STORES,
  SPARK_KEPT_FILE,
  SPARK_KEPT_FORMAT,
  SparkId,
  SparkKeptRecord,
} from "@vibefield/contracts";
import { createNoopLogger, type Logger } from "@vibefield/logging";
import {
  commitRecordFile,
  RecordSigner,
  recordsUnreadable,
  type SetAsideWhy,
  StoreGuard,
  setAsideFile,
  sweepRecordTemps,
  UNREADABLE_WORDS,
} from "../signed-record";
import { runOfFile } from "../spark-transcript-lines";
import type { SparksHome } from "../store-homes";

// Item 159 (step0-items-158-159.md §4; TH0-Q11 (b), ruled 2026-11-04) — the spark's kept record: what fieldd keeps for
// one spark beyond its SparkRecord, for the slices that keep something per spark across a restart (1′'s watches and
// held wakes, SP-1e2's crews). Each spark has a folder of fieldd's own in `SparksHome.files` (the storage vault's, or
// LAYOUT.SPARK_FILES_DIR with none), named by its id, 0700 in a 0700 directory, never in the spark's home; its kept
// record is one file in it, SPARK_KEPT_FILE, 0600, signed by fieldd's one record signer under
// LAYOUT.SPARK_FILES_KEY_FILE in the profile, the folder's one key, which TH-1's run files beside it share.
// - The record's `spark` is inside the signature and names its folder: one copied into another spark's folder is
//   refused there. A file that is unsigned, does not verify, does not parse, is exposed to other users, or names
//   another spark is set aside for a human and never served. That holds against an edit. It is no wall against an
//   agent that reads the key, which is 0600 to the same uid, as the sparks' is (EL7).
// - An update re-reads the file first, so a section another writer kept meanwhile survives, and so does one this build
//   does not know (the record is OPEN). It is on the disk when the update answers, and the update throws when the disk
//   does not take it, so a writer acts only on what a restart finds.
// - Read once at boot (`restore`). No door serves it, and no section is this item's: each slice adds its own.
// - Item 172: a folder it cannot list, or a record the disk does not answer, is left where it is; a boot read that
//   fails never stops fieldd, and every update refuses after, until fieldd restarts on a disk that answers. A record a
//   newer VibeField wrote is kept for it, never served or written over (StoreGuard, signed-record.ts). A folder where
//   a record's file is, is not a record: it is set aside like one.

export interface SparkKeptStoreOptions {
  /** where the sparks' folders are (`files`) */
  readonly home: SparksHome;
  /** LAYOUT.SPARK_FILES_KEY_FILE, absolute */
  readonly keyPath: string;
  readonly logger?: Logger | undefined;
  readonly now?: () => Date;
  /** item 172 — the record file's read, a seam for a disk that does not answer (tests) */
  readonly readFile?: ((path: string) => string) | undefined;
}

/** Whether a file in a spark's folder is one the folder's key signs: its kept record, or a run's lines. */
export const isSignedSparkFile = (name: string): boolean =>
  name === SPARK_KEPT_FILE || runOfFile(name) !== undefined;

/** `RecordSignerOptions.holds` for the sparks' folders, whose one key the kept records and the run files share. Asked
 * of a vault alone: in the profile the key stands beside the folders and goes with them. */
export const sparkFilesHeld = (home: SparksHome, guard: StoreGuard): boolean =>
  home.managed &&
  guard
    .entries(home.files)
    .some(
      (spark) =>
        spark.isDirectory() &&
        SparkId.safeParse(spark.name).success &&
        guard.entries(join(home.files, spark.name)).some((file) => isSignedSparkFile(file.name)),
    );

export class SparkKeptStore {
  readonly #signer: RecordSigner;
  readonly #logger: Logger;
  readonly #now: () => Date;
  readonly #guard: StoreGuard;

  constructor(private readonly opts: SparkKeptStoreOptions) {
    this.#logger = opts.logger ?? createNoopLogger();
    this.#guard = new StoreGuard({
      store: "spark-kept",
      format: SPARK_KEPT_FORMAT,
      refusal: () =>
        recordsUnreadable(RECORD_STORES.SERVICE_COMPOSE, UNREADABLE_WORDS.sparks, false),
      home: opts.home,
      logger: this.#logger,
    });
    this.#now = opts.now ?? (() => new Date());
    this.#signer = new RecordSigner({
      keyPath: opts.keyPath,
      logger: this.#logger,
      readFile: opts.readFile,
      holds: () => sparkFilesHeld(opts.home, this.#guard),
    });
  }

  /** One spark's record, when it verifies; throws the store's refusal when it cannot be read. */
  get(spark: SparkId): SparkKeptRecord | undefined {
    this.#guard.check();
    return this.#read(spark);
  }

  /** Every record that verifies, by its spark's id: a folder not named as a spark, or one with no kept record (only
   * the files later slices keep there), is passed over, and so is a name that is no folder. Throws the store's refusal
   * when its folder or a record cannot be read. */
  list(): SparkKeptRecord[] {
    return this.#sparks().flatMap((spark) => this.#read(spark) ?? []);
  }

  /** Item 172 — the boot's one read: how many records verify. It never throws: a store that cannot be read says so
   * and fieldd boots on. A write a killed fieldd left unfinished is swept first. */
  restore(): number {
    return this.#guard.boot(() => {
      const { home } = this.opts;
      for (const spark of this.#sparks())
        sweepRecordTemps(home, join(home.files, spark), (name) => name === SPARK_KEPT_FILE);
      return this.list().length;
    }, 0);
  }

  #sparks(): SparkId[] {
    return this.#guard
      .entries(this.opts.home.files)
      .flatMap((entry) => (entry.isDirectory() ? (SparkId.safeParse(entry.name).data ?? []) : []))
      .sort();
  }

  /** Re-read the spark's record (a fresh one when it has none), apply `fn`, and keep what it answers, signed and
   * written through, the spark and the time its own; the record kept is answered. Throws when the contract refuses it
   * or the disk does not take it. */
  update(spark: SparkId, fn: (kept: SparkKeptRecord) => SparkKeptRecord): SparkKeptRecord {
    // item 172: never written over what could not be read, or what a newer VibeField kept
    this.#guard.writable(spark);
    const now = this.#now().toISOString();
    const current = this.#read(spark) ?? { format: SPARK_KEPT_FORMAT, spark, updatedAt: now };
    const { signature: _previous, ...next } = SparkKeptRecord.parse({
      ...fn(current),
      format: SPARK_KEPT_FORMAT,
      spark,
      updatedAt: now,
    }) as SparkKeptRecord & { signature?: string };
    // the re-read above may have found a newer VibeField's record
    this.#guard.writable(spark);
    const { home } = this.opts;
    const folder = join(home.files, spark);
    try {
      const signature = this.#signer.sign(next);
      for (const each of [home.files, folder]) {
        home.mkdir(each);
        chmodSync(each, 0o700);
      }
      commitRecordFile(
        home,
        join(folder, SPARK_KEPT_FILE),
        `${JSON.stringify({ ...next, signature })}\n`,
      );
    } catch (error) {
      this.#guard.refused(error);
    }
    return next;
  }

  #read(spark: string): SparkKeptRecord | undefined {
    const path = join(this.opts.home.files, spark, SPARK_KEPT_FILE);
    const read = this.#signer.read(path);
    if ("unavailable" in read) return this.#guard.unavailable(path, read.unavailable);
    // nothing there, or no record, is said only of a home that is still there
    if (!("body" in read)) this.#guard.here();
    if ("why" in read) return this.#setAside(path, spark, read.why);
    if ("absent" in read) return undefined;
    if (this.#guard.newer(spark, path, read.body)) return undefined;
    const parsed = SparkKeptRecord.safeParse(read.body);
    if (!parsed.success) return this.#setAside(path, spark, "unreadable");
    // signed for another spark: a record copied into this spark's folder
    if (parsed.data.spark !== spark) return this.#setAside(path, spark, "forged");
    return parsed.data;
  }

  #setAside(path: string, spark: string, why: SetAsideWhy): undefined {
    const aside = setAsideFile(path, why);
    this.#logger.warn(
      "fieldd.spark_kept.set_aside",
      `A spark's kept record is ${why}; set aside, never served`,
      { spark, why, aside: basename(aside) },
    );
    return undefined;
  }
}
