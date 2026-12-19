import {
  VaultCause,
  type VaultDrive,
  VaultFailReason,
  VaultImportRefusal,
  type VaultLeft,
  type VaultResult,
  type VaultStep,
  type VaultUnchecked,
} from "@vibefield/contracts";
import { describe, expect, it } from "vitest";
import {
  driveWhy,
  failedWords,
  holdsOf,
  importedLine,
  importRefusalWords,
  keptOf,
  leftOutOf,
  stepIndex,
  stillWords,
  uncheckedOf,
} from "../src/panels/vault-sheets/vault-sheet-readings";

// The vault's sheets' readings (track VS, 2026-12-19; DESIGN.md §8 "The vault's sheets"): every fixed word main can
// say, in the sheet's sentence; each enum's every member is read, so a word main gains without a sentence is red.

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

describe("the vault's sheets' readings", () => {
  it("says every reason and every cause main can give in its own sentence", () => {
    for (const reason of VaultFailReason.options)
      expect(failedWords({ state: "failed", reason })).toBe(REASONS[reason]);
    for (const cause of VaultCause.options)
      expect(failedWords({ state: "failed", reason: "operation", cause })).toBe(CAUSES[cause]);
    // the person's file that kept changing follows its sentence
    expect(
      failedWords({
        state: "failed",
        reason: "operation",
        cause: "writing",
        file: "notes/today.md",
      }),
    ).toBe(`${CAUSES.writing} notes/today.md`);
  });

  it("says why a folder is refused, for every refusal of the import's", () => {
    const words: Record<VaultImportRefusal, string> = {
      "not-an-export": CAUSES["not-an-export"],
      unreadable:
        "Part of this folder is missing or isn’t what the folder says, so it can’t be imported.",
      newer: CAUSES.newer,
      "other-system": CAUSES["other-system"],
      "not-empty": CAUSES["not-empty"],
    };
    for (const refusal of VaultImportRefusal.options)
      expect(importRefusalWords(refusal)).toBe(words[refusal]);
  });

  it("promises what is still true only where nothing changed", () => {
    for (const reason of VaultFailReason.options) {
      const failed = { state: "failed", reason } as const;
      const kept = reason !== "operation" && reason !== "restart";
      expect(stillWords("move", failed)).toBe(kept ? "Your vault hasn’t moved." : null);
      expect(stillWords("export", failed)).toBe(kept ? "Your vault hasn’t changed." : null);
      expect(stillWords("import", failed)).toBe(kept ? "Nothing on this Mac has changed." : null);
    }
  });

  it("says why a drive can't take what each sheet would put there", () => {
    const drive = (over: Partial<VaultDrive>): VaultDrive => ({
      ref: "d0abc001",
      name: "Drive",
      internal: false,
      free: 500_000_000_000,
      total: 1_000_000_000_000,
      vault: false,
      ...over,
    });
    const need = 80_000_000_000;
    expect(driveWhy(drive({ vault: true }), "move", need)).toBe(
      "Same drive: moving here doesn’t free any space",
    );
    expect(driveWhy(drive({ vault: true }), "import", need)).toBeUndefined();
    expect(driveWhy(drive({ refused: "format", format: "exFAT" }), "move", need)).toBe(
      "Can’t hold a vault (exFAT). It can hold an export.",
    );
    expect(driveWhy(drive({ refused: "format" }), "import", need)).toBe(
      "Can’t hold a vault. It can hold an export.",
    );
    expect(driveWhy(drive({ refused: "format", format: "exFAT" }), "export", need)).toBeUndefined();
    expect(driveWhy(drive({ refused: "network" }), "move", need)).toBe(
      "Network drives can’t hold a vault",
    );
    expect(driveWhy(drive({ refused: "network" }), "export", need)).toBeUndefined();
    for (const purpose of ["move", "export", "import"] as const)
      expect(driveWhy(drive({ refused: "read-only" }), purpose, need)).toBe(
        "Read only: nothing can be saved on it",
      );
    expect(driveWhy(drive({ free: need - 1 }), "export", need)).toBe("Not enough room");
    expect(driveWhy(drive({ free: need - 1 }), "export", null)).toBeUndefined();
  });

  it("names what was left out, went unchecked or was kept, with what main counted past its list", () => {
    const why: Record<VaultLeft["items"][number]["why"], string> = {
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
    const items = Object.keys(why).map((key) => ({
      path: `spark/${key}`,
      why: key as keyof typeof why,
    }));
    expect(leftOutOf({ total: 0, items: [] })).toBeNull();
    expect(leftOutOf({ total: items.length + 3, items })).toEqual({
      lead: `Left out: ${items.length + 3} files.`,
      lines: [...items.map((item) => `${item.path} ${why[item.why]}.`), "and 3 more"],
    });
    const things: Record<VaultUnchecked["items"][number]["what"], string> = {
      board: "a board",
      "deleted-board": "a deleted board",
      "board-list": "a list of your boards",
      picture: "a picture",
      spark: "a spark",
      "spark-agents": "a list of agents",
      conversation: "a conversation",
      "flow-run": "a flow run",
      "plugin-data": "what it saved",
    };
    const one = Object.keys(things).map((what) => ({
      what: what as keyof typeof things,
      count: 1,
    }));
    expect(uncheckedOf({ total: one.length, items: one })?.lines).toEqual(Object.values(things));
    expect(
      uncheckedOf({ total: 1, items: [{ what: "board", name: "Roadmap", count: 1 }] }),
    ).toEqual({
      lead: "Carried as it is, because VibeField couldn’t check it: 1 item.",
      lines: ["Roadmap · a board"],
    });
    expect(uncheckedOf({ total: 5, items: [{ what: "picture", count: 3 }] })).toEqual({
      lead: "Carried as they are, because VibeField couldn’t check them: 5 items.",
      lines: ["3 pictures", "and 2 more"],
    });
    expect(keptOf({ total: 1, items: ["settings.json"] })).toEqual({
      lead: "Already on this Mac, so kept as it was: 1 file.",
      lines: ["settings.json"],
    });
  });

  it("counts an export in its owner's words, one and many, and leaves out what main couldn't count", () => {
    const counts = {
      boards: 1,
      pictures: 0,
      sparks: 2,
      sparkConversations: 1,
      sessions: null,
      apps: 1,
      versions: 1,
      appData: 1,
      plugins: 1,
      settings: false,
      profiles: 0,
      skills: 0,
      sparkFolders: 0,
    };
    expect(holdsOf(counts)).toEqual([
      { name: "Boards", value: "1" },
      { name: "Sparks", value: "2, with 1 conversation" },
      { name: "Apps and pages", value: "1, with 1 version" },
      { name: "App and plugin data", value: "1 app, 1 plugin" },
    ]);
    expect(importedLine(counts)).toBe("1 board, 2 sparks, 1 app or page.");
  });

  it("places a running operation at its sheet's step", () => {
    const at = (
      phase: "pausing" | "checking" | "writing" | "restarting",
      step?: VaultStep,
    ): Extract<VaultResult, { state: "running" }> => ({
      state: "running",
      action: "move",
      phase,
      cancellable: false,
      ...(step === undefined ? {} : { step }),
    });
    expect(stepIndex("move", at("pausing"))).toBe(0);
    expect(stepIndex("move", at("writing", "copying"))).toBe(1);
    expect(stepIndex("move", at("writing", "checking"))).toBe(2);
    expect(stepIndex("move", at("writing", "switching"))).toBe(3);
    expect(stepIndex("move", at("restarting"))).toBe(4);
    expect(stepIndex("export", at("restarting"))).toBe(3);
    expect(stepIndex("import", at("writing", "reading"))).toBe(0);
    expect(stepIndex("import", at("writing", "switching"))).toBe(3);
  });
});
