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

/** The names a dataset's folder holds of its own: what is in its `data` is its owner's to check. */
export const DATASET_AREAS: readonly string[] = ["descriptor.json", "data", "derived", "work"];
