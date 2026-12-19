import { FielddVaultState } from "@vibefield/contracts";
import { SupervisorError } from "@vibefield/fieldd-supervisor";

/** A switch to a person starts their pair as that person asking (2026-12-19). A pair the vault keeps from starting is
 * still theirs to arrive at: the switch goes on, the window re-targets, and its own start says that person's pause
 * (DESIGN.md §8 "The vault's pause screen"). Every other failure refuses the switch, and the window stays where it
 * was. Answers whether the pair is up. */
export async function startForSwitch(start: () => Promise<unknown>): Promise<boolean> {
  try {
    await start();
    return true;
  } catch (error) {
    if (error instanceof SupervisorError && FielddVaultState.safeParse(error.kind).success)
      return false;
    throw error;
  }
}
