import { lstatSync } from "node:fs";
import { basename, dirname, isAbsolute, join } from "node:path";
import { FielddVaultState, VaultAway } from "@vibefield/contracts";
import { type FielddSupervisor, SupervisorError } from "@vibefield/fieldd-supervisor";
import type { VaultRunner } from "./vault-maintenance";
import type { VaultStage } from "./vault-pairing";
import { VaultPaused } from "./vault-paused";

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

const SETUP = "Storage must be available to complete vault setup";

/** The pauses the person's window says something of the vault for. */
const said: ReadonlySet<string> = new Set<FielddVaultState>([
  "vault-offline",
  "vault-wrong-drive",
  "vault-unclean",
]);
/** A name is a drive's, given by whoever named it: one that holds a line break could write a line of its own. */
function shownName(name: unknown) {
  if (typeof name !== "string") return null;
  const clean = [...name.replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu, "\uFFFD")];
  return clean.length === 0 ? null : clean.slice(0, 255).join("");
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
  /** What the last preparation said became of the record a sudden stop leaves (fieldd's vault/prepare.ts). */
  let writer: unknown;
  /** What the worker can say of the vault without its drive, for the pauses that say it. Never the reason a start
   * fails: a worker that does not answer leaves the pause without its facts. */
  async function away(kind: FielddVaultState): Promise<VaultAway | undefined> {
    if (!setup || !said.has(kind)) return undefined;
    try {
      const facts = await setup.run(["away", profile], { activeProfile: profile });
      const recovery =
        kind !== "vault-unclean"
          ? undefined
          : writer === "restart" || writer === "running" || writer === "unproven"
            ? writer
            : // The check could not read the vault when it ran, and the vault is there now: it could not tell, and
              // checking again can.
              writer === "drive"
              ? "unproven"
              : undefined;
      const parsed = VaultAway.strip().safeParse({
        drive: shownName(facts["drive"]),
        folder: shownName(facts["folder"]),
        present: facts["present"],
        bytes: facts["bytes"],
        checkedAt: facts["checkedAt"],
        ...(recovery ? { recovery } : {}),
      });
      return parsed.success ? parsed.data : undefined;
    } catch {
      return undefined;
    }
  }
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
    if (!isAbsolute(parent)) throw new VaultPaused("vault-offline", SETUP, undefined, true);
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
    writer = outcome["writer"];
    ready = true;
  }
  /** One preparation at a time, shared by whoever asks while it runs. */
  const prepareOnce = () => {
    preparing ??= prepare().finally(() => {
      preparing = undefined;
    });
    return preparing;
  };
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
          if (!ready) await prepareOnce();
          else if (!requiresVault(profile)) throw refused();
        } catch (error) {
          if (error instanceof SupervisorError) throw error;
          // The desktop's own check did not finish. That says nothing of where the vault is, so it is never said as
          // a vault that is not there.
          throw new VaultPaused("vault-offline", SETUP, undefined, true);
        }
        if (disposed) throw new SupervisorError("disposed", "supervisor disposed");
        if (options?.signal?.aborted)
          throw new SupervisorError("aborted", "supervisor operation aborted");
      } else if (requested || requiresVault(profile)) throw refused();
      for (let again = false; ; again = true) {
        try {
          return await upstream.ensure(options);
        } catch (error) {
          if (stage && error instanceof SupervisorError && error.kind === "incompatible-build")
            throw refused();
          const paused =
            error instanceof SupervisorError ? FielddVaultState.safeParse(error.kind) : undefined;
          if (!paused?.success || !(error instanceof SupervisorError)) throw error;
          // The next ask prepares again: a drive that came back, or a restart since, lets the worker open what this
          // start could not.
          ready = false;
          // The check after a restart ran while the vault could not be read, and this start then found the vault
          // there and still marked in use: its drive came back in between. The same check runs once more, now that
          // it can read the vault, and the start is tried once more behind it. Never a second time in one ask.
          if (!again && paused.data === "vault-unclean" && writer === "drive") {
            const checked = await prepareOnce().then(
              () => true,
              () => false,
            );
            if (checked && !disposed && !options?.signal?.aborted) continue;
          }
          throw new VaultPaused(paused.data, error.message, await away(paused.data));
        }
      }
    },
    async dispose(options) {
      disposed = true;
      await preparing?.catch(() => undefined);
      return upstream.dispose(options);
    },
  };
}
