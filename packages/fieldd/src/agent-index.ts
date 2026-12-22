import { readFileSync, realpathSync, statSync } from "node:fs";
import { lstat, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join } from "node:path";
import {
  AGENT_CATALOG,
  type AgentCatalogEntry,
  type AgentCatalogReaders,
  createAgentCatalogReaders,
  DeleteStoreResponse,
  INDEX_ENROLLMENT_FORMAT_2,
  INDEX_RECENT_DEFAULT_LIMIT,
  INDEX_SESSION_SOURCES_MAX,
  INDEX_SETS,
  IndexActivityResponse,
  type IndexActivityResult,
  type IndexAdmissionCourse,
  IndexAdmissionCourse as IndexAdmissionCourseSchema,
  IndexArtifactPageResponse,
  type IndexClearResult,
  IndexContributionResponse,
  IndexDayUsageResponse,
  type IndexDiscoveriesResult,
  type IndexDiscovery,
  type IndexEnrollmentRecord,
  type IndexEnrollmentSummary,
  IndexHeatmapResponse,
  type IndexMemory,
  type IndexMutationResult,
  type IndexPhase,
  IndexPhase as IndexPhaseSchema,
  IndexPriceBook,
  type IndexProjectBackfill,
  type IndexProjectDayResult,
  type IndexProjectResult,
  type IndexProjectRow,
  IndexProjectsResponse,
  type IndexRecentParams,
  type IndexRecentResult,
  IndexRollCallCounts,
  type IndexRuntimeStatus,
  type IndexSearchBuildProgress,
  IndexSearchBuildStage,
  type IndexSearchCapabilities,
  type IndexSearchHealth,
  type IndexSearchHit,
  type IndexSearchParams,
  type IndexSearchReadiness,
  IndexSearchReadiness as IndexSearchReadinessSchema,
  IndexSearchResponse,
  type IndexSearchResult,
  type IndexSearchState,
  type IndexSession,
  IndexSessionContextResponse,
  IndexSessionResponse,
  type IndexSessionResult,
  type IndexSessionRow,
  IndexSessionSourcesResponse,
  IndexSessionsResponse,
  type IndexSessionsResult,
  IndexSpendResponse,
  type IndexStatus,
  type IndexStorage,
  IndexTimelinePageResponse,
  type IndexTimelineResult,
  IndexUsageResponse,
  ReloadResponse,
  type ReloadSelectedRow,
  STORE_SESSIONS_PAGE_MAX,
  type StoreSessionRow,
  StoreSessionsResponse,
  StoresResponse,
} from "@vibefield/contracts";
import { createNoopLogger, type Logger } from "@vibefield/logging";
import type {
  DaemonStatus,
  DiscoveriesResponse,
  RuntimeBackfill,
  RuntimeIngestStatus,
  RuntimeRow,
  RuntimesResponse,
  StatusResponse,
} from "@vibefield/rosetta-protocol";
import type { ReloadOutcome, StoreClientPort } from "./history-ports";
import { type IndexFiles, removeCleared } from "./index-clear";
import type { IndexRecord, PublishResult } from "./index-record";
import { folderKey, SetsRefusal } from "./index-sets";
import { projectTimelineRow } from "./index-timeline";
import { RpcCallError } from "./native-link";
import {
  ROSETTAD_UNCONFIGURED,
  type RosettadState,
  type RosettadSupervisor,
} from "./rosettad-supervisor";

// The agent index through fieldd (AR-1; thinking-ar-data-topology.md
// AR-D17/D18/D19): the enrollment RECORD this user's consent lives in, and the
// SERVICE behind the `index.*` doors.
//
// The record (`users/<fuid>/index/enrollment.json`, LAYOUT.INDEX_ENROLLMENT_FILE)
// is VibeField's truth for "what this user consented to" and "which persona
// maps to which runtime" — and, byte for byte, rosettad's `--enroll` input.
// fieldd publishes it BEFORE every spawn and restarts the daemon when it
// changes (RO-2's start-time scoping: live mutation and rediscover are
// rosetta's open decisions; `RosettadSupervisor.requestRestart` is ours and
// cheap). rosetta's own `enabled` flags are the cache the daemon derives from
// the file on every start (RO-2c: the file is authoritative).
//
// What the record must never contain: anything the daemon refuses at start
// (a refusal is a non-zero exit before the daemon binds, and the supervisor
// would retry it into a permanent "failed"). So the store validates every
// managed root the way rosetta does — absolute, an existing directory, not a
// duplicate — and a root that has gone missing is retired at publish time
// with a logged reason rather than handed to the daemon.
//
// What the doors must never carry: the daemon's loopback origin (EL7 —
// rosettad is unauthenticated; the origin is the secret and stays in
// RosettadState) and an enrolled root's path (a persona is named by its
// profile id; where fieldd keeps its root is fieldd's business).
// *Corrected 2026-10-03 (AR-8b): rosettad authenticates now — every route
// wants the bearer the supervisor mints per start, which every read below
// carries and no door ever answers. The doors still carry no origin; the one
// answer that names it is `index.openTicket`'s, for a window on this desktop,
// beside a per-session grant (index-serve.ts).*
// *HR-V2 (vfs-3b, 2026-11-28): the record is a record of STORES now (format 2, S15.5), its model and publish in
// `index-record.ts` (the EnrollmentStore left this file). A change is published and then RELOADED into the running
// daemon (`POST /api/enrollment/reload`, S15.6), with no restart; a 409 restarts it, a 400 rolls the file back to the
// last record the daemon took. Consent is additive (`enroll` brings kinds in, HR-D8), a profile's retired root keeps
// its source (S16 item 4), and a root that is not there yet is a warning, read `missing` by rosetta, never retired
// for it (PLAN §4 Q11). The four store routes (S2 to S4) are this service's too (`StoreClientPort`, S15.7).*

const DEFAULT_REQUEST_TIMEOUT_MS = 3_000;
/** the roll call's poll while a ready daemon has not published its census
 * yet (rosettad prints `ready` before it walks the roots): first step, then
 * doubling to the ceiling, for as long as the caller said it would wait */
const ROLL_CALL_POLL_MS = 100;
const ROLL_CALL_POLL_MAX_MS = 1_000;

// AR-5e — the find sheet's two questions. The numbers are the reference
// client's (puppeteer `apps/godview/src/main/history-search.ts`), which is the
// client these doors replace for VibeField: one ask per 64 native ids, the
// list's own limit well above a chunk, 300 hits a keystroke, and a hard
// ceiling on the per-hit root lookups a stranger-heavy answer can provoke.
const SESSION_LOOKUP_CHUNK = 64;
const SESSION_LIST_LIMIT = 1_000;
/** the AR-4 single-id lookup's limit, unchanged: one native id, its children */
const SESSION_FACTS_LIMIT = 50;
/** `index.search`'s default when nothing is asked — exported for the door's
 * SP-D13 bound (`tailnet-rows.ts`), which clamps against it. */
export const DEFAULT_SEARCH_LIMIT = 300;
/** A search's attribution walk fetches session rows in flights this wide: a
 * local daemon answers a row in milliseconds, and a flat sequential budget
 * (32 lookups) dropped a fifth of a 40-agent board's matches (AR-5b). */
const ROOT_LOOKUP_CONCURRENCY = 8;
/** One deadline for the whole walk, so a slow daemon clips the answer
 * rather than turning one keystroke into a minute of round trips. */
const SEARCH_ATTRIBUTION_DEADLINE_MS = 8_000;

/** A daemon path without its query string — the only form a log line or an
 * error sentence may carry: `/api/search?q=…` holds the reader's own words
 * (EL7: fieldd's log segments are readable by every same-uid agent). */
function routeOf(path: string): string {
  const at = path.indexOf("?");
  return at === -1 ? path : path.slice(0, at);
}
/** rosetta 18 added `sessions=` (the scope) and `prefix=` (fragment widening) */
const SESSION_SCOPE_PROTOCOL = 18;

// QL — `index.recent`'s two join tables (`/api/projects`, `/api/runtimes`)
// change only when the index meets a new repo or a runtime is enrolled, so a
// launcher opening in pane after pane reads them from a short cache; a MISS (a
// folder no cached project holds, a row whose runtime is not cached) re-reads
// once, but never more often than the floor below.
const RECENT_TABLE_TTL_MS = 30_000;
const RECENT_TABLE_MISS_FLOOR_MS = 2_000;
/** rosetta's own ceiling on a list (`MAX_LIMIT`): a folder outside every
 * project is answered by filtering the newest this many sessions by cwd */
const RECENT_SCAN_LIMIT = 1_000;

// Whether an agent still holds a session, asked by a list (2026-12-19). rosettad
// keeps one look at an agent's folder for a minute (`ROSTER_TTL`, rosetta
// 0.1.16) and answers an ask that is not fresh from it, and a look that walked
// the folder whole says "not there" of every session it does not name. So a
// session begun or written since that look is answered `false` to a list until
// the look is a minute old: a wrong "no" on the newest rows, the ones a person
// most often resumes. A list therefore believes `false` only of a session that
// has been quiet for longer than any look rosettad keeps, with room: two
// minutes. For a newer session a list's `false` is "cannot say". The ask before
// a resume is fresh, exact, and needs no margin.
/** how long rosettad answers a list from one look at an agent's folder */
const SESSION_SOURCES_KEPT_LOOK_MS = 60_000;
/** how long a session must have been quiet before a list believes it is gone */
const LIST_GONE_AFTER_QUIET_MS = 2 * SESSION_SOURCES_KEPT_LOOK_MS;
const NO_AGENTS: ReadonlySet<string> = new Set();
/** How long a list waits for one look at a root (2026-12-19): longer than a look at a folder on a disk that is here
 * takes, short beside the index's own bound on its answer. A root on a network share that dropped can hold `stat` for
 * minutes; past this its look counts as "cannot say" for its agent. */
const ROOT_LOOK_MS = 500;

/** The times a list's row gives for its session, whichever it carries. */
interface SessionTimes {
  readonly updatedAt?: number | undefined;
  readonly startedAt?: number | undefined;
  readonly activity?: { readonly firstAt: number; readonly lastAt: number } | null | undefined;
}

/** Whether every time `row` gives for its session (its source's last change, its start, its conversation's first
 * and last messages) is before `before`. A row that gives none is not known to be quiet; a time ahead of the clock
 * (a skewed one) is not before it either. */
function quietBefore(row: SessionTimes, before: number): boolean {
  const times = [row.updatedAt, row.startedAt, row.activity?.firstAt, row.activity?.lastAt].filter(
    (time): time is number => typeof time === "number" && Number.isFinite(time),
  );
  return times.length > 0 && times.every((time) => time < before);
}

/** A root to read from an Agent Profile's sign-in (the profile service's spec): its kind, its OBSERVATION root
 * (puppeteer PU-7), absolute, and the set it is filed under. *HR-V2 (vfs-3b, 2026-11-28):* the record keeps one store
 * per Agent Profile set (S15.1), so a spec names its set; one without a set is not enrolled, and is logged. */
export interface EnrollRuntimeSpec {
  kind: string;
  /** the persona's OBSERVATION root (puppeteer PU-7), absolute */
  dataRoot: string;
  /** the Agent Profile set (`AgentProfileSetId`) the root is filed under */
  set?: string | undefined;
  label?: string | undefined;
  profileId?: string | undefined;
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** The same root of the same kind, however it is spelled (a trailing separator, `.` segments): the record keeps a
 * root's FIRST spelling (index-record.ts), and the daemon lists it as it was written. */
const sameRoot = (
  a: { kind: string; data_root: string },
  b: { kind: string; data_root: string },
): boolean => a.kind === b.kind && folderKey(a.data_root) === folderKey(b.data_root);

/** S5 item 3 — the store a status row is counted under; absent (a one-store daemon, or a build before 0.1.12) is
 * the one store, keyed "". The row's own type predates the key: it is read as an unknown field. */
function storeOf(row: object): string {
  const store = (row as { store?: unknown }).store;
  return typeof store === "string" ? store : "";
}

/** rosetta's backfill states, least advanced first; a word this build has never heard of counts as least. */
const BACKFILL_ORDER: readonly string[] = [
  "queued",
  "skimming",
  "streaming",
  "preparing",
  "applying",
  "done",
];

/** S5 item 3 (HR-V2, vfs-3b, 2026-11-28) — one runtime's backfill when several stores read it (each store has an
 * engine of its own, so each walks and reads its share): the counters summed, the state the least advanced of them,
 * the first admission course any of them says. One store's row is its own. */
function foldBackfills(rows: readonly RuntimeBackfill[]): RuntimeBackfill | undefined {
  const [first, ...rest] = rows;
  if (first === undefined || rest.length === 0) return first;
  const rank = (state: string): number => BACKFILL_ORDER.indexOf(state);
  const sum = (key: keyof RuntimeBackfill): number =>
    rows.reduce((total, row) => total + Number(row[key] ?? 0), 0);
  const least = rows.reduce((held, row) => (rank(row.state) < rank(held.state) ? row : held));
  const course = rows.find((row) => row.admission_course != null)?.admission_course;
  return {
    ...first,
    state: least.state,
    files_total: sum("files_total"),
    bytes_total: sum("bytes_total"),
    files_skimmed: sum("files_skimmed"),
    bytes_streamed: sum("bytes_streamed"),
    sessions_total: sum("sessions_total"),
    records: sum("records"),
    ...(course !== undefined ? { admission_course: course } : {}),
  };
}

/** The same for a runtime's live counters: the events and rows summed, the latest activity. */
function foldLives(rows: readonly RuntimeIngestStatus[]): RuntimeIngestStatus | undefined {
  const [first, ...rest] = rows;
  if (first === undefined || rest.length === 0) return first;
  const latest = rows.reduce<number | null>(
    (held, row) =>
      row.last_activity_ms === null
        ? held
        : held === null
          ? Number(row.last_activity_ms)
          : Math.max(held, Number(row.last_activity_ms)),
    null,
  );
  return {
    ...first,
    events: rows.reduce((total, row) => total + Number(row.events), 0),
    live_rows: rows.reduce((total, row) => total + Number(row.live_rows), 0),
    last_activity_ms: latest,
  };
}

/** S5 item 3 — rows keyed by (store, runtime id), never by the runtime id alone, then grouped by runtime. */
function byRuntime<T extends { runtime_id: string }>(rows: readonly T[]): Map<string, T[]> {
  const keyed = new Map<string, T>();
  for (const row of rows)
    if (row.runtime_id) keyed.set(`${storeOf(row)}\u0000${row.runtime_id}`, row);
  const grouped = new Map<string, T[]>();
  for (const row of keyed.values()) {
    const held = grouped.get(row.runtime_id);
    if (held === undefined) grouped.set(row.runtime_id, [row]);
    else held.push(row);
  }
  return grouped;
}

export interface IndexServiceOptions {
  /** null = no daemon configured (FIELDD_ROSETTAD_BIN empty); the record still exists */
  supervisor: RosettadSupervisor | null;
  /** HR-V2 (vfs-3b, 2026-11-28) — the enrollment record: its model, its migration and its publish (index-record.ts,
   * S15.5). What this user brought in and which sign-in roots History reads; byte for byte rosettad's `--enroll`. */
  record: IndexRecord;
  /** HR-V2 (vfs-3b) — the kinds the running daemon refused as an unknown agent kind this boot (S15.3 as amended,
   * 2026-11-27). The record's env reads the same set, so the render after a refusal leaves their sources out and keeps
   * every store. Absent: a set of the service's own. */
  refusedKinds?: Set<string>;
  /** HR-D31 — the setup ledger's `history-kept` moment, written BEFORE the publish that first writes format 2 over a
   * format-1 record that had brought nothing in (S15.5 as amended, 2026-11-27). A throw stops that publish: the
   * next boot finds the format-1 file again and owes the same. */
  historyKept?: () => void;
  /** the wire version fieldd speaks (`@vibefield/rosetta-protocol` PROTOCOL_VERSION);
   * every answer is checked against it (the daemon's header) */
  expectedProtocolVersion: number;
  fetchFn?: typeof fetch;
  requestTimeoutMs?: number;
  /** AC-3 test seam: the catalog (default: THE table) — the kind → id column */
  catalog?: readonly AgentCatalogEntry[];
  /** HD-1 — the index directory, where an older build's clear may have left a folder (`removeCleared`). */
  files?: IndexFiles;
  /** the home the daemon's discovery scans (rosettad `--home`), where an agent's own root's `~` stands; absent:
   * this process's own */
  home?: string;
  /** 2026-12-22 — told when a figure comes back with tokens that no price covers (price-book.ts looks for a newer one) */
  unpriced?: () => void;
  /** test seam: one look at a root (default: `stat` and `lstat` of it and its parent) */
  lookAtRoot?: (root: string) => Promise<RootStanding>;
  logger?: Logger;
}

export interface RosettaProjectBackfill {
  readonly projectId: string | null;
  readonly sessionsTotal: number;
  readonly sessionsDone: number;
  readonly bytesTotal: number;
  readonly bytesStreamed: number;
}

/** MA-3a — one ask of rosetta's library (`GET /api/artifacts`, `IndexService.artifacts`), in fieldd's spelling; the
 * reader sends it in rosetta's (`artifact_id`). Absent members are not sent. */
export interface IndexArtifactsRead {
  /** titles, file names and session titles that hold it (rosetta matches case-insensitively; ≤ 512) */
  readonly q?: string | undefined;
  /** rosetta's agent KIND (the catalog maps it; ≤ 256) */
  readonly agent?: string | undefined;
  /** rosetta's project id (≤ 256) */
  readonly project?: string | undefined;
  /** one app's every presentation, newest first (Versions); absent: the newest presentation of each app */
  readonly artifactId?: string | undefined;
  /** the previous page's `next_cursor`, opaque; minted for the same ask */
  readonly cursor?: string | undefined;
  /** the page, 1..100 (rosetta's own bound) */
  readonly limit: number;
}

/** AO-4 — how `index.status` answers one caller. */
export interface IndexStatusOptions {
  /** the first reading's per-project fold, keyed for this desktop's own
   * windows; absent, the answer carries no `projects` */
  readonly projects?: (rows: readonly RosettaProjectBackfill[]) => IndexProjectBackfill[];
  /** IM-1 — carry what the index keeps on this machine and the memory it
   * holds (`storage`, `memory`), for this desktop's own windows; absent or
   * false, the answer carries neither (the pushed feed never does: memory
   * moves with every read) */
  readonly footprint?: boolean;
}

/** AC-D8 — the daemon's refusal of an enrolled root at start under a FORMAT-1 record, as rosettad and the scripted
 * daemon both word it (`enroll.rs`: `--enroll <file>: runtime #N (kind "<k>", data_root "<root>"): unknown agent
 * kind`). The root is printed `{:?}`-quoted, so a backslash escape is admitted and unescaped below. A format-1 file is
 * only on disk until the first format-2 publish (HR-V2, vfs-3b, 2026-11-28). */
const REFUSED_KIND_RE =
  /runtime #\d+ \(kind "(?<kind>[^"]+)", data_root "(?<root>(?:[^"\\]|\\.)*)"\): unknown agent kind/g;

/** HR-V2 (vfs-3b, 2026-11-28; S1, S15.3 as amended) — the same refusal under a record of stores, as rosetta
 * prints it: `--enroll <path>: store "<name>" source #<n> (kind "<kind>", root "<root>"): unknown agent kind`. The
 * kind is read from the line's `<where>`, on a line that ends `unknown agent kind`; the root (JSON-quoted, the kind's
 * `~` form when the source names none) is not needed: every source of that kind is left out. */
const REFUSED_SOURCE_RE =
  /store "(?<store>(?:[^"\\]|\\.)*)" source #\d+ \(kind "(?<kind>(?:[^"\\]|\\.)*)", root "(?:[^"\\]|\\.)*"\): unknown agent kind/g;

/** AC-D8 — the daemon's reason from its refusal line (`… (kind "k", data_root
 * "r"): <reason>`), for the projection: the path stays in the record. A line
 * with no such clause is said generically rather than copied. */
function refusalReason(detail: string): string {
  const at = detail.lastIndexOf("): ");
  return at === -1
    ? "refused by the daemon"
    : detail.slice(at + 3).trim() || "refused by the daemon";
}

/** AC-D8 — Rust's `{:?}` spelling of a string, undone: `\u{HEX}` (a decomposed
 * accent on macOS is one), `\x..`, `\n`/`\r`/`\t`/`\0` and the quoted `\"`,
 * `\'`, `\\`. JSON.parse cannot read `\u{…}`. */
function unescapeRustDebug(quoted: string): string {
  return quoted.replace(
    /\\(u\{([0-9a-fA-F]{1,6})\}|x([0-9a-fA-F]{2})|[\s\S])/g,
    (_m, whole: string, hex6?: string, hex2?: string) => {
      if (hex6 !== undefined) return String.fromCodePoint(Number.parseInt(hex6, 16));
      if (hex2 !== undefined) return String.fromCharCode(Number.parseInt(hex2, 16));
      switch (whole) {
        case "n":
          return "\n";
        case "r":
          return "\r";
        case "t":
          return "\t";
        case "0":
          return "\0";
        default:
          return whole;
      }
    },
  );
}

/** The message of a daemon's error body (`{error: {code, message}}`), when it carries one. */
function errorMessageOf(body: unknown): string | undefined {
  const error = (body as { error?: { message?: unknown } } | null | undefined)?.error;
  return typeof error?.message === "string" ? error.message : undefined;
}

/** AC-3 — the projections' `agent` column: present only when a catalog row maps the kind. */
function agentColumn(agent: string | undefined): { agent?: string } {
  return agent === undefined ? {} : { agent };
}

/** A roll-call row's two counts (rosetta 0.1.16), as `index.discoveries` answers them: a count, `null` where rosetta
 * cannot say, and left out for a daemon before them. Read through the contracts' tolerant mirror, so a value this
 * build cannot read is `null`: never a number, and never zero. */
function rollCallCounts(row: unknown): Pick<IndexDiscovery, "conversations" | "held"> {
  const read = IndexRollCallCounts.safeParse(row);
  if (!read.success) return {};
  const { conversations, held } = read.data;
  return {
    ...(conversations !== undefined ? { conversations } : {}),
    ...(held !== undefined ? { held } : {}),
  };
}

/** The `index.*` doors' service: reads fold the daemon's answers with the
 * record; mutations rewrite the record, publish it, and restart the daemon
 * when something changed. Auditing is the caller's (the daemon wraps the
 * mutations in `audit.required`). */
/** AR-4 — what the index says about one native session (see
 * `IndexService.sessionByNativeId`). Timestamps are rosetta's epoch ms. */
export interface IndexSessionFacts {
  /** rosetta's canonical session id */
  id: string;
  nativeSessionId: string;
  /** Timestamped conversation evidence; null until rosetta has read some —
   * and null when what it read is nonsense (bounds that contradict each
   * other). Epoch ms, always FINITE (the schema refuses a body whose stamps
   * are not), but NOT necessarily in the past: rosetta derives these from the
   * provider's own records, so a skewed clock can date a message in the
   * FUTURE. A caller must not read a future stamp as idle — `now - lastAt`
   * goes NEGATIVE there, younger than any threshold; test `lastAt <= now`
   * explicitly rather than trusting the subtraction's sign. */
  activity: { firstAt: number; lastAt: number } | null;
  /** rosetta's ingest state for the session's source (open vocabulary) */
  streamState: string;
}

/** The `/api/sessions` envelope's OWN keys, read off the schema so the two
 * can never drift apart: everything else at that level is unknown-field news. */
const SESSIONS_BODY_KEYS = Object.keys(IndexSessionsResponse.shape);
/** the same, for `/api/sessions/{id}` (AR-8b) */
const SESSION_BODY_KEYS = Object.keys(IndexSessionResponse.shape);

/** AR-8b — the slice of a contracts reader `aggregate` uses: a parse that
 * answers instead of throwing, and the envelope's own keys. */
interface BodyReader<T> {
  safeParse(value: unknown):
    | { success: true; data: T }
    | {
        success: false;
        error: { issues: ReadonlyArray<{ path: ReadonlyArray<string | number>; message: string }> };
      };
  readonly shape: Record<string, unknown>;
}

/** AR-8b — rosetta's six usage figures in VibeField's spelling. A cost rosetta
 * could not price (absent or null) stays null — never zero. */
/** Item 60 — the contribution rows that fit `budget` once the whole answer is
 * encoded, in their order: the answer's own bytes (counted as if cut, with the
 * widest `omitted`) plus each row's and its comma. The RPC envelope around the
 * answer is not counted: a peer daemon's budget is half PeerLink's reader. */
function rowsWithin(
  answer: IndexProjectResult,
  budget: number,
): IndexProjectResult["contribution"] {
  let bytes = Buffer.byteLength(
    JSON.stringify({
      ...answer,
      contribution: [],
      clipped: true,
      omitted: Number.MAX_SAFE_INTEGER,
    }),
    "utf8",
  );
  let kept = 0;
  for (const row of answer.contribution) {
    const next = bytes + Buffer.byteLength(JSON.stringify(row), "utf8") + 1;
    if (next > budget) break;
    bytes = next;
    kept += 1;
  }
  return kept === answer.contribution.length
    ? answer.contribution
    : answer.contribution.slice(0, kept);
}

function usageFigures(row: {
  tokens: number;
  cost_micro_usd?: number | null | undefined;
  billed_micro_usd?: number | null | undefined;
  unpriced_tokens: number;
  unrecorded_output: number;
  reported_cost_adjustment_micro_usd: number;
}): IndexUsageFiguresProjection {
  return {
    tokens: row.tokens,
    costMicroUsd: row.cost_micro_usd ?? null,
    billedMicroUsd: row.billed_micro_usd ?? null,
    unpricedTokens: row.unpriced_tokens,
    unrecordedOutput: row.unrecorded_output,
    reportedCostAdjustmentMicroUsd: row.reported_cost_adjustment_micro_usd,
  };
}

interface IndexUsageFiguresProjection {
  tokens: number;
  costMicroUsd: number | null;
  billedMicroUsd: number | null;
  unpricedTokens: number;
  unrecordedOutput: number;
  reportedCostAdjustmentMicroUsd: number;
}
/** the same, for `/api/search` (AR-5e) */
const SEARCH_BODY_KEYS = Object.keys(IndexSearchResponse.shape);
/** the same, for `/api/projects` (QL) */
const PROJECTS_BODY_KEYS = Object.keys(IndexProjectsResponse.shape);
const TIMELINE_BODY_KEYS = Object.keys(IndexTimelinePageResponse.shape);
/** the same, for `/api/artifacts` (MA-3a, the library) */
const ARTIFACTS_BODY_KEYS = Object.keys(IndexArtifactPageResponse.shape);
/** the same, for `/api/activity` (TL, protocol 27) */
const ACTIVITY_BODY_KEYS = Object.keys(IndexActivityResponse.shape);
/** TL — `/api/activity`'s own ceiling (rosetta's MAX_LIMIT): a day's sessions
 * on one desktop, newest first; past it the answer says it was cut. */
const ACTIVITY_SESSION_LIMIT = 1_000;

/** QL — one of `index.recent`'s cached join tables, stamped with the daemon
 * generation it was read from and when. */
interface RecentTable<T> {
  pid: number | null;
  at: number;
  value: T;
}

/** QL — what a session's runtime says about it: rosetta's kind (→ the catalog
 * id) and, for an enrolled root, the persona it was filed under. */
interface RecentRuntime {
  kind: string;
  profileId?: string;
  /** the root on this machine: an enrolled root as it is, an agent's own with its `~` read against the home the
   * daemon scans; absent where the daemon named none */
  root?: string;
}

/** What `IndexService.spend` asks. */
export interface SpendAsk {
  readonly sinceMs: number;
  /** absent: the daemon's now */
  readonly untilMs?: number | undefined;
  readonly stepMs?: number | undefined;
  /** rosetta's ids of root sessions */
  readonly sessions?: readonly string[] | undefined;
  /** every figure by kind of token, and the root and its subagents apart */
  readonly parts?: boolean | undefined;
  /** the working time beside each */
  readonly worked?: boolean | undefined;
}

/** Where a root the index reads stands now (2026-12-19). `here`: a folder. `gone`: no folder there, under a parent
 * folder that is there (deleted or renamed, never made, a file in its place), so rosetta's "not there" is the truth.
 * `away`: its parent folder is not there either, which is what a drive that is not connected leaves, or it is a link
 * whose target is not there, or it could not be looked at: "cannot say". */
export type RootStanding = "here" | "gone" | "away";

/** `work`'s answer, or `otherwise` once `ms` have passed without one (or if it fails). */
async function within<T>(work: Promise<T>, ms: number, otherwise: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(otherwise), Math.max(0, ms));
  });
  try {
    return await Promise.race([work.catch(() => otherwise), late]);
  } finally {
    clearTimeout(timer);
  }
}

/** One look at a root: `stat` and `lstat` of it and its parent, no file opened. */
async function lookAtRoot(root: string): Promise<RootStanding> {
  try {
    return (await stat(root)).isDirectory() ? "here" : "gone";
  } catch (error) {
    // a root that cannot be read for another reason than not being there cannot be told
    if ((error as { code?: unknown } | null)?.code !== "ENOENT") return "away";
  }
  // a link that stands while what it names does not: the drive it names may be the one away
  if (
    await lstat(root).then(
      () => true,
      () => false,
    )
  )
    return "away";
  return await stat(dirname(root)).then(
    (parent) => (parent.isDirectory() ? "gone" : "away"),
    () => "away",
  );
}

export class IndexService implements StoreClientPort {
  private readonly logger: Logger;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;
  /** the roll call as a join table, per daemon generation (see kindsByLayoutRoot) */
  private rollCall: { pid: number | null; kinds: ReadonlyMap<string, string> } | null = null;
  /** the tolerant reader's logging half: `<shape>.<key>` said once, ever */
  private readonly seenUnknownFields = new Set<string>();
  /** MA-3a — a library page fieldd cannot read, said at warn once per member path (an entry's index as `*`), then at
   * debug: the apps table reads the library on a timer, so one unreadable entry would otherwise warn every read */
  private readonly artifactsMalformedSaid = new Set<string>();
  /** AC-3 — the catalog's readers (the kind → id column for the projections) */
  private readonly catalog: AgentCatalogReaders;
  /** Each root's look while it has not answered, and since when (2026-12-19). One that has outlasted `ROOT_LOOK_MS`
   * is "away" at once, and no second look is started beside it, so a share that dropped holds at most one look of a
   * root, and a list never waits on it for longer than that. */
  private readonly rootLooks = new Map<string, { look: Promise<RootStanding>; since: number }>();
  private readonly onTransition: ((state: RosettadState) => void) | null;
  /** AC-D8 — a subtraction happened since the daemon last came up: the
   * supervisor's own retry carries it, and if the retry window closes first
   * (`failed` arrives with the same, already-consumed refusal lines) this is
   * what says one restart is still owed */
  private pendingRestart = false;
  /** AC-D8 — a subtraction the record on disk does not carry yet (its write
   * failed inside the daemon's exit handler); retried at the next refusal */
  private publishOwed = false;
  /** QL — `index.recent`'s join tables, per daemon generation (see RECENT_TABLE_TTL_MS) */
  private recentProjects: RecentTable<readonly IndexProjectRow[]> | null = null;
  private recentRuntimes: RecentTable<ReadonlyMap<string, RecentRuntime>> | null = null;
  /** HR-V2 (vfs-3b) — this boot's refused kinds (see the option); a kind joins once, so the daemon is started again
   * for it at most once per boot */
  private readonly refusedKinds: Set<string>;
  /** HR-V2 (vfs-3b, 2026-11-28; S16 item 6 as amended) — the record's bytes when the daemon's current generation was
   * launched (read at its `starting`/`restarting` transition): what that generation took, once it is ready. A write
   * after that moment may or may not have been read, so it is never counted as taken until a reload answers 200. */
  private launchedOn: string | null = null;
  /** S16 item 6 — the `cleared_at` of the last record the daemon TOOK (a reload answered 200, or a start on it came up
   * ready), epoch ms: what `index.status` says as `clearedAt`. Absent until one is taken. */
  private takenClearedAt: number | undefined;
  /** S15.6 — the last record refused, by the render (over a bound, S15.3) or by the daemon (a reload's 400, or a
   * later start's refusal, after which the file holds the last accepted bytes again): logged, readable here, and
   * cleared once a record is taken */
  private refused: { readonly by: "render" | "daemon"; readonly rule: string } | null = null;
  /** S15.6 (HR-V2, vfs-3b, 2026-11-28) — the daemon took a record in this process (a reload's 200, or a generation
   * that came up ready on what it was launched on): from then on the bytes it took are known, and a start that
   * refuses the file rolls back to them rather than taking the lost-record road */
  private tookOne = false;
  /** S17 — the reload's `selected[]` rows go to the spine */
  private readonly selectedListeners = new Set<(rows: readonly ReloadSelectedRow[]) => void>();
  /** the seed of a lost record at a ready, in flight */
  private seeding: Promise<void> | null = null;
  /** the publish and reload in flight, which the next one waits for (`oneFlight`) */
  private flight: Promise<unknown> = Promise.resolve();
  /** S15.5 as amended, 2026-11-28 — this boot already set aside a record the daemon refused at its start (once per boot) */
  private refusedAtStart = false;
  /** S15.6 — the refusal lines on the daemon's state were answered by a rollback; cleared when a new generation
   * launches (its transition carries no refusal), so the `failed` that repeats them is not read as a new refusal */
  private rolledBack = false;

  constructor(private readonly opts: IndexServiceOptions) {
    this.logger = opts.logger ?? createNoopLogger();
    this.fetchFn = opts.fetchFn ?? fetch.bind(globalThis);
    this.timeoutMs = opts.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
    this.catalog = createAgentCatalogReaders(opts.catalog ?? AGENT_CATALOG);
    this.refusedKinds = opts.refusedKinds ?? new Set();
    // AC-D8 — a daemon that refuses the record at start (`unknown agent kind`: the catalog names a kind this daemon's
    // registry lacks, a skew the gate cannot see past a FIELDD_ROSETTAD_BIN override) is not left failing. HR-V2
    // (vfs-3b, 2026-11-28): under a record of stores the refused KIND's sources leave their stores' `sources` (each
    // store stays, I9; what it withholds is kept in its `withheld`, S15.5) and the daemon is started again, once per
    // kind per boot. (a unit seam may stub the supervisor with `health()` alone: no transitions to watch)
    if (opts.supervisor !== null && typeof opts.supervisor.on === "function") {
      this.onTransition = (state) => {
        if (state.phase === "starting" || state.phase === "restarting")
          this.launchedOn = this.opts.record.bytes();
        if (state.phase === "ready") {
          this.pendingRestart = false;
          this.atReady();
        }
        if (state.phase === "restarting" || state.phase === "failed") this.subtractRefused(state);
      };
      opts.supervisor.on("transition", this.onTransition);
    } else {
      this.onTransition = null;
    }
  }

  /** Stop listening to the daemon (the daemon's shutdown). */
  dispose(): void {
    if (this.onTransition !== null) this.opts.supervisor?.off("transition", this.onTransition);
  }

  /** HR-V2 (vfs-3b, 2026-11-28; S15.5 as amended) — the record on disk BEFORE the daemon's first launch.
   * A lost record (no file, one set aside, or the start record a fieldd that died left) writes the start record at the
   * record's path: the daemon comes up on it, lists its stores, and the seed is taken at its ready (`atReady`), before
   * anything that names a bulk's generation is published. A record that needs no seed is published (the setup moment
   * `history-kept` first, when a format-1 migration owes it). A held record (a newer build's) is never written over:
   * the daemon then refuses it at start in its own words. Never throws: a write that fails is logged, and the daemon's
   * start names the cause. A daemon a previous fieldd left is never adopted (`reapOrphans()` puts it down before every
   * launch), so no start record is skipped for one that already answers. */
  prepareStart(): void {
    const record = this.opts.record;
    if (record.held() !== null) {
      this.logger.error(
        "fieldd.index.enrollment_held_at_start",
        "The enrollment record is from a newer build; it is not written over, and the index daemon will refuse it",
        undefined,
        { format: record.held()?.format },
      );
      return;
    }
    try {
      if (record.needsSeed()) {
        record.writeStartRecord();
        this.logger.info(
          "fieldd.index.start_record",
          "The enrollment record was lost; the index daemon starts on a record that names no store, for the seed",
        );
        return;
      }
      this.publishRecord();
    } catch (error) {
      this.logger.error(
        "fieldd.index.enrollment_publish_failed",
        "Enrollment record could not be written before the index daemon launch",
        error,
      );
    }
  }

  /** The record's publish: the setup moment `history-kept` first when the migration owes it (a throw there stops the
   * publish), then render → validate → the durable write. A render refused (a list over S1's bound, S15.3) is noted
   * as the refused record and thrown. */
  private publishRecord(): PublishResult {
    const record = this.opts.record;
    if (record.migrationOwed()?.historyKeptOwed === true) this.opts.historyKept?.();
    try {
      return record.publish();
    } catch (error) {
      if (error instanceof SetsRefusal) {
        this.refused = { by: "render", rule: error.rule };
        this.logger.warn(
          "fieldd.index.record_refused",
          "The enrollment record was not written: its render was refused",
          { by: "render", rule: error.rule },
        );
      }
      throw error;
    }
  }

  /** `BulkRecordPort.apply()` (S15.6): publish, then, with the daemon ready, `POST /api/enrollment/reload`. 200: the
   * record is taken (`clearedAt` moves) and its `selected[]` rows go to the spine. 400: the file is rolled back to the
   * last accepted bytes, and the refusal is noted. 409: the daemon is restarted on the new record. 503, no answer, or
   * a daemon not ready: nothing more, the next start reads the file. Throws what the publish throws (`RecordHeld`,
   * `RecordUnseeded`, `SetsRefusal`, a write the disk did not take): nothing then reached the daemon. */
  async apply(): Promise<ReloadOutcome> {
    return await this.oneFlight(async () => {
      this.publishRecord();
      return await this.reloadOutcome();
    });
  }

  /** HR-V2 (vfs-4, 2026-11-28; S15.6) — the live loop's publish (index-sets-live.ts): the record rendered again, and
   * only when its bytes changed, published and reloaded. Null when nothing changed, and while the record is held or
   * a lost record waits for its seed (the seed's own publish then carries every change). Throws what the publish
   * throws. */
  async refresh(): Promise<ReloadOutcome | null> {
    return await this.oneFlight(async () => {
      const record = this.opts.record;
      if (record.held() !== null || record.needsSeed()) return null;
      if (!this.publishRecord().changed) return null;
      return await this.reloadOutcome();
    });
  }

  /** S15.6 — one publish and its reload at a time: a door's change, the live loop's and a ready's wait their turn. */
  private oneFlight<T>(act: () => Promise<T>): Promise<T> {
    const run = this.flight.then(act, act);
    this.flight = run.catch(() => undefined);
    return run;
  }

  /** S17 — hear each reload's `selected[]` rows (the spine resolves a run's session from them). */
  onSelected(listener: (rows: readonly ReloadSelectedRow[]) => void): () => void {
    this.selectedListeners.add(listener);
    return () => {
      this.selectedListeners.delete(listener);
    };
  }

  /** Resolves once the seed of a lost record that a ready began has published and reloaded (at once when none is in
   * flight). */
  seeded(): Promise<void> {
    return this.seeding ?? Promise.resolve();
  }

  /** S15.6 — the last record refused and not yet followed by one the daemon took: the render's (`by: "render"`, its
   * rule) or the daemon's (`by: "daemon"`, `rule: "reload"` for a reload's 400, `"start"` for a later start's refusal
   * that was rolled back). Null while the record stands. */
  refusedRecord(): { readonly by: "render" | "daemon"; readonly rule: string } | null {
    return this.refused === null ? null : { ...this.refused };
  }

  private async reloadOutcome(): Promise<ReloadOutcome> {
    const health = this.opts.supervisor?.health() ?? ROSETTAD_UNCONFIGURED;
    if (health.phase !== "ready") return { state: "deferred" };
    let answer: { status: number; body: unknown };
    try {
      answer = await this.exchange(`/api/enrollment/reload?wait_ms=${INDEX_SETS.RELOAD_WAIT_MS}`, {
        method: "POST",
      });
    } catch (error) {
      this.logger.warn(
        "fieldd.index.reload_unanswered",
        "The index daemon did not answer the reload; the next start reads the record",
        { error: error instanceof Error ? error.message : String(error) },
      );
      return { state: "deferred" };
    }
    if (answer.status === 200) {
      const parsed = ReloadResponse.safeParse(answer.body);
      this.taken();
      const response: ReloadResponse = parsed.success
        ? parsed.data
        : { format: INDEX_ENROLLMENT_FORMAT_2, stores: [], selected: [], removed_sessions: 0 };
      if (!parsed.success)
        this.logger.warn(
          "fieldd.index.reload_unreadable",
          "The index daemon took the record and answered a body this build cannot read",
          { issue: parsed.error.issues[0]?.message ?? "?" },
        );
      for (const listener of this.selectedListeners) {
        try {
          listener(response.selected);
        } catch (error) {
          this.logger.warn(
            "fieldd.index.selected_listener_failed",
            "A reader of the reload threw",
            {
              error: error instanceof Error ? error.message : String(error),
            },
          );
        }
      }
      return { state: "applied", response };
    }
    if (answer.status === 400) {
      const reason = errorMessageOf(answer.body) ?? "the record was refused";
      let back = false;
      try {
        back = this.opts.record.rollback();
      } catch (error) {
        this.logger.error(
          "fieldd.index.rollback_failed",
          "The refused enrollment record could not be rolled back",
          error,
        );
      }
      this.refused = { by: "daemon", rule: "reload" };
      this.logger.warn(
        "fieldd.index.record_refused",
        "The index daemon refused the enrollment record; the last one it took is back on disk",
        { by: "daemon", rolledBack: back, detail: reason.slice(0, 512) },
      );
      return { state: "rolled-back", reason };
    }
    if (answer.status === 409) {
      this.logger.info(
        "fieldd.index.reload_restart",
        "The index daemon cannot take the record while running; it is started again on it",
      );
      // awaited, as a door's change awaited its bounce before the reload: the answer's status is then current
      try {
        await this.opts.supervisor?.requestRestart();
      } catch (error) {
        this.logger.warn("fieldd.index.reload_restart_failed", "The restart did not launch", {
          error: error instanceof Error ? error.message : String(error),
        });
      }
      return { state: "restarting" };
    }
    this.logger.info(
      "fieldd.index.reload_deferred",
      "The index daemon did not take the record now",
      {
        status: answer.status,
      },
    );
    return { state: "deferred" };
  }

  /** The daemon took what is on disk: the accepted bytes move, `clearedAt` with them, and the refusal is over. */
  private taken(): void {
    const record = this.opts.record;
    record.accept();
    this.tookOne = true;
    const at = record.record()?.cleared_at;
    const ms = at === undefined ? Number.NaN : Date.parse(at);
    this.takenClearedAt = Number.isFinite(ms) && ms >= 0 ? ms : undefined;
    this.refused = null;
  }

  /** A generation came up ready. A lost record is seeded now, from the list of stores this daemon serves, and
   * published and reloaded; otherwise the record the generation was launched on is taken, or, when the file moved
   * since the launch, the file is reloaded so the daemon and the record agree. */
  private atReady(): void {
    const record = this.opts.record;
    if (record.held() !== null || this.seeding !== null) return;
    if (record.needsSeed()) {
      this.seeding = this.seedNow().finally(() => {
        this.seeding = null;
      });
      return;
    }
    const bytes = record.bytes();
    if (bytes !== null && bytes === this.launchedOn) {
      this.taken();
      return;
    }
    void this.apply().catch((error: unknown) => {
      this.logger.warn(
        "fieldd.index.ready_apply_failed",
        "The enrollment record could not be published at the ready",
        {
          error: error instanceof Error ? error.message : String(error),
        },
      );
    });
  }

  /** HR-V2 (vfs-3b, 2026-11-28; S15.5 as amended) — the seed of a lost record: `GET /api/stores` (every folder the
   * daemon finds, live, retired or deleting), `seedFromStores`, then the first publish, which replaces the start
   * record, and the reload. Seeding restores no decision: nothing is brought in by it, and no setup moment is
   * owed again. A list the daemon does not give leaves the record waiting: the next ready asks again. */
  private async seedNow(): Promise<void> {
    let names: string[];
    try {
      names = (await this.stores()).stores.map((row) => row.name);
    } catch (error) {
      this.logger.warn(
        "fieldd.index.seed_unread",
        "The index daemon's list of stores was not read; the record waits for its seed",
        { error: error instanceof Error ? error.message : String(error) },
      );
      return;
    }
    this.opts.record.seedFromStores(names);
    this.logger.info("fieldd.index.record_seeded", "The lost enrollment record was seeded", {
      stores: names.length,
    });
    try {
      await this.apply();
    } catch (error) {
      this.logger.warn(
        "fieldd.index.seed_publish_failed",
        "The seeded enrollment record was not published",
        {
          error: error instanceof Error ? error.message : String(error),
        },
      );
    }
  }

  // ── StoreClientPort (S15.7): rosetta's store routes, by fieldd's own bearer fetch ──

  /** `GET /api/stores` (S2.1), parsed by the tolerant mirror. */
  async stores(): Promise<StoresResponse> {
    this.requireReady();
    return this.parsed("/api/stores", StoresResponse, await this.getBody("/api/stores"));
  }

  /** `GET /api/stores/{name}/sessions` (S2.2), every page. */
  async storeSessions(name: string): Promise<readonly StoreSessionRow[]> {
    this.requireReady();
    const rows: StoreSessionRow[] = [];
    const seen = new Set<string>();
    let cursor: string | null = null;
    for (;;) {
      const path: string = `/api/stores/${encodeURIComponent(name)}/sessions?limit=${STORE_SESSIONS_PAGE_MAX}${
        cursor === null ? "" : `&cursor=${encodeURIComponent(cursor)}`
      }`;
      const page: StoreSessionsResponse = this.parsed(
        path,
        StoreSessionsResponse,
        await this.getBody(path),
      );
      rows.push(...page.sessions);
      const next: string | null = page.next ?? null;
      if (next === null) return rows;
      // a cursor answered twice would page forever: the list is cut and the read refused
      if (seen.has(next)) {
        throw new RpcCallError(
          "UNAVAILABLE",
          "the agent index repeated a page of a store's sessions",
          true,
          { service: "index", state: "malformed" },
        );
      }
      seen.add(next);
      cursor = next;
    }
  }

  /** `POST /api/enrollment/reload` (S3): the daemon's answer on 200; any other answer throws, changing nothing here.
   * A door's change goes through `apply()`, which also rolls back and restarts. */
  async reloadEnrollment(waitMs: number = INDEX_SETS.RELOAD_WAIT_MS): Promise<ReloadResponse> {
    this.requireReady();
    const path = `/api/enrollment/reload?wait_ms=${Math.max(0, Math.trunc(waitMs))}`;
    return this.parsed(path, ReloadResponse, await this.getBody(path, { method: "POST" }));
  }

  /** `POST /api/stores/{name}/delete` (S4.1). Throws on every refusal of the door (404, 409, a failed fetch): the
   * caller reads the list again to tell gone from kept. */
  async deleteStore(name: string): Promise<DeleteStoreResponse> {
    this.requireReady();
    const path = `/api/stores/${encodeURIComponent(name)}/delete`;
    return this.parsed(path, DeleteStoreResponse, await this.getBody(path, { method: "POST" }));
  }

  /** A body through its contract's tolerant reader; one it cannot read is UNAVAILABLE {state: "malformed"}. */
  private parsed<T>(
    path: string,
    schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } },
    body: unknown,
  ): T {
    const parsed = schema.safeParse(body);
    if (parsed.success) return parsed.data;
    this.logger.warn(
      "fieldd.index.unreadable_body",
      "The index answered a body this build cannot read",
      {
        route: routeOf(path),
      },
    );
    throw new RpcCallError(
      "UNAVAILABLE",
      `the agent index answered an unreadable body on ${routeOf(path)}`,
      true,
      { service: "index", state: "malformed" },
    );
  }

  private subtractRefused(state: RosettadState): void {
    // the refusal lines in full (the supervisor keeps them whole because the
    // failure detail's per-line tail cuts a real root off before the reason),
    // then the detail itself for a supervisor that carries none
    const text = [...(state.enrollRefusals ?? []), state.detail ?? ""].join("\n");
    const phase = state.phase;
    // a new generation launched (the supervisor clears the lines at each spawn): a refusal after this is its own
    if ((state.enrollRefusals ?? []).length === 0) this.rolledBack = false;
    if (!text.includes("unknown agent kind")) {
      this.loseRefusedRecord(state);
      return;
    }
    let changed = false;
    // HR-V2 (vfs-3b, 2026-11-28): a record of stores — the kind is refused, once per boot
    for (const match of text.matchAll(REFUSED_SOURCE_RE)) {
      const kind = match.groups?.kind;
      if (kind === undefined || kind === "" || this.refusedKinds.has(kind)) continue;
      this.refusedKinds.add(kind);
      changed = true;
      this.logger.warn(
        "fieldd.index.kind_refused",
        "The daemon refused an agent kind at start; its sources are left out of every store so the index can come up",
        { kind },
      );
    }
    // a format-1 record still on disk: the refused root is retired with the refusal (AC-D8)
    for (const match of text.matchAll(REFUSED_KIND_RE)) {
      const kind = match.groups?.kind;
      const quoted = match.groups?.root;
      if (kind === undefined || quoted === undefined) continue;
      const dataRoot = unescapeRustDebug(quoted);
      const refusal = { detail: match[0].slice(0, 512) };
      if (!this.opts.record.retireRoot({ kind, dataRoot }, refusal)) continue;
      changed = true;
      this.logger.warn(
        "fieldd.index.enrollment_refused",
        "The daemon refused an enrolled root at start; subtracted so the index can come up",
        { kind, dataRoot, detail: refusal.detail },
      );
    }
    if (changed || this.publishOwed) {
      // This runs inside the supervisor's transition emit, which runs inside
      // the child's exit handler: a throw here (a full disk, an unwritable
      // user root) would take fieldd down with the daemon — nothing at the
      // process level catches it — while the record on disk still named the
      // root for the next start. The subtraction stands in memory; the write
      // is owed and retried at the next refusal (or by the next settle). A
      // render that is refused is noted and owes nothing more.
      try {
        this.publishRecord();
        this.publishOwed = false;
      } catch (error) {
        this.publishOwed = !(error instanceof SetsRefusal);
        this.logger.warn(
          "fieldd.index.refusal_publish_failed",
          "The subtracted enrollment record could not be written; the subtraction stands in memory and the write is owed",
          { error: error instanceof Error ? error.message : String(error) },
        );
      }
    }
    // `restarting` = the supervisor's own bounded retry is already scheduled
    // and launches with the rewritten record — a second launch from here would
    // race it; remember that a restart is owed. `failed` = the intensity
    // window closed, which the supervisor publishes with the SAME refusal
    // lines the retry already consumed, so `changed` is false there: the owed
    // restart is the daemon's own act, deferred past the supervisor's
    // bookkeeping for this transition, once.
    if (changed && phase === "restarting") this.pendingRestart = true;
    if (phase === "failed" && (changed || this.pendingRestart)) {
      this.pendingRestart = false;
      setTimeout(() => {
        // caught: fieldd installs no unhandled-rejection handler, and a
        // launch that fails (a reap that cannot remove an orphan's dir) is
        // the supervisor's own honest `failed`, not a reason to exit
        this.opts.supervisor?.requestRestart().catch((error: unknown) => {
          this.logger.warn(
            "fieldd.index.refusal_restart_failed",
            "The restart owed after a refusal did not launch",
            { error: error instanceof Error ? error.message : String(error) },
          );
        });
      }, 0);
    }
  }

  /** HR-V2 (vfs-3b, 2026-11-28; S15.6 and S15.5 as amended) — the daemon refused the record on disk at a start with
   * any refusal but an unknown kind. Before the daemon took a record in this process (the boot's start), the record
   * takes the lost-record road: it is set aside with its bytes, the start record is written in its place, and the
   * daemon is started again on it; its ready takes the seed (`seedNow`). Once per boot: a start record refused too
   * stays the daemon's honest `failed`. Later in the process (a crash restart, a 409's restart, `system.index.restart`
   * after a reload that was deferred) the file goes back to the last bytes the daemon took instead, as after a
   * reload's 400, and nothing is set aside or lost; only when the file already holds those bytes is the road taken. */
  private loseRefusedRecord(state: RosettadState): void {
    const refusal = (state.enrollRefusals ?? []).find(
      (line) => !line.includes("unknown agent kind"),
    );
    if (refusal === undefined) return;
    let changed = false;
    const record = this.opts.record;
    if (this.rolledBack) {
      // the lines a rollback already answered, carried again (`failed` right after `restarting`): only the restart
      // owed below
    } else if (this.tookOne) {
      // S15.6 (HR-V2, vfs-3b, 2026-11-28): later in a process the bytes the daemon took are known, and the file goes
      // back to them as after a reload's 400, losing nothing. When the file already holds them (the daemon refuses
      // what it took before) there is nothing to roll back to, and the lost-record road below is taken
      const back = this.rollBackRefused(refusal);
      if (back === "rolled-back") {
        changed = true;
        this.rolledBack = true;
      }
      if (back === "nothing" && !this.refusedAtStart && !record.needsSeed())
        changed = this.setAsideRefused(refusal);
    } else if (!this.refusedAtStart && !record.needsSeed()) {
      changed = this.setAsideRefused(refusal);
    }
    // as for a refused kind: the supervisor's own retry launches on the record put back or the start record, or,
    // the window closed, the one restart owed is asked once
    if (changed && state.phase === "restarting") this.pendingRestart = true;
    if (state.phase === "failed" && (changed || this.pendingRestart)) {
      this.pendingRestart = false;
      setTimeout(() => {
        this.opts.supervisor?.requestRestart().catch((error: unknown) => {
          this.logger.warn(
            "fieldd.index.refusal_restart_failed",
            "The restart owed after a refusal did not launch",
            { error: error instanceof Error ? error.message : String(error) },
          );
        });
      }, 0);
    }
  }

  /** S15.6 — a later start refused the file: it goes back to the last bytes the daemon took (`record.rollback()`).
   * `rolled-back` when the file changed; `nothing` when it already holds them; `failed` when the write threw (logged:
   * the file is left as it was, and the next refusal asks again). */
  private rollBackRefused(refusal: string): "rolled-back" | "nothing" | "failed" {
    let back: boolean;
    try {
      back = this.opts.record.rollback();
    } catch (error) {
      this.logger.error(
        "fieldd.index.rollback_failed",
        "The refused enrollment record could not be rolled back",
        error,
      );
      return "failed";
    }
    if (!back) return "nothing";
    this.refused = { by: "daemon", rule: "start" };
    this.logger.warn(
      "fieldd.index.record_refused",
      "The index daemon refused the enrollment record at a start; the last one it took is back on disk",
      { by: "daemon", rolledBack: true, detail: refusal.slice(0, 512) },
    );
    return "rolled-back";
  }

  /** S15.5 as amended — the lost-record road, once per boot: the refused record set aside with its bytes and the
   * start record written in its place. Answers whether the file changed. */
  private setAsideRefused(refusal: string): boolean {
    const record = this.opts.record;
    this.refusedAtStart = true;
    try {
      if (!record.setAsideRefused()) return false;
      record.writeStartRecord();
      this.logger.warn(
        "fieldd.index.record_refused_at_start",
        "The index daemon refused the enrollment record at its start; it is set aside and the record is seeded again",
        { detail: refusal.slice(0, 512) },
      );
      return true;
    } catch (error) {
      this.logger.error(
        "fieldd.index.refused_record_not_replaced",
        "The refused enrollment record could not be replaced by the start record",
        error,
      );
      return false;
    }
  }

  /** The honest picture: the folded phase, the daemon projection, the record,
   * and every runtime the daemon lists (none until it is ready). */
  async status(options: IndexStatusOptions = {}): Promise<IndexStatus> {
    const health = this.opts.supervisor?.health() ?? ROSETTAD_UNCONFIGURED;
    const enrollment = this.summary();
    // S16 item 6 (HR-V2, vfs-3b): the date of the last clear, once the daemon took the record that says it
    const cleared = this.takenClearedAt !== undefined ? { clearedAt: this.takenClearedAt } : {};
    if (health.phase !== "ready") {
      return {
        phase: foldPhase(health.phase),
        rosettad: { ...health },
        enrollment,
        runtimes: [],
        // AR-5e — the find sheet's foot is honest before the daemon is: not
        // reachable, and the reason is the phase itself
        search: {
          reachable: false,
          capabilities: this.searchCapabilities(),
          detail: `the agent index is ${health.phase}`,
        },
        ...cleared,
      };
    }
    const [status, runtimes] = await Promise.all([
      this.get<StatusResponse>("/api/status"),
      this.get<RuntimesResponse>("/api/runtimes"),
    ]);
    const daemon: DaemonStatus | null = status.daemon ?? null;
    // S5 item 3 (HR-V2, vfs-3b): one runtime is listed once per store that reads it, so both lists are keyed by
    // (store, runtime id) and folded per runtime
    const backfills = byRuntime(daemon?.ingest?.runtimes ?? []);
    const lives = byRuntime(daemon?.runtimes ?? []);
    return {
      phase: foldPhase(daemon?.ingest?.phase ?? "unknown"),
      rosettad: { ...health },
      enrollment,
      runtimes: runtimes.runtimes.map((row) =>
        this.projectRuntime(
          row,
          foldBackfills(backfills.get(row.id) ?? []),
          foldLives(lives.get(row.id) ?? []),
        ),
      ),
      // AR-5e — folded from the SAME `/api/status` read; the search
      // projection's readiness is its own question, never the ingest phase
      search: this.foldSearchHealth(status),
      // AO-4 — the room's clock and its per-project fold, from the same read
      ...startedAtOf(daemon),
      ...(options.projects !== undefined
        ? { projects: options.projects(projectBackfillsOf(daemon)) }
        : {}),
      // IM-1 — History's import sign: rosetta's own measure, from the same read
      ...(options.footprint === true ? footprintOf(daemon) : {}),
      ...cleared,
    };
  }

  /** The projection (no paths) every product client may see: the record's view in the summary's words. */
  private summary(): IndexEnrollmentSummary {
    const view = this.record();
    return {
      enabledKinds: [...view.enabled_kinds],
      runtimes: view.runtimes.map((rt) => ({
        kind: rt.kind,
        ...(rt.label !== undefined ? { label: rt.label } : {}),
        ...(rt.profile_id !== undefined ? { profileId: rt.profile_id } : {}),
      })),
      retired: (view.retired ?? []).map((rt) => ({
        kind: rt.kind,
        ...(rt.label !== undefined ? { label: rt.label } : {}),
        ...(rt.profile_id !== undefined ? { profileId: rt.profile_id } : {}),
        retiredAt: rt.retired_at,
        ...(rt.refused !== undefined
          ? { refused: { reason: refusalReason(rt.refused.detail) } }
          : {}),
      })),
      updatedAt: view.updated_at ?? null,
    };
  }

  /** The record's view of one of the daemon's rows: watched (a sign-in root the record reads, not retired) or
   * retired, and the persona it belongs to. */
  private lookup(row: { kind: string; data_root: string }): {
    watched: boolean;
    label: string | undefined;
    profileId: string | undefined;
  } {
    const root = this.opts.record
      .roots()
      .find((held) => sameRoot({ kind: held.kind, data_root: held.root }, row));
    if (root !== undefined) {
      return {
        watched: root.retiredAt === undefined,
        label: root.label,
        profileId: root.profileId,
      };
    }
    const retired = this.opts.record.retired().find((rt) => sameRoot(rt, row));
    if (retired !== undefined) {
      return { watched: false, label: retired.label, profileId: retired.profile_id };
    }
    return { watched: false, label: undefined, profileId: undefined };
  }

  /** The roll call: what discovery found in the OS user's home (census facts,
   * never content), with what this user brought in from the record. Managed
   * roots are absent by construction. Each row carries rosetta's two counts
   * where the daemon gives them (2026-12-19): the conversations the agent's
   * own folder holds, and how many of them History holds already. */
  async discoveries(): Promise<IndexDiscoveriesResult> {
    this.requireReady();
    const census = await this.get<DiscoveriesResponse>("/api/discoveries");
    // HR-D8 (HR-V2, vfs-3b, 2026-11-28): `consented` now means brought in
    const broughtIn = this.opts.record.broughtIn();
    return {
      discoveries: census.discoveries.map((row) => ({
        kind: row.kind,
        // AC-3 — the catalog id for the kind; absent when no row maps it (shown
        // by its wire kind, never selectable)
        ...agentColumn(this.catalog.idForKind(row.kind)),
        dataRoot: row.data_root,
        installed: row.installed,
        files: Number(row.files),
        bytes: Number(row.bytes),
        newestModifiedMs: Number(row.newest_modified_ms),
        consented: broughtIn.has(row.kind),
        ...rollCallCounts(row),
      })),
    };
  }

  /** `index.discoveries`' answer (2026-12-19): the roll call's rows and, beside them, what History holds in all
   * (`vault`). A row's `held` stands only beside that total. While the total cannot be said (a store still being
   * read or rebuilt, an older index still being split, a store that failed, stores that cannot be read), what
   * History holds of an agent's conversations is still moving or unknown, so every row's `held` is `null` ("cannot
   * say") and a step never says "41 new" of conversations History is still taking in. `conversations` stands either
   * way: it counts the agent's own folder, not History. */
  async discoveriesAnswer(): Promise<IndexDiscoveriesResult> {
    // the total first, then the rows: a store that finishes reading between the two reads then gives a total left
    // out beside its rows, never a `held` counted while it read beside a total counted after
    const conversations = await this.vaultConversations();
    const answer = await this.discoveries();
    if (conversations !== undefined) return { ...answer, vault: { conversations } };
    return {
      ...answer,
      discoveries: answer.discoveries.map((row) =>
        row.held === undefined ? row : { ...row, held: null },
      ),
    };
  }

  /** What History holds in all, for `index.discoveries`' answer (2026-12-19): the top-level sessions rosetta's stores
   * own, summed off `GET /api/stores`. Every session is owned by one store, so none is counted twice. `undefined` is
   * "cannot say", and the door then leaves the total out: while an older index is being split into stores or its
   * remnant still serves (those sessions are in no store's count yet); while any store is still being read or
   * rebuilt, has failed, or is in a state this build does not know (its count is not settled, or History cannot read
   * it); and when the stores cannot be read. It never refuses: the roll call is answered without it. */
  async vaultConversations(): Promise<number | undefined> {
    let listed: StoresResponse;
    try {
      listed = await this.stores();
    } catch (error) {
      this.logger.debug(
        "fieldd.index.vault_count_unread",
        "The index did not say what its stores hold; the roll call is answered without the total",
        { error: error instanceof Error ? error.message : String(error) },
      );
      return undefined;
    }
    const split = listed.split ?? null;
    if (split !== null && split.state !== "done") return undefined;
    const legacy = listed.legacy ?? null;
    if (legacy !== null && legacy.state !== "kept") return undefined;
    let conversations = 0;
    for (const store of listed.stores) {
      // a store on its way out holds nothing History will keep
      if (store.state === "deleting") continue;
      const settled =
        (store.state === "live" || store.state === "retired") && store.canonical_ready;
      if (!settled) return undefined;
      conversations += store.sessions;
    }
    return conversations;
  }

  /** Bring kinds in (HR-D8, S16 item 4; HR-V2, vfs-3b, 2026-11-28): ADDITIVE — each kind named gets its outside
   * bulk, and a kind already brought in stays whether named or not. AC-3 — over the agents the catalog shows and
   * offers history for: a kind no visible row maps, or one whose row claims no history, is refused typed
   * (`unsupported-agent`), the same word the persona doors use. A deprecated row's history stays consentable (AC-D3:
   * its sessions and history stay). */
  async enroll(kinds: readonly string[]): Promise<IndexMutationResult> {
    for (const kind of kinds) {
      const id = this.catalog.idForKind(kind);
      const row = id === undefined ? undefined : this.catalog.entry(id);
      if (
        id === undefined ||
        row === undefined ||
        !this.catalog.isVisible(id) ||
        !row.offers.history
      ) {
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          `the catalog offers no history for agent kind ${kind}`,
          false,
          {
            kind,
            reason: "unsupported-agent",
            ...(row !== undefined ? { status: row.status } : {}),
          },
        );
      }
    }
    const changed = this.opts.record.bringIn(kinds, new Date().toISOString());
    return await this.settle(changed);
  }

  /** S16 item 4 (HR-V2, vfs-3b, 2026-11-28): an enrolled (profile) root keeps its source and is marked retired, its
   * rows kept (AR-D19); a kind's own root is not retired here: its history is cleared through its bulk
   * (PRECONDITION_FAILED `{reason: "clear-its-bulk"}`, PLAN §4 Q19). */
  async retire(runtimeId: string): Promise<IndexMutationResult> {
    this.requireReady();
    const { runtimes } = await this.get<RuntimesResponse>("/api/runtimes");
    const row = runtimes.find((r) => r.id === runtimeId);
    if (row === undefined) {
      throw new RpcCallError("NOT_FOUND", `no runtime ${runtimeId} in this user's index`, false, {
        runtimeId,
      });
    }
    if (!isEnrolledRow(row)) {
      throw new RpcCallError(
        "PRECONDITION_FAILED",
        "an agent's own folder is cleared through its bulk, never retired",
        false,
        { runtimeId, reason: "clear-its-bulk" },
      );
    }
    const changed = this.opts.record.retireRoot({ kind: row.kind, dataRoot: row.data_root });
    return await this.settle(changed);
  }

  /** Enroll a managed root — the persona path (AR-2 calls it with puppeteer's
   * `observationRoot(profile)`, never `dataRoot`). */
  async enrollRuntime(spec: EnrollRuntimeSpec): Promise<IndexMutationResult> {
    return await this.enrollRuntimes([spec]);
  }

  /** Enroll several managed roots and settle ONCE (the boot reconcile: every persona the record does not name yet,
   * one publish, one reload). A spec the record refuses (one that nests with an agent's own root or another sign-in
   * root, or names no set) is logged and skipped — the others still land. A root that is not there yet is enrolled
   * with a warning (PLAN §4 Q11): rosetta reads it `missing` until it appears, never refuses it. */
  async enrollRuntimes(specs: readonly EnrollRuntimeSpec[]): Promise<IndexMutationResult> {
    let changed = false;
    for (const spec of specs) {
      const named = {
        kind: spec.kind,
        ...(spec.profileId !== undefined ? { profileId: spec.profileId } : {}),
      };
      if (spec.set === undefined) {
        this.logger.warn("fieldd.index.enroll_refused", "Managed root not enrolled", {
          ...named,
          reason: "no Agent Profile set",
        });
        continue;
      }
      if (!isDirectory(spec.dataRoot)) {
        this.logger.warn(
          "fieldd.index.enroll_root_missing",
          "A managed root is not there yet; enrolled, and read once it appears",
          named,
        );
      }
      try {
        changed =
          this.opts.record.enrollRoot({
            kind: spec.kind,
            dataRoot: spec.dataRoot,
            set: spec.set,
            ...(spec.label !== undefined ? { label: spec.label } : {}),
            ...(spec.profileId !== undefined ? { profileId: spec.profileId } : {}),
          }) || changed;
      } catch (error) {
        this.logger.warn("fieldd.index.enroll_refused", "Managed root not enrolled", {
          ...named,
          reason: error instanceof Error ? error.message : String(error),
        });
      }
    }
    return await this.settle(changed);
  }

  /** Retire a managed root the RECORD names — the persona path's other half
   * (AR-D19: watch off, rows kept, the persona still named). Needs no daemon:
   * the record is the truth and the next start reads it. */
  async retireEnrolled(spec: { kind: string; dataRoot: string }): Promise<IndexMutationResult> {
    const changed = this.opts.record.retireRoot({ kind: spec.kind, dataRoot: spec.dataRoot });
    return await this.settle(changed);
  }

  /** HD-1's door, HR-V2 (vfs-3b, 2026-11-28; S16 item 3): the folder mover is RETIRED with the first record of
   * stores. It put the daemon down and moved every file of rosettad's aside, which on a record of stores would sweep
   * `<db>.stores` with the Sparks store in it. A clear is now a bulk's, through the record and rosetta's delete door
   * (S15.7), and "clear all" is wired by vh-6: until then this door answers UNAVAILABLE `{service: "index", state:
   * "clear-failed"}` and moves nothing. */
  async clear(): Promise<IndexClearResult> {
    if (this.opts.supervisor === null) {
      throw new RpcCallError("UNAVAILABLE", "the agent index is unconfigured", false, {
        service: "index",
        state: "unconfigured",
      });
    }
    this.logger.warn(
      "fieldd.index.clear_not_wired",
      "History was not cleared: the whole clear is retired with the record of stores, and its new form is not wired yet",
    );
    throw new RpcCallError(
      "UNAVAILABLE",
      "History could not be cleared. Nothing was removed.",
      true,
      {
        service: "index",
        state: "clear-failed",
      },
    );
  }

  /** HD-1 — a clear an older build did not finish removing (it died between the move and the end). */
  async removeClearedLeftovers(): Promise<void> {
    if (this.opts.files === undefined) return;
    try {
      await removeCleared(this.opts.files);
    } catch (error) {
      this.logger.warn("fieldd.index.clear_left", "A cleared index folder could not be removed", {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  /** The record's VIEW in the enrollment summary's terms (a copy): the kinds brought in as `enabled_kinds`, the
   * sign-in roots it reads as `runtimes`, and its `retired` rows (a retired sign-in root among them). Internal to
   * fieldd: it carries the managed roots' paths. *HR-V2 (vfs-3b, 2026-11-28):* the record on disk is format 2 (S15.5);
   * this is what the persona reconcile and the history states compare against, as they did. */
  record(): IndexEnrollmentRecord {
    const record = this.opts.record;
    const updated = record.record()?.updated_at;
    return {
      format: 1,
      enabled_kinds: [...record.broughtIn().keys()].sort(),
      runtimes: record
        .roots()
        .filter((root) => root.retiredAt === undefined)
        .map((root) => ({
          kind: root.kind,
          data_root: root.root,
          ...(root.label !== undefined ? { label: root.label } : {}),
          ...(root.profileId !== undefined ? { profile_id: root.profileId } : {}),
        })),
      retired: [...record.retired()],
      ...(updated !== undefined ? { updated_at: updated } : {}),
    };
  }
  async kindsByLayoutRoot(opts: { waitMs?: number } = {}): Promise<ReadonlyMap<string, string>> {
    const deadline = Date.now() + (opts.waitMs ?? 0);
    let delay = ROLL_CALL_POLL_MS;
    for (;;) {
      const health = this.opts.supervisor?.health() ?? ROSETTAD_UNCONFIGURED;
      if (health.phase !== "ready") return new Map();
      if (this.rollCall !== null && this.rollCall.pid === health.pid) return this.rollCall.kinds;
      const kinds = await this.readRollCall();
      if (kinds.size > 0) {
        this.rollCall = { pid: health.pid, kinds };
        return kinds;
      }
      if (Date.now() + delay > deadline) return kinds;
      await new Promise((resolve) => setTimeout(resolve, delay));
      delay = Math.min(delay * 2, ROLL_CALL_POLL_MAX_MS);
    }
  }

  /** one read of the census; empty when the daemon does not answer */
  private async readRollCall(): Promise<Map<string, string>> {
    try {
      const census = await this.get<DiscoveriesResponse>("/api/discoveries");
      return new Map(census.discoveries.map((row) => [row.data_root, row.kind]));
    } catch {
      return new Map();
    }
  }

  /** The daemon's runtime ids keyed by root — an enrolled row by its absolute
   * root (what fieldd enrolled), a discovered one by its `~` form. EMPTY while
   * the daemon is not ready or does not answer (a persona then simply carries
   * no `runtimeId`). */
  async runtimeIdsByRoot(): Promise<ReadonlyMap<string, string>> {
    const health = this.opts.supervisor?.health() ?? ROSETTAD_UNCONFIGURED;
    if (health.phase !== "ready") return new Map();
    try {
      const { runtimes } = await this.get<RuntimesResponse>("/api/runtimes");
      return new Map(runtimes.map((row) => [row.data_root, row.id]));
    } catch {
      return new Map();
    }
  }

  /** HR-V2 (vfs-3b, 2026-11-28; S15.6): a door's change is published, then reloaded into the running daemon, which
   * takes it without a restart (a 409 restarts it, a 400 rolls the file back). Awaits the reload so the answer's
   * status is current. A record that cannot be published (a render refused, a disk that did not take it) leaves the
   * file as it was: the change stands in the model and is published with the next one. */
  private async settle(changed: boolean): Promise<IndexMutationResult> {
    if (changed) {
      try {
        const outcome = await this.apply();
        this.logger.info("fieldd.index.enrollment_changed", "Enrollment record rewritten", {
          outcome: outcome.state,
          broughtIn: this.opts.record.broughtIn().size,
          roots: this.opts.record.roots().length,
        });
      } catch (error) {
        this.logger.warn(
          "fieldd.index.enrollment_not_published",
          "The enrollment record was not written; the change stands and goes with the next publish",
          { error: error instanceof Error ? error.message : String(error) },
        );
      }
    }
    return { changed, status: await this.status() };
  }

  private projectRuntime(
    row: RuntimeRow,
    backfill: RuntimeBackfill | undefined,
    live: RuntimeIngestStatus | undefined,
  ): IndexRuntimeStatus {
    const enrolled = isEnrolledRow(row);
    const known = this.lookup(row);
    const watched = enrolled ? known.watched : this.opts.record.broughtIn().has(row.kind);
    const label = enrolled ? (known.label ?? row.label ?? undefined) : undefined;
    return {
      runtimeId: row.id,
      kind: row.kind,
      ...agentColumn(this.catalog.idForKind(row.kind)),
      provenance: enrolled ? "enrolled" : "discovered",
      // a discovered root is the layout's `~` form; an enrolled root's path
      // stays inside fieldd (the persona is named by profileId)
      ...(enrolled ? {} : { dataRoot: row.data_root }),
      ...(label !== undefined ? { label } : {}),
      ...(enrolled && known.profileId !== undefined ? { profileId: known.profileId } : {}),
      watched,
      ...(backfill !== undefined
        ? {
            backfill: {
              state: backfill.state,
              filesTotal: Number(backfill.files_total),
              bytesTotal: Number(backfill.bytes_total),
              filesSkimmed: Number(backfill.files_skimmed),
              bytesStreamed: Number(backfill.bytes_streamed),
              sessionsTotal: Number(backfill.sessions_total),
              records: Number(backfill.records),
              ...admissionCourseOf(backfill),
            },
          }
        : {}),
      ...(live !== undefined
        ? {
            live: {
              events: Number(live.events),
              liveRows: Number(live.live_rows),
              lastActivityMs: live.last_activity_ms === null ? null : Number(live.last_activity_ms),
            },
          }
        : {}),
    };
  }

  private requireReady(): void {
    const health = this.opts.supervisor?.health() ?? ROSETTAD_UNCONFIGURED;
    if (health.phase !== "ready") {
      throw new RpcCallError(
        "UNAVAILABLE",
        `the agent index is ${health.phase}${health.detail ? `: ${health.detail}` : ""}`,
        health.phase !== "unconfigured",
        { service: "index", state: health.phase },
      );
    }
  }

  /** AR-4 — the index's facts about ONE provider-native session (the spine
   * id every repo joins on): whether rosetta knows it, and when its
   * conversation last moved. Read by resume-when-idle, which resumes a
   * pending run only on this evidence — never on the absence of it. The
   * canonical row is preferred when the native id resolves to a thread
   * (`root_session_id == id`); undefined when the index has never read it.
   *
   * The one read on this service whose body is PARSED rather than cast: the
   * answer ends in a TERMINATE (resume-when-idle replaces the pending run's
   * PTY), and a cast is a shape TypeScript merely believes. A body the reader
   * cannot vouch for is UNAVAILABLE {state:"malformed"} — an honest degraded
   * state that reads as "not idle", never a silent `undefined`. */
  async sessionByNativeId(nativeSessionId: string): Promise<IndexSessionFacts | undefined> {
    this.requireReady();
    // the id is ONE query value here (encoded) and is matched AGAIN below,
    // because the server reads the parameter as a comma-separated selector
    // list: an id that carries a comma must never widen the answer to a
    // session this run is not about.
    const sessions = await this.fetchSessionRows([nativeSessionId], SESSION_FACTS_LIMIT);
    const rows = sessions.filter((row) => row.native_session_id === nativeSessionId);
    const row = rows.find((candidate) => candidate.root_session_id === candidate.id) ?? rows[0];
    if (row === undefined) return undefined;
    // bounds that contradict each other are NOT evidence: a reader that
    // believed them would be deciding a terminate on nonsense.
    const bounds = row.activity;
    const activity =
      bounds !== null && bounds.first_at <= bounds.last_at
        ? { firstAt: bounds.first_at, lastAt: bounds.last_at }
        : null;
    if (bounds !== null && activity === null) {
      this.logger.debug(
        "fieldd.index.activity_nonsense",
        "A session's activity bounds contradict each other; read as no evidence",
        { session: row.id },
      );
    }
    return {
      id: row.id,
      nativeSessionId: row.native_session_id,
      activity,
      streamState: row.stream_state,
    };
  }

  /** QL-D10 (the review's hardening) — the agent whose conversation this
   * native id is, as the INDEX files it: the canonical row for the id (the
   * same choice `sessionByNativeId` makes), its runtime's kind, and the
   * catalog id that kind maps to. `undefined` when the index has never read
   * the id; no `provider` when it has, but no catalog row maps its kind. A
   * native resume takes an id only the index vouches for, and only for the
   * agent the index says it belongs to — the renderer's word is not
   * provenance. PJ-7 (Q3 (a)) — and the folder the conversation worked in
   * (`cwd`, absent when the row names none): a resume that names no folder
   * runs there. `sessionId` is the row's canonical id, the one
   * `sessionSources` is asked by. */
  async nativeSessionAgent(
    nativeSessionId: string,
  ): Promise<
    { sessionId: string; provider?: string; profileId?: string; cwd?: string } | undefined
  > {
    this.requireReady();
    const rows = (await this.fetchSessionRows([nativeSessionId], SESSION_FACTS_LIMIT)).filter(
      (row) => row.native_session_id === nativeSessionId,
    );
    const row = rows.find((candidate) => candidate.root_session_id === candidate.id) ?? rows[0];
    if (row === undefined) return undefined;
    const runtimes = await this.recentRuntimeTable([row]);
    const runtime = typeof row.runtime_id === "string" ? runtimes.get(row.runtime_id) : undefined;
    const provider = runtime === undefined ? undefined : this.catalog.idForKind(runtime.kind);
    return {
      sessionId: row.id,
      ...(provider !== undefined ? { provider } : {}),
      ...(runtime?.profileId !== undefined ? { profileId: runtime.profileId } : {}),
      ...(typeof row.cwd === "string" && row.cwd !== "" ? { cwd: row.cwd } : {}),
    };
  }

  // ── whether an agent still holds a session (2026-12-19) ────────────────
  //
  // History keeps a conversation whether or not the agent that wrote it still
  // has it, and an agent continues one only from its own copy. rosetta says
  // which it is, per session, from the agent's own naming
  // (`GET /api/session-sources`); fieldd knows no agent's files. Its answer has
  // three values, and only a plain "no" is ever acted on: everything else, a
  // read that fails included, is "cannot say", which leaves a resume offered
  // and started exactly as before.

  /** rosetta's plain verdicts for these sessions, by its canonical id: `true`
   * while the agent holds the session's own copy on this device, `false` once
   * it does not. A session rosetta cannot speak for, one it does not hold,
   * and every session of a daemon from before the route (a 404) are absent
   * from the answer. `fresh` has rosetta look at the agents' folders again
   * first (the ask before a resume); without it the answer may be a minute
   * old (a list's). */
  async sessionSources(
    sessionIds: readonly string[],
    opts: { fresh?: boolean } = {},
  ): Promise<ReadonlyMap<string, boolean>> {
    this.requireReady();
    const ids = [...new Set(sessionIds)];
    const verdicts = new Map<string, boolean>();
    for (let start = 0; start < ids.length; start += INDEX_SESSION_SOURCES_MAX) {
      const chunk = ids.slice(start, start + INDEX_SESSION_SOURCES_MAX);
      const path = `/api/session-sources?session_id=${chunk.map(encodeURIComponent).join(",")}${
        opts.fresh === true ? "&fresh=1" : ""
      }`;
      const { status, body } = await this.exchange(path);
      // a daemon from before the route: it says nothing of any session
      if (status === 404) return new Map();
      if (status !== 200) {
        throw new RpcCallError(
          "UNAVAILABLE",
          `the agent index answered ${status} on ${routeOf(path)}`,
          true,
          { service: "index", state: "error" },
        );
      }
      for (const row of this.parsed(path, IndexSessionSourcesResponse, body).sources) {
        if (row.present !== null) verdicts.set(row.session_id, row.present);
      }
    }
    return verdicts;
  }

  /** `rows`, each with `agentSessionExists` where rosetta gave a plain
   * verdict for its session (`asked` narrows which rows are asked about: a
   * listing asks only for the rows this desktop holds). The ask is not fresh,
   * so a `false` is stamped only on a row whose session has been quiet for
   * `LIST_GONE_AFTER_QUIET_MS` before the ask; a newer one's `false` stamps
   * nothing (2026-12-19). Nor does the `false` of an agent one of whose roots
   * may be on a drive that is away (`agentsWithARootAway`), or of a row that
   * names no agent. A read
   * that fails stamps nothing, and is logged: a list is never refused for want
   * of this fact, and a row without it reads as it always did. */
  async withAgentSessions<
    Row extends { sessionId: string; provider?: string | undefined } & SessionTimes,
  >(
    rows: readonly Row[],
    asked: (row: Row) => boolean = () => true,
  ): Promise<Array<Row & { agentSessionExists?: boolean }>> {
    const ids = rows.filter(asked).map((row) => row.sessionId);
    if (ids.length === 0) return [...rows];
    // read before the ask: the look rosettad answers from began at most a minute before it, so a session quiet
    // since two minutes before it was there for that look to see
    const quietIfBefore = Date.now() - LIST_GONE_AFTER_QUIET_MS;
    let verdicts: ReadonlyMap<string, boolean>;
    try {
      verdicts = await this.sessionSources(ids);
    } catch (error) {
      this.logger.debug(
        "fieldd.index.session_sources_unread",
        "The index did not say which sessions their agents still hold",
        { error: error instanceof Error ? error.message : String(error) },
      );
      return [...rows];
    }
    // the roots are looked at only when there is a "no" to weigh
    const away = [...verdicts.values()].includes(false)
      ? await this.agentsWithARootAway()
      : NO_AGENTS;
    return rows.map((row) => {
      const held = asked(row) ? verdicts.get(row.sessionId) : undefined;
      if (held === undefined) return row;
      if (!held) {
        // a "no" for a session begun or written since the look it was read from is "cannot say"
        if (!quietBefore(row, quietIfBefore)) return row;
        // …and so is one that may be read from a drive that is away, which says nothing of what the agent cleared
        if (row.provider === undefined || away === null || away.has(row.provider)) return row;
      }
      return { ...row, agentSessionExists: held };
    });
  }

  /** The agents (catalog ids) one of whose roots the index reads may be on a drive that is away now (2026-12-19):
   * the agent's own folder or an Agent Profile's sign-in root, `away` by `lookAtRoot`. rosetta answers `false` for
   * every session of a root that is not there; where the root may be on a drive that is not connected that says only
   * that the drive is not here, so a list stamps no `false` for that agent's sessions. A root that is `gone` (no
   * folder under a parent that is there: deleted, never made, a new computer the agent has not run on) is gone, and
   * its `false` stands. It is the agent's, not the root's: a list's row does not say which root holds its session.
   * A root whose look does not answer within `ROOT_LOOK_MS` (a share that dropped) is away too. `null`: the
   * daemon's roots could not be read, and no agent's roots are known to be here. */
  private async agentsWithARootAway(): Promise<ReadonlySet<string> | null> {
    let table: ReadonlyMap<string, RecentRuntime>;
    try {
      table = await this.readRuntimeTable(RECENT_TABLE_TTL_MS);
    } catch (error) {
      this.logger.debug(
        "fieldd.index.runtimes_unread",
        "The index did not say which roots it reads; a list stamps no session as gone",
        { error: error instanceof Error ? error.message : String(error) },
      );
      return null;
    }
    const away = new Set<string>();
    await Promise.all(
      [...table.values()].map(async (runtime) => {
        if (runtime.root !== undefined && (await this.standingOf(runtime.root)) !== "away") return;
        const agent = this.catalog.idForKind(runtime.kind);
        if (agent !== undefined) away.add(agent);
      }),
    );
    return away;
  }

  /** Where `root` stands, by one look bounded by `ROOT_LOOK_MS`: a look that has not answered by then is "away". */
  private async standingOf(root: string): Promise<RootStanding> {
    const held = this.rootLooks.get(root);
    if (held !== undefined)
      return await within(held.look, ROOT_LOOK_MS - (Date.now() - held.since), "away");
    const look = (this.opts.lookAtRoot ?? lookAtRoot)(root).finally(() => {
      this.rootLooks.delete(root);
    });
    this.rootLooks.set(root, { look, since: Date.now() });
    return await within(look, ROOT_LOOK_MS, "away");
  }

  /** The exact ask before a resume: whether the agent holds the session now,
   * by a fresh look. `undefined` is "cannot say" (rosetta's own, a daemon
   * from before the route, or a read that failed), and never refuses. */
  async agentSessionHeld(sessionId: string): Promise<boolean | undefined> {
    try {
      return (await this.sessionSources([sessionId], { fresh: true })).get(sessionId);
    } catch (error) {
      this.logger.warn(
        "fieldd.index.session_sources_unread",
        "The index did not say whether the agent still holds a session; the resume goes on",
        { error: error instanceof Error ? error.message : String(error) },
      );
      return undefined;
    }
  }

  /** CP-5c (2026-12-22) — whether the agent has cleared the session: `agentSessionHeld`'s plain "no", while every root
   * the index reads for that agent is here. A root on a drive that is away answers "no" of all it holds
   * (`agentsWithARootAway`), and a caller that would begin a new conversation in its place asks this. */
  async agentSessionCleared(sessionId: string, agent: string): Promise<boolean> {
    if ((await this.agentSessionHeld(sessionId)) !== false) return false;
    const away = await this.agentsWithARootAway();
    return away !== null && !away.has(agent);
  }

  // ── AR-5e — the find sheet's two doors ─────────────────────────────────
  //
  // One keystroke is TWO asks, the way the reference client asks them: the
  // facts lookup resolves the live runs' CANONICAL ids, and the search is
  // scoped by those (rosetta widens each to its subagent tree, so a hit inside
  // a delegated child still answers for the root the reader navigates to).
  // Both answer projections; the daemon's origin stays inside fieldd (EL7).

  /** `index.sessions` — what the index knows about these live runs, by the
   * provider-native id every repo joins on. The ask is CHUNKED (the server
   * reads `native_session_id` as a comma-separated selector list, and a
   * keystroke can name every agent on the board) and the answers merged into
   * one set of rows, in the caller's order. A native id the index has never
   * read is simply ABSENT: a placeholder row would read as "known and empty",
   * and the sheet would offer a session rosetta cannot open. */
  async sessions(nativeSessionIds: readonly string[]): Promise<IndexSessionsResult> {
    this.requireReady();
    const wanted = [...new Set(nativeSessionIds)].filter((id) => id !== "");
    if (wanted.length === 0) return { rows: [] };
    const byNative = await this.rowsByNativeId(wanted);
    return {
      rows: wanted.flatMap((id) => {
        const row = byNative.get(id);
        return row === undefined ? [] : [projectSession(row)];
      }),
    };
  }

  /** `index.search` — one question over the transcript history, scoped to the
   * live runs a reader can jump to.
   *
   * A daemon that cannot answer is `answered: false` with the reason in its
   * state — NEVER an empty success: "no matches" is a claim about the history,
   * and a building projection, an unreachable daemon or a readiness this build
   * does not know have made no such claim (rosetta's own rule, and the reason
   * its `SearchState` exists). The one thing that still refuses is a body
   * fieldd cannot vouch for: that is UNAVAILABLE {state:"malformed"}, the same
   * answer `sessionByNativeId` gives. */
  async search(params: IndexSearchParams): Promise<IndexSearchResult> {
    const health = this.opts.supervisor?.health() ?? ROSETTAD_UNCONFIGURED;
    if (health.phase !== "ready") {
      return unansweredSearch({
        readiness: "unknown",
        detail: `the agent index is ${health.phase}`,
      });
    }
    const capabilities = this.searchCapabilities();
    if (!capabilities.sessionScope) {
      // Unreachable against a pinned pair: `getBody` refuses any protocol but
      // the one fieldd speaks, so a daemon without the session scope never
      // gets this far. Kept because the capability is projected and must not
      // be decoration — if the pin ever moved below 18, the honest answer is
      // that this build cannot ask the question, not a silently unscoped
      // search across every session the index holds.
      return unansweredSearch({
        readiness: "unknown",
        detail: `the agent index speaks protocol ${this.opts.expectedProtocolVersion}, which has no session scope`,
      });
    }

    const scope = [...new Set(params.nativeSessionIds ?? [])].filter((id) => id !== "");
    const scoped = scope.length > 0;
    /** every row this call has seen, by canonical id (the facts lookup's rows
     * and any root a hit made us resolve) — the call's own cache */
    const known = new Map<string, IndexSessionRow>();
    /** the roots the question is scoped to, by canonical id */
    const roots = new Map<string, IndexSessionRow>();
    if (scoped) {
      let byNative: Map<string, IndexSessionRow>;
      try {
        byNative = await this.rowsByNativeId(scope);
      } catch (error) {
        return this.searchFailure(error);
      }
      for (const row of byNative.values()) known.set(row.id, row);
      for (const row of byNative.values()) {
        const root = row.root_session_id === row.id ? row : (known.get(row.root_session_id) ?? row);
        roots.set(root.id, root);
      }
      if (roots.size === 0) return await this.scopeUnknown();
    }

    const limit = params.limit ?? DEFAULT_SEARCH_LIMIT;
    const query = new URLSearchParams({ q: params.q });
    if (scoped) query.set("sessions", [...roots.keys()].join(","));
    query.set("prefix", String(params.prefix ?? true));
    query.set("limit", String(limit));
    if (params.afterMs !== undefined) query.set("after_ts", String(params.afterMs));
    if (params.kind !== undefined) query.set("kind", params.kind);
    // CP-1b — one runtime per request (rosetta-protocol SearchRequest.runtime): a spark searches only the runtimes its
    // Agent Profiles hold, one search each, merged by the caller (the compose plane, version 2; RO-30 asks for several).
    if (params.runtime !== undefined) query.set("runtime", params.runtime);

    let body: unknown;
    try {
      body = await this.getBody(`/api/search?${query.toString()}`);
    } catch (error) {
      return this.searchFailure(error);
    }
    const parsed = IndexSearchResponse.safeParse(body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      this.logger.warn(
        "fieldd.index.search_malformed",
        "The index answered search hits fieldd cannot read",
        { issue: issue === undefined ? "?" : `${issue.path.join(".")}: ${issue.message}` },
      );
      throw new RpcCallError("UNAVAILABLE", "the agent index answered a malformed search", true, {
        service: "index",
        state: "malformed",
      });
    }
    this.noteUnknownFields("search", body, SEARCH_BODY_KEYS);
    const progress = foldSearchProgress(parsed.data.state.progress);
    const state: IndexSearchState = {
      readiness: IndexSearchReadinessSchema.parse(parsed.data.state.readiness),
      ...(progress !== undefined ? { progress } : {}),
    };
    if (!answersSearch(state.readiness)) {
      return unansweredSearch({
        ...state,
        detail: `the index's search projection is ${state.readiness}`,
      });
    }

    // the daemon stopped at its limit, so some sessions may be under-reported
    let clipped = parsed.data.hits.length >= limit;
    // THE WALK IS THE ORDINARY PATH, not an edge: rosetta widens each named
    // root to its delegated children, so hits arrive from sessions the
    // question never named. Every distinct unknown session is resolved —
    // concurrently, in bounded flights, under one deadline for the call —
    // and a walk that stopped early clips the answer rather than dropping
    // hits in silence (AR-5b, the review's probe: 40 hits in, 32 out).
    const deadlineMs = Date.now() + SEARCH_ATTRIBUTION_DEADLINE_MS;
    const unknownSessions = [...new Set(parsed.data.hits.map((hit) => hit.session_id))].filter(
      (id) => !roots.has(id) && !known.has(id),
    );
    if (!(await this.resolveSessions(unknownSessions, known, deadlineMs))) clipped = true;
    const attributed: Array<{
      hit: (typeof parsed.data.hits)[number];
      rootId: string | undefined;
      root: IndexSessionRow | undefined;
    }> = [];
    for (const hit of parsed.data.hits) {
      let rootId: string | undefined = roots.has(hit.session_id) ? hit.session_id : undefined;
      if (rootId === undefined) {
        // the child's own row names its root — a FACT even when the root's
        // row was not fetched; a hit whose row is unknown carries no root at
        // all, never its own id in the root's place (that made a subagent
        // transcript read as top-level)
        rootId = known.get(hit.session_id)?.root_session_id;
        if (rootId === undefined) clipped = true;
        // a scoped question never answers outside its scope — and an answer
        // that dropped a hit for it says so, rather than reading as complete
        if (scoped && (rootId === undefined || !roots.has(rootId))) {
          clipped = true;
          continue;
        }
      }
      const root = rootId === undefined ? undefined : (roots.get(rootId) ?? known.get(rootId));
      attributed.push({ hit, rootId, root });
    }
    // The Peek (GV-D8, 2026-10-08) — a row says where its root ran and which
    // agent ran it: the root row's own columns, and its runtime's kind through
    // the catalog. Display only, so a runtime table that cannot be read costs
    // the agent's name, never the answer.
    const providers = await this.rootProviders(
      attributed.flatMap((entry) => (entry.root === undefined ? [] : [entry.root])),
    );
    const hits = attributed.map(({ hit, rootId, root }): IndexSearchHit => {
      const at = hit.at;
      const provider =
        typeof root?.runtime_id === "string" ? providers.get(root.runtime_id) : undefined;
      return {
        sessionId: hit.session_id,
        ...(rootId !== undefined ? { rootSessionId: rootId } : {}),
        ...(root !== undefined && root.native_session_id !== ""
          ? { nativeSessionId: root.native_session_id }
          : {}),
        ...(root?.title ? { title: root.title } : {}),
        timelineId: hit.timeline_id,
        kind: hit.kind,
        ...(typeof at === "number" ? { at } : {}),
        snippet: hit.snippet,
        ...(root?.cwd ? { cwd: root.cwd } : {}),
        ...(root?.project_id ? { projectId: root.project_id } : {}),
        ...(provider !== undefined ? { provider } : {}),
      };
    });
    return { answered: true, state, hits, clipped };
  }

  /** The catalog agent each root's runtime maps to, by runtime id — read from
   * the runtime table `index.recent` already caches for this daemon
   * generation. A table that cannot be read is no agents at all: the hits
   * still answer, each without its agent's name. */
  private async rootProviders(
    roots: readonly IndexSessionRow[],
  ): Promise<ReadonlyMap<string, string>> {
    if (roots.length === 0) return new Map();
    let table: ReadonlyMap<string, RecentRuntime>;
    try {
      table = await this.recentRuntimeTable(roots);
    } catch (error) {
      this.logger.warn("fieldd.index.search_agents_unread", "Search hits ride without agents", {
        error: error instanceof Error ? error.message : String(error),
      });
      return new Map();
    }
    const providers = new Map<string, string>();
    for (const root of roots) {
      const runtimeId = root.runtime_id;
      if (typeof runtimeId !== "string" || providers.has(runtimeId)) continue;
      const runtime = table.get(runtimeId);
      const provider = runtime === undefined ? undefined : this.catalog.idForKind(runtime.kind);
      if (provider !== undefined) providers.set(runtimeId, provider);
    }
    return providers;
  }

  // ── QL — the empty pane launcher's list ────────────────────────────────

  /** `index.recent` — a folder's past sessions (scope `here`: the rosetta
   * project the pane's folder belongs to) or every project's (`all`, each row
   * saying whether it is here), newest first as rosetta orders them.
   *
   * "Here" is QL-D9: the project whose `root_paths` hold the folder's git root
   * or its worktree group's root (found by the walk rosetta itself does, so a
   * pane in a worktree nobody has run an agent in still finds the repo's
   * sessions); a folder in no repo takes only the project rooted at exactly
   * it (rosetta roots every non-repo cwd's project there, so an ancestor's —
   * home's — is never this folder's). A folder with no project of its own is
   * "here" by folder: the sessions run in it or under it. Readiness and every degraded state
   * are `index.sessions`' own: UNAVAILABLE `{service: "index", state}`. */
  async recent(params: IndexRecentParams): Promise<IndexRecentResult> {
    this.requireReady();
    const limit = params.limit ?? INDEX_RECENT_DEFAULT_LIMIT;
    const cwd = params.cwd === undefined ? undefined : normalizeRoot(params.cwd);
    const spellings = cwd === undefined ? [] : folderSpellings(cwd);
    const inFolder = (row: IndexSessionRow): boolean =>
      spellings.some((folder) => withinFolder(row.cwd, folder));
    const project = cwd === undefined ? undefined : await this.projectFor(spellings);
    const named = project === undefined ? {} : { project: { id: project.id, name: project.name } };

    let rows: IndexSessionRow[];
    if (params.scope === "all") {
      rows = await this.listSessions(`limit=${limit}`);
    } else if (project !== undefined) {
      rows = await this.listSessions(`project=${encodeURIComponent(project.id)}&limit=${limit}`);
    } else if (cwd !== undefined) {
      // no project to ask by: the newest sessions the index will list,
      // filtered by folder — a folder whose sessions are all older than
      // rosetta's list ceiling answers fewer than it holds, never wrong ones
      rows = (await this.listSessions(`limit=${RECENT_SCAN_LIMIT}`)).filter(inFolder);
    } else {
      // no folder: nothing is here
      return { rows: [] };
    }

    const here = (row: IndexSessionRow): boolean =>
      project !== undefined ? row.project_id === project.id : inFolder(row);
    const top = rows.filter((row) => (row.parent_session_id ?? null) === null).slice(0, limit);
    const runtimes = await this.recentRuntimeTable(top);
    const projects =
      params.scope === "all" && top.some((row) => typeof row.project_id === "string")
        ? await this.recentProjectTable()
        : project !== undefined
          ? [project]
          : [];
    const projectNames = new Map(projects.map((p) => [p.id, p.name]));
    // whether each row's folder is still here — a resume into a gone one is
    // refused `missing-cwd`, so the list says so first (one stat per folder)
    const folders = new Map<string, boolean>();
    const exists = (cwd: string): boolean => {
      let held = folders.get(cwd);
      if (held === undefined) {
        held = isDirectory(cwd);
        folders.set(cwd, held);
      }
      return held;
    };
    return {
      rows: top.map((row) => {
        const runtime =
          typeof row.runtime_id === "string" ? runtimes.get(row.runtime_id) : undefined;
        const provider = runtime === undefined ? undefined : this.catalog.idForKind(runtime.kind);
        const projectId = typeof row.project_id === "string" ? row.project_id : undefined;
        const projectName = projectId === undefined ? undefined : projectNames.get(projectId);
        return {
          ...projectSession(row),
          ...(provider !== undefined ? { provider } : {}),
          ...(runtime?.profileId !== undefined ? { profileId: runtime.profileId } : {}),
          ...(typeof row.started_at === "number" ? { startedAt: row.started_at } : {}),
          here: here(row),
          ...(projectId !== undefined && projectName !== undefined
            ? { project: { id: projectId, name: projectName } }
            : {}),
          // a relative cwd names no folder here (it would stat fieldd's own)
          ...(typeof row.cwd === "string" && row.cwd !== ""
            ? { cwdExists: isAbsolute(row.cwd) && exists(row.cwd) }
            : {}),
        };
      }),
      ...named,
    };
  }

  // ── AR-8b — the History room's reads (thinking-ar-history-room.md §3) ───
  //
  // One session's header, a project's panels, one day's hours. Every body is
  // PARSED against the contracts' protocol-26 readers (never cast) and answered
  // as a projection; the readiness and degraded states are the other doors':
  // UNAVAILABLE {service: "index", state}. rosetta's aggregates answer 503 until
  // its canonical projection is published, which is the honest `building`.

  /** `index.session` — one session's header row by rosetta's canonical id:
   * the row (`/api/sessions/{id}`), its runtime's kind as the catalog id and
   * the persona an enrolled root was filed under (`/api/runtimes`), and its
   * project's name (`/api/projects`) — the two tables `index.recent` caches
   * per daemon generation. A session the index does not hold is NOT_FOUND. */
  async session(sessionId: string): Promise<IndexSessionResult> {
    this.requireReady();
    const body = await this.getBody(`/api/sessions/${encodeURIComponent(sessionId)}`, {
      onStatus: (status) =>
        status === 404
          ? new RpcCallError("NOT_FOUND", "the agent index holds no such session", false)
          : undefined,
    });
    const parsed = IndexSessionResponse.safeParse(body);
    if (!parsed.success || parsed.data.session.id !== sessionId) {
      const issue = parsed.success
        ? "session.id: not the session asked for"
        : (() => {
            const first = parsed.error.issues[0];
            return first === undefined ? "?" : `${first.path.join(".")}: ${first.message}`;
          })();
      this.logger.warn(
        "fieldd.index.session_malformed",
        "The index answered a session row fieldd cannot read",
        { issue },
      );
      throw new RpcCallError("UNAVAILABLE", "the agent index answered a malformed session", true, {
        service: "index",
        state: "malformed",
      });
    }
    this.noteUnknownFields("session", body, SESSION_BODY_KEYS);
    const row = parsed.data.session;
    const projectId =
      typeof row.project_id === "string" && row.project_id !== "" ? row.project_id : undefined;
    const [runtimes, project] = await Promise.all([
      this.recentRuntimeTable([row]),
      projectId === undefined ? Promise.resolve(undefined) : this.projectById(projectId),
    ]);
    const runtime = typeof row.runtime_id === "string" ? runtimes.get(row.runtime_id) : undefined;
    const provider = runtime === undefined ? undefined : this.catalog.idForKind(runtime.kind);
    return {
      session: {
        ...projectSession(row),
        ...(projectId !== undefined ? { projectId } : {}),
        ...(provider !== undefined ? { provider } : {}),
        ...(typeof row.started_at === "number" ? { startedAt: row.started_at } : {}),
        ...(typeof row.parent_session_id === "string" && row.parent_session_id !== ""
          ? { parentSessionId: row.parent_session_id }
          : {}),
        ...(runtime?.profileId !== undefined ? { profileId: runtime.profileId } : {}),
        ...(project !== undefined ? { project: { id: project.id, name: project.name } } : {}),
      },
    };
  }

  /** One project by rosetta's id from the cached table, re-read once on a
   * miss (a project the index met since the cache was read). */
  private async projectById(id: string): Promise<IndexProjectRow | undefined> {
    const cached = (await this.recentProjectTable()).find((project) => project.id === id);
    if (cached !== undefined) return cached;
    return (await this.recentProjectTable(RECENT_TABLE_MISS_FLOOR_MS)).find(
      (project) => project.id === id,
    );
  }

  /** `index.project` — a project's panels in one answer (AR-D39 (a)): the
   * heatmap, its decomposition by model and by hour, and the per-session
   * contribution, three GETs in one flight over the same window and timezone.
   * `maxContributionRows` is the DOOR's SP-D13 bound for a tailnet caller —
   * the rows stop there in rosetta's order and the answer says `clipped`; this
   * service knows no principal. `maxAnswerBytes` is the door's item-60 budget
   * for a peer daemon: the rows stop where the encoded answer would pass it.
   * Either cut says how many rows it left out (`omitted`). `sessionIds`
   * (item 398, a merging daemon's ask by id) keeps only those sessions' rows,
   * before either cut; an id this rosetta project does not hold answers no
   * row. */
  async project(params: {
    projectId: string;
    sinceMs?: number | undefined;
    offsetMinutes?: number | undefined;
    maxContributionRows?: number | undefined;
    maxAnswerBytes?: number | undefined;
    sessionIds?: readonly string[] | undefined;
  }): Promise<IndexProjectResult> {
    this.requireReady();
    const base = `/api/projects/${encodeURIComponent(params.projectId)}`;
    const window = [
      ...(params.sinceMs !== undefined ? [`since_ms=${params.sinceMs}`] : []),
      ...(params.offsetMinutes !== undefined ? [`offset_minutes=${params.offsetMinutes}`] : []),
    ];
    const query = window.length > 0 ? `?${window.join("&")}` : "";
    const [heatmap, usage, contribution] = await Promise.all([
      this.aggregate(`${base}/heatmap${query}`, IndexHeatmapResponse, "heatmap"),
      this.aggregate(`${base}/usage${query}`, IndexUsageResponse, "usage"),
      this.aggregate(`${base}/contribution`, IndexContributionResponse, "contribution"),
    ]);
    const askedIds = params.sessionIds === undefined ? undefined : new Set(params.sessionIds);
    const kept =
      askedIds === undefined
        ? contribution.rows
        : contribution.rows.filter((row) => askedIds.has(row.session_id));
    const limit = params.maxContributionRows;
    const rows = limit !== undefined && kept.length > limit ? kept.slice(0, limit) : kept;
    const answer: IndexProjectResult = {
      projectId: params.projectId,
      heatmap: heatmap.days.map((day) => ({ day: day.day, ...usageFigures(day) })),
      usage: {
        models: usage.models.map((model) => ({
          day: model.day,
          model: model.model,
          ...usageFigures(model),
        })),
        hours: usage.hours.map((hour) => ({ hour: hour.hour, ...usageFigures(hour) })),
      },
      contribution: rows.map((row) => ({
        sessionId: row.session_id,
        projectId:
          typeof row.project_id === "string" && row.project_id !== "" ? row.project_id : null,
        commits: row.commits,
        edits: row.edits,
        loc: row.loc,
        messages: row.messages,
        ...usageFigures(row),
      })),
      clipped: false,
    };
    if (params.maxAnswerBytes !== undefined)
      answer.contribution = rowsWithin(answer, params.maxAnswerBytes);
    const omitted = kept.length - answer.contribution.length;
    return omitted > 0 ? { ...answer, clipped: true, omitted } : answer;
  }

  /** `index.projectDay` — one day of a project's hours by model (the heatmap's
   * drill-down). The day is already a calendar day (the contract's refine);
   * a 400 from the daemon is its disagreement, answered as the caller's to fix. */
  async projectDay(params: {
    projectId: string;
    day: string;
    offsetMinutes?: number | undefined;
  }): Promise<IndexProjectDayResult> {
    this.requireReady();
    const query = [
      `day=${encodeURIComponent(params.day)}`,
      ...(params.offsetMinutes !== undefined ? [`offset_minutes=${params.offsetMinutes}`] : []),
    ].join("&");
    const answer = await this.aggregate(
      `/api/projects/${encodeURIComponent(params.projectId)}/usage/day?${query}`,
      IndexDayUsageResponse,
      "day-usage",
      (status) =>
        status === 400
          ? new RpcCallError("PRECONDITION_FAILED", "the agent index refused the day", false)
          : undefined,
    );
    return {
      projectId: params.projectId,
      day: answer.day,
      models: answer.models.map((model) => ({
        hour: model.hour,
        model: model.model,
        tokens: model.tokens,
      })),
    };
  }

  /** TL (docket v9, T4) — `index.activity` from rosettad's own record: every
   * top-level session active in the window with its tree's turns
   * (`GET /api/activity`, protocol 27), the gaps inside a turn longer than
   * `silenceMs` already cut by rosetta, which alone reads transcripts. The
   * agent is joined through the runtime table as `index.session`'s is; a
   * session the daemon withholds before publication, or a cut at the route's
   * limit, makes the answer `partial`, in words. A body fieldd cannot vouch
   * for is `malformed`; a 404 is a daemon without the route (its caller falls
   * back to the catalog's bounds). */
  async activity(params: {
    sinceMs: number;
    untilMs: number;
    sessions?: readonly string[] | undefined;
    silenceMs: number;
  }): Promise<IndexActivityResult> {
    this.requireReady();
    const query = [
      `since_ms=${params.sinceMs}`,
      `until_ms=${params.untilMs}`,
      `gap_ms=${params.silenceMs}`,
      `limit=${ACTIVITY_SESSION_LIMIT}`,
      ...(params.sessions !== undefined && params.sessions.length > 0
        ? [`sessions=${params.sessions.map(encodeURIComponent).join(",")}`]
        : []),
    ].join("&");
    const body = await this.getBody(`/api/activity?${query}`, {
      onStatus: (status) =>
        status === 404
          ? new RpcCallError("NOT_FOUND", "the agent index answers no activity route", false, {
              service: "index",
              state: "no-route",
            })
          : status === 400
            ? new RpcCallError("PRECONDITION_FAILED", "the agent index refused the window", false)
            : undefined,
    });
    const parsed = IndexActivityResponse.safeParse(body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      this.logger.warn(
        "fieldd.index.activity_malformed",
        "The index answered activity fieldd cannot read",
        { issue: issue === undefined ? "?" : `${issue.path.join(".")}: ${issue.message}` },
      );
      throw new RpcCallError("UNAVAILABLE", "the agent index answered malformed activity", true, {
        service: "index",
        state: "malformed",
      });
    }
    this.noteUnknownFields("activity", body, ACTIVITY_BODY_KEYS);
    const answer = parsed.data;
    const runtimes = await this.recentRuntimeTable(answer.sessions.map((entry) => entry.session));
    const withheld = answer.sessions.some((entry) => entry.turns_withheld);
    const detail = answer.truncated
      ? "The agent index listed only the newest sessions of this window."
      : withheld
        ? "The agent index has not read every session of this window yet."
        : undefined;
    return {
      sinceMs: params.sinceMs,
      untilMs: params.untilMs,
      fidelity: "turns",
      partial: answer.truncated || withheld,
      ...(detail !== undefined ? { detail } : {}),
      sessions: answer.sessions.map((entry) => {
        const row = entry.session;
        const runtime =
          typeof row.runtime_id === "string" ? runtimes.get(row.runtime_id) : undefined;
        const provider = runtime === undefined ? undefined : this.catalog.idForKind(runtime.kind);
        const projected = projectSession(row);
        return {
          sessionId: projected.sessionId,
          nativeSessionId: projected.nativeSessionId,
          ...(runtime !== undefined ? { kind: runtime.kind } : {}),
          ...(provider !== undefined ? { provider } : {}),
          ...(typeof row.project_id === "string" && row.project_id !== ""
            ? { projectId: row.project_id }
            : {}),
          ...(projected.cwd !== undefined ? { cwd: projected.cwd } : {}),
          ...(projected.title !== undefined ? { title: projected.title } : {}),
          ...(typeof row.started_at === "number" ? { startedAt: row.started_at } : {}),
          activity: projected.activity,
          // a withheld session's turns are not "none": its bounds stand in
          ...(entry.turns_withheld
            ? {}
            : {
                turns: entry.turns.map((turn) => ({
                  kind: turn.kind,
                  firstAt: turn.first_at,
                  lastAt: turn.last_at,
                  ...(turn.gaps.length > 0
                    ? {
                        silences: turn.gaps.map((gap) => ({
                          fromMs: gap.from_ms,
                          toMs: gap.to_ms,
                        })),
                      }
                    : {}),
                })),
              }),
        };
      }),
    };
  }

  /** 2026-12-22 — what root sessions used and what it costs, over their whole life and in one window, from rosetta's
   * one read (`GET /api/spend`), as rosetta says it: `agent-spend.ts` folds it. At most `AGENT_SPEND.MAX_SESSIONS`
   * named; none named is every session active in the window. */
  async spend(ask: SpendAsk): Promise<IndexSpendResponse> {
    this.requireReady();
    const query = [
      `since_ms=${ask.sinceMs}`,
      ...(ask.untilMs !== undefined ? [`until_ms=${ask.untilMs}`] : []),
      ...(ask.stepMs !== undefined ? [`step_ms=${ask.stepMs}`] : []),
      ...(ask.sessions !== undefined
        ? [`sessions=${ask.sessions.map(encodeURIComponent).join(",")}`]
        : []),
      ...(ask.parts === true ? ["split=kind", "members=true"] : []),
      ...(ask.worked === true ? ["worked=true"] : []),
    ].join("&");
    const path = `/api/spend?${query}`;
    const answer = this.parsed(path, IndexSpendResponse, await this.getBody(path));
    if (answer.sessions.some(({ total }) => total.unpriced_tokens > 0)) this.opts.unpriced?.();
    return answer;
  }

  /** 2026-12-22 — `POST /api/pricing`: a published price file as it came, since its hash covers every byte. The daemon
   * checks it before it uses it. Answers the prices then in use, or the daemon's reason for refusing the file: a
   * refused one changes nothing. */
  async adoptPrices(file: string): Promise<IndexPriceBook | string> {
    this.requireReady();
    const { status, body } = await this.exchange("/api/pricing", { method: "POST", text: file });
    if (status === 200) return this.parsed("/api/pricing", IndexPriceBook, body);
    return errorMessageOf(body) ?? `it answered ${status}`;
  }

  /** 2026-12-22 — what a session's window held at its model's last request, by part, which rosetta reads in the agent's
   * own record when it is asked. The refusal's code tells apart a session the daemon does not hold and a daemon from
   * before the route, which has none. */
  async sessionContext(sessionId: string): Promise<IndexSessionContextResponse> {
    this.requireReady();
    const path = `/api/sessions/${encodeURIComponent(sessionId)}/context`;
    const { status, body } = await this.exchange(path);
    if (status === 200) return this.parsed(path, IndexSessionContextResponse, body);
    if (status !== 404 && status !== 405)
      throw new RpcCallError(
        "UNAVAILABLE",
        `the agent index answered ${status} on ${routeOf(path)}`,
        true,
        { service: "index", state: "error" },
      );
    const { code } = (body as { error?: { code?: unknown } } | undefined)?.error ?? {};
    return { status: "unavailable", reason: code === "not_found" ? "missing" : "unsupported" };
  }

  /** 2026-12-22 — the Agent Profile whose folder a runtime reads (`IndexCatalog.runtimeOf`): `null` for the agent's
   * own folder, undefined while the daemon lists no such runtime. */
  async profileOf(runtimeId: string): Promise<string | null | undefined> {
    const runtime = (await this.recentRuntimeTable([{ runtime_id: runtimeId }])).get(runtimeId);
    return runtime === undefined ? undefined : (runtime.profileId ?? null);
  }

  /** SP-6 — `index.timeline`: one backward page of one session's rows, read
   * from rosetta's `/api/sessions/{id}/timeline` and PROJECTED (`index-timeline.ts`).
   * `limit` is the DOOR's number (a tailnet caller's bound applied there,
   * `tailnet-rows.ts`); `boundedBelow` says the door cut the caller's ask (or
   * its own default) to it, so a page that filled to the limit is `clipped`
   * — there are rows beyond it the cursor reaches. A 404 is NOT_FOUND; a 410
   * (rosetta's `cursor_expired`: the session was rewritten under the cursor) is
   * the caller's to re-read from the head, PRECONDITION_FAILED with
   * `details.reason: "cursor-expired"`; a body fieldd cannot vouch for is
   * `malformed`. */
  async timeline(params: {
    sessionId: string;
    cursor?: string | undefined;
    limit: number;
    boundedBelow: boolean;
  }): Promise<IndexTimelineResult> {
    this.requireReady();
    const query = [
      `limit=${params.limit}`,
      ...(params.cursor !== undefined ? [`cursor=${encodeURIComponent(params.cursor)}`] : []),
    ].join("&");
    const body = await this.getBody(
      `/api/sessions/${encodeURIComponent(params.sessionId)}/timeline?${query}`,
      {
        onStatus: (status) =>
          status === 404
            ? new RpcCallError("NOT_FOUND", "the agent index holds no such session", false)
            : status === 410
              ? new RpcCallError(
                  "PRECONDITION_FAILED",
                  "the session was rewritten under the cursor; read again from the head",
                  false,
                  { service: "index", reason: "cursor-expired" },
                )
              : undefined,
      },
    );
    const parsed = IndexTimelinePageResponse.safeParse(body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      this.logger.warn(
        "fieldd.index.timeline_malformed",
        "The index answered a timeline page fieldd cannot read",
        { issue: issue === undefined ? "?" : `${issue.path.join(".")}: ${issue.message}` },
      );
      throw new RpcCallError("UNAVAILABLE", "the agent index answered a malformed timeline", true, {
        service: "index",
        state: "malformed",
      });
    }
    this.noteUnknownFields("timeline", body, TIMELINE_BODY_KEYS);
    const page = parsed.data;
    return {
      sessionId: params.sessionId,
      entries: page.entries.map(projectTimelineRow),
      nextCursor: page.cursor,
      clipped: params.boundedBelow && page.entries.length >= params.limit,
      watermark: page.watermark,
    };
  }

  /** MA-3a (`draft/thinking-mini-apps.md` v0.2 §4.1; the build plan's 3a, L5 and
   * L13) — one page of this desktop's LIBRARY, rosetta's `GET /api/artifacts`:
   * the newest presentation of each app newest first, or one app's every
   * presentation (`artifactId`, Versions). The ask is spelled as rosetta spells
   * it (`q`, `agent`, `project`, `artifact_id`, `cursor`, `limit`; an absent
   * one is not sent). The page is PARSED (`IndexArtifactPageResponse`), never
   * cast, and comes back in rosetta's spelling: the projection is the caller's
   * (the apps table builds rows from it, the door builds entries), and neither
   * ever spreads it — its `publication.path`, `recovered_from` and `asset.url`
   * are rosetta's and the contracts refuse a row that carries one. A 410
   * (rosetta's `cursor_expired`: an ingest moved the library's revision under
   * the cursor) is PRECONDITION_FAILED `{service:"index", reason:
   * "cursor-expired"}`, the caller's to read again from the head; a 400
   * (rosetta's `bad_request`: a filter past its bound, or a cursor that is not
   * one or was minted for another ask) is PRECONDITION_FAILED `{reason:
   * "bad-filter"}`; a body fieldd cannot vouch for is `malformed`, said at warn
   * once per member path and at debug after. A log line names the route, never
   * the ask (EL7: `q` is the reader's own words). */
  async artifacts(params: IndexArtifactsRead): Promise<IndexArtifactPageResponse> {
    this.requireReady();
    const query = new URLSearchParams();
    if (params.q !== undefined) query.set("q", params.q);
    if (params.agent !== undefined) query.set("agent", params.agent);
    if (params.project !== undefined) query.set("project", params.project);
    if (params.artifactId !== undefined) query.set("artifact_id", params.artifactId);
    if (params.cursor !== undefined) query.set("cursor", params.cursor);
    query.set("limit", String(params.limit));
    const body = await this.getBody(`/api/artifacts?${query}`, {
      onStatus: (status) =>
        status === 410
          ? new RpcCallError(
              "PRECONDITION_FAILED",
              "the library moved under the cursor; read again from the head",
              false,
              { service: "index", reason: "cursor-expired" },
            )
          : status === 400
            ? new RpcCallError(
                "PRECONDITION_FAILED",
                "the agent index refused the library ask's filter or cursor",
                false,
                { service: "index", reason: "bad-filter" },
              )
            : undefined,
    });
    const parsed = IndexArtifactPageResponse.safeParse(body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const member =
        issue === undefined
          ? "?"
          : issue.path.map((part) => (typeof part === "number" ? "*" : String(part))).join(".");
      const fields = {
        issue: issue === undefined ? "?" : `${issue.path.join(".")}: ${issue.message}`,
      };
      const message = "The index answered a library page fieldd cannot read";
      if (this.artifactsMalformedSaid.has(member)) {
        this.logger.debug("fieldd.index.artifacts_malformed", message, fields);
      } else {
        this.artifactsMalformedSaid.add(member);
        this.logger.warn("fieldd.index.artifacts_malformed", message, fields);
      }
      throw new RpcCallError("UNAVAILABLE", "the agent index answered a malformed library", true, {
        service: "index",
        state: "malformed",
      });
    }
    this.noteUnknownFields("artifacts", body, ARTIFACTS_BODY_KEYS);
    return parsed.data;
  }

  /** MA-3f (RO-32, by digest) — rosetta places one captured page in `into`, a folder below its
   * `--export-root`, on the daemon bearer alone. The answer is returned unparsed apart from being
   * rosetta's: the caller holds `page` to the digest it expects and reads `environment` tolerantly
   * (`MadeAppService`). `onStatus` is the caller's, for the refusals it words itself. */
  async exportArtifact(
    sessionId: string,
    publicationId: string,
    request: { into: string },
    onStatus?: (status: number) => RpcCallError | undefined,
  ): Promise<{ page: { path: string; blake3: string; bytes: number }; environment: unknown }> {
    this.requireReady();
    const path = `/api/sessions/${encodeURIComponent(sessionId)}/artifacts/${encodeURIComponent(
      publicationId,
    )}/export`;
    const body = await this.getBody(path, {
      post: request,
      ...(onStatus !== undefined ? { onStatus } : {}),
    });
    return body as { page: { path: string; blake3: string; bytes: number }; environment: unknown };
  }

  /** One aggregate GET, parsed. A 503 is rosetta's "not before canonical
   * publication" (`require_canonical_aggregates`): the honest `building`,
   * retryable. A body the reader cannot vouch for is `malformed`. */
  private async aggregate<T>(
    path: string,
    schema: BodyReader<T>,
    shape: string,
    onStatus?: (status: number) => RpcCallError | undefined,
  ): Promise<T> {
    const body = await this.getBody(path, {
      onStatus: (status) =>
        onStatus?.(status) ??
        (status === 503
          ? new RpcCallError(
              "UNAVAILABLE",
              "the agent index has not published its canonical projection yet",
              true,
              { service: "index", state: "building" },
            )
          : undefined),
    });
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      this.logger.warn(
        "fieldd.index.aggregate_malformed",
        "The index answered project figures fieldd cannot read",
        { shape, issue: issue === undefined ? "?" : `${issue.path.join(".")}: ${issue.message}` },
      );
      throw new RpcCallError("UNAVAILABLE", `the agent index answered a malformed ${shape}`, true, {
        service: "index",
        state: "malformed",
      });
    }
    this.noteUnknownFields(shape, body, Object.keys(schema.shape));
    return parsed.data;
  }

  /** QL-D9 — the rosetta project a folder belongs to, or undefined: in a repo,
   * the project holding its git root or its worktree group's root; outside
   * one, the project rooted at exactly the folder. Tried for the folder as
   * spelled AND as the filesystem resolves it: rosetta files a session under
   * the cwd its agent reported (a resolved path), while a pane reports its
   * shell's (`/tmp` where the agent said `/private/tmp`, `/users/…` on a
   * case-insensitive volume). */
  private async projectFor(spellings: readonly string[]): Promise<IndexProjectRow | undefined> {
    const repos = spellings.flatMap((dir) => {
      const found = repoRoots(dir);
      return found === undefined ? [] : [found.root, found.groupRoot];
    });
    // Outside a repo only the folder's OWN project answers: rosetta makes every
    // non-repo cwd a project rooted at exactly that cwd (`pipeline/src/
    // project.rs` `project`), so an ancestor's project (home's, most often) is
    // another folder's sessions, never this one's. No exact root: the caller
    // falls back to the cwd-prefix filter (QL-D9).
    const roots = repos.length > 0 ? repos : spellings;
    const match = (projects: readonly IndexProjectRow[]): IndexProjectRow | undefined =>
      projects.find((p) => p.root_paths.some((root) => roots.includes(normalizeRoot(root))));
    const cached = match(await this.recentProjectTable());
    if (cached !== undefined) return cached;
    // a miss may be a repo the index met since the cache was read
    return match(await this.recentProjectTable(RECENT_TABLE_MISS_FLOOR_MS));
  }

  /** `/api/projects`, PARSED (the resolution reads every root) and cached for
   * this daemon generation. */
  private async recentProjectTable(
    maxAgeMs = RECENT_TABLE_TTL_MS,
  ): Promise<readonly IndexProjectRow[]> {
    const pid = this.opts.supervisor?.health().pid ?? null;
    const held = this.recentProjects;
    if (held !== null && held.pid === pid && Date.now() - held.at < maxAgeMs) return held.value;
    const body = await this.getBody("/api/projects");
    const parsed = IndexProjectsResponse.safeParse(body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      this.logger.warn(
        "fieldd.index.projects_malformed",
        "The index answered project rows fieldd cannot read",
        { issue: issue === undefined ? "?" : `${issue.path.join(".")}: ${issue.message}` },
      );
      throw new RpcCallError("UNAVAILABLE", "the agent index answered malformed projects", true, {
        service: "index",
        state: "malformed",
      });
    }
    this.noteUnknownFields("projects", body, PROJECTS_BODY_KEYS);
    this.recentProjects = { pid, at: Date.now(), value: parsed.data.projects };
    return parsed.data.projects;
  }

  /** `/api/runtimes` as the join `index.recent` needs — each runtime's kind,
   * and the persona an ENROLLED root was filed under — cached for this daemon
   * generation and re-read once when a row names a runtime it does not hold.
   * Cast like `index.status`' read of the same body: a row that is not what
   * the generated type promises is skipped (its sessions carry no provider),
   * never a refusal of the list. */
  private async recentRuntimeTable(
    rows: readonly Pick<IndexSessionRow, "runtime_id">[],
  ): Promise<ReadonlyMap<string, RecentRuntime>> {
    const wanted = rows.flatMap((row) =>
      typeof row.runtime_id === "string" ? [row.runtime_id] : [],
    );
    if (wanted.length === 0) return new Map();
    const table = await this.readRuntimeTable(RECENT_TABLE_TTL_MS);
    if (wanted.every((id) => table.has(id))) return table;
    return await this.readRuntimeTable(RECENT_TABLE_MISS_FLOOR_MS);
  }

  private async readRuntimeTable(maxAgeMs: number): Promise<ReadonlyMap<string, RecentRuntime>> {
    const pid = this.opts.supervisor?.health().pid ?? null;
    const held = this.recentRuntimes;
    if (held !== null && held.pid === pid && Date.now() - held.at < maxAgeMs) return held.value;
    const { runtimes } = await this.get<RuntimesResponse>("/api/runtimes");
    const table = new Map<string, RecentRuntime>();
    for (const row of Array.isArray(runtimes) ? runtimes : []) {
      if (typeof row?.id !== "string" || typeof row.kind !== "string") continue;
      const profileId =
        typeof row.data_root === "string" && isEnrolledRow(row)
          ? this.lookup(row).profileId
          : undefined;
      const root =
        typeof row.data_root === "string" ? this.onThisMachine(row.data_root) : undefined;
      table.set(row.id, {
        kind: row.kind,
        ...(profileId !== undefined ? { profileId } : {}),
        ...(root !== undefined ? { root } : {}),
      });
    }
    this.recentRuntimes = { pid, at: Date.now(), value: table };
    return table;
  }

  /** A daemon's root as a path on this machine: the layout's `~` form read against the home the daemon scans. */
  private onThisMachine(dataRoot: string): string {
    const home = this.opts.home ?? homedir();
    if (dataRoot === "~") return home;
    return dataRoot.startsWith("~/") ? join(home, dataRoot.slice(2)) : dataRoot;
  }

  /** A scoped question whose live runs the index has never read. A session
   * list carries no readiness, so an empty scope is not yet an answer: ask
   * the daemon, and only a serveable canonical projection whose search
   * readiness answers turns "I know none of these" into an honest
   * answered-and-empty. Anything else stays unanswered and the sheet keeps
   * what it last showed. */
  private async scopeUnknown(): Promise<IndexSearchResult> {
    let health: IndexSearchHealth;
    try {
      health = this.foldSearchHealth(await this.get<StatusResponse>("/api/status"));
    } catch (error) {
      return this.searchFailure(error);
    }
    const answered = health.canonicalReady === true && answersSearch(health.readiness);
    const state: IndexSearchState = {
      readiness: health.readiness ?? "unknown",
      ...(health.canonicalReady !== undefined ? { canonicalReady: health.canonicalReady } : {}),
      ...(health.progress !== undefined ? { progress: health.progress } : {}),
      detail: answered
        ? "none of these sessions are in the history index yet"
        : "the index has not read these sessions yet",
    };
    return { answered, state, hits: [], clipped: false };
  }

  /** A failed leg of a search. A daemon that could not answer is an honest
   * `answered: false`; a body fieldd cannot vouch for is not an answer at all
   * and stays a refusal (as does anything that is not a call failure). The
   * sentence is derived from the STATE, never from the failed URL: a detail
   * built out of the path would carry the reader's own query into a foot, and
   * the origin must never leave fieldd at all (EL7). */
  private searchFailure(error: unknown): IndexSearchResult {
    if (!(error instanceof RpcCallError)) throw error;
    const details = error.details;
    const state =
      typeof details === "object" && details !== null && "state" in details
        ? String((details as { state: unknown }).state)
        : "unreachable";
    if (state === "malformed") throw error;
    const detail =
      state === "unreachable"
        ? "the agent index did not answer"
        : state === "error"
          ? "the agent index refused the question"
          : state === "incompatible"
            ? "the agent index speaks a protocol this build does not"
            : `the agent index is ${state}`;
    return unansweredSearch({ readiness: "unknown", detail });
  }

  /** What this pinned pair can do. Not a negotiation: `getBody` refuses any
   * protocol but the one fieldd speaks, so these are facts about the version
   * in the manifest. */
  private searchCapabilities(): IndexSearchCapabilities {
    const speaks = this.opts.expectedProtocolVersion >= SESSION_SCOPE_PROTOCOL;
    return { sessionScope: speaks, prefix: speaks };
  }

  /** The find sheet's foot, folded from a `/api/status` body. Read
   * TOLERANTLY: this body is cast rather than parsed (nothing destructive
   * hangs off it), so a field that is not what the generated type promises
   * degrades the foot instead of throwing — an unheard-of readiness folds to
   * `unknown`, which does not answer. */
  private foldSearchHealth(status: StatusResponse): IndexSearchHealth {
    const search: unknown = (status as { search?: unknown }).search;
    const readiness = IndexSearchReadinessSchema.parse(
      typeof search === "object" && search !== null
        ? (search as { readiness?: unknown }).readiness
        : undefined,
    );
    const progress = foldSearchProgress(
      typeof search === "object" && search !== null
        ? (search as { progress?: unknown }).progress
        : undefined,
    );
    const canonicalReady: unknown = (status as { canonical_ready?: unknown }).canonical_ready;
    return {
      reachable: true,
      capabilities: this.searchCapabilities(),
      ...(typeof canonicalReady === "boolean" ? { canonicalReady } : {}),
      readiness,
      ...(progress !== undefined ? { progress } : {}),
    };
  }

  /** The rows for a set of native ids, chunked and merged. */
  private async rowsByNativeId(
    nativeSessionIds: readonly string[],
  ): Promise<Map<string, IndexSessionRow>> {
    const wanted = new Set(nativeSessionIds);
    const found = new Map<string, IndexSessionRow>();
    for (let start = 0; start < nativeSessionIds.length; start += SESSION_LOOKUP_CHUNK) {
      const chunk = nativeSessionIds.slice(start, start + SESSION_LOOKUP_CHUNK);
      for (const row of await this.fetchSessionRows(chunk, SESSION_LIST_LIMIT)) {
        // the server reads the parameter as a SELECTOR LIST, so a row is only
        // this ask's if its native id is one the ask actually named
        if (!wanted.has(row.native_session_id)) continue;
        const held = found.get(row.native_session_id);
        // a native id can name a delegated child as well as its root; the row
        // a reader navigates to wins (the rule `sessionByNativeId` decides on)
        const better =
          held === undefined ||
          (held.root_session_id !== held.id && row.root_session_id === row.id);
        if (better) found.set(row.native_session_id, row);
      }
    }
    return found;
  }

  /** `/api/sessions?native_session_id=…` — PARSED, never cast: these rows are
   * the evidence a terminate rides on (AR-4) and the identity a sheet joins
   * on, and a body the reader cannot vouch for is an honest UNAVAILABLE. */
  private async fetchSessionRows(
    nativeSessionIds: readonly string[],
    limit: number,
  ): Promise<IndexSessionRow[]> {
    const selector = encodeURIComponent(nativeSessionIds.join(","));
    return await this.listSessions(`native_session_id=${selector}&limit=${limit}`);
  }

  /** One `/api/sessions?<query>` read, parsed (see `fetchSessionRows`). */
  private async listSessions(query: string): Promise<IndexSessionRow[]> {
    const body = await this.getBody(`/api/sessions?${query}`);
    const parsed = IndexSessionsResponse.safeParse(body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      this.logger.warn(
        "fieldd.index.sessions_malformed",
        "The index answered session rows fieldd cannot read",
        { issue: issue === undefined ? "?" : `${issue.path.join(".")}: ${issue.message}` },
      );
      throw new RpcCallError(
        "UNAVAILABLE",
        "the agent index answered malformed session rows",
        true,
        {
          service: "index",
          state: "malformed",
        },
      );
    }
    this.noteUnknownFields("sessions", body, SESSIONS_BODY_KEYS);
    return parsed.data.sessions;
  }

  /** Resolve every listed session, then each one's root, in bounded
   * concurrent flights until the call's deadline. The budget is the
   * answer's own size (a row and a root per session); false means the walk
   * stopped early and the answer is CLIPPED — under-attributed, never
   * wrong. Two passes and no more: a row names its root and a root names
   * itself, so there is nothing to cycle through. */
  private async resolveSessions(
    ids: readonly string[],
    known: Map<string, IndexSessionRow>,
    deadlineMs: number,
  ): Promise<boolean> {
    const budget = { remaining: ids.length * 2 };
    const fetchAll = async (wanted: readonly string[]): Promise<boolean> => {
      for (let start = 0; start < wanted.length; start += ROOT_LOOKUP_CONCURRENCY) {
        if (Date.now() >= deadlineMs) return false;
        const flight = wanted.slice(start, start + ROOT_LOOKUP_CONCURRENCY);
        await Promise.all(flight.map((id) => this.sessionRow(id, known, budget)));
      }
      return true;
    };
    if (!(await fetchAll(ids))) return false;
    const rootIds = [...new Set(ids.map((id) => known.get(id)?.root_session_id))].filter(
      (id): id is string => id !== undefined && !known.has(id),
    );
    return await fetchAll(rootIds);
  }

  /** One session by canonical id, cached for the call and BOUNDED: an answer
   * full of strangers must not turn one keystroke into hundreds of round
   * trips. Unresolvable is an ANSWER here — the hit rides without a join key
   * and the result says it was clipped — never a refusal: the search itself
   * answered, and this leg only decorates it. */
  private async sessionRow(
    sessionId: string,
    known: Map<string, IndexSessionRow>,
    budget: { remaining: number },
  ): Promise<IndexSessionRow | undefined> {
    const held = known.get(sessionId);
    if (held !== undefined) return held;
    if (budget.remaining <= 0) return undefined;
    budget.remaining -= 1;
    let body: unknown;
    try {
      body = await this.getBody(`/api/sessions/${encodeURIComponent(sessionId)}`);
    } catch {
      // a session the index does not hold answers 404; either way this hit
      // simply carries no root
      return undefined;
    }
    const parsed = IndexSessionResponse.safeParse(body);
    if (!parsed.success || parsed.data.session.id !== sessionId) return undefined;
    known.set(parsed.data.session.id, parsed.data.session);
    return parsed.data.session;
  }

  /** One GET against the daemon's loopback origin — read from the supervisor's
   * STATE here and nowhere else, never handed on. A protocol header that is
   * not ours is the wrong binary (INCOMPATIBLE, not retryable); a body that is
   * not JSON at all is an honest UNAVAILABLE {state:"malformed"}, never a raw
   * SyntaxError out of a door. The body comes back UNPARSED — what to make of
   * it is the caller's (`get` casts; `sessionByNativeId` parses). */
  private async getBody(
    path: string,
    opts: {
      /** AR-8b — a status this read answers in its own words (`index.session`'s
       * 404, an aggregate's 503) before the generic "answered <status>" */
      onStatus?: (status: number) => RpcCallError | undefined;
      /** MA-3f — POST this JSON instead of a GET (the export door alone) */
      post?: unknown;
      /** HR-V2 (vfs-3b, 2026-11-28) — a POST with no body (the reload and the delete doors, S3, S4.1) */
      method?: "POST";
      /** with `method`: the body, as it is */
      text?: string;
      /** HR-V2 (vfs-3b) — answer every status with its body (`exchange`), never throw for one */
      answer?: true;
    } = {},
  ): Promise<unknown> {
    const supervisor = this.opts.supervisor;
    const state = supervisor?.state();
    const origin = state?.origin ?? null;
    if (origin === null) {
      throw new RpcCallError("UNAVAILABLE", "the agent index has no origin yet", true, {
        service: "index",
        state: state?.phase ?? "unconfigured",
      });
    }
    // AR-8b (RO-1) — every route needs the bearer, read in the same tick as the
    // origin so the pair is one generation's (a unit seam may stub a supervisor
    // without credentials: no header, and a daemon that wants one says 401)
    const credentials =
      typeof supervisor?.credentials === "function" ? supervisor.credentials() : null;
    let response: Response;
    try {
      const headers = {
        ...(credentials !== null ? { authorization: credentials.authorization } : {}),
        ...(opts.post !== undefined ? { "content-type": "application/json" } : {}),
      };
      response = await this.fetchFn(`${origin}${path}`, {
        signal: AbortSignal.timeout(this.timeoutMs),
        redirect: "error",
        ...(Object.keys(headers).length > 0 ? { headers } : {}),
        ...(opts.post !== undefined
          ? { method: "POST", body: JSON.stringify(opts.post) }
          : opts.method === "POST"
            ? { method: "POST", ...(opts.text !== undefined ? { body: opts.text } : {}) }
            : {}),
      });
    } catch (error) {
      this.logger.warn("fieldd.index.unreachable", "Index daemon did not answer", {
        route: routeOf(path),
        error: error instanceof Error ? error.message : String(error),
      });
      throw new RpcCallError(
        "UNAVAILABLE",
        `the agent index did not answer ${routeOf(path)}`,
        true,
        {
          service: "index",
          state: "unreachable",
        },
      );
    }
    const version = response.headers.get("x-rosetta-protocol-version");
    if (version !== String(this.opts.expectedProtocolVersion)) {
      throw new RpcCallError(
        "INCOMPATIBLE",
        `index daemon speaks protocol ${version ?? "unknown"}, fieldd expects ${this.opts.expectedProtocolVersion}`,
        false,
        { service: "index", state: "incompatible" },
      );
    }
    if (opts.answer === true) {
      let body: unknown;
      try {
        body = await response.json();
      } catch {
        body = undefined;
      }
      return { status: response.status, body };
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      const own = opts.onStatus?.(response.status);
      if (own !== undefined) throw own;
      if (response.status === 401) {
        // AR-8b — the daemon refused fieldd's own bearer: a generation this
        // fieldd did not start, or a credential lost across a restart. The
        // reason header names which, never the credential.
        this.logger.warn("fieldd.index.unauthorized", "The index daemon refused fieldd's bearer", {
          route: routeOf(path),
          reason: response.headers.get("x-rosetta-auth") ?? "unknown",
        });
      }
      throw new RpcCallError(
        "UNAVAILABLE",
        `the agent index answered ${response.status} on ${routeOf(path)}`,
        true,
        {
          service: "index",
          state: "error",
        },
      );
    }
    try {
      return (await response.json()) as unknown;
    } catch (error) {
      this.logger.warn(
        "fieldd.index.unreadable_body",
        "The index answered a body that is not JSON",
        { route: routeOf(path), error: error instanceof Error ? error.message : String(error) },
      );
      throw new RpcCallError(
        "UNAVAILABLE",
        `the agent index answered an unreadable body on ${routeOf(path)}`,
        true,
        { service: "index", state: "malformed" },
      );
    }
  }

  /** HR-V2 (vfs-3b, 2026-11-28) — one ask whose every status is an answer (the reload's 200, 400, 409 and 503 each
   * mean something, S15.6): the status and the body, `undefined` when it is not JSON. A wrong protocol header and a
   * daemon that does not answer still throw, as every read here does. */
  private async exchange(
    path: string,
    opts: { method?: "POST"; text?: string } = {},
  ): Promise<{ status: number; body: unknown }> {
    return (await this.getBody(path, { ...opts, answer: true })) as {
      status: number;
      body: unknown;
    };
  }

  /** The reads that are CAST, not parsed: the status, the roll call, the
   * runtime rows. Nothing destructive hangs off them — a shape that drifts
   * degrades a projection, and `index.status` is where that shows. The session
   * rows do NOT come through here (AR-4 review; see `sessionByNativeId`). */
  private async get<T>(path: string): Promise<T> {
    return (await this.getBody(path)) as T;
  }

  /** The tolerant reader's logging half at this seam: keys this build has
   * never heard of, said ONCE per shape and key, at debug. Cheap by
   * construction — a Set, and only the ENVELOPE's keys: rosetta's rows are
   * deliberately wider than fieldd's reading of them, so a column fieldd does
   * not read is not drift, and naming it every poll would be noise. */
  private noteUnknownFields(shape: string, body: unknown, known: readonly string[]): void {
    if (typeof body !== "object" || body === null) return;
    const fresh = Object.keys(body).filter(
      (key) => !known.includes(key) && !this.seenUnknownFields.has(`${shape}.${key}`),
    );
    if (fresh.length === 0) return;
    for (const key of fresh) this.seenUnknownFields.add(`${shape}.${key}`);
    this.logger.debug(
      "fieldd.index.unknown_fields",
      "The index answered fields this build does not read",
      { shape, keys: fresh },
    );
  }
}

/** An enrolled runtime carries an ABSOLUTE root (a discovered one, the `~`
 * form) — rosetta's own invariant; `provenance` is the decoration a daemon
 * with the file adds on top, so absence is not "discovered". */
function isEnrolledRow(row: RuntimeRow): boolean {
  return row.provenance === "enrolled" || !row.data_root.startsWith("~");
}

/** A phase neither the supervisor nor rosetta named reads as "unknown"
 * (the contract's tolerant reader). */
function foldPhase(phase: string): IndexPhase {
  return IndexPhaseSchema.parse(phase);
}

// ── AR-5e's folds ────────────────────────────────────────────────────────

/** A search readiness that may carry hits: ready, or behind but consistent.
 * Everything else — building, stale, failed, a word this build has never
 * heard of — is a daemon with NO answer, never an empty one. */
function answersSearch(readiness: IndexSearchReadiness | undefined): boolean {
  return readiness === "ready" || readiness === "catching-up";
}

function unansweredSearch(state: IndexSearchState): IndexSearchResult {
  return { answered: false, state, hits: [], clipped: false };
}

/** rosetta's build progress, narrowed to what a reader shows: the two
 * counters, which must both be finite numbers or there is no progress to show,
 * and (AO-4) the stage History's room names its step by — an unheard-of word
 * folds to `unknown`. */
function foldSearchProgress(value: unknown): IndexSearchBuildProgress | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const done = (value as { documents_done?: unknown }).documents_done;
  const total = (value as { documents_total?: unknown }).documents_total;
  if (typeof done !== "number" || !Number.isFinite(done)) return undefined;
  if (typeof total !== "number" || !Number.isFinite(total)) return undefined;
  const stage: unknown = (value as { stage?: unknown }).stage;
  return {
    done,
    total,
    ...(stage !== undefined ? { stage: IndexSearchBuildStage.parse(stage) } : {}),
  };
}

/** rosetta 0.1.3 — when the runtime's pending sessions open on the daemon's
 * cold attempt, mirrored: a daemon that names none (null, or one that predates
 * the field) sends no course, and a word this build never heard of folds to
 * `unknown` rather than refusing the status it rides in. */
function admissionCourseOf(backfill: RuntimeBackfill): {
  admissionCourse?: IndexAdmissionCourse;
} {
  const course: unknown = backfill.admission_course;
  return course === undefined || course === null
    ? {}
    : { admissionCourse: IndexAdmissionCourseSchema.parse(course) };
}

/** A count or a clock reading from a CAST body, or undefined when the value is
 * not one: AO-4's fields leave it out rather than send it, because a reader
 * refuses a whole status over one field it cannot read. */
function countOf(value: unknown): number | undefined {
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= 0 ? n : undefined;
}

/** AO-4 — when the daemon began serving (epoch ms), when it says so. */
function startedAtOf(daemon: DaemonStatus | null): { startedAt?: number } {
  const at = daemon === null ? undefined : countOf(daemon.started_at);
  return at === undefined ? {} : { startedAt: at };
}

/** IM-1 — what the index keeps on this machine and the memory it holds
 * (rosetta 0.1.9 `DaemonStatus.storage`, `.memory`), mirrored: a block whose
 * figures are not counts is left out, and a daemon that does not measure (one
 * before 0.1.9, or before its first walk lands) has none. */
function footprintOf(daemon: DaemonStatus | null): {
  storage?: IndexStorage;
  memory?: IndexMemory;
} {
  const out: { storage?: IndexStorage; memory?: IndexMemory } = {};
  const storage = daemon?.storage;
  if (storage !== null && storage !== undefined) {
    const recordBytes = countOf(storage.record_bytes);
    const archiveBytes = countOf(storage.archive_bytes);
    const searchBytes = countOf(storage.search_bytes);
    const mediaBytes = countOf(storage.media_bytes);
    const measuredAt = countOf(storage.measured_at);
    if (
      recordBytes !== undefined &&
      archiveBytes !== undefined &&
      searchBytes !== undefined &&
      mediaBytes !== undefined &&
      measuredAt !== undefined
    )
      out.storage = { recordBytes, archiveBytes, searchBytes, mediaBytes, measuredAt };
  }
  const memory = daemon?.memory;
  if (memory !== null && memory !== undefined) {
    const footprintBytes = countOf(memory.footprint_bytes);
    const archiveBytes =
      memory.archive_bytes === null || memory.archive_bytes === undefined
        ? null
        : countOf(memory.archive_bytes);
    if (footprintBytes !== undefined && archiveBytes !== undefined)
      out.memory = { footprintBytes, archiveBytes };
  }
  return out;
}

/** AO-4 — rosetta's per-project fold of the first reading, mirrored: a row
 * whose meters are not counts is left out, and a daemon that predates the fold
 * has none. */
function projectBackfillsOf(daemon: DaemonStatus | null): RosettaProjectBackfill[] {
  const rows: RosettaProjectBackfill[] = [];
  for (const row of daemon?.ingest?.projects ?? []) {
    const sessionsTotal = countOf(row.sessions_total);
    const sessionsDone = countOf(row.sessions_done);
    const bytesTotal = countOf(row.bytes_total);
    const bytesStreamed = countOf(row.bytes_streamed);
    if (
      sessionsTotal === undefined ||
      sessionsDone === undefined ||
      bytesTotal === undefined ||
      bytesStreamed === undefined
    )
      continue;
    rows.push({
      projectId: typeof row.project_id === "string" ? row.project_id : null,
      sessionsTotal,
      sessionsDone,
      bytesTotal,
      bytesStreamed,
    });
  }
  return rows;
}

/** rosetta's session row → the door's answer (AR-5e). The evidence is folded
 * exactly as `sessionByNativeId` folds it — bounds that contradict each other
 * are not evidence — and a display column rosetta sent as null is simply
 * absent rather than an empty string a sheet would draw. */
function projectSession(row: IndexSessionRow): IndexSession {
  const bounds = row.activity;
  const activity =
    bounds !== null && bounds !== undefined && bounds.first_at <= bounds.last_at
      ? { firstAt: bounds.first_at, lastAt: bounds.last_at }
      : null;
  return {
    sessionId: row.id,
    nativeSessionId: row.native_session_id,
    rootSessionId: row.root_session_id,
    ...(row.title ? { title: row.title } : {}),
    ...(row.summary ? { summary: row.summary } : {}),
    ...(row.cwd ? { cwd: row.cwd } : {}),
    ...(typeof row.updated_at === "number" ? { updatedAt: row.updated_at } : {}),
    activity,
    streamState: row.stream_state,
  };
}

// ── QL-D9's folds: which rosetta project a pane's folder belongs to ────────

/** rosetta's `ids::normalize_root`, mirrored: separators to `/`, `.` and empty
 * segments dropped, `..` folded (never above an absolute root), no trailing
 * slash except on a filesystem root. Every `root_paths` entry and session cwd is filed this way,
 * so comparing in any other spelling would miss. */
export function normalizeRoot(path: string): string {
  const portable = path.replaceAll("\\", "/");
  const drive = /^[a-z]:\//i.test(portable) ? portable.slice(0, 2) : "";
  const rest = portable.slice(drive.length);
  const absolute = rest.startsWith("/");
  const parts: string[] = [];
  for (const part of rest.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      const last = parts.at(-1);
      if (last !== undefined && last !== "..") parts.pop();
      else if (!absolute) parts.push(part);
      continue;
    }
    parts.push(part);
  }
  const joined = parts.join("/");
  return absolute ? `${drive}/${joined}` : joined;
}

/** The folder as spelled, and as the filesystem resolves it when that differs
 * (a folder that does not exist has only its spelling). The NATIVE realpath:
 * JS's `realpathSync` resolves symlinks but keeps the input's case, so on a
 * case-insensitive volume (APFS's default) `/users/j/app` stays lowercase and
 * never meets the `/Users/j/app` rosetta filed; the OS's realpath(3) answers
 * the name as stored. */
function folderSpellings(cwd: string): string[] {
  try {
    const real = normalizeRoot(realpathSync.native(cwd));
    return real === cwd ? [cwd] : [cwd, real];
  } catch {
    return [cwd];
  }
}

/** The repository a folder is in, found the way rosetta finds it (its
 * `pipeline/src/project.rs` `find_git_dir` + `common_git_dir`, mirrored, so the
 * two can never disagree about a folder): the nearest ancestor holding `.git`
 * — a directory (a checkout) or a `gitdir:` FILE (a linked worktree, or a
 * submodule) — is the `root`; the `groupRoot` is the checkout every worktree
 * of the repo shares (the common git dir's parent), which is the project's
 * identity. A `.git` file that is not a `gitdir:` line ends the walk with no
 * repo, as rosetta's does. Undefined outside any repo. Reads two small files
 * at most; nothing here is ever answered to a caller. */
export function repoRoots(dir: string): { root: string; groupRoot: string } | undefined {
  let at = normalizeRoot(dir);
  for (;;) {
    const dotGit = join(at, ".git");
    let gitDir: string | undefined;
    let isDir = false;
    try {
      isDir = statSync(dotGit).isDirectory();
    } catch {
      // no `.git` here: keep walking
    }
    if (isDir) {
      gitDir = dotGit;
    } else {
      let text: string | undefined;
      try {
        text = readFileSync(dotGit, "utf8");
      } catch {
        text = undefined;
      }
      if (text !== undefined) {
        const trimmed = text.trim();
        if (!trimmed.startsWith("gitdir:")) return undefined;
        const target = trimmed.slice("gitdir:".length).trim();
        gitDir = isAbsolute(target) ? target : join(at, target);
      }
    }
    if (gitDir !== undefined) {
      return { root: at, groupRoot: normalizeRoot(commonRoot(gitDir) ?? at) };
    }
    const parent = dirname(at);
    if (parent === at) return undefined;
    at = parent;
  }
}

/** The worktree group's root from a git dir's `commondir` (absent for a
 * checkout's own `.git`): the common dir's parent when it is a `.git`, the
 * common dir itself for a bare repository. */
function commonRoot(gitDir: string): string | undefined {
  let text: string;
  try {
    text = readFileSync(join(gitDir, "commondir"), "utf8");
  } catch {
    return undefined;
  }
  const target = text.trim();
  const common = normalizeRoot(isAbsolute(target) ? target : join(gitDir, target));
  return basename(common) === ".git" ? dirname(common) : common;
}

/** `path` is `folder` or somewhere under it (both normalized). */
function withinFolder(path: string | null | undefined, folder: string | undefined): boolean {
  if (typeof path !== "string" || folder === undefined || folder === "") return false;
  const at = normalizeRoot(path);
  if (at === folder) return true;
  return at.startsWith(folder.endsWith("/") ? folder : `${folder}/`);
}
