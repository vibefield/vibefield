import type { VaultResult } from "@vibefield/contracts";

// The Storage step's two operations on main's vault door (track VS, 2026-12-19; DESIGN.md §8 "The Setup Assistant's
// Storage step"), apart from the pane's code so the Setup Assistant can ask, before it chooses where to begin, whether
// one is running or has ended without being said.

/** The two operations the step asks of the door. */
export type StorageOperation = "move" | "import";

export const storageOperation = (action: string | undefined): action is StorageOperation =>
  action === "move" || action === "import";

/** Main's `status` says a move or an import is running, or keeps how one ended until a window dismisses it. */
export function storageWorkKept(result: VaultResult): boolean {
  switch (result.state) {
    case "running":
    case "finished":
    case "failed":
    case "cancelled":
      return storageOperation(result.action);
    default:
      return false;
  }
}
