import { z } from "zod";
import { AgentProfileSetId } from "./agent-index";
import { AgentProviderId } from "./agent-provider";
import { SparkId } from "./agent-session";
import { ArtifactId } from "./artifacts";
import { DeskDocId } from "./objects";
import { PluginId } from "./plugins";

// Only the desktop can request this report. No paths, account identifiers,
// mount identifiers or dataset names cross the control connection.
// Amended 2026-12-19: a drive's display name crosses (`volumes[].name`, `retained.drive`). It is the label a person
// reads in Finder, never a path or a mount identifier. The detail door names things by the ids the desktop's other
// doors already answer (an app, a board, a spark, a plugin, an agent, an Agent Profile), never by a file.
const count = z.number().int().safe().nonnegative();
export const StorageCategory = z.enum([
  "history",
  "publications",
  "app-data",
  "boards",
  // The served views of apps made from History. With a vault bound they are the vault's.
  "captured-pages",
  // History's exports, the sources those views are made from. With a vault bound they are the vault's.
  "history-exports",
  "previews",
  "browser-profiles",
  "browser-caches",
  // The Agent Profiles' own roots, each agent's folder. A CLI's home outside the profile is not measured.
  "agents",
  "sparks",
  "flows",
  "plugins",
  "diagnostics",
  "controls",
  "other",
  // What a person set up and an export carries from the profile: settings, Agent Profiles, skills, MCP servers,
  // spark folders, flow scripts, each plugin's settings.
  "setup",
  // A vault's working files other than History's exports.
  "temporary",
]);
export type StorageCategory = z.infer<typeof StorageCategory>;

const capacity = z
  .object({
    total: count.positive(),
    free: count,
    low: z.boolean(),
  })
  .strict();
const row = z
  .object({
    kind: StorageCategory,
    bytes: count,
    partial: z.boolean(),
    change: z.number().int().safe().nullable(),
  })
  .strict();
const usage = z
  .object({
    basis: z.enum(["allocated", "unique", "logical"]),
    bytes: count,
    categories: z.array(row).max(StorageCategory.options.length),
    partial: z.boolean(),
    comparedAt: count.nullable(),
    change: z.number().int().safe().nullable(),
  })
  .strict();
export type StorageMeasurement = z.infer<typeof usage>;
/** A drive's display name ("Macintosh HD", "Studio SSD"). Null where the platform gives none. */
const driveName = z.string().min(1).max(255).nullable();
const volume = z
  .object({
    holds: z.enum(["profile", "vault", "both"]),
    capacity: capacity.nullable(),
    // A vault's drive keeps its name while it is away: the name is read from where the vault is bound.
    name: driveName,
  })
  .strict();
export const StorageUsageParams = z.object({}).strict();
export const StorageUsageResult = z
  .object({
    measuredAt: count,
    profile: usage.nullable(),
    // An absent vault means no binding. An unavailable one is still bound.
    vault: usage.nullable().optional(),
    // The last complete reading of this vault, while `vault` is null. Absent with no binding, null when none is kept.
    vaultLast: z
      .object({
        measuredAt: count,
        bytes: count,
        categories: z.array(row).max(StorageCategory.options.length),
      })
      .strict()
      .nullable()
      .optional(),
    // A moved vault's old copy that nothing uses any more, from the profile's move records. Null when there is none.
    retained: z.object({ bytes: count, drive: driveName }).strict().nullable().optional(),
    volumes: z.array(volume).min(1).max(2),
  })
  .strict();
export type StorageUsageResult = z.infer<typeof StorageUsageResult>;

/** A capacity check never triggers category inventory or updates growth baselines. `cache` is what the cache held at
 * the last complete reading, so a notice can say what a clear would free without a walk. Null: not known. */
export const StorageCapacityResult = StorageUsageResult.pick({
  measuredAt: true,
  volumes: true,
}).extend({
  cache: z.object({ bytes: count, measuredAt: count }).strict().nullable(),
});
export type StorageCapacityResult = z.infer<typeof StorageCapacityResult>;

// The grouping, one table for the daemon and the page: three parts, each a set of tiles, each tile a set of kinds.
// A cache tile holds what one clear removes together: a page made from History goes with the export it was made from.
export const STORAGE_PARTS = ["prefs", "vault", "cache"] as const;
export type StoragePart = (typeof STORAGE_PARTS)[number];
export const STORAGE_TILES = {
  prefs: {
    agents: ["agents"],
    setup: ["setup"],
    browser: ["browser-profiles"],
    own: ["controls", "other"],
  },
  vault: {
    history: ["history"],
    published: ["publications"],
    boards: ["boards"],
    appdata: ["app-data", "plugins", "flows"],
    sparks: ["sparks"],
  },
  cache: {
    browser: ["browser-caches"],
    previews: ["previews"],
    captured: ["captured-pages", "history-exports"],
    temporary: ["temporary"],
    logs: ["diagnostics"],
  },
} as const satisfies Record<StoragePart, Record<string, readonly StorageCategory[]>>;
export type StorageTile = {
  [P in StoragePart]: { part: P; tile: keyof (typeof STORAGE_TILES)[P] };
}[StoragePart];

const TILE_OF = Object.fromEntries(
  STORAGE_PARTS.flatMap((part) =>
    Object.entries<readonly StorageCategory[]>(STORAGE_TILES[part]).flatMap(([tile, kinds]) =>
      kinds.map((kind) => [kind, { part, tile }]),
    ),
  ),
) as Record<StorageCategory, StorageTile>;
/** The kinds a profile keeps for itself while a vault is bound. */
const PROFILE_OWN = new Set<StorageCategory>([
  ...Object.values(STORAGE_TILES.prefs).flat(),
  "browser-caches",
  "previews",
  "diagnostics",
]);

/**
 * The tile a row of the report belongs to. Every row has one.
 *
 * With a vault bound, the vault's kinds come from the vault's side alone. What the profile still holds of them, and of
 * History's pages and exports, is left from an older layout: nothing reads it and no clear reaches it, so it counts
 * with VibeField's own files. With no vault the profile holds everything, and each kind goes to its own tile.
 * On the vault's side a kind the profile keeps for itself has no tile, and counts with app and plugin data as flow
 * runs do.
 */
export function storageTileOf(
  side: "profile" | "vault",
  kind: StorageCategory,
  bound: boolean,
): StorageTile {
  if (side === "vault") {
    return PROFILE_OWN.has(kind) ? { part: "vault", tile: "appdata" } : TILE_OF[kind];
  }
  return bound && !PROFILE_OWN.has(kind) ? { part: "prefs", tile: "own" } : TILE_OF[kind];
}
/** The part a row of the report belongs to. */
export function storagePartOf(
  side: "profile" | "vault",
  kind: StorageCategory,
  bound: boolean,
): StoragePart {
  return storageTileOf(side, kind, bound).part;
}

// `storage.detail`: what one part's page lists under its tiles, asked when the page opens. Every list is nullable:
// null is "not measured", never an empty list.
export const StorageDetailParams = z.object({ part: z.enum(["prefs", "vault"]) }).strict();
const counted = z.object({ count, bytes: count }).strict();
export const StorageDetailResult = z.discriminatedUnion("part", [
  z
    .object({
      part: z.literal("prefs"),
      measuredAt: count,
      // One row per agent of an Agent Profile: its own folder.
      agents: z
        .array(
          z
            .object({ provider: AgentProviderId, profileSet: AgentProfileSetId, bytes: count })
            .strict(),
        )
        .max(256)
        .nullable(),
      setup: z
        .object({
          sparkFolders: counted,
          skills: counted,
          profiles: counted,
          flows: counted,
          settings: z.object({ bytes: count }).strict(),
        })
        .strict()
        .nullable(),
    })
    .strict(),
  z
    .object({
      part: z.literal("vault"),
      measuredAt: count,
      // `oldVersions`: how many of its kept versions are old enough for Storage to offer their removal. The version
      // on show and the newest are never among them. A count, never a size.
      apps: z
        .array(
          z
            .object({ artifactId: ArtifactId, versions: count, bytes: count, oldVersions: count })
            .strict(),
        )
        .max(4096)
        .nullable(),
      // A board's row is its own document. Its pictures are kept once for every board together, so a row's
      // `pictures` (how many it shows) is null where that is not known, and their room is `pictures` below.
      boards: z
        .array(z.object({ boardId: DeskDocId, bytes: count, pictures: count.nullable() }).strict())
        .max(4096)
        .nullable(),
      // Every picture the boards keep, as one total.
      pictures: counted.nullable(),
      unshownPictures: counted.nullable(),
      sparks: z
        .array(z.object({ sparkId: SparkId, bytes: count }).strict())
        .max(1024)
        .nullable(),
      appData: z
        .array(z.object({ artifactId: ArtifactId, bytes: count }).strict())
        .max(4096)
        .nullable(),
      plugins: z
        .array(z.object({ pluginId: PluginId, bytes: count }).strict())
        .max(1024)
        .nullable(),
    })
    .strict(),
]);
export type StorageDetailResult = z.infer<typeof StorageDetailResult>;

// `storage.cache.clear`: the kinds fieldd's own services clear. The browser's cache is the shell's to clear.
// Nothing in use goes, and what stayed is said.
export const StorageCacheKind = z.enum(["previews", "captured-pages", "temporary", "diagnostics"]);
export type StorageCacheKind = z.infer<typeof StorageCacheKind>;
/** The kind a cache tile's own Clear asks for: one tile, one kind. Null: the browser's cache, the shell's to clear. */
export const STORAGE_CACHE_CLEARS = {
  browser: null,
  previews: "previews",
  captured: "captured-pages",
  temporary: "temporary",
  logs: "diagnostics",
} as const satisfies Record<keyof typeof STORAGE_TILES.cache, StorageCacheKind | null>;
export const StorageCacheClearParams = z
  .object({ kinds: z.array(StorageCacheKind).min(1).max(StorageCacheKind.options.length) })
  .strict();
export const StorageCacheClearResult = z
  .object({
    cleared: z
      .array(
        z
          .object({
            kind: StorageCacheKind,
            // partly: some of it is in use and stayed. unavailable: its drive is away, or its owner is not running.
            state: z.enum(["cleared", "partly", "unavailable"]),
            // What left the drive. A file another name still holds frees nothing. Null: it could not be counted.
            freed: count.nullable(),
          })
          .strict(),
      )
      .max(StorageCacheKind.options.length),
  })
  .strict();
export type StorageCacheClearResult = z.infer<typeof StorageCacheClearResult>;
