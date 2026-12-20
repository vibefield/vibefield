import {
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
  lstatSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { chmod, lstat, opendir, rmdir, unlink } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { LAYOUT, type UserRecord, type UsersFile } from "@vibefield/contracts";
import { UsersError } from "./errors";
import type { UsersLockDeps } from "./lock";
import { ulid } from "./ulid";
import {
  assertUserRootBudget,
  createPrivateUserDir,
  defaultUserName,
  mutateUsersFile,
  userRootFor,
} from "./users-file";

// Delete all data (2026-12-19): what removing ONE person from this computer needs of the user directory, kept beside
// the code that makes a person. Three things, and nothing here decides to delete:
//  · the marker in a person's root that says their deletion has begun. From the moment it is whole on the disk the
//    deletion is finished, never undone: fieldd refuses to start on that root, and the desktop finishes every marked
//    root at its next start, before it resolves who is attached;
//  · the person's record leaving users.json with a new person in its place, in one publish, so the file never names
//    nobody and never names a person whose root is being removed;
//  · the one remover both the desktop (the root, the logs) and fieldd's offline worker (the vault) use. It never
//    follows a link, never crosses onto another drive and never removes the folder it was given.

/** In a person's root while their data is being removed. Outside the migratable LAYOUT, as the storage markers are. */
export const DELETION_MARKER = "storage-deletion.v1.json";

/** The three files in a person's root that say where their vault is and prove it (fieldd's vault/authority.ts owns
 * them and its test holds these names to its own). A deletion keeps them until the vault is gone: they are the only
 * record of where it lies. */
export const VAULT_BINDING_FILES = [
  "storage-vault.v1.json",
  "storage-vault.required.json",
  "storage-vault.authority.json",
] as const;

/** Where the vault stands in a deletion: still to be removed, removed, or the person never had one. */
export type DeletionVault = "bound" | "removed" | "none";

export interface DeletionMarker {
  readonly version: 1;
  /** Whose deletion this is. A root whose record names somebody else is refused, never removed. */
  readonly userId: string;
  readonly vault: DeletionVault;
  /** What the last try left: how many things of this person would not go. Absent: nothing was left, or no try has
   * ended yet. The next try is measured against it. */
  readonly left?: number;
  /** How many starts in a row left as much as the try before them. Absent: none. The desktop counts it, and stops
   * promising a next start after the second. */
  readonly stalled?: number;
}

const FUID = /^[1-9][0-9]{0,9}$/;

function refused(message: string, cause?: unknown): UsersError {
  return new UsersError("deletion-refused", message, cause);
}

export function deletionMarkerPath(userRoot: string): string {
  return join(userRoot, DELETION_MARKER);
}

/** The person's root by its own shape, or a refusal: exactly `<rootReal>/users/<fuid>`, a directory and no link at
 * any step of its path. Answers the fuid. Nothing is removed from a root that has not passed here. */
export function assertPersonRoot(rootReal: string, userRoot: string): number {
  const name = basename(userRoot);
  if (
    !isAbsolute(userRoot) ||
    resolve(userRoot) !== userRoot ||
    !FUID.test(name) ||
    userRoot !== join(rootReal, ...LAYOUT.USERS_DIR, name)
  )
    throw refused("not a person's root under this VibeField root");
  let real: string;
  try {
    if (!lstatSync(userRoot).isDirectory()) throw refused("a person's root must be a folder");
    real = realpathSync.native(userRoot);
  } catch (error) {
    if (error instanceof UsersError) throw error;
    throw refused("a person's root could not be inspected", error);
  }
  if (real !== userRoot) throw refused("a person's root is reached through a link");
  return Number(name);
}

/** The marker of this root: null when there is none. One that is a link, is not a plain file or does not parse is
 * refused: an unreadable marker authorizes nothing. */
export function readDeletionMarker(userRoot: string): DeletionMarker | null {
  const path = deletionMarkerPath(userRoot);
  const before = lstatSync(path, { throwIfNoEntry: false });
  if (before === undefined) return null;
  if (!before.isFile() || before.nlink !== 1) throw refused("the deletion marker is not a file");
  let raw: string;
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const held = fstatSync(fd);
    if (!held.isFile() || held.ino !== before.ino || held.dev !== before.dev || held.size > 4096)
      throw refused("the deletion marker changed while it was read");
    raw = readFileSync(fd, "utf8");
  } finally {
    closeSync(fd);
  }
  let marker: Partial<DeletionMarker> | null;
  try {
    marker = JSON.parse(raw) as Partial<DeletionMarker> | null;
  } catch (error) {
    throw refused("the deletion marker does not parse", error);
  }
  if (
    marker?.version !== 1 ||
    typeof marker.userId !== "string" ||
    marker.userId.length === 0 ||
    (marker.vault !== "bound" && marker.vault !== "removed" && marker.vault !== "none")
  )
    throw refused("the deletion marker is not one this version wrote");
  const count = (value: unknown): value is number =>
    typeof value === "number" && Number.isSafeInteger(value) && value > 0;
  return {
    version: 1,
    userId: marker.userId,
    vault: marker.vault,
    ...(count(marker.left) ? { left: marker.left } : {}),
    ...(count(marker.stalled) ? { stalled: marker.stalled } : {}),
  };
}

/** Whole or not at all: the bytes are on the disk under another name before the marker's name points at them. */
export function writeDeletionMarker(userRoot: string, marker: DeletionMarker): void {
  const path = deletionMarkerPath(userRoot);
  const tmp = `${path}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 10)}`;
  const fd = openSync(tmp, "wx", 0o600);
  try {
    writeFileSync(fd, `${JSON.stringify(marker)}\n`);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameSync(tmp, path);
  if (process.platform === "win32") return;
  const dir = openSync(userRoot, "r");
  try {
    fsyncSync(dir);
  } finally {
    closeSync(dir);
  }
}

export interface PendingDeletion {
  readonly fuid: number;
  readonly userRoot: string;
  /** Null when the marker is there and cannot be used: that root is left exactly as it is. */
  readonly marker: DeletionMarker | null;
}

/** Every root under this VibeField root that holds a marker, in fuid order. Read from the folders, never from
 * users.json: a person's record leaves that file before their root is gone. A `users/<n>` that is a link is not a
 * person's root and is not looked into. */
export function pendingDeletions(rootReal: string): PendingDeletion[] {
  const users = join(rootReal, ...LAYOUT.USERS_DIR);
  let names: string[];
  try {
    names = readdirSync(users);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw new UsersError("users-unwritable", "the users folder cannot be read", error);
  }
  const found: PendingDeletion[] = [];
  for (const name of names) {
    if (!FUID.test(name)) continue;
    const userRoot = join(users, name);
    if (!lstatSync(userRoot, { throwIfNoEntry: false })?.isDirectory()) continue;
    if (lstatSync(deletionMarkerPath(userRoot), { throwIfNoEntry: false }) === undefined) continue;
    let marker: DeletionMarker | null = null;
    try {
      assertPersonRoot(rootReal, userRoot);
      marker = readDeletionMarker(userRoot);
    } catch {
      marker = null;
    }
    found.push({ fuid: Number(name), userRoot, marker });
  }
  return found.sort((a, b) => a.fuid - b.fuid);
}

export interface ReleaseOptions {
  now?: () => number;
  /** The new person's name; the mint's default otherwise. */
  name?: string;
}

/** The person leaves users.json and a new person takes the attachment, in ONE publish: VibeField starts again from
 * its welcome, as that new person. Where other people remain on this computer the new one is minted as any added
 * person is (`second-user`, so the wizard offers the way back to them); where none remain, as a fresh computer's
 * first. Either way the new record says it stands where a deleted person stood (`afterDeletion`, a field outside the
 * record's schema as `setupVariant` is): the window that first opens for it forgets what its own storage kept of that
 * person.
 *
 * Idempotent: a person already released changes nothing and answers who is attached now. A record at that fuid that
 * names another person is refused with nothing written (a fuid is never reused, so this is a marker in the wrong
 * root). */
export async function releasePerson(
  rootReal: string,
  deps: UsersLockDeps,
  person: { readonly fuid: number; readonly userId: string },
  opts: ReleaseOptions = {},
): Promise<{ file: UsersFile; successor: UserRecord; released: boolean }> {
  let successor: UserRecord | null = null;
  let released = false;
  const file = await mutateUsersFile(rootReal, deps, (f) => {
    const at = f.users.findIndex((u) => u.fuid === person.fuid);
    if (at < 0) {
      const attached = f.users.find((u) => u.userId === f.lastAttached) ?? f.users[0];
      if (attached === undefined)
        throw new UsersError("users-corrupt", "users.json holds no users");
      successor = attached;
      return;
    }
    if (f.users[at]?.userId !== person.userId)
      throw refused("the record at this root names another person");
    assertUserRootBudget(rootReal, f.nextFuid);
    const now = (opts.now ?? Date.now)();
    f.users.splice(at, 1);
    const minted: UserRecord = {
      userId: ulid(now),
      fuid: f.nextFuid,
      name: opts.name ?? defaultUserName(),
      resident: true,
      onboarded: false,
      createdAt: new Date(now).toISOString(),
      afterDeletion: true,
      ...(f.users.length > 0 ? { setupVariant: "second-user" } : {}),
    };
    f.nextFuid += 1;
    f.users.push(minted);
    f.lastAttached = minted.userId;
    successor = minted;
    released = true;
  });
  if (successor === null) throw new UsersError("users-corrupt", "release mutation did not run");
  await createPrivateUserDir(userRootFor(rootReal, successor));
  return { file, successor, released };
}

export interface RemovalOptions {
  /** Names directly inside the folder that stay, with everything in them. */
  readonly keep?: readonly string[];
  /** Names directly inside the folder that go: every other name stays, with everything in it (2026-12-20). Absent:
   * every name but `keep`. */
  readonly only?: readonly string[];
  /** Asked before each entry goes. A throw stops the removal where it stands. */
  readonly check?: () => void;
}

export interface RemovalReport {
  /** Entries removed: files, links and emptied folders. */
  readonly removed: number;
  /** Entries that would not go (permissions, a folder that is another drive's): the removal is not complete. */
  readonly left: number;
}

/** Empty one folder, children first, and leave the folder itself. The one remover of Delete all data.
 *
 * It removes by what each name IS on the disk, read without following it: a link is unlinked and never entered, so
 * what it points at is untouched; a folder is entered only when it is a real folder on the same drive as `root`
 * (another drive mounted inside is left, and counted); anything else is unlinked. A folder its owner cannot write is
 * made writable first, since only an entry of this same tree is ever changed. `root` must be an absolute path to a
 * real folder reached through no link, and is checked again before each of its own entries goes: a root that stops
 * being that folder stops the removal.
 *
 * Not held: a name swapped for a link between its inspection and its removal by a program racing this one. Node has no
 * call that removes relative to an open folder, and such a program runs as this same person. */
export async function removeTreeContents(
  root: string,
  options: RemovalOptions = {},
): Promise<RemovalReport> {
  if (!isAbsolute(root) || resolve(root) !== root || dirname(root) === root)
    throw refused("a removal needs an absolute folder that is not a drive's root");
  let pinned: { dev: bigint; ino: bigint };
  try {
    const info = await lstat(root, { bigint: true });
    if (!info.isDirectory() || realpathSync.native(root) !== root)
      throw refused("a removal's folder must be a real folder reached through no link");
    pinned = { dev: info.dev, ino: info.ino };
  } catch (error) {
    if (error instanceof UsersError) throw error;
    throw refused("a removal's folder could not be inspected", error);
  }
  const keep = new Set(options.keep ?? []);
  const only = options.only === undefined ? null : new Set(options.only);
  let removed = 0;
  let left = 0;
  const gone = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";
  const inspect = (path: string) => lstat(path, { bigint: true });

  async function empty(dir: string, top: boolean): Promise<boolean> {
    let clean = true;
    let names: string[];
    try {
      const handle = await opendir(dir);
      names = [];
      for await (const entry of handle) names.push(entry.name);
    } catch (error) {
      if (gone(error)) return true;
      left += 1;
      return false;
    }
    for (const name of names.sort()) {
      if (top && (keep.has(name) || (only !== null && !only.has(name)))) continue;
      options.check?.();
      if (top) {
        const now = await lstat(root, { bigint: true });
        if (!now.isDirectory() || now.dev !== pinned.dev || now.ino !== pinned.ino)
          throw refused("the folder being removed was replaced");
      }
      const path = join(dir, name);
      const stays = (error?: unknown) => {
        if (error !== undefined && gone(error)) return;
        left += 1;
        clean = false;
      };
      let info: Awaited<ReturnType<typeof inspect>>;
      try {
        info = await inspect(path);
      } catch (error) {
        stays(error);
        continue;
      }
      if (!info.isDirectory()) {
        try {
          await unlink(path);
          removed += 1;
        } catch (error) {
          stays(error);
        }
        continue;
      }
      if (info.dev !== pinned.dev) {
        stays();
        continue;
      }
      try {
        if ((info.mode & 0o700n) !== 0o700n) await chmod(path, 0o700);
        const again = await inspect(path);
        if (!again.isDirectory() || again.ino !== info.ino || again.dev !== info.dev) {
          stays();
          continue;
        }
      } catch (error) {
        stays(error);
        continue;
      }
      if (!(await empty(path, false))) {
        clean = false;
        continue;
      }
      try {
        await rmdir(path);
        removed += 1;
      } catch (error) {
        stays(error);
      }
    }
    return clean;
  }

  await empty(root, true);
  return { removed, left };
}

/** The emptied folder itself. False when something is still in it, or it would not go. */
export async function removeEmptiedFolder(path: string): Promise<boolean> {
  try {
    const info = await lstat(path);
    if (!info.isDirectory()) return false;
    await rmdir(path);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT";
  }
}
