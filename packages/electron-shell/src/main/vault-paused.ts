import type { FielddVaultState, VaultAway } from "@vibefield/contracts";
import { SupervisorError } from "@vibefield/fieldd-supervisor";

/** A start the vault refused (2026-12-19), with what the desktop may say of the vault while it is paused
 * (`VaultAway`): the supervisor's own error by its kind, so every reader of that kind still reads it. The vault's
 * guard makes it (vault-compatibility.ts) and the pair's coordinator keeps what it carries. */
export class VaultPaused extends SupervisorError {
  constructor(
    kind: FielddVaultState,
    message: string,
    readonly vault: VaultAway | undefined,
    /** the desktop's own check of the vault did not finish: nothing is known of where the vault is */
    readonly unchecked = false,
  ) {
    super(kind, message);
  }
}
