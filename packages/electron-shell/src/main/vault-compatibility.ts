import { lstatSync } from "node:fs";
import { basename, dirname, isAbsolute, join } from "node:path";
import { type FielddSupervisor, SupervisorError } from "@vibefield/fieldd-supervisor";
import type { VaultRunner } from "./vault-maintenance";
import type { VaultStage } from "./vault-pairing";

// A damaged or partly installed vault must never appear unbound
// just because one local control file is unavailable. Deliberately inspect
// the profile only. No removable drive, payload or user secret is opened.
const evidence = [
  "storage-vault.required.json",
  "storage-vault.v1.json",
  "storage-vault.authority.json",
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

// Consult every account, including inactive ones, on every update handoff.
export function updateCompatible(profiles: () => readonly string[], verifiedVault = false) {
  try {
    const all = profiles();
    return (
      all.length > 0 &&
      all.every(
        (profile) => lstatSync(profile).isDirectory() && (verifiedVault || !requiresVault(profile)),
      )
    );
  } catch {
    return false;
  }
}

/** The people whose next start prepares again, by their profile. */
const unsettled = new Set<string>();
/** A vault operation held this person's services, and its worker may have ended part way: one that switched the vault
 * and did not finish its placing, or a copy it could not take back. The next start of their pair prepares first, as
 * the first start of a run of the app does, so that whatever it left is settled before anything opens the vault
 * (2026-12-19). */
export function prepareBeforeNextStart(profile: string) {
  unsettled.add(profile);
}
/** The setup files a start's settling could not place as it finished a switched import, by profile, as the worker
 * said them, until main adds them to that import's result, which the window reads (2026-12-19). */
const unplacedAtSettle = new Map<string, unknown>();
export function noteUnplacedAtSettle(profile: string, said: unknown) {
  unplacedAtSettle.set(profile, said);
}
/** What a start's settling could not place for this person since it was last asked, once. */
export function takeUnplacedAtSettle(profile: string): unknown {
  const said = unplacedAtSettle.get(profile);
  unplacedAtSettle.delete(profile);
  return said;
}

export function guardVaultSupervisor(
  upstream: FielddSupervisor,
  profile: string,
  stage: VaultStage | null,
  requested: boolean,
  setup?: {
    run: VaultRunner;
    parent: string | undefined;
    /** What the worker settled of moves that were killed: copies it removed, switches it noted, receipts it left. */
    settled?: (moves: Record<string, unknown>) => void;
  },
): FielddSupervisor {
  const refused = () =>
    new SupervisorError("vault-incompatible", "The desktop cannot verify this vault build");
  let disposed = false;
  let preparing: Promise<void> | undefined;
  let ready = false;
  async function prepare() {
    if (!setup || !stage || ready) return;
    const id = basename(profile);
    // Test harnesses can inject arbitrary roots. Production profiles always
    // come from users.json and are checked again inside the signed worker.
    if (!isAbsolute(profile) || !/^\d+$/.test(id) || basename(dirname(profile)) !== "users") {
      if (stage.pin !== null && requiresVault(profile)) return;
      throw refused();
    }
    const machine = dirname(dirname(profile));
    const parent = setup.parent ?? join(machine, "vaults");
    if (!isAbsolute(parent)) throw new SupervisorError("vault-offline", "Invalid storage location");
    const capabilities = await setup.run(["capabilities"]);
    if (
      capabilities["version"] !== 1 ||
      capabilities["maintenance"] !== true ||
      capabilities["prepare"] !== true ||
      capabilities["format"] !== "vf-vault-prepare/1"
    )
      throw refused();
    if (disposed) throw new SupervisorError("disposed", "supervisor disposed");
    // This is also the recovery entry point for a partially installed
    // binding. It never opens a second writer on an existing active vault.
    const outcome = await setup.run(["prepare", profile, join(parent, id)], {
      activeProfile: profile,
    });
    if (outcome["prepared"] !== true || !requiresVault(profile)) throw refused();
    const moves = outcome["moves"];
    if (typeof moves === "object" && moves !== null)
      setup.settled?.(moves as Record<string, unknown>);
    // their names are the person's: for the window, never the log
    if (outcome["unplaced"] !== undefined) noteUnplacedAtSettle(profile, outcome["unplaced"]);
    unsettled.delete(profile);
    ready = true;
  }
  return {
    async ensure(options) {
      if (disposed) throw new SupervisorError("disposed", "supervisor disposed");
      if (options?.signal?.aborted)
        throw new SupervisorError("aborted", "supervisor operation aborted");
      if (stage) {
        try {
          await stage.verify();
        } catch {
          throw refused();
        }
        try {
          if (unsettled.has(profile)) ready = false;
          if (!ready) {
            preparing ??= prepare().finally(() => {
              preparing = undefined;
            });
            await preparing;
          } else if (!requiresVault(profile)) throw refused();
        } catch (error) {
          if (error instanceof SupervisorError) throw error;
          throw new SupervisorError(
            "vault-offline",
            "Storage must be available to complete vault setup",
          );
        }
        if (disposed) throw new SupervisorError("disposed", "supervisor disposed");
        if (options?.signal?.aborted)
          throw new SupervisorError("aborted", "supervisor operation aborted");
      } else if (requested || requiresVault(profile)) throw refused();
      try {
        return await upstream.ensure(options);
      } catch (error) {
        if (stage && error instanceof SupervisorError && error.kind === "incompatible-build")
          throw refused();
        throw error;
      }
    },
    async dispose(options) {
      disposed = true;
      await preparing?.catch(() => undefined);
      return upstream.dispose(options);
    },
  };
}
