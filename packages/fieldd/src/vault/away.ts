import { lstatSync } from "node:fs";
import { dirname, join } from "node:path";
import type { FielddVaultState } from "@vibefield/contracts";
import { Authority } from "./authority";
import { lastVaultSize } from "./last-size";
import { nativeVolume } from "./native";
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

/** Where macOS mounts a drive, under the name it shows for it. */
const MOUNTS = "/Volumes";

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
    const mount = join(MOUNTS, name);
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

/** The pause a refused start is, by what stopped it. A stop without a word of its own is the vault not being where
 * the profile says: `vault-wrong-drive` when another drive stands there, `vault-offline` otherwise. */
export function pauseState(
  profile: string,
  error: unknown,
  probe: DriveProbe = system,
): FielddVaultState {
  switch ((error as NodeJS.ErrnoException | null)?.code) {
    case "VAULT_PRIVATE":
      return "vault-private";
    case "VAULT_MAINTENANCE":
      return "vault-maintenance";
    case "VAULT_BUSY":
      return "vault-busy";
    case "VAULT_WRITER_UNCERTAIN":
      return "vault-unclean";
  }
  try {
    if (driveOf(Authority.prepared(profile), probe).standing === "other")
      return "vault-wrong-drive";
  } catch {
    // A profile that cannot say which vault is its own names no drive.
  }
  return "vault-offline";
}

/** What the desktop may say of a vault it cannot open: the drive's name, whether something is mounted where it was,
 * and the vault's size when it was last measured. Read from the signed profile alone. */
export async function awayFacts(profile: string, probe: DriveProbe = system) {
  const binding = Authority.prepared(profile);
  const { name, standing } = driveOf(binding, probe);
  const last = await lastVaultSize(profile, binding.id);
  return {
    drive: name,
    present: standing !== "away",
    bytes: last?.bytes ?? null,
    checkedAt: last?.time ?? null,
  };
}
