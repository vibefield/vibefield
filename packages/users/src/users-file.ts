import {
  closeSync,
  fsyncSync,
  linkSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { userInfo } from "node:os";
import { basename, dirname, join } from "node:path";
import {
  LAYOUT,
  LAYOUT_VERSION,
  LayoutStamp,
  longestSocketFile,
  SUN_PATH_MAX_BYTES,
  socketPathBytes,
  USERS_FILE_VERSION,
  type UserRecord,
  UsersFile,
  worstUnixEndpoint,
} from "@vibefield/contracts";
import { createPrivateDir, durableRename } from "@vibefield/logging";
import { UsersError } from "./errors";
import { type UsersLockDeps, withUsersLock } from "./lock";
import { ulid } from "./ulid";

/** A restored or managed profile can look exactly like a flat-v1 machine
 * root. Moving index/ and registries/ without its storage markers would leave
 * the new user outside the recovery fence. Refuse even a partial marker or a
 * dangling link. These names must stay outside the migratable LAYOUT. */
export function assertNotStorageProfile(rootReal: string): void {
  for (const marker of [
    "storage-recovery.v1.json",
    "storage-vault.required.json",
    "storage-vault.v1.json",
    "storage-migration.v1.lock",
    "storage-deletion.v1.json",
  ]) {
    try {
      if (!lstatSync(join(rootReal, marker), { throwIfNoEntry: false })) continue;
    } catch (error) {
      throw new UsersError(
        "users-unwritable",
        "cannot check the VibeField root for storage markers",
        error,
      );
    }
    throw new UsersError(
      "users-mint-refused",
      "A storage profile cannot serve as the VibeField root. Choose the machine's VibeField root.",
    );
  }
}

/** EL7 / WIN-D4 — "private at rest" for BOTH platforms. A bare recursive mkdir
 * left every directory in the user tree at 0755 on unix, and on win32 `mode` is
 * only the read-only attribute, so the root of every user's field landed with
 * whatever ACL it inherited. `createPrivateDir` keeps the unix mode bits and
 * adds the owner-only (OI)(CI) DACL that NTFS children inherit.
 *
 * The lstat bracket is not decoration: both arms of `createPrivateDir` FOLLOW a
 * link to its target, so a planted `users/2 -> somewhere else` would have that
 * directory's mode rewritten on unix and its DACL replaced on win32, with
 * supervisor authority — exactly the same-uid adversary EL7 names. Checked
 * before the call (the path may not exist yet) and again after, for one planted
 * in between; the shape the log segment writer settled on. */
export async function createPrivateUserDir(path: string): Promise<void> {
  refuseLinkedDir(path);
  await createPrivateDir(path);
  refuseLinkedDir(path);
}

function refuseLinkedDir(path: string): void {
  let info: ReturnType<typeof lstatSync>;
  try {
    info = lstatSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw new UsersError("users-unwritable", `cannot inspect ${path}`, error);
  }
  if (info.isSymbolicLink() || !info.isDirectory()) {
    throw new UsersError(
      "users-unwritable",
      `${path} is a link or not a directory — VibeField never writes a user tree through one`,
    );
  }
}

export function usersFilePath(rootReal: string): string {
  return join(rootReal, ...LAYOUT.USERS_FILE);
}

export function layoutStampPath(rootReal: string): string {
  return join(rootReal, ...LAYOUT.LAYOUT_STAMP);
}

export function userRootFor(rootReal: string, record: Pick<UserRecord, "fuid">): string {
  return join(rootReal, ...LAYOUT.USERS_DIR, String(record.fuid));
}

/** The inverse of `userRootFor`: the VibeField root a user root sits under,
 * or undefined when the path is not shaped `<root>/users/<fuid>` (an injected
 * or embedded root that has no `users/` above it — then there is no machine
 * scope to speak of, and callers say so rather than guess one). AR-2: fieldd's
 * standalone entry derives the machine scope (`LAYOUT.MACHINE_DIR`) from the
 * user root it was handed, with this and nothing else. */
export function rootAboveUserRoot(userRoot: string): string | undefined {
  const parent = dirname(userRoot);
  if (basename(parent) !== LAYOUT.USERS_DIR[0]) return undefined;
  const root = dirname(parent);
  return root === parent ? undefined : root;
}

export function defaultUserName(): string {
  try {
    const name = userInfo().username;
    return name.length > 0 ? name : "me";
  } catch {
    return "me";
  }
}

/** Tolerant-typed read: absent → null; unreadable/invalid → `users-corrupt`
 * (a typed state, never a silent re-mint over someone's identity). */
export function readUsersFile(rootReal: string): UsersFile | null {
  let raw: string;
  try {
    raw = readFileSync(usersFilePath(rootReal), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw new UsersError("users-unwritable", "users.json exists but cannot be read", error);
  }
  try {
    return UsersFile.parse(JSON.parse(raw));
  } catch (error) {
    throw new UsersError(
      "users-corrupt",
      `users.json is present but unusable (${usersFilePath(rootReal)}) — repair or move it ` +
        "aside; VibeField never re-mints over an existing identity",
      error,
    );
  }
}

/** The active record: `lastAttached` when it resolves, else the first user. */
export function activeUser(file: UsersFile): UserRecord {
  const match = file.users.find((u) => u.userId === file.lastAttached) ?? file.users[0];
  if (match === undefined) {
    throw new UsersError("users-corrupt", "users.json holds no users at all");
  }
  return match;
}

/** Mutation publish: tmp + fsync(file) + rename + fsync(dir) — bare tmp+rename
 * survives a crash but not a power loss, and this file is the root identity
 * the tailscale link points at (§3.3.5).
 *
 * The commit is `durableRename`, not `renameSync`: on win32 `MoveFileEx` refuses
 * with EPERM/EACCES/EBUSY while ANY handle is open on the destination, and the
 * holder is usually a scanner or the indexer that opened users.json microseconds
 * after we wrote it. That transient loss lands on the ONE file naming every user
 * — a corrupt user directory — so it retries on a bounded budget instead of
 * surfacing as `users-unwritable` to a caller who did nothing wrong. Async only
 * for that retry; the write and both fsyncs stay synchronous inside the lock. */
export async function publishUsersFile(rootReal: string, file: UsersFile): Promise<void> {
  const target = usersFilePath(rootReal);
  const tmp = `${target}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 10)}`;
  const payload = `${JSON.stringify(UsersFile.parse(file), null, 2)}\n`;
  try {
    const fd = openSync(tmp, "wx", 0o600);
    try {
      writeFileSync(fd, payload);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    await durableRename(tmp, target);
    try {
      const dirFd = openSync(dirname(target), "r");
      try {
        fsyncSync(dirFd);
      } finally {
        closeSync(dirFd);
      }
    } catch {
      /* some filesystems refuse directory fsync — the rename already landed */
    }
  } catch (error) {
    throw new UsersError("users-unwritable", `cannot publish ${target}`, error);
  }
}

export interface MintOptions {
  now?: () => number;
  name?: string;
  /** The minted record's `onboarded` (UA-3w). False is the product default —
   * a fresh user meets the §6 Setup Assistant. Test-harness supervisors mint
   * true so a smoke never opens a wizard it cannot answer. */
  onboarded?: boolean;
  /** A PASSTHROUGH marker (UA-3w), deliberately outside `UserRecord`'s schema:
   * the wizard reads it to pick its short migration variant, and no wire shape
   * depends on it. Only the flat-v1 migration sets it. */
  setupVariant?: "migrated";
  /** Fired when another writer minted first — not a failure (`mint_lost`). */
  onMintLost?: () => void;
}

/** Item 148 (2026-11-01) — create-if-absent, whole or not at all, for the two
 * never-overwrite commit markers (users.json's mint, the layout stamp). The
 * payload is written and fsynced under a private tmp name, then hard-linked
 * onto `target`, which fails EEXIST when anyone's file is already there: the
 * "wx" semantics, with the name appearing only once its bytes are complete.
 *
 * A bare `writeFileSync(target, …, { flag: "wx" })` creates the name BEFORE
 * it writes the bytes, so a reader outside the lock could read an empty file
 * and call the root corrupt — the lock file's own lesson (lock.ts). Push 58's
 * GitHub verify read it in the eight-minter row: a loser's `detectLayoutState`
 * read `layout.json` mid-write, `layout.json is present but unusable`. A rename
 * would land the bytes whole too, but it replaces an incumbent. */
function createWholeSync(target: string, payload: string): void {
  const tmp = `${target}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 10)}`;
  const fd = openSync(tmp, "wx", 0o600);
  try {
    writeFileSync(fd, payload);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  try {
    linkSync(tmp, target);
  } finally {
    try {
      unlinkSync(tmp);
    } catch {
      /* a tmp left behind is litter under a name no reader opens, never a marker */
    }
  }
  try {
    const dirFd = openSync(dirname(target), "r");
    try {
      fsyncSync(dirFd);
    } finally {
      closeSync(dirFd);
    }
  } catch {
    /* some filesystems refuse directory fsync — the link already landed */
  }
}

/** Mint-if-absent. Caller holds the lock (or is deliberately proving the belt:
 * users.json itself is created whole and only if absent (`createWholeSync`), so
 * EEXIST means someone minted despite everything — drop your ULID, re-read,
 * ADOPT the winner, never retry (§3.3.5). */
export function mintLockedUsersFile(
  rootReal: string,
  opts: MintOptions = {},
): { file: UsersFile; created: boolean } {
  assertNotStorageProfile(rootReal);
  const existing = readUsersFile(rootReal);
  if (existing !== null) return { file: existing, created: false };
  const now = opts.now ?? Date.now;
  const at = now();
  const first: UserRecord = {
    userId: ulid(at),
    fuid: 1,
    name: opts.name ?? defaultUserName(),
    resident: true,
    onboarded: opts.onboarded ?? false,
    createdAt: new Date(at).toISOString(),
    ...(opts.setupVariant !== undefined ? { setupVariant: opts.setupVariant } : {}),
  };
  const file: UsersFile = {
    version: USERS_FILE_VERSION,
    nextFuid: 2,
    lastAttached: first.userId,
    users: [first],
  };
  try {
    createWholeSync(usersFilePath(rootReal), `${JSON.stringify(file, null, 2)}\n`);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
      throw new UsersError("users-unwritable", "cannot mint users.json", error);
    }
    opts.onMintLost?.();
    const winner = readUsersFile(rootReal);
    if (winner === null) {
      throw new UsersError("users-corrupt", "users.json vanished between mint races");
    }
    mkdirSync(userRootFor(rootReal, activeUser(winner)), { recursive: true });
    return { file: winner, created: false };
  }
  // Mint stays a SYNCHRONOUS critical section (the exclusive create is the whole point
  // — nothing may await between the exclusive create and the user root), so the
  // two mkdirs above and below cannot be `createPrivateUserDir`. They do not
  // need to be: `ensureUsersRoot` makes the root private BEFORE it mints, and a
  // child of a private root inherits 0700 through mkdir's mode on unix and the
  // (OI)(CI) ACE on win32. `ensureUsersRoot` then tightens the user root
  // explicitly anyway, which is what covers a root minted before WIN-D4.
  mkdirSync(userRootFor(rootReal, first), { recursive: true });
  return { file, created: true };
}

/** Write the layout stamp (the migration/mint commit marker) — created whole and
 * only if absent (`createWholeSync`); EEXIST validates the incumbent rather than
 * overwriting anyone's marker. */
export function writeLayoutStamp(
  rootReal: string,
  previous: "flat-v1" | "fresh",
  now: () => number = Date.now,
): void {
  const stamp = {
    layoutVersion: LAYOUT_VERSION,
    migratedAt: new Date(now()).toISOString(),
    previous,
  };
  try {
    createWholeSync(layoutStampPath(rootReal), `${JSON.stringify(stamp, null, 2)}\n`);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
      throw new UsersError("users-unwritable", "cannot write layout.json", error);
    }
    readLayoutStamp(rootReal); // validates; corrupt throws typed
  }
}

export function readLayoutStamp(rootReal: string): LayoutStamp | null {
  let raw: string;
  try {
    raw = readFileSync(layoutStampPath(rootReal), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw new UsersError("users-unwritable", "layout.json exists but cannot be read", error);
  }
  try {
    return LayoutStamp.parse(JSON.parse(raw));
  } catch (error) {
    throw new UsersError("users-corrupt", "layout.json is present but unusable", error);
  }
}

/** Read-modify-write under the lock, preserving unknown keys (UA-D10). */
export async function mutateUsersFile(
  rootReal: string,
  deps: UsersLockDeps,
  fn: (file: UsersFile) => void,
): Promise<UsersFile> {
  return withUsersLock(rootReal, "mutate", deps, async () => {
    const file = readUsersFile(rootReal);
    if (file === null) {
      throw new UsersError("users-corrupt", "users.json is absent — nothing to mutate");
    }
    fn(file);
    await publishUsersFile(rootReal, file);
    return file;
  });
}

// UA-D9's mint-time assertion for CREATED users (UA-5): the supervisor's spawn
// guard would catch the overflow later; a create refuses BEFORE any directory
// exists, naming the socket. 103 = macOS sun_path − NUL.
// > Correction (2026-11-12, item 345): this walked LAYOUT's bare `.sock` names under the new root, but the cells bind
// > `termframe.<N>.sock`. It now measures, once, the worst endpoint the law binds for the new user's root (the real
// > run dir, or the alias for a root over the line), as fieldd-supervisor's `assertDataRootUsable` does. Under the
// > alias every home fits, so it refuses only an alias home itself over budget, naming the alias, not the root.
export function assertUserRootBudget(
  rootReal: string,
  fuid: number,
  platform = process.platform,
  opts: { readonly uid?: number; readonly aliasParent?: string } = {},
): void {
  // WIN-D1: named pipes carry no sun_path budget — the guard is a unix law
  // (see fieldd-supervisor/src/paths.ts, the spawn-time twin of this check).
  if (platform === "win32") return;
  const userRoot = join(rootReal, ...LAYOUT.USERS_DIR, String(fuid));
  const uid = opts.uid ?? process.getuid?.() ?? 0;
  const worst = worstUnixEndpoint(uid, userRoot, opts.aliasParent);
  const bytes = socketPathBytes(worst);
  if (bytes > SUN_PATH_MAX_BYTES) {
    throw new UsersError(
      "user-root-too-long",
      `users/${fuid} makes ${longestSocketFile()} ${bytes} bytes ` +
        `(> ${SUN_PATH_MAX_BYTES}, the OS sun_path limit): ${worst}`,
    );
  }
}

export interface CreateUserOptions {
  name?: string;
  now?: () => number;
  /** extra passthrough fields minted onto the record (e.g. the wizard's
   * `setupVariant: "second-user"` — a UI concern the store stays agnostic to) */
  extras?: Record<string, unknown>;
}

/** UA-5 — mint user N under the §3.3 lock. `nextFuid` allocates and never
 * reuses; `onboarded` starts false so the reloaded window runs the §6.2
 * wizard variant; the user root directory is created after publish (the
 * mintLockedUsersFile ordering). UA-7: it mints no face (W6). The machine's
 * deal is a proposal pane 2 shows, and pane 2 is what writes it; an absent face
 * is how W6 knows pane 2 has not been passed. */
export async function createUser(
  rootReal: string,
  deps: UsersLockDeps,
  opts: CreateUserOptions = {},
): Promise<{ file: UsersFile; user: UserRecord }> {
  let user: UserRecord | null = null;
  const file = await mutateUsersFile(rootReal, deps, (f) => {
    assertUserRootBudget(rootReal, f.nextFuid);
    const at = (opts.now ?? Date.now)();
    const record: UserRecord = {
      userId: ulid(at),
      fuid: f.nextFuid,
      name: opts.name ?? defaultUserName(),
      resident: true,
      onboarded: false,
      createdAt: new Date(at).toISOString(),
      ...(opts.extras ?? {}),
    };
    f.nextFuid += 1;
    f.users.push(record);
    user = record;
  });
  if (user === null) throw new UsersError("users-corrupt", "create mutation did not run");
  await createPrivateUserDir(userRootFor(rootReal, user));
  return { file, user };
}

/** `lastAttached` is a hint for next boot: best-effort, bounded to 200ms,
 * never blocking or interrupting a switch (§3.3 exception). */
export async function setLastAttached(
  rootReal: string,
  userId: string,
  deps: UsersLockDeps = {},
  onSkip?: (error: UsersError) => void,
): Promise<void> {
  try {
    await mutateUsersFile(rootReal, { ...deps, deadlineMs: deps.deadlineMs ?? 200 }, (file) => {
      file.lastAttached = userId;
    });
  } catch (error) {
    if (error instanceof UsersError) {
      onSkip?.(error);
      return;
    }
    throw error;
  }
}
