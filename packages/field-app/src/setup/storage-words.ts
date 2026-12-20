import type { VaultCounts } from "@vibefield/contracts";
import { sizeWords } from "../format/bytes";

// The Storage step's words (track VS, 2026-12-19; DESIGN.md §8 "The Setup Assistant's Storage step"). Apart from the
// pane's code, so the Setup Assistant can say them while the pane itself loads. A new person's words: none of
// VibeField's own, and "your data", never "your work" — but for the import's aside, which someone who has used
// VibeField reads.

/** Under this much free room the drive picked has little room (DESIGN.md §8, the step's own constant). */
export const LITTLE_ROOM_BYTES = 20e9;

/** The internal drive is always "This Mac". */
export const THIS_MAC = "This Mac";

export const STORAGE_WORDS = {
  eyebrow: "Storage",
  title: "Your data, in one local vault.",
  voice: "All your data in VibeField is kept together, locally and safe.",
  /** the key under the picture, in the picture's order */
  kinds: {
    conversations: "Conversations",
    apps: "Apps",
    pages: "Pages",
    notes: "Notes",
    pictures: "Pictures",
    appData: "App data",
  },
  chooseDrive: "Choose the drive",
  importVault: "Import an existing vault",
  chooseFolder: "Choose its folder",
  roomOk: { lead: "Pick one with lots of free space.", rest: "Agents make a lot of data." },
  roomOutside: { lead: "Lots of room.", rest: "Keep it connected while VibeField is open." },
  roomLittle: { lead: "Pick one with more room.", rest: "Agents make a lot of data." },
  continueOn: "Continue",
  /** W3 — where the question went */
  later: "You can move it later in Settings → Storage.",
  back: "Back to Storage",
  /** Choose the drive, the aside */
  drivesTitle: "Choose the drive.",
  drivesVoice: "Pick one with lots of free space. Agents make a lot of data.",
  external: "External",
  free: (free: string) => `${free} free`,
  keepConnected: "Keep it connected while VibeField is open.",
  refused: {
    format: "Can't hold a vault: it's formatted for moving files between computers.",
    network: "Can't hold a vault: it's on the network.",
    "read-only": "Can't hold a vault: it's read only.",
  },
  /** Import an existing vault, the aside */
  importTitle: "Import an existing vault.",
  importVoice: "Nothing on this Mac changes until you press Import.",
  /** the folder's drive, where main could name it, and the folder's own size (what the copy takes is the room line's) */
  importOn: (drive: string | null, size: string) =>
    drive === null ? size : `On ${drive} · ${size}`,
  chooseAnother: "Choose another…",
  importAct: "Import",
  importLater: "The folder you chose stays as it is.",
  roomOn: (drive: string) => `On ${drive}`,
  takes: (size: string, free: string) => `Takes ${size} of ${free} free`,
  /** the holds */
  moving: (drive: string) => `Moving your vault to ${drive}…`,
  /** a window made again while a move runs does not know where it goes */
  movingThere: "Moving your vault…",
  bringingIn: "Bringing in your vault…",
  /** what went wrong, and what is still true where main knows it */
  moveFailed: (drive: string) => `Couldn't move your vault. It's still on ${drive}.`,
  /** a move that stopped where main could not tell whether anything changed: nothing is said to be still */
  moveStopped: "Couldn't move your vault.",
  importFailed: "Couldn't bring in your vault. The folder you chose stays as it is.",
  /** too little room on the drive picked */
  noRoom: (drive: string | null, vaultOn: string) =>
    `There isn't room for your vault on ${drive ?? "that drive"}. It's still on ${vaultOn}.`,
  /** main could not tell whether the work was done: nothing is said to be still as it was */
  moveUnsure:
    "Couldn't check that your vault moved. Leave both drives as they are until you check it in Settings → Storage.",
  importUnsure:
    "Couldn't check that your vault came in. Leave the folder you chose as it is until you check it in Settings → Storage.",
  /** the services did not come back: the line is the vault's sheets' own, and this its act */
  tryAgain: "Try again",
  importUnavailable: "Importing a vault isn't available right now.",
  moveUnavailable: "Moving your vault isn't available right now.",
  /** a folder main could not check (a refusal says the vault's sheets' sentence for it) */
  unchecked: "Couldn't read that folder.",
  /** a folder refused as it is chosen because a file it lists is not there as listed, or this account may not read it
   * (another computer's account may have made it): not the copy's `unreadable`, whose remedy is the drive's */
  folderUnreadable: "Part of this folder is missing or can't be read, so it can't be brought in.",
  /** what an import left out: the setup files main could not put in place on this Mac, each by its name, in the form
   * the vault's sheets say what an export left out */
  leftOut: (total: number) =>
    total === 1
      ? "1 file wasn't brought in."
      : `${total.toLocaleString("en-US")} files weren't brought in.`,
  leftOutStays: (total: number) =>
    total === 1 ? "It stays in the folder you chose." : "They stay in the folder you chose.",
  more: (count: number) => `and ${count.toLocaleString("en-US")} more`,
  show: "Show",
} as const;

/** A count's noun, one or many. */
const noun = (count: number, one: string, many: string): string => (count === 1 ? one : many);

/** One of the import's facts: what it counts, and its words, the numbers apart so the face can set them in ink. */
export interface ImportFact {
  readonly kind: "conversations" | "apps" | "boards" | "appData";
  readonly parts: ReadonlyArray<string | number>;
}

/** What an export holds, in its owner's words (the import's four facts, from the folder's own counts). Its
 * conversations are History's sessions, said only where the folder could count them. */
export function importFacts(counts: VaultCounts): readonly ImportFact[] {
  const conversations = counts.sessions;
  return [
    ...(conversations === null
      ? []
      : [
          {
            kind: "conversations" as const,
            parts: [conversations, ` ${noun(conversations, "conversation", "conversations")}`],
          },
        ]),
    {
      kind: "apps",
      parts: [counts.apps, ` ${noun(counts.apps, "app or page", "apps and pages")}`],
    },
    {
      kind: "boards",
      parts: [
        counts.boards,
        ` ${noun(counts.boards, "board", "boards")}, with `,
        counts.pictures,
        ` ${noun(counts.pictures, "picture", "pictures")}`,
      ],
    },
    {
      kind: "appData",
      parts: ["What ", counts.appData, ` ${noun(counts.appData, "app", "apps")} saved`],
    },
  ];
}

/** "52.9 of 84 GB": a copy's progress, both in the total's unit, the unit said once. */
export function ofWords(done: number, total: number): string {
  const whole = sizeWords(total);
  const unit = whole.slice(whole.lastIndexOf(" ") + 1);
  const scale = UNIT_BYTES[unit];
  if (scale === undefined) return `${sizeWords(done)} of ${whole}`;
  const part = Math.round((Math.min(done, total) / scale) * 10) / 10;
  return `${part} of ${whole}`;
}

const UNIT_BYTES: Readonly<Record<string, number>> = {
  bytes: 1,
  KB: 1e3,
  MB: 1e6,
  GB: 1e9,
  TB: 1e12,
};
