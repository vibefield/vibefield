import { lstatSync } from "node:fs";
import { basename, dirname, join, posix } from "node:path";
import type { FielddVaultState } from "@vibefield/contracts";
import { Authority } from "./authority";
import { lastVaultSize } from "./last-size";
import { acquireNativeLock, nativeVolume } from "./native";
import type { Binding } from "./storage";

// WHEN THE VAULT IS NOT THERE (2026-12-19). What a refused start is called, and what can be said of the vault while
// its drive is away, from the profile and the place the vault's folder was alone. Nothing here writes, takes a lock or
// opens the vault.

/** How the system is asked, so a test can stand another drive where the vault's was without mounting one. */
export interface DriveProbe {
  readonly platform: NodeJS.Platform;
  /** The device a folder is on; undefined where no folder is, or it cannot be looked at. */
  folder(path: string): bigint | undefined;
  /** The volume a folder is on, as a binding names its own. */
  volume(path: string): string;
}

const system: DriveProbe = {
  platform: process.platform,
  folder(path) {
    try {
      const stat = lstatSync(path, { bigint: true, throwIfNoEntry: false });
      return stat?.isDirectory() ? stat.dev : undefined;
    } catch {
      return undefined;
    }
  },
  volume: nativeVolume,
};

/** Where macOS mounts a drive, under the name it shows for it. A Mac's path, so it is joined as one on every host: a
 * probe may stand a Mac on another system, whose own separator is not a Mac's (2026-12-20). */
const MOUNTS = "/Volumes";
const mountOf = (name: string) => posix.join(MOUNTS, name);

/** What stands where the vault's drive was: nothing (`away`), another drive (`other`), or the drive itself (`here`:
 * whatever stopped the start is about the vault's folder). `name` is the drive's as the system shows it, null for a
 * vault on the computer's own disk and on a system whose mounts carry no name. Only a volume that answers with another
 * identity is `other`: one that cannot be asked is never called a different drive. */
export function driveOf(
  binding: Pick<Binding, "root" | "volumeId">,
  probe: DriveProbe = system,
): { name: string | null; standing: "away" | "other" | "here" } {
  const { root, volumeId } = binding;
  const same = (path: string): boolean | undefined => {
    if (typeof volumeId !== "string" || !volumeId) return undefined;
    try {
      return probe.volume(path) === volumeId;
    } catch {
      return undefined;
    }
  };
  const name =
    (probe.platform === "darwin" ? /^\/Volumes\/([^/]+)\//.exec(root)?.[1] : null) ?? null;
  const there = probe.folder(root) !== undefined;
  if (name !== null) {
    const mount = mountOf(name);
    const at = probe.folder(mount);
    // A folder a drive left behind under its name is no drive: a mount point is on another device than its parent.
    if (at === undefined || at === probe.folder(MOUNTS)) return { name, standing: "away" };
    return { name, standing: same(there ? root : mount) === false ? "other" : "here" };
  }
  if (there) return { name, standing: same(root) === false ? "other" : "here" };
  let near = dirname(root);
  while (probe.folder(near) === undefined && dirname(near) !== near) near = dirname(near);
  return { name, standing: same(near) === true ? "here" : "away" };
}

/** Whether another running program holds the vault's own lock now. Asked only of a vault whose lock was made
 * before: it never makes one, and gives the lock back at once. Anything it cannot tell is no holder. */
function heldNow(profile: string): boolean {
  try {
    const { root } = Authority.prepared(profile);
    if (!lstatSync(join(root, ".vault-writer"), { throwIfNoEntry: false })) return false;
    acquireNativeLock(root).close();
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException | null)?.code === "VAULT_BUSY";
  }
}

/** The pause a refused start is, by what stopped it. A stop without a word of its own is the vault not being where
 * the profile says: `vault-wrong-drive` when another drive stands there, `vault-offline` otherwise. */
export function pauseState(
  profile: string,
  error: unknown,
  probe: DriveProbe = system,
): FielddVaultState {
  switch ((error as NodeJS.ErrnoException | null)?.code) {
    case "VAULT_MAINTENANCE":
      return "vault-maintenance";
    case "VAULT_BUSY":
      return "vault-busy";
    case "VAULT_WRITER_UNCERTAIN":
      // The record of a writer never confirmed stopped stands. A program that holds the vault's own lock right now
      // is using the vault, which is another thing than a vault left in use: the lock says which.
      return heldNow(profile) ? "vault-busy" : "vault-unclean";
  }
  try {
    if (driveOf(Authority.prepared(profile), probe).standing === "other")
      return "vault-wrong-drive";
  } catch {
    // A profile that cannot say which vault is its own names no drive.
  }
  return "vault-offline";
}

/** What the desktop is told of a vault it cannot open, read from the signed profile and the place the vault was.
 * For the person's window: the drive's name and the vault's folder's own name (two names, never the path between
 * them), whether something is mounted where the drive was, and the vault's size at Settings' last complete reading
 * of it. For the desktop's main process alone, which matches a drive the system speaks of by them: the volume the
 * vault is on, as the profile names it, and where a named drive is mounted (null for a vault on the computer's own
 * disk and on a system whose mounts carry no name). */
export async function awayFacts(profile: string, probe: DriveProbe = system) {
  const binding = Authority.prepared(profile);
  const { name, standing } = driveOf(binding, probe);
  const last = await lastVaultSize(profile, binding.instanceId);
  return {
    drive: name,
    folder: basename(binding.root) || null,
    present: standing !== "away",
    bytes: last?.bytes ?? null,
    checkedAt: last?.time ?? null,
    volume: binding.volumeId,
    mount: name === null ? null : mountOf(name),
  };
}
