import {
  StorageDetailResult,
  type StorageMeasurement,
  StorageUsageResult,
  visibleCatalog,
} from "@vibefield/contracts";
import type { DetailNames } from "../panels/storage/storage-detail";
import { FIXTURE_SPARK_SUMMARIES, FIXTURE_SPARKS_HISTORY } from "./account-fixtures";

// SETTINGS → STORAGE'S READINGS, FOR THE CATALOG (DESIGN.md §8 "Settings → Storage", 2026-12-19): one person, a
// month, in `storage.usage`'s and `storage.detail`'s own shapes, parsed by their schemas. App preferences 9.5 GB, the
// vault 78.1 GB, the cache 9.5 GB, as the design page draws them; each state is the same person at another moment.

const measuredAt = Date.UTC(2026, 11, 17, 18, 4);
const GB = 1_000_000_000;
const row = (kind: StorageMeasurement["categories"][number]["kind"], gb: number) => ({
  kind,
  bytes: Math.round(gb * GB),
  partial: false,
  change: null,
});
const measured = (rows: ReturnType<typeof row>[], change: number | null = null) => ({
  basis: "allocated" as const,
  bytes: rows.reduce((sum, each) => sum + each.bytes, 0),
  categories: rows,
  partial: false,
  comparedAt: change === null ? null : measuredAt - 30 * 86_400_000,
  change: change === null ? null : Math.round(change * GB),
});
const PROFILE = measured([
  row("agents", 5.3),
  row("browser-caches", 3.6),
  row("previews", 2.4),
  row("setup", 2.1),
  row("browser-profiles", 1.7),
  row("diagnostics", 0.8),
  row("controls", 0.3),
  row("other", 0.1),
]);
const VAULT_ROWS = [
  row("history", 52.0),
  row("publications", 19.8),
  row("boards", 3.1),
  row("app-data", 1.9),
  row("captured-pages", 1.4),
  row("temporary", 1.2),
  row("sparks", 1.0),
  row("plugins", 0.3),
  row("history-exports", 0.1),
];
const MAC = { total: 994 * GB, free: 412 * GB, low: false };

/** Every day: the vault on this Mac's own drive. */
export const STORAGE_SETTINGS_FIXTURE = StorageUsageResult.parse({
  measuredAt,
  profile: PROFILE,
  vault: measured(VAULT_ROWS, 18.8),
  vaultLast: null,
  retained: null,
  volumes: [{ holds: "both", capacity: MAC, name: "Macintosh HD" }],
});

/** The catalog's states of the page, each a reading (null: none held) and whether one is under way. */
export const STORAGE_READINGS = {
  "every day": { usage: STORAGE_SETTINGS_FIXTURE, looking: false },
  "space low": {
    usage: StorageUsageResult.parse({
      ...STORAGE_SETTINGS_FIXTURE,
      volumes: [
        { holds: "both", capacity: { ...MAC, free: 1.8 * GB, low: true }, name: "Macintosh HD" },
      ],
    }),
    looking: false,
  },
  "after a move": {
    usage: StorageUsageResult.parse({
      ...STORAGE_SETTINGS_FIXTURE,
      retained: { bytes: 78.1 * GB, drive: "Macintosh HD" },
      volumes: [
        { holds: "profile", capacity: MAC, name: "Macintosh HD" },
        {
          holds: "vault",
          capacity: { total: 500 * GB, free: 333.9 * GB, low: false },
          name: "Studio SSD",
        },
      ],
    }),
    looking: false,
  },
  "drive away": {
    usage: StorageUsageResult.parse({
      measuredAt: measuredAt + 86_400_000,
      profile: PROFILE,
      vault: null,
      vaultLast: {
        measuredAt,
        bytes: VAULT_ROWS.reduce((sum, each) => sum + each.bytes, 0),
        categories: VAULT_ROWS,
      },
      retained: null,
      volumes: [
        { holds: "profile", capacity: MAC, name: "Macintosh HD" },
        { holds: "vault", capacity: null, name: "Studio SSD" },
      ],
    }),
    looking: false,
  },
  measuring: { usage: null, looking: true },
} as const;

// [id, title, versions kept, GB, versions old enough to remove]
const APPS = [
  ["01JF8Z3K7M2Q4R6T8V0W1X3Y5Z", "Sales dashboard", 6, 4.1, 4],
  ["01JF8Z3K7M2Q4R6T8V0W1X3Y60", "Mood board", 20, 1.2, 18],
  ["01JF8Z3K7M2Q4R6T8V0W1X3Y61", "Kyoto, three days", 3, 0.0022, 0],
] as const;
// [id, name, GB of its own document]; the pictures they keep are one total beside them
const BOARDS = [
  ["0f2e9c4a-6b1d-4e7f-9a3c-5d8b2e1f4a60", "Kyoto trip", 0.006],
  ["0f2e9c4a-6b1d-4e7f-9a3c-5d8b2e1f4a61", "Studio wall", 0.004],
  ["0f2e9c4a-6b1d-4e7f-9a3c-5d8b2e1f4a62", "Sprint 12", 0.002],
] as const;

// the first two agents the catalog offers here, by its own ids (R23b: no agent id is written out)
const [FIRST_AGENT, SECOND_AGENT] = visibleCatalog("desktop");

/** `storage.detail` for App preferences and for the Vault. */
export const STORAGE_DETAIL_FIXTURES = {
  prefs: StorageDetailResult.parse({
    part: "prefs",
    measuredAt,
    agents: [
      { provider: FIRST_AGENT?.id, profileSet: "native", bytes: 3.9 * GB },
      { provider: SECOND_AGENT?.id, profileSet: "native", bytes: 1.4 * GB },
    ],
    setup: {
      sparkFolders: { count: 6, bytes: 1.3 * GB },
      skills: { count: 9, bytes: 0.4 * GB },
      profiles: { count: 3, bytes: 0.2 * GB },
      flows: { count: 4, bytes: 0.1 * GB },
      settings: { bytes: 0.1 * GB },
    },
  }),
  vault: StorageDetailResult.parse({
    part: "vault",
    measuredAt,
    apps: APPS.map(([artifactId, , versions, gb, oldVersions]) => ({
      artifactId,
      versions,
      bytes: Math.round(gb * GB),
      oldVersions,
    })),
    boards: BOARDS.map(([boardId, , gb]) => ({
      boardId,
      pictures: null,
      bytes: Math.round(gb * GB),
    })),
    pictures: { count: 410, bytes: 2.7 * GB },
    unshownPictures: { count: 31, bytes: 0.4 * GB },
    // the Sparks tile's 1.0 GB, by spark: the account fixtures' five
    sparks: FIXTURE_SPARK_SUMMARIES.map((spark, index) => ({
      sparkId: spark.id,
      bytes: Math.round([0.42, 0.16, 0.03, 0.31, 0.08][index % 5]! * GB),
    })),
    appData: [{ artifactId: APPS[1][0], bytes: 0.9 * GB }],
    plugins: [
      { pluginId: "vibefield.mind-map", bytes: 0.42 * GB },
      { pluginId: "vibefield.whiteboard", bytes: 0.38 * GB },
    ],
  }),
};

/** The names the desktop's doors give those ids. */
export const STORAGE_DETAIL_NAMES: DetailNames = {
  profiles: new Map([["native", "This Mac"]]),
  apps: new Map(APPS.map(([id, name]) => [id, name])),
  boards: new Map(BOARDS.map(([id, name]) => [id, name])),
  plugins: new Map([
    ["vibefield.mind-map", "Mind map"],
    ["vibefield.whiteboard", "Whiteboard"],
  ]),
};

/** The sparks' names, and the conversations History keeps for each, as the Sparks tile reads them. */
export const STORAGE_SPARK_NAMES: ReadonlyMap<
  string,
  { readonly name: string; readonly conversations: number | null }
> = new Map(
  FIXTURE_SPARK_SUMMARIES.map((spark) => [
    spark.id,
    {
      name: spark.name,
      conversations:
        FIXTURE_SPARKS_HISTORY.sparks.find((row) => row.id === spark.id)?.conversations ?? null,
    },
  ]),
);
