import {
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
  ftruncateSync,
  linkSync,
  openSync,
  readFileSync,
  renameSync,
  writeSync,
} from "node:fs";
import { basename, dirname } from "node:path";
import {
  isIndexSessionId,
  RECORD_STORES,
  readSessionMarksLine,
  SESSION_MARKS_FORMAT,
  SESSION_MARKS_KINDS,
  SESSION_MARKS_LINE_VERSION,
  type SessionMarkFacts,
  SessionMarkLine,
  type SessionMarksKnownLine,
  type SessionTombFacts,
  SessionTombLine,
} from "@vibefield/contracts";
import { createNoopLogger, durableRenameSync, type Logger } from "@vibefield/logging";
import type { SystemAudit } from "./agent-runtime";
import type { AuditMutation } from "./audit-service";
import type { SessionBound } from "./run-entry";
import {
  ensureRecordDirectory,
  newerFormat,
  RecordSigner,
  type SetAsideWhy,
  setAsideFile,
} from "./signed-record";

// HR-V1 (2026-11-26) — THE MARKS RECORD's store (S14.1, S14.3): one signed, append-only JSONL file per user that says
// which agent sessions ran in VibeField (marks) and which a clear took out (tombs). From it fieldd works out the
// sessions VibeField ran and hands rosetta those sets; rosetta never sees a mark.
//
// The file. Its first line is the head (`format`); every line carries `v`, `seq` (its place from 1), `at`, `kind`,
// its body and `mac`: the store's own signer's HMAC-SHA256 over the canonical JSON of {prev, line}, `line` being the
// line without its `mac` and `prev` the line before's `mac` ("" for the head). That is the flows journal's input,
// nested as the journal nests it, without the run (S14.1 item 2). A line dropped, moved or copied from another file
// breaks the chain. Every append is ONE write and ONE sync of the file, however many lines it holds; the head goes
// with the first line ever appended. The file is 0600 in a 0700 folder, with a key of its own beside it.
//
// The read (`load`, once at boot; it never throws), in item 172's order: a line that does not parse is `unreadable`,
// one with no `mac` `unsigned`, one whose `mac` does not verify against the line before or whose `seq` is not its place
// `forged`, and the first line must be the head. A line whose `mac` verifies is never a failed line (S14.1 item 4):
// the MAC is checked over the raw line BEFORE the contract is asked what the line is, and a signed line this build
// cannot read (a kind it does not know, or a known kind whose body it refuses) is skipped, the chain going on through
// its `mac`. A failed line keeps the verified prefix: the file is set aside (`<file>.<why>-<ms>`), a fresh file holds
// the prefix's lines as they were, and the act is logged and audited. A file open to other users is read and verified
// all the same and set aside `exposed` with its prefix kept. A folder at the record's path, whatever its mode, is set
// aside `unreadable` with nothing kept. A last piece with no newline after it is a line the disk never finished: never
// folded, dropped before the next append. A head above this build's format HOLDS the file, and a file the disk does
// not answer is left where it is: either way nothing is written and nothing is served until the next boot. The seed
// that marks again what a set-aside dropped is the caller's (`seed` after `load`, every boot).
//
// A set-aside never leaves the path without a record (HR-V1, mend of 2026-11-27): the file is first linked under its
// aside name, and the kept prefix then replaces it in ONE rename, so a fieldd that dies at any point leaves at the path
// either the file it read or the prefix. Only a disk that makes no hard link renames the file away first, as before.
// A record moved or shortened under a running store is read again once, and the write tried again over what it holds.
//
// The fold: per (agent, session) the last line in file order stands, except that a tomb is undone only by a later
// move (S14.1 item 1): a mark revives a tombstoned session only when its `at`, the time of the move, is LATER than the
// tomb's `at`, and never when it is `reattach`. A mark's `at` is therefore the time its run learned the session
// (`SessionBound.at`), and a tomb's the time of its clear. A tomb that names no `store` folds as `store: ""`: it still
// keeps its session out, and is never read as an unfinished clear.
//
// No log line and no audit record of this file carries an agent's own session id: a run is named by its run id.

const PAIR = "\u0000";
const pairKey = (agent: string, session: string): string => `${agent}${PAIR}${session}`;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** An error's errno (`ENOENT`, `EMFILE`, …), when it carries one. */
function errnoOf(error: unknown): string | undefined {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  return typeof code === "string" ? code : undefined;
}

const reasonOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** The record at the path is shorter than this store left it: moved, replaced or cut under it (HR-V1, mend of
 * 2026-11-27). The store reads it again once and tries the write again. */
class RecordShortened extends Error {
  constructor() {
    super("the marks record is shorter than fieldd left it");
    this.name = "RecordShortened";
  }
}

/** Whether a mark at `markAt`, learned so, undoes a tomb written at `tombAt`: only a later move, and never a
 * re-attach. The times are compared as instants; one that does not parse never revives, and equal is not later. */
function revives(learned: string, markAt: string, tombAt: string): boolean {
  if (learned === "reattach") return false;
  const mark = Date.parse(markAt);
  const tomb = Date.parse(tombAt);
  return Number.isFinite(mark) && Number.isFinite(tomb) && mark > tomb;
}

/** A pair as the fold holds it: its standing line's facts. */
type Folded =
  | { readonly kind: "mark"; readonly facts: SessionMarkFacts }
  | { readonly kind: "tomb"; readonly facts: SessionTombFacts };

/** Where the file stands: its last whole line's seq and mac, and the byte where its whole lines end. */
interface Tail {
  readonly seq: number;
  readonly mac: string;
  readonly bytes: number;
}

const EMPTY_TAIL: Tail = { seq: 0, mac: "", bytes: 0 };

/** A mark's line before the store gives it its `v`, `seq` and `mac` (contracts' SessionMarkLine; a line read back is
 * one). No writer sets `root`. */
interface MarkBody {
  readonly at: string;
  readonly kind: "mark";
  readonly agent: string;
  readonly session: string;
  readonly run?: string | undefined;
  readonly cwd?: string | undefined;
  readonly set?: string | undefined;
  readonly spark?: string | undefined;
  readonly learned: string;
}

/** A tomb's line before the store gives it its `v`, `seq` and `mac` (contracts' SessionTombLine). */
interface TombBody {
  readonly at: string;
  readonly kind: "tomb";
  readonly agent: string;
  readonly session: string;
  readonly set?: string | undefined;
  readonly bulk: string;
  readonly store?: string | undefined;
  readonly learned?: string | undefined;
}

type Body = MarkBody | TombBody;

/** What a read of the file's text found. */
type Verdict =
  | {
      readonly kind: "kept";
      readonly fold: Map<string, Folded>;
      readonly tail: Tail;
      /** a piece past the last whole line: its bytes */
      readonly torn: number;
      /** signed lines of a known kind this build could not read, passed over */
      readonly skipped: number;
    }
  | {
      readonly kind: "failed";
      readonly why: SetAsideWhy;
      /** the first line that failed, from 1 */
      readonly line: number;
      readonly fold: Map<string, Folded>;
      readonly tail: Tail;
      /** the verified prefix's lines, as they were */
      readonly kept: readonly string[];
      readonly skipped: number;
    }
  | { readonly kind: "newer"; readonly format: number }
  | { readonly kind: "unavailable"; readonly code: string };

type State = "unloaded" | "ready" | "held" | "unavailable";

export interface SessionMarksOptions {
  /** the record (`LAYOUT.INDEX_MARKS_FILE` under the user root), absolute */
  readonly path: string;
  /** its signing key (`LAYOUT.INDEX_MARKS_KEY_FILE`), absolute: hex, made once, 0600 in a 0700 folder */
  readonly keyPath: string;
  readonly now?: (() => Date) | undefined;
  readonly logger?: Logger | undefined;
  /** the ledger's system actor (agent-runtime's `SystemAudit`); with none, nothing is audited */
  readonly audit?: SystemAudit | undefined;
  /** the file's fsync, a seam for a row that counts them or a disk that fails (tests) */
  readonly sync?: ((fd: number) => void) | undefined;
}

/** HR-V1 (2026-11-26) — the marks record's store (S14.3). Nothing in it throws but `tombstone`, which must fail rather
 * than answer over tombs that are not on disk. */
export class SessionMarks {
  readonly #path: string;
  readonly #signer: RecordSigner;
  readonly #now: () => Date;
  readonly #logger: Logger;
  readonly #audit: SystemAudit | undefined;
  readonly #sync: (fd: number) => void;
  readonly #listeners = new Set<() => void>();
  #state: State = "unloaded";
  #fold = new Map<string, Folded>();
  #tail: Tail = EMPTY_TAIL;

  constructor(opts: SessionMarksOptions) {
    this.#path = opts.path;
    this.#logger = opts.logger ?? createNoopLogger();
    this.#signer = new RecordSigner({ keyPath: opts.keyPath, logger: this.#logger });
    this.#now = opts.now ?? (() => new Date());
    this.#audit = opts.audit;
    this.#sync = opts.sync ?? fsyncSync;
  }

  /** Read the file once, verify its chain, fold it. A file that fails keeps its verified prefix (set aside, a fresh
   * file written); a newer head holds it; a disk that does not answer leaves it where it is. Never throws. */
  load(): void {
    this.#fold = new Map();
    this.#tail = EMPTY_TAIL;
    this.#state = "ready";
    try {
      this.#load();
    } catch (error) {
      this.#unavailable(errnoOf(error) ?? "unknown", error);
    }
  }

  /** At every boot: one mark for each bound record whose (agent, session) has no line at all, once per pair, in one
   * write and one sync. It never revives a tomb. Answers how many it wrote; never throws. */
  seed(bound: readonly SessionBound[]): number {
    return this.#seed(bound, true);
  }

  #seed(bound: readonly SessionBound[], mayReread: boolean): number {
    if (!this.#ready()) return 0;
    const seen = new Set<string>();
    const bodies: MarkBody[] = [];
    for (const one of bound) {
      if (!this.#markable(one)) continue;
      const key = pairKey(one.provider, one.nativeSessionId);
      if (seen.has(key) || this.#fold.has(key)) continue;
      const body = this.#markBody(one);
      if (body === undefined) continue;
      seen.add(key);
      bodies.push(body);
    }
    if (bodies.length === 0) return 0;
    try {
      this.#append(bodies);
    } catch (error) {
      if (mayReread && this.#reread(error, "seed")) return this.#seed(bound, false);
      this.#writeFailed("seed", error);
      return 0;
    }
    for (const body of bodies) this.#foldMark(this.#fold, body);
    const count = bodies.length;
    this.#tell();
    this.#audited(
      { action: "index.marks.seeded", target: { kind: "index", id: "marks" }, attrs: { count } },
      { count },
    );
    return count;
  }

  /** A run holds this session: one mark, unless the pair is live already, a standing tomb outranks it (a re-attach,
   * or a move no later than the clear), its id is one the index grammar refuses, or the file is held or the disk does
   * not answer. Answers whether it wrote; never throws. */
  note(bound: SessionBound): boolean {
    return this.#note(bound, true);
  }

  #note(bound: SessionBound, mayReread: boolean): boolean {
    if (!this.#ready()) return false;
    if (!this.#markable(bound)) return false;
    const standing = this.#fold.get(pairKey(bound.provider, bound.nativeSessionId));
    if (standing?.kind === "mark") return false;
    if (standing?.kind === "tomb" && !revives(bound.learned, bound.at, standing.facts.at)) {
      this.#logger.debug(
        "fieldd.index.marks.outranked",
        "A cleared session stays cleared: its run learned it no later than the clear, or re-attached to it",
        { runtimeRunId: bound.runtimeRunId, learned: bound.learned },
      );
      return false;
    }
    const body = this.#markBody(bound);
    if (body === undefined) return false;
    try {
      this.#append([body]);
    } catch (error) {
      if (mayReread && this.#reread(error, "mark")) return this.#note(bound, false);
      this.#writeFailed("mark", error, bound.runtimeRunId);
      return false;
    }
    this.#foldMark(this.#fold, body);
    this.#tell();
    this.#audited(
      {
        action: "index.mark",
        target: { kind: "agent-session", id: bound.runtimeRunId },
        attrs: {
          provider: bound.provider,
          learned: bound.learned,
          spark: bound.spark !== undefined,
        },
      },
      { learned: bound.learned },
    );
    return true;
  }

  /** A clear's tombs (S15.7 step 4): one per row, in ONE write and ONE sync, durable before it returns. A row whose
   * last line is a tomb naming the same `store` is skipped, so is a row whose id the index grammar refuses (logged),
   * and so is a second row of one pair. Answers how many it wrote. THROWS when it cannot make its lines durable (the
   * file held, the disk not answering, a line the contract refuses, a write or a sync that fails), and then folds
   * nothing. */
  tombstone(
    rows: readonly { agent: string; session: string; set?: string }[],
    of: { bulk: string; store: string },
  ): number {
    return this.#tombstone(rows, of, true);
  }

  #tombstone(
    rows: readonly { agent: string; session: string; set?: string }[],
    of: { bulk: string; store: string },
    mayReread: boolean,
  ): number {
    if (!this.#ready())
      throw new Error(
        this.#state === "held"
          ? "the marks record is held for a newer VibeField; no tomb was written"
          : "the marks record cannot be read; no tomb was written",
      );
    const at = this.#now().toISOString();
    const seen = new Set<string>();
    const bodies: TombBody[] = [];
    for (const row of rows) {
      if (!isIndexSessionId(row.session)) {
        this.#logger.warn(
          "fieldd.index.marks.unmarkable",
          "A session id the index grammar refuses is never tombed",
          { bulk: of.bulk },
        );
        continue;
      }
      const key = pairKey(row.agent, row.session);
      if (seen.has(key)) continue;
      const standing = this.#fold.get(key);
      if (standing?.kind === "tomb" && standing.facts.store === of.store) continue;
      const body: TombBody = {
        at,
        kind: "tomb",
        agent: row.agent,
        session: row.session,
        ...(row.set !== undefined ? { set: row.set } : {}),
        bulk: of.bulk,
        store: of.store,
        learned: "cleared",
      };
      const refusal = refusalOf(body);
      if (refusal !== undefined)
        throw new Error(
          `a tomb the marks record's contract refuses (${refusal}); no tomb was written`,
        );
      seen.add(key);
      bodies.push(body);
    }
    if (bodies.length === 0) return 0;
    try {
      this.#append(bodies);
    } catch (error) {
      if (mayReread && this.#reread(error, "tomb")) return this.#tombstone(rows, of, false);
      this.#writeFailed("tomb", error);
      throw error;
    }
    for (const body of bodies) this.#foldTomb(this.#fold, body);
    this.#tell();
    return bodies.length;
  }

  /** The live marks, in file order: the pairs whose standing line is a mark. Nothing while the file is held or
   * unread. */
  live(): readonly SessionMarkFacts[] {
    if (!this.#ready()) return [];
    const out: SessionMarkFacts[] = [];
    for (const folded of this.#fold.values()) if (folded.kind === "mark") out.push(folded.facts);
    return out;
  }

  /** The standing tombs, in file order. Nothing while the file is held or unread. */
  tombs(): readonly SessionTombFacts[] {
    if (!this.#ready()) return [];
    const out: SessionTombFacts[] = [];
    for (const folded of this.#fold.values()) if (folded.kind === "tomb") out.push(folded.facts);
    return out;
  }

  /** Whether the pair is a live mark. */
  isMarked(agent: string, session: string): boolean {
    if (!this.#ready()) return false;
    return this.#fold.get(pairKey(agent, session))?.kind === "mark";
  }

  /** Told after every append that wrote a line, and after a set-aside. Returns its unsubscribe. */
  onChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  // ── the read ──

  #load(): void {
    const read = this.#signer.readText(this.#path);
    let text: string;
    let exposed = false;
    if (typeof read === "string") text = read;
    else if ("absent" in read) return;
    else if ("unavailable" in read) {
      this.#unavailable(read.unavailable);
      return;
    } else if (read.why === "exposed") {
      // a line that verifies was signed with the 0600 key, so the file's lines are read all the same
      const reread = this.#exposedText();
      if ("absent" in reread) return;
      if ("folder" in reread) {
        // HR-V1 (mend of 2026-11-27): a folder a plain `mkdir` made (0755) reads as exposed before it reads
        // as a folder; it is no record either way
        this.#setAside("unreadable", [], EMPTY_TAIL, new Map(), 1);
        return;
      }
      if (!("text" in reread)) {
        this.#unavailable(reread.code, reread.error);
        return;
      }
      text = reread.text;
      exposed = true;
    } else {
      // a folder where the file is: no line to keep
      this.#setAside(read.why, [], EMPTY_TAIL, new Map(), 1);
      return;
    }
    const verdict = this.#verify(text);
    if ((verdict.kind === "kept" || verdict.kind === "failed") && verdict.skipped > 0)
      this.#audited(
        {
          action: "index.marks.skipped",
          target: { kind: "index", id: "marks" },
          attrs: { count: verdict.skipped },
        },
        { count: verdict.skipped },
      );
    switch (verdict.kind) {
      case "unavailable":
        this.#unavailable(verdict.code);
        return;
      case "newer":
        this.#state = "held";
        this.#logger.warn(
          "fieldd.index.marks.held",
          "The marks record was written by a newer VibeField; it is kept for it, never written to or served",
          { file: basename(this.#path), format: verdict.format },
        );
        return;
      case "failed":
        this.#setAside(
          exposed ? "exposed" : verdict.why,
          verdict.kept,
          verdict.tail,
          verdict.fold,
          verdict.line,
        );
        return;
      case "kept": {
        if (exposed) {
          const kept = text.split("\n").slice(0, verdict.tail.seq);
          this.#setAside("exposed", kept, verdict.tail, verdict.fold, undefined);
          return;
        }
        this.#fold = verdict.fold;
        this.#tail = verdict.tail;
        if (verdict.torn > 0)
          this.#logger.warn(
            "fieldd.index.marks.piece",
            "The marks record ends in a line the disk never finished; it is dropped before the next line",
            { file: basename(this.#path), bytes: verdict.torn },
          );
        return;
      }
    }
  }

  /** An exposed file's text, read as the signer reads a file: tried READ_TRIES times while the disk does not answer;
   * nothing there (ENOENT, ENOTDIR) is `absent`, and a folder at the path is `folder`. */
  #exposedText():
    | { readonly text: string }
    | { readonly absent: true }
    | { readonly folder: true }
    | { readonly code: string; readonly error: unknown } {
    let failed: { readonly code: string; readonly error: unknown } = {
      code: "unknown",
      error: undefined,
    };
    for (let attempt = 0; attempt < RECORD_STORES.READ_TRIES; attempt += 1) {
      try {
        return { text: readFileSync(this.#path, "utf8") };
      } catch (error) {
        const code = errnoOf(error) ?? "unknown";
        if (code === "ENOENT" || code === "ENOTDIR") return { absent: true };
        if (code === "EISDIR") return { folder: true };
        failed = { code, error };
      }
    }
    return failed;
  }

  /** Read the file's text line by line, folding what verifies. */
  #verify(text: string): Verdict {
    const pieces = text.split("\n");
    const torn = pieces.pop() ?? "";
    const fold = new Map<string, Folded>();
    let tail: Tail = EMPTY_TAIL;
    let skipped = 0;
    for (const [index, piece] of pieces.entries()) {
      const place = index + 1;
      const failed = (why: SetAsideWhy): Verdict => ({
        kind: "failed",
        why,
        line: place,
        fold,
        tail,
        kept: pieces.slice(0, tail.seq),
        skipped,
      });
      let parsed: unknown;
      try {
        parsed = JSON.parse(piece);
      } catch {
        return failed("unreadable");
      }
      if (!isRecord(parsed)) return failed("unreadable");
      const { mac, ...line } = parsed;
      if (typeof mac !== "string") return failed("unsigned");
      let verified: boolean;
      try {
        verified = this.#signer.verifies({ prev: tail.mac, line }, mac);
      } catch (error) {
        // a line too deep for the MAC's canonical JSON is no line fieldd wrote; any other throw is the key's
        if (error instanceof RangeError) return failed("forged");
        return { kind: "unavailable", code: errnoOf(error) ?? "key-unreadable" };
      }
      if (!verified || line["seq"] !== place) return failed("forged");
      const read = readSessionMarksLine(parsed);
      if (place === 1) {
        const format =
          line["kind"] === "head" ? newerFormat(line, SESSION_MARKS_FORMAT) : undefined;
        if (format !== undefined) return { kind: "newer", format };
        if (read.state !== "known" || read.line.kind !== "head") return failed("forged");
      }
      tail = { seq: place, mac, bytes: tail.bytes + Buffer.byteLength(piece, "utf8") + 1 };
      if (read.state === "known") {
        if (read.line.kind !== "head") this.#foldLine(fold, read.line);
        else if (place > 1) skipped += this.#skipped(place, "head");
      } else {
        const kind = line["kind"];
        if (typeof kind === "string" && (SESSION_MARKS_KINDS as readonly string[]).includes(kind))
          skipped += this.#skipped(place, kind);
      }
    }
    return { kind: "kept", fold, tail, torn: Buffer.byteLength(torn, "utf8"), skipped };
  }

  /** A signed line of a kind this build knows that it cannot read (or a second head): passed over, the chain kept. */
  #skipped(seq: number, kind: string): number {
    this.#logger.warn(
      "fieldd.index.marks.skipped",
      "A signed line of the marks record this build cannot read is passed over; the lines after it still count",
      { file: basename(this.#path), seq, kind },
    );
    return 1;
  }

  #foldLine(
    fold: Map<string, Folded>,
    line: Exclude<SessionMarksKnownLine, { kind: "head" }>,
  ): void {
    if (line.kind === "mark") this.#foldMark(fold, line);
    else this.#foldTomb(fold, line);
  }

  #foldMark(fold: Map<string, Folded>, line: MarkBody): void {
    const key = pairKey(line.agent, line.session);
    const standing = fold.get(key);
    if (standing?.kind === "tomb" && !revives(line.learned, line.at, standing.facts.at)) return;
    const facts: SessionMarkFacts = {
      agent: line.agent,
      session: line.session,
      ...(line.run !== undefined ? { run: line.run } : {}),
      ...(line.cwd !== undefined ? { cwd: line.cwd } : {}),
      ...(line.set !== undefined ? { set: line.set } : {}),
      ...(line.spark !== undefined ? { spark: line.spark } : {}),
      at: line.at,
      learned: line.learned,
    };
    fold.delete(key);
    fold.set(key, { kind: "mark", facts });
  }

  #foldTomb(fold: Map<string, Folded>, line: TombBody): void {
    const key = pairKey(line.agent, line.session);
    const facts: SessionTombFacts = {
      agent: line.agent,
      session: line.session,
      ...(line.set !== undefined ? { set: line.set } : {}),
      bulk: line.bulk,
      // a tomb from a writer that named no store still keeps its session out (S14.1 item 3)
      store: line.store ?? "",
      at: line.at,
    };
    fold.delete(key);
    fold.set(key, { kind: "tomb", facts });
  }

  /** A file that failed: the verified prefix written to a fresh file beside it (a temp file, synced), the file linked
   * under its aside name, the prefix renamed over it in one move (the folder synced), the act logged and audited. A
   * disk that makes no hard link renames the file aside first, as before. An empty prefix leaves no file: the file is
   * renamed aside and the next append writes a head. If the prefix cannot be written nothing is moved and the store
   * reads as unavailable. */
  #setAside(
    why: SetAsideWhy,
    kept: readonly string[],
    tail: Tail,
    fold: Map<string, Folded>,
    line: number | undefined,
  ): void {
    let temp: string | undefined;
    if (kept.length > 0) {
      temp = `${this.#path}.${process.pid}-${Date.now()}.tmp`;
      try {
        ensureRecordDirectory(dirname(temp));
        const fd = openSync(temp, "wx", 0o600);
        try {
          writeAll(fd, Buffer.from(`${kept.join("\n")}\n`, "utf8"));
          this.#sync(fd);
        } finally {
          closeSync(fd);
        }
      } catch (error) {
        this.#unavailable(errnoOf(error) ?? "unknown", error);
        return;
      }
    }
    let aside: string;
    if (temp === undefined) aside = setAsideFile(this.#path, why);
    else {
      // HR-V1 (mend of 2026-11-27): the file stays at its path until the prefix replaces it, so a fieldd that dies
      // between the two moves leaves the file it read there (and its aside), never no file at all
      aside = asideOf(this.#path, why);
      let linked = true;
      try {
        linkSync(this.#path, aside);
      } catch {
        // a disk with no hard links (or an aside of that name already there): renamed away first, as before
        linked = false;
        aside = setAsideFile(this.#path, why);
      }
      const putBack = (): void => {
        // linked, the file never left its path; renamed, it is put back, so the next boot reads it again
        if (linked) return;
        try {
          renameSync(aside, this.#path);
        } catch {
          // nothing else to do: the file stays aside for a human
        }
      };
      try {
        durableRenameSync(temp, this.#path);
      } catch (error) {
        putBack();
        this.#unavailable(errnoOf(error) ?? "unknown", error);
        return;
      }
      try {
        this.#syncFolder();
      } catch (error) {
        putBack();
        this.#unavailable(errnoOf(error) ?? "unknown", error);
        return;
      }
    }
    this.#fold = fold;
    this.#tail = kept.length > 0 ? tail : EMPTY_TAIL;
    this.#logger.error(
      "fieldd.index.marks.set_aside",
      "The marks record held a line that is not VibeField's; it was set aside and the lines before it kept",
      undefined,
      {
        file: basename(this.#path),
        why,
        kept: kept.length,
        aside: basename(aside),
        ...(line !== undefined ? { line } : {}),
      },
    );
    this.#tell();
    this.#audited(
      {
        action: "index.marks.set_aside",
        target: { kind: "index", id: "marks" },
        attrs: { why, kept: kept.length },
      },
      { why, kept: kept.length },
    );
  }

  #unavailable(code: string, error?: unknown): void {
    this.#state = "unavailable";
    this.#fold = new Map();
    this.#tail = EMPTY_TAIL;
    this.#logger.error(
      "fieldd.index.marks.unavailable",
      "The marks record could not be read; it is left where it is, and nothing is marked or served until fieldd restarts",
      error,
      { file: basename(this.#path), code },
    );
  }

  // ── the write ──

  /** Loaded and neither held nor unread. A store never loaded loads first. */
  #ready(): boolean {
    if (this.#state === "unloaded") this.load();
    return this.#state === "ready";
  }

  /** Whether a run's session may be marked: an id the index grammar admits. Never logs the id. */
  #markable(bound: SessionBound): boolean {
    if (isIndexSessionId(bound.nativeSessionId)) return true;
    this.#logger.warn(
      "fieldd.index.marks.unmarkable",
      "A session id the index grammar refuses is never marked",
      { runtimeRunId: bound.runtimeRunId, learned: bound.learned },
    );
    return false;
  }

  /** A mark's line from a run's statement, or nothing when the contract refuses it (logged with the run id and the
   * fields it refused, never a value). Its `at` is the time of the move. */
  #markBody(bound: SessionBound): MarkBody | undefined {
    const moved = Date.parse(bound.at);
    const body: MarkBody = {
      at: Number.isFinite(moved) ? new Date(moved).toISOString() : this.#now().toISOString(),
      kind: "mark",
      agent: bound.provider,
      session: bound.nativeSessionId,
      ...(bound.runtimeRunId !== "" ? { run: bound.runtimeRunId } : {}),
      ...(bound.cwd !== "" ? { cwd: bound.cwd } : {}),
      ...(bound.profileSet !== undefined ? { set: bound.profileSet } : {}),
      ...(bound.spark !== undefined ? { spark: bound.spark } : {}),
      learned: bound.learned,
    };
    const refusal = refusalOf(body);
    if (refusal === undefined) return body;
    this.#logger.warn(
      "fieldd.index.marks.refused",
      "A mark the marks record's contract refuses is never written",
      { runtimeRunId: bound.runtimeRunId, learned: bound.learned, reason: refusal },
    );
    return undefined;
  }

  /** Append the lines (the head first, when the file has none) in ONE write and ONE sync. A piece past the last whole
   * line is dropped first. Throws when the lines are not durable, and then leaves the file as it found it. */
  #append(bodies: readonly Body[]): void {
    const tail = this.#tail;
    const lines: Record<string, unknown>[] = [];
    let seq = tail.seq;
    if (seq === 0)
      lines.push({
        v: SESSION_MARKS_LINE_VERSION,
        seq: ++seq,
        at: this.#now().toISOString(),
        kind: "head",
        format: SESSION_MARKS_FORMAT,
      });
    for (const body of bodies) lines.push({ v: SESSION_MARKS_LINE_VERSION, seq: ++seq, ...body });
    let prev = tail.mac;
    let text = "";
    for (const line of lines) {
      const mac = this.#signer.sign({ prev, line });
      const signed = { ...line, mac };
      if (readSessionMarksLine(signed).state !== "known")
        throw new TypeError(`a ${String(line["kind"])} line the marks record's contract refuses`);
      text += `${JSON.stringify(signed)}\n`;
      prev = mac;
    }
    const bytes = Buffer.from(text, "utf8");
    ensureRecordDirectory(dirname(this.#path));
    // Windows append-only handles cannot truncate a torn tail or roll back a
    // failed sync. Hold one writable handle and write at the checked tail on
    // that same file, even if its name is replaced while the store is open.
    const flags = process.platform === "win32" ? constants.O_WRONLY | constants.O_CREAT : "a";
    const fd = openSync(this.#path, flags, 0o600);
    try {
      const size = fstatSync(fd).size;
      if (size < tail.bytes) throw new RecordShortened();
      if (size > tail.bytes) {
        ftruncateSync(fd, tail.bytes);
        this.#logger.warn(
          "fieldd.index.marks.piece_dropped",
          "The marks record held a piece past its last line; dropped before the next",
          { file: basename(this.#path), bytes: size - tail.bytes },
        );
      }
      try {
        writeAll(fd, bytes, process.platform === "win32" ? tail.bytes : null);
        this.#sync(fd);
      } catch (error) {
        // the lines are not durable: take them off again, so no later read folds what this call failed
        try {
          ftruncateSync(fd, tail.bytes);
        } catch {
          // the next append drops them, as a piece past the last line
        }
        throw error;
      }
    } finally {
      closeSync(fd);
    }
    this.#tail = { seq, mac: prev, bytes: tail.bytes + bytes.length };
  }

  #syncFolder(): void {
    if (process.platform === "win32") return;
    const fd = openSync(dirname(this.#path), "r");
    try {
      this.#sync(fd);
    } finally {
      closeSync(fd);
    }
  }

  /** A write found the record shorter than this store left it (moved, replaced or cut under it): said at error and
   * read again once, the caller then trying its write again over what the file holds now. Answers whether it read
   * again: false for any other failure. */
  #reread(error: unknown, what: "mark" | "seed" | "tomb"): boolean {
    if (!(error instanceof RecordShortened)) return false;
    this.#logger.error(
      "fieldd.index.marks.shortened",
      "The marks record is shorter than fieldd left it; it is read again and the line written over what it holds",
      undefined,
      { file: basename(this.#path), what },
    );
    this.load();
    return true;
  }

  #writeFailed(what: "mark" | "seed" | "tomb", error: unknown, runtimeRunId?: string): void {
    this.#logger.error(
      "fieldd.index.marks.write_failed",
      "A line of the marks record could not be made durable; nothing of it is kept",
      error,
      {
        file: basename(this.#path),
        what,
        code: errnoOf(error) ?? "unknown",
        ...(runtimeRunId !== undefined ? { runtimeRunId } : {}),
      },
    );
  }

  // ── telling ──

  #tell(): void {
    for (const listener of [...this.#listeners]) {
      try {
        listener();
      } catch (error) {
        this.#logger.warn(
          "fieldd.index.marks.listener_failed",
          "A listener of the marks record threw; the next is told all the same",
          { reason: reasonOf(error) },
        );
      }
    }
  }

  /** The act in the ledger, AFTER its line is durable: the effect answers what was done; a rejection is logged and
   * never undoes the line. */
  #audited(mutation: AuditMutation, done: Readonly<Record<string, unknown>>): void {
    const audit = this.#audit;
    if (audit === undefined) return;
    const failed = (error: unknown): void => {
      this.#logger.warn(
        "fieldd.index.marks.audit_failed",
        "The ledger did not take an act of the marks record; the record still holds it",
        { action: mutation.action, reason: reasonOf(error) },
      );
    };
    try {
      audit(
        mutation,
        async () => done,
        () => ({ outcome: "succeeded" }),
      ).catch(failed);
    } catch (error) {
      failed(error);
    }
  }
}

/** The fields of a line the contract refuses, by path, or nothing when it reads (a placeholder `seq` and `mac`: the
 * body alone is judged). Never a value. */
function refusalOf(body: Body): string | undefined {
  const line = { v: SESSION_MARKS_LINE_VERSION, seq: 1, ...body, mac: "0".repeat(64) };
  const schema = body.kind === "mark" ? SessionMarkLine : SessionTombLine;
  const parsed = schema.safeParse(line);
  if (parsed.success) return undefined;
  return [...new Set(parsed.error.issues.map((issue) => issue.path.join(".") || "line"))].join(",");
}

/** The name `setAsideFile` gives a file it sets aside now: `<file>.<why>-<ms>` beside it. */
function asideOf(path: string, why: SetAsideWhy): string {
  return `${path}.${why}-${Date.now()}`;
}

/** Write every byte with one call, or throw: a short write is a line the disk did not take. */
function writeAll(fd: number, bytes: Buffer, position: number | null = null): void {
  const written = writeSync(fd, bytes, 0, bytes.length, position);
  if (written !== bytes.length) throw new Error("the disk took part of the marks record's lines");
}
