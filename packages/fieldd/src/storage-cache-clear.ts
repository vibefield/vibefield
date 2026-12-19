import { lstat, readdir, realpath, rmdir, unlink } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import type { StorageCacheClearResult, StorageCacheKind } from "@vibefield/contracts";
import { isLitter } from "./vault/migration-io";

// Settings → Storage's Clear cache (2026-12-19), fieldd's half. Each kind is cleared by the service that owns its
// folders, and an owner removes only what it can show is idle: something in use stays and the answer says `partly`.
// Nothing here takes a path from a caller. What a clear frees is counted as it goes, file by file, so a file that
// another name still holds counts as nothing.

/** What one owner did: what left the drive, and how many things stayed because they are in use or would not go. */
export interface Cleared {
  freed: number;
  kept: number;
}
export const nothingCleared = (): Cleared => ({ freed: 0, kept: 0 });
export function addCleared(into: Cleared, more: Cleared): Cleared {
  into.freed += more.freed;
  into.kept += more.kept;
  return into;
}

/** A folder a clear is about to list, held to be itself: a real folder, where its parent has it, and never a link
 * that leads to another. `removeTree` follows no link below the path it is given; this is the path it is given.
 * False when the folder is not there; anything else that is not the folder itself throws, and the clear goes no
 * further. The folders above are not read again: a profile may sit behind a link of the system's own. */
export async function ownFolder(path: string): Promise<boolean> {
  let found: Awaited<ReturnType<typeof lstat>>;
  try {
    found = await lstat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
  if (
    !found.isDirectory() ||
    (await realpath(path)) !== join(await realpath(dirname(path)), basename(path))
  )
    throw new Error("A folder to clear is not the folder it should be");
  return true;
}

/** Removes a file, or a folder with everything in it, and counts what left the drive: a file's blocks when this was
 * its last name. A link is removed as a link and never followed. A folder of another drive is left where it is.
 * What would not go is counted in `kept`, and its folders stay. Nothing there is nothing done. */
export async function removeTree(path: string): Promise<Cleared> {
  const done = nothingCleared();
  async function visit(at: string, device: bigint | undefined): Promise<boolean> {
    const found = await lstat(at, { bigint: true }).catch(() => undefined);
    if (!found) return true;
    if (device !== undefined && found.dev !== device) {
      done.kept++;
      return false;
    }
    try {
      if (!found.isDirectory()) {
        await unlink(at);
        if (found.isFile() && found.nlink <= 1n)
          done.freed += Number(
            process.platform === "win32" || found.blocks < 0n ? found.size : found.blocks * 512n,
          );
        return true;
      }
      let empty = true;
      for (const name of await readdir(at))
        if (!(await visit(join(at, name), found.dev))) empty = false;
      if (empty) await rmdir(at);
      return empty;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return true;
      done.kept++;
      return false;
    }
  }
  await visit(path, undefined);
  return done;
}

/** How many things a folder holds; none when it is not there. What a file browser leaves in a folder it shows is not
 * one of them: it would be counted as something that stayed for ever. */
export async function entriesIn(path: string): Promise<number> {
  try {
    return (await readdir(path)).filter((name) => !isLitter(name)).length;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return 0;
    throw error;
  }
}

/** Previews: the pictures of the pages made from History that nothing is serving go, by their own service's word,
 * and each is drawn again when its page is next opened. What would not come back, or may still be named, stays and
 * is counted: `pictures`, how many published apps and live pages have a picture (it is taken when one is published
 * and at no later opening), and what `stills` holds, a folder per conversation whose pictures that conversation may
 * still name, kept by a rule of age of their own. */
export function previews(sources: {
  made: () => Promise<Cleared | undefined>;
  pictures?: () => number;
  stills?: string;
}): CacheOwner {
  return async () => {
    const done = await sources.made();
    if (!done) return undefined;
    done.kept += sources.pictures?.() ?? 0;
    if (sources.stills !== undefined) done.kept += await entriesIn(sources.stills);
    return done;
  };
}

/** Logs and reports: each keeper removes its own finished files. What `left` names stays and is counted, never
 * removed: a folder the same tile measures that is another program's to clear (the shell's crash reports, with its
 * reporter's own records). */
export function logsAndReports(sources: {
  keepers: readonly (() => Promise<Cleared>)[];
  left?: readonly string[];
}): CacheOwner {
  return async () => {
    const done = nothingCleared();
    for (const clear of sources.keepers) addCleared(done, await clear());
    for (const folder of sources.left ?? []) done.kept += await entriesIn(folder);
    return done;
  };
}

/** Temporary files: what the sparks' own clear moved aside and never removed goes, by that clear's own word. What
 * cannot be shown idle from here stays and is counted: a picture arriving on a board is a person's own being placed,
 * and History's working folder is its daemon's for as long as the daemon may run. `inUse` names those folders, after
 * `check` has said their drive is the one that was opened. */
export function temporaryFiles(sources: {
  aside: () => Promise<Cleared>;
  check?: () => void;
  inUse?: readonly string[];
}): CacheOwner {
  return async () => {
    const done = await sources.aside();
    sources.check?.();
    for (const folder of sources.inUse ?? []) done.kept += await entriesIn(folder);
    sources.check?.();
    return done;
  };
}

/** A kind's owner: it clears what it can show is idle, or answers undefined when it cannot be asked now (its drive
 * is away, its service is not running). */
export type CacheOwner = () => Promise<Cleared | undefined>;

/** The door's work: the kinds asked, one after another, and one clear at a time whoever asks. `after` runs once
 * something was asked of an owner, so what the cache held before is no longer said. */
export function storageCacheClear(
  owners: Partial<Record<StorageCacheKind, CacheOwner>>,
  after: () => Promise<void> = async () => {},
) {
  let queue: Promise<unknown> = Promise.resolve();
  async function clear(kinds: readonly StorageCacheKind[]): Promise<StorageCacheClearResult> {
    const cleared: StorageCacheClearResult["cleared"] = [];
    for (const kind of [...new Set(kinds)]) {
      const done = await owners[kind]?.().catch(() => undefined);
      cleared.push(
        done
          ? { kind, state: done.kept > 0 ? "partly" : "cleared", freed: done.freed }
          : { kind, state: "unavailable", freed: null },
      );
    }
    await after().catch(() => undefined);
    return { cleared };
  }
  return (kinds: readonly StorageCacheKind[]): Promise<StorageCacheClearResult> => {
    const run = queue.then(() => clear(kinds));
    queue = run.catch(() => undefined);
    return run;
  };
}
