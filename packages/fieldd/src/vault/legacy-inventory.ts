import type { BigIntStats } from "node:fs";
import { lstat, readdir, realpath, statfs } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { isWellFormedPluginId, LAYOUT } from "@vibefield/contracts";
import { STORAGE_SAMPLES_FILE } from "../storage-history";

// These are reporting boundaries only. In particular, Rosetta owns the mappings
// from its physical stores to profiles, generations and the shared Sparks store.
// A path takes the kind of the nearest folder above it that is named here.
const roots = new Map<string, string>();
function group(kind: string, ...paths: (readonly string[])[]) {
  for (const path of paths) roots.set(path.join("/"), kind);
}
group("app-data", [...LAYOUT.DOCS_DIR, ".app-data"]);
group("boards", LAYOUT.DOCS_DIR);
group("publications", LAYOUT.ARTIFACT_PUBLISHED_DIR);
group("captured-pages", LAYOUT.ARTIFACT_MADE_DIR);
group("history-exports", LAYOUT.DRIVE_IMPORT_DIR);
group(
  "previews",
  LAYOUT.ARTIFACT_PREVIEWS_DIR,
  LAYOUT.ARTIFACT_MADE_PREVIEWS_DIR,
  LAYOUT.PAGES_STILLS_DIR,
);
group("browser-profiles", LAYOUT.BROWSER_PROFILES_DIR);
// Each agent's own folder under an Agent Profile. A CLI's home outside the profile is not VibeField's to measure.
group("agents", LAYOUT.AGENT_PROFILE_SETS_DIR, LAYOUT.AGENT_ROOTS_DIR);
// What a person set up, which an export carries (carried.ts names the same places): the settings document, the
// terminal's settings, the Agent Profiles, their MCP servers and skills, the spark folders and the flow scripts.
// Each plugin's settings join them below.
group(
  "setup",
  LAYOUT.SETTINGS_DOC.slice(0, -1),
  LAYOUT.TERMINAL_CONFIG_FILE,
  LAYOUT.AGENT_PROFILES_FILE,
  LAYOUT.AGENT_EXTENSIONS_DIR,
  LAYOUT.AGENT_SKILLS_DIR,
  LAYOUT.SPARK_HOMES_DIR,
  LAYOUT.FLOWS_LIBRARY_DIR,
);
// The sparks' records and files of a profile with no vault. With one they are the vault's.
group("sparks", LAYOUT.SPARKS_DIR, LAYOUT.SPARK_FILES_DIR);
group("diagnostics", LAYOUT.CRASH_DIR, LAYOUT.VITALS_CAPTURES_DIR, LAYOUT.VITALS_INCIDENTS_DIR);
// What VibeField keeps to run here. The rest of `agents/` is its own records of sessions and runs, and the audit
// ledger is a signed chain that is never cleared as a log is.
group(
  "controls",
  LAYOUT.AGENTS_DIR,
  LAYOUT.AUDIT_DIR,
  LAYOUT.REGISTRIES_DIR,
  LAYOUT.NATIVE_DIR,
  LAYOUT.INDEX_AUTH_DIR,
  LAYOUT.INDEX_DAEMONS_DIR,
  LAYOUT.INDEX_ENROLLMENT_FILE,
  LAYOUT.INDEX_MARKS_FILE,
  LAYOUT.INDEX_MARKS_KEY_FILE,
);
const runtimeDirs = [LAYOUT.FIELDD_RUN_DIR, LAYOUT.NATIVE_RUN_DIR].map(
  (path) => `${path.join("/")}/`,
);
const db = LAYOUT.INDEX_DB.join("/");
const ledger = [...LAYOUT.INDEX_DIR, "rosetta.ledger"].join("/");
const browsers = `${LAYOUT.BROWSER_PROFILES_DIR.join("/")}/`;
const plugins = "plugins/";
/** The folders of `plugins/` that are VibeField's own, though a plugin could be called so. */
const pluginFolders = [LAYOUT.PLUGINS_INSTALLED_DIR, LAYOUT.PLUGIN_CATALOG_DIR].map((path) =>
  path.join("/"),
);

function category(path: string, parent: string) {
  if (path.startsWith(db) || path.startsWith(ledger)) return "history";
  if (path.startsWith(browsers)) {
    // Electron session.fromPath profile caches. Site storage, cookies and
    // service-worker CacheStorage remain part of the browser profile.
    const parts = path.slice(browsers.length).split("/");
    if (parts.length === 2 && ["Cache", "Code Cache", "GPUCache"].includes(parts[1]!))
      return "browser-caches";
  }
  if (path.startsWith(plugins)) {
    // A plugin's settings go with an export. Its code and its working folder stay VibeField's own.
    const [id, file, ...deeper] = path.slice(plugins.length).split("/");
    if (
      file === "config.json" &&
      !deeper.length &&
      isWellFormedPluginId(id ?? "") &&
      !pluginFolders.includes(plugins + id)
    )
      return "setup";
  }
  return roots.get(path) ?? parent;
}

/** The profile's own folders in the order they are walked: History's first, then by name. A file of several names
 * is charged to the first one walked, and a page History exports is another name for a file History keeps: walked
 * this way it is History's, and the export's row holds only what clearing it would free. */
function historyFirst(names: string[]) {
  const [history] = LAYOUT.INDEX_DIR;
  return names.sort((a, b) => Number(b === history) - Number(a === history) || (a < b ? -1 : 1));
}

function bytes(value: bigint) {
  return value >= 0n && value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : null;
}
type Usage = {
  files: number;
  logical: bigint;
  unique: bigint | null;
  allocated: bigint | null;
  partial: boolean;
};
function empty(): Usage {
  return {
    files: 0,
    logical: 0n,
    unique: 0n,
    allocated: process.platform === "win32" ? null : 0n,
    partial: false,
  };
}
function result(row: Usage) {
  return {
    files: row.files,
    logical: bytes(row.logical),
    unique: row.unique === null ? null : bytes(row.unique),
    allocated: row.allocated === null ? null : bytes(row.allocated),
    partial: row.partial,
  };
}

async function unbound(root: string) {
  // Even a dangling link or unreadable binding must prevent a legacy scan.
  for (const name of [
    "storage-vault.v1.json",
    "storage-vault.required.json",
    "storage-vault.authority.json",
    "storage-recovery.v1.json",
    "storage-migration.v1.lock",
  ]) {
    try {
      await lstat(join(root, name));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
      throw error;
    }
    throw new Error("Legacy inventory requires an unbound profile");
  }
}

/** Offline metadata scan of regular files in one existing profile. Logical
 * bytes count paths. Unique length and estimated allocation charge a hard link
 * to its first path in traversal order: History's folder, then the rest by name. Neither predicts space reclaimed.
 * Skipped entries make measured sums partial. Null means an unknown quantity. */
export async function legacyInventory(profile: string) {
  return scanProfile(profile, true);
}

/** A live local read counts the profile separately from the vault. */
export async function profileInventory(profile: string) {
  return scanProfile(profile, false);
}

async function scanProfile(profile: string, requireUnbound: boolean) {
  if (!isAbsolute(profile)) throw new Error("Expected an absolute profile directory");
  const root = resolve(profile);
  if (profile.split(process.platform === "win32" ? /[\\/]/ : "/").includes(".."))
    throw new Error("Expected a profile path without parent traversal");
  const start = await lstat(root, { bigint: true });
  if (dirname(root) === root || !start.isDirectory() || relative(root, await realpath(root)) !== "")
    throw new Error("Expected a real profile directory");
  if (requireUnbound) await unbound(root);

  const rows = new Map<string, Usage>();
  const totals = empty();
  const seen = new Set<bigint>();
  const skipped = { links: 0, otherVolumes: 0, special: 0, unreadable: 0, changed: 0, tooDeep: 0 };
  function row(kind: string) {
    const current = rows.get(kind) ?? empty();
    rows.set(kind, current);
    return current;
  }
  function skip(kind: string, reason: keyof typeof skipped) {
    skipped[reason]++;
    row(kind).partial = totals.partial = true;
  }
  function count(kind: string, file: BigIntStats) {
    const linked = file.nlink > 1n;
    const unknown = linked && file.ino === 0n;
    const duplicate = linked && seen.has(file.ino);
    if (linked) seen.add(file.ino);
    for (const usage of [row(kind), totals]) {
      usage.files++;
      usage.logical += file.size;
      if (unknown) {
        usage.unique = usage.allocated = null;
        usage.partial = true;
      } else if (!duplicate) {
        if (usage.unique !== null) usage.unique += file.size;
        if (file.blocks < 0n) usage.allocated = null;
        else if (usage.allocated !== null) usage.allocated += file.blocks * 512n;
      }
    }
  }

  async function visit(
    path: string,
    rel: string,
    kind: string,
    before: BigIntStats,
    depth: number,
  ): Promise<void> {
    if (before.isSymbolicLink()) return skip(kind, "links");
    if (before.dev !== start.dev) return skip(kind, "otherVolumes");
    // Do not attribute the inventory's own bounded aggregates to user growth.
    if (!requireUnbound && before.isFile() && rel === `fieldd/${STORAGE_SAMPLES_FILE}`) return;
    if (before.isFile()) return count(kind, before);
    // A live daemon's socket is a control endpoint and holds no file data.
    // Counting it as a skipped file would invalidate every growth reading.
    if (!requireUnbound && before.isSocket() && runtimeDirs.some((dir) => rel.startsWith(dir)))
      return;
    if (!before.isDirectory()) return skip(kind, "special");
    if (depth > 128) return skip(kind, "tooDeep");
    if (relative(path, await realpath(path)) !== "") return skip(kind, "links");
    const entries = await readdir(path);
    const current = await lstat(path, { bigint: true });
    if (!current.isDirectory() || current.dev !== before.dev || current.ino !== before.ino)
      return skip(kind, "changed");
    for (const name of path === root ? historyFirst(entries) : entries.sort()) {
      const child = join(path, name);
      const key = rel ? `${rel}/${name}` : name;
      const owner = category(key, kind);
      try {
        await visit(child, key, owner, await lstat(child, { bigint: true }), depth + 1);
      } catch (error) {
        if (!(error as NodeJS.ErrnoException).code) throw error;
        skip(owner, "unreadable");
      }
    }
    const after = await lstat(path, { bigint: true });
    if (after.dev !== before.dev || after.ino !== before.ino || after.mtimeNs !== before.mtimeNs) {
      if (path === root && (requireUnbound || after.dev !== before.dev || after.ino !== before.ino))
        throw new Error("Profile changed during inventory");
      skip(kind, "changed");
    }
  }
  await visit(root, "", "other", start, 0);
  const stat = await statfs(root, { bigint: true }).catch(() => undefined);
  const disk = stat && stat.blocks > 0n && stat.bsize > 0n ? stat : undefined;
  if (requireUnbound) await unbound(root);
  return {
    layout: "legacy",
    scope: "profile-only",
    measuredAt: Date.now(),
    partial: totals.partial,
    volume: {
      device: String(start.dev),
      total: disk ? bytes(disk.blocks * disk.bsize) : null,
      free: disk ? bytes(disk.bavail * disk.bsize) : null,
    },
    totals: result(totals),
    categories: [...rows].map(([kind, usage]) => ({ kind, ...result(usage) })),
    skipped,
  };
}
