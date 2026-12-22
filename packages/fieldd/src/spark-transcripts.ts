import {
  appendFileSync,
  chmodSync,
  closeSync,
  openSync,
  readFileSync,
  readSync,
  statSync,
} from "node:fs";
import { basename, join } from "node:path";
import {
  type ComposeSayChip,
  type CrewId,
  RECORD_STORES,
  SPARK_TRANSCRIPT,
  SPARK_TRANSCRIPT_FORMAT,
  SPARK_TRANSCRIPT_SERVICE,
  type SparkId,
  type SparkTranscriptKnownLine,
  type SparkTranscriptRun,
  sparkTranscriptLineOf,
} from "@vibefield/contracts";
import { createNoopLogger, type Logger } from "@vibefield/logging";
import { markedText, type QueuedInput } from "./agent-input-queue";
import { RpcCallError } from "./native-link";
import { ownLive, type RunEntered, type RunEnteredAgent } from "./run-entry";
import {
  RecordSigner,
  recordExposed,
  recordsUnreadable,
  type SetAsideWhy,
  StoreGuard,
  setAsideFile,
  UNREADABLE_WORDS,
} from "./signed-record";
import {
  beganAt,
  firstLineOf,
  isKeptRunId,
  isKeptSparkId,
  type LineVerifier,
  RUN_FILE_SUFFIX,
  readLines,
  runOfFile,
  tailOf,
} from "./spark-transcript-lines";
import type { SparksHome } from "./store-homes";
import { sparkFilesHeld } from "./tool-plane/spark-kept";
import type { PartialToHost } from "./transcripts/protocol";

// TH-1 — THE SPARK'S TRANSCRIPT, KEPT (TH0-Q1 = O1, VF-PM 2026-11-04 05:01Z; DESIGN.md §8 "Chat's thread", the
// spark's transcript; the line and the wire are contracts' `spark-transcript.ts`). VibeField keeps a spark's
// conversation as its own record, never the vendor's file and never History's (AR-L1): one JSONL file per run,
// `<runtimeRunId>.jsonl`, in the spark's own folder of fieldd's (item 159's, `SparksHome.files`/<sparkId>: the storage
// vault's, or LAYOUT.SPARK_FILES_DIR with none), 0600 in 0700, beside its kept record and never in its home, which is
// its agent's cwd.
// - Each line is MAC'd by the folder's one key (SPARK_FILES_KEY_FILE, the kept record's signer) over {spark, run, line},
//   so the spark, the run and the line's place are inside it. A reader drops and counts a line that does not verify,
//   one copied from another file, and a replayed seq (`spark-transcript-lines.ts`, which the worker shares). That holds
//   against an edit; the key is 0600 to the same uid, so it is no wall against an agent that reads it (EL7).
// - Item 172's rule (DESIGN.md §9 "What VibeField keeps, when it cannot read it"; RecordSigner's four kinds, read line
//   by line here, through a StoreGuard of its own): a line that fails its check is never served, only counted; a run's
//   file open to other users is set aside; a file or folder the disk does not hand over after RECORD_STORES.READ_TRIES
//   is left where it is, never served and never written over, said in the log, and the door that reads it refuses in
//   fieldd's words (UNAVAILABLE {spark-transcripts, records-unreadable}), never with an empty list; a run's file that
//   holds a newer VibeField's line is never written to again.
// - Appended, never rewritten: a line once written stands, and what a later line says (an outcome, a reply's last
//   words) is read as the latest by the reader. 2026-12-16: a piece of a line that a crash left at a file's end takes
//   no line after it: the next one starts on a line of its own, and the piece is dropped and counted.
// - 2026-12-16: while the drive the folders are on is gone, or a vault holds conversations and the profile has no key
//   for them, every read is that same refusal and no line is written; nothing is made where the drive was.
// - Kept whole, for the spark's life: it goes when the spark is deleted, which RU-19's ⋯ owns and is unbuilt.
//
// The recorder writes it. It listens to a spark's OWN runs only, as the agent runtime enters them (`entered`), and to
// fieldd's own facts as the daemon hands them: your words as a say queued them (`said`), what the input queue made of
// them (`outcome`), VibeField's acts (`act`), and the calls the tool plane served (`served`). Its agents' runs, plain
// runs and a flow's steps are not recorded at TH-1.

/** A run line is small: the first line of a run's file is read in at most this many bytes. */
const FIRST_LINE_BYTES = 64 * 1024;

/** A tool's `detail`, at most (the contract's bound). */
const DETAIL_MAX = 2_000;

/** A line's body as a writer hands it: its kind's own fields, `at` when it is not now. */
export type TranscriptBody =
  | { readonly kind: "run"; readonly runtimeRunId: string; readonly fresh: boolean }
  | {
      readonly kind: "you";
      readonly via: "chat" | "terminal";
      readonly text: string;
      readonly input?: string | undefined;
      readonly requestId?: string | undefined;
      readonly state?: string | undefined;
      readonly chips?: readonly ComposeSayChip[] | undefined;
    }
  | {
      readonly kind: "outcome";
      readonly of: string;
      readonly state: string;
      readonly reason?: string | undefined;
    }
  | {
      readonly kind: "reply";
      readonly messageId: string;
      readonly turn?: string | undefined;
      readonly text: string;
    }
  | {
      readonly kind: "tool";
      readonly toolCallId: string;
      readonly turn?: string | undefined;
      readonly toolKind: string;
      readonly detail?: string | undefined;
      readonly ours?: true | undefined;
    }
  | {
      readonly kind: "act";
      readonly what: string;
      readonly text: string;
      /** SP-1e2 — the crew a `crew` act names (SPE-Q39 (a)) */
      readonly crew?: CrewId | undefined;
    }
  | { readonly kind: "turn"; readonly edge: string; readonly turn?: string | undefined }
  | { readonly kind: "gap"; readonly since: string }
  | {
      /** HR-V2 (vfs-6, 2026-11-28; S17 item 1) — the thread's spine: rosetta's own session id, never the agent's */
      readonly kind: "session";
      readonly session: string;
      /** the time of the move (ISO), never of rosetta's listing */
      readonly at: string;
    };

/** What the recorder's `session()` did: the line `written`; nothing written since a line of the run names this same
 * move (`named`), or since the run's last `session` line names the same id (`repeated`: never twice in a row); the
 * run's file holds no line yet, so the line waits (`absent`); or the file or the line the disk did not hand over or
 * take (`unwritten`, said in the log). HR-V2 (vfs-6, 2026-11-28): `repeated` is told apart from `named`,
 * since the spine writes a later move before an earlier one rosetta does not list, and a repeat written then may be
 * owed once the earlier one is (spark-spine.ts). */
export type SpineWrite = "written" | "named" | "repeated" | "absent" | "unwritten";

/** One run's file read back: its lines that verify, in order, and how many did not; or why it could not be read. */
export type TranscriptRead =
  | { readonly lines: readonly SparkTranscriptKnownLine[]; readonly dropped: number }
  | { readonly absent: true }
  | { readonly unavailable: string };

/** A spark's runs as its folder holds them, oldest first. */
export interface TranscriptRuns {
  readonly runs: readonly SparkTranscriptRun[];
}

export interface SparkTranscriptsOptions {
  /** where each spark's folder is (`files`), item 159's */
  readonly home: SparksHome;
  /** LAYOUT.SPARK_FILES_KEY_FILE, absolute: the folder's one key */
  readonly keyPath: string;
  readonly logger?: Logger | undefined;
  readonly now?: () => Date;
}

/** A run's file read back, in RecordSigner's four kinds (item 172): its text, whose lines are each checked
 * (`spark-transcript-lines.ts`); why it is not a record and is set aside; the errno of a disk that did not answer; or
 * nothing there. */
type FileRead =
  | { readonly text: string }
  | { readonly why: Extract<SetAsideWhy, "exposed" | "unreadable"> }
  | { readonly absent: true }
  | { readonly unavailable: string };

const errnoOf = (error: unknown): string => {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  return typeof code === "string" && code !== "" ? code : "EIO";
};

/** A file's first `bytes`. */
function readHead(path: string, bytes: number): string {
  const fd = openSync(path, "r");
  try {
    const buffer = Buffer.alloc(bytes);
    return buffer.subarray(0, readSync(fd, buffer, 0, bytes, 0)).toString("utf8");
  } finally {
    closeSync(fd);
  }
}

/** Read a run's file by RecordSigner's rule, tried RECORD_STORES.READ_TRIES times while the disk does not answer: one
 * whose mode lets group or others at it is exposed; a folder, or anything else that is not a regular file, is not a
 * record; nothing there (ENOENT, or ENOTDIR: a file where its folder would be) is absent; past the last try, the
 * disk's last word. */
function readTried(path: string, bytes?: number): FileRead {
  let code = "EIO";
  for (let attempt = 0; attempt < RECORD_STORES.READ_TRIES; attempt += 1) {
    try {
      const stat = statSync(path);
      if (!stat.isFile()) return { why: "unreadable" };
      if (recordExposed(path)) return { why: "exposed" };
      return { text: bytes === undefined ? readFileSync(path, "utf8") : readHead(path, bytes) };
    } catch (error) {
      code = errnoOf(error);
      if (code === "ENOENT" || code === "ENOTDIR") return { absent: true };
    }
  }
  return { unavailable: code };
}

/** An object without the fields it leaves undefined: a line says what it holds, and its MAC is over just that. */
function defined(fields: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
}

export class SparkTranscripts {
  readonly #signer: RecordSigner;
  readonly #verify: LineVerifier;
  readonly #logger: Logger;
  /** item 172's guard: the folder listed and a file the disk did not answer refused in fieldd's words, a newer
   * VibeField's run held */
  readonly #guard: StoreGuard;
  readonly #now: () => Date;
  /** each run's next seq, once its file has been read (`spark/run`) */
  readonly #next = new Map<string, number>();
  /** the runs whose file the disk refused, said once each until it answers again */
  readonly #refused = new Set<string>();
  readonly #listeners = new Set<
    (spark: SparkId, run: string, line: SparkTranscriptKnownLine) => void
  >();

  constructor(readonly opts: SparkTranscriptsOptions) {
    this.#logger = opts.logger ?? createNoopLogger();
    this.#now = opts.now ?? (() => new Date());
    this.#signer = new RecordSigner({
      keyPath: opts.keyPath,
      logger: this.#logger,
      holds: () => sparkFilesHeld(opts.home, this.#guard),
    });
    this.#verify = (unsigned, mac) => this.#signer.verifies(unsigned, mac);
    this.#guard = new StoreGuard({
      store: "spark-transcripts",
      format: SPARK_TRANSCRIPT_FORMAT,
      refusal: () =>
        recordsUnreadable(SPARK_TRANSCRIPT_SERVICE.SERVICE, UNREADABLE_WORDS.transcripts, true),
      home: opts.home,
      logger: this.#logger,
    });
  }

  /** The folder's key, for the transcript worker that verifies each line it serves: handed on its IPC pipe, never in
   * its environment (EL7). The folder is made first, so that the worker can tell one that went away with its drive from
   * one no spark has spoken in yet. */
  secret(): Buffer {
    const { home } = this.opts;
    home.mkdir(home.files);
    return this.#signer.secret();
  }

  /** Each line as it is written, for the worker's tail (the daemon hands it on). */
  onAppend(
    listener: (spark: SparkId, run: string, line: SparkTranscriptKnownLine) => void,
  ): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** A run's file as the store reads it: one that is not a record (open to other users, or a folder where the file
   * is) is set aside for a human, as every signed store's is (signed-record.ts), and reads as absent; one the disk will
   * not hand over is its word, and so is a file of a home that is gone. */
  #held(
    spark: SparkId,
    run: string,
    path: string,
    bytes?: number,
  ): Exclude<FileRead, { why: string }> {
    const held = readTried(path, bytes);
    if ("text" in held || "unavailable" in held) return held;
    try {
      this.#guard.here();
    } catch {
      return { unavailable: "home-gone" };
    }
    if ("absent" in held) return held;
    const aside = setAsideFile(path, held.why);
    this.#next.delete(`${spark}/${run}`);
    this.#logger.warn(
      "fieldd.transcripts.set_aside",
      "A spark's transcript file that is not a record was set aside, never served",
      { spark, run, why: held.why, aside: basename(aside) },
    );
    return { absent: true };
  }

  /** The spark's folder, where its runs' files stand. */
  folderOf(spark: SparkId): string {
    return join(this.opts.home.files, spark);
  }

  /** Write one line of `run` of `spark`, signed, its seq the next: the line written, or undefined when it is not
   * (a spark or run id no file is named by, a body the contract refuses, a file the disk will not hand over or take).
   * Never throws: a transcript that cannot be written is said in the log, and the act it records goes on. */
  append(spark: SparkId, run: string, body: TranscriptBody): SparkTranscriptKnownLine | undefined {
    if (!isKeptSparkId(spark) || !isKeptRunId(run)) {
      this.#logger.warn(
        "fieldd.transcripts.refused_id",
        "A transcript line was not kept: its spark or run id names no file",
        {
          kind: body.kind,
        },
      );
      return undefined;
    }
    const key = `${spark}/${run}`;
    try {
      return this.#append(spark, run, key, body);
    } catch (error) {
      // the key or the folder the disk would not hand over or take: read the file again before the next line, so a
      // torn write leaves its last seq to the file
      this.#next.delete(key);
      this.#logger.warn("fieldd.transcripts.append_failed", "A transcript line was not written", {
        spark,
        run,
        kind: body.kind,
        code: errnoOf(error),
      });
      return undefined;
    }
  }

  #append(
    spark: SparkId,
    run: string,
    key: string,
    body: TranscriptBody,
  ): SparkTranscriptKnownLine | undefined {
    const path = join(this.folderOf(spark), `${run}${RUN_FILE_SUFFIX}`);
    // a newer VibeField's run is kept for it, never written to (said once, by the guard)
    if (!this.#guard.keeps(key)) return undefined;
    let seq = this.#next.get(key);
    // what a write that did not finish left at the file's end is no part of the next line
    let fresh = "";
    if (seq === undefined) {
      const held = this.#held(spark, run, path);
      if ("unavailable" in held) {
        if (!this.#refused.has(key)) {
          this.#refused.add(key);
          this.#logger.warn(
            "fieldd.transcripts.unreadable",
            "A spark's transcript file could not be read; nothing is written to it, and it stays where it is",
            { spark, run, code: held.unavailable },
          );
        }
        return undefined;
      }
      this.#refused.delete(key);
      if ("absent" in held) seq = 1;
      else {
        const tail = tailOf(held.text, spark, run, this.#verify);
        if (this.#guard.newer(key, path, { format: tail.format })) return undefined;
        seq = tail.seq + 1;
        if (held.text !== "" && !held.text.endsWith("\n")) fresh = "\n";
      }
    }
    const { at, ...fields } = body as TranscriptBody & { readonly at?: string };
    const unsigned = defined({
      ...fields,
      v: SPARK_TRANSCRIPT_FORMAT,
      seq,
      at: at ?? this.#now().toISOString(),
    });
    const line = { ...unsigned, mac: this.#signer.sign({ spark, run, line: unsigned }) };
    const known = sparkTranscriptLineOf(line);
    if (known === undefined) {
      this.#logger.error(
        "fieldd.transcripts.refused_line",
        "A transcript line the contract refuses was not kept",
        undefined,
        { spark, run, kind: body.kind },
      );
      return undefined;
    }
    const { home } = this.opts;
    const folder = this.folderOf(spark);
    home.mkdir(home.files);
    home.mkdir(folder);
    chmodSync(folder, 0o700);
    appendFileSync(path, `${fresh}${JSON.stringify(line)}\n`, { mode: 0o600 });
    home.check();
    this.#next.set(key, seq + 1);
    for (const listener of this.#listeners) listener(spark, run, known);
    return known;
  }

  /** One run's file, read whole: the lines that verify, in order, and how many did not. */
  read(spark: SparkId, run: string): TranscriptRead {
    if (!isKeptSparkId(spark) || !isKeptRunId(run)) return { absent: true };
    const held = this.#held(spark, run, join(this.folderOf(spark), `${run}${RUN_FILE_SUFFIX}`));
    if (!("text" in held)) return held;
    try {
      const read = readLines(held.text, spark, run, this.#verify);
      return { lines: read.lines, dropped: read.dropped };
    } catch (error) {
      // the folder's key could not be read: nothing verifies, which is no proof a line is not ours
      return { unavailable: errnoOf(error) };
    }
  }

  /** When the conversation a file in `spark`'s folder holds began, by its first line that verifies as `run`'s: what a
   * clear that is finished later goes by (2026-12-16), since a file's own times do not survive a vault that moved or
   * came back from a backup. `name` is the run's file, or one this store set aside. Undefined when no line verifies;
   * throws the store's refusal when the disk, or the key, does not answer. */
  beganAt(spark: SparkId, run: string, name: string): string | undefined {
    const path = join(this.folderOf(spark), name);
    let code = "EIO";
    for (let attempt = 0; attempt < RECORD_STORES.READ_TRIES; attempt += 1) {
      try {
        return (
          beganAt(readHead(path, FIRST_LINE_BYTES), spark, run, this.#verify) ??
          beganAt(readFileSync(path, "utf8"), spark, run, this.#verify)
        );
      } catch (error) {
        code = errnoOf(error);
      }
    }
    return this.#guard.unavailable(path, code);
  }

  /** The spark's runs, oldest first by their first line that verifies, the newest SPARK_TRANSCRIPT.RUNS_MAX. A file
   * with none is passed over; one whose first line is not its run line (lost, or set aside and begun again) is listed
   * as a continuation. A spark with no folder has none. A folder, a run's file or the key the disk does not
   * hand over throws the store's refusal (UNAVAILABLE {spark-transcripts, records-unreadable}, in fieldd's words), said
   * in the log: never an empty list. */
  runs(spark: SparkId): TranscriptRuns {
    if (!isKeptSparkId(spark)) return { runs: [] };
    const folder = this.folderOf(spark);
    const names = this.#guard.entries(folder).map((entry) => entry.name);
    try {
      return this.#runs(spark, folder, names);
    } catch (error) {
      if (error instanceof RpcCallError) throw error;
      // the folder's key could not be read: nothing verifies, which is no proof the folder holds no run
      return this.#guard.unavailable(this.opts.keyPath, errnoOf(error));
    }
  }

  #runs(spark: SparkId, folder: string, names: readonly string[]): TranscriptRuns {
    const runs: SparkTranscriptRun[] = [];
    for (const name of names) {
      const run = runOfFile(name);
      if (run === undefined) continue;
      const path = join(folder, name);
      const head = this.#held(spark, run, path, FIRST_LINE_BYTES);
      if ("absent" in head) continue;
      if ("unavailable" in head) this.#guard.unavailable(path, head.unavailable);
      const first = firstLineOf(head.text, spark, run, this.#verify);
      if (first === undefined) continue;
      runs.push({
        runtimeRunId: run,
        startedAt: first.at,
        fresh: first.kind === "run" && first.fresh,
      });
    }
    runs.sort((a, b) =>
      a.startedAt === b.startedAt
        ? a.runtimeRunId.localeCompare(b.runtimeRunId)
        : a.startedAt.localeCompare(b.startedAt),
    );
    return { runs: runs.slice(-SPARK_TRANSCRIPT.RUNS_MAX) };
  }
}

/** What the recorder hears a run by: puppeteer's Agent, its one `.on(...)` surface and its monitor (run-entry.ts). */
export type TranscriptAgent = RunEnteredAgent;

/** A spark's own run as it entered (run-entry.ts's `RunEntered`), its own spark named: the one a transcript records. */
export type SparkRunEntered = RunEntered & { readonly spark: SparkId };

/** How many pasted prompts a run holds while it waits for their turns, at most. */
const PROMPTS_KEPT = 16;

/** Words compared as a prompt: their whitespace one space, trimmed. */
const promptWords = (text: string): string => text.replace(/\s+/gu, " ").trim();

// Spark QA F3 (2026-11-25) — Claude Code (seen at 2.1.332) hands a long paste to its hooks inside a wrapper of its own,
// `<pasted_content id="d2c1">` … `</pasted_content id="d2c1">`, so the prompt a turn starts with is not the words that
// were pasted. A long message from Chat was kept twice: once as said, and once more, wrapper and all, as typed in the
// pane. The words are read out of a wrapper that holds the WHOLE prompt, and of no other.
const PASTE_WRAPPER =
  /^\s*<pasted_content id="([^"\n]*)">\r?\n([\s\S]*?)\r?\n<\/pasted_content(?: id="\1")?>\s*$/u;

/** HR-V5b (vct-8) — an envelope's time in the records' own form; the hearing's when it does not read as one. */
function timeOf(timestamp: string): string {
  const ms = Date.parse(timestamp);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : new Date().toISOString();
}

/** A prompt's own words: what a whole-prompt paste wrapper holds, else the prompt as it is. */
export function pastedWords(prompt: string): string {
  return PASTE_WRAPPER.exec(prompt)?.[2] ?? prompt;
}

type ToolBody = Extract<TranscriptBody, { kind: "tool" }>;

/** HR-V5b (vct-8, 2026-11-28; S18) — what the recorder hands the transcript worker of a reply as it streams: a
 * message's text so far, or the end of the run's stream. Never stored, never a line of the file. */
export type TranscriptPreview = PartialToHost | { t: "partial-clear"; spark: string; run: string };

/** A run's streamed reply, as the recorder sends it (S18): the turn it belongs to, the turn's distinct messages, the
 * floor's clock and the trailing frame it holds. */
interface Streaming {
  turn: string | undefined;
  /** ISO: the turn's start (its `turn:started`, else the first message heard in it) */
  turnAt: string | undefined;
  /** the turn's distinct messages, in the order first heard: a frame's `index` */
  readonly messages: string[];
  /** messages past PARTIAL_MAX_CHARS: no more frames for them */
  readonly past: Set<string>;
  /** a frame left since the run's last `partial-clear` */
  sent: boolean;
  /** when the last frame left (ms) */
  lastSentMs: number;
  /** the trailing frame the floor holds back */
  queued: PartialToHost | undefined;
  timer: ReturnType<typeof setTimeout> | undefined;
}

interface Recording {
  readonly spark: SparkId;
  /** what fieldd pasted into the run, waiting for the turn it starts */
  readonly prompts: string[];
  /** MCP tools asked for and not ended: written at their end, so one fieldd served is marked ours */
  readonly pending: { body: ToolBody; ours: boolean }[];
  /** calls fieldd served before their tool was asked for (none in practice): the next MCP tool's */
  credits: number;
  /** the last reply kept since the run's last turn started, trimmed: a turn's end saying the same adds none (item 227) */
  said: string | undefined;
  /** HR-V5b (vct-8) — the reply as it streams */
  readonly streaming: Streaming;
}

export class SparkTranscriptRecorder {
  readonly #runs = new Map<string, Recording>();
  /** HR-V5b (vct-8) — where a reply's streamed frames go (the transcript worker's supervisor); none until set */
  #previews: ((frame: TranscriptPreview) => void) | undefined;

  constructor(
    readonly store: SparkTranscripts,
    readonly logger: Logger = createNoopLogger(),
    /** CP-5c (2026-12-22) — the spark of a run this fieldd never entered (one a restart left held), by its record */
    readonly sparkOf: (runtimeRunId: string) => SparkId | undefined = () => undefined,
  ) {}

  /** A spark's own run entered the agent runtime (agent-runtime.ts's `enter`). A birth's file opens with its run line,
   * a new conversation; a resume's, its continuation. A re-attach after fieldd restarted writes `gap` from the last
   * line it holds, only when the run's monitor has evidence newer than that line. Its events are heard from now. */
  entered(run: SparkRunEntered): void {
    const { agent, spark, runtimeRunId, begun } = run;
    if (this.#runs.has(runtimeRunId)) return;
    const state: Recording = {
      spark,
      prompts: [],
      pending: [],
      credits: 0,
      said: undefined,
      streaming: {
        turn: undefined,
        turnAt: undefined,
        messages: [],
        past: new Set(),
        sent: false,
        lastSentMs: 0,
        queued: undefined,
        timer: undefined,
      },
    };
    this.#runs.set(runtimeRunId, state);
    const held = this.store.read(spark, runtimeRunId);
    const lines = "lines" in held ? held.lines : [];
    if (!("unavailable" in held)) {
      const last = lines[lines.length - 1];
      if (last === undefined)
        this.store.append(spark, runtimeRunId, {
          kind: "run",
          runtimeRunId,
          fresh: begun === "spawn",
        });
      else if (begun === "reattach") {
        const evidence = agent.monitor?.freshness?.lastEvidenceAt;
        if (typeof evidence === "string" && evidence > last.at)
          this.store.append(spark, runtimeRunId, { kind: "gap", since: last.at });
      }
    }
    const reply = (messageId: string, turn: string | undefined, text: string) => {
      const kept = this.store.append(spark, runtimeRunId, { kind: "reply", messageId, turn, text });
      if (kept !== undefined) state.said = text.trim();
    };
    agent.on("conversation:assistant-message", (envelope) => {
      if (!ownLive(envelope)) return;
      const message = envelope.event;
      // HR-V5b (vct-8) — the reply as it streams, before anything is kept (a frame is never a line)
      this.#stream(runtimeRunId, state, envelope);
      if (message.displayOnly === true || message.final === false || message.text.trim() === "")
        return;
      reply(
        message.messageId ?? envelope.eventId ?? `seq-${envelope.sequence}`,
        message.turnId ?? envelope.turnId,
        message.text,
      );
    });
    agent.on("turn:started", (envelope) => {
      if (!ownLive(envelope)) return;
      state.said = undefined;
      // HR-V5b (vct-8) — a new turn: what streamed in the last one is over, and this one's messages count from 0
      this.#streamEnd(runtimeRunId, state);
      state.streaming.turn = envelope.event.turnId ?? envelope.turnId;
      state.streaming.turnAt = timeOf(envelope.timestamp);
      // Spark QA F3 — the words, out of the agent's own paste wrapper: matched and kept as what was said
      const prompt =
        envelope.event.prompt === undefined ? undefined : pastedWords(envelope.event.prompt);
      if (prompt !== undefined && prompt.trim() !== "" && !this.#pasted(runtimeRunId, prompt))
        this.store.append(spark, runtimeRunId, { kind: "you", via: "terminal", text: prompt });
      this.store.append(spark, runtimeRunId, {
        kind: "turn",
        edge: "start",
        turn: envelope.event.turnId ?? envelope.turnId,
      });
    });
    /** the calls of this turn that have their line, or wait for it */
    const underWay = new Set<string>();
    const ended = (
      edge: "end" | "failed",
      turn: string | undefined,
      words?: { readonly messageId: string; readonly text: string },
    ) => {
      this.#flush(runtimeRunId);
      underWay.clear();
      const text = words?.text.trim();
      if (words !== undefined && text !== "" && text !== state.said)
        reply(words.messageId, turn, words.text);
      this.store.append(spark, runtimeRunId, { kind: "turn", edge, turn });
      // HR-V5b (vct-8, S18) — a turn's end ends its stream: `partial-clear`
      this.#streamEnd(runtimeRunId, state);
    };
    // Item 227: a turn's end carries its last words, and for a run whose hooks are live they are the only copy heard.
    // Puppeteer withholds the transcript's copy of a message from such a run, and the hook's copy is display-only.
    agent.on("turn:completed", (envelope) => {
      if (!ownLive(envelope)) return;
      const text = envelope.event.lastAssistantMessage;
      const messageId = envelope.eventId ?? `seq-${envelope.sequence}`;
      ended(
        "end",
        envelope.event.turnId ?? envelope.turnId,
        text === undefined ? undefined : { messageId, text },
      );
    });
    agent.on("turn:failed", (envelope) => {
      if (ownLive(envelope)) ended("failed", envelope.event.turnId ?? envelope.turnId);
    });
    // a call's first word is its line: `tool:requested` where an agent says that it asks, `tool:started` where it says
    // only that the call began (Codex's app-server), and some say both (CP-5c, 2026-12-22)
    for (const word of ["tool:requested", "tool:started"] as const)
      agent.on(word, (envelope) => {
        if (!ownLive(envelope) || underWay.has(envelope.event.toolCallId)) return;
        underWay.add(envelope.event.toolCallId);
        const presentation = envelope.event.presentation;
        // its kind and what it touched, never its name nor the title that carries it (AR-L1)
        const body: ToolBody = {
          kind: "tool",
          toolCallId: envelope.event.toolCallId,
          turn: envelope.turnId,
          toolKind: presentation?.kind ?? "other",
          detail:
            presentation?.detail === undefined || presentation.detail.trim() === ""
              ? undefined
              : presentation.detail.slice(0, DETAIL_MAX),
        };
        if (body.toolKind !== "mcp") {
          this.store.append(spark, runtimeRunId, body);
          return;
        }
        const recording = this.#runs.get(runtimeRunId);
        if (recording === undefined) return;
        const ours = recording.credits > 0;
        if (ours) recording.credits -= 1;
        recording.pending.push({ body, ours });
      });
    const toolEnded = (toolCallId: string) => {
      underWay.delete(toolCallId);
      const recording = this.#runs.get(runtimeRunId);
      const at = recording?.pending.findIndex((each) => each.body.toolCallId === toolCallId) ?? -1;
      if (recording === undefined || at < 0) return;
      const [held] = recording.pending.splice(at, 1);
      if (held !== undefined) this.#writeTool(spark, runtimeRunId, held);
    };
    agent.on("tool:completed", (envelope) => {
      if (ownLive(envelope)) toolEnded(envelope.event.toolCallId);
    });
    agent.on("tool:failed", (envelope) => {
      if (ownLive(envelope)) toolEnded(envelope.event.toolCallId);
    });
  }

  /** fieldd is pasting `text` into the run (the input queue's delivery, marked as it lands): the turn it starts is
   * that input's, so no second line is written for it. Bound by its words, as puppeteer confirms the paste by the
   * matching prompt (step0-th §4.2; whitespace is one space either side); one that never starts a turn is let go at its
   * outcome (`heard`), and at most PROMPTS_KEPT wait. */
  expectPrompt(runtimeRunId: string, text: string): void {
    const recording = this.#runs.get(runtimeRunId);
    if (recording === undefined) return;
    recording.prompts.push(promptWords(text));
    if (recording.prompts.length > PROMPTS_KEPT) recording.prompts.shift();
  }

  /** Your words, as a say queued them into the spark's run: its input, its request id, the receipt it was queued with,
   * and its chips as spans of the words. */
  said(
    spark: SparkId,
    runtimeRunId: string,
    say: {
      readonly text: string;
      readonly input: string;
      readonly requestId: string;
      readonly state: string;
      readonly chips?: readonly ComposeSayChip[] | undefined;
    },
  ): void {
    this.store.append(spark, runtimeRunId, {
      kind: "you",
      via: "chat",
      text: say.text,
      input: say.input,
      requestId: say.requestId,
      state: say.state,
      chips: say.chips !== undefined && say.chips.length > 0 ? say.chips : undefined,
    });
  }

  /** What became of an input in a spark's run, as the input queue told it. Nothing is written for a run that is no
   * spark's. *Corrected 2026-12-22 (CP-5c):* nor was it for a run the recorder never entered, so words that waited for
   * a run a restart left held ended with it and the thread never said so. Its record names its spark (`sparkOf`). */
  outcome(runtimeRunId: string, of: string, state: string, reason?: string): void {
    const spark = this.#runs.get(runtimeRunId)?.spark ?? this.sparkOf(runtimeRunId);
    if (spark === undefined) return;
    this.store.append(spark, runtimeRunId, {
      kind: "outcome",
      of,
      state,
      reason: reason === undefined || reason.trim() === "" ? undefined : reason.slice(0, 500),
    });
  }

  /** What the input queue made of one input to a run (its `onOutcome`), as the record keeps it:
   * - your words (`you`): the outcome line of their `you` line, every state the queue says;
   * - fieldd's own line, delivered: VibeField's act `wake`, the facts it told, at the moment it was told;
   * - a line not pasted (`waiting`, `dropped`): its prompt is no longer waited for.
   * A spark's words to another spark's run are SP-1e's crew, not recorded at TH-1. */
  heard(runtimeRunId: string, input: QueuedInput, outcome: string, reason?: string): void {
    if (outcome === "waiting" || outcome === "dropped") this.letGo(runtimeRunId, markedText(input));
    const recording = this.#runs.get(runtimeRunId);
    if (input.from.kind === "you") this.outcome(runtimeRunId, input.id, outcome, reason);
    else if (recording !== undefined && input.from.kind === "fieldd" && outcome === "delivered")
      this.act(recording.spark, runtimeRunId, "wake", input.text);
  }

  /** A paste that did not happen (turned away, or its run ended first): its prompt is no longer waited for. */
  letGo(runtimeRunId: string, text: string): void {
    const recording = this.#runs.get(runtimeRunId);
    if (recording === undefined) return;
    const at = recording.prompts.lastIndexOf(promptWords(text));
    if (at >= 0) recording.prompts.splice(at, 1);
  }

  /** VibeField's own act, in the spark's run's file: a wake that told it something, an answer you gave, a notify, and
   * (SP-1e2) a crew's line, which names its crew: a later line of the same crew replaces it where it first stood. */
  act(
    spark: SparkId,
    runtimeRunId: string,
    what: string,
    text: string,
    fields?: { readonly crew?: CrewId | undefined },
  ): void {
    if (text.trim() === "") return;
    this.store.append(spark, runtimeRunId, { kind: "act", what, text, crew: fields?.crew });
  }

  /** The tool plane served one of VibeField's own tools to the spark's run: the MCP tool asked for and not yet ended
   * is that call, and is marked ours (TH-Q1 (ii)); its act line says what it did. */
  served(runtimeRunId: string): void {
    const recording = this.#runs.get(runtimeRunId);
    if (recording === undefined) return;
    const pending = recording.pending.find((each) => !each.ours);
    if (pending !== undefined) pending.ours = true;
    else recording.credits = Math.min(recording.credits + 1, PROMPTS_KEPT);
  }

  /** HR-V2 (vfs-6, 2026-11-28; S17 item 1) — the thread's spine: rosetta holds `session` (its own id, never the
   * agent's, AR-L1) for the spark's run since `at`, the time of the move. Its `session` line is written unless the
   * run's last `session` line names the same id (never twice in a row) or a line of the run names this same move (that
   * id at that instant: nothing is attached twice). A line never begins a file: a run whose file holds no line that
   * verifies answers `absent`, and the spine asks again later. Any run of the spark's, live or ended.
   *
   * HR-V2 (vfs-6, 2026-11-28; S17 items 1 and 3, S20.2): a line earlier than the run's latest `session`
   * line by the chain's order (`at`, then `seq`) is followed by that latest line again, its id and its `at`: a move
   * rosetta listed after a later one was written, or a session attached at its first activity (item 5). So the file's
   * last `session` line is always the session the run is in, for the readers that read a run's file in order: this
   * check of twice in a row, and a failed line's session on the Mac and the phone. The chain does not change (it keeps
   * an id's last line by `at`). A follow-up the disk does not take is said in the log by the store; the line asked for
   * stands written. */
  session(spark: SparkId, runtimeRunId: string, session: string, at: string): SpineWrite {
    const held = this.store.read(spark, runtimeRunId);
    if ("absent" in held) return "absent";
    if ("unavailable" in held) {
      this.logger.warn(
        "fieldd.transcripts.spine_unwritten",
        "A spark's transcript file could not be read; its session line is not written",
        { spark, run: runtimeRunId, code: held.unavailable },
      );
      return "unwritten";
    }
    if (held.lines.length === 0) return "absent";
    const instant = Date.parse(at);
    let last: string | undefined;
    let latest:
      | { readonly session: string; readonly at: string; readonly ms: number; readonly seq: number }
      | undefined;
    for (const line of held.lines) {
      if (line.kind !== "session") continue;
      const ms = Date.parse(line.at);
      if (line.session === session && ms === instant) return "named";
      last = line.session;
      if (latest === undefined || ms > latest.ms || (ms === latest.ms && line.seq > latest.seq))
        latest = { session: line.session, at: line.at, ms, seq: line.seq };
    }
    if (last === session) return "repeated";
    if (this.store.append(spark, runtimeRunId, { kind: "session", session, at }) === undefined)
      return "unwritten";
    // the run's latest line again after an earlier one, never the same id twice in a row
    if (latest !== undefined && instant < latest.ms && latest.session !== session)
      this.store.append(spark, runtimeRunId, {
        kind: "session",
        session: latest.session,
        at: latest.at,
      });
    return "written";
  }

  /** A run ended: what it held is let go. HR-V5b (vct-8): a reply still streaming ends with it (`partial-clear`). */
  forget(runtimeRunId: string): void {
    this.#flush(runtimeRunId);
    const recording = this.#runs.get(runtimeRunId);
    if (recording !== undefined) this.#streamEnd(runtimeRunId, recording);
    this.#runs.delete(runtimeRunId);
  }

  /** HR-V5b (vct-8, 2026-11-28; S18) — where a spark run's reply goes as it streams: the transcript worker, which hands
   * it to the spark's open readers. Frames are never stored and never change the file. */
  previews(sink: (frame: TranscriptPreview) => void): void {
    this.#previews = sink;
  }

  /** HR-V5b (vct-8, S18 as amended) — one message's text so far: sent at a floor of PARTIAL_FLOOR_MS, the trailing
   * edge always sent, a message's final text at once and marked `final`; never past PARTIAL_MAX_CHARS. `index` is the
   * message's place among the turn's distinct messages; `turnAt` the turn's start. A display event's text streams
   * too: it is what the agent shows as it writes. */
  #stream(
    runtimeRunId: string,
    state: Recording,
    envelope: {
      readonly event: {
        readonly messageId?: string | undefined;
        readonly turnId?: string | undefined;
        readonly text: string;
        readonly final?: boolean | undefined;
      };
      readonly turnId?: string | undefined;
      readonly timestamp: string;
    },
  ): void {
    const sink = this.#previews;
    if (sink === undefined) return;
    const event = envelope.event;
    if (event.text.trim() === "") return;
    const streaming = state.streaming;
    const named = event.turnId ?? envelope.turnId;
    if (streaming.turnAt === undefined || (named !== undefined && named !== streaming.turn)) {
      // a message of a turn no `turn:started` began: the turn starts with it
      if (named !== undefined && streaming.turn !== undefined && named !== streaming.turn)
        this.#streamEnd(runtimeRunId, state);
      streaming.turn = named;
      streaming.turnAt = timeOf(envelope.timestamp);
    }
    // a message that names no turn is the turn's the run is in
    const turn = named ?? streaming.turn;
    const message = event.messageId ?? `turn-${turn ?? "of-run"}`;
    if (streaming.past.has(message)) return;
    if (event.text.length > SPARK_TRANSCRIPT.PARTIAL_MAX_CHARS) {
      streaming.past.add(message);
      return;
    }
    let index = streaming.messages.indexOf(message);
    if (index < 0) {
      streaming.messages.push(message);
      index = streaming.messages.length - 1;
    }
    // a message's final text: the runtime's `final: true`, and a message that never streamed (no `final` at all)
    const final = event.final !== false;
    const frame: PartialToHost = {
      t: "partial",
      spark: state.spark,
      run: runtimeRunId,
      message,
      ...(turn !== undefined ? { turn } : {}),
      turnAt: streaming.turnAt ?? timeOf(envelope.timestamp),
      index,
      text: event.text,
      at: new Date().toISOString(),
      ...(final ? { final: true as const } : {}),
    };
    const send = (out: PartialToHost) => {
      streaming.lastSentMs = Date.now();
      streaming.sent = true;
      try {
        sink(out);
      } catch (error) {
        this.logger.warn(
          "fieldd.transcripts.preview_failed",
          "A streamed reply was not handed on",
          {
            runtimeRunId,
            reason: error instanceof Error ? error.message : String(error),
          },
        );
      }
    };
    if (final) {
      if (streaming.timer !== undefined) clearTimeout(streaming.timer);
      streaming.timer = undefined;
      streaming.queued = undefined;
      send(frame);
      return;
    }
    const floor = SPARK_TRANSCRIPT.PARTIAL_FLOOR_MS;
    const since = Date.now() - streaming.lastSentMs;
    if (streaming.timer === undefined && since >= floor) {
      send(frame);
      return;
    }
    streaming.queued = frame;
    if (streaming.timer !== undefined) return;
    streaming.timer = setTimeout(
      () => {
        streaming.timer = undefined;
        const queued = streaming.queued;
        streaming.queued = undefined;
        if (queued !== undefined) send(queued);
      },
      Math.max(0, floor - since),
    );
    streaming.timer.unref?.();
  }

  /** HR-V5b (vct-8, S18) — the run's stream is over (its turn ended, a new one began, the run ended): the trailing frame
   * held back is dropped, and `partial-clear` sent when a frame left since the last one. */
  #streamEnd(runtimeRunId: string, state: Recording): void {
    const streaming = state.streaming;
    if (streaming.timer !== undefined) clearTimeout(streaming.timer);
    streaming.timer = undefined;
    streaming.queued = undefined;
    streaming.messages.length = 0;
    streaming.past.clear();
    streaming.turn = undefined;
    streaming.turnAt = undefined;
    if (!streaming.sent) return;
    streaming.sent = false;
    try {
      this.#previews?.({ t: "partial-clear", spark: state.spark, run: runtimeRunId });
    } catch (error) {
      this.logger.warn(
        "fieldd.transcripts.preview_failed",
        "A streamed reply's end was not handed on",
        {
          runtimeRunId,
          reason: error instanceof Error ? error.message : String(error),
        },
      );
    }
  }

  /** Whether `prompt` is one fieldd pasted into the run; the one it is leaves the waiting list. */
  #pasted(runtimeRunId: string, prompt: string): boolean {
    const recording = this.#runs.get(runtimeRunId);
    if (recording === undefined) return false;
    const words = promptWords(prompt);
    const at = recording.prompts.indexOf(words);
    if (at < 0) return false;
    recording.prompts.splice(at, 1);
    return true;
  }

  /** Every MCP tool the run asked for and has not ended, written: a turn's end ends them. */
  #flush(runtimeRunId: string): void {
    const recording = this.#runs.get(runtimeRunId);
    if (recording === undefined) return;
    for (const held of recording.pending.splice(0))
      this.#writeTool(recording.spark, runtimeRunId, held);
  }

  #writeTool(spark: SparkId, runtimeRunId: string, held: { body: ToolBody; ours: boolean }): void {
    this.store.append(spark, runtimeRunId, held.ours ? { ...held.body, ours: true } : held.body);
  }
}
