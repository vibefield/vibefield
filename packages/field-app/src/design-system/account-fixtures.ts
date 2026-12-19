import {
  AGENT_CATALOG,
  ComposeSparksHistoryResult,
  IndexBulksResult,
  type IndexStatus,
  type SparkSummary,
} from "@vibefield/contracts";
import type { AccountMe, AccountPerson } from "../account/use-account";
import type { UnreadAgents } from "../frame/unread-agents";
import type { HistoryAgentRow } from "../setup/history-consent";
import type { HistoryCensus } from "../setup/use-history-census";

// Deterministic account data for the catalog's faces, Me menu and Settings
// head (UA-D17/D19). Fixture DATA only — every view that draws it is the
// shipping one. Logins and tailnets are examples.

export const FIXTURE_ME: AccountMe = {
  userId: "01J8Z3K6W9QX2M4N7P5R8T1V3B",
  name: "James",
  face: { emoji: "🦊" },
  waiting: 0,
  detail: "james@example.com",
  detailIsLogin: true,
  detailTone: "plain",
  canLink: false,
};

export const FIXTURE_ME_OFFLINE: AccountMe = {
  ...FIXTURE_ME,
  detail: "This Mac only",
  detailIsLogin: false,
  canLink: true,
};

/** TS-2 — a sign-in 6 days from renewal: the line in the attention ink. */
export const FIXTURE_ME_RENEWING: AccountMe = {
  ...FIXTURE_ME,
  detail: "Sign-in renews in 6 days",
  detailIsLogin: false,
  detailTone: "attention",
};

export const FIXTURE_OTHERS: readonly AccountPerson[] = [
  {
    userId: "01J9B7Q2MXC5D8F3G6H9J2K4N7",
    name: "James (work)",
    face: { emoji: "🐙", frame: "coin" },
    waiting: 0,
  },
  {
    userId: "01JA4T8N5RS1V4W7X9Y2Z5A8B3",
    name: "Sandbox",
    face: { emoji: "🧪" },
    waiting: 0,
  },
];

export const FIXTURE_OTHERS_WAITING: readonly AccountPerson[] = FIXTURE_OTHERS.map((person) =>
  person.name === "James (work)" ? { ...person, waiting: 2 } : person,
);

/** The ladder the catalog stages a face on — every threshold of DESIGN.md §2.8
 * lands between two rungs. */
export const FACE_LADDER = [112, 80, 56, 40, 28, 20, 16] as const;

/** AO-2/AO-3 — a ledger as fieldd keeps it for someone who said "Not now" to
 * History and to Connect: what Settings' "Finish setting up" lists, through the
 * shipping `finishSetupRows`. */
export const FIXTURE_SETUP_LEDGER = {
  format: 1 as const,
  steps: {
    history: { state: "later", at: "2026-10-27T05:41:30.000Z" },
    devices: { state: "later", at: "2026-10-27T05:41:34.000Z" },
  },
  hidden: false,
};

/** AO-3 — the History pane's census as a window reads it: the catalog's first
 * three agents whose history a desktop reads (AR-L1: a fixture reads the
 * catalog, never spells an id), each with a sample size and last use — one
 * used today, one yesterday, one not since the summer — nothing brought in. */
const HISTORY_SAMPLES = [
  { bytes: 6_200_000_000, newestModifiedMs: Date.parse("2026-10-27T09:12:00Z") },
  { bytes: 1_100_000_000, newestModifiedMs: Date.parse("2026-10-26T18:40:00Z") },
  { bytes: 240_000_000, newestModifiedMs: Date.parse("2026-08-14T10:00:00Z") },
] as const;

const HISTORY_AGENTS = AGENT_CATALOG.filter(
  (row) => row.offers.history && row.seams.rosetta !== null && row.layoutRoot !== null,
);

export const FIXTURE_HISTORY_CENSUS = {
  kind: "found" as const,
  rows: HISTORY_SAMPLES.flatMap((sample, i): HistoryAgentRow[] => {
    const row = HISTORY_AGENTS[i];
    if (row === undefined || row.seams.rosetta === null || row.layoutRoot === null) return [];
    return [
      {
        kind: row.seams.rosetta.kind,
        agent: row.id,
        label: row.label,
        root: row.layoutRoot,
        consented: false,
        conversations: null,
        held: null,
        ...sample,
      },
    ];
  }),
  consented: [],
  vault: null,
};

/** VS (2026-12-19) — History after an import: the vault came with 1,388 conversations, and this Mac's agents count
 * theirs beside it. After Migration Assistant the first agent's 353 are here and the vault holds 312 of them already;
 * a Mac with its own history has 230 the vault has never seen; on a Mac that is the vault's own, all 353 are in it.
 * The second agent's 12 are new wherever it has history. */
export type ImportedHistoryCase = "after migration assistant" | "own history" | "nothing new";

const IMPORTED_COUNTS: Readonly<
  Record<
    ImportedHistoryCase,
    ReadonlyArray<{ readonly conversations: number; readonly held: number }>
  >
> = {
  "after migration assistant": [
    { conversations: 353, held: 312 },
    { conversations: 12, held: 0 },
  ],
  "own history": [
    { conversations: 230, held: 0 },
    { conversations: 12, held: 0 },
  ],
  "nothing new": [{ conversations: 353, held: 353 }],
};

export function fixtureImportedHistory(
  shown: ImportedHistoryCase,
): Extract<HistoryCensus, { kind: "found" }> {
  const counts = IMPORTED_COUNTS[shown];
  return {
    ...FIXTURE_HISTORY_CENSUS,
    rows: FIXTURE_HISTORY_CENSUS.rows.flatMap((row, i) => {
      const count = counts[i];
      return count === undefined ? [] : [{ ...row, ...count }];
    }),
    vault: 1388,
  };
}

/** The catalog's clock for History's rows, so they say "today", "yesterday"
 * and "in August" in every run. */
export const FIXTURE_HISTORY_NOW = Date.parse("2026-10-27T12:00:00Z");

/** AO-6b — a new agent with a past, as History's head offers it: the census's
 * agent not used since the summer, never asked about. */
export const FIXTURE_NEW_AGENT_PAST = FIXTURE_HISTORY_CENSUS.rows[2] ?? null;

/** HD-7 — the agents not in History as the import sign's panel lists them: the census's rows past the first, which
 * is brought in. */
export const FIXTURE_UNREAD_AGENTS: UnreadAgents = {
  rows: FIXTURE_HISTORY_CENSUS.rows.slice(1),
  bringing: null,
  error: null,
  onBringIn: () => undefined,
};

/** HD-1 — the index at rest as Settings → History reads it (`index.status`, this desktop's own window): the census's
 * first agent brought in, and rosetta's own measure of what it keeps (`storage`, `memory`). */
export const FIXTURE_HISTORY_KEPT_STATUS: IndexStatus = {
  phase: "live",
  rosettad: { phase: "ready", detail: null, pid: 51207, protocolVersion: 20 },
  enrollment: {
    enabledKinds: FIXTURE_HISTORY_CENSUS.rows.slice(0, 1).map((row) => row.kind),
    runtimes: [],
    retired: [],
    updatedAt: null,
  },
  runtimes: [],
  storage: {
    recordBytes: 1_180_000_000,
    archiveBytes: 3_700_000_000,
    searchBytes: 420_000_000,
    mediaBytes: 96_000_000,
    measuredAt: Date.parse("2026-10-27T11:59:30Z"),
  },
  memory: { footprintBytes: 212_000_000, archiveBytes: null },
};

/** AO-4b — History's first reading as Setting up hears it pushed: the census's
 * first agent brought in, its skim at 1,215 of 5,912 files; then landed (rosetta
 * queues a skimmed agent again to stream it), 4,441 sessions in 74 projects. */
const firstReading = (
  backfill: { state: string; filesSkimmed: number; sessionsTotal: number },
  projects: number,
): IndexStatus => {
  const reading = FIXTURE_HISTORY_CENSUS.rows.slice(0, 1);
  return {
    phase: "backfilling",
    rosettad: { phase: "ready", detail: null, pid: 51207, protocolVersion: 20 },
    enrollment: {
      enabledKinds: reading.map((row) => row.kind),
      runtimes: [],
      retired: [],
      updatedAt: null,
    },
    runtimes: reading.map((row) => ({
      runtimeId: "rt_5f0c9a2e1b7d4c3a",
      kind: row.kind,
      provenance: "discovered" as const,
      dataRoot: row.root,
      watched: true,
      backfill: {
        filesTotal: 5912,
        bytesTotal: 12_200_000_000,
        bytesStreamed: 0,
        records: 0,
        ...backfill,
      },
    })),
    projects: Array.from({ length: projects }, (_, i) => ({
      key: `p1:fixture${i}`,
      sessionsTotal: 60,
      sessionsDone: 0,
      bytesTotal: 165_000_000,
      bytesStreamed: 0,
    })),
  };
};

export const FIXTURE_FIRST_READING_FINDING = firstReading(
  { state: "skimming", filesSkimmed: 1215, sessionsTotal: 0 },
  0,
);
export const FIXTURE_FIRST_READING_FOUND = firstReading(
  { state: "queued", filesSkimmed: 5912, sessionsTotal: 4441 },
  74,
);

/** HR-V4 — `index.bulks` in the shape of SEAMS S16 item 1's example, for Settings → History's plates, over the census
 * fixture's agents (no agent is named here: AR-L1): the first ran here and was brought in, the others wait outside;
 * one profile, Work (the profiles fixtures' own), and the sparks. Moved here from the Settings dialog's specimen. */
const FIXTURE_HISTORY_AGENTS = FIXTURE_HISTORY_CENSUS.rows.flatMap((row) =>
  row.agent === null ? [] : [{ ...row, agent: row.agent }],
);
export const FIXTURE_HISTORY_BULKS = IndexBulksResult.parse({
  bulks: [
    ...FIXTURE_HISTORY_AGENTS.flatMap((row, index): unknown[] => {
      const of = { agent: row.agent, agentKind: row.kind, root: row.root };
      return index === 0
        ? [
            {
              id: `ran:${row.kind}`,
              kind: "ran-here",
              ...of,
              state: "kept",
              sessions: 312,
              bytes: 1_288_490_188,
              readBytes: null,
            },
            {
              id: `out:${row.kind}`,
              kind: "outside",
              ...of,
              state: "kept",
              sessions: 1_842,
              bytes: 4_402_341_478,
              broughtInAt: "2026-11-26T05:31:00Z",
            },
          ]
        : [
            {
              id: `out:${row.kind}`,
              kind: "outside",
              ...of,
              state: "waiting",
              sessions: null,
              bytes: null,
              census: { bytes: row.bytes, files: 41, newestModifiedMs: row.newestModifiedMs },
            },
          ];
    }),
    {
      id: "profile:work",
      kind: "profile",
      profileSet: "work",
      label: "Work",
      deleted: false,
      agents: FIXTURE_HISTORY_AGENTS.slice(0, 2).map((row) => row.agent),
      state: "kept",
      sessions: 88,
      bytes: 440_401_920,
    },
    { id: "sparks", kind: "sparks", state: "kept", sessions: 212, bytes: 671_088_640, sparks: 14 },
  ],
  keptBytes: 6_802_322_226,
  legacy: null,
});
export const FIXTURE_HISTORY_LABELS: ReadonlyMap<string, string> = new Map(
  FIXTURE_HISTORY_AGENTS.map((row) => [row.agent, row.label] as const),
);
export const FIXTURE_HISTORY_BULKS_NOW = Date.parse("2026-11-26T20:00:00Z");

/** HR-V4 — the states Settings → History's plate draws (DESIGN.md §8 "Settings → History"): kept; a kind of This Mac's
 * being cleared, its question standing with its pill at "Clearing…" until the row settles; no spark conversation
 * kept; one spark; and History that cannot answer. */
export const HISTORY_SETTINGS_FIXTURE_STATES = [
  "kept",
  "clearing",
  "no spark conversations",
  "one spark",
  "unavailable",
] as const;
export type HistorySettingsFixtureState = (typeof HISTORY_SETTINGS_FIXTURE_STATES)[number];

/** `index.bulks` for one of the plate's states: the example with one bulk changed, or null where History cannot
 * answer. */
export function historyBulksFixture(state: HistorySettingsFixtureState): IndexBulksResult | null {
  if (state === "unavailable") return null;
  const change: Record<string, Record<string, unknown>> = state === "clearing"
    ? { [FIXTURE_HISTORY_BULKS.bulks[0]?.id ?? ""]: { state: "clearing" } }
    : state === "no spark conversations"
      ? { sparks: { sessions: 0, bytes: 0, sparks: 14 } }
      : state === "one spark"
        ? { sparks: { sessions: 9, bytes: 31_000_000, sparks: 1 } }
        : {};
  return IndexBulksResult.parse({
    ...FIXTURE_HISTORY_BULKS,
    bulks: FIXTURE_HISTORY_BULKS.bulks.map((bulk) => ({ ...bulk, ...(change[bulk.id] ?? {}) })),
  });
}

/** HR-V4 — the catalog's clock for Settings → Sparks' rows, so they say "now", "today", "yesterday" and a day. */
export const FIXTURE_SPARKS_HISTORY_NOW = Date.parse("2026-11-26T15:00:00Z");

/** The sparks Settings → Sparks names and faces: five of the catalog's spark faces (`spark-fixtures.ts`' seeds), the
 * first at work. The agent is the catalog's first, never a literal id (R23b). */
const sparkOf = (id: string, name: string, seed: number, live: boolean): SparkSummary => ({
  id,
  name,
  face: { seed },
  agent: AGENT_CATALOG[0]?.id ?? "",
  profiles: ["native"],
  thinksUnder: "native",
  folder: `/fixture/sparks/${name.toLowerCase()}`,
  createdAt: "2026-10-29T11:02:10.118Z",
  updatedAt: "2026-10-29T11:02:10.118Z",
  session: { runtimeRunId: `run-${id}`, live },
});
export const FIXTURE_SPARK_SUMMARIES: readonly SparkSummary[] = [
  sparkOf("sp-vela0001", "Vela", 7, true),
  sparkOf("sp-lyra0001", "Lyra", 4211, false),
  sparkOf("sp-juno0001", "Juno", 90210, false),
  sparkOf("sp-kiwi0001", "Kiwi", 31337, false),
  sparkOf("sp-orion001", "Orion", 2718, false),
];

const MINUTE = 60_000;
const DAY = 86_400_000;

/** `compose.sparks.history` in the shape of SEAMS S16 item 7's example, over those sparks: three shown and two folded,
 * one size History cannot say without a scan (Q12), three sparks deleted. */
export const FIXTURE_SPARKS_HISTORY = ComposeSparksHistoryResult.parse({
  state: "kept",
  sparks: [
    {
      id: "sp-vela0001",
      conversations: 96,
      lastActiveAt: FIXTURE_SPARKS_HISTORY_NOW - 10 * MINUTE,
      bytes: 310_000_000,
    },
    {
      id: "sp-lyra0001",
      conversations: 12,
      lastActiveAt: FIXTURE_SPARKS_HISTORY_NOW - 3 * 60 * MINUTE,
      bytes: 51_000_000,
    },
    {
      id: "sp-juno0001",
      conversations: 1,
      lastActiveAt: FIXTURE_SPARKS_HISTORY_NOW - DAY,
      bytes: 4_000_000,
    },
    {
      id: "sp-kiwi0001",
      conversations: 40,
      lastActiveAt: FIXTURE_SPARKS_HISTORY_NOW - 6 * DAY,
      bytes: null,
    },
    {
      id: "sp-orion001",
      conversations: 11,
      lastActiveAt: FIXTURE_SPARKS_HISTORY_NOW - 9 * DAY,
      bytes: 9_000_000,
    },
  ],
  deleted: { sparks: 3, conversations: 52, bytes: 120_000_000 },
  total: { sparks: 5, conversations: 212, bytes: 671_088_640 },
  clearedAt: null,
});
