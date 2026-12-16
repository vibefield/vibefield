import { createHash, randomBytes } from "node:crypto";
import {
  chmodSync,
  closeSync,
  type Dirent,
  existsSync,
  fstatSync,
  fsyncSync,
  ftruncateSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import {
  FLOW_LIMITS,
  FLOW_RECORD_FORMAT,
  FlowApprovalRecord,
  FlowHash,
  FlowJournalHead,
  type FlowJournalKnownLine,
  FlowProposalId,
  FlowProposalRecord,
  FlowRunId,
  FlowRunRecord,
  FlowSlug,
  flowJournalLineOf,
  type NeedsItemId,
  RECORD_STORES,
  type SparkId,
} from "@vibefield/contracts";
import { createNoopLogger, durableRenameSync, type Logger } from "@vibefield/logging";
import type { RpcCallError } from "../native-link";
import {
  ensureRecordDirectory,
  RecordSigner,
  recordExposed,
  recordsUnreadable,
  type SetAsideWhy,
  StoreGuard,
  setAsideFile,
  UNREADABLE_WORDS,
} from "../signed-record";
import type { FlowRunsHome } from "../store-homes";
import { syncParent } from "../vault/metadata";
import {
  type FlowJournalEntry,
  type FlowJournalHeadEntry,
  JOURNAL_SUFFIX,
  type JournalTail,
  type JournalVerdict,
  journalMacInput,
  RUNS_DIR,
  readJournal,
} from "./journal";

// CP-4a1 (step0-cp4.md §5.1 commit 4; CP4-Q18 (a), CP-D10) — fieldd's own flow records under LAYOUT.FLOWS_DIR. fieldd
// never runs a file in the person's library: it runs the bytes it kept when they approved them, so a run of a version
// is a run of exactly what they read.
// - `bytes/<hash>.flow.js`: each approved or proposed version's bytes, named by their SHA-256. They need no signature:
//   they are read back only while that hash is still their name, and set aside as forged when it is not, so an edit in
//   place is refused and a file nothing names is never run.
// - `approvals/<slug>.json`: a flow's standing approval, the version the person approved by its hash.
// - `proposals/<id>.json`: a spark's proposal, its bytes kept by their hash, until the person answers its item.
// Each record is one file signed by fieldd's one record signer under LAYOUT.FLOWS_KEY_FILE, its own name inside (the
// approval's `flow`, the proposal's `id`), so an approval an agent wrote or edited, or one copied to another flow's
// name, is set aside as forged and never served (docs/LANDED.md: a signature binds a file to its name only when the
// name is inside it). Every file is 0600 in a 0700 directory. That holds against an edit; it is no wall against an
// agent that reads the key, which is 0600 to the same uid, as the sparks' is (EL7).
// A write goes beside, is synced, is renamed, and its folder is synced (`#write`; on Windows the file alone), and it
// throws when the disk does not take it, so nothing is acted on that a restart would not find.
// *Item 231, fixed 2026-12-16: until then nothing but a journal's later lines was synced, so a power loss could take a
// record, an approval or a run's head this store had said it kept.*
// The runs are the person's own work and live in their home (store-homes.ts, whose rules this store keeps): the storage
// vault, or this folder in a fieldd that runs with no vault. What was approved stays here in the profile with the key:
// an approval is this computer's, and a restore asks for each again. So a vault can hold runs whose key the profile has
// lost, and then every ask is refused and nothing is set aside (`#signer`).
// - `runs/<run>.jsonl` (CP-4a2a; 4A2-Q10 (a)): each run's journal (journal.ts), its head written beside and renamed, each
//   line after it appended and fsynced before the call it names is handed on (a log line is synced with the next line
//   that is, or at a park: CP-4a2b, D13). A journal is read whole at each ask; one whose line is not VibeField's is set
//   aside as lost, never replayed (CP4-S15).
// - `run-records/<run>.json` (CP-4a2b; D18, bth's 1555Z HIGH 3): each run's own record, signed as the approvals are,
//   the journal's durable anchor. At a run's start it is written FIRST, naming the head's MAC (`head`) and the head as
//   its `tail`, and only then the head; every later write names the journal's last SYNCED line, so a record never names
//   a line the disk lacks. A journal is kept only beside its record: one with none, one short of the record's tail or
//   with another MAC there, or a head whose MAC is not the record's, is lost; a record with no journal is a run that
//   never began (`unbegun`). The limit, stated: a same-uid writer that rolls back BOTH files to an earlier pair reads as
//   that pair, the approvals' posture.
//   *Item 231, fixed 2026-12-16: "never names a line the disk lacks" now holds of the head too (it was not synced), and
//   of a journal read back: a read claimed every line it found as synced, a log line that was not among them. The
//   begin's own record names a head that is not written yet: a kill between the two is a run that never began.*
// Item 172 (DESIGN.md §9 "What VibeField keeps, when it cannot read it"): the approvals and proposals are its fifth
// store, read at each ask. A record the disk did not answer, or a folder it cannot list, is left where it is and refused
// UNAVAILABLE {service: RECORD_STORES.SERVICE_FLOWS} in fieldd's words, never read as nothing; a record a newer
// VibeField wrote is kept for it, never served, and a write over it is refused (StoreGuard). The bytes are no signed
// record: a version's file is judged by its hash.

const BYTES_DIR = "bytes";
const APPROVALS_DIR = "approvals";
const PROPOSALS_DIR = "proposals";
const RECORD_SUFFIX = ".json";
const BYTES_SUFFIX = ".flow.js";

/** What a runs' folder may hold beside its runs, neither ever read as one: what a write a kill cut short left beside
 * its file (`#write` names it; swept as the store opens), and a file set aside (`setAsideFile`), kept for a person to
 * look at. */
export const RUN_TEMP = /^fr-[0-9a-z]{6,32}\.jsonl?\.\d+\.tmp$/;
export const RUN_ASIDE = /^fr-[0-9a-z]{6,32}\.jsonl?\.(?:exposed|unsigned|forged|unreadable)-\d+$/;

export interface FlowRecordsOptions {
  /** LAYOUT.FLOWS_DIR, absolute: the approved bytes, the approvals and the proposals, in the profile with the key */
  readonly dir: string;
  /** where the runs' journals and their records live */
  readonly home: FlowRunsHome;
  /** LAYOUT.FLOWS_KEY_FILE, absolute */
  readonly keyPath: string;
  readonly logger?: Logger | undefined;
  readonly now?: () => Date;
  /** item 172 — a record file's read, a seam for a disk that does not answer (tests) */
  readonly readFile?: ((path: string) => string) | undefined;
  /** CP-4a2b (D13) — a journal's fsync, a seam for a row that counts them (tests) */
  readonly sync?: ((fd: number) => void) | undefined;
  /** CP-4a2b (J1; board `co-journal-byte-bound` (a), 2026-11-07) — a run's journal's bound, its
   * bytes: FLOW_LIMITS.JOURNAL_MAX_BYTES by default; tests lower it, as the host's `heapMb` is lowered.
   * *J1's green (2026-11-08; orders §D, Proposed): read once, at the store's making; `appendRun` holds every line but
   * an `end` to it. It was declared and unread at J1's red.* */
  readonly journalMaxBytes?: number | undefined;
}

/** CP-4a2b (J1) — a line `appendRun` refused because it would take its run's journal past its bound
 * (`journalMaxBytes`): nothing was written. The runs read it by `instanceof`, as they read FlowStepOrphaned, and end
 * the run `flood`. `bytes` is where the journal's whole lines end, `line` the refused line's bytes, `max` the bound.
 * *J1's green (2026-11-08; orders §D, Proposed): `appendRun` throws it, before its open. It was exported and never
 * thrown at J1's red.* */
export class FlowJournalFull extends Error {
  readonly run: string;
  readonly bytes: number;
  readonly line: number;
  readonly max: number;

  constructor(run: string, bytes: number, line: number, max: number) {
    super(`the journal under ${run} holds ${bytes} bytes; ${line} more would pass ${max}`);
    this.name = "FlowJournalFull";
    this.run = run;
    this.bytes = bytes;
    this.line = line;
    this.max = max;
  }
}

/** CP-4a2b (D18) — the runs' records' folder in the flows store: `run-records/<run>.json`, one signed record per run
 * beside its journal (`runs/<run>.jsonl`). */
export const RUN_RECORDS_DIR = "run-records";

/** CP-4a2b (D18) — what the runs choose of a run's record. The store adds the rest: the run's own facts from its
 * head, the head's MAC and the journal's last synced line. A run's start passes it whole, with no default. */
export type FlowRunStart = Pick<FlowRunRecord, "scope" | "state" | "calls" | "open" | "steps"> &
  Partial<
    Pick<FlowRunRecord, "log" | "earlier" | "held" | "host" | "endedAt" | "ended" | "agents">
  >;

export interface FlowApproveOptions {
  /** the spark's proposal the approval came from */
  readonly proposal?: FlowProposalId | undefined;
  /** FLOW_APPROVERS, OPEN; `you` when absent */
  readonly by?: string | undefined;
}

export interface FlowProposeInput {
  readonly flow: FlowSlug;
  readonly bytes: Uint8Array;
  readonly spark: SparkId;
  readonly name?: string | undefined;
  readonly item?: NeedsItemId | undefined;
}

/** The store's refusal. Read at each ask, so a later ask may find the disk answering. */
function refused(): RpcCallError {
  return recordsUnreadable(RECORD_STORES.SERVICE_FLOWS, UNREADABLE_WORDS.flows, true);
}

/** Whether the profile holds the runs' key as the signer reads it: private, and 32 bytes of hex. Anything else it would
 * replace. */
function keyStands(path: string): boolean {
  try {
    return !recordExposed(path) && /^[0-9a-f]{64}$/i.test(readFileSync(path, "utf8").trim());
  } catch {
    return false;
  }
}

/** A version's name: the SHA-256 of its bytes, lowercase hex. */
export function flowHashOf(bytes: Uint8Array): FlowHash {
  return createHash("sha256").update(bytes).digest("hex");
}

/** A script past FLOW_LIMITS.SCRIPT_MAX_BYTES, refused before anything is kept, in words a card can say. */
function refuseTooBig(size: number): never {
  throw new RangeError(
    `a flow's script is at most 64 KiB (${FLOW_LIMITS.SCRIPT_MAX_BYTES} bytes); this one is ${size} bytes`,
  );
}

/** A run's journal read back: what its lines say (journal.ts), or nothing kept under its id. A journal the disk did not
 * answer is refused in the store's words, never read as nothing (item 172). */
export type FlowRunRead =
  | Exclude<JournalVerdict, { readonly kind: "lost" }>
  | (Extract<JournalVerdict, { readonly kind: "lost" }> & {
      /** slice 14 (Q12 (a), §G 5): the journal's head, where the verdict in hand read one: a run with no record, or one
       * whose record it breaks, is named from it */
      readonly head?: FlowJournalHead;
    })
  | { readonly kind: "absent" }
  | { readonly kind: "unbegun"; readonly record: FlowRunRecord };

export class FlowRecords {
  /** used through `#signer` alone, which asks for the key first */
  readonly #keyed: RecordSigner;
  /** the key stands, or there was no run it could be missing for */
  #keyAsked = false;
  /** the key file is synced: no run on the drive is signed by a key a power loss could take */
  #keySynced = false;
  /** the home's loss was said already: every ask after it is refused for the same cause */
  #homeLost = false;
  readonly #logger: Logger;
  readonly #now: () => Date;
  readonly #guard: StoreGuard;
  /** each run's journal's last line, as this store last wrote or read it, and where its whole lines end (bytes) */
  readonly #tails = new Map<string, JournalTail & { readonly bytes: number }>();
  /** CP-4a2b (D13, D18) — each run's journal's last line this store synced: what its record names. A read adds none
   * (`#syncedOf`). */
  readonly #synced = new Map<string, JournalTail>();
  readonly #sync: (fd: number) => void;
  /** CP-4a2b (J1) — the bound every journal's lines but its `end` are held to, its bytes (`journalMaxBytes`) */
  readonly #journalMax: number;

  constructor(private readonly opts: FlowRecordsOptions) {
    this.#logger = opts.logger ?? createNoopLogger();
    this.#now = opts.now ?? (() => new Date());
    this.#sync = opts.sync ?? fsyncSync;
    this.#journalMax = opts.journalMaxBytes ?? FLOW_LIMITS.JOURNAL_MAX_BYTES;
    this.#guard = new StoreGuard({
      store: "flows",
      format: FLOW_RECORD_FORMAT,
      refusal: refused,
      logger: this.#logger,
    });
    this.#keyed = new RecordSigner({
      keyPath: opts.keyPath,
      logger: this.#logger,
      readFile: opts.readFile,
    });
    this.#sweep();
  }

  /** A new proposal's id: fieldd's, never reused. */
  static mintProposalId(): FlowProposalId {
    return `fp-${randomBytes(8).toString("hex")}`;
  }

  /** Keep a version's bytes by their hash, once: bytes already kept under it are left as they are. Throws past
   * SCRIPT_MAX_BYTES, before anything is written, and when the disk does not take them. */
  keep(bytes: Uint8Array): FlowHash {
    if (bytes.byteLength > FLOW_LIMITS.SCRIPT_MAX_BYTES) refuseTooBig(bytes.byteLength);
    const hash = flowHashOf(bytes);
    if (this.bytes(hash) !== undefined) return hash;
    this.#write(join(this.#dir(BYTES_DIR), `${hash}${BYTES_SUFFIX}`), bytes);
    return hash;
  }

  /** A kept version's bytes, while their hash is still their name: bytes edited in place are set aside as forged, and
   * a file too big to be one fieldd kept as unreadable. Nothing for a name that is no hash, or none kept. */
  bytes(hash: string): Buffer | undefined {
    if (!FlowHash.safeParse(hash).success) return undefined;
    const path = join(this.opts.dir, BYTES_DIR, `${hash}${BYTES_SUFFIX}`);
    if (!existsSync(path) || !statSync(path).isFile()) return undefined;
    if (statSync(path).size > FLOW_LIMITS.SCRIPT_MAX_BYTES)
      return this.#setAside(path, "unreadable");
    const bytes = readFileSync(path);
    if (flowHashOf(bytes) !== hash) return this.#setAside(path, "forged");
    return bytes;
  }

  /** Approve a version of a flow, as the person (CP-D10): its bytes kept, then its approval signed and written, in
   * place of the flow's last one, whose version's bytes stay kept. Throws for a name that is no slug or bytes past
   * SCRIPT_MAX_BYTES, and the store's refusal when the flow's approval cannot be read or a newer VibeField's holds it,
   * before anything is written. */
  approve(flow: FlowSlug, bytes: Uint8Array, opts: FlowApproveOptions = {}): FlowApprovalRecord {
    const slug = FlowSlug.parse(flow);
    if (bytes.byteLength > FLOW_LIMITS.SCRIPT_MAX_BYTES) refuseTooBig(bytes.byteLength);
    // item 172: never written over what could not be read, or what a newer VibeField kept
    this.approval(slug);
    this.#guard.writable(this.#key(APPROVALS_DIR, slug));
    const record = FlowApprovalRecord.parse({
      format: FLOW_RECORD_FORMAT,
      flow: slug,
      hash: this.keep(bytes),
      approvedAt: this.#now().toISOString(),
      by: opts.by ?? "you",
      ...(opts.proposal !== undefined ? { proposal: opts.proposal } : {}),
    });
    this.#writeSigned(this.#dir(APPROVALS_DIR), slug, record);
    return record;
  }

  /** A flow's standing approval, when it verifies; throws the store's refusal when it cannot be read. */
  approval(flow: string): FlowApprovalRecord | undefined {
    if (!FlowSlug.safeParse(flow).success) return undefined;
    const path = join(this.opts.dir, APPROVALS_DIR, `${flow}${RECORD_SUFFIX}`);
    return this.#readSigned(APPROVALS_DIR, path, flow, FlowApprovalRecord, (record) => record.flow);
  }

  /** Every standing approval that verifies, by its flow's slug; throws the store's refusal when its folder or an
   * approval cannot be read. */
  approvals(): FlowApprovalRecord[] {
    return this.#names(this.#kept(APPROVALS_DIR), FlowSlug).flatMap((flow) => {
      const record = this.approval(flow);
      return record !== undefined ? [record] : [];
    });
  }

  /** Keep a spark's proposal (`flow_propose`, CP4-Q3 (a)): its bytes by their hash, then its record signed under a new
   * id. Throws for a name that is no slug or bytes past SCRIPT_MAX_BYTES, before anything is written. */
  propose(input: FlowProposeInput): FlowProposalRecord {
    const flow = FlowSlug.parse(input.flow);
    if (input.bytes.byteLength > FLOW_LIMITS.SCRIPT_MAX_BYTES) refuseTooBig(input.bytes.byteLength);
    const record = FlowProposalRecord.parse({
      format: FLOW_RECORD_FORMAT,
      id: FlowRecords.mintProposalId(),
      flow,
      hash: this.keep(input.bytes),
      spark: input.spark,
      proposedAt: this.#now().toISOString(),
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.item !== undefined ? { item: input.item } : {}),
    });
    this.#guard.writable(this.#key(PROPOSALS_DIR, record.id));
    this.#writeSigned(this.#dir(PROPOSALS_DIR), record.id, record);
    return record;
  }

  /** One proposal, when it verifies; throws the store's refusal when it cannot be read. */
  proposal(id: string): FlowProposalRecord | undefined {
    if (!FlowProposalId.safeParse(id).success) return undefined;
    const path = join(this.opts.dir, PROPOSALS_DIR, `${id}${RECORD_SUFFIX}`);
    return this.#readSigned(PROPOSALS_DIR, path, id, FlowProposalRecord, (record) => record.id);
  }

  /** Every proposal that verifies, oldest first; throws the store's refusal when its folder or a proposal cannot be
   * read. */
  proposals(): FlowProposalRecord[] {
    return this.#names(this.#kept(PROPOSALS_DIR), FlowProposalId)
      .flatMap((id) => {
        const record = this.proposal(id);
        return record !== undefined ? [record] : [];
      })
      .sort((a, b) => a.proposedAt.localeCompare(b.proposedAt) || a.id.localeCompare(b.id));
  }

  /** Drop a proposal once its item is answered. Its bytes stay kept: an approval of it names them. A proposal that
   * cannot be read, or a newer VibeField's, is left as it is (the read refuses, or serves nothing). */
  dropProposal(id: FlowProposalId): void {
    if (this.proposal(id) === undefined) return;
    this.#guard.writable(this.#key(PROPOSALS_DIR, id));
    rmSync(join(this.opts.dir, PROPOSALS_DIR, `${id}${RECORD_SUFFIX}`), { force: true });
  }

  /** CP-4a2a — begin a run's journal (CP4-S15): its head, the file's first line, signed and written beside then
   * renamed. A run's id is fieldd's and never reused: a journal or a record already under it is refused, never written
   * over. CP-4a2b (D18): the run's record, the runs' `start` with the head's facts, is written FIRST, naming the head
   * by its MAC (computed before either write) and the head as its tail; then the head, from the same bytes. A disk that
   * refuses the head leaves the record alone: a run that never began. */
  beginRun(entry: FlowJournalHeadEntry, start: FlowRunStart): FlowJournalHead {
    const run = FlowRunId.parse(entry.run);
    this.checkBegin(run);
    const head = FlowJournalHead.parse({
      ...entry,
      format: FLOW_RECORD_FORMAT,
      seq: 1,
      kind: "head",
      at: this.#now().toISOString(),
    });
    const mac = this.#signer.sign(journalMacInput(run, "", head));
    this.#writeRecord(
      FlowRunRecord.parse({
        ...start,
        format: FLOW_RECORD_FORMAT,
        run,
        flow: head.flow,
        name: head.name,
        n: head.n,
        hash: head.hash,
        starter: head.starter,
        head: mac,
        tail: { seq: 1, mac },
        startedAt: head.at,
      }),
    );
    const text = `${JSON.stringify({ ...head, mac })}\n`;
    this.#commit(() =>
      this.#write(join(this.#folder(this.opts.home.runs), `${run}${JOURNAL_SUFFIX}`), text),
    );
    this.#tails.set(run, { seq: 1, mac, bytes: Buffer.byteLength(text, "utf8") });
    this.#synced.set(run, { seq: 1, mac });
    return head;
  }

  /** What `beginRun` checks before it writes anything: the store's refusal while a run's begin under `run` would not
   * be kept (item 172: its boot read failed, or a newer VibeField holds the id; its home is gone, or its key is), and a
   * run already kept under it. */
  checkBegin(run: FlowRunId): void {
    this.#needsKey();
    this.#guard.writable(this.#key(RUNS_DIR, run));
    if (existsSync(this.#journalPath(run)) || existsSync(this.#recordPath(run)))
      throw new Error(`a run is already kept under ${run}`);
    this.#standing();
  }

  /** CP-4a2a — append a line to a run's journal, chained to the one before it, and fsynced before this returns: a
   * call is journaled before it is handed on, so a restart finds it. Throws the store's refusal while the journal
   * cannot be read or a newer VibeField's holds it, and when the line is not one contracts' journal reads.
   * The line starts where the journal's whole lines end: a piece past them (a line the disk never finished, before a
   * crash) is dropped first, never glued to; a journal shorter than this store left it is refused, and the next read
   * sets it aside (a review's P3).
   * CP-4a2b (J1; board `co-journal-byte-bound` (a), 2026-11-07; ruled 2026-11-07; orders §D, Proposed) —
   * a line that would take the journal past its bound (`journalMaxBytes`) is refused before anything is written
   * (FlowJournalFull), the journal's size read from this store's own `tail.bytes`, where its whole lines end, which a
   * new store reads from the file (#tailOf). An `end` line is exempt by its own kind (Q5), never by a caller's flag, so
   * no end road can be refused, and a journal never passes the bound plus its end lines (F7). */
  appendRun(run: FlowRunId, entry: FlowJournalEntry): FlowJournalKnownLine {
    const tail = this.#tailOf(run);
    this.#guard.writable(this.#key(RUNS_DIR, run));
    const line = {
      ...entry,
      format: FLOW_RECORD_FORMAT,
      seq: tail.seq + 1,
      at: this.#now().toISOString(),
    };
    const known = flowJournalLineOf(line);
    if (known === undefined || known.kind === "head")
      throw new TypeError(`a ${entry.kind} line this journal cannot keep`);
    const mac = this.#signer.sign(journalMacInput(run, tail.mac, known));
    const text = `${JSON.stringify({ ...known, mac })}\n`;
    const bytes = Buffer.byteLength(text, "utf8");
    // J1: its bytes, never its characters (a two-byte character counts twice); the bound itself is kept (`>`)
    if (known.kind !== "end" && tail.bytes + bytes > this.#journalMax)
      throw new FlowJournalFull(run, tail.bytes, bytes, this.#journalMax);
    this.#commit(() => {
      const path = this.#journalPath(run);
      const fd = openSync(path, "a", 0o600);
      try {
        const size = fstatSync(fd).size;
        if (size < tail.bytes)
          throw new Error(`the journal under ${run} is shorter than fieldd left it`);
        if (size > tail.bytes) {
          // A Windows append handle lacks FILE_WRITE_DATA. Only a torn tail needs
          // an update handle; keep atomic append for all journal writes.
          if (process.platform === "win32") {
            const repair = openSync(path, "r+");
            try {
              // NTFS file IDs can be wider than Number's exact integer range.
              const original = fstatSync(fd, { bigint: true });
              const current = fstatSync(repair, { bigint: true });
              if (
                current.dev !== original.dev ||
                current.ino !== original.ino ||
                current.size !== BigInt(size)
              )
                throw new Error(`the journal under ${run} changed during recovery`);
              ftruncateSync(repair, tail.bytes);
            } finally {
              closeSync(repair);
            }
          } else ftruncateSync(fd, tail.bytes);
          this.#logger.warn(
            "fieldd.flows.journal_piece",
            "A run's journal held a piece past its last line; dropped before the next",
            { run, bytes: size - tail.bytes },
          );
        }
        // whole, or a throw: a disk filling up can take part of a line, and the next line drops that piece
        writeFileSync(fd, text);
        // D13: a log line is kept with the next line that is synced, or at a park, never alone
        if (known.kind !== "log") this.#sync(fd);
      } finally {
        closeSync(fd);
      }
    });
    this.#tails.set(run, {
      seq: known.seq,
      mac,
      bytes: tail.bytes + bytes,
    });
    if (known.kind !== "log") this.#synced.set(run, { seq: known.seq, mac });
    return known;
  }

  /** CP-4a2a — a run's journal read back (journal.ts): kept, every line verified; lost, its file set aside beside
   * itself and said; kept for a newer VibeField; or none under that id. A journal the disk did not answer, or a key
   * that cannot be read, is left where it is and refused in the store's words (item 172).
   * CP-4a2b (D18) — read against the run's own record, in the reader's five rules: a journal with no record is lost;
   * a record with no journal is `unbegun`; a journal short of the record's tail, or with another MAC there, is lost; a
   * journal at or past it is kept; a head whose MAC is not the record's `head` is lost. A lost run's record is set
   * aside with its journal, so it never reads as a run that never began. */
  readRun(run: string): FlowRunRead {
    if (!FlowRunId.safeParse(run).success) return { kind: "absent" };
    this.#standing();
    const path = this.#journalPath(run);
    const text = this.#signer.readText(path);
    if (typeof text !== "string") {
      if ("absent" in text) {
        // (a drive that has gone has no record either, and that read asks for the home again)
        const record = this.#readRecord(run);
        return record.kind === "kept"
          ? { kind: "unbegun", record: record.record }
          : { kind: "absent" };
      }
      if ("unavailable" in text) return this.#guard.unavailable(path, text.unavailable);
      this.#lost(run, path, text.why);
      return { kind: "lost", why: text.why, line: 1 };
    }
    let verdict: JournalVerdict;
    try {
      verdict = readJournal(
        text,
        run,
        (unsigned, mac) => this.#signer.verifies(unsigned, mac),
        FLOW_RECORD_FORMAT,
      );
    } catch (error) {
      // the key could not be read: the journal is not judged by it
      return this.#guard.unavailable(
        path,
        (error as NodeJS.ErrnoException).code ?? "key-unreadable",
      );
    }
    if (verdict.kind === "lost") {
      this.#lost(run, path, verdict.why);
      return verdict;
    }
    if (verdict.kind === "newer") {
      this.#guard.newer(this.#key(RUNS_DIR, run), path, { format: verdict.format });
      return verdict;
    }
    // the tail this store wrote or read is an anchor while it lives: a journal shorter than it was cut, never crashed
    const anchor = this.#tails.get(run);
    if (anchor !== undefined && verdict.tail.seq < anchor.seq) {
      this.#lost(run, path, "forged");
      return { kind: "lost", why: "forged", line: verdict.tail.seq + 1 };
    }
    // D18: the run's own record anchors it across a restart (a disk that does not answer it refuses, as the journal's)
    const read = this.#readRecord(run);
    if (read.kind === "newer") return { kind: "newer", format: read.format };
    const cut = read.kind === "kept" ? this.#cutAgainst(verdict, read.record) : 1;
    if (cut !== undefined) {
      this.#lost(run, path, "forged");
      return { kind: "lost", why: "forged", line: cut, head: verdict.head };
    }
    this.#tails.set(run, { ...verdict.tail, bytes: verdict.bytes });
    return verdict;
  }

  /** CP-4a2b (D18) — keep a run's record at an anchor, written after the journal line it follows: the runs' `fields`,
   * the run's own facts and its head's MAC as its start kept them, and the journal's last SYNCED line as its tail, so it
   * never names a line the disk may not hold. Durable when it returns (item 231, fixed 2026-12-16); throws when the disk
   * does not take it, and the store's refusal while the run's record cannot be read or a newer VibeField's holds it. */
  writeRunRecord(run: FlowRunId, fields: FlowRunStart): void {
    this.#guard.writable(this.#key(RUNS_DIR, run));
    const read = this.#readRecord(run);
    if (read.kind !== "kept")
      throw new Error(`no run record this VibeField keeps stands under ${run}`);
    const tail = this.#syncedOf(run);
    this.#writeRecord(this.#rewritten(read.record, fields, tail));
  }

  /** CP-4a2b (1d review Z2) — end the record of a run that never began: one whose record is kept and whose journal is
   * none (`readRun` reads `unbegun`: its head was refused at its begin), so no synced line stands for `writeRunRecord`
   * to name. Written with the runs' `fields` over the run's own facts, its head's MAC and its tail as its begin kept
   * them. Refused while a journal stands under the id (that is `writeRunRecord`'s road), and for a run lost or a newer
   * VibeField's as that road refuses them. Durable when it returns; throws when the disk does not take it. Slice 14's
   * boot settles a running record that never began by this same write. */
  endUnbegun(run: FlowRunId, fields: FlowRunStart): void {
    this.#guard.writable(this.#key(RUNS_DIR, run));
    const read = this.readRun(run);
    if (read.kind !== "unbegun") {
      // a newer VibeField's record or journal: its key is held now, and the store refuses the write
      this.#guard.writable(this.#key(RUNS_DIR, run));
      throw new Error(`${run} is no run this VibeField keeps that never began (${read.kind})`);
    }
    this.#writeRecord(this.#rewritten(read.record, fields, read.record.tail));
  }

  /** CP-4a2b (D18) — a run's record alone, when it verifies: a run's summary is drawn from it, never from its journal.
   * Throws the store's refusal when it cannot be read; nothing for one set aside or a newer VibeField's. */
  runRecord(run: string): FlowRunRecord | undefined {
    if (!FlowRunId.safeParse(run).success) return undefined;
    this.#standing();
    const read = this.#readRecord(run);
    return read.kind === "kept" ? read.record : undefined;
  }

  /** CP-4a2b (D18) — every run's record that verifies, by its run's id; throws the store's refusal when the folder or a
   * record cannot be read. */
  runRecords(): FlowRunRecord[] {
    return this.#recorded().flatMap((run) => {
      const read = this.#readRecord(run);
      return read.kind === "kept" ? [read.record] : [];
    });
  }

  /** CP-4a2b (D13) — a park: the run's journal synced as it stands, its log lines with it. */
  syncRun(run: FlowRunId): void {
    this.#syncTail(run);
  }

  /** CP-4a2a — the runs whose journals are kept and verify, sorted; each one that is not VibeField's is set aside as
   * it is read. A folder the disk cannot list is refused (item 172). */
  runs(): FlowRunId[] {
    return this.#journaled().filter((run) => this.readRun(run).kind === "kept");
  }

  /** CP-4a2b slice 14 (Q12 (a), §G 5; D543–544) — the journals with no record, by their runs' ids, sorted: a record
   * deleted, or one `runRecords()` set aside as edited. `readRun` reads each once, `lost` by its record's absence, and
   * names it from its head. A folder the disk cannot list is refused.
   * *Corrected 2026-11-09 (the fold's P5, the skeptic's #7; ruling 2, §P):* this said "Orphans only: the boot's cost
   * never reaches an ended run's journal" and "Read past RESTORE_READ_MAX_BYTES's count". A store whose records folder
   * is lost makes every journal an orphan, ended ones too; and a journal read is a read: `restore()` counts each of
   * these in that budget, and one past it waits for `settled()`. */
  unrecorded(): FlowRunId[] {
    const recorded = new Set(this.#recorded());
    return this.#journaled().filter((run) => !recorded.has(run));
  }

  /** CP-4a2b slice 14 (Q33 (b), §K; §G 10) — a run's journal's size, read before its whole read so the boot's walk can
   * keep within FLOW_LIMITS.RESTORE_READ_MAX_BYTES: its bytes, or none for a journal not there. A disk that does not
   * answer is refused in the store's words. */
  journalBytes(run: string): number | undefined {
    if (!FlowRunId.safeParse(run).success) return undefined;
    this.#standing();
    const path = this.#journalPath(run);
    try {
      return statSync(path).size;
    } catch (error) {
      this.#standing();
      const code = (error as NodeJS.ErrnoException).code ?? "unreadable";
      if (code === "ENOENT") return undefined;
      return this.#guard.unavailable(path, code);
    }
  }

  /** CP-4a2b slice 14 (Q19, C15; §G 5) — whether a newer VibeField keeps this run's record: the record's own read alone,
   * never its journal's, so an act's check sets no journal aside and reads no 32 MiB.
   * *Corrected 2026-11-09 (the fold's P13; the skeptic's #11, LOW): it said "sets nothing aside". `#readRecord` sets a
   * forged, unparseable or mis-signed record aside on this read as on every other (:671, :680, :685 at 852b04096).* */
  recordIsNewer(run: string): boolean {
    if (!FlowRunId.safeParse(run).success) return false;
    this.#standing();
    return this.#readRecord(run).kind === "newer";
  }

  /** The store's refusal while the drive holds runs whose key the profile does not hold. The signer would make a new
   * key, every run would read as forged, and each would be set aside. So this is asked before the signer is first used,
   * an approval's read included, and nothing is moved until the key is back; a restore from a backup signs its runs with
   * a key it makes (vault/verify-flows.ts). A fieldd with no vault loses its key and its runs together, and keeps the
   * signer's own rule. */
  #needsKey(): void {
    if (this.#keyAsked) return;
    if (
      this.opts.home.managed &&
      !keyStands(this.opts.keyPath) &&
      (this.#recorded().length > 0 || this.#journaled().length > 0)
    ) {
      this.#logger.error(
        "fieldd.flows.key_missing",
        "The flow runs' signing key is missing or not private; no run is read, set aside or written until it is back",
      );
      throw refused();
    }
    this.#keyAsked = true;
  }

  get #signer(): RecordSigner {
    this.#needsKey();
    return this.#keyed;
  }

  /** The runs' home is the one that was opened, or the store's refusal. A drive that went away reads exactly like an
   * empty one, so this is asked before a read, again where a read found nothing or something to set aside, and on both
   * sides of every write. */
  #standing(): void {
    try {
      this.opts.home.check();
    } catch (error) {
      if (!this.#homeLost)
        this.#logger.error(
          "fieldd.flows.home_lost",
          "The place the flow runs live is not the one fieldd opened; nothing in it is read, moved or written",
          undefined,
          { code: (error as NodeJS.ErrnoException).code ?? "unavailable" },
        );
      this.#homeLost = true;
      throw refused();
    }
  }

  /** One write in the runs' home. One that returns is on the drive that was opened; what this store remembers of a run
   * moves only after it. */
  #commit(write: () => void): void {
    this.#standing();
    try {
      write();
    } finally {
      this.#standing();
    }
  }

  /** What a write a kill cut short left beside its file, removed as the store opens. Nothing reads it, so a home that
   * does not answer now keeps it until the next open. */
  #sweep(): void {
    const { home } = this.opts;
    try {
      home.check();
      for (const folder of [home.runs, home.records]) {
        if (!existsSync(folder)) continue;
        for (const name of readdirSync(folder))
          if (RUN_TEMP.test(name)) rmSync(join(folder, name), { force: true });
      }
    } catch (error) {
      this.#logger.warn(
        "fieldd.flows.sweep",
        "What an unfinished write left beside the flow runs could not be removed; the next start tries again",
        { code: (error as NodeJS.ErrnoException).code ?? "unavailable" },
      );
    }
  }

  #journalPath(run: string): string {
    return join(this.opts.home.runs, `${run}${JOURNAL_SUFFIX}`);
  }

  /** The runs whose journals are there, and those whose records are, each sorted. */
  #journaled(): FlowRunId[] {
    return this.#names(this.#listed(this.opts.home.runs), FlowRunId, JOURNAL_SUFFIX);
  }

  #recorded(): FlowRunId[] {
    return this.#names(this.#listed(this.opts.home.records), FlowRunId);
  }

  /** A folder of the runs' home, its entries: none only while the home stands. */
  #listed(folder: string): Dirent[] {
    this.#standing();
    const entries = this.#guard.entries(folder);
    if (entries.length === 0) this.#standing();
    return entries;
  }

  /** Where a run's journal stands, read from its file when this store has not written or read it yet. */
  #tailOf(run: FlowRunId): JournalTail & { readonly bytes: number } {
    const known = this.#tails.get(run);
    if (known !== undefined) return known;
    const read = this.readRun(run);
    if (read.kind === "kept") return { ...read.tail, bytes: read.bytes };
    // a newer VibeField's journal: its key is held now, and the store refuses the write
    this.#guard.writable(this.#key(RUNS_DIR, run));
    throw new Error(`no journal this VibeField keeps stands under ${run} (${read.kind})`);
  }

  /** Where a run's journal was last synced. A journal this store has only read is synced now: a fieldd that was killed
   * after a log line left one the disk may not hold yet. */
  #syncedOf(run: FlowRunId): JournalTail {
    return this.#synced.get(run) ?? this.#syncTail(run);
  }

  /** Sync a run's journal as it stands, its log lines with it: the last of them. */
  #syncTail(run: FlowRunId): JournalTail {
    const { seq, mac } = this.#tailOf(run);
    this.#commit(() => {
      // Windows FlushFileBuffers needs write access. Never create a missing
      // journal or truncate the lines whose MACs the tail just verified.
      const fd = openSync(this.#journalPath(run), process.platform === "win32" ? "r+" : "r");
      try {
        this.#sync(fd);
      } finally {
        closeSync(fd);
      }
    });
    const tail = { seq, mac };
    this.#synced.set(run, tail);
    return tail;
  }

  /** CP-4a2b (D18) — where a kept journal breaks its record, as the line a lost read names; undefined when the journal
   * stands at or past it. */
  #cutAgainst(
    verdict: Extract<JournalVerdict, { kind: "kept" }>,
    record: FlowRunRecord,
  ): number | undefined {
    if (verdict.macs[0] !== record.head) return 1;
    if (verdict.tail.seq < record.tail.seq) return verdict.tail.seq + 1;
    if (verdict.macs[record.tail.seq - 1] !== record.tail.mac) return record.tail.seq;
    return undefined;
  }

  #recordPath(run: string): string {
    return join(this.opts.home.records, `${run}${RECORD_SUFFIX}`);
  }

  /** CP-4a2b (D18) — a run's record read back, as the approvals are: one exposed, unparseable, unsigned or forged, or
   * signed for another run, is set aside; one the disk did not answer is left where it is and refused; one a newer
   * VibeField wrote is kept for it. Its guard's key is its journal's: a newer VibeField's run is one run. */
  #readRecord(
    run: string,
  ):
    | { readonly kind: "kept"; readonly record: FlowRunRecord }
    | { readonly kind: "newer"; readonly format: number }
    | { readonly kind: "none" } {
    const path = this.#recordPath(run);
    const read = this.#signer.read(path);
    if ("unavailable" in read) return this.#guard.unavailable(path, read.unavailable);
    if (!("body" in read)) {
      this.#standing();
      if ("why" in read) this.#setAside(path, read.why);
      return { kind: "none" };
    }
    if (this.#guard.newer(this.#key(RUNS_DIR, run), path, read.body))
      return { kind: "newer", format: Number(read.body["format"]) };
    const parsed = FlowRunRecord.safeParse(read.body);
    if (!parsed.success) {
      this.#setAside(path, "unreadable");
      return { kind: "none" };
    }
    // signed for another run: a record copied into this one's
    if (parsed.data.run !== run) {
      this.#setAside(path, "forged");
      return { kind: "none" };
    }
    return { kind: "kept", record: parsed.data };
  }

  /** CP-4a2b (D18) — a run's record written again: the runs' `fields` over the run's own facts and its head's MAC as
   * its begin kept them (`kept`), naming `tail` as the journal's line it follows. */
  #rewritten(kept: FlowRunRecord, fields: FlowRunStart, tail: JournalTail): FlowRunRecord {
    return FlowRunRecord.parse({
      ...fields,
      format: FLOW_RECORD_FORMAT,
      run: kept.run,
      flow: kept.flow,
      name: kept.name,
      n: kept.n,
      hash: kept.hash,
      starter: kept.starter,
      head: kept.head,
      tail: { seq: tail.seq, mac: tail.mac },
      startedAt: kept.startedAt,
    });
  }

  /** CP-4a2b (D18) — keep a run's record whole and signed under its run's id, durable when this returns (item 231,
   * fixed 2026-12-16). The key that signed it is durable first: a run on the drive whose key a power loss took from the
   * profile could never be read again. */
  #writeRecord(record: FlowRunRecord): void {
    this.#commit(() => {
      if (!this.#keySynced) {
        this.#signer.secret();
        const fd = openSync(this.opts.keyPath, "r+");
        try {
          fsyncSync(fd);
        } finally {
          closeSync(fd);
        }
        syncParent(this.opts.keyPath);
        this.#keySynced = true;
      }
      this.#writeSigned(this.#folder(this.opts.home.records), record.run, record);
    });
  }

  /** A run set aside: its journal, and its record with it, so it never reads as a run that never began (D18). */
  #lost(run: string, path: string, why: SetAsideWhy): void {
    this.#standing();
    this.#tails.delete(run);
    this.#synced.delete(run);
    this.#setAside(path, why);
    if (existsSync(this.#recordPath(run))) this.#setAside(this.#recordPath(run), why);
  }

  /** What one of the profile's own folders holds: nothing for a folder that is not there; one the disk cannot list is
   * refused (item 172). */
  #kept(sub: string): Dirent[] {
    return this.#guard.entries(join(this.opts.dir, sub));
  }

  /** The names `entries` keep, sorted: a file that is no record's name is passed over. */
  #names(
    entries: readonly Dirent[],
    name: { safeParse: (value: string) => { success: boolean } },
    suffix = RECORD_SUFFIX,
  ): string[] {
    return entries
      .map((entry) => entry.name)
      .filter((file) => file.endsWith(suffix))
      .map((file) => file.slice(0, -suffix.length))
      .filter((stem) => name.safeParse(stem).success)
      .sort();
  }

  /** A record's key in the store's guard: its directory and its name. */
  #key(sub: string, name: string): string {
    return `${sub}/${name}`;
  }

  /** A signed record read back: one that is exposed, unparseable, unsigned or forged, or that names another file than
   * its own is set aside; one the disk did not answer is left where it is and refused; one a newer VibeField wrote is
   * kept for it and not served (item 172). */
  #readSigned<T>(
    sub: string,
    path: string,
    name: string,
    schema: { safeParse: (value: unknown) => { success: true; data: T } | { success: false } },
    nameOf: (record: T) => string,
  ): T | undefined {
    const read = this.#signer.read(path);
    if ("why" in read) return this.#setAside(path, read.why);
    if ("unavailable" in read) return this.#guard.unavailable(path, read.unavailable);
    if ("absent" in read) return undefined;
    if (this.#guard.newer(this.#key(sub, name), path, read.body)) return undefined;
    const parsed = schema.safeParse(read.body);
    if (!parsed.success) return this.#setAside(path, "unreadable");
    // signed for another name: a record copied into this one's
    if (nameOf(parsed.data) !== name) return this.#setAside(path, "forged");
    return parsed.data;
  }

  /** Keep a record whole and signed under its name. */
  #writeSigned(folder: string, name: string, record: Record<string, unknown>): void {
    const { signature: _previous, ...unsigned } = record as Record<string, unknown> & {
      signature?: unknown;
    };
    const signature = this.#signer.sign(unsigned);
    this.#write(
      join(folder, `${name}${RECORD_SUFFIX}`),
      `${JSON.stringify({ ...unsigned, signature })}\n`,
    );
  }

  /** One of the runs' home's folders, 0700. */
  #folder(path: string): string {
    this.opts.home.mkdir(path);
    chmodSync(path, 0o700);
    return path;
  }

  /** One of the profile's own folders, made 0700 under a 0700 FLOWS_DIR. */
  #dir(sub: string): string {
    ensureRecordDirectory(this.opts.dir);
    chmodSync(this.opts.dir, 0o700);
    const dir = join(this.opts.dir, sub);
    ensureRecordDirectory(dir);
    chmodSync(dir, 0o700);
    return dir;
  }

  /** Written beside, synced, then renamed, 0600, and the folder synced (not on Windows). A kill before the rename leaves
   * the file that stood; one after it, the new one. */
  #write(path: string, data: Uint8Array | string): void {
    const temp = `${path}.${process.pid}.tmp`;
    writeFileSync(temp, data, { mode: 0o600, flush: true });
    durableRenameSync(temp, path);
    syncParent(path);
  }

  #setAside(path: string, why: SetAsideWhy): undefined {
    const aside = setAsideFile(path, why);
    this.#logger.warn(
      "fieldd.flows.set_aside",
      `A flow record is ${why}; set aside, never served`,
      { file: basename(path), why, aside: basename(aside) },
    );
    return undefined;
  }
}
