import type { FielddVaultState } from "@vibefield/contracts";

/** The splash and the running workspace use only main's validated state.
 * No raw child diagnostics or paths are ever rendered. */
export const vaultPause: Record<FielddVaultState, { text: string; action?: string }> = {
  "vault-offline": {
    text: "Your vault is offline. Check the original drive and its permissions, then reconnect.",
    action: "Reconnect",
  },
  "vault-busy": {
    text: "An earlier session may still be using your vault. Let it finish closing before trying again.",
    action: "Check again",
  },
  "vault-maintenance": {
    text: "Vault maintenance is pending. Finish or recover the operation before trying again.",
    action: "Check again",
  },
  "vault-incompatible": {
    text: "This build cannot verify the vault tools. Quit VibeField and reopen the matching build with all its components. Keep your vault and profile together.",
  },
  "vault-private": {
    text: "This restored vault is private. It must be reviewed before it can be opened.",
  },
};
