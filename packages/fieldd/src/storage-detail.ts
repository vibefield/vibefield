import { lstat, opendir, readdir } from "node:fs/promises";
import { basename, join } from "node:path";
import {
  ArtifactId,
  isWellFormedPluginId,
  LAYOUT,
  PluginId,
  SparkId,
  StorageDetailResult,
} from "@vibefield/contracts";
import type { PluginDataHome, StoreHomes } from "./store-homes";

// Settings → Storage's pages (2026-12-19): what one part lists under its tiles. Asked when a page opens, never on a
// timer, and windows that ask together share one walk per part. Every answer is sizes, counts and the ids the
// desktop's other doors already answer: no path leaves here. A list this cannot measure is null, never empty.

type Detail<P extends StorageDetailResult["part"]> = Extract<StorageDetailResult, { part: P }>;

/** The Agent Profiles as their own service lists them: how many there are besides This Mac, and each agent's folder. */
export type AgentFolders = () => Promise<{
  profiles: number;
  roots: { profileSet: string; provider: string; root: string }[];
}>;

export interface StorageDetailSources {
  agents?: AgentFolders;
  /** A bound vault's homes. With no vault the vault's part is not measured. */
  homes?: Pick<StoreHomes, "sparks" | "boards"> & {
    plugins: PluginDataHome & { readonly root: string };
  };
  /** What each published app and page keeps, with its versions and how many of them are old, by the publishing
   * service's own word. Without it the list is not measured. */
  apps?: () => Promise<
    { artifactId: string; versions: number; bytes: number; oldVersions: number }[] | null
  >;
  /** The boards a window may open here, as the list door answers them. Without it no board is listed. */
  boards?: () => readonly string[];
  /** What each app this desktop publishes saved, by the data store's own word. Null: no account's data is mounted. */
  appData?: () => Promise<{ appKey: string; bytes: number }[] | null>;
}

/** What a file or a folder takes on its drive, and how many files it holds: blocks allocated, or bytes where the
 * platform counts no blocks, with a file of several names counted once per `seen`. A link, a folder of another drive
 * and anything that is neither a file nor a folder are left out, as the report leaves them out. Nothing there is
 * zero. */
async function tally(
  path: string,
  seen = new Set<string>(),
): Promise<{ count: number; bytes: number }> {
  let count = 0;
  let bytes = 0;
  async function visit(at: string, device: bigint | undefined, depth: number): Promise<void> {
    const found = await lstat(at, { bigint: true }).catch(() => undefined);
    if (!found || depth > 128 || (device !== undefined && found.dev !== device)) return;
    if (found.isFile()) {
      if (found.nlink > 1n) {
        const key = `${found.dev}:${found.ino}`;
        if (seen.has(key)) return;
        seen.add(key);
      }
      count++;
      bytes += Number(
        process.platform === "win32" || found.blocks < 0n ? found.size : found.blocks * 512n,
      );
    } else if (found.isDirectory()) {
      const dir = await opendir(at).catch(() => undefined);
      if (!dir) return;
      for await (const entry of dir) await visit(join(at, entry.name), found.dev, depth + 1);
    }
  }
  await visit(path, undefined, 0);
  return { count, bytes };
}
/** What a file or a folder takes on its drive (`tally`'s bytes). */
export async function sizeOf(path: string, seen = new Set<string>()): Promise<number> {
  return (await tally(path, seen)).bytes;
}

/** The names directly in a folder: its folders, or everything else. None when it is not there. */
async function namesIn(path: string, folders: boolean): Promise<string[]> {
  const entries = await readdir(path, { withFileTypes: true }).catch(() => []);
  return entries.filter((entry) => entry.isDirectory() === folders).map((entry) => entry.name);
}

/** The profile's part: each agent's own folder by Agent Profile, and the parts of what a person set up. The setup's
 * parts are the places the report measures as `setup` (vault/legacy-inventory.ts), so they add up to its row. */
async function prefs(root: string, sources: StorageDetailSources): Promise<Detail<"prefs">> {
  const at = (parts: readonly string[]) => join(root, ...parts);
  const known = await sources.agents?.().catch(() => undefined);
  let agents: NonNullable<Detail<"prefs">["agents"]> | null = null;
  let setup: Detail<"prefs">["setup"] = null;
  if (known) {
    const seen = new Set<string>();
    const rows = new Map<string, NonNullable<Detail<"prefs">["agents"]>[number]>();
    for (const { profileSet, provider, root: folder } of known.roots) {
      const key = `${profileSet}\0${provider}`;
      const row = rows.get(key) ?? { provider, profileSet, bytes: 0 };
      row.bytes += await sizeOf(folder, seen);
      rows.set(key, row);
    }
    agents = [...rows.values()].sort((a, b) => b.bytes - a.bytes).slice(0, 256);

    const kept = new Set<string>();
    const sparks = at(LAYOUT.SPARK_HOMES_DIR);
    const skills = at(LAYOUT.AGENT_SKILLS_DIR);
    const flows = at(LAYOUT.FLOWS_LIBRARY_DIR);
    // a skill is a folder under its profile's, or a link to one
    let skillCount = 0;
    for (const set of await namesIn(skills, true))
      skillCount += (await readdir(join(skills, set)).catch(() => [])).length;
    // each plugin's own settings; its code and its working folder are not a person's setup
    let settings =
      (await sizeOf(at(LAYOUT.SETTINGS_DOC.slice(0, -1)), kept)) +
      (await sizeOf(at(LAYOUT.TERMINAL_CONFIG_FILE), kept)) +
      (await sizeOf(at(LAYOUT.AGENT_EXTENSIONS_DIR), kept));
    const plugins = join(root, "plugins");
    const own = [LAYOUT.PLUGINS_INSTALLED_DIR, LAYOUT.PLUGIN_CATALOG_DIR].map(at);
    for (const id of await namesIn(plugins, true))
      if (isWellFormedPluginId(id) && !own.includes(join(plugins, id)))
        settings += await sizeOf(join(plugins, id, "config.json"), kept);
    setup = {
      sparkFolders: {
        count: (await namesIn(sparks, true)).length,
        bytes: await sizeOf(sparks, kept),
      },
      skills: { count: skillCount, bytes: await sizeOf(skills, kept) },
      profiles: {
        count: known.profiles,
        bytes: await sizeOf(at(LAYOUT.AGENT_PROFILES_FILE), kept),
      },
      flows: { count: (await namesIn(flows, false)).length, bytes: await sizeOf(flows, kept) },
      settings: { bytes: settings },
    };
  }
  return { part: "prefs", measuredAt: Date.now(), agents, setup };
}

/** A list of the vault's part, or null when its home is away or cannot be read. */
async function listed<T>(read: () => Promise<T[]>, most: number): Promise<T[] | null> {
  try {
    return (await read()).slice(0, most);
  } catch {
    return null;
  }
}
const largestFirst = (a: { bytes: number }, b: { bytes: number }) => b.bytes - a.bytes;

/** Each spark's own record and its folder of crews and conversations. A name that is no spark's id (a file set
 * aside, one still being written) is in the tile's total and in no row. */
async function sparksOf(home: StoreHomes["sparks"]) {
  home.check();
  const seen = new Set<string>();
  const rows = new Map<string, { sparkId: string; bytes: number }>();
  const add = async (name: string, path: string) => {
    if (!SparkId.safeParse(name).success) return;
    const row = rows.get(name) ?? { sparkId: name, bytes: 0 };
    row.bytes += await sizeOf(path, seen);
    rows.set(name, row);
  };
  for (const file of await namesIn(home.records, false))
    if (file.endsWith(".json")) await add(file.slice(0, -".json".length), join(home.records, file));
  for (const folder of await namesIn(home.files, true)) await add(folder, join(home.files, folder));
  home.check();
  return [...rows.values()].sort(largestFirst);
}

/** What each plugin saved: one folder per plugin, named by the home's own rule for a plugin's id. A folder that is no
 * plugin's is in the tile's total and in no row. */
async function pluginsOf(home: PluginDataHome & { readonly root: string }) {
  home.check();
  const seen = new Set<string>();
  const rows: { pluginId: string; bytes: number }[] = [];
  for (const folder of await namesIn(home.root, true)) {
    const pluginId = [folder, folder.slice(1)].find(
      (id) => PluginId.safeParse(id).success && home.of(id) === join(home.root, folder),
    );
    if (pluginId !== undefined)
      rows.push({ pluginId, bytes: await sizeOf(join(home.root, folder), seen) });
  }
  home.check();
  return rows.sort(largestFirst);
}

/** What each published app saved. An app's key is its artifact id; a key that is not one names no row. */
async function appDataOf(read: NonNullable<StorageDetailSources["appData"]>) {
  const rows = await read().catch(() => null);
  return (
    rows
      ?.filter((row) => ArtifactId.safeParse(row.appKey).success)
      .map((row) => ({ artifactId: row.appKey, bytes: row.bytes }))
      .sort(largestFirst)
      .slice(0, 4096) ?? null
  );
}

/** What each published app and page keeps. An id that is not an artifact's names no row. */
async function appsOf(read: NonNullable<StorageDetailSources["apps"]>) {
  const rows = await read().catch(() => null);
  return (
    rows
      ?.filter((row) => ArtifactId.safeParse(row.artifactId).success)
      .map(({ artifactId, versions, bytes, oldVersions }) => ({
        artifactId,
        versions,
        bytes,
        oldVersions,
      }))
      .sort(largestFirst)
      .slice(0, 4096) ?? null
  );
}

/** Each board a window may open here, as its own document: its pointer and its revisions. How many pictures a board
 * shows is not known here (nothing in fieldd reads what is inside a board), so a row says null for it. A board whose
 * files are kept and that no list names (a deleted one) is in the tile's total and in no row. */
async function boardsOf(home: StoreHomes["boards"], listed: readonly string[]) {
  home.check();
  const seen = new Set<string>();
  const rows: { boardId: string; bytes: number; pictures: null }[] = [];
  // an id names a folder here only when it is one name and not a way out of the boards' folder
  for (const boardId of new Set(listed))
    if (basename(boardId) === boardId && boardId !== "." && boardId !== "..")
      rows.push({ boardId, bytes: await sizeOf(join(home.docs, boardId), seen), pictures: null });
  home.check();
  return rows.sort(largestFirst);
}

/** Every picture the boards keep, each kept once whatever shows it. */
async function picturesOf(home: StoreHomes["boards"]) {
  home.check();
  const total = await tally(home.pictures);
  home.check();
  return total;
}

/** The vault's part. `apps` is the publishing service's to answer, through `sources.apps`. */
async function vault(sources: StorageDetailSources): Promise<Detail<"vault">> {
  const { homes, appData, apps, boards } = sources;
  /** Null when its home is away or cannot be read. */
  const measured = async <T>(what: () => Promise<T>): Promise<T | null> => what().catch(() => null);
  return {
    part: "vault",
    measuredAt: Date.now(),
    apps: homes && apps ? await appsOf(apps) : null,
    boards: homes && boards ? await listed(() => boardsOf(homes.boards, boards()), 4096) : null,
    pictures: homes ? await measured(() => picturesOf(homes.boards)) : null,
    unshownPictures: null,
    sparks: homes ? await listed(() => sparksOf(homes.sparks), 1024) : null,
    appData: homes && appData ? await appDataOf(appData) : null,
    plugins: homes ? await listed(() => pluginsOf(homes.plugins), 1024) : null,
  };
}

export function storageDetail(root: string, sources: StorageDetailSources = {}) {
  const running = new Map<string, Promise<StorageDetailResult>>();
  return (part: StorageDetailResult["part"]): Promise<StorageDetailResult> => {
    let walk = running.get(part);
    if (!walk) {
      walk = (part === "prefs" ? prefs(root, sources) : vault(sources))
        .then((answer) => StorageDetailResult.parse(answer))
        .finally(() => running.delete(part));
      running.set(part, walk);
    }
    return walk;
  };
}
