import { catalogEntry, type StorageDetailResult, type StoragePart } from "@vibefield/contracts";

// WHAT A TILE HOLDS (DESIGN.md §8 "Settings → Storage", a part's page, 2026-12-19). Pure: from `storage.detail`'s
// answer for a part and the names the desktop's own doors give its ids, the rows under a picked tile, largest first.
// A list the answer leaves null was not measured, and says so; it is never an empty list. App preferences' agents are
// named by the agent catalog (R23b) and their Agent Profile; an app or page by its title (the one place its space is
// printed); a board by its name; a plugin by its title.

export interface DetailRow {
  readonly key: string;
  readonly name: string;
  readonly line: string;
  readonly bytes: number;
  /** a list the detail could not measure beside one it could: its line alone, in the quiet style, after the rest */
  readonly quiet?: boolean;
}

/** One quiet row for a half of a tile the detail did not measure (2026-12-19). */
const notMeasured = (key: string, what: string): DetailRow => ({
  key: `${key}-unmeasured`,
  name: "",
  line: `${what}: not measured yet.`,
  bytes: 0,
  quiet: true,
});

/** A tile's rows: listed, asked and not yet answered, or not measured. */
export type TileRows = readonly DetailRow[] | "counting" | "unmeasured";

/** The names the page reads beside the detail, each by its id; a name it lacks reads as the kind's own word. */
export interface DetailNames {
  readonly profiles: ReadonlyMap<string, string>;
  readonly apps: ReadonlyMap<string, string>;
  readonly boards: ReadonlyMap<string, string>;
  readonly plugins: ReadonlyMap<string, string>;
}

export const NO_NAMES: DetailNames = {
  profiles: new Map(),
  apps: new Map(),
  boards: new Map(),
  plugins: new Map(),
};

const count = (n: number, one: string, many: string): string =>
  `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
const largestFirst = (rows: DetailRow[]): DetailRow[] => rows.sort((a, b) => b.bytes - a.bytes);

/** The rows of every tile of a part that lists any, from its detail; null: the detail is still being asked. */
export function tileRowsOf(
  part: StoragePart,
  detail: StorageDetailResult | "unmeasured" | null,
  names: DetailNames,
): Readonly<Record<string, TileRows>> {
  const pending = detail === null ? "counting" : "unmeasured";
  if (part === "prefs") {
    if (detail === null || detail === "unmeasured" || detail.part !== "prefs")
      return { agents: pending, setup: pending };
    const sets = new Set(detail.agents?.map((row) => row.profileSet));
    return {
      agents:
        detail.agents === null
          ? "unmeasured"
          : largestFirst(
              detail.agents.map((row) => {
                const profile = names.profiles.get(row.profileSet);
                return {
                  key: `${row.profileSet}:${row.provider}`,
                  name: catalogEntry(row.provider)?.label ?? row.provider,
                  line:
                    sets.size > 1 && profile !== undefined
                      ? `${profile} · Sign-in, settings and session files`
                      : "Sign-in, settings and session files",
                  bytes: row.bytes,
                };
              }),
            ),
      setup:
        detail.setup === null
          ? "unmeasured"
          : largestFirst([
              {
                key: "sparks",
                name: "Spark folders",
                line: count(detail.setup.sparkFolders.count, "folder", "folders"),
                bytes: detail.setup.sparkFolders.bytes,
              },
              {
                key: "skills",
                name: "Skills",
                line: count(detail.setup.skills.count, "skill", "skills"),
                bytes: detail.setup.skills.bytes,
              },
              {
                key: "profiles",
                name: "Agent Profiles",
                line: count(detail.setup.profiles.count, "profile", "profiles"),
                bytes: detail.setup.profiles.bytes,
              },
              {
                key: "flows",
                name: "Flow scripts",
                line: count(detail.setup.flows.count, "script", "scripts"),
                bytes: detail.setup.flows.bytes,
              },
              {
                key: "settings",
                name: "Settings and MCP servers",
                line: "",
                bytes: detail.setup.settings.bytes,
              },
            ]),
    };
  }
  if (part === "vault") {
    if (detail === null || detail === "unmeasured" || detail.part !== "vault")
      return { published: pending, boards: pending, appdata: pending };
    // each board by its own document; the pictures they keep, kept once for all of them, on one row after them; a
    // board's own picture count only where it is known
    const pictures = detail.pictures;
    const boards =
      detail.boards === null
        ? "unmeasured"
        : [
            ...largestFirst(
              detail.boards.map((row) => ({
                key: row.boardId,
                name: names.boards.get(row.boardId) ?? "A board",
                line: row.pictures === null ? "" : count(row.pictures, "picture", "pictures"),
                bytes: row.bytes,
              })),
            ),
            ...(pictures === null || pictures.count === 0
              ? []
              : [
                  {
                    key: "pictures",
                    name: "Pictures on your boards",
                    line: `${count(pictures.count, "picture", "pictures")}, each kept once however many boards show it`,
                    bytes: pictures.bytes,
                  },
                ]),
          ];
    const unshown = detail.unshownPictures;
    return {
      published:
        detail.apps === null
          ? "unmeasured"
          : largestFirst(
              detail.apps.map((row) => ({
                key: row.artifactId,
                name: names.apps.get(row.artifactId) ?? "An app or page",
                line: count(row.versions, "version", "versions"),
                bytes: row.bytes,
              })),
            ),
      boards:
        boards === "unmeasured"
          ? boards
          : [
              ...boards,
              ...(unshown === null || unshown.count === 0
                ? []
                : [
                    {
                      key: "unshown",
                      name: "Pictures no board shows",
                      line: "Taken off their boards, past any undo, and shown on none of your computers.",
                      bytes: unshown.bytes,
                    },
                  ]),
              // the pictures' total not measured: said, so the boards' rows never pass for the whole tile
              ...(pictures === null ? [notMeasured("pictures", "Pictures")] : []),
            ],
      appdata:
        detail.appData === null && detail.plugins === null
          ? "unmeasured"
          : [
              ...largestFirst([
                ...(detail.appData ?? []).map((row) => ({
                  key: `app:${row.artifactId}`,
                  name: names.apps.get(row.artifactId) ?? "An app",
                  line: "App",
                  bytes: row.bytes,
                })),
                ...(detail.plugins ?? []).map((row) => ({
                  key: `plugin:${row.pluginId}`,
                  name: names.plugins.get(row.pluginId) ?? "A plugin",
                  line: "Plugin",
                  bytes: row.bytes,
                })),
              ]),
              // a half not measured says so, so the rows never pass for the whole tile
              ...(detail.appData === null ? [notMeasured("apps", "Apps")] : []),
              ...(detail.plugins === null ? [notMeasured("plugin-data", "Plugins")] : []),
            ],
    };
  }
  return {};
}

/** The Sparks tile's rows: each spark's own space in the vault, largest first, named as `compose.sparks.list` names it
 * and counted by the conversations History keeps for it (`compose.sparks.history`); null: the detail is still being
 * asked. A spark the list no longer names reads as the kind's own word. */
export function sparkRowsOf(
  detail: StorageDetailResult | "unmeasured" | null,
  sparks: ReadonlyMap<string, { readonly name: string; readonly conversations: number | null }>,
): TileRows {
  if (detail === null) return "counting";
  if (detail === "unmeasured" || detail.part !== "vault" || detail.sparks === null)
    return "unmeasured";
  return largestFirst(
    detail.sparks.map((row) => {
      const spark = sparks.get(row.sparkId);
      return {
        key: row.sparkId,
        name: spark?.name ?? "A spark",
        line:
          spark === undefined || spark.conversations === null
            ? ""
            : count(spark.conversations, "conversation", "conversations"),
        bytes: row.bytes,
      };
    }),
  );
}
