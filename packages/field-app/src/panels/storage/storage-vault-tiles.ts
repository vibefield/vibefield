import type { IndexBulk, IndexBulksResult } from "@vibefield/contracts";
import { formatBytes } from "../../format/bytes";
import { listWords } from "../../setup/history-words";
import { HISTORY_SETTINGS_WORDS } from "../history-settings-model";

// THE VAULT'S HISTORY TILE (DESIGN.md §8 "Settings → Storage", the Vault's tiles, 2026-12-19). Pure: from
// `index.bulks` and the agent catalog's labels, what History keeps listed by agent: each agent's sessions run in
// VibeField and those brought in from before it, each Agent Profile's, and the sparks' sessions last, which clear with
// their sparks. A row History has measured and holds sessions can be ticked; the foot says what the ticked rows free,
// and one Clear runs Settings → History's own clear for each. Every figure is History's; none is guessed.

export const HISTORY_TILE_WORDS = {
  ranHere: "Run in VibeField",
  outside: "Brought in from before VibeField",
  profile: "Agent Profile",
  sparks: "Your sparks’ sessions",
  sparksAct: "Sparks",
  cost: "Clearing takes those sessions out of History for good. The agents’ own files stay, and a session you run again comes back.",
  tick: "Tick what to clear",
  clear: "Clear",
  frees: (size: string) => `Frees about ${size}`,
  freesAtLeast: (size: string) => `Frees at least ${size}`,
} as const;

/** The Sparks tile's words over Settings → Sparks' own clear, which clears every spark's conversations at once. */
export const SPARKS_TILE_WORDS = {
  cost: "Clearing spark history keeps every spark, its crew and its folder. Their conversations go.",
} as const;

export interface HistoryTileRow {
  /** the bulk's id: what its clear names */
  readonly key: string;
  readonly name: string;
  readonly line: string;
  /** History's measure of it; null while it measures */
  readonly bytes: number | null;
  /** it can be ticked: measured, holding sessions, not clearing; the proof its clear carries */
  readonly tick: { readonly clearToken: string | undefined } | null;
  /** the sparks' row: it points to the Sparks tile and is never ticked */
  readonly sparks: boolean;
}

export type HistoryTile =
  | { readonly kind: "counting" }
  | { readonly kind: "unavailable" }
  | { readonly kind: "none" }
  | { readonly kind: "rows"; readonly rows: readonly HistoryTileRow[] };

const sessionsWords = (n: number): string =>
  `${n.toLocaleString("en-US")} ${n === 1 ? "session" : "sessions"}`;

/** A bulk's figures after its kind's words, or what History says of it instead. */
function factsOf(bulk: IndexBulk): string {
  if (bulk.state === "unavailable" || bulk.state === "unknown")
    return HISTORY_SETTINGS_WORDS.notAvailable;
  if (bulk.state === "reading")
    return bulk.readBytes !== null && bulk.readBytes !== undefined && bulk.readBytes > 0
      ? `Importing · ${formatBytes(bulk.readBytes)} read`
      : "Importing…";
  if (bulk.sessions === null) return HISTORY_SETTINGS_WORDS.measuring;
  return sessionsWords(bulk.sessions);
}

/** Whether a row can be ticked: History measured it, it holds sessions, and no clear of it is finishing. */
const tickOf = (bulk: IndexBulk): HistoryTileRow["tick"] =>
  bulk.state === "kept" && (bulk.sessions ?? 0) > 0 ? { clearToken: bulk.clearToken } : null;

/** Whether a bulk lists a row: it holds sessions, or History is reading or cannot read it. A kind still waiting to
 * be brought in keeps nothing in History, and one that holds nothing says nothing. */
const listed = (bulk: IndexBulk): boolean =>
  bulk.state !== "waiting" && (bulk.sessions === null || bulk.sessions > 0);

/** The tile, from `index.bulks` ("looking": not answered yet; null: History could not answer) and the catalog's labels
 * in its order. */
export function historyTileOf(
  bulks: IndexBulksResult | null | "looking",
  labels: ReadonlyMap<string, string>,
): HistoryTile {
  if (bulks === "looking") return { kind: "counting" };
  if (bulks === null) return { kind: "unavailable" };
  const order = [...labels.keys()];
  const rank = (agent: string | undefined): number => {
    const at = agent === undefined ? -1 : order.indexOf(agent);
    return at === -1 ? order.length : at;
  };
  const agents = bulks.bulks
    .filter(
      (bulk) =>
        (bulk.kind === "ran-here" || bulk.kind === "outside") &&
        bulk.agent !== undefined &&
        listed(bulk),
    )
    .sort((a, b) => rank(a.agent) - rank(b.agent) || (a.kind === "ran-here" ? -1 : 1));
  const rows: HistoryTileRow[] = agents.map((bulk) => {
    const label = labels.get(bulk.agent as string) ?? (bulk.agent as string);
    const kind = bulk.kind === "ran-here" ? HISTORY_TILE_WORDS.ranHere : HISTORY_TILE_WORDS.outside;
    return {
      key: bulk.id,
      name: label,
      line: `${kind} · ${factsOf(bulk)}`,
      bytes: bulk.bytes,
      tick: tickOf(bulk),
      sparks: false,
    };
  });
  for (const bulk of bulks.bulks) {
    if (bulk.kind !== "profile" || !listed(bulk)) continue;
    const name = bulk.label ?? bulk.profileSet ?? bulk.id.replace(/^profile:/u, "");
    const agentsWords = listWords((bulk.agents ?? []).map((agent) => labels.get(agent) ?? agent));
    rows.push({
      key: bulk.id,
      name: bulk.deleted === true ? `${name} · deleted` : name,
      line: [HISTORY_TILE_WORDS.profile, agentsWords, factsOf(bulk)]
        .filter((said) => said !== "")
        .join(" · "),
      bytes: bulk.bytes,
      tick: tickOf(bulk),
      sparks: false,
    });
  }
  const sparks = bulks.bulks.find((bulk) => bulk.kind === "sparks");
  if (sparks !== undefined && listed(sparks))
    rows.push({
      key: sparks.id,
      name: HISTORY_TILE_WORDS.sparks,
      line:
        sparks.sessions === null || sparks.state !== "kept"
          ? factsOf(sparks)
          : `${sessionsWords(sparks.sessions)} · they clear with their sparks`,
      bytes: sparks.bytes,
      tick: null,
      sparks: true,
    });
  return rows.length === 0 ? { kind: "none" } : { kind: "rows", rows };
}

/** The foot's words over the ticked rows: what they free, or what to do first. A ticked row History has not sized
 * makes the figure a floor. */
export function freesWords(rows: readonly HistoryTileRow[]): string {
  if (rows.length === 0) return HISTORY_TILE_WORDS.tick;
  const known = rows.reduce((sum, row) => sum + (row.bytes ?? 0), 0);
  return rows.some((row) => row.bytes === null)
    ? HISTORY_TILE_WORDS.freesAtLeast(formatBytes(known))
    : HISTORY_TILE_WORDS.frees(formatBytes(known));
}
