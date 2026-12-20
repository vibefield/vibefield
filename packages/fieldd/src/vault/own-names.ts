// What a vault makes in its own folder, and nothing else (2026-12-20). An import over a vault refuses one that holds
// anything beside these (import.ts `holdsNothing`), and Delete all data removes these and leaves the rest
// (deletion.ts): a vault is a plain folder, and a person may keep files of their own in it.

/** The names a vault makes directly in its folder: its datasets, its writer's two files and its header. */
export const VAULT_ROOT_NAMES: readonly string[] = [
  "datasets",
  "LOCK",
  ".vault-writer",
  "vault.json",
];

/** A temporary of the vault's own at its root (2026-12-20): metadata.ts `persist` writes `<name>.<uuid>` beside the
 * file it then replaces, so a stop between the write and the rename leaves `vault.json.<uuid>` (a move, an upgrade) or
 * `LOCK.<uuid>` (a leftover writer record superseded). snapshot.ts counts every `vault.json*` as the vault's own. Delete
 * all data takes these with the rest of the vault; the import, which refuses a vault that holds anything, still
 * refuses one that holds them. */
export const isVaultTemporary = (name: string): boolean =>
  name.startsWith("vault.json.") || name.startsWith("LOCK.");

/** The names a dataset's folder holds of its own: what is in its `data` is its owner's to check. */
export const DATASET_AREAS: readonly string[] = ["descriptor.json", "data", "derived", "work"];
