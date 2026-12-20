import { describe, expect, it } from "vitest";
import {
  VaultAction,
  VaultCause,
  VaultDrive,
  VaultFailReason,
  VaultImportRefusal,
  VaultRequest,
  VaultResult,
} from "../src/shell";

// The vault's door (2026-12-19): what a window may ask of main about a person's vault, and what it is told.

const counts = {
  boards: 23,
  pictures: 410,
  sparks: 6,
  sparkConversations: 148,
  sessions: 1240,
  apps: 37,
  versions: 61,
  appData: 12,
  plugins: 4,
  settings: true,
  profiles: 3,
  skills: 9,
  sparkFolders: 6,
};
const nothing = { total: 0, items: [] };

describe("the vault's door", () => {
  it("names an operation and a choice by a ref, and takes no path", () => {
    for (const request of [
      { action: "status" },
      { action: "dismiss" },
      { action: "cancel" },
      { action: "drives" },
      { action: "choose-folder" },
      { action: "choose-import" },
      { action: "old-copies" },
      { action: "reveal" },
      { action: "place" },
      { action: "move", drive: "d0k3x9" },
      { action: "export", drive: "d0k3x9" },
      { action: "import", source: "s77ab2", drive: "d0k3x9" },
      { action: "remove-old-copy", copy: "c41zz0" },
    ])
      expect(VaultRequest.parse(request)).toEqual(request);
    for (const request of [
      { action: "move" },
      { action: "export" },
      { action: "export", drive: "/Volumes/Studio SSD" },
      { action: "export", drive: "d0k3x9", path: "/Volumes/Studio SSD" },
      { action: "import", source: "d0k3x9", drive: "d0k3x9" },
      { action: "import", source: "s77ab2" },
      { action: "remove-old-copy" },
      { action: "remove-old-copy", copy: "9d2f1c4e-0000-4000-8000-000000000000" },
      { action: "status", profile: "/Users/a" },
      { action: "retire" },
      { action: "backup" },
      { action: "restore" },
    ])
      expect(VaultRequest.safeParse(request).success).toBe(false);
  });

  it("says a drive by its name and its room, and why it cannot hold a vault", () => {
    const drive = {
      ref: "d0k3x9",
      name: "Archive Disk",
      internal: false,
      free: 1_200_000_000_000,
      total: 2_000_000_000_000,
      vault: false,
      format: "exFAT",
      refused: "format",
    };
    expect(VaultDrive.parse(drive)).toEqual(drive);
    expect(VaultDrive.safeParse({ ...drive, path: "/Volumes/Archive Disk" }).success).toBe(false);
    expect(VaultDrive.safeParse({ ...drive, refused: "full" }).success).toBe(false);
    expect(VaultDrive.safeParse({ ...drive, free: -1 }).success).toBe(false);
    const answer = VaultResult.parse({ state: "drives", drives: [drive] });
    expect(answer.state === "drives" && answer.drives[0]?.name).toBe("Archive Disk");
  });

  it("tells a running operation by its step, its bytes and whether it can still be stopped", () => {
    const running = {
      state: "running",
      action: "move",
      phase: "writing",
      step: "copying",
      done: 38_300_000_000,
      total: 78_100_000_000,
      secondsLeft: 420,
      cancellable: true,
    };
    expect(VaultResult.parse(running)).toEqual(running);
    expect(
      VaultResult.parse({
        state: "running",
        action: "export",
        phase: "pausing",
        cancellable: true,
      }),
    ).toMatchObject({ phase: "pausing" });
    expect(VaultResult.safeParse({ ...running, cancellable: undefined }).success).toBe(false);
    expect(VaultResult.safeParse({ ...running, step: "uploading" }).success).toBe(false);
    expect(VaultResult.safeParse({ ...running, destination: "/Volumes/X" }).success).toBe(false);
  });

  it("keeps what each operation made in its result", () => {
    const oldCopy = {
      ref: "c41zz0",
      drive: "Macintosh HD",
      bytes: 78_100_000_000,
      connected: true,
    };
    const results = [
      {
        state: "finished",
        action: "move",
        restarted: true,
        moved: {
          from: "Macintosh HD",
          to: "Studio SSD",
          bytes: 78_100_000_000,
          oldCopy,
          unchecked: { total: 1, items: [{ what: "board", name: "Plans", count: 1 }] },
        },
      },
      {
        state: "finished",
        action: "export",
        restarted: true,
        exported: {
          name: "VibeField Vault, 17 Dec",
          drive: "Archive Disk",
          bytes: 84_000_000_000,
          left: { total: 1, items: [{ path: "sparks/scraper/run.log", why: "changed" }] },
          unchecked: nothing,
        },
      },
      {
        state: "finished",
        action: "import",
        restarted: true,
        imported: {
          drive: null,
          bytes: 84_000_000_000,
          counts: { ...counts, sessions: null },
          kept: { total: 1, items: ["native/config.toml"] },
          left: nothing,
          unchecked: nothing,
        },
      },
      {
        state: "finished",
        action: "remove-old-copy",
        restarted: true,
        removed: { drive: "Macintosh HD", bytes: 78_100_000_000 },
      },
      { state: "old-copies", copies: [{ ...oldCopy, connected: false }] },
      {
        state: "chosen",
        summary: {
          source: "s77ab2",
          name: "VibeField Vault, 17 Dec",
          drive: "Archive Disk",
          bytes: 84_000_000_000,
          folderBytes: 83_100_000_000,
          createdAt: 1_797_500_000_000,
          counts,
        },
      },
      { state: "refused", reason: "not-an-export" },
      { state: "refused", reason: "history-set-up" },
      { state: "cancelled" },
      { state: "cancelled", action: "move" },
      { state: "failed", action: "export", reason: "operation", cause: "writing", file: "a.log" },
      { state: "failed", action: "import", reason: "verification", cause: "not-empty" },
    ];
    for (const result of results) expect(VaultResult.parse(result)).toEqual(result);
    expect(
      VaultResult.safeParse({ state: "failed", reason: "operation", cause: "a path" }).success,
    ).toBe(false);
    // services that didn't start again keep beside them what the operation itself had failed on
    const down = {
      state: "failed",
      action: "move",
      reason: "restart",
      first: "operation",
      cause: "writing",
      file: "a.log",
    };
    expect(VaultResult.parse(down)).toEqual(down);
    expect(VaultResult.safeParse({ ...down, first: "restart" }).success).toBe(false);
    // a refusal while another act holds the pair began nothing, so it is never what an operation stopped on
    expect(VaultResult.safeParse({ ...down, first: "busy" }).success).toBe(false);
    expect(VaultResult.parse({ state: "failed", action: "move", reason: "busy" })).toEqual({
      state: "failed",
      action: "move",
      reason: "busy",
    });
    // an import names the setup files it could not place beside what it counted, and says nothing of them when it
    // placed every one; one that gave no answer names what the settling could not place all the same
    const imported = {
      drive: "Studio SSD",
      bytes: 84_000_000_000,
      counts,
      kept: nothing,
      left: nothing,
      unchecked: nothing,
    };
    const placed = (unplaced: unknown, answer: object = { imported }) =>
      VaultResult.safeParse({
        state: "finished",
        action: "import",
        restarted: true,
        ...answer,
        unplaced,
      });
    const vela = { total: 2, items: ["sparks/vela", "skills/default/tidy"] };
    expect(placed(vela).success).toBe(true);
    expect(placed(vela, {}).success).toBe(true);
    expect(placed(nothing).success).toBe(false);
    expect(placed({ total: 1, items: [] }).success).toBe(false);
    expect(
      VaultResult.safeParse({
        state: "finished",
        action: "import",
        restarted: true,
        imported: { ...imported, unplaced: vela },
      }).success,
    ).toBe(false);
    expect(
      VaultResult.safeParse({
        state: "finished",
        action: "export",
        restarted: true,
        exported: { path: "/Volumes/Archive Disk/VibeField Vault, 17 Dec" },
      }).success,
    ).toBe(false);
  });

  it("has these words and no others", () => {
    expect(VaultAction.options).toEqual(["place", "move", "export", "import", "remove-old-copy"]);
    expect(VaultFailReason.options).toEqual([
      "sessions",
      "confirmation",
      "space",
      "destination",
      "verification",
      "pause",
      "restart",
      "operation",
      "busy",
    ]);
    expect(VaultImportRefusal.options).toEqual([
      "not-an-export",
      "unreadable",
      "newer",
      "other-system",
      "not-empty",
      "history-set-up",
    ]);
    expect(VaultCause.options).toEqual([
      "clearing",
      "folders",
      "linked",
      "foreign",
      "unreadable",
      "writing",
      "history",
      "records",
      "publications",
      "taken",
      "name",
      "drive",
      "not-an-export",
      "newer",
      "other-system",
      "not-empty",
      "history-set-up",
      "away",
      "changed",
    ]);
  });
});
