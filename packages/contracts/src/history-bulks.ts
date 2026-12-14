import { z } from "zod";
import {
  AgentKind,
  AgentProfileSetId,
  AgentProviderId,
  HistoryClearToken,
  IndexClearedFigures,
  IndexStatus,
} from "./agent-index";
import { SparkId } from "./agent-session";
import { UnavailableDetails } from "./errors";
import { IndexLegacyState } from "./index-stores";

// ── HR-V3, HR-V4 (2026-11-26): HISTORY'S BULKS AT THE DOORS (S16). A bulk is one unit of History the person keeps or
// clears on its own: one per agent for what ran in VibeField on This Mac ("Ran in VibeField"), one per agent for what
// was done outside it, once brought in ("From outside VibeField"), one per Agent Profile, and the sparks' own, which is
// cleared only in Settings → Sparks (HR-D17). Each is a store of rosetta's (`index-stores.ts`); a window never reads the
// enrollment record, only these doors. Every clear and both reads are for a desktop window alone, and every clear is
// audited: a plugin, an MCP agent, a phone and a peer are refused (EL7). An older fieldd answers METHOD_NOT_FOUND.
// TS-only: field-native reads none of it. ──

/** A bulk's id, VibeField's own (S15.1): `sparks`, `profile:<Agent Profile set>`, `ran:<agent kind>` (This Mac, ran in
 * VibeField) or `out:<agent kind>` (This Mac, from outside VibeField). Never parsed out of a store's name. */
export const BULK_ID_PATTERN =
  /^(?:sparks|profile:[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?|(?:ran|out):[a-z][a-z0-9-]{0,63})$/;
export const BulkId = z
  .string()
  .regex(BULK_ID_PATTERN, "a bulk is sparks, profile:<set>, ran:<kind> or out:<kind>")
  .transform((id) => id as BulkId);
export type BulkId = "sparks" | `profile:${string}` | `ran:${string}` | `out:${string}`;

/** A bulk id read into its parts, or undefined when it is not one. */
export function bulkIdParts(
  id: string,
):
  | { readonly of: "sparks" }
  | { readonly of: "profile"; readonly set: string }
  | { readonly of: "ran-here" | "outside"; readonly kind: string }
  | undefined {
  if (!BULK_ID_PATTERN.test(id)) return undefined;
  if (id === "sparks") return { of: "sparks" };
  const at = id.indexOf(":");
  const head = id.slice(0, at);
  const rest = id.slice(at + 1);
  if (head === "profile") return { of: "profile", set: rest };
  return { of: head === "ran" ? "ran-here" : "outside", kind: rest };
}

/** The bulk id of a kind of bulk: the inverse of `bulkIdParts`. */
export function bulkIdOf(
  parts:
    | { readonly of: "sparks" }
    | { readonly of: "profile"; readonly set: string }
    | { readonly of: "ran-here" | "outside"; readonly kind: string },
): BulkId {
  if (parts.of === "sparks") return "sparks";
  if (parts.of === "profile") return `profile:${parts.set}`;
  return parts.of === "ran-here" ? `ran:${parts.kind}` : `out:${parts.kind}`;
}

/** What kind of bulk a row is (S16 item 1). A word this build does not know reads `unknown`. */
export const INDEX_BULK_KINDS = ["ran-here", "outside", "profile", "sparks", "unknown"] as const;
export const IndexBulkKind = z.enum(INDEX_BULK_KINDS).catch("unknown");
export type IndexBulkKind = (typeof INDEX_BULK_KINDS)[number];

/** Where a bulk stands (S16 item 1): `waiting` (from outside, not brought in), `reading` (its store builds, or today's
 * index is still being split into stores), `kept`, `clearing`, `unavailable`. A word this build does not know reads
 * `unknown`. */
export const INDEX_BULK_STATES = [
  "waiting",
  "reading",
  "kept",
  "clearing",
  "unavailable",
  "unknown",
] as const;
export const IndexBulkState = z.enum(INDEX_BULK_STATES).catch("unknown");
export type IndexBulkState = (typeof INDEX_BULK_STATES)[number];

/** What an agent's own folder holds before anything is read: rosetta's census, counted without opening a file. */
export const IndexBulkCensus = z
  .object({
    bytes: z.number().int().nonnegative(),
    files: z.number().int().nonnegative(),
    newestModifiedMs: z.number().int().nonnegative(),
  })
  .passthrough();
export type IndexBulkCensus = z.infer<typeof IndexBulkCensus>;

/** One bulk (S16 item 1). `id` is open on this read, so a row of a kind this build does not know still reads.
 * `sessions` and `bytes` are `null` until rosetta measures; `readBytes` is what a `reading` bulk has streamed. This
 * Mac's rows name their agent (`agent`, the catalog id; `agentKind`, rosetta's kind) and its root's `~` form, and an
 * outside row its bring-in (`broughtInAt`) or, while `waiting`, its `census`. A profile's row names its set, label,
 * agents and whether the profile itself was deleted; the sparks' row counts its sparks. */
export const IndexBulk = z
  .object({
    id: z.string().min(1).max(256),
    /** Present for a managed store cleared here. Sparks uses its own read and clear. */
    clearToken: HistoryClearToken.optional(),
    kind: IndexBulkKind,
    state: IndexBulkState,
    sessions: z.number().int().nonnegative().nullable(),
    bytes: z.number().int().nonnegative().nullable(),
    readBytes: z.number().int().nonnegative().nullable().optional(),
    agent: AgentProviderId.optional(),
    agentKind: AgentKind.optional(),
    root: z.string().min(1).optional(),
    broughtInAt: z.string().min(1).optional(),
    census: IndexBulkCensus.optional(),
    profileSet: AgentProfileSetId.optional(),
    label: z.string().min(1).optional(),
    deleted: z.boolean().optional(),
    agents: z.array(AgentProviderId).optional(),
    sparks: z.number().int().nonnegative().optional(),
  })
  .passthrough();
export type IndexBulk = z.infer<typeof IndexBulk>;

/** The split's remnant as History counts it (`StoresResponse.legacy`): kept while sessions no store selects live only
 * there, and cleared with "Clear all of History". */
export const IndexBulksLegacy = z
  .object({
    state: IndexLegacyState,
    bytes: z.number().int().nonnegative().nullable().optional(),
  })
  .passthrough();
export type IndexBulksLegacy = z.infer<typeof IndexBulksLegacy>;

/** HR-V4 (2026-11-27; S16 item 1 as amended): the stores rosetta's list reads `retired` that no bulk of the record
 * names. A lost record leaves them: an outside store whose bring-in was not restored, and the store of a profile
 * deleted with its history kept. Each is still served and readable, so it is still History's: counted here and in
 * `keptBytes`, and removed only by "Clear all of History" (`index.clear`). `bytes` is their sum, `null` while one of
 * them is unmeasured. */
export const IndexBulksRetired = z
  .object({
    stores: z.number().int().nonnegative(),
    bytes: z.number().int().nonnegative().nullable(),
  })
  .passthrough();
export type IndexBulksRetired = z.infer<typeof IndexBulksRetired>;

/** `index.bulks {}` (S16 item 1): `index.manage`, local, idempotent; a desktop window's alone. */
export const IndexBulksParams = z.object({}).passthrough();
export type IndexBulksParams = z.infer<typeof IndexBulksParams>;

export const IndexBulksResult = z
  .object({
    bulks: z.array(IndexBulk),
    clearAllToken: HistoryClearToken.optional(),
    /** Local desktop window only. Free space on the entire volume holding
     * the vault, separate from the History inventory. Omitted on legacy
     * layouts, null when the volume cannot be measured. */
    vaultSpace: z
      .object({
        free: z.number().int().nonnegative(),
        total: z.number().int().positive(),
        low: z.boolean(),
      })
      .refine(({ free, total }) => free <= total)
      .nullable()
      .optional(),
    /** HR (mend, 2026-11-26): everything History keeps on this machine, the sum of every bulk's `bytes`, the sparks'
     * and the remnant's included, and the retired stores' (`retired`, 2026-11-27); `null` while any of them is
     * unmeasured (the page says it is measuring). A bulk `waiting` to be brought in keeps nothing. The door always
     * writes the key: a missing one does not parse. "Nothing to clear" is never read from a 0 here, and the figure
     * Clear all of History asks about is this less the sparks' bulk, which that clear keeps. */
    keptBytes: z.number().int().nonnegative().nullable(),
    legacy: IndexBulksLegacy.nullable().optional(),
    /** `null` when rosetta lists no such store; an answer without the key (an older fieldd's) reads as `null`.
     * Clear all of History is offered also while this holds a store. */
    retired: IndexBulksRetired.nullable().optional(),
  })
  .passthrough();
export type IndexBulksResult = z.infer<typeof IndexBulksResult>;

/** `index.bulks.clear {bulk, clearToken?}` (S16 item 2): `index.manage`, local, NOT idempotent; a desktop window's alone, audited.
 * The bulk's sessions are tombstoned before the record changes, its store is deleted, and a bulk that lives on (This
 * Mac's "ran here", a kept profile) starts again empty; clearing an outside bulk also ends its bring-in. `sparks` is
 * refused here: it has its own door (`compose.sparks.history.clear`). An unknown bulk, and one the record holds no
 * store of, answer NOT_FOUND; the other refusals are HISTORY_CLEAR_REFUSALS'. */
export const IndexBulksClearParams = z
  .object({ bulk: BulkId, clearToken: HistoryClearToken.optional() })
  .passthrough();
export type IndexBulksClearParams = z.infer<typeof IndexBulksClearParams>;

export const IndexBulksClearResult = z
  .object({ cleared: IndexClearedFigures, status: IndexStatus })
  .passthrough();
export type IndexBulksClearResult = z.infer<typeof IndexBulksClearResult>;

/** The clears' honest refusals (S16 items 2, 3, 5, 8; S15.7 step 2). UNAVAILABLE `{service, state}` and retryable,
 * changing nothing: `splitting` (today's index is still being split into stores), `reading` (the bulk's store has not
 * read its root yet, so it cannot say what it holds; or, HR-V4 2026-11-28, the record the clear would publish cannot
 * yet list what it would remove: a source the store takes in by folder is not read now, or a lost record is not
 * seeded yet), `sessions-running` with `remaining` (runs of the bulk are live: a live session would be tombstoned
 * under them), and the Sparks clear's `sparks-running` with `remaining` (a spark's run would not stop).
 * `clear-failed`: it failed before the record changed (the record it would publish refused as a fault among them),
 * and nothing changed. `clearing`, NOT retryable (HR-V4 2026-11-28, S16 items 2, 3 and 8 as amended): the clear
 * is committed (from step 4 on) and did not finish (a publish or a reload that failed, a spark's record not
 * written). fieldd finishes one whose tombs name a store the record still lists at its next ready or boot, and the
 * bulk reads `clearing` until then; one that wrote no tomb (an outside bulk, a Sparks clear whose store listed
 * nothing) is carried by the next publish, and what the Sparks clear left of a spark is finished by the next clear.
 * A bulk's clear, "clear all" or the Sparks clear that changed something never answers `clear-failed`; a profile's
 * end whose publish failed after the record's model ended the profile does (S16 item 5), and the next publish carries
 * it. PRECONDITION_FAILED
 * `{reason}`: `stale-confirmation` (missing or superseded vault review), `sparks-bulk` (the Sparks bulk asked of History's door) and `clear-its-bulk` (`index.retire` of a kind's
 * own root: the way out is clearing its bulk). */
export const HISTORY_CLEAR_REFUSALS = {
  SERVICE_INDEX: "index",
  SERVICE_COMPOSE: "compose",
  STATE_SPLITTING: "splitting",
  STATE_READING: "reading",
  STATE_SESSIONS_RUNNING: "sessions-running",
  STATE_SPARKS_RUNNING: "sparks-running",
  STATE_CLEAR_FAILED: "clear-failed",
  STATE_CLEARING: "clearing",
  REASON_STALE_CONFIRMATION: "stale-confirmation",
  REASON_SPARKS_BULK: "sparks-bulk",
  REASON_CLEAR_ITS_BULK: "clear-its-bulk",
} as const;

/** UNAVAILABLE's details for a clear refused: `remaining` counts the runs still live (`sessions-running`,
 * `sparks-running`). HR-V4 (2026-11-27, S16 item 8 as amended): the Sparks clear's `sparks-running` also counts
 * `sparks`, the sparks with a run that would not stop, each spark once, a crew's run in a spark's folder counted under
 * that spark. Optional on the wire: a reader that gets none says `remaining`. */
export const HistoryClearUnavailableDetails = UnavailableDetails.extend({
  remaining: z.number().int().nonnegative().optional(),
  sparks: z.number().int().nonnegative().optional(),
});
export type HistoryClearUnavailableDetails = z.infer<typeof HistoryClearUnavailableDetails>;

/** PRECONDITION_FAILED's details for a clear or a retire refused: the reason, OPEN. */
export const HistoryClearPreconditionDetails = z
  .object({ reason: z.string().min(1) })
  .passthrough();
export type HistoryClearPreconditionDetails = z.infer<typeof HistoryClearPreconditionDetails>;

// ── the sparks' own bulk, in Settings → Sparks (S16 items 7, 8; HR-D17, HR-D18, HR-D27) ──

/** One spark's share of the Sparks bulk: its conversations (the sparks store's sessions whose working folder is under
 * the spark's folder), when it was last active, and their bytes (`null` when rosetta gives none). */
export const ComposeSparkHistoryRow = z
  .object({
    id: SparkId,
    conversations: z.number().int().nonnegative(),
    lastActiveAt: z.number().int().nonnegative().nullable().optional(),
    bytes: z.number().int().nonnegative().nullable(),
  })
  .passthrough();
export type ComposeSparkHistoryRow = z.infer<typeof ComposeSparkHistoryRow>;

/** A count of the Sparks bulk: sparks, their conversations, their bytes (`null` when rosetta gives none). */
export const ComposeSparkHistoryCount = z
  .object({
    sparks: z.number().int().nonnegative(),
    conversations: z.number().int().nonnegative(),
    bytes: z.number().int().nonnegative().nullable(),
  })
  .passthrough();
export type ComposeSparkHistoryCount = z.infer<typeof ComposeSparkHistoryCount>;

/** `compose.sparks.history {}` (S16 item 7): `index.manage`, local, idempotent; a desktop window's alone. (HR, mend of
 * 2026-11-26: it rode `sparks.use`, which the phone's preset holds; `index.manage` is in no tailnet preset and no
 * plugin table, so a phone fails the scope check before the handler, whose own refusal stays.) `sparks` are the
 * sparks that exist, `deleted` what sparks you deleted left in the bulk (kept until the bulk is cleared, HR-D18), and
 * `total` the whole. Names and faces come from `compose.sparks.list`. `clearedAt`: when spark history was last
 * cleared, `null` when never. */
export const ComposeSparksHistoryParams = z.object({}).passthrough();
export type ComposeSparksHistoryParams = z.infer<typeof ComposeSparksHistoryParams>;

export const ComposeSparksHistoryResult = z
  .object({
    state: IndexBulkState,
    clearToken: HistoryClearToken.optional(),
    sparks: z.array(ComposeSparkHistoryRow),
    deleted: ComposeSparkHistoryCount,
    total: ComposeSparkHistoryCount,
    /** HR (mend, 2026-11-26): epoch milliseconds, as `lastActiveAt` is; the reader still takes an ISO string. A
     * spark's own `historyClearedAt` (ISO, `compose.ts`) is another field. */
    clearedAt: z
      .union([z.string().min(1), z.number().int().nonnegative()])
      .nullable()
      .optional(),
  })
  .passthrough();
export type ComposeSparksHistoryResult = z.infer<typeof ComposeSparksHistoryResult>;

/** `compose.sparks.history.clear {clearToken?}` (S16 item 8): `index.manage`, local, NOT idempotent; a desktop window's alone,
 * audited. (HR, mend of 2026-11-26: it rode `sparks.use`, the phone's; a door that deletes is held by the window's own
 * scope, and the handler's refusals stay as the second wall.)
 *
 * In order, as fieldd runs it (HR-V4, 2026-11-28; the comment gave an earlier order): it refuses `splitting` and
 * `reading`, and tries the record it would publish before it stops anything, with no condition (S15.7 as amended,
 * 2026-11-28: a refusal there answers as every clear's try does and stops no run; with no sparks store in the record
 * the try answers that the record holds no store of the bulk, and the clear is refused `reading`, since there is no
 * store to read). Then it waits, for a bounded time, for the sparks' wakes under way;
 * stops every live run of the sparks; reads what the sparks store holds and looks at the sparks' runs once more;
 * tries the record again with what it would tombstone; tombstones what the store holds with the sparks' live marks.
 * Then, before the record changes, it moves each spark's run files aside (keeping `kept.json`) and for each spark
 * drops its `session` and sets `historyClearedAt` to the time of the tombs, in one signed write. Then it clears and
 * applies; deletes, through the delete door and with no tomb, every older generation of the sparks' store rosetta
 * lists retired (2026-11-28), its figures joining `cleared`; and removes the files it moved aside. Nothing else of a
 * spark's record, and neither its home nor its kept record, is touched.
 *
 * Refused, changing nothing (HISTORY_CLEAR_REFUSALS): `splitting`; `reading`; and `sparks-running` with `remaining`
 * (the runs, or the wakes) and `sparks` (the sparks that hold them), when a wake does not answer in its time, a run
 * will not stop, or a run began while the clear was at work. A failure before the tombs answers `clear-failed` and
 * changed nothing. From the tombs on the clear is committed: one that does not finish (its record did not reach
 * History, a spark's record could not be written, a spark's lines were left in place) answers `clearing` of `index`,
 * NOT retryable (2026-11-28; it answered `clear-failed` or `records-unreadable` of `compose`), with the sparks'
 * sessions already dropped where their records were written. It is finished at the next ready; lines left in place
 * after the record was published are moved by the next Sparks clear.
 *
 * A sparks store that lists nothing, with no live mark of the sparks' (after any Sparks clear, until a spark talks
 * again), is tombstoned with nothing: no tomb is written, so nothing commits the clear and nothing is left for the
 * next ready to finish (2026-11-28). At the same point each spark's record is written first, and its run files are
 * moved aside only once its record is written: a spark whose record could not be written keeps its session and its
 * lines together, the record is published all the same (no tomb names a session a spark could revive), and the
 * clear answers `clearing`; the next Sparks clear finishes that spark. With the sparks unread it writes and moves
 * nothing, publishes nothing, and answers `clear-failed`. */
export const ComposeSparksHistoryClearParams = z
  .object({ clearToken: HistoryClearToken.optional() })
  .passthrough();
export type ComposeSparksHistoryClearParams = z.infer<typeof ComposeSparksHistoryClearParams>;

export const ComposeSparksHistoryClearResult = z
  .object({
    cleared: z
      .object({
        conversations: z.number().int().nonnegative(),
        bytes: z.number().int().nonnegative().nullable(),
      })
      .passthrough(),
    /** the sparks whose history was cleared */
    sparks: z.number().int().nonnegative(),
    /** the spark runs it stopped */
    stopped: z.number().int().nonnegative(),
  })
  .passthrough();
export type ComposeSparksHistoryClearResult = z.infer<typeof ComposeSparksHistoryClearResult>;
