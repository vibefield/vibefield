import type { FielddLinkUnavailable, FielddVaultState, VaultAway } from "@vibefield/contracts";
import { formatBytes } from "./format/bytes";

// THE VAULT'S WORDS WHILE IT IS PAUSED (DESIGN.md §9, added 2026-12-19; §8 "The vault's pause screen", "The status
// line"). The splash and the running workspace use only main's validated state: a fixed state, a drive's name, a size
// and a time. No raw child diagnostics or paths are ever rendered. Boot-reachable: types from the contracts, never
// its schemas.

/** The field service as main says it while the vault keeps it from starting. */
export type PausedVault = FielddLinkUnavailable & { readonly state: FielddVaultState };

/** The pauses that keep the splash's one sentence: nothing redrew them. */
type Sentence = "vault-busy" | "vault-maintenance";

export const vaultPause: Record<Sentence, { text: string; action?: string }> = {
  "vault-busy": {
    text: "An earlier session may still be using your vault. Let it finish closing before trying again.",
    action: "Check again",
  },
  "vault-maintenance": {
    text: "Vault maintenance is pending. Finish or recover the operation before trying again.",
    action: "Check again",
  },
};

const SCREENS = ["vault-offline", "vault-wrong-drive", "vault-unclean", "vault-incompatible"];

/** Main's state when it is a pause of the vault's, else null. */
export function pausedVault(fieldd: FielddLinkUnavailable | null | undefined): PausedVault | null {
  const state = fieldd?.state;
  if (state === undefined) return null;
  return Object.hasOwn(vaultPause, state) || SCREENS.includes(state)
    ? (fieldd as PausedVault)
    : null;
}

/** What a person can do from the pause screen. */
export type PauseActKind = "retry" | "unshare" | "quit" | "update";

export interface PauseAct {
  readonly kind: PauseActKind;
  readonly label: string;
  /** its label while it runs */
  readonly working: string;
}

/** The pause screen's words for one cause. The first act is the one the screen leads with. */
export interface PauseScreen {
  readonly headline: string;
  readonly body: string;
  /** the way back when the drive was renamed or the vault's folder moved, where that could be the cause */
  readonly hint: string | null;
  /** the vault's last size, where one was ever measured */
  readonly last: string | null;
  readonly acts: readonly PauseAct[];
  /** whether the line for the other people on this Mac stands under the acts */
  readonly others: boolean;
}

const RECONNECT: PauseAct = { kind: "retry", label: "Reconnect", working: "Reconnecting…" };
const CHECK: PauseAct = { kind: "retry", label: "Check again", working: "Checking…" };
const UNSHARE: PauseAct = { kind: "unshare", label: "Stop sharing links…", working: "Stopping…" };
const QUIT: PauseAct = { kind: "quit", label: "Quit VibeField", working: "Quitting…" };
const UPDATE: PauseAct = { kind: "update", label: "Check for updates", working: "Checking…" };

const IN_YOUR_VAULT = "Your boards, sparks, History and apps are in your vault";
const STILL_MARKED = "Your data is safe, but your vault is still marked as in use";

/** "today at 18:04", "yesterday at 18:04", then the day: "on Dec 12", with its year when it is not this one. */
export function whenChecked(at: number, now: number): string {
  const then = new Date(at);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const clock = then.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  if (at >= today.getTime()) return `today at ${clock}`;
  if (at >= today.getTime() - 86_400_000) return `yesterday at ${clock}`;
  const day = then.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(then.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }),
  });
  return `on ${day}`;
}

/** The size and its time, or null where the vault was never measured: an unmeasured vault is never a zero. */
function measured(
  vault: VaultAway | undefined,
  now: number,
): { size: string; when: string } | null {
  if (vault === undefined || vault.bytes === null || vault.checkedAt === null) return null;
  return { size: formatBytes(vault.bytes), when: whenChecked(vault.checkedAt, now) };
}

/** A drive that was renamed and a folder that was moved read as a vault that is away, and nothing finds a vault at
 * a new place: the screen says the way back, by the drive's name and the folder's where a person named it, ending
 * on the screen's own first act. */
function wayBack(vault: VaultAway | undefined, act: PauseAct): string {
  const drive = vault?.drive ?? null;
  if (drive === null)
    return `If you moved or renamed your vault’s folder, put it back where it was, then choose ${act.label}.`;
  // Only a name a person gave it: a folder whose name is digits alone is one VibeField numbered.
  const folder = vault?.folder ?? null;
  const named = folder === null || /^\d+$/.test(folder) ? "its folder" : `the folder ${folder}`;
  return `If you renamed your vault’s drive or moved its folder, name the drive ${drive} again or put ${named} back where it was, then choose ${act.label}.`;
}

/** The pause screen for a state, or null for a pause that keeps the splash's one sentence. */
export function pauseScreen(pause: PausedVault, now: number): PauseScreen | null {
  const vault = pause.vault;
  const drive = vault?.drive ?? null;
  const last = measured(vault, now);
  switch (pause.state) {
    case "vault-offline": {
      // The desktop's own check did not finish: nothing is known of where the vault is, so nothing is said of it.
      if (pause.unchecked === true) {
        return {
          headline: "VibeField couldn’t check your vault",
          body: "It checks your vault before it opens it, and that check didn’t finish, so your vault stays closed. Nothing in it was changed.",
          hint: null,
          last: null,
          acts: [CHECK],
          others: true,
        };
      }
      const lastLine = last === null ? null : `${last.size} when last checked, ${last.when}`;
      if (drive !== null && vault?.present === false) {
        return {
          headline: `${drive} isn’t connected`,
          body: `${IN_YOUR_VAULT}, on ${drive}. Connect it to open them.`,
          hint: wayBack(vault, RECONNECT),
          last: lastLine,
          acts: [RECONNECT, UNSHARE],
          others: true,
        };
      }
      const where = drive === null ? IN_YOUR_VAULT : `${IN_YOUR_VAULT}, on ${drive}`;
      return {
        headline: "VibeField can’t open your vault",
        body: `${where}. Its folder isn’t there, or it changed.`,
        hint: wayBack(vault, CHECK),
        last: lastLine,
        acts: [CHECK, UNSHARE],
        others: true,
      };
    }
    case "vault-wrong-drive":
      return {
        headline: "This isn’t your vault’s drive",
        body:
          drive === null
            ? "The drive that’s connected isn’t the one your vault is on. VibeField won’t write to it."
            : `A drive named ${drive} is connected, but it isn’t the one your vault is on. VibeField won’t write to it.`,
        hint: wayBack(vault, CHECK),
        last:
          last === null
            ? null
            : `Your vault: ${drive === null ? "" : `${drive}, `}${last.size}, last checked ${last.when}`,
        acts: [CHECK],
        others: false,
      };
    case "vault-unclean": {
      const headline = "VibeField stopped suddenly last time";
      if (vault?.recovery === "unproven") {
        return {
          headline,
          body: `${STILL_MARKED}, and VibeField can’t tell by itself that nothing is using it, so it won’t open your vault.`,
          hint: null,
          last: null,
          // The same check once more: it loosens nothing, and what it could not tell a minute ago it may tell now.
          acts: [CHECK],
          others: false,
        };
      }
      return {
        headline,
        body:
          vault?.recovery === "running"
            ? `${STILL_MARKED}, and VibeField couldn’t confirm that nothing from before is still using it. Restart this Mac, then open VibeField.`
            : `${STILL_MARKED}. Restart this Mac, then open VibeField: it finishes the check by itself.`,
        hint: null,
        last: null,
        acts: [QUIT],
        others: false,
      };
    }
    case "vault-incompatible":
      return {
        headline: "This VibeField can’t open your vault",
        body: "Part of it is missing or doesn’t match the rest, so it won’t open your vault. Update VibeField to carry on.",
        hint: null,
        last: null,
        acts: [UPDATE],
        others: false,
      };
    default:
      return null;
  }
}

/** A pause in a window that was open when the vault went: one sentence on the status line, and its act's label. */
export function pauseLine(pause: PausedVault): { text: string; action?: string } {
  const vault = pause.vault;
  switch (pause.state) {
    case "vault-offline": {
      const stays = "Your field stays in this window and is saved when";
      const wait = "Apps, links and History wait for it.";
      if (pause.unchecked === true)
        return {
          text: `VibeField couldn’t check your vault, so it stays closed. ${stays} your vault opens again.`,
          action: "Check again",
        };
      return vault !== undefined && vault.drive !== null && !vault.present
        ? {
            text: `${vault.drive} was disconnected. ${stays} the drive is back. ${wait}`,
            action: "Reconnect",
          }
        : {
            text: `VibeField can’t reach your vault. ${stays} it’s back. ${wait}`,
            action: "Reconnect",
          };
    }
    case "vault-wrong-drive":
      return {
        text: "A different drive is connected where your vault was. Your field stays in this window and is saved when your vault’s drive is back.",
        action: "Check again",
      };
    case "vault-unclean":
      return {
        text: "VibeField stopped suddenly, and your vault is still marked as in use. Restart this Mac, then open VibeField. What you change in this window until then isn’t saved.",
      };
    case "vault-incompatible":
      return {
        text: "This build cannot verify the vault tools. Quit VibeField and reopen the matching build with all its components. Keep your vault and profile together.",
      };
    default:
      return vaultPause[pause.state];
  }
}
