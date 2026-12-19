import type {
  VaultAction,
  VaultCause,
  VaultCounts,
  VaultDrive,
  VaultFailReason,
  VaultImportRefusal,
  VaultLeft,
  VaultResult,
  VaultUnchecked,
} from "@vibefield/contracts";
import { formatBytes } from "../../format/bytes";
import type { SheetDrive, SheetList } from "./VaultSheetFrame";
import { count, counted, freeWords, IMPORT_EXTERNAL_LINE, importNeeds } from "./vault-sheet-words";

// The vault's sheets' readings (track VS, 2026-12-19; DESIGN.md §8 "The vault's sheets"): main's answers
// (`VaultResult`, `VaultDrive`) as a sheet says them. A drive and a folder come by the name main gives; a reason, a
// cause and a step are main's fixed words, said here in the sheet's.

/** The three sheets, by the operation each runs. */
export type VaultSheetKind = "move" | "export" | "import";

/** The sheet an operation of main's belongs to; none for the others (the old copy's removal is its row's, and the
 * native wizards answer for themselves). */
export function sheetOf(action: VaultAction | undefined): VaultSheetKind | null {
  return action === "move" || action === "export" || action === "import" ? action : null;
}

export type Running = Extract<VaultResult, { state: "running" }>;
export type Finished = Extract<VaultResult, { state: "finished" }>;
export type Failed = Extract<VaultResult, { state: "failed" }>;

/** What a drive is: "This Mac", "External · APFS", "Network drive", and the folder chosen on it. */
export function driveLine(drive: VaultDrive): string {
  const base = drive.internal
    ? "This Mac"
    : drive.refused === "network"
      ? "Network drive"
      : drive.format === undefined
        ? "External"
        : `External · ${drive.format}`;
  return drive.folder === undefined ? base : `${base} · ${drive.folder}`;
}

/** Why a drive can't take what a sheet would put there, in DESIGN.md's words; undefined where it can. `need`: the
 * bytes it takes, where they are measured. */
export function driveWhy(
  drive: VaultDrive,
  purpose: "move" | "export" | "import",
  need: number | null,
): string | undefined {
  if (purpose === "move" && drive.vault) return "Same drive: moving here doesn’t free any space";
  if (drive.refused === "read-only") return "Read only: nothing can be saved on it";
  if (purpose !== "export" && drive.refused === "network")
    return "Network drives can’t hold a vault";
  if (purpose !== "export" && drive.refused === "format")
    return drive.format === undefined
      ? "Can’t hold a vault. It can hold an export."
      : `Can’t hold a vault (${drive.format}). It can hold an export.`;
  if (need !== null && drive.free < need) return "Not enough room";
  return undefined;
}

/** Main's drives as a sheet lists them. Move's line says where the vault is now; Import's says an external drive must
 * stay connected, and the picked one what it needs. */
export function sheetDrives(
  drives: readonly VaultDrive[],
  purpose: "move" | "export" | "import",
  need: number | null,
  picked: string | null,
): SheetDrive[] {
  return drives.map((drive) => {
    const line =
      purpose === "import" && !drive.internal && drive.refused === undefined
        ? IMPORT_EXTERNAL_LINE
        : purpose === "move" && drive.vault
          ? `${driveLine(drive)} · your vault is here now`
          : driveLine(drive);
    const room =
      purpose === "import" && need !== null && drive.ref === picked
        ? importNeeds(drive.free, need)
        : freeWords(drive.free);
    return { ref: drive.ref, name: drive.name, line, room, why: driveWhy(drive, purpose, need) };
  });
}

/** The drive a sheet picks for the person: Export's first that can take it off this Mac, else the first that can. */
export function firstPick(
  drives: readonly VaultDrive[],
  purpose: "move" | "export" | "import",
  need: number | null,
): string | null {
  const can = drives.filter((drive) => driveWhy(drive, purpose, need) === undefined);
  const first =
    purpose === "export"
      ? (can.find((drive) => !drive.internal) ?? can[0])
      : purpose === "import"
        ? (can.find((drive) => drive.internal) ?? can[0])
        : can[0];
  return first?.ref ?? null;
}

/** A time main can stand behind: bytes over the rate last measured on that drive. */
export function secondsFor(bytes: number | null, drive: VaultDrive | undefined): number | null {
  return bytes === null || drive?.rate === undefined ? null : Math.round(bytes / drive.rate);
}

/** Where a running operation is, as an index into its sheet's steps. */
export function stepIndex(kind: VaultSheetKind, running: Running): number {
  const { phase, step } = running;
  if (kind === "import") {
    if (phase === "restarting" || step === "switching") return 3;
    if (step === "checking") return 2;
    if (step === "copying") return 1;
    return 0;
  }
  if (phase === "restarting") return kind === "move" ? 4 : 3;
  if (step === "switching") return 3;
  if (step === "checking") return 2;
  if (step === "copying" || step === "reading" || phase === "checking" || phase === "writing")
    return 1;
  return 0;
}

/** What the bytes line says it is doing ("Copying 38.3 of 78.1 GB"); null where the step counts nothing. */
export function stepLead(running: Running): "Reading" | "Copying" | "Checking" | null {
  return running.step === "reading"
    ? "Reading"
    : running.step === "copying"
      ? "Copying"
      : running.step === "checking"
        ? "Checking"
        : null;
}

const REASONS: Record<VaultFailReason, string> = {
  sessions: "Finish agent runs and close terminals, then try again.",
  pause: "Couldn’t pause services safely. Wait for a connection and try again.",
  confirmation: "Storage changed or the estimate expired. Start again to review a new estimate.",
  space: "Make room on the profile or destination drive before trying again.",
  destination: "Choose a fresh location outside your profile and vault.",
  verification:
    "VibeField couldn’t check your storage, so it stopped. Check that the drive is connected, then try again.",
  operation: "Couldn’t verify completion. Keep both locations intact until you check the vault.",
  restart: "Couldn’t reconnect. Check the drives and retry the service.",
};

const CAUSES: Record<VaultCause, string> = {
  clearing:
    "Spark history is still being cleared. Leave VibeField open until it’s done, then try again.",
  folders:
    "A folder of the vault’s own is missing. Put it back, or connect the original drive, then try again.",
  linked:
    "A file in the vault is also a file somewhere else (a hard link), so it can’t be copied. Remove one of the two, then try again.",
  foreign:
    "The vault holds something that can’t be moved: a link, or something that isn’t a file. Take out what you put there, then try again.",
  unreadable: "The drive didn’t give VibeField one of the files. Check the drive, then try again.",
  writing:
    "A file kept changing while it was copied. Stop the program that writes it, then try again.",
  history: "VibeField couldn’t check your History, so it stopped.",
  records: "VibeField couldn’t check what your apps saved, so it stopped.",
  publications: "VibeField couldn’t check your published apps and pages, so it stopped.",
  taken: "A folder of that name is already on that drive. Move or rename it, then try again.",
  name: "A name in your vault can’t be kept on that drive. Choose another drive.",
  drive: "That drive can’t hold a vault. Choose another drive.",
  "not-an-export": "This folder isn’t one VibeField exported. Choose the folder you exported.",
  newer: "A newer VibeField made this export. Update VibeField, then try again.",
  "other-system": "Another kind of computer made this export, so it can’t be imported here.",
  "not-empty": "Your vault already holds something, so an export can’t be brought into it.",
  away: "The old copy’s drive isn’t connected. Connect it, then try again.",
  changed: "The old copy changed after the move, so VibeField left it as it is.",
};

/** A cause of main's, in the sheet's words. */
export const causeWords = (cause: VaultCause): string => CAUSES[cause];

/** Why an operation stopped: its cause where the copy said one (with the person's file it named), else its reason. */
export function failedWords(failed: Failed): string {
  if (failed.cause === undefined) return REASONS[failed.reason];
  const said = CAUSES[failed.cause];
  return failed.cause === "writing" && failed.file !== undefined ? `${said} ${failed.file}` : said;
}

/** What is still true after a stop, where it is known: every reason but `operation` and `restart` stops before
 * anything changes. */
export function stillWords(kind: VaultSheetKind, failed: Failed): string | null {
  if (failed.reason === "operation" || failed.reason === "restart") return null;
  return kind === "move"
    ? "Your vault hasn’t moved."
    : kind === "export"
      ? "Your vault hasn’t changed."
      : "Nothing on this Mac has changed.";
}

/** The sheet's step an operation stops at: the one it runs in. */
export const RUNS_AT: Record<VaultSheetKind, number> = { move: 2, export: 1, import: 2 };

const IMPORT_REFUSALS: Record<VaultImportRefusal, string> = {
  "not-an-export": CAUSES["not-an-export"],
  unreadable:
    "Part of this folder is missing or isn’t what the folder says, so it can’t be imported.",
  newer: CAUSES.newer,
  "other-system": CAUSES["other-system"],
  "not-empty": CAUSES["not-empty"],
};
export const importRefusalWords = (reason: VaultImportRefusal): string => IMPORT_REFUSALS[reason];

/** Said where main can't do it now (a door that answers `unavailable`). */
export const UNAVAILABLE = "This isn’t available right now.";

const WHYS: Record<VaultLeft["items"][number]["why"], string> = {
  link: "is a link",
  special: "isn’t a file",
  drive: "is on another drive",
  name: "has a name not every computer can hold",
  changed: "kept changing while it was copied",
  unreadable: "couldn’t be read",
  many: "holds too many files",
  server: "may hold a key",
  stray: "isn’t VibeField’s",
};

/** "and 3 more", where main listed fewer than it counted. */
const more = (total: number, listed: number): string[] =>
  total > listed ? [`and ${count(total - listed)} more`] : [];

/** What an export or an import left out, each by the name main gave and why. */
export function leftOutOf(left: VaultLeft): SheetList | null {
  if (left.total === 0) return null;
  return {
    lead: `Left out: ${counted(left.total, "file", "files")}.`,
    lines: [
      ...left.items.map((item) => `${item.path} ${WHYS[item.why]}.`),
      ...more(left.total, left.items.length),
    ],
  };
}

const THINGS: Record<VaultUnchecked["items"][number]["what"], readonly [string, string]> = {
  board: ["a board", "boards"],
  "deleted-board": ["a deleted board", "deleted boards"],
  "board-list": ["a list of your boards", "lists of your boards"],
  picture: ["a picture", "pictures"],
  spark: ["a spark", "sparks"],
  "spark-agents": ["a list of agents", "lists of agents"],
  conversation: ["a conversation", "conversations"],
  "flow-run": ["a flow run", "flow runs"],
  "plugin-data": ["what it saved", "plugins’ data"],
};

/** What went as it is because VibeField couldn't check it. */
export function uncheckedOf(unchecked: VaultUnchecked): SheetList | null {
  if (unchecked.total === 0) return null;
  const listed = unchecked.items.reduce((sum, item) => sum + item.count, 0);
  return {
    lead:
      unchecked.total === 1
        ? "Carried as it is, because VibeField couldn’t check it: 1 item."
        : `Carried as they are, because VibeField couldn’t check them: ${count(unchecked.total)} items.`,
    lines: [
      ...unchecked.items.map((item) => {
        const [one, many] = THINGS[item.what];
        const thing = item.count === 1 ? one : `${count(item.count)} ${many}`;
        return item.name === undefined ? thing : `${item.name} · ${thing}`;
      }),
      ...more(unchecked.total, listed),
    ],
  };
}

/** The setup files an import found already here and kept as they are. */
export function keptOf(kept: { total: number; items: readonly string[] }): SheetList | null {
  if (kept.total === 0) return null;
  return {
    lead: `Already on this Mac, so kept as it was: ${counted(kept.total, "file", "files")}.`,
    lines: [...kept.items, ...more(kept.total, kept.items.length)],
  };
}

/** What an export holds, a row for each count, in its owner's words (Import's Check). */
export function holdsOf(counts: VaultCounts): { name: string; value: string }[] {
  const withSome = (n: number, more: number, one: string, many: string): string =>
    more === 0 ? count(n) : `${count(n)}, with ${counted(more, one, many)}`;
  const setup = [
    ...(counts.settings ? ["Settings"] : []),
    ...(counts.profiles > 0 ? [counted(counts.profiles, "agent profile", "agent profiles")] : []),
    ...(counts.skills > 0 ? [counted(counts.skills, "skill", "skills")] : []),
    ...(counts.sparkFolders > 0
      ? [counted(counts.sparkFolders, "spark folder", "spark folders")]
      : []),
  ];
  return [
    { name: "Boards", value: withSome(counts.boards, counts.pictures, "picture", "pictures") },
    {
      name: "Sparks",
      value: withSome(counts.sparks, counts.sparkConversations, "conversation", "conversations"),
    },
    ...(counts.sessions === null
      ? []
      : [{ name: "History", value: counted(counts.sessions, "session", "sessions") }]),
    {
      name: "Apps and pages",
      value: withSome(counts.apps, counts.versions, "version", "versions"),
    },
    {
      name: "App and plugin data",
      value: `${counted(counts.appData, "app", "apps")}, ${counted(counts.plugins, "plugin")}`,
    },
    ...(setup.length === 0 ? [] : [{ name: "Your setup", value: setup.join(", ") }]),
  ];
}

/** Import's Done line: "23 boards, 6 sparks, 1,240 sessions, 37 apps and pages, and your setup." */
export function importedLine(counts: VaultCounts): string {
  const parts = [
    counted(counts.boards, "board", "boards"),
    counted(counts.sparks, "spark", "sparks"),
    ...(counts.sessions === null ? [] : [counted(counts.sessions, "session", "sessions")]),
    counted(counts.apps, "app or page", "apps and pages"),
  ];
  const setup = counts.settings || counts.profiles + counts.skills + counts.sparkFolders > 0;
  return setup ? `${parts.join(", ")}, and your setup.` : `${parts.join(", ")}.`;
}

/** The folder an export made, or an import read, as its row says it: "Archive Disk · 80.2 GB". */
export function folderLine(drive: string | null, bytes: number | null): string {
  const size = bytes === null ? null : formatBytes(bytes);
  return [drive, size].filter((part): part is string => part !== null).join(" · ");
}
