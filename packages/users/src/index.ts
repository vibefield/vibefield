// @vibefield/users — the user directory above the per-user roots (UA-1).
// Owns: the §3.3 users.json lock, mint-if-absent, read-modify-write with
// unknown-key preservation, the flat-v1 → users-v2 migration, the one
// ensure door both supervisors use (Electron main; fieldd's standalone entry),
// and what removing one person needs of the directory (removal.ts, 2026-12-19).
// Depends on contracts only — a supervisor-package home would have made
// fieldd ⇄ fieldd-supervisor circular.

export { detectLayoutState, type EnsuredRoot, type EnsureOptions, ensureUsersRoot } from "./ensure";
export { UsersError, type UsersErrorKind } from "./errors";
export { localCaptureReference } from "./local-capture";
export {
  acquireUsersLock,
  canonicalRoot,
  type UsersLockDeps,
  type UsersLockRole,
  usersLockPath,
  withUsersLock,
} from "./lock";
export { type MigrateOptions, migrateFlatV1, v1TopEntries } from "./migrate";
export {
  assertPersonRoot,
  DELETION_MARKER,
  type DeletionMarker,
  type DeletionVault,
  deletionMarkerPath,
  type PendingDeletion,
  pendingDeletions,
  type ReleaseOptions,
  type RemovalOptions,
  type RemovalReport,
  readDeletionMarker,
  releasePerson,
  removeEmptiedFolder,
  removeTreeContents,
  VAULT_BINDING_FILES,
  writeDeletionMarker,
} from "./removal";
export {
  ensureSocketDir,
  ensureSocketDirOutcome,
  type SocketAliasOptions,
  type SocketDirOutcome,
} from "./socket-alias";
export { ulid } from "./ulid";
export {
  activeUser,
  assertNotStorageProfile,
  assertUserRootBudget,
  type CreateUserOptions,
  createPrivateUserDir,
  createUser,
  defaultUserName,
  layoutStampPath,
  mintLockedUsersFile,
  mutateUsersFile,
  publishUsersFile,
  readLayoutStamp,
  readUsersFile,
  rootAboveUserRoot,
  setLastAttached,
  userRootFor,
  usersFilePath,
  writeLayoutStamp,
} from "./users-file";
