import type {
  ComposeSparkHistoryCount,
  ComposeSparksHistoryResult,
  SparkSummary,
} from "@vibefield/contracts";
import { HISTORY_CLEAR_REFUSALS } from "@vibefield/contracts";
import { formatBytes } from "../format/bytes";

// SETTINGS → SPARKS, ITS ONE MODEL (track HR, HR-V4; HR-D17, HR-D18, HR-D27 ruled 2026-11-26; DESIGN.md §8
// "Settings → Sparks"; SEAMS S16 items 7 and 8). Pure: from `compose.sparks.history` (what the Sparks bulk keeps, per
// spark and for the sparks you deleted) and `compose.sparks.list` (each spark's name and face, and whether it is at
// work), every row and every sentence the page says. A spark's size stands only where History says it without a scan
// (Q12): a `null` is no size, never "0". A spark's last activity is "now" while it is at work or within a minute of
// its last line, then "today", "yesterday" or the day ("Nov 20"), as Settings says a last use (Q7, Q33).

/** How many spark rows stand before the rest fold under one row. */
export const SPARKS_SHOWN = 3;

/** "now" holds for a minute after a spark's last line (Q33, ruled at its lean). */
const NOW_FOR_MS = 60_000;

/** A spark's last activity, as Settings says a last use. */
export function lastActiveWords(at: number, atWork: boolean, now: number): string {
  if (atWork || now - at < NOW_FOR_MS) return "now";
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  if (at >= startOfToday.getTime()) return "today";
  if (at >= startOfToday.getTime() - 86_400_000) return "yesterday";
  return new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

const count = (n: number, one: string, many: string): string =>
  `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

const sizeOf = (bytes: number | null | undefined): string | null =>
  bytes === null || bytes === undefined ? null : formatBytes(bytes);

/** One spark's row: its face, its name over what it keeps, its size at the end where History says it. */
export interface SparkHistoryRowModel {
  readonly id: string;
  readonly name: string;
  readonly seed: number;
  readonly line: string;
  readonly size: string | null;
}

export interface SparksPageModel {
  /** the total over the rows: "14 sparks · 212 conversations · 640 MB", or "Measuring…" while History reads */
  readonly total: string;
  /** the first three rows, the last active first */
  readonly shown: readonly SparkHistoryRowModel[];
  /** the rest, folded under one row: "11 more sparks" and their size together where every one is said */
  readonly folded: {
    readonly rows: readonly SparkHistoryRowModel[];
    readonly title: string;
    readonly size: string | null;
  } | null;
  /** the sparks you deleted, on one row; null when they left nothing */
  readonly deleted: {
    readonly title: string;
    readonly line: string;
    readonly size: string | null;
  } | null;
  /** nothing is kept: the page says so, and Clear spark history… is off */
  readonly empty: boolean;
  /** Clear spark history…'s question, its lines in order */
  readonly question: readonly string[];
}

export const SPARKS_WORDS = {
  title: "Conversations",
  line: "Every spark's conversations with you, kept on this Mac apart from the rest of History.",
  act: "Clear spark history…",
  confirm: "Clear spark history",
  note: "They also show in History, under each spark's folder.",
  empty: "No spark conversations are kept on this Mac.",
  unread: "Couldn't read spark history.",
  measuring: "Measuring…",
  atWork: "Sparks at work stop first.",
  /** a clear refused (Settings → History's words, Q7) */
  stale: "History changed. Review it again before clearing.",
  failed: "Couldn't clear. Nothing was removed.",
  reading: "History is still reading this. You can clear it when it's done.",
  /** a spark that would not stop (Q33); ‹N› counts the sparks, from the refusal's `sparks` (see `refusalWords`) */
  wouldNotStop: (n: number) =>
    n === 1
      ? "Couldn't stop 1 spark. Nothing was removed."
      : `Couldn't stop ${n.toLocaleString("en-US")} sparks. Nothing was removed.`,
} as const;

function totalWords(total: ComposeSparkHistoryCount): string {
  const parts = [
    count(total.sparks, "spark", "sparks"),
    count(total.conversations, "conversation", "conversations"),
  ];
  const size = sizeOf(total.bytes);
  return (size === null ? parts : [...parts, size]).join(" · ");
}

/** The page, from the two answers. `sparks`: the list's summaries, by which a row is named and faced; a spark the
 * list does not name (one deleted since) is no row of its own. */
export function sparksPageOf(
  history: ComposeSparksHistoryResult,
  sparks: readonly SparkSummary[],
  now: number,
): SparksPageModel {
  const byId = new Map(sparks.map((spark) => [spark.id, spark] as const));
  const rows = history.sparks
    .flatMap((row) => {
      const spark = byId.get(row.id);
      return spark === undefined ? [] : [{ row, spark }];
    })
    .sort((a, b) => (b.row.lastActiveAt ?? -1) - (a.row.lastActiveAt ?? -1))
    .map(({ row, spark }): SparkHistoryRowModel => {
      const atWork = spark.session?.live === true;
      const last =
        row.lastActiveAt === null || row.lastActiveAt === undefined
          ? atWork
            ? "now"
            : null
          : lastActiveWords(row.lastActiveAt, atWork, now);
      const kept = count(row.conversations, "conversation", "conversations");
      return {
        id: row.id,
        name: spark.name,
        seed: spark.face.seed,
        line: last === null ? kept : `${kept} · last active ${last}`,
        size: sizeOf(row.bytes),
      };
    });
  const rest = rows.slice(SPARKS_SHOWN);
  const restBytes = history.sparks
    .filter((row) => rest.some((shown) => shown.id === row.id))
    .map((row) => row.bytes);
  const deleted = history.deleted;
  const total = history.total;
  const atWork = sparks.some((spark) => spark.session?.live === true);
  const all = count(total.conversations, "conversation", "conversations");
  const size = sizeOf(total.bytes);
  return {
    total: history.state === "reading" ? SPARKS_WORDS.measuring : totalWords(total),
    shown: rows.slice(0, SPARKS_SHOWN),
    folded:
      rest.length === 0
        ? null
        : {
            rows: rest,
            title: `${count(rest.length, "more spark", "more sparks")}`,
            size: restBytes.every((bytes) => bytes !== null)
              ? formatBytes(restBytes.reduce<number>((sum, bytes) => sum + (bytes ?? 0), 0))
              : null,
          },
    deleted:
      deleted.sparks === 0 && deleted.conversations === 0
        ? null
        : {
            title: `${count(deleted.sparks, "spark", "sparks")} you deleted`,
            line: `${count(deleted.conversations, "conversation", "conversations")}, kept until you clear spark history`,
            size: sizeOf(deleted.bytes),
          },
    empty: total.conversations === 0,
    question: [
      "Clear every spark's conversations?",
      `All ${all}${size === null ? "" : ` (${size})`} leave VibeField, the ones from sparks you deleted included.`,
      `Your ${count(total.sparks, "spark stays", "sparks stay")}, with their names, faces and folders. Each starts a new conversation the next time you message it. Your agents' own files stay where they are.`,
      ...(atWork ? [SPARKS_WORDS.atWork] : []),
    ],
  };
}

/** The page reads again this often while it is open, and sooner while History reads or finishes a clear (2 s, as
 * Settings → History asks `index.bulks`; HR-V4, mend of 2026-11-28). */
export const SPARKS_ASK_EVERY_MS = 5_000;
export const SPARKS_ASK_SOON_MS = 2_000;

/** When the page asks again after an answer: soon while the Sparks bulk reads or clears, else at its pace. */
export function sparksAskAfter(state: ComposeSparksHistoryResult["state"] | null): number {
  return state === "reading" || state === "clearing" ? SPARKS_ASK_SOON_MS : SPARKS_ASK_EVERY_MS;
}

/** A clear refused, in the page's words (S16 item 8; HISTORY_CLEAR_REFUSALS), read structurally as every refusal
 * fieldd throws is: a spark that would not stop says how many sparks (the refusal's `sparks`; from a fieldd that sends
 * none, its `remaining`, which counts runs), a History still reading says to wait, anything else is a clear that
 * failed. `null`: not refused. A clear answered `clearing` committed (its tombs stand) and finishes on its own; the
 * page keeps its pill's "Clearing…" and reads again until the bulk no longer says so (S16 items 2, 3, 8 as amended
 * 2026-11-28), and never says it failed. */
export function refusalWords(cause: unknown): string | null {
  const error = cause as {
    kind?: unknown;
    details?: {
      reason?: unknown;
      service?: unknown;
      state?: unknown;
      remaining?: unknown;
      sparks?: unknown;
    };
  } | null;
  if (
    error?.kind === "PRECONDITION_FAILED" &&
    error.details?.reason === HISTORY_CLEAR_REFUSALS.REASON_STALE_CONFIRMATION
  )
    return SPARKS_WORDS.stale;
  if (error?.kind === "UNAVAILABLE") {
    const state = error.details?.state;
    if (state === "clearing") return null;
    if (state === "sparks-running") {
      const sparks = error.details?.sparks;
      const remaining = error.details?.remaining;
      const n =
        typeof sparks === "number" && sparks > 0
          ? sparks
          : typeof remaining === "number" && remaining > 0
            ? remaining
            : 1;
      return SPARKS_WORDS.wouldNotStop(n);
    }
    if (state === "splitting" || state === "reading") return SPARKS_WORDS.reading;
  }
  return SPARKS_WORDS.failed;
}
