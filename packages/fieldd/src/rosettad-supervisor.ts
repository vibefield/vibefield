import { type ChildProcess, spawn as nodeSpawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { EventEmitter } from "node:events";
import {
  chmodSync,
  closeSync,
  fchmodSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeSync,
} from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { createNoopLogger, type Logger } from "@vibefield/logging";
import { HistoryCapacity, type ReserveHistory } from "./rosettad-capacity";

// RosettadSupervisor (AR-0, thinking-ar-agent-plane §3/§9): fieldd owns ONE
// rosettad generation per user root — the agent-history daemon that indexes
// every vendor's transcripts under the user's home and serves them on an
// ephemeral loopback port. It is a port of rosetta's own supervisor
// (`clients/app/electron/daemon-service.mjs`, the reference the triad doc names)
// into fieldd's idiom: readiness is the daemon's STRUCTURED `--json` line, never
// a scraped banner; failed children are reaped before a retry; shutdown awaits
// the real exit so two generations never overlap on one database.
//
// Durability ceiling (AR-D6, v1): the index is fieldd-lifetime. A rosettad that
// dies is restarted with backoff; a rosettad that keeps dying stops being
// restarted (bounded intensity, TC-D1's shape) and the state says "failed" with
// a restart affordance (`system.index.restart`) — never a spin, never a blank.
// (*Since 2026-10-14, fix7:* that affordance is desktop History's "Restart the
// index" button, and the failed sentence names it; until then no window
// could reach the door.)
// Two failures are TERMINAL on sight because retrying cannot fix them: a
// protocol mismatch (the wrong binary for this fieldd) and a spawn that cannot
// happen (ENOENT/EACCES).
//
// EL7: rosettad has no authentication today (RO-1 is the open upstream ask), so
// the daemon's ORIGIN is the secret. fieldd binds it to 127.0.0.1:0 and keeps
// the origin to itself: what reaches FielddHealth is the RosettadHealth
// projection (phase, reason, pid, protocol) — `system.health.subscribe` is
// scope-null, every authenticated product client reads it — never the
// RosettadState the index doors (AR-1) dial with. The announce file goes to a
// fieldd-PRIVATE directory under the user root (LAYOUT.INDEX_DAEMONS_DIR), never
// rosetta's shared per-user directory, so no sibling app or same-uid agent is
// pointed at the daemon; fieldd itself is that directory's only reader.
// (Corrected 2026-10-01, D36: "every authenticated product client reads it"
// stopped being true — the stream's handler now admits only this device's own
// principals, a window, the shell, a plugin, and refuses the phone, guests and
// peer daemons. The projection rule stands regardless: a local window is not
// the daemon either.)
//
// *Errata (2026-10-03, AR-8b): "rosettad has no authentication today" stopped
// being true at the pin's move to the RO-1 merge (`ee6724e`). Every generation
// is now started with a bearer (`--token-file`) and a grant key
// (`--grant-key-file`), minted fresh per start, written owner-only under the
// user's index directory (LAYOUT.INDEX_TOKEN_FILE, INDEX_GRANT_KEY_FILE),
// removed the moment the daemon says ready, and held in fieldd's memory for the
// generation's life — `credentials()`, never part of `RosettadState`, which is
// spread and emitted. Every route then needs a credential, so the origin is no
// longer the secret: the bearer is. The origin still stays inside fieldd except
// inside a ticket (`index.openTicket`), which pairs it with a per-session grant.
// A daemon whose ready line does not say `auth: {bearer: true, grants: true}` —
// or that does not know the flags at all — is the wrong binary for this fieldd,
// and refusing it is TERMINAL, like a protocol mismatch.*
//
// Orphans: a fieldd that dies without its stop ladder (SIGKILL, a crash) leaves
// its rosettad alive, holding rosetta's EXCLUSIVE projection lock (`<db>.lock`,
// rosettad main.rs projection_lock). The next fieldd's child would exit on that
// lock, trip the restart intensity, and sit in a permanent "failed" through no
// fault of its own. So every launch first reads the private announce directory:
// a file whose pid is dead is stale and removed; one whose pid is alive AND
// answers `/api/status` with the rosetta protocol header on its announced
// loopback origin is a previous fieldd's rosettad over this projection and is
// put down (SIGINT, then SIGKILL) before the new generation spawns. A live pid
// that does NOT answer as rosettad is left alone — the pid may have been reused
// (rosetta's announce.rs states the same reader rule) — and the child's lock
// error then surfaces in the failure detail, honestly, with its stderr.
//
// The schema upgrade (DEBTS, 2026-10-14 — PJ-7's first phone run): a projection
// stamped with another schema version than the binary's FAILS CLOSED on open, by
// rosetta's design (store/src/schema.rs: "replacement happens only through an
// explicit validated rebuild"), so after every rosetta schema bump each user's
// index met five retries that could never open it and then a "failed" naming
// a restart affordance no window offers. A generation that exits before ready
// on rosetta's own mismatch words is therefore not a crash: the supervisor runs
// `rosettad rebuild` over the same `--db`, `--home` and `--enroll` serve gets —
// rosetta rebuilds into a private sibling and installs it atomically only after
// every runtime replays (rosettad main.rs `cmd_rebuild`), so a rebuild that
// fails leaves the old index untouched — says `rebuilding` while it runs, and
// serves again. The mismatch is not charged to the restart intensity. Once per
// mismatch: a second one right after a rebuild is a real failure, and a rebuild
// that fails ends in `failed` with rosetta's own words.
// *HR-V2 (2026-11-26, S15.6):* under a record of stores (format 2) rosettad
// rebuilds each store's projection itself, by that store's own engine, so an
// exit on the mismatch words is no rebuild owed: it is TERMINAL. The record is
// read once at that moment; a `format` above 1 publishes `failed` naming both
// schema numbers, spawns no `rosettad rebuild` and charges nothing to the
// intensity window. No record, an unreadable one or format 1: the upgrade above.

export type RosettadPhase =
  | "unconfigured"
  | "starting"
  | "ready"
  | "restarting"
  | "rebuilding"
  | "failed"
  | "stopped";

/** The projection EVERY authenticated product client may see
 * (`FielddHealth.rosettad`; the index doors answer UNAVAILABLE {service:"index",
 * state} from the same phase): the phase and its reason — never the origin. */
export interface RosettadHealth {
  phase: RosettadPhase;
  /** the last failure or restart reason; null when there is none */
  detail: string | null;
  /** the current generation's pid; null when no child is alive */
  pid: number | null;
  protocolVersion: number | null;
}

/** fieldd's full judgment: the health projection plus what stays INSIDE
 * fieldd — the loopback origin the index doors dial and the announce file the
 * daemon published. Never sent to a client (EL7, header). */
export interface RosettadState extends RosettadHealth {
  /** `http://127.0.0.1:<port>` while ready; null otherwise. */
  origin: string | null;
  /** the announce file (`--announce`, fieldd's private dir); null until ready */
  announce: string | null;
  /** AC-D8 — the daemon's enrollment refusals from the generation's stderr, IN
   * FULL: `--enroll <file>: runtime #N (kind "k", data_root "r"): <reason>`.
   * The failure `detail` keeps a 256-char tail per line, which cuts a real
   * path off before the reason; the index service reads these instead. Never
   * projected to a client (the path is inside). Empty while nothing refused.
   * *HR-V2 (2026-11-26):* a format-2 record's refusal (S1) begins `--enroll
   * <file>: store "…"`, a source's going on ` source #N (kind "k", root "r")`;
   * a bad `delete` entry's begins `--enroll <file>: delete #N ("name")`, and a
   * refusal of the whole record names neither. A root that is missing is a
   * warning that begins `warning: `, never one of these lines. */
  enrollRefusals: readonly string[];
  /** AR-8b — the access modes the READY line said the generation enforces
   * (rosetta's `auth`: never the secrets). Absent or null until ready; while
   * ready it is always `{bearer: true, grants: true}`, because the supervisor
   * refuses a daemon that says otherwise. */
  auth?: RosettadAuth | null;
}

/** AR-8b — rosetta's ready-line `auth` (AUTH.md §1): which modes are on, and
 * the extra browser origins it admits, normalized. */
export interface RosettadAuth {
  bearer: boolean;
  grants: boolean;
  origins: readonly string[];
}

/** AR-8b — what fieldd presents to the CURRENT ready generation (EL7: never
 * projected, never logged, never in `RosettadState`). Set together with the
 * origin and cleared with it, so a reader that takes both in one tick always
 * holds one generation's pair. */
export interface RosettadCredentials {
  /** `Bearer <token>` — the `Authorization` value of every fieldd dial */
  authorization: string;
  /** SP-6 — the bearer itself, for the one dial that cannot carry a header:
   * rosetta's session socket, where the credential rides the subprotocol pair
   * (`rosetta`, `rosetta.bearer.<base64url(token)>`, AUTH.md §3) through
   * rosetta's own client. Memory only, like the rest of this record. */
  token: string;
  /** the HMAC key this generation verifies RO-10 grants with (a copy) */
  grantKey: Uint8Array;
}

/** rosetta's extra-origin grammar (`normalize_origin`, crates/server/src/auth.rs
 * at the pin): `scheme://authority`, lowercased, the scheme a letter then
 * letters, digits, `+`, `-` or `.`, the authority visible ASCII without `/`,
 * `?`, `#`, `@`, `*` or `\`. Anything else the daemon refuses AT START, so it
 * is never passed: `file://` (no authority) and `null` would take the index
 * down rather than widen it. */
const ROSETTA_EXTRA_ORIGIN = /^[a-z][a-z0-9+.-]*:\/\/(?:(?![/?#@*\\])[\x21-\x7e])+$/;

/** AR-8b — the renderer origins rosettad must admit (`--allow-origin`), from
 * the allow-list fieldd's own door keeps (one list, one authority — the cells'
 * T1 doors take the same one): each normalized the way rosetta normalizes it,
 * kept only when rosetta would accept it, deduplicated. A loopback dev origin
 * passes through harmlessly (rosetta admits every loopback port already). */
export function rosettadAllowOrigins(origins: readonly string[]): string[] {
  const kept: string[] = [];
  for (const origin of origins) {
    const normalized = origin.trim().toLowerCase();
    if (ROSETTA_EXTRA_ORIGIN.test(normalized) && !kept.includes(normalized)) kept.push(normalized);
  }
  return kept;
}

/** AR-8b — the bearer's bounds (AUTH.md §4): 32 to 1,024 visible ASCII
 * characters. Minted as 32 random bytes in base64url (43 characters). */
function mintBearer(): string {
  return randomBytes(32).toString("base64url");
}

/** AR-8b — the grant key: raw bytes, at least 32 (AUTH.md §4). */
const GRANT_KEY_BYTES = 32;

/** An older rosettad does not know RO-1's flags and says so before it binds
 * (`rosettad: unknown flag --token-file`, main.rs). Retrying cannot teach it. */
const UNKNOWN_REQUIRED_FLAG =
  /unknown flag (--(?:token-file|grant-key-file|allow-origin|scratch-root|capacity-stdio-v1))\b/;

/** DEBTS — rosetta's own words for a projection of another schema
 * (`StoreError::SchemaVersionMismatch`, store/src/lib.rs at the pin): the Debug
 * form `serve` prints at open (`rosettad: opening progressive <db>:
 * SchemaVersionMismatch { found: 24, expected: 27 }`, main.rs) and the Display
 * form (`projection schema version 24 does not match 27`). Only on a line the
 * daemon printed as its top-level error (`rosettad: …`), so a chatty line that
 * merely quotes the words cannot pose as one. */
const SCHEMA_MISMATCH =
  /^rosettad: .*(?:SchemaVersionMismatch \{ found: (\d+), expected: (\d+) \}|projection schema version (\d+) does not match (\d+))/;

/** The two schema versions a mismatch line names, or null for any other line. */
export function schemaMismatchIn(line: string): SchemaMismatch | null {
  const match = SCHEMA_MISMATCH.exec(line);
  if (match === null) return null;
  const found = Number(match[1] ?? match[3]);
  const expected = Number(match[2] ?? match[4]);
  return Number.isSafeInteger(found) && Number.isSafeInteger(expected) ? { found, expected } : null;
}

export interface SchemaMismatch {
  /** the projection's stamp */
  found: number;
  /** the binary's own schema version */
  expected: number;
}

/** Write one owner-only secret file: the directory 0700, the file created
 * EXCLUSIVELY (never through something already at the path — a planted file or
 * link is removed first and the create still refuses a racing one) and 0600
 * before a byte is written. rosettad refuses a file with any group or other
 * bit (AUTH.md §4). */
function writeSecretFile(path: string, bytes: Uint8Array | string): void {
  const dir = dirname(path);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (process.platform !== "win32") chmodSync(dir, 0o700);
  rmSync(path, { force: true });
  const fd = openSync(path, "wx", 0o600);
  try {
    if (process.platform !== "win32") fchmodSync(fd, 0o600);
    if (typeof bytes === "string") writeSync(fd, bytes);
    else writeSync(fd, bytes);
  } finally {
    closeSync(fd);
  }
}

const NO_REFUSALS: readonly string[] = Object.freeze([]);
/** rosettad prints every top-level error as `rosettad: <message>` (main.rs), and
 * the enrollment message begins `--enroll <file>: …`; the scripted daemon prints
 * the same shape. Anchored so a chatty line elsewhere cannot pose as one. */
const ENROLL_LINE = /^(?:rosettad: )?--enroll /;
/** refusal lines kept per generation, each bounded — a daemon that prints one
 * per runtime says the whole file before it exits */
const ENROLL_REFUSAL_LINES = 32;
const ENROLL_REFUSAL_CHARS = 4_096;

/** Whether this process is a single-executable application — a packaged
 * fieldd (EDP-14), and so one whose words a person reads. */
function singleExecutable(): boolean {
  try {
    const builtin = process.getBuiltinModule?.("node:sea") as { isSea?: () => boolean } | undefined;
    return builtin?.isSea?.() === true;
  } catch {
    return false; // a Node with no such module is no single executable
  }
}

/** The unconfigured state in the words of whoever will read it (AR-8, L3). A
 * packaged fieldd speaks to a person: this copy was built without its index
 * daemon, what that costs and what to do — never a variable they cannot set. A
 * developer's fieldd names the variable that configures it. Either sentence
 * completes the frame every door says it in: `the agent index is unconfigured:
 * <detail>`. */
export function rosettadUnconfigured(packaged: boolean): RosettadHealth {
  return Object.freeze({
    phase: "unconfigured",
    detail: packaged
      ? "this copy of VibeField was built without agent history — install a build that includes it to read your agents' sessions here"
      : "no rosettad binary was configured (FIELDD_ROSETTAD_BIN)",
    pid: null,
    protocolVersion: null,
  });
}

export const ROSETTAD_UNCONFIGURED: RosettadHealth = rosettadUnconfigured(singleExecutable());

/** The client-facing projection of a state — the ONLY way a state reaches a
 * FielddHealth (a spread of the state would carry the origin along). */
export function rosettadHealthOf(state: RosettadState): RosettadHealth {
  return {
    phase: state.phase,
    detail: state.detail,
    pid: state.pid,
    protocolVersion: state.protocolVersion,
  };
}

/** Supervision timings. The startup budget covers rosettad's cold open of an
 * existing projection (the ledger replays lazily — the ready line precedes
 * the backfill); intensity is bounded the way NATIVE_SUPERVISION bounds
 * floor respawns. */
export const ROSETTAD_SUPERVISION = {
  STARTUP_TIMEOUT_MS: 8_000,
  /** Graceful stop → this much patience → SIGKILL. rosettad's Drop guard removes its
   * announce file on a clean exit. A SIGKILL leaves it for the reaper
   * (the next launch's orphan pass). */
  SHUTDOWN_TIMEOUT_MS: 10_000,
  /** Bound the wait after SIGKILL. On timeout we still own the writer. */
  KILL_WAIT_MS: 2_000,
  RESTART_BASE_MS: 500,
  RESTART_MAX_MS: 10_000,
  /** a generation that stays ready this long resets the backoff */
  STABLE_AFTER_MS: 30_000,
  /** bounded intensity; past it: the permanent honest "failed" + requestRestart */
  RESTART_MAX: 5,
  RESTART_WINDOW_MS: 60_000,
  /** an UNTERMINATED stdout line longer than this before the ready line is a
   * failure, not a buffer to grow (complete lines drain as they arrive, so a
   * chatty banner is fine; a stream that never newlines is not the contract) */
  GREETING_LIMIT_BYTES: 64 * 1024,
  /** the orphan pass: how long an announced origin gets to answer `/api/status` */
  ORPHAN_PROBE_TIMEOUT_MS: 2_000,
  /** Item 65 — after the child's exit, how long its stderr gets to END before the exit is composed. Node fires
   * 'exit' before the child's stdio drains, and the last stderr lines are what the detail, the wrong-binary
   * reading and the schema-mismatch reading are made of. A pipe still open past this (something else holds it,
   * a grandchild) does not hold the supervisor: the exit is composed then, and its detail says the stream was
   * still open. Short on purpose: the end normally follows the exit within milliseconds. */
  STDERR_DRAIN_MS: 1_000,
} as const;

export type RosettadTimings = { [K in keyof typeof ROSETTAD_SUPERVISION]: number };

/** stderr lines kept per generation for the failure detail (the lock error,
 * a panic) — the last few, never the stream */
const STDERR_TAIL_LINES = 4;

/** rosetta's announce file shape (announce.rs); readers ignore other schemas */
const ANNOUNCEMENT_SCHEMA = "rosetta-daemon/1";

export interface RosettadSupervisorOptions {
  /** absolute path of the rosettad binary (FIELDD_ROSETTAD_BIN) */
  bin: string;
  /** The SQLite projection. Only a legacy launch may create its parent. */
  dbPath: string;
  /** Existing private capture directory for this attachment. A managed launch
   * requires both options, including every automatic restart and rebuild. */
  scratchRoot?: string | undefined;
  /** Throw if the original attachment can no longer be used. */
  checkStorage?: (() => void) | undefined;
  /** Only the trusted parent can allocate capacity under this attachment. */
  reserveHistory?: ReserveHistory | undefined;
  /** Called before each rosettad this supervisor starts, serve or rebuild: the attachment's writer record
   * (vault/adapters.ts `beforeWriter`). A throw refuses the start. */
  beforeWriter?: (() => void) | undefined;
  /** the wire version fieldd's client speaks (`@vibefield/rosetta-protocol`
   * PROTOCOL_VERSION); a daemon that announces another is the wrong binary. */
  expectedProtocolVersion: number;
  /** rosettad `--announce-dir DIR`: fieldd's PRIVATE announce directory for
   * this user root (LAYOUT.INDEX_DAEMONS_DIR), never rosetta's platform
   * default. Required — it is how the next fieldd finds an orphan (header). */
  announceDir: string;
  /** rosettad `--home DIR` — the home its discovery scans: the OS user's own
   * home, always (thinking-ar-data-topology.md R7 — a persona is never a
   * home; its root is ENROLLED through the file below). Absent = the
   * process's own home. */
  home?: string | undefined;
  /** rosettad `--enroll FILE` (AR-1, RO-2): this user's enrollment record
   * (LAYOUT.INDEX_ENROLLMENT_FILE) — consent for discovered kinds and the
   * managed roots, read by the daemon once at start. fieldd's EnrollmentStore
   * publishes it before every launch; the supervisor only names it. */
  enrollFile?: string | undefined;
  /** AR-8b — rosettad `--token-file FILE` (RO-1): where each generation's
   * bearer is written before its spawn (LAYOUT.INDEX_TOKEN_FILE). Required:
   * fieldd starts no rosettad that does not demand a credential. */
  tokenFile: string;
  /** AR-8b — rosettad `--grant-key-file FILE` (RO-10): where each
   * generation's grant key is written (LAYOUT.INDEX_GRANT_KEY_FILE). */
  grantKeyFile: string;
  /** AR-8b — rosettad `--allow-origin`, repeated: the renderer's origins (the
   * packaged `vibefield-app://shell`; dev's loopback ones rosetta admits
   * already). Filtered through `rosettadAllowOrigins` — an origin rosetta
   * would refuse at start is dropped and logged, never passed. */
  allowOrigins?: readonly string[];
  /** MA-3f — rosettad `--export-root DIR`, an existing absolute directory: where its export door
   * may place a captured page (`LAYOUT.DRIVE_IMPORT_DIR`). fieldd makes it before the spawn. Absent:
   * the door answers 503, and every open is `export-failed` while the history stays up. */
  exportRoot?: string | undefined;
  /** test seam — a fake daemon script */
  spawnProcess?: typeof nodeSpawn;
  /** test seam; production uses ROSETTAD_SUPERVISION */
  timings?: Partial<RosettadTimings>;
  logger?: Logger;
}

interface Generation {
  proc: ChildProcess;
  exited: boolean;
  settled: boolean;
  terminating: boolean;
  /** what the exit means once it comes: "retry" (the daemon died on its own
   * or missed its startup budget) or "settle" (fieldd ended it on purpose —
   * stop, a restart request, a terminal failure — and no retry follows, so
   * the intensity window is not charged) */
  onExit: "retry" | "settle";
  /** the reason fieldd ended this generation, kept over the bare exit code */
  failure: string | null;
  greeting: string;
  stderrLine: string;
  stderrTail: string[];
  /** AC-D8 — the `--enroll …` refusal lines, in full (see RosettadState) */
  enrollRefusals: string[];
  /** AR-8b — the credentials this generation was started with (memory only;
   * the files are removed once it is ready, or once it is gone) */
  credentials: RosettadCredentials;
  /** AR-8b — set when the generation said it does not know RO-1's flags: the
   * wrong binary, a TERMINAL failure whatever the exit's timing */
  wrongBinary: string | null;
  /** DEBTS — set when the generation refused its projection's schema before
   * it was ready: the exit is an upgrade owed, not a crash */
  schemaMismatch: SchemaMismatch | null;
  /** the generation said ready once (a mismatch after that is not an open's) */
  wasReady: boolean;
  startupTimer: NodeJS.Timeout | null;
  stableTimer: NodeJS.Timeout | null;
  storageTimer: NodeJS.Timeout | null;
  killTimer: NodeJS.Timeout | null;
  /** item 65 — armed at 'exit', cleared at 'close': the bound on stderr's drain */
  drainTimer: NodeJS.Timeout | null;
  ready: Promise<string | null>;
  /** A timeout ends the wait, never ownership. Only OS exit sets exited. */
  terminationWait: Promise<void>;
  endWait: () => void;
  settle: (origin: string | null) => void;
}

type Announcement =
  | { kind: "unreadable" }
  | { kind: "foreign-schema"; schema: string }
  | { kind: "ok"; pid: number; origin: string; db: string | null };

function readAnnouncement(file: string): Announcement {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return { kind: "unreadable" };
  }
  if (typeof parsed !== "object" || parsed === null) return { kind: "unreadable" };
  const record = parsed as { schema?: unknown; pid?: unknown; origin?: unknown; db?: unknown };
  if (typeof record.schema !== "string") return { kind: "unreadable" };
  if (record.schema !== ANNOUNCEMENT_SCHEMA)
    return { kind: "foreign-schema", schema: record.schema };
  if (typeof record.pid !== "number" || typeof record.origin !== "string") {
    return { kind: "unreadable" };
  }
  return {
    kind: "ok",
    pid: record.pid,
    origin: record.origin,
    db: typeof record.db === "string" ? record.db : null,
  };
}

/** The loopback origin a daemon may serve on, normalized — or null for
 * anything else (another host, a path, credentials, a query). */
function loopbackOrigin(value: unknown): string | null {
  let url: URL;
  try {
    url = new URL(String(value));
  } catch {
    return null;
  }
  if (
    url.protocol !== "http:" ||
    url.hostname !== "127.0.0.1" ||
    !url.port ||
    url.port === "0" ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    return null;
  }
  return url.origin;
}

/** AR-8b — the ready line's `auth`, read tolerantly: the two modes as
 * booleans (anything else is "not on") and the origins as strings; null when
 * the line carries no `auth` object at all (a daemon from before RO-1). */
function readyAuth(value: unknown): RosettadAuth | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const auth = value as { bearer?: unknown; grants?: unknown; origins?: unknown };
  return {
    bearer: auth.bearer === true,
    grants: auth.grants === true,
    origins: Array.isArray(auth.origins)
      ? auth.origins.filter((origin): origin is string => typeof origin === "string")
      : [],
  };
}

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: it exists but is not ours to signal — alive for our purposes
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

async function waitGone(pid: number, ms: number): Promise<boolean> {
  const deadline = Date.now() + ms;
  while (processAlive(pid)) {
    if (Date.now() > deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return true;
}

/** Emits `"transition"` `(state: RosettadState)` on every state change. */
export class RosettadSupervisor extends EventEmitter {
  private current: Generation | null = null;
  /** the spawn step in flight (the orphan pass is async) — one at a time */
  private launching: Promise<Generation | null> | null = null;
  private retryTimer: NodeJS.Timeout | null = null;
  private stopped = false;
  /** generations spawned so far — the first is "starting", the rest "restarting" */
  private generations = 0;
  private attempts = 0;
  private restartStamps: number[] = [];
  /** DEBTS — the generation whose exit scheduled the pending retry, and
   * whether it charged a stamp: what a mismatch line that trails its exit
   * takes back */
  private retryFor: { generation: Generation; charged: boolean } | null = null;
  /** DEBTS — a rebuild ran for the last mismatch: the next one is a real
   * failure (reset by a ready generation and by a human's restart) */
  private rebuilt = false;
  /** DEBTS — the `rosettad rebuild` child while one runs */
  private rebuildProc: ChildProcess | null = null;
  private stateValue: RosettadState = {
    phase: "starting",
    origin: null,
    detail: null,
    pid: null,
    announce: null,
    protocolVersion: null,
    enrollRefusals: NO_REFUSALS,
    auth: null,
  };
  private readonly t: RosettadTimings;
  private readonly logger: Logger;
  private readonly spawnProcess: typeof nodeSpawn;
  private readonly stopOnEof: boolean;
  /** AR-8b — `--allow-origin`'s values, filtered once */
  private readonly allowOrigins: readonly string[];
  /** AR-8b — the READY generation's credentials: set with its origin, cleared
   * with it (`publish`), so they can never outlive the origin they open */
  private live: RosettadCredentials | null = null;

  constructor(private readonly opts: RosettadSupervisorOptions) {
    super();
    this.t = { ...ROSETTAD_SUPERVISION, ...opts.timings };
    this.logger = opts.logger ?? createNoopLogger();
    this.spawnProcess = opts.spawnProcess ?? nodeSpawn;
    // A wrapper around spawn must receive the same Windows shutdown contract.
    this.stopOnEof = process.platform === "win32";
    this.allowOrigins = rosettadAllowOrigins(opts.allowOrigins ?? []);
    const dropped = (opts.allowOrigins ?? []).filter(
      (origin) => !this.allowOrigins.includes(origin.trim().toLowerCase()),
    );
    if (dropped.length > 0) {
      this.logger.info(
        "fieldd.rosettad.origins_dropped",
        "Renderer origins rosettad would refuse at start were not passed to it",
        { origins: dropped },
      );
    }
  }

  /** fieldd's full judgment, a snapshot — never the live object. Internal:
   * the origin is in it. */
  state(): RosettadState {
    return { ...this.stateValue };
  }

  /** AR-8b — what fieldd presents to the daemon answering NOW: `Authorization`
   * for every dial, the grant key for every mint. Null whenever there is no
   * ready generation (the same moments `state().origin` is null). Internal:
   * never projected, never logged, never handed to a client — a ticket carries
   * a grant MINTED with the key, never the key. */
  credentials(): RosettadCredentials | null {
    const live = this.live;
    return live === null
      ? null
      : {
          authorization: live.authorization,
          token: live.token,
          grantKey: new Uint8Array(live.grantKey),
        };
  }

  /** The client-facing projection (FielddHealth.rosettad). */
  health(): RosettadHealth {
    return rosettadHealthOf(this.stateValue);
  }

  /** Launch (or join) the current generation. Resolves with the loopback
   * origin once the daemon says ready, or null when this generation failed. */
  start(): Promise<string | null> {
    return this.launch();
  }

  /** The escalation affordance (`system.index.restart`): a human said "try
   * again". Resets the intensity window — the machine stopped on purpose and
   * the human overrode it — puts the live generation down WITHOUT charging the
   * window (a requested exit is not a crash), and runs one launch now. A
   * terminal failure is retried too: the binary may have been rebuilt since. */
  async requestRestart(): Promise<string | null> {
    if (this.stopped) return null;
    if (this.launching !== null) await this.launching;
    this.restartStamps = [];
    this.attempts = 0;
    // the binary may have been rebuilt since: a mismatch may be rebuilt again
    this.rebuilt = false;
    this.clearRetry();
    const generation = this.current;
    if (generation !== null) {
      generation.onExit = "settle";
      this.publish({
        phase: "restarting",
        origin: null,
        announce: null,
        detail: "restart requested",
      });
      await this.terminate(generation);
      if (!generation.exited) return null;
    }
    return this.launch();
  }

  /** HD-1 — a restart with work done WHILE NOTHING OF ROSETTAD'S RUNS (`index.clear` moves the projection away in
   * it): a rebuild in flight and the live generation are put down, `between` runs, and one fresh generation is
   * launched. The whole of it is one launch, as a rebuild and its serve are: `stop()`, a requested restart and a
   * retry that fires meanwhile wait on it instead of spawning under `between`'s hands. A generation that would not
   * die is refused (its writer may still hold the projection) and `between` is not run. A `between` that throws
   * still gets its daemon back, over whatever `between` left, and the throw is this call's. Null once stopped. */
  async restartAround(between: () => void | Promise<void>, detail: string): Promise<string | null> {
    if (this.stopped) return null;
    const rebuild = this.rebuildProc;
    if (rebuild !== null) await this.putDownChild(rebuild);
    while (this.launching !== null) await this.launching.catch(() => null);
    if (this.stopped) return null;
    this.restartStamps = [];
    this.attempts = 0;
    this.rebuilt = false;
    this.clearRetry();
    const generation = this.current;
    const failures: unknown[] = [];
    const run = (async (): Promise<Generation | null> => {
      this.publish({ phase: "restarting", origin: null, announce: null, detail });
      if (generation !== null) {
        generation.onExit = "settle";
        await this.terminate(generation);
        if (!generation.exited) {
          failures.push(new Error("rosettad did not exit; its files were left as they are"));
          return null;
        }
      }
      if (this.stopped) return null;
      try {
        // The drive may have disappeared while waiting for the writer to exit.
        this.verifyStorage();
        await between();
      } catch (error) {
        failures.push(error);
      }
      if (this.stopped) return null;
      return this.spawnGeneration();
    })();
    const launching: Promise<Generation | null> = run.finally(() => {
      if (this.launching === launching) this.launching = null;
    });
    this.launching = launching;
    const next = await launching;
    const origin = next === null ? null : await next.ready;
    if (failures.length > 0) throw failures[0];
    return origin;
  }

  /** A successful stop permits the owner to release the vault lock. Reject
   * if a writer survives the deadline, including a rebuild with no origin. */
  async stop(): Promise<void> {
    this.stopped = true;
    this.clearRetry();
    // DEBTS — a rebuild writes a private sibling and installs only when whole,
    // so putting it down leaves the old projection as it was
    const rebuild = this.rebuildProc;
    if (rebuild !== null) await this.putDownChild(rebuild);
    if (this.launching !== null) await this.launching;
    const generation = this.current;
    if (generation !== null) {
      generation.onExit = "settle";
      this.publish({ origin: null, announce: null });
      await this.terminate(generation);
      if (!generation.exited) throw new Error("rosettad did not exit before shutdown");
    }
    this.removeCredentialFiles();
    this.publish({ phase: "stopped", origin: null, pid: null, announce: null });
  }

  /** AR-8b — the per-start credential files, gone: the daemon read them once
   * before it bound (AUTH.md §4), so after `ready` — or once the generation is
   * over — they are only a same-uid process's opportunity (§7). */
  private removeCredentialFiles(): void {
    for (const file of [this.opts.tokenFile, this.opts.grantKeyFile]) {
      try {
        rmSync(file, { force: true });
      } catch (error) {
        this.logger.warn(
          "fieldd.rosettad.credential_file_left",
          "A rosettad credential file could not be removed",
          { file, error: error instanceof Error ? error.message : String(error) },
        );
      }
    }
  }

  private clearRetry(): void {
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    this.retryFor = null;
  }

  private publish(patch: Partial<RosettadState>): void {
    // AR-8b — the credentials go wherever the origin goes: an origin cleared
    // (restarting, failed, stopped, a requested restart) takes them with it
    if (patch.origin === null) {
      this.live = null;
      if (patch.auth === undefined) patch = { ...patch, auth: null };
    }
    const next = { ...this.stateValue, ...patch };
    const changed = (Object.keys(next) as Array<keyof RosettadState>).some(
      (k) => next[k] !== this.stateValue[k],
    );
    if (!changed) return;
    this.stateValue = next;
    this.logger.info("fieldd.rosettad.state", "Index daemon supervision state changed", {
      phase: next.phase,
      detail: next.detail,
      pid: next.pid,
    });
    this.emit("transition", this.state());
  }

  /** Schedule the next generation after `generation`'s own death; false when
   * the intensity window is spent (and the honest `failed` is published). */
  private scheduleRetry(generation: Generation): boolean {
    if (this.stopped || this.retryTimer !== null) return false;
    const now = Date.now();
    this.restartStamps = this.restartStamps.filter((s) => now - s < this.t.RESTART_WINDOW_MS);
    if (this.restartStamps.length >= this.t.RESTART_MAX) {
      this.retryFor = { generation, charged: false };
      this.publish({
        phase: "failed",
        origin: null,
        detail: `restart intensity exceeded (${this.t.RESTART_MAX} in ${this.t.RESTART_WINDOW_MS}ms) — something is wrong with rosettad itself; Restart the index in the desktop's History to try again`,
      });
      return false;
    }
    this.restartStamps.push(now);
    const delay = Math.min(this.t.RESTART_MAX_MS, this.t.RESTART_BASE_MS * 2 ** this.attempts);
    this.attempts += 1;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.retryFor = null;
      void this.launch();
    }, delay);
    this.retryTimer.unref?.();
    this.retryFor = { generation, charged: true };
    return true;
  }

  /** DEBTS — a mismatch line that trailed its generation's exit (the exit
   * event can overtake the pipe's last data): the retry that exit scheduled
   * is taken back, stamp and backoff step with it, before the upgrade runs.
   * False when the exit scheduled nothing that is still pending. */
  private takeBackRetry(generation: Generation): boolean {
    const owed = this.retryFor;
    if (owed === null || owed.generation !== generation) return false;
    if (owed.charged) {
      if (this.retryTimer === null) return false; // it already launched
      this.restartStamps.pop();
      this.attempts = Math.max(0, this.attempts - 1);
    }
    this.clearRetry();
    return true;
  }

  // --- the schema upgrade (DEBTS; header) -----------------------------------

  /** The generation refused its projection's schema: rebuild it once, then
   * serve; a second mismatch after a rebuild is a real failure. */
  private upgrade(mismatch: SchemaMismatch): void {
    if (this.stopped) return;
    const numbers = `schema ${mismatch.found} where this rosettad reads ${mismatch.expected}`;
    if (this.recordFormat() > 1) {
      // HR-V2 (2026-11-26, S15.6) — the header: terminal, no rebuild, nothing charged
      this.publish({
        phase: "failed",
        origin: null,
        pid: null,
        announce: null,
        detail: `rosettad would not open the index's projection at ${numbers}; under a record of stores rosettad rebuilds a store's projection itself, so this exit is a failure and no rebuild is run`,
      });
      return;
    }
    if (this.rebuilt) {
      this.publish({
        phase: "failed",
        origin: null,
        pid: null,
        announce: null,
        detail: `rosettad still finds the index's projection at ${numbers}, after its rebuild — the rebuild did not take, and serving cannot open it`,
      });
      return;
    }
    this.rebuilt = true;
    this.publish({
      phase: "rebuilding",
      origin: null,
      pid: null,
      announce: null,
      enrollRefusals: NO_REFUSALS,
      detail: `the index's projection is ${numbers}: rebuilding it from its ledger (the old one stands until the new one is whole)`,
    });
    const run = this.rebuild(mismatch).then((rebuilt) => {
      if (!rebuilt || this.stopped) return null;
      this.publish({
        phase: "restarting",
        detail: `rebuilt from its ledger (schema ${mismatch.found} → ${mismatch.expected}); serving it`,
      });
      return this.spawnGeneration();
    });
    // the rebuild and the serve after it are one launch: stop() and a
    // requested restart wait on it like on any spawn step
    const launching: Promise<Generation | null> = run.finally(() => {
      if (this.launching === launching) this.launching = null;
    });
    this.launching = launching;
  }

  /** HR-V2 (2026-11-26, S15.6) — the record's `format`, read once, synchronously: 1 when there is no record, it
   * cannot be read or parsed, or its `format` is not a number. */
  private recordFormat(): number {
    if (this.opts.enrollFile === undefined) return 1;
    try {
      const parsed: unknown = JSON.parse(readFileSync(this.opts.enrollFile, "utf8"));
      const format =
        typeof parsed === "object" && parsed !== null ? Reflect.get(parsed, "format") : 1;
      return typeof format === "number" && Number.isFinite(format) ? format : 1;
    } catch {
      return 1;
    }
  }

  /** Every child is bound to the same attachment. No managed directory is
   * ever created here, including during a delayed retry after a drive removal. */
  private verifyStorage(): void {
    const { scratchRoot, checkStorage, dbPath, exportRoot } = this.opts;
    if (scratchRoot === undefined && checkStorage === undefined && !this.opts.reserveHistory)
      return;
    if (scratchRoot === undefined || checkStorage === undefined || !this.opts.reserveHistory) {
      throw new Error("History requires a verified storage attachment and scratch directory");
    }
    checkStorage();
    for (const path of [dirname(dbPath), scratchRoot, exportRoot]) {
      if (path !== undefined && (!isAbsolute(path) || !lstatSync(path).isDirectory())) {
        throw new Error("History storage requires existing absolute directories");
      }
    }
  }

  private watchStorage(detached: () => void): NodeJS.Timeout | null {
    if (!this.opts.checkStorage) return null;
    const timer = setInterval(() => {
      try {
        this.verifyStorage();
      } catch {
        clearInterval(timer);
        detached();
      }
    }, 2000);
    timer.unref?.();
    return timer;
  }

  /** rosettad explicitly places decoded spools and snapshots. Direct library
   * scratch here too, without changing fieldd's own process environment. */
  private temporaryEnvironment(): NodeJS.ProcessEnv {
    const root = this.opts.scratchRoot;
    if (root === undefined) return process.env;
    const env = { ...process.env };
    if (process.platform === "win32") {
      // Node forwards only the first spelling of each case-insensitive key.
      for (const key of Object.keys(env)) {
        if (/^(TMPDIR|TMP|TEMP|SQLITE_TMPDIR)$/i.test(key)) delete env[key];
      }
    }
    return { ...env, TMPDIR: root, TMP: root, TEMP: root, SQLITE_TMPDIR: root };
  }

  /** `rosettad rebuild` over serve's own projection, home and record (the
   * flags `serve` gets; rebuild reads no credential). True when it exited 0;
   * otherwise `failed` is published in rosetta's own last words. */
  private rebuild(mismatch: SchemaMismatch): Promise<boolean> {
    const args = [
      "rebuild",
      "--db",
      this.opts.dbPath,
      ...(this.opts.scratchRoot !== undefined
        ? ["--scratch-root", this.opts.scratchRoot, "--capacity-stdio-v1"]
        : []),
      ...(this.opts.home !== undefined ? ["--home", this.opts.home] : []),
      ...(this.opts.enrollFile !== undefined ? ["--enroll", this.opts.enrollFile] : []),
    ];
    const failed = (detail: string, refusals: readonly string[] = []): void => {
      if (this.stopped) return;
      this.publish({
        phase: "failed",
        origin: null,
        pid: null,
        announce: null,
        detail,
        ...(refusals.length > 0 ? { enrollRefusals: [...refusals] } : {}),
      });
    };
    let proc: ChildProcess;
    try {
      this.verifyStorage();
      this.opts.beforeWriter?.();
      proc = this.spawnProcess(this.opts.bin, args, {
        env: this.temporaryEnvironment(),
        stdio: [this.opts.reserveHistory ? "pipe" : "ignore", "pipe", "pipe"],
        windowsHide: true,
      });
    } catch (error) {
      failed(`the index could not be rebuilt: rosettad could not be spawned: ${String(error)}`);
      return Promise.resolve(false);
    }
    this.rebuildProc = proc;
    this.logger.info("fieldd.rosettad.rebuild_started", "Rebuilding the index's projection", {
      found: mismatch.found,
      expected: mismatch.expected,
      pid: proc.pid ?? null,
    });
    let interrupted: string | undefined;
    const capacity = this.opts.reserveHistory
      ? new HistoryCapacity(
          proc,
          () => {
            if (this.rebuildProc !== proc || this.stopped)
              throw new Error("Stopped History rebuild");
            this.verifyStorage();
          },
          this.opts.reserveHistory,
          (detail) => {
            if (this.stopped || this.rebuildProc !== proc || interrupted) return;
            interrupted = detail;
            failed(detail);
            void this.putDownChild(proc).catch(() => failed("rosettad rebuild did not exit"));
          },
        )
      : null;
    const tail: string[] = [];
    const refusals: string[] = [];
    let partial = "";
    proc.stdout?.setEncoding("utf8");
    proc.stdout?.on("data", (chunk: string) => {
      capacity?.accept(chunk);
      for (const line of chunk.split("\n")) {
        if (line.trim().length > 0) {
          this.logger.debug("fieldd.rosettad.rebuild_stdout", "rosettad rebuild stdout", {
            line: line.slice(0, 512),
          });
        }
      }
    });
    const keep = (line: string): void => {
      if (line.length === 0) return;
      this.logger.info("fieldd.rosettad.rebuild_stderr", "rosettad rebuild stderr", {
        line: line.slice(0, 512),
      });
      tail.push(line.slice(0, 256));
      if (tail.length > STDERR_TAIL_LINES) tail.shift();
      if (ENROLL_LINE.test(line) && refusals.length < ENROLL_REFUSAL_LINES) {
        refusals.push(line.slice(0, ENROLL_REFUSAL_CHARS));
      }
    };
    proc.stderr?.setEncoding("utf8");
    proc.stderr?.on("data", (chunk: string) => {
      partial += chunk;
      let end = partial.indexOf("\n");
      while (end !== -1) {
        keep(partial.slice(0, end).trimEnd());
        partial = partial.slice(end + 1);
        end = partial.indexOf("\n");
      }
      if (partial.length > 4_096) partial = partial.slice(-2_048);
    });
    return new Promise((resolve) => {
      let done = false;
      const storageTimer = this.watchStorage(() => {
        if (done || this.stopped) return;
        interrupted = "History storage became unavailable during rebuild";
        failed(interrupted);
        // Keep this launch pending until the process actually exits.
        void this.putDownChild(proc).catch(() => failed("rosettad rebuild did not exit"));
      });
      const finish = (rebuilt: boolean, detail: string): void => {
        if (done) return;
        done = true;
        if (storageTimer) clearInterval(storageTimer);
        if (this.rebuildProc === proc) this.rebuildProc = null;
        if (rebuilt) {
          this.logger.info("fieldd.rosettad.rebuild_done", "The index's projection was rebuilt", {
            found: mismatch.found,
            expected: mismatch.expected,
          });
        } else {
          this.logger.warn("fieldd.rosettad.rebuild_failed", "The index could not be rebuilt", {
            detail,
          });
          failed(detail, refusals);
        }
        resolve(rebuilt);
      };
      proc.on("error", (error: NodeJS.ErrnoException) => {
        if (proc.pid !== undefined) {
          // A failed signal also emits error. Only close can retire this writer.
          interrupted ??= "rosettad rebuild reported a process error";
          failed(interrupted);
          return;
        }
        finish(
          false,
          `the index could not be rebuilt: rosettad could not be spawned (${error.code ?? error.message}): ${this.opts.bin}`,
        );
      });
      // `close`, not `exit`: the reason is the stream's last line, which the
      // exit event can overtake
      proc.on("close", (code, signal) => {
        keep(partial.trim());
        partial = "";
        if (interrupted) {
          finish(false, interrupted);
          return;
        }
        if (code === 0 && capacity && !capacity.confirmed()) {
          finish(false, "rosettad rebuilt without a managed capacity handshake");
          return;
        }
        if (code === 0) {
          finish(true, "");
          return;
        }
        const words = tail.at(-1) ?? `rosettad rebuild exited (${signal ?? code})`;
        finish(false, `the index could not be rebuilt (the old one is untouched) — ${words}`);
      });
    });
  }

  /** Escalate the rebuild stop, refusing maintenance if exit is unconfirmed. */
  private putDownChild(proc: ChildProcess): Promise<void> {
    if (proc.exitCode !== null || proc.signalCode !== null) return Promise.resolve();
    return new Promise((resolve, reject) => {
      let timer: NodeJS.Timeout | null = null;
      const gone = (): void => {
        if (timer !== null) clearTimeout(timer);
        resolve();
      };
      proc.once("exit", gone);
      const send = (name: NodeJS.Signals): void => {
        try {
          proc.kill(name);
        } catch {
          // already gone: the exit event answers
        }
      };
      timer = setTimeout(() => {
        send("SIGKILL");
        timer = setTimeout(() => {
          proc.off("exit", gone);
          reject(new Error("rosettad rebuild did not exit before shutdown"));
        }, this.t.KILL_WAIT_MS);
        timer.unref?.();
      }, this.t.SHUTDOWN_TIMEOUT_MS);
      timer.unref?.();
      send("SIGINT");
    });
  }

  private signal(generation: Generation, name: NodeJS.Signals): void {
    try {
      generation.proc.kill(name);
    } catch (error) {
      // A failed signal is not evidence that the process exited. Keep owning
      // this generation until the OS reports its exit; never overlap children.
      this.publish({ phase: "failed", detail: `could not stop rosettad: ${String(error)}` });
    }
  }

  private terminate(generation: Generation): Promise<void> {
    if (generation.exited || generation.terminating) return generation.terminationWait;
    generation.terminating = true;
    if (generation.startupTimer) clearTimeout(generation.startupTimer);
    if (generation.stableTimer) clearTimeout(generation.stableTimer);
    if (generation.storageTimer) clearInterval(generation.storageTimer);
    generation.killTimer = setTimeout(() => {
      if (generation.exited) return;
      this.signal(generation, "SIGKILL");
      generation.killTimer = setTimeout(() => {
        if (generation.exited) return;
        // A signal can fail or be delayed by blocked storage I/O. Keep
        // current, the real exit listeners and the vault fence intact.
        const detail = "rosettad did not exit after SIGKILL";
        this.logger.warn("fieldd.rosettad.unkillable", detail, {
          pid: generation.proc.pid ?? null,
        });
        generation.onExit = "settle";
        this.publish({ phase: "failed", origin: null, announce: null, detail });
        generation.settle(null);
        generation.endWait();
      }, this.t.KILL_WAIT_MS);
      generation.killTimer.unref?.();
    }, this.t.SHUTDOWN_TIMEOUT_MS);
    generation.killTimer.unref?.();
    // Windows terminates on SIGINT. A managed drain command or legacy EOF lets the
    // daemon finish its commit and remove its own announcement. The same
    // deadline above still bounds an old or unresponsive child.
    if (this.stopOnEof && generation.proc.stdin) {
      if (this.opts.reserveHistory) generation.proc.stdin.write("stop\n");
      else generation.proc.stdin.end();
    } else {
      this.signal(generation, "SIGINT");
    }
    return generation.terminationWait;
  }

  private launch(): Promise<string | null> {
    if (this.stopped) return Promise.resolve(null);
    if (this.current !== null)
      return this.current.terminating ? Promise.resolve(null) : this.current.ready;
    if (this.launching === null) {
      this.launching = this.spawnGeneration().finally(() => {
        this.launching = null;
      });
    }
    return this.launching.then((generation) => generation?.ready ?? Promise.resolve(null));
  }

  // --- the orphan pass -------------------------------------------------------

  /** Identity, not access: a previous fieldd's rosettad was started with a
   * bearer this fieldd never held, and answers 401 — which still carries the
   * protocol header (AUTH.md §6: "so a client can tell 'wrong daemon' from
   * 'wrong credential'"), so the probe reads the header off any answer. */
  private async probeRosettad(origin: string): Promise<boolean> {
    try {
      const response = await fetch(`${origin}/api/status`, {
        signal: AbortSignal.timeout(this.t.ORPHAN_PROBE_TIMEOUT_MS),
        redirect: "manual",
      });
      await response.body?.cancel();
      return response.headers.has("x-rosetta-protocol-version");
    } catch {
      return false;
    }
  }

  private async putDown(pid: number): Promise<boolean> {
    const send = (name: NodeJS.Signals): void => {
      try {
        process.kill(pid, name);
      } catch {
        // already gone — waitGone answers below
      }
    };
    send("SIGINT");
    if (await waitGone(pid, this.t.SHUTDOWN_TIMEOUT_MS)) return true;
    send("SIGKILL");
    return waitGone(pid, this.t.KILL_WAIT_MS);
  }

  /** Read fieldd's private announce directory and put down any rosettad a
   * previous fieldd left behind over this projection (header: it holds the
   * exclusive projection lock). Stale files are removed; a live pid that does
   * not answer as rosettad is left alone. */
  private async reapOrphans(): Promise<void> {
    let names: string[];
    try {
      names = readdirSync(this.opts.announceDir);
    } catch {
      return; // no directory yet — nothing was ever announced here
    }
    for (const name of names) {
      if (name.startsWith(".") || !name.endsWith(".json")) continue;
      const file = join(this.opts.announceDir, name);
      const announced = readAnnouncement(file);
      if (announced.kind === "unreadable") {
        // rosetta publishes by atomic rename, so a half-written file is
        // impossible; an unreadable one was never an announcement
        rmSync(file, { force: true });
        this.logger.info("fieldd.rosettad.announce_discarded", "Removed an unreadable file", {
          file,
        });
        continue;
      }
      if (announced.kind === "foreign-schema") {
        this.logger.warn(
          "fieldd.rosettad.announce_unknown_schema",
          "An announce file of another schema is in the private directory — left alone",
          { file, schema: announced.schema },
        );
        continue;
      }
      if (announced.db !== null && announced.db !== this.opts.dbPath) {
        this.logger.warn(
          "fieldd.rosettad.announce_other_projection",
          "An announce file for another projection is in the private directory — left alone",
          { file, db: announced.db },
        );
        continue;
      }
      if (!processAlive(announced.pid)) {
        rmSync(file, { force: true });
        this.logger.info(
          "fieldd.rosettad.announce_stale",
          "Removed a stale announce file (its pid is gone)",
          { file, pid: announced.pid },
        );
        continue;
      }
      const origin = loopbackOrigin(announced.origin);
      const answers = origin !== null && (await this.probeRosettad(origin));
      if (!answers) {
        this.logger.warn(
          "fieldd.rosettad.orphan_unproven",
          "A live pid in the private announce directory does not answer as rosettad — left alone (pid reuse?)",
          { file, pid: announced.pid, origin: announced.origin },
        );
        continue;
      }
      this.logger.warn(
        "fieldd.rosettad.orphan_reaped",
        "Putting down a rosettad a previous fieldd left behind over this projection",
        { pid: announced.pid },
      );
      const gone = await this.putDown(announced.pid);
      if (!gone) {
        this.logger.warn(
          "fieldd.rosettad.orphan_survived",
          "The orphan rosettad did not exit — the new generation will report the projection lock",
          { pid: announced.pid },
        );
        continue;
      }
      rmSync(file, { force: true }); // its own Drop guard usually beat us to it
    }
  }

  // --- a generation ------------------------------------------------------------

  private async spawnGeneration(): Promise<Generation | null> {
    try {
      this.verifyStorage();
    } catch {
      this.publish({ phase: "failed", origin: null, detail: "History storage is unavailable" });
      return null;
    }
    await this.reapOrphans();
    if (this.stopped) return null;
    this.publish({
      phase: this.generations === 0 ? "starting" : "restarting",
      origin: null,
      announce: null,
      enrollRefusals: NO_REFUSALS,
    });
    const args = [
      "serve",
      "--db",
      this.opts.dbPath,
      ...(this.opts.scratchRoot !== undefined
        ? ["--scratch-root", this.opts.scratchRoot, "--capacity-stdio-v1"]
        : []),
      "--addr",
      "127.0.0.1:0",
      "--json",
      "--announce",
      "--announce-dir",
      this.opts.announceDir,
      ...(this.opts.home !== undefined ? ["--home", this.opts.home] : []),
      ...(this.opts.enrollFile !== undefined ? ["--enroll", this.opts.enrollFile] : []),
      // AR-8b (RO-1, RO-10) — every route behind this generation's bearer, a
      // grant opening one session's history, and the renderer's origins
      "--token-file",
      this.opts.tokenFile,
      "--grant-key-file",
      this.opts.grantKeyFile,
      ...this.allowOrigins.flatMap((origin) => ["--allow-origin", origin]),
      ...(this.opts.exportRoot !== undefined ? ["--export-root", this.opts.exportRoot] : []),
    ];
    // a fresh bearer and key per start: a restart revokes every grant the
    // previous generation honoured, and both rotate together (AUTH.md §5.5)
    const token = mintBearer();
    const key = randomBytes(GRANT_KEY_BYTES);
    let proc: ChildProcess;
    try {
      if (this.opts.scratchRoot === undefined)
        mkdirSync(dirname(this.opts.dbPath), { recursive: true });
      mkdirSync(this.opts.announceDir, { recursive: true });
      writeSecretFile(this.opts.tokenFile, token);
      writeSecretFile(this.opts.grantKeyFile, key);
    } catch (error) {
      this.removeCredentialFiles();
      this.publish({
        phase: "failed",
        detail: `rosettad's credential files could not be written: ${String(error)}`,
      });
      return null;
    }
    try {
      this.verifyStorage();
      this.opts.beforeWriter?.();
      proc = this.spawnProcess(this.opts.bin, args, {
        env: this.stopOnEof
          ? { ...this.temporaryEnvironment(), ROSETTAD_STOP_ON_STDIN_EOF: "1" }
          : this.temporaryEnvironment(),
        stdio: [this.stopOnEof || this.opts.reserveHistory ? "pipe" : "ignore", "pipe", "pipe"],
        // WIN-3 — a background daemon never flashes a console window.
        windowsHide: true,
      });
    } catch (error) {
      this.removeCredentialFiles();
      this.publish({ phase: "failed", detail: `rosettad could not be spawned: ${String(error)}` });
      return null;
    }
    // The child can exit before teardown. Its exit event remains authoritative.
    proc.stdin?.on("error", () => undefined);
    this.generations += 1;
    let settle!: (origin: string | null) => void;
    let endWait!: () => void;
    const generation: Generation = {
      proc,
      exited: false,
      settled: false,
      terminating: false,
      onExit: "retry",
      failure: null,
      greeting: "",
      stderrLine: "",
      stderrTail: [],
      enrollRefusals: [],
      credentials: { authorization: `Bearer ${token}`, token, grantKey: new Uint8Array(key) },
      wrongBinary: null,
      schemaMismatch: null,
      wasReady: false,
      startupTimer: null,
      stableTimer: null,
      storageTimer: null,
      killTimer: null,
      drainTimer: null,
      ready: new Promise<string | null>((resolve) => {
        settle = resolve;
      }),
      terminationWait: new Promise<void>((resolve) => {
        endWait = resolve;
      }),
      endWait,
      settle: () => undefined,
    };
    generation.settle = (origin) => {
      if (generation.settled) return;
      generation.settled = true;
      settle(origin);
    };
    this.current = generation;
    this.publish({ pid: proc.pid ?? null });

    const fail = (detail: string, terminal = false): void => {
      if (this.current !== generation || generation.exited || generation.terminating) return;
      generation.failure = detail;
      if (terminal) generation.onExit = "settle";
      this.publish({
        phase: terminal ? "failed" : "restarting",
        origin: null,
        announce: null,
        detail,
        ...(generation.enrollRefusals.length > 0
          ? { enrollRefusals: [...generation.enrollRefusals] }
          : {}),
      });
      generation.settle(null);
      void this.terminate(generation);
    };
    /** AR-8b — a stderr line saying the binary does not know RO-1's flags.
     * Before the exit it fails the generation on sight; after it (the exit
     * event can overtake the pipe's last data) it takes back the retry the
     * exit scheduled — either way the answer is the honest terminal one. */
    const noteWrongBinary = (line: string): void => {
      const unknown = UNKNOWN_REQUIRED_FLAG.exec(line);
      if (unknown === null || generation.wrongBinary !== null) return;
      generation.wrongBinary = `rosettad does not know ${unknown[1]} — the wrong binary for this fieldd. Rebuild the sibling (pnpm siblings:build)`;
      if (!generation.exited) {
        fail(generation.wrongBinary, true);
        return;
      }
      if (this.current === null && !this.stopped) {
        this.clearRetry();
        this.publish({
          phase: "failed",
          origin: null,
          pid: null,
          announce: null,
          detail: generation.wrongBinary,
        });
      }
    };
    /** DEBTS — a stderr line in rosetta's own mismatch words, before ready.
     * Before the exit it only marks the generation (the exit decides); after
     * it (the line trailed the exit) it takes back the retry the exit
     * scheduled and runs the upgrade instead. */
    const noteSchemaMismatch = (line: string): void => {
      if (generation.schemaMismatch !== null || generation.wasReady) return;
      const mismatch = schemaMismatchIn(line);
      if (mismatch === null) return;
      generation.schemaMismatch = mismatch;
      if (
        generation.exited &&
        generation.onExit === "retry" &&
        this.current === null &&
        !this.stopped &&
        this.takeBackRetry(generation)
      ) {
        this.upgrade(mismatch);
      }
    };
    const exited = (exitDetail: string): void => {
      if (generation.exited) return;
      generation.exited = true;
      if (generation.startupTimer) clearTimeout(generation.startupTimer);
      if (generation.stableTimer) clearTimeout(generation.stableTimer);
      if (generation.storageTimer) clearInterval(generation.storageTimer);
      if (generation.killTimer) clearTimeout(generation.killTimer);
      if (generation.drainTimer) clearTimeout(generation.drainTimer);
      const last = generation.stderrLine.trim();
      if (last.length > 0) {
        generation.stderrTail.push(last.slice(0, 256));
        noteWrongBinary(last);
        noteSchemaMismatch(last);
      }
      generation.settle(null);
      generation.endWait();
      if (this.current !== generation) return;
      this.current = null;
      // AR-8b — a generation that is over needs no files; its successor
      // writes its own (and a requested restart's successor already may have:
      // `current` is only ever this generation's here)
      this.removeCredentialFiles();
      if (this.stopped) return;
      if (generation.wrongBinary !== null && generation.onExit === "retry") {
        // AR-8b — the binary does not know RO-1's flags: TERMINAL, like a
        // protocol mismatch, however the exit raced the line that said so
        generation.onExit = "settle";
        this.publish({
          phase: "failed",
          origin: null,
          pid: null,
          announce: null,
          detail: generation.wrongBinary,
        });
        return;
      }
      if (generation.onExit === "settle") {
        // ended on purpose (a restart request or a terminal failure): the
        // reason is already published; only the child facts change
        this.publish({ origin: null, pid: null, announce: null });
        return;
      }
      if (generation.schemaMismatch !== null && !generation.wasReady) {
        // DEBTS — the projection is another schema's: an upgrade owed, never
        // a crash, so nothing is charged to the intensity window
        this.upgrade(generation.schemaMismatch);
        return;
      }
      // the daemon's own death, or a missed startup budget: carry its last
      // words — the projection lock, a panic — so the detail names the cause
      const tail =
        generation.stderrTail.length > 0 ? ` — ${generation.stderrTail.join(" | ")}` : "";
      this.publish({
        phase: "restarting",
        origin: null,
        pid: null,
        announce: null,
        detail: `${generation.failure ?? exitDetail}${tail}`,
        ...(generation.enrollRefusals.length > 0
          ? { enrollRefusals: [...generation.enrollRefusals] }
          : {}),
      });
      this.scheduleRetry(generation);
    };

    const capacity = this.opts.reserveHistory
      ? new HistoryCapacity(
          proc,
          () => {
            if (this.current !== generation || generation.exited)
              throw new Error("Expired History generation");
            this.verifyStorage();
          },
          this.opts.reserveHistory,
          (detail) => fail(detail, true),
        )
      : null;
    proc.stdout?.setEncoding("utf8");
    proc.stdout?.on("data", (chunk: string) => {
      if (this.current === generation) capacity?.accept(chunk);
      if (this.current !== generation || generation.settled || generation.terminating) {
        // after the ready line stdout is the daemon's own evidence, not protocol
        for (const line of chunk.split("\n")) {
          if (line.length > 0) {
            this.logger.debug("fieldd.rosettad.stdout", "rosettad stdout", {
              line: line.slice(0, 512),
            });
          }
        }
        return;
      }
      generation.greeting += chunk;
      let end = generation.greeting.indexOf("\n");
      while (end !== -1) {
        const line = generation.greeting.slice(0, end);
        generation.greeting = generation.greeting.slice(end + 1);
        end = generation.greeting.indexOf("\n");
        let event: unknown;
        try {
          event = JSON.parse(line);
        } catch {
          event = null;
        }
        const ready =
          typeof event === "object" && event !== null
            ? (event as {
                event?: unknown;
                origin?: unknown;
                protocol_version?: unknown;
                capture_scratch?: unknown;
                vault_capacity?: unknown;
                sqlite_version?: unknown;
                sqlite_source_id?: unknown;
                announce?: unknown;
                auth?: unknown;
              })
            : null;
        if (ready === null || ready.event !== "ready") {
          // whatever the daemon says before its ready line is evidence too —
          // the thing that explains a startup that never becomes ready
          if (line.trim().length > 0) {
            this.logger.info("fieldd.rosettad.stdout", "rosettad stdout before ready", {
              line: line.slice(0, 512),
            });
          }
          continue;
        }
        if (ready.protocol_version !== this.opts.expectedProtocolVersion) {
          fail(
            `rosettad speaks protocol ${String(ready.protocol_version)} but this fieldd expects ${this.opts.expectedProtocolVersion} — rebuild the sibling (pnpm siblings:build)`,
            true,
          );
          return;
        }
        if (capacity && (!capacity.confirmed() || ready.vault_capacity !== 1)) {
          fail("rosettad did not confirm managed History capacity (vault_capacity: 1)", true);
          return;
        }
        // Compare against the exact source pairing qualified for managed
        // History. Legacy/unmanaged workers do not negotiate this contract.
        if (
          capacity &&
          (ready.sqlite_version !== "3.54.1" ||
            ready.sqlite_source_id !==
              "2026-10-16 14:45:20 555e07ef33f69a0957d24d8e555b702464a131d6f1607f4c3c1e4551e8e6ca76")
        ) {
          fail("rosettad did not report the expected managed SQLite build", true);
          return;
        }
        if (this.opts.scratchRoot !== undefined && ready.capture_scratch !== 1) {
          fail("rosettad did not confirm managed capture scratch (capture_scratch: 1)", true);
          return;
        }
        // A detach between spawn and readiness must never publish a usable
        // origin or grant for a stale generation.
        try {
          this.verifyStorage();
        } catch {
          fail("History storage became unavailable during startup", true);
          return;
        }
        const origin = loopbackOrigin(ready.origin);
        if (origin === null) {
          fail("rosettad reported a non-loopback origin", true);
          return;
        }
        // AR-8b — the generation must enforce what it was told to. A ready
        // line without `auth: {bearer: true, grants: true}` is a daemon that
        // ignored the flags: the wrong binary, refused like a protocol skew
        const auth = readyAuth(ready.auth);
        if (auth === null || !auth.bearer || !auth.grants) {
          fail(
            "rosettad is serving without access control (its ready line names no bearer or no grants) — the wrong binary for this fieldd; rebuild the sibling (pnpm siblings:build)",
            true,
          );
          return;
        }
        if (generation.startupTimer) clearTimeout(generation.startupTimer);
        generation.wasReady = true;
        // DEBTS — a projection that opens: the next mismatch may be rebuilt
        this.rebuilt = false;
        // read once before it bound (AUTH.md §4): the files have done their job
        this.removeCredentialFiles();
        // with the origin, in the same publish: a transition's listener that
        // dials at once holds this generation's pair
        this.live = generation.credentials;
        this.publish({
          phase: "ready",
          origin,
          detail: null,
          announce: typeof ready.announce === "string" ? ready.announce : null,
          protocolVersion: this.opts.expectedProtocolVersion,
          enrollRefusals: NO_REFUSALS,
          auth,
        });
        generation.settle(origin);
        generation.stableTimer = setTimeout(() => {
          if (this.current === generation) {
            this.attempts = 0;
            this.restartStamps = [];
          }
        }, this.t.STABLE_AFTER_MS);
        generation.stableTimer.unref?.();
        return;
      }
      if (generation.greeting.length > this.t.GREETING_LIMIT_BYTES) {
        fail("rosettad's readiness message exceeded its limit", true);
      }
    });
    proc.stderr?.setEncoding("utf8");
    proc.stderr?.on("data", (chunk: string) => {
      generation.stderrLine += chunk;
      let end = generation.stderrLine.indexOf("\n");
      while (end !== -1) {
        const line = generation.stderrLine.slice(0, end).trimEnd();
        generation.stderrLine = generation.stderrLine.slice(end + 1);
        end = generation.stderrLine.indexOf("\n");
        if (line.length === 0) continue;
        this.logger.info("fieldd.rosettad.stderr", "rosettad stderr", { line: line.slice(0, 512) });
        generation.stderrTail.push(line.slice(0, 256));
        if (generation.stderrTail.length > STDERR_TAIL_LINES) generation.stderrTail.shift();
        noteWrongBinary(line);
        noteSchemaMismatch(line);
        // AC-D8 — a refusal names a root, and a real root is longer than the
        // tail's line budget: keep the daemon's `--enroll` lines whole
        if (ENROLL_LINE.test(line)) {
          generation.enrollRefusals.push(line.slice(0, ENROLL_REFUSAL_CHARS));
          if (generation.enrollRefusals.length > ENROLL_REFUSAL_LINES)
            generation.enrollRefusals.shift();
        }
      }
      // an unterminated line keeps only its tail — never a growing buffer
      if (generation.stderrLine.length > 4_096) {
        generation.stderrLine = generation.stderrLine.slice(-2_048);
      }
    });
    // Item 65 (2026-10-26) — the exit is composed when stderr has ENDED, never at 'exit' itself: Node fires 'exit'
    // before the child's stdio drains, so a refusal, the wrong binary's own words or rosetta's schema mismatch could
    // land after the detail was written and after the retry was scheduled (a wrong binary was retried as a crash
    // when its line trailed the exit). 'close' is the process gone AND its streams closed. A pipe something else
    // still holds (a grandchild) is waited for STDERR_DRAIN_MS at most, and that detail says so; any line after
    // it still reaches the readers' after-exit branches above.
    proc.on("exit", (code, sig) => {
      const how = `rosettad exited (${sig ?? code})`;
      generation.drainTimer = setTimeout(
        () => exited(`${how}; its stderr still open after ${this.t.STDERR_DRAIN_MS} ms`),
        this.t.STDERR_DRAIN_MS,
      );
      generation.drainTimer.unref?.();
    });
    proc.on("close", (code, sig) => exited(`rosettad exited (${sig ?? code})`));
    proc.on("error", (error: NodeJS.ErrnoException) => {
      if (proc.pid === undefined) {
        // Failed spawns have no process and emit no exit event. A missing or
        // unexecutable binary is terminal: retrying cannot make it appear.
        if (error.code === "ENOENT" || error.code === "EACCES") {
          generation.onExit = "settle";
          generation.failure = `rosettad could not be spawned (${error.code}): ${this.opts.bin}`;
          this.publish({ phase: "failed", detail: generation.failure });
        }
        exited(error.message);
      } else {
        this.publish({ phase: "failed", detail: error.message });
      }
    });
    // A cold open can run migrations before readiness. Fence those writes
    // as well as a ready daemon's background ingestion.
    generation.storageTimer = this.watchStorage(() =>
      fail("History storage became unavailable", true),
    );
    generation.startupTimer = setTimeout(
      () => fail("rosettad did not become ready in time"),
      this.t.STARTUP_TIMEOUT_MS,
    );
    generation.startupTimer.unref?.();
    return generation;
  }
}
