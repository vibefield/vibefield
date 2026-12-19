import { mkdirSync } from "node:fs";
import { open, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { LAYOUT, STORES } from "@vibefield/contracts";
import { durableRename } from "@vibefield/logging";
import { ensureRecordDirectory } from "./signed-record";

// WHERE THE PERSON'S OWN STORES LIVE. Boards with their pictures, the sparks' records and conversations, the flows' runs
// and what plugins save are in the storage vault (vault/homes.ts, handed over as `config.storage`). A fieldd with no
// vault bound (a test, a headless run) keeps them in the profile, at the paths below. A store takes its home and never
// joins a path to the data root itself, so one store has one code path and only its home knows the difference.
//
// THE RULES A STORE KEEPS, because the vault can be a drive that is unplugged at any moment:
//  1. `check()` comes before every read whose "no such file" would be taken for "nothing here", and before and after
//     every commit. A drive that went away looks exactly like an empty one.
//  2. A folder is made by `mkdir()` alone, one level at a time. A recursive mkdir would build an unplugged vault's path
//     again on the startup disk, and the next write would land there.
//  3. An unreadable file is an error, never an empty store: the next write would replace the real one.
//  4. Nothing is held for the daemon's life, and a store's stop waits for its writes and never throws for a lost drive:
//     one failed stop step keeps the vault's writer record signed, and the person locked out until a restart.

export interface StoreHome {
  /** In a storage vault, not the profile. */
  readonly managed: boolean;
  /** Throws unless this home is known to be the one that was opened. One that is gone ends the attachment for good, so
   * fieldd stops; a process too short of open files or memory to look is refused this once. */
  check(): void;
  /** Make one folder inside this home (private, its parent already there). Having it already is fine. */
  mkdir(path: string): void;
  /** Throws `code: "VAULT_SPACE"` when the drive cannot take `bytes` and keep its safety margin. For a large write; a
   * person's small edit is never refused for a margin, and the drive itself says when it is full. */
  room(bytes: number): void;
}

/** One file, whole or not at all, and on the disk when this answers (signed-record.ts `commitRecordFile`, for a store
 * that awaits): written beside as `temp`, a name in the same folder that its store sweeps and never reads, flushed,
 * renamed over `path`, and the folder flushed. The home is asked before the first byte and again before the rename, so
 * an unplugged vault's path never gains a file; and once more after, so a commit the caller is told of is on the drive
 * that was opened. `durableRename`, never a bare `rename`: without the win32 retry it carries, a scanner that holds the
 * file for a moment is a lost save (@vibefield/logging has the budget and the reasoning). */
export async function commitFile(
  home: Pick<StoreHome, "check">,
  path: string,
  data: Uint8Array | string,
  temp: string,
): Promise<void> {
  home.check();
  try {
    const file = await open(temp, "wx", 0o600);
    try {
      await file.writeFile(data);
      await file.sync();
    } finally {
      await file.close();
    }
    home.check();
    await durableRename(temp, path);
  } catch (error) {
    await rm(temp, { force: true }).catch(() => undefined);
    throw error;
  }
  await syncFolder(dirname(path));
  home.check();
}

/** A rename is on the disk once the folder it landed in is. Windows cannot open a folder to flush it, and there the
 * atomic rename stands alone. */
export async function syncFolder(path: string): Promise<void> {
  if (process.platform === "win32") return;
  const folder = await open(path, "r");
  try {
    await folder.sync();
  } finally {
    await folder.close();
  }
}

export interface BoardsHome extends StoreHome {
  /** One folder per board: its pointer (`current.json`) and its revisions. */
  readonly docs: string;
  /** The list of boards this device holds (a file). */
  readonly catalog: string;
  /** The library documents, one per account. */
  readonly library: string;
  /** The boards' pictures, `<first two hex>/<sha256>`. */
  readonly pictures: string;
  /** Pictures still arriving; on the same volume, emptied at each start, never in an export. */
  readonly arriving: string;
}

export interface SparksHome extends StoreHome {
  /** One signed record per spark. */
  readonly records: string;
  /** One folder per spark: its kept record (the crews) and its conversations. */
  readonly files: string;
  /** Conversations a clear has taken out of `files` and not yet removed; never in an export. */
  readonly cleared: string;
}

export interface FlowRunsHome extends StoreHome {
  /** One journal per run. */
  readonly runs: string;
  /** One signed record per run, its journal's anchor. */
  readonly records: string;
}

export interface PluginDataHome extends StoreHome {
  /** The folder of one plugin's saved data. */
  of(pluginId: string): string;
}

export interface StoreHomes {
  boards: BoardsHome;
  sparks: SparksHome;
  flows: FlowRunsHome;
  plugins: PluginDataHome;
}

/** The homes of a fieldd with no vault: the profile's own folders, made as each is first written. */
export function profileHomes(dataDir: string): StoreHomes {
  const at = (parts: readonly string[]) => join(dataDir, ...parts);
  const plain: StoreHome = {
    managed: false,
    check: () => {},
    mkdir: (path) => {
      mkdirSync(path, { recursive: true, mode: 0o700 });
    },
    room: () => {},
  };
  const signed: StoreHome = { ...plain, mkdir: ensureRecordDirectory };
  const docs = at(LAYOUT.DOCS_DIR);
  const pictures = at(LAYOUT.DOC_PICTURES_DIR);
  const sparkFiles = at(LAYOUT.SPARK_FILES_DIR);
  const flows = at(LAYOUT.FLOWS_DIR);
  return {
    boards: {
      ...plain,
      docs,
      catalog: join(at(LAYOUT.REGISTRIES_DIR), `${STORES.DOCS}.json`),
      library: join(docs, ".library"),
      pictures,
      arriving: join(pictures, ".arriving"),
    },
    sparks: {
      ...signed,
      records: at(LAYOUT.SPARKS_DIR),
      files: sparkFiles,
      cleared: join(sparkFiles, ".cleared"),
    },
    flows: { ...signed, runs: join(flows, "runs"), records: join(flows, "run-records") },
    plugins: { ...plain, of: (pluginId) => join(dataDir, "plugins", pluginId, "data") },
  };
}
