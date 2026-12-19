import { formatBytes } from "../../format/bytes";

// The vault's sheets' words (track VS, 2026-12-19; DESIGN.md §8 "The vault's sheets"). A drive and a folder are named
// by the names main gives; a size is decimal (`formatBytes`); a time is said only where main gives one.

export const MOVE_STEPS = ["Choose", "Review", "Moving", "Done"] as const;
export const EXPORT_STEPS = ["Export", "Exporting", "Done"] as const;
export const IMPORT_STEPS = ["Choose", "Check", "Importing", "Done"] as const;

export const MOVE_TITLE = "Move your vault";
export const EXPORT_TITLE = "Export your data";
export const IMPORT_TITLE = "Import your data";

/** A count as the sheets print it: grouped in thousands. */
export const count = (n: number): string => n.toLocaleString("en-US");

/** "N thing" or "N things" (or the plural given). */
export const counted = (n: number, one: string, many = `${one}s`): string =>
  `${count(n)} ${n === 1 ? one : many}`;

/** "38.3 of 78.1 GB": the first size loses its unit where both share it. */
export function partOf(done: number, total: number): string {
  const whole = formatBytes(total);
  const part = formatBytes(Math.min(done, total));
  const unit = whole.slice(whole.lastIndexOf(" "));
  return `${part.endsWith(unit) ? part.slice(0, -unit.length) : part} of ${whole}`;
}

/** A time main measured, in whole minutes rounded up: "14 minutes", "1 minute". */
export function minutes(seconds: number): string {
  const n = Math.max(1, Math.ceil(seconds / 60));
  return counted(n, "minute", "minutes");
}

/** The bytes while a copy runs: "Copying 38.3 of 78.1 GB · about 7 minutes left" (the time only where main gives
 * one). The lead names the step ("Reading", "Copying", "Checking"); Import's says its bytes alone. */
export function copyingWords(
  done: number,
  total: number,
  secondsLeft: number | null,
  lead: string | null = "Copying",
): string {
  const bytes = partOf(done, total);
  const words = lead === null ? bytes : `${lead} ${bytes}`;
  return secondsLeft === null ? words : `${words} · about ${minutes(secondsLeft)} left`;
}

export const freeWords = (bytes: number | null): string =>
  bytes === null ? "—" : `${formatBytes(bytes)} free`;

// Move your vault
export const MOVE_CHOOSE_LINE =
  "Pick a drive with room for all of it. VibeField copies, checks every file, then switches.";
export const MOVE_REVIEW_LINE = "Review before anything is copied.";
/** Review's From where main's list names no drive with the vault on it. */
export const MOVE_FROM_UNLISTED = "The drive it’s on now";
/** A size Settings → Storage hasn't measured. */
export const NOT_MEASURED = "Not measured";
export const moveReviewTitle = (bytes: number, drive: string): string =>
  `Move ${formatBytes(bytes)} to ${drive}?`;
export const MOVE_PAUSE_LEAD =
  "While it moves, your boards, sparks, apps, shared links and History pause.";
export const movePauseRest = (from: string | null): string =>
  `Your open board is saved before anything stops. Finish agent runs and close terminals first. Your old copy stays ${from === null ? "where it is" : `on ${from}`} until you remove it.`;
export const MOVING_TITLE = "Moving your vault…";
export const MOVING_LINE = "Keep both drives connected.";
export const movingPhases = (to: string | null): readonly string[] => [
  "Saving your board and pausing VibeField",
  "Copying",
  "Checking every file",
  to === null ? "Switching to the new drive" : `Switching to ${to}`,
  "Starting again",
];
export const moveCancelLine = (from: string | null): string =>
  from === null
    ? "You can cancel until it switches."
    : `You can cancel until it switches; nothing changes on ${from}.`;
export const movedTitle = (to: string | null): string =>
  to === null ? "Your vault has moved" : `Your vault is on ${to}`;
export const MOVED_LINE = "Every file was checked, and VibeField is using it now.";
export const oldCopyLead = (from: string | null, bytes: number): string =>
  `The old copy is still on ${from ?? "the drive it was on"}: ${formatBytes(bytes)}.`;
export const OLD_COPY_REST =
  "Remove it to get that space back. If you keep it, Storage offers to remove it under Free up space until you do.";

// Export your data
export const EXPORT_LINE =
  "A copy of your vault’s folder, to open in VibeField on another computer.";
export const EXPORT_IN_IT_LEAD = "In it:";
export const EXPORT_IN_IT =
  "your boards, sparks, History, apps and pages, what your apps save, and your setup.";
export const EXPORT_NOT_IN_IT =
  "Not in it: the cache, sign-ins and saved keys, the agents’ own folders, and the plugins you installed. On the other computer you sign in and install them again.";
export const EXPORT_SAVE_ON = "Save it on";
export const EXPORT_NOT_LOCKED =
  "It’s an ordinary folder, not locked: anyone who has it can open it. Keep it somewhere you trust.";
export const exportPauseLead = (seconds: number | null): string =>
  seconds === null
    ? "VibeField pauses while it’s copied and checked."
    : `VibeField pauses while it’s copied and checked: about ${minutes(seconds)}.`;
export const EXPORT_PAUSE_REST = "Your open board is saved first.";
export const EXPORTING_TITLE = "Exporting…";
export const exportingLine = (drive: string | null): string =>
  drive === null
    ? "VibeField is paused until it’s copied and checked."
    : `VibeField is paused until it’s copied and checked. Keep ${drive} connected.`;
export const EXPORTING_PHASES: readonly string[] = [
  "Saving your board and pausing VibeField",
  "Copying your vault’s folder",
  "Checking every file",
  "Starting VibeField again",
];
export const EXPORTED_TITLE = "Exported";
export const EXPORTED_LINE = "Every file was checked. VibeField is running again.";
export const EXPORTED_THERE_LEAD = "On the other computer,";

// Import your data
export const IMPORT_CHOOSE_LINE = "Choose the folder you exported on your other computer.";
export const IMPORT_CHECK_LINE = "Checked. Nothing on this Mac has changed yet.";
export const IMPORT_KEEP_ON = "Keep it on";
export const IMPORT_EXTERNAL_LINE = "External · your data opens only while it’s connected";
export const importNeeds = (free: number, bytes: number): string =>
  `${formatBytes(free)} free · it needs ${formatBytes(bytes)}`;
export const IMPORTING_TITLE = "Importing…";
export const keepConnected = (drive: string | null): string | undefined =>
  drive === null ? undefined : `Keep ${drive} connected.`;
export const importingPhases = (to: string | null): readonly string[] => [
  "Reading the folder",
  to === null ? "Copying it" : `Copying it to ${to}`,
  "Checking every file",
  "Making it your vault",
];
export const IMPORTED_TITLE = "Your data is here";
export const IMPORT_OWED: readonly string[] = [
  "Sign in to your agents: sign-ins never travel",
  "Install your plugins: their settings and data came with you",
  "Share again the links you want: old links stay off",
];
export const IMPORT_STALE_NOTE =
  "A conversation whose folder or agent session isn’t on this Mac is read only, and says which is missing. The folder you imported from stays as it is.";
