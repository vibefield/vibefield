// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type ExportFace, ExportSheetView } from "../src/panels/vault-sheets/ExportSheetView";
import { type MoveFace, MoveSheetView } from "../src/panels/vault-sheets/MoveSheetView";
import type { SheetDrive } from "../src/panels/vault-sheets/VaultSheetFrame";
import { copyingWords, partOf } from "../src/panels/vault-sheets/vault-sheet-words";

// The vault's sheets' views (track VS, 2026-12-19; DESIGN.md §8 "The vault's sheets"): every step of the two
// sheets as DESIGN.md §8 says it, from faces alone.

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const render = async (element: ReactElement): Promise<HTMLElement> => {
  await act(async () => root.render(element));
  const sheet = document.querySelector<HTMLElement>(".vf-vault-sheet__card");
  if (sheet === null) throw new Error("no sheet");
  return sheet;
};
const button = (sheet: HTMLElement, label: string): HTMLButtonElement => {
  const found = [...sheet.querySelectorAll("button")].find((entry) => entry.textContent === label);
  if (found === undefined) throw new Error(`no ${label}`);
  return found;
};
const labels = (sheet: HTMLElement): string[] =>
  [...sheet.querySelectorAll("button")].map((entry) => entry.textContent ?? "");
const press = async (element: HTMLElement): Promise<void> => {
  await act(async () => element.click());
};
const key = async (name: string): Promise<KeyboardEvent> => {
  const event = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true });
  await act(async () => {
    document.body.dispatchEvent(event);
  });
  return event;
};

const DRIVES: readonly SheetDrive[] = [
  {
    ref: "d0001",
    name: "Macintosh HD",
    line: "This Mac · your vault is here now",
    room: "212.0 GB free",
    why: "Same drive: moving here doesn't free any space",
  },
  { ref: "d0002", name: "Studio SSD", line: "External · APFS", room: "412.0 GB free" },
  {
    ref: "d0003",
    name: "Archive Disk",
    line: "External · exFAT",
    room: "1200.0 GB free",
    why: "Can't hold a vault (exFAT). It can hold an export.",
  },
  {
    ref: "d0004",
    name: "Studio NAS",
    line: "Network drive",
    room: "—",
    why: "Network drives can't hold a vault",
  },
];

describe("Move your vault", () => {
  const choose = (over: Partial<Extract<MoveFace, { step: "choose" }>> = {}): MoveFace => ({
    step: "choose",
    drives: DRIVES,
    picked: null,
    said: null,
    onPick: vi.fn(),
    onContinue: vi.fn(),
    onCancel: vi.fn(),
    ...over,
  });

  it("Choose lists main's drives, says why a drive can't hold the vault, and picks only one that can", async () => {
    const face = choose();
    const sheet = await render(createElement(MoveSheetView, { face }));
    expect(sheet.querySelector("h2")?.textContent).toBe("Move your vault");
    expect(sheet.textContent).toContain(
      "Pick a drive with room for all of it. VibeField copies, checks every file, then switches.",
    );
    expect(sheet.querySelector('[aria-current="step"]')?.textContent).toBe("Choose");
    for (const why of [
      "Same drive: moving here doesn't free any space",
      "Can't hold a vault (exFAT). It can hold an export.",
      "Network drives can't hold a vault",
    ])
      expect(sheet.textContent).toContain(why);
    expect(button(sheet, "Continue").disabled).toBe(true);
    // a refused drive is never picked; one that can is
    const rows = [...sheet.querySelectorAll<HTMLButtonElement>(".vf-vault-sheet__drive")];
    await press(rows[0]!);
    await press(rows[3]!);
    expect(face.step === "choose" && face.onPick).not.toHaveBeenCalled();
    await press(rows[1]!);
    expect(face.step === "choose" && face.onPick).toHaveBeenCalledWith("d0002");
    // no folder picker offered, no link
    expect(labels(sheet)).not.toContain("Choose a folder…");
  });

  it("Choose marks the picked drive, offers main's folder picker where main has one, and Esc cancels", async () => {
    const onChooseFolder = vi.fn();
    const face = choose({ picked: "d0002", onChooseFolder });
    const sheet = await render(createElement(MoveSheetView, { face }));
    const picked = sheet.querySelector('[data-picked="true"]');
    expect(picked?.textContent).toContain("Studio SSD");
    expect(picked?.getAttribute("aria-pressed")).toBe("true");
    expect(button(sheet, "Continue").disabled).toBe(false);
    await press(button(sheet, "Choose a folder…"));
    expect(onChooseFolder).toHaveBeenCalledOnce();
    await key("Escape");
    expect(face.step === "choose" && face.onCancel).toHaveBeenCalledOnce();
  });

  it("Review says what moves where, the pause up front, and a time only where main gave one", async () => {
    const face: MoveFace = {
      step: "review",
      from: "Macintosh HD",
      to: "Studio SSD",
      folder: null,
      bytes: 78_100_000_000,
      freeAfter: 334_000_000_000,
      seconds: 14 * 60,
      starting: false,
      said: null,
      onBack: vi.fn(),
      onStart: vi.fn(),
    };
    let sheet = await render(createElement(MoveSheetView, { face }));
    expect(sheet.querySelector("h2")?.textContent).toBe("Move 78.1 GB to Studio SSD?");
    expect(sheet.textContent).toContain("Review before anything is copied.");
    const pairs = [...sheet.querySelectorAll("dt")].map(
      (dt) => `${dt.textContent}=${dt.nextElementSibling?.textContent}`,
    );
    expect(pairs).toEqual([
      "From=Macintosh HD",
      "To=Studio SSD · VibeField Vault",
      "To copy=78.1 GB",
      "Studio SSD after=334.0 GB free",
      "About=14 minutes",
    ]);
    expect(sheet.textContent).toContain(
      "While it moves, your boards, sparks, apps, shared links and History pause. Your open board is saved before anything stops. Finish agent runs and close terminals first. Your old copy stays on Macintosh HD until you remove it.",
    );
    // a move copies the vault's folder whole: the sheet never says the cache stays behind
    expect(sheet.textContent).not.toContain("cache");
    await press(button(sheet, "Pause and move"));
    expect(face.onStart).toHaveBeenCalledOnce();
    // no time measured; a folder chosen with main's picker is named in To
    sheet = await render(
      createElement(MoveSheetView, { face: { ...face, seconds: null, folder: "Vaults" } }),
    );
    expect(sheet.textContent).not.toContain("About");
    expect(sheet.textContent).toContain("Studio SSD · Vaults · VibeField Vault");
    // Review is the move's one consent: a size not measured, and a drive main didn't list, are said
    sheet = await render(
      createElement(MoveSheetView, {
        face: { ...face, from: null, bytes: null, freeAfter: null, seconds: null },
      }),
    );
    expect(sheet.querySelector("h2")?.textContent).toBe("Move your vault to Studio SSD?");
    const said = [...sheet.querySelectorAll("dt")].map(
      (dt) => `${dt.textContent}=${dt.nextElementSibling?.textContent}`,
    );
    expect(said).toEqual([
      "From=The drive it's on now",
      "To=Studio SSD · VibeField Vault",
      "To copy=Not measured",
    ]);
    expect(sheet.textContent).toContain("Your old copy stays where it is until you remove it.");
  });

  it("Moving shows the bytes, the time left only from main, and Cancel until it switches", async () => {
    const onCancel = vi.fn();
    const face: Extract<MoveFace, { step: "moving" }> = {
      step: "moving",
      from: "Macintosh HD",
      to: "Studio SSD",
      phase: 1,
      lead: "Copying",
      done: 38_300_000_000,
      total: 78_100_000_000,
      secondsLeft: 7 * 60,
      cancelling: false,
      onCancel,
    };
    let sheet = await render(createElement(MoveSheetView, { face }));
    expect(sheet.querySelector("h2")?.textContent).toBe("Moving your vault…");
    expect(sheet.textContent).toContain("Keep both drives connected.");
    expect(sheet.textContent).toContain("Copying 38.3 of 78.1 GB · about 7 minutes left");
    expect(sheet.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")).toBe("49");
    const phases = [...sheet.querySelectorAll(".vf-vault-sheet__phases li")].map(
      (li) => `${li.getAttribute("data-phase")}:${li.textContent}`,
    );
    expect(phases).toEqual([
      "done:Saving your board and pausing VibeField",
      "now:Copying",
      "todo:Checking every file",
      "todo:Switching to Studio SSD",
      "todo:Starting again",
    ]);
    expect(sheet.textContent).toContain(
      "You can cancel until it switches; nothing changes on Macintosh HD.",
    );
    // a copy running is never closed by Esc
    await key("Escape");
    expect(onCancel).not.toHaveBeenCalled();
    await press(button(sheet, "Cancel"));
    expect(onCancel).toHaveBeenCalledOnce();
    // past the switch, and with no time from main
    sheet = await render(
      createElement(MoveSheetView, {
        face: { ...face, phase: 3, secondsLeft: null, onCancel: undefined },
      }),
    );
    expect(sheet.textContent).toContain("Copying 38.3 of 78.1 GB");
    expect(sheet.textContent).not.toContain("left");
    expect(sheet.textContent).not.toContain("You can cancel");
    expect(labels(sheet)).not.toContain("Cancel");
  });

  it("Done names the old copy, and offers Remove old copy… and Keep for now", async () => {
    const face: Extract<MoveFace, { step: "done" }> = {
      step: "done",
      to: "Studio SSD",
      oldCopy: { drive: "Macintosh HD", bytes: 78_100_000_000 },
      notes: [],
      removing: false,
      said: null,
      restart: null,
      onKeep: vi.fn(),
      onRemove: vi.fn(),
    };
    const sheet = await render(createElement(MoveSheetView, { face }));
    expect(sheet.querySelector("h2")?.textContent).toBe("Your vault is on Studio SSD");
    expect(sheet.textContent).toContain("Every file was checked, and VibeField is using it now.");
    expect(sheet.textContent).toContain(
      "The old copy is still on Macintosh HD: 78.1 GB. Remove it to get that space back. If you keep it, Storage offers to remove it under Free up space until you do.",
    );
    expect(labels(sheet)).toEqual(["Keep for now", "Remove old copy…"]);
    expect(sheet.querySelector('[aria-current="step"]')?.textContent).toBe("Done");
    await press(button(sheet, "Remove old copy…"));
    expect(face.onRemove).toHaveBeenCalledOnce();
    await press(button(sheet, "Keep for now"));
    expect(face.onKeep).toHaveBeenCalledOnce();
  });

  it("Done whose services didn't start again says what was done, says so in the attention ink, and offers Try again", async () => {
    const retry = vi.fn();
    const face: Extract<MoveFace, { step: "done" }> = {
      step: "done",
      to: "Studio SSD",
      oldCopy: { drive: "Macintosh HD", bytes: 78_100_000_000 },
      notes: [],
      removing: false,
      said: null,
      restart: { retrying: false, onRetry: retry },
      onKeep: vi.fn(),
      onRemove: vi.fn(),
    };
    let sheet = await render(createElement(MoveSheetView, { face }));
    expect(sheet.querySelector("h2")?.textContent).toBe("Your vault is on Studio SSD");
    expect(sheet.querySelector(".vf-vault-sheet__line")?.textContent).toBe(
      "Every file was checked.",
    );
    expect(sheet.textContent).not.toContain("using it now");
    expect(sheet.querySelector('[role="alert"]')?.textContent).toBe(
      "VibeField's services didn't start again. Check the drive, then try again.",
    );
    // the old copy's note and acts stay as they are
    expect(sheet.textContent).toContain("The old copy is still on Macintosh HD: 78.1 GB.");
    expect(labels(sheet)).toEqual(["Try again", "Keep for now", "Remove old copy…"]);
    await press(button(sheet, "Try again"));
    expect(retry).toHaveBeenCalledOnce();
    // while main starts them, the act is off; with no way to ask, the words stand alone
    sheet = await render(
      createElement(MoveSheetView, {
        face: { ...face, restart: { retrying: true, onRetry: retry } },
      }),
    );
    expect(button(sheet, "Try again").disabled).toBe(true);
    sheet = await render(
      createElement(MoveSheetView, { face: { ...face, restart: { retrying: false } } }),
    );
    expect(labels(sheet)).toEqual(["Keep for now", "Remove old copy…"]);
    expect(sheet.querySelector('[role="alert"]')?.textContent).toContain(
      "VibeField's services didn't start again.",
    );
  });

  it("a stop says why in one line and what is still true, and Done closes it", async () => {
    const face: MoveFace = {
      step: "stopped",
      at: 2,
      reason: "Finish agent runs and close terminals, then try again.",
      still: "Your vault is still on Macintosh HD.",
      restart: null,
      onDone: vi.fn(),
    };
    const sheet = await render(createElement(MoveSheetView, { face }));
    expect(sheet.querySelector('[role="alert"]')?.textContent).toBe(
      "Finish agent runs and close terminals, then try again.",
    );
    expect(sheet.textContent).toContain("Your vault is still on Macintosh HD.");
    expect(sheet.querySelector('[aria-current="step"]')?.textContent).toBe("Moving");
    expect(labels(sheet)).toEqual(["Done"]);
    await press(button(sheet, "Done"));
    expect(face.onDone).toHaveBeenCalledOnce();
  });

  it("a stop where the services didn't start again says what it stopped on, then Done's one sentence, with Try again", async () => {
    const retry = vi.fn();
    const face: MoveFace = {
      step: "stopped",
      at: 2,
      reason: "Couldn't verify completion. Keep both locations intact until you check the vault.",
      still: null,
      restart: { retrying: false, onRetry: retry },
      onDone: vi.fn(),
    };
    const sheet = await render(createElement(MoveSheetView, { face }));
    expect([...sheet.querySelectorAll('[role="alert"]')].map((line) => line.textContent)).toEqual([
      "Couldn't verify completion. Keep both locations intact until you check the vault.",
      "VibeField's services didn't start again. Check the drive, then try again.",
    ]);
    expect(labels(sheet)).toEqual(["Try again", "Done"]);
    await press(button(sheet, "Try again"));
    expect(retry).toHaveBeenCalledOnce();
    // an operation that was stopped changed nothing: only the services are said, then what is still true
    const stopped = await render(
      createElement(ExportSheetView, {
        face: {
          ...face,
          reason: null,
          still: "Your vault hasn't changed.",
          restart: { retrying: true },
        },
      }),
    );
    expect([...stopped.querySelectorAll('[role="alert"]')].map((line) => line.textContent)).toEqual(
      ["VibeField's services didn't start again. Check the drive, then try again."],
    );
    expect(stopped.textContent).toContain("Your vault hasn't changed.");
    expect(labels(stopped)).toEqual(["Done"]);
  });
});

describe("Export your data", () => {
  const exportFace = (over: Partial<Extract<ExportFace, { step: "export" }>> = {}): ExportFace => ({
    step: "export",
    bytes: 80_200_000_000,
    drives: DRIVES.slice(1, 3).map((drive) => ({ ...drive, why: undefined })),
    picked: "d0003",
    seconds: 12 * 60,
    starting: false,
    said: null,
    onPick: vi.fn(),
    onCancel: vi.fn(),
    onExport: vi.fn(),
    ...over,
  });

  it("says what is in it, that it isn't locked, and the pause with its length before anything is pressed", async () => {
    const face = exportFace();
    const sheet = await render(createElement(ExportSheetView, { face }));
    expect(sheet.querySelector("h2")?.textContent).toBe("Export your data");
    expect(sheet.textContent).toContain(
      "A copy of your vault's folder, to open in VibeField on another computer.",
    );
    expect(sheet.textContent).toContain(
      "In it: your boards, sparks, History, apps and pages, what your apps save, and your setup. About 80.2 GB.",
    );
    expect(sheet.textContent).toContain(
      "Not in it: the cache, sign-ins and saved keys, the agents' own folders, and the plugins you installed. On the other computer you sign in and install them again.",
    );
    expect(sheet.textContent).toContain(
      "It's an ordinary folder, not locked: anyone who has it can open it. Keep it somewhere you trust.",
    );
    expect(sheet.textContent).toContain(
      "VibeField pauses while it's copied and checked: about 12 minutes. Your open board is saved first.",
    );
    expect(sheet.querySelector(".vf-vault-sheet__save-field")?.textContent).toContain(
      "Archive Disk · 1200.0 GB free",
    );
    expect(labels(sheet).slice(-2)).toEqual(["Cancel", "Export"]);
  });

  it("opens main's drives under Save it on and picks one; with no time measured the pause has no length", async () => {
    const face = exportFace({ seconds: null });
    const sheet = await render(createElement(ExportSheetView, { face }));
    expect(sheet.textContent).toContain(
      "VibeField pauses while it's copied and checked. Your open board is saved first.",
    );
    expect(sheet.textContent).not.toContain("minutes");
    const field = sheet.querySelector<HTMLButtonElement>(".vf-vault-sheet__save-field")!;
    expect(field.getAttribute("aria-expanded")).toBe("false");
    await press(field);
    expect(field.getAttribute("aria-expanded")).toBe("true");
    const rows = [...sheet.querySelectorAll<HTMLButtonElement>(".vf-vault-sheet__drive")];
    expect(
      rows.map((row) => row.querySelector(".vf-vault-sheet__drive-name")?.textContent),
    ).toEqual(["Studio SSD", "Archive Disk"]);
    await press(rows[0]!);
    expect(face.step === "export" && face.onPick).toHaveBeenCalledWith("d0002");
    expect(field.getAttribute("aria-expanded")).toBe("false");
  });

  it("Exporting says VibeField is paused and which drive to keep connected", async () => {
    const face: ExportFace = {
      step: "exporting",
      drive: "Archive Disk",
      phase: 1,
      lead: "Copying",
      done: 52_900_000_000,
      total: 80_200_000_000,
      secondsLeft: 7 * 60,
      cancelling: false,
      onCancel: vi.fn(),
    };
    const sheet = await render(createElement(ExportSheetView, { face }));
    expect(sheet.querySelector("h2")?.textContent).toBe("Exporting…");
    expect(sheet.textContent).toContain(
      "VibeField is paused until it's copied and checked. Keep Archive Disk connected.",
    );
    expect(sheet.textContent).toContain("Copying 52.9 of 80.2 GB · about 7 minutes left");
    expect(
      [...sheet.querySelectorAll(".vf-vault-sheet__phases li")].map((li) => li.textContent),
    ).toEqual([
      "Saving your board and pausing VibeField",
      "Copying your vault's folder",
      "Checking every file",
      "Starting VibeField again",
    ]);
    expect(labels(sheet)).toEqual(["Cancel"]);
  });

  it("Done shows the folder, where it can be brought in, and names what was left out", async () => {
    const face: Extract<ExportFace, { step: "done" }> = {
      step: "done",
      folder: "VibeField Vault, 17 Dec",
      drive: "Archive Disk",
      bytes: 80_200_000_000,
      notes: [
        {
          lead: "Left out: 2 files.",
          lines: [
            "run.log in the spark folder “scraper” kept changing while it was copied.",
            "cache.db in the spark folder “scraper” couldn't be read.",
          ],
        },
      ],
      restart: null,
      onShow: vi.fn(),
      onDone: vi.fn(),
    };
    const sheet = await render(createElement(ExportSheetView, { face }));
    expect(sheet.querySelector("h2")?.textContent).toBe("Exported");
    expect(sheet.textContent).toContain("Every file was checked. VibeField is running again.");
    expect(sheet.querySelector(".vf-vault-sheet__folder")?.textContent).toContain(
      "VibeField Vault, 17 DecArchive Disk · 80.2 GB",
    );
    // an import is offered by setup alone: where VibeField first starts on the other computer
    expect(sheet.querySelector(".vf-vault-sheet__note b")?.textContent).toBe(
      "On the other computer,",
    );
    expect(sheet.textContent).toContain(
      "On the other computer, pick this folder with Import an existing vault, which VibeField offers only when it first starts there.",
    );
    expect(sheet.textContent).not.toContain("open VibeField, choose");
    expect(sheet.textContent).toContain(
      "Left out: 2 files. run.log in the spark folder “scraper” kept changing while it was copied.",
    );
    expect(sheet.textContent).not.toContain("cache.db");
    await press(button(sheet, "Show"));
    expect(sheet.textContent).toContain("cache.db in the spark folder “scraper” couldn't be read.");
    await press(button(sheet, "Show in Finder"));
    expect(face.step === "done" && face.onShow).toHaveBeenCalledOnce();
    await key("Escape");
    expect(face.onDone).toHaveBeenCalledOnce();
  });

  it("Done whose services didn't start again says what was done, says so in the attention ink, and offers Try again", async () => {
    const retry = vi.fn();
    const face: Extract<ExportFace, { step: "done" }> = {
      step: "done",
      folder: "VibeField Vault, 17 Dec",
      drive: "Archive Disk",
      bytes: 80_200_000_000,
      notes: [],
      restart: { retrying: false, onRetry: retry },
      onShow: vi.fn(),
      onDone: vi.fn(),
    };
    let sheet = await render(createElement(ExportSheetView, { face }));
    expect(sheet.querySelector("h2")?.textContent).toBe("Exported");
    expect(sheet.querySelector(".vf-vault-sheet__line")?.textContent).toBe(
      "Every file was checked.",
    );
    expect(sheet.textContent).not.toContain("running again");
    expect(sheet.querySelector('[role="alert"]')?.textContent).toBe(
      "VibeField's services didn't start again. Check the drive, then try again.",
    );
    expect(sheet.querySelector(".vf-vault-sheet__folder")?.textContent).toContain(
      "VibeField Vault, 17 Dec",
    );
    expect(labels(sheet)).toEqual(["Show in Finder", "Try again", "Done"]);
    await press(button(sheet, "Try again"));
    expect(retry).toHaveBeenCalledOnce();
    sheet = await render(
      createElement(ExportSheetView, {
        face: { ...face, restart: { retrying: true, onRetry: retry } },
      }),
    );
    expect(button(sheet, "Try again").disabled).toBe(true);
  });
});

describe("the sheet's frame", () => {
  it("the copy bar grows on the island curve, the named easing for a size that travels, and at once under reduced motion", () => {
    const css = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "../src/panels/vault-sheets/vault-sheets.css"),
      "utf8",
    );
    const rules = [...css.matchAll(/\.vf-vault-sheet__bar > i \{([^}]*)\}/gu)].map(
      (match) => match[1] ?? "",
    );
    expect(rules).toHaveLength(2);
    expect(rules[0]).toMatch(/transition: inline-size 240ms var\(--vf-ease-island\);/u);
    expect(rules[1]).toMatch(/transition: none;/u);
  });

  it("keeps Esc and Tab from the window's own listeners while it stands, and gives them back after", async () => {
    const heard = vi.fn();
    window.addEventListener("keydown", heard);
    try {
      const onCancel = vi.fn();
      await render(
        createElement(MoveSheetView, {
          face: {
            step: "choose",
            drives: DRIVES,
            picked: null,
            said: null,
            onPick: vi.fn(),
            onContinue: vi.fn(),
            onCancel,
          },
        }),
      );
      await key("Escape");
      await key("Tab");
      expect(heard).not.toHaveBeenCalled();
      expect(onCancel).toHaveBeenCalledOnce();
      await act(async () => root.render(createElement("div")));
      await key("Escape");
      expect(heard).toHaveBeenCalledOnce();
    } finally {
      window.removeEventListener("keydown", heard);
    }
  });

  it("a still plate drawn in its own container keeps no keys", async () => {
    const plate = document.createElement("div");
    document.body.appendChild(plate);
    const heard = vi.fn();
    window.addEventListener("keydown", heard);
    try {
      await render(
        createElement(MoveSheetView, {
          face: {
            step: "stopped",
            at: 1,
            reason:
              "Storage changed or the estimate expired. Start again to review a new estimate.",
            still: null,
            restart: null,
            onDone: vi.fn(),
          },
          container: plate,
          modal: false,
        }),
      );
      expect(plate.querySelector(".vf-vault-sheet")?.getAttribute("data-contained")).toBe("true");
      expect(plate.querySelector('[role="dialog"]')?.getAttribute("aria-modal")).toBeNull();
      await key("Escape");
      expect(heard).toHaveBeenCalledOnce();
    } finally {
      window.removeEventListener("keydown", heard);
      plate.remove();
    }
  });
});

describe("the sheets' words", () => {
  it("a part of a whole drops the unit they share, and says the time left only when given", () => {
    expect(partOf(38_300_000_000, 78_100_000_000)).toBe("38.3 of 78.1 GB");
    expect(partOf(999_000_000, 1_200_000_000)).toBe("999 MB of 1.2 GB");
    expect(copyingWords(1_000_000_000, 2_000_000_000, null, "Copying")).toBe(
      "Copying 1.0 of 2.0 GB",
    );
    expect(copyingWords(1_000_000_000, 2_000_000_000, 30, "Copying")).toBe(
      "Copying 1.0 of 2.0 GB · about 1 minute left",
    );
    expect(copyingWords(1_000_000_000, 2_000_000_000, 61, "Checking")).toBe(
      "Checking 1.0 of 2.0 GB · about 2 minutes left",
    );
  });
});
