import type { FielddVaultState, VaultAway } from "@vibefield/contracts";
import { SupervisorError } from "@vibefield/fieldd-supervisor";

/** What the desktop may say of a vault whose start it refused (2026-12-19): the facts of `VaultAway`, and whether its
 * own check of the vault did not finish (`unchecked`: nothing is known of where the vault is). */
export interface VaultPausedFacts {
  readonly vault: VaultAway | undefined;
  readonly unchecked: boolean;
}

/** A start the vault refused: the supervisor's own error by its kind, so every reader of that kind still reads it,
 * carrying what the desktop may say of the vault while it is paused. The vault's guard makes it
 * (vault-compatibility.ts) and the pair's coordinator keeps what it carries. It is made when it is thrown, never when
 * this module loads: a test that stands a fake supervisor package in for the real one loads main's modules without the
 * class (2026-12-20). */
export type VaultPaused = SupervisorError & VaultPausedFacts;

export function vaultPaused(
  kind: FielddVaultState,
  message: string,
  vault: VaultAway | undefined,
  unchecked = false,
): VaultPaused {
  return Object.assign(new SupervisorError(kind, message), { vault, unchecked });
}

/** What a refused start carries of the vault, read off the error itself, as its kind is read: nothing for any other
 * error. */
export function pausedFacts(error: unknown): VaultPausedFacts {
  const facts = (typeof error === "object" ? error : null) as Partial<VaultPausedFacts> | null;
  return { vault: facts?.vault, unchecked: facts?.unchecked === true };
}
