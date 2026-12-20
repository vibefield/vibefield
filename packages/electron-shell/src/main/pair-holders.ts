import {
  type DeleteAllRequest,
  type DeleteAllResult,
  VaultAction,
  type VaultRequest,
  type VaultResult,
} from "@vibefield/contracts";

// WHO HOLDS A PERSON'S PAIR (2026-12-19). Beside a quit and a user switch, three acts of main pause or stop a person's
// pair for a while: a vault operation (vault-maintenance.ts: a first placement, Move, Export, Import, the old copy's
// removal), an Eject of the vault's drive (vault-eject.ts) and Delete all data (delete-all.ts). None begins while
// another of the three holds the pair, and each says so in its own way. What a quit and a switch hold is checked where
// each act is asked for, beside this.

export interface PairHolders {
  /** a vault operation runs */
  readonly vault: boolean;
  /** an Eject runs */
  readonly eject: boolean;
  /** Delete all data runs */
  readonly deletion: boolean;
}
export type PairAct = keyof PairHolders;

const ACTS: readonly PairAct[] = ["vault", "eject", "deletion"];

/** Another of the three holds the pair now. An act's own run is never another. */
export function heldByAnother(act: PairAct, held: PairHolders): boolean {
  return ACTS.some((other) => other !== act && held[other]);
}

/** The vault door while an Eject or a deletion holds the pair: every request that would run the worker or open a picker
 * is answered with one plain reason, `busy`, which the sheets say in words; null where nothing else holds it. Where an
 * operation stands is still read, and an end a window has shown is still forgotten (`dismiss`): neither touches the
 * pair or the drive. */
export function vaultDoorWaits(request: VaultRequest, held: PairHolders): VaultResult | null {
  if (request.action === "status" || request.action === "dismiss") return null;
  if (!heldByAnother("vault", held)) return null;
  const action = VaultAction.safeParse(request.action);
  return { state: "failed", ...(action.success ? { action: action.data } : {}), reason: "busy" };
}

/** Delete all data's act while a vault operation or an Eject holds the pair (`busy`), or while a switch of people is
 * under way (`switching`): it is not begun, and the sheet says why (2026-12-20; it was `cancelled`, which the sheet
 * says nothing of). Where a deletion stands is always read, and a deletion that runs is followed, never refused. */
export function deletionWaits(
  request: DeleteAllRequest,
  held: PairHolders,
  switching: boolean,
): DeleteAllResult | null {
  if (request.action === "status" || held.deletion) return null;
  if (heldByAnother("deletion", held)) return { state: "failed", reason: "busy" };
  return switching ? { state: "failed", reason: "switching" } : null;
}

/** Eject waits while a vault operation or a deletion holds the pair, and while a start removes what an earlier
 * deletion left (`removing`: delete-all.ts `StartRemovals`, 2026-12-20), which may be a vault on the drive it would
 * eject. It keeps the drive and says VibeField is busy. */
export const ejectWaits = (held: PairHolders, removing: boolean): boolean =>
  removing || heldByAnother("eject", held);
