import { Stopped } from "./progress";

// WHY A BACKUP, A MOVE, AN EXPORT, AN IMPORT, A RESTORE OR THE REMOVAL OF AN OLD COPY STOPPED (2026-12-16), as fixed
// words. They are all that crosses from this worker to the desktop as a reason, whose window has one sentence for each
// (electron-shell's vault-maintenance.ts): a message can hold a path or a companion's own words, and "check the drive
// and the recovery key" was said of every cause.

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
  /** A file of the profile's (`file`) changed at every try while it was being written into the archive. */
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
  | "not-empty";

export class Refusal extends Error {
  constructor(
    readonly reason: Cause,
    message: string,
    /** By its name in the profile. The person reads it beside the sentence, as they do what a backup left out. */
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
  // Nothing was written yet, or only an archive: start over. A move that stopped half way says more than that.
  if (
    /(?:preview|recovery inputs) changed/i.test(message) ||
    (/^(plan-|verify|backup$)/.test(action) && /\bchanged\b/i.test(message))
  )
    return "confirmation";
  if (
    /destination|already exists|outside both|new recovery key path|separate recovery files/i.test(
      message,
    )
  )
    return "destination";
  return /^(plan-|verify)/.test(action) ? "verification" : "operation";
}

/** A file or a folder this drive will not give, while others answer: a bad sector, or permissions somebody changed.
 * Not a process that is short of files or memory, nor a drive that went away. */
export const refusedByDrive = (error: unknown): boolean =>
  ["EIO", "EACCES", "EPERM"].includes((error as NodeJS.ErrnoException)?.code ?? "");
