import { lstatSync } from "node:fs";
import { join } from "node:path";
import { type FielddSupervisor, SupervisorError } from "@vibefield/fieldd-supervisor";
import type { PinnedStage } from "./vault-pairing";

// A damaged, private or partly installed vault must never appear unbound
// just because one local control file is unavailable. Deliberately inspect
// the profile only. No removable drive, payload or user secret is opened.
const evidence = [
  "storage-vault.required.json",
  "storage-vault.v1.json",
  "storage-vault.authority.json",
  "storage-recovery.v1.json",
  "storage-migration.v1.lock",
];

export function requiresVault(profile: string) {
  try {
    return evidence.some(
      (name) => lstatSync(join(profile, name), { throwIfNoEntry: false }) !== undefined,
    );
  } catch {
    return true;
  }
}

// Current release artifacts do not attest the vault reader/writer pair.
// Until a signed release can demonstrate that ability, refuse any apply
// that might leave even an inactive profile to an incompatible successor.
export function updateCompatible(profiles: () => readonly string[]) {
  try {
    const all = profiles();
    return (
      all.length > 0 &&
      all.every((profile) => lstatSync(profile).isDirectory() && !requiresVault(profile))
    );
  } catch {
    return false;
  }
}

export function guardVaultSupervisor(
  upstream: FielddSupervisor,
  profile: string,
  stage: PinnedStage | null,
  requested: boolean,
): FielddSupervisor {
  const refused = () =>
    new SupervisorError("vault-incompatible", "The desktop cannot verify this vault build");
  return {
    async ensure(options) {
      if (stage) {
        try {
          await stage.verify();
        } catch {
          throw refused();
        }
      } else if (requested || requiresVault(profile)) throw refused();
      try {
        return await upstream.ensure(options);
      } catch (error) {
        if (stage && error instanceof SupervisorError && error.kind === "incompatible-build")
          throw refused();
        throw error;
      }
    },
    dispose(options) {
      return upstream.dispose(options);
    },
  };
}
