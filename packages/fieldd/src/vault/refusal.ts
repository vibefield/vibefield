import { Stopped } from "./progress";

// WHY A MOVE, AN EXPORT, AN IMPORT OR THE REMOVAL OF AN OLD COPY STOPPED (2026-12-16), as fixed words. They are all
// that crosses from this worker to the desktop as a reason, and the window has one sentence for each: a message can
// hold a path or a companion's own words, and one sentence used to be said of every cause.

export type Cause =
  /** A clear of spark history has moved conversations aside and not removed them yet. */
  | "clearing"
  /** A folder the vault itself makes is not there. */
  | "folders"
  /** A file of the vault is also a file somewhere else: a copy of it could take a key of the profile's along. */
  | "linked"
  /** Something a move does not copy: a link, a special file, another drive's folder. */
  | "foreign"
  /** The drive would not give a file of the vault's. */
  | "unreadable"
  /** A file of the profile's (`file`) changed at every try while it was being copied. */
  | "writing"
  /** What an older owner's own check refused: History, the apps' records, what is published. */
  | "history"
  | "records"
  | "publications"
  /** A moved vault's old copy is no longer what the move left, or the vault in use is not the copy that move made. */
  | "changed"
  /** The old copy's drive is not connected. */
  | "away"
  /** The name an export or a vault would take on the drive chosen is already there. */
  | "taken"
  /** A file of History's, of the apps' records or of what is published has a name not every computer can hold, or two
   * names that are one where capitals do not count. */
  | "name"
  /** A folder chosen for an import is no export of VibeField's. */
  | "not-an-export"
  /** It is one a newer VibeField made. */
  | "newer"
  /** It was made on another kind of computer: History and what is published open only on the kind that wrote them. */
  | "other-system"
  /** The vault an import would take the place of already holds something of the person's. */
  | "not-empty"
  /** History's record in the importing profile names something of the person's (history-record.ts): History on this
   * computer is already set up for them, and an import would drop it. The vault is not what holds it (2026-12-19). */
  | "history-set-up"
  /** Locating a vault at a new place on its drive (locate.ts): it is still where the profile says. */
  | "unmoved"
  /** The folder chosen is not this profile's vault. */
  | "stranger"
  /** It is the vault, and it opens only where it was (`file`): its History keeps its place by its full path. */
  | "rooted"
  /** It is the vault, left marked in use by a sudden stop, which is checked only where it was (`file`). */
  | "unsettled";

export class Refusal extends Error {
  constructor(
    readonly reason: Cause,
    message: string,
    /** By its name in the profile. The person reads it beside the sentence, as they do what an export left out. For a
     * vault that opens only where it was, that place, which is the person's own folder. */
    readonly file?: string,
  ) {
    super(message);
  }
}

/** The one word the desktop is given for a failure of `action`. */
export function reasonOf(error: unknown, action = ""): string {
  const message = error instanceof Error ? error.message : "";
  // The person's own Cancel is no failure.
  if (error instanceof Stopped) return "stopped";
  if (/insufficient|enospc|not enough space/i.test(message)) return "space";
  if (error instanceof Refusal) return error.reason;
  // Nothing was written yet: start over. A move that stopped half way says more than that.
  if (/preview changed/i.test(message) || (/^plan-/.test(action) && /\bchanged\b/i.test(message)))
    return "confirmation";
  if (/destination|already exists|outside both/i.test(message)) return "destination";
  return /^(plan-|import-check)/.test(action) ? "verification" : "operation";
}

/** A file or a folder this drive will not give, while others answer: a bad sector, or permissions somebody changed.
 * Not a process that is short of files or memory, nor a drive that went away. */
export const refusedByDrive = (error: unknown): boolean =>
  ["EIO", "EACCES", "EPERM"].includes((error as NodeJS.ErrnoException)?.code ?? "");

/** WHAT KEPT A VAULT LEFT IN USE FROM BEING OPENED AGAIN (2026-12-19), where the desktop that ran the check by itself
 * can say more than that it did not pass: something of VibeField still runs on this profile or holds the vault
 * (`running`), or the vault could not be read where the profile says it is (`drive`). The checks are the operator's
 * `recover-writer`'s own and refuse as they did; this only names which of them refused. */
export type RecoveryStop = "running" | "drive";

/** `check`, whose refusal is this kind of stop. */
export function stopsAs<T>(why: RecoveryStop, check: () => T): T {
  try {
    return check();
  } catch (error) {
    throw stoppedBy(why, error);
  }
}
export const stoppedBy = (why: RecoveryStop, error: unknown): Error =>
  Object.assign(error instanceof Error ? error : new Error("Vault check refused"), {
    recovery: why,
  });
export function recoveryStop(error: unknown): RecoveryStop | undefined {
  const why = (error as { recovery?: unknown } | null)?.recovery;
  return why === "running" || why === "drive" ? why : undefined;
}
