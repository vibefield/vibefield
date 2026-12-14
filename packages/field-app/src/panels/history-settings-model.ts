import type { IndexBulk, IndexBulksResult } from "@vibefield/contracts";
import { HISTORY_CLEAR_REFUSALS } from "@vibefield/contracts";
import { formatBytes } from "../format/bytes";
import { lastUsedWords } from "../setup/history-consent";
import { HISTORY_WORDS, listWords } from "../setup/history-words";

// SETTINGS → HISTORY, ITS ONE MODEL (track HR, HR-V3 and HR-V4; HR-D8, HR-D14, HR-D15, HR-D17, HR-D24, HR-D25 ruled
// 2026-11-26; DESIGN.md §8 "Settings → History"; SEAMS S16 items 1 to 4). Pure: from `index.bulks` and the agent
// catalog's labels, every section, row and sentence the page says. Four sections in order: This Mac (each agent's two
// kinds, Ran in VibeField and From outside VibeField, each measured and cleared on its own; Bring in once, then only
// Clear…), Agent Profiles (one row per profile, Clear…), Sparks (listed, no clear: their own page), and On this Mac
// (Clear all of History…, which never touches the sparks). Every figure is History's; none is guessed.

/** A clear, asked once in the page: what it clears and its question's lines. */
export interface ClearAsk {
  readonly bulk: string;
  readonly lines: readonly string[];
}

/** One kind of an agent's history, a row under the agent's head. */
export interface KindRow {
  readonly bulk: string;
  readonly kind: "ran-here" | "outside";
  /** "Ran in VibeField" or "From outside VibeField" */
  readonly name: string;
  readonly facts: string;
  /** "Nothing yet": the row in the tertiary ink */
  readonly quiet: boolean;
  /** Clear… (its question), Bring in (its rosetta kind), Bringing in… while the agent is being brought in, or none */
  readonly act:
    | { readonly kind: "clear"; readonly ask: ClearAsk }
    | { readonly kind: "bring-in"; readonly agentKind: string; readonly running: boolean }
    | null;
}

export interface AgentBlock {
  /** the catalog id, for its mark */
  readonly agent: string;
  readonly label: string;
  /** where it lives, `~/.claude` */
  readonly root: string | null;
  readonly kinds: readonly KindRow[];
}

export interface ProfileRow {
  readonly bulk: string;
  readonly label: string;
  readonly line: string;
  readonly ask: ClearAsk | null;
}

export interface HistorySettingsModel {
  /** The drive is shared with other data. Never derive a History size or a
   * cleanup estimate from its occupied bytes. */
  readonly vault: { readonly summary: string; readonly low: boolean } | null;
  /** This Mac: its agents, none at all, or History could not say its kinds */
  readonly thisMac:
    | { readonly kind: "agents"; readonly blocks: readonly AgentBlock[] }
    | { readonly kind: "none" }
    | { readonly kind: "unavailable" };
  /** Agent Profiles: empty draws no section */
  readonly profiles: readonly ProfileRow[];
  /** Sparks' one row; its act opens Settings → Sparks while it can be read. `line` is null where the title alone
   * stands (nothing kept: the page's own sentence in place of its two figure lines) */
  readonly sparks: {
    readonly title: string;
    readonly line: string | null;
    readonly open: boolean;
  } | null;
  /** Clear all of History…: offered while a bulk other than the sparks' holds a session, or the remnant stands */
  readonly clearAll: ClearAsk | null;
}

export const HISTORY_SETTINGS_WORDS = {
  description: "What History keeps on this Mac, and what it brings in.",
  vault: "Vault drive",
  vaultLow: "Space is low. Review the sizes below to choose which sessions to clear.",
  vaultUnknown: "Free space unavailable",
  thisMac: "This Mac",
  thisMacLine:
    "What you run in VibeField is kept in History. Sessions from outside VibeField come in when you bring them in.",
  profiles: "Agent Profiles",
  profilesLine: "A profile's sessions are kept while the profile exists.",
  sparks: "Sparks",
  sparksLine: "Their conversations are kept apart. Nothing on this page clears them.",
  sparksSettings: "Sparks settings",
  /** the Sparks row when no spark conversation is kept: Settings → Sparks' own sentence (2026-11-27) */
  sparksNone: "No spark conversations are kept on this Mac.",
  /** the Sparks row's title when no spark is left and the sparks you deleted still keep conversations (§M's lean,
   * waiting on a ruling) */
  sparksDeleted: "Deleted sparks' conversations",
  onThisMac: "On this Mac",
  onThisMacLine: "Everything History keeps here. Your agents' own files are not part of it.",
  clearAll: "Clear all of History…",
  clearAllConfirm: "Clear History",
  clear: "Clear…",
  confirm: "Clear",
  nothingYet: "Nothing yet",
  measuring: "Measuring…",
  notAvailable: "Not available right now.",
  unavailable: "History isn't available right now.",
  none: "No past sessions on this Mac yet. New ones appear in History as you work.",
  /** a clear refused (Q7): said under its section in the attention ink, nothing removed */
  stale: "History changed. Review it again before clearing.",
  failed: "Couldn't clear. Nothing was removed.",
  reading: "History is still reading this. You can clear it when it's done.",
  running: (n: number) =>
    `${n.toLocaleString("en-US")} ${n === 1 ? "session is" : "sessions are"} still running here. Stop them, then clear.`,
} as const;

const sessionsWords = (n: number): string =>
  `${n.toLocaleString("en-US")} ${n === 1 ? "session" : "sessions"}`;

/** "1,842 sessions · 4.1 GB", or the count alone where the size is not said. */
function figures(sessions: number, bytes: number | null): string {
  return bytes === null
    ? sessionsWords(sessions)
    : `${sessionsWords(sessions)} · ${formatBytes(bytes)}`;
}

/** "312 sessions (1.2 GB)", inside a question. */
function copyOf(sessions: number | null, bytes: number | null): string {
  if (sessions === null) return bytes === null ? "" : ` (${formatBytes(bytes)})`;
  return bytes === null
    ? ` of ${sessionsWords(sessions)}`
    : ` of ${sessionsWords(sessions)} (${formatBytes(bytes)})`;
}

/** "Nov 26", as Settings says a day. */
function dayWords(iso: string): string | null {
  const at = Date.parse(iso);
  return Number.isNaN(at)
    ? null
    : new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** A kind's state that History reads its figures in. */
const measured = (bulk: IndexBulk): boolean => bulk.state === "kept" || bulk.state === "clearing";
/** A kind History is clearing: its figures stand and nothing is offered on it until the clear settles (HR-V4, mend of
 * 2026-11-28; another window's clear, or this page reopened while one finishes, S16 items 2, 3, 8 as amended). */
const clearingNow = (bulk: IndexBulk): boolean => bulk.state === "clearing";
/** A kind's state History cannot read just now (Q33): its name stays, its facts say so, no act. */
const unreadable = (bulk: IndexBulk): boolean =>
  bulk.state === "unavailable" || bulk.state === "unknown";

function importingWords(bulk: IndexBulk): string {
  return bulk.readBytes !== null && bulk.readBytes !== undefined && bulk.readBytes > 0
    ? `Importing · ${formatBytes(bulk.readBytes)} read`
    : "Importing…";
}

function ranHereRow(bulk: IndexBulk | undefined, label: string, agentKind: string): KindRow {
  const base = {
    bulk: bulk?.id ?? `ran:${agentKind}`,
    kind: "ran-here" as const,
    name: HISTORY_WORDS.ranHere,
  };
  if (bulk === undefined)
    return { ...base, facts: HISTORY_SETTINGS_WORDS.nothingYet, quiet: true, act: null };
  if (unreadable(bulk))
    return { ...base, facts: HISTORY_SETTINGS_WORDS.notAvailable, quiet: false, act: null };
  if (bulk.state === "reading")
    return { ...base, facts: importingWords(bulk), quiet: false, act: null };
  if (bulk.sessions === null)
    return { ...base, facts: HISTORY_SETTINGS_WORDS.measuring, quiet: false, act: null };
  if (bulk.sessions === 0)
    return { ...base, facts: HISTORY_SETTINGS_WORDS.nothingYet, quiet: true, act: null };
  if (clearingNow(bulk))
    return { ...base, facts: figures(bulk.sessions, bulk.bytes), quiet: false, act: null };
  return {
    ...base,
    facts: figures(bulk.sessions, bulk.bytes),
    quiet: false,
    act: {
      kind: "clear",
      ask: {
        bulk: bulk.id,
        lines: [
          `Clear the ${label} sessions you ran in VibeField?`,
          `History's copy${copyOf(bulk.sessions, bulk.bytes)} is removed. A session comes back, whole, the next time it runs here.`,
          `${label}'s own files stay where they are. Your phone drops its copies the next time it reaches this Mac.`,
        ],
      },
    },
  };
}

function outsideRow(bulk: IndexBulk, label: string, agentKind: string, now: number): KindRow {
  const base = {
    bulk: bulk.id,
    kind: "outside" as const,
    name: HISTORY_WORDS.outside,
    quiet: false,
  };
  if (unreadable(bulk)) return { ...base, facts: HISTORY_SETTINGS_WORDS.notAvailable, act: null };
  if (bulk.state === "waiting") {
    const census = bulk.census;
    return {
      ...base,
      facts:
        census === undefined
          ? HISTORY_SETTINGS_WORDS.measuring
          : `${formatBytes(census.bytes)} on this Mac · last used ${lastUsedWords(census.newestModifiedMs, now)}`,
      act: { kind: "bring-in", agentKind, running: false },
    };
  }
  // brought in, and its store still reads what it brought: Bringing in… until the agent is in (HD-7, HR-D8)
  if (bulk.state === "reading")
    return {
      ...base,
      facts: importingWords(bulk),
      act: { kind: "bring-in", agentKind, running: true },
    };
  if (bulk.sessions === null)
    return { ...base, facts: HISTORY_SETTINGS_WORDS.measuring, act: null };
  const day = bulk.broughtInAt === undefined ? null : dayWords(bulk.broughtInAt);
  const facts = `${figures(bulk.sessions, bulk.bytes)}${day === null ? "" : ` · brought in ${day}`}`;
  if (clearingNow(bulk)) return { ...base, facts, act: null };
  return {
    ...base,
    facts,
    act: {
      kind: "clear",
      ask: {
        bulk: bulk.id,
        lines: [
          `Clear ${label}'s sessions from outside VibeField?`,
          `History's copy${copyOf(bulk.sessions, bulk.bytes)} is removed, and VibeField stops bringing new ones in. You can bring them in again later.`,
          `${label}'s own files stay where they are.`,
        ],
      },
    },
  };
}

function profileRow(bulk: IndexBulk, labels: ReadonlyMap<string, string>): ProfileRow {
  const name = bulk.label ?? bulk.profileSet ?? bulk.id.replace(/^profile:/u, "");
  const label = bulk.deleted === true ? `${name} · deleted` : name;
  if (unreadable(bulk))
    return { bulk: bulk.id, label, line: HISTORY_SETTINGS_WORDS.notAvailable, ask: null };
  const agents = listWords((bulk.agents ?? []).map((agent) => labels.get(agent) ?? agent));
  const facts =
    bulk.state === "reading"
      ? importingWords(bulk)
      : bulk.sessions === null
        ? HISTORY_SETTINGS_WORDS.measuring
        : figures(bulk.sessions, bulk.bytes);
  const line = agents === "" ? facts : `${agents} · ${facts}`;
  const ask =
    measured(bulk) && !clearingNow(bulk) && bulk.sessions !== null && bulk.sessions > 0
      ? {
          bulk: bulk.id,
          lines: [
            `Clear ${name}'s sessions?`,
            `History's copy${copyOf(bulk.sessions, bulk.bytes)} is removed. A session comes back the next time it runs.`,
            bulk.deleted === true
              ? `The sparks that worked under ${name} keep their conversations.`
              : `${name} keeps its sign-ins and its settings. The sparks that worked under ${name} keep their conversations.`,
          ],
        }
      : null;
  return { bulk: bulk.id, label, line, ask };
}

/** The Sparks row (DESIGN.md §8 "Settings → History", Sparks): its title counts the sparks ("1 spark's conversations"
 * for one), its line their conversations and size. With no spark conversation kept it says Settings → Sparks' own
 * sentence in place of both, and keeps Sparks settings; with no spark left and deleted sparks' conversations kept the
 * title drops its count (HR-V4, mend of 2026-11-27). A count fieldd could not take (it leaves `sparks` out) is no
 * count and no "no spark is left": the row keeps its name over its figures (HR-V4, 2026-11-28). */
function sparksRowOf(bulk: IndexBulk): NonNullable<HistorySettingsModel["sparks"]> {
  if (unreadable(bulk))
    return {
      title: HISTORY_SETTINGS_WORDS.sparks,
      line: HISTORY_SETTINGS_WORDS.notAvailable,
      open: false,
    };
  if (bulk.sessions === 0)
    return { title: HISTORY_SETTINGS_WORDS.sparksNone, line: null, open: true };
  const count = bulk.sparks;
  const title =
    count === undefined
      ? HISTORY_SETTINGS_WORDS.sparks
      : count === 0 && bulk.sessions !== null
        ? HISTORY_SETTINGS_WORDS.sparksDeleted
        : `${count.toLocaleString("en-US")} ${count === 1 ? "spark's" : "sparks'"} conversations`;
  return {
    title,
    line:
      bulk.sessions === null
        ? HISTORY_SETTINGS_WORDS.measuring
        : `${bulk.sessions.toLocaleString("en-US")} ${bulk.sessions === 1 ? "conversation" : "conversations"}${bulk.bytes === null ? "" : ` · ${formatBytes(bulk.bytes)}`}`,
    open: true,
  };
}

/** Whether `index.bulks` names retired stores no bulk holds (S16 item 1 as amended, `retired`; an answer without the
 * key reads as none). They are History's too: Clear all of History… is offered for them. */
function retiredHoldsStore(bulks: IndexBulksResult): boolean {
  const retired = (bulks as { readonly retired?: unknown }).retired;
  if (typeof retired !== "object" || retired === null) return false;
  const stores = (retired as { readonly stores?: unknown }).stores;
  return typeof stores === "number" && stores > 0;
}

/** The page, from `index.bulks` (null: History could not answer) and the catalog's labels in its order. */
export function historySettingsOf(
  bulks: IndexBulksResult | null,
  labels: ReadonlyMap<string, string>,
  now: number,
): HistorySettingsModel {
  if (bulks === null)
    return {
      vault: null,
      thisMac: { kind: "unavailable" },
      profiles: [],
      sparks: null,
      clearAll: null,
    };
  const order = [...labels.keys()];
  const mine = bulks.bulks.filter(
    (bulk) => (bulk.kind === "ran-here" || bulk.kind === "outside") && bulk.agent !== undefined,
  );
  const agents = [...new Set(mine.map((bulk) => bulk.agent as string))].sort(
    (a, b) =>
      (order.indexOf(a) === -1 ? order.length : order.indexOf(a)) -
      (order.indexOf(b) === -1 ? order.length : order.indexOf(b)),
  );
  const blocks = agents.map((agent): AgentBlock => {
    const label = labels.get(agent) ?? agent;
    const ran = mine.find((bulk) => bulk.agent === agent && bulk.kind === "ran-here");
    const out = mine.find((bulk) => bulk.agent === agent && bulk.kind === "outside");
    const agentKind = ran?.agentKind ?? out?.agentKind ?? agent;
    return {
      agent,
      label,
      root: ran?.root ?? out?.root ?? null,
      kinds: [
        ranHereRow(ran, label, agentKind),
        ...(out === undefined ? [] : [outsideRow(out, label, agentKind, now)]),
      ],
    };
  });
  const sparksBulk = bulks.bulks.find((bulk) => bulk.kind === "sparks");
  const sparks = sparksBulk === undefined ? null : sparksRowOf(sparksBulk);
  // Clear all of History…: never read from `keptBytes === 0` (S16 item 1, amended); its figure is what History keeps
  // less the sparks', which it never clears
  const holds =
    bulks.bulks.some((bulk) => bulk.kind !== "sparks" && (bulk.sessions ?? 0) > 0) ||
    (bulks.legacy !== null && bulks.legacy !== undefined) ||
    retiredHoldsStore(bulks);
  const less =
    bulks.keptBytes === null
      ? null
      : bulks.keptBytes - (sparksBulk?.bytes ?? 0) >= 0
        ? bulks.keptBytes - (sparksBulk?.bytes ?? 0)
        : null;
  const drive = bulks.vaultSpace;
  return {
    vault:
      drive === undefined
        ? null
        : drive === null
          ? { summary: HISTORY_SETTINGS_WORDS.vaultUnknown, low: false }
          : {
              summary: `${formatBytes(drive.free)} free of ${formatBytes(drive.total)}`,
              low: drive.low,
            },
    thisMac: blocks.length === 0 ? { kind: "none" } : { kind: "agents", blocks },
    profiles: bulks.bulks
      .filter((bulk) => bulk.kind === "profile")
      .map((bulk) => profileRow(bulk, labels)),
    sparks,
    clearAll: holds
      ? {
          bulk: "all",
          lines: [
            "Clear everything History keeps on this Mac?",
            `Its copy of your sessions${less === null ? "" : ` (${formatBytes(less)})`} is removed, and the agents you brought in are no longer brought in. A session you run in VibeField comes back when it runs again.`,
            "Sparks' conversations stay: clear those in Settings → Sparks. Your agents' own files stay where they are.",
          ],
        }
      : null,
  };
}

/** A clear refused, in the page's words (S16 items 2 and 3; HISTORY_CLEAR_REFUSALS), read structurally. `null`: not
 * refused. A clear answered `clearing` committed (its tombs stand) and finishes on its own: the page keeps its pill's
 * "Clearing…" and reads again until the row no longer says so, and never says it failed (S16 items 2, 3 as amended
 * 2026-11-28). */
export function clearRefusalWords(cause: unknown): string | null {
  const error = cause as {
    kind?: unknown;
    details?: { reason?: unknown; state?: unknown; remaining?: unknown };
  } | null;
  if (
    error?.kind === "PRECONDITION_FAILED" &&
    error.details?.reason === HISTORY_CLEAR_REFUSALS.REASON_STALE_CONFIRMATION
  )
    return HISTORY_SETTINGS_WORDS.stale;
  if (error?.kind === "UNAVAILABLE") {
    const state = error.details?.state;
    if (state === "clearing") return null;
    if (state === "splitting" || state === "reading") return HISTORY_SETTINGS_WORDS.reading;
    if (state === "sessions-running") {
      const remaining = error.details?.remaining;
      return HISTORY_SETTINGS_WORDS.running(
        typeof remaining === "number" && remaining > 0 ? remaining : 1,
      );
    }
  }
  return HISTORY_SETTINGS_WORDS.failed;
}

/** Whether a clear the page waits on still clears: "all" while any bulk but the sparks' clears (it never clears
 * them), else that bulk's row (an absent row
 * clears no longer). A page History cannot answer just now has not said it finished. */
export function stillClearing(bulks: IndexBulksResult | null, bulk: string): boolean {
  if (bulks === null) return true;
  return bulk === "all"
    ? bulks.bulks.some((row) => row.kind !== "sparks" && row.state === "clearing")
    : bulks.bulks.some((row) => row.id === bulk && row.state === "clearing");
}

/** Whether any bulk reads now: the page asks again sooner (HD-7's 2 s). */
export function anyReading(bulks: IndexBulksResult | null): boolean {
  return (
    bulks?.bulks.some((bulk) => bulk.state === "reading" || bulk.state === "clearing") === true
  );
}
