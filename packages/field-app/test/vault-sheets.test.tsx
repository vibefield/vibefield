// @vitest-environment happy-dom

import { VaultRequest, type VaultResult } from "@vibefield/contracts";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import {
  FIXTURE_CHOSEN,
  FIXTURE_DRIVES,
  FIXTURE_EXPORTED,
  FIXTURE_EXPORTING,
  FIXTURE_IMPORT_DRIVES,
  FIXTURE_IMPORTED,
  FIXTURE_IMPORTING,
  FIXTURE_MOVED,
  FIXTURE_MOVING,
} from "../src/design-system/vault-sheets-fixtures";
import {
  closeVaultSheet,
  openImportSheet,
  useVaultSheetProps,
  type VaultDoor,
  type VaultSheetProps,
  VaultSheets,
} from "../src/panels/vault-sheets/VaultSheets";

// The vault's sheets' controllers (track VS, 2026-12-19; DESIGN.md §8 "The vault's sheets"): over a door that answers
// as main does, a sheet opens from Settings → Storage's props, runs its operation by main's refs, polls main while it
// runs, shows how it ended and tells main it was shown; a window made again opens the same sheet at the same step.

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => closeVaultSheet());
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
});

/** A door that answers from a script: `status` from a queue that holds its last answer, the rest by action. */
function scripted(answers: Partial<Record<VaultRequest["action"], VaultResult | VaultResult[]>>) {
  const asked: VaultRequest[] = [];
  const queues = new Map(
    Object.entries(answers).map(([action, answer]) => [
      action,
      Array.isArray(answer) ? [...answer] : [answer],
    ]),
  );
  const door: Mock<VaultDoor> = vi.fn(async (request: VaultRequest): Promise<VaultResult> => {
    asked.push(request);
    const queue = queues.get(request.action);
    if (queue === undefined || queue.length === 0)
      return request.action === "status" ? { state: "idle" } : { state: "unavailable" };
    return (queue.length > 1 ? queue.shift() : queue[0]) as VaultResult;
  });
  /** The next request is taken and not answered, as main answers an operation only when it has ended. */
  const hang = (): void => {
    door.mockImplementationOnce((request) => {
      asked.push(request);
      return new Promise(() => undefined);
    });
  };
  return { door, asked, hang };
}

let props: VaultSheetProps;
function Harness({
  door,
  remeasure = () => undefined,
}: {
  door: VaultDoor | undefined;
  remeasure?: (() => void) | undefined;
}): ReactElement {
  props = useVaultSheetProps({
    vaultBytes: 78_100_000_000,
    exportBytes: 80_200_000_000,
    remeasure,
    door,
  });
  return createElement(VaultSheets, { door });
}

const mount = async (door: VaultDoor | undefined, remeasure?: () => void): Promise<void> => {
  await act(async () => root.render(createElement(Harness, { door, remeasure })));
  await flush();
};
const flush = async (): Promise<void> => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
};
const tick = async (): Promise<void> => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(900);
  });
};
const sheet = (): HTMLElement | null => document.querySelector(".vf-vault-sheet__card");
const heading = (): string | null | undefined => sheet()?.querySelector("h2")?.textContent;
const press = async (label: string): Promise<void> => {
  const found = [...(sheet()?.querySelectorAll("button") ?? [])].find(
    (entry) => entry.textContent === label,
  );
  if (found === undefined) throw new Error(`no ${label}`);
  await act(async () => found.click());
  await flush();
};
/** Every request the window made parses as the contract's: no path, no confirmation, nothing else. */
const strict = (asked: readonly VaultRequest[]): void => {
  for (const request of asked) expect(VaultRequest.parse(request)).toEqual(request);
};

describe("Move your vault", () => {
  it("chooses a drive from main's list, reviews, runs by main's ref, follows main's steps, and tells main Done was shown", async () => {
    const { door, asked, hang } = scripted({
      drives: { state: "drives", drives: [...FIXTURE_DRIVES] },
      status: [{ state: "idle" }, FIXTURE_MOVING, FIXTURE_MOVED],
      move: FIXTURE_MOVED,
      dismiss: { state: "idle" },
    });
    await mount(door);
    expect(sheet()).toBeNull();
    await act(async () => props.onMove?.());
    await flush();
    expect(heading()).toBe("Move your vault");
    // the first drive that can hold it is picked for the person
    expect(sheet()?.querySelector('[data-picked="true"]')?.textContent).toContain("Studio SSD");
    expect(sheet()?.textContent).toContain("Can’t hold a vault (exFAT). It can hold an export.");
    await press("Continue");
    expect(heading()).toBe("Move 78.1 GB to Studio SSD?");
    // 78.1 GB at the 93 MB a second last measured on Studio SSD
    expect(sheet()?.textContent).toContain("About14 minutes");
    // the move's own answer waits until the end; main's status carries it meanwhile
    hang();
    await press("Pause and move");
    expect(asked).toContainEqual({ action: "move", drive: "d0ssd001" });
    await tick();
    expect(heading()).toBe("Moving your vault…");
    expect(sheet()?.textContent).toContain("Copying 38.3 of 78.1 GB · about 7 minutes left");
    expect(sheet()?.textContent).toContain("Switching to Studio SSD");
    expect(sheet()?.textContent).toContain(
      "You can cancel until it switches; nothing changes on Macintosh HD.",
    );
    await tick();
    expect(heading()).toBe("Your vault is on Studio SSD");
    expect(sheet()?.textContent).toContain("The old copy is still on Macintosh HD: 78.1 GB.");
    await press("Keep for now");
    expect(sheet()).toBeNull();
    expect(asked.at(-1)).toEqual({ action: "dismiss" });
    strict(asked);
  });

  it("refuses a drive with its reason before anything is asked, and says when main can't list drives", async () => {
    const { door, asked } = scripted({});
    await mount(door);
    await act(async () => props.onMove?.());
    await flush();
    expect(sheet()?.textContent).toContain("This isn’t available right now.");
    expect(
      [...(sheet()?.querySelectorAll("button") ?? [])].find((b) => b.textContent === "Continue")
        ?.disabled,
    ).toBe(true);
    expect(asked.map((request) => request.action)).toEqual(["status", "drives"]);
  });

  it("Cancel asks main to stop, and a cancelled move closes its sheet and is dismissed", async () => {
    const cancelled: VaultResult = { state: "cancelled", action: "move" };
    const { door, asked, hang } = scripted({
      drives: { state: "drives", drives: [...FIXTURE_DRIVES] },
      status: [{ state: "idle" }, FIXTURE_MOVING, FIXTURE_MOVING, cancelled],
      move: cancelled,
      cancel: { state: "idle" },
    });
    await mount(door);
    await act(async () => props.onMove?.());
    await flush();
    await press("Continue");
    hang();
    await press("Pause and move");
    await tick();
    expect(heading()).toBe("Moving your vault…");
    await press("Cancel");
    expect(asked).toContainEqual({ action: "cancel" });
    await tick();
    await tick();
    expect(sheet()).toBeNull();
    expect(asked.at(-1)).toEqual({ action: "dismiss" });
  });

  it("a stop says why in the vault's words and what is still true", async () => {
    const failed: VaultResult = {
      state: "failed",
      action: "move",
      reason: "operation",
      cause: "writing",
      file: "scraper/run.log",
    };
    const { door } = scripted({
      drives: { state: "drives", drives: [...FIXTURE_DRIVES] },
      move: failed,
    });
    await mount(door);
    await act(async () => props.onMove?.());
    await flush();
    await press("Continue");
    await press("Pause and move");
    expect(heading()).toBe("Move your vault");
    expect(sheet()?.querySelector('[role="alert"]')?.textContent).toBe(
      "A file kept changing while it was copied. Stop the program that writes it, then try again. scraper/run.log",
    );
    // an operation that did not return a verified result promises nothing
    expect(sheet()?.textContent).not.toContain("hasn’t moved");
  });
});

describe("a window made again", () => {
  it("opens the running export's sheet at its step, without the drive it can't know, and its result after", async () => {
    const { door, asked } = scripted({
      status: [FIXTURE_EXPORTING, FIXTURE_EXPORTING, FIXTURE_EXPORTED],
      dismiss: { state: "idle" },
      reveal: { state: "idle" },
    });
    await mount(door);
    expect(heading()).toBe("Exporting…");
    expect(sheet()?.textContent).toContain("VibeField is paused until it’s copied and checked.");
    expect(sheet()?.textContent).not.toContain("Keep ");
    expect(sheet()?.textContent).toContain("Copying 52.9 of 80.2 GB · about 7 minutes left");
    await tick();
    await tick();
    expect(heading()).toBe("Exported");
    expect(sheet()?.textContent).toContain("VibeField Vault, 17 DecArchive Disk · 80.2 GB");
    expect(sheet()?.textContent).toContain(
      "Left out: 1 file. scraper/run.log kept changing while it was copied.",
    );
    await press("Show in Finder");
    expect(asked).toContainEqual({ action: "reveal" });
    await press("Done");
    expect(sheet()).toBeNull();
    expect(asked.at(-1)).toEqual({ action: "dismiss" });
    // no drives were asked for: the step is main's
    expect(asked.map((request) => request.action)).not.toContain("drives");
  });

  it("shows a finished move's Done, removes the old copy through main's question, and has the page measure again", async () => {
    const remeasure = vi.fn();
    const removed: VaultResult = {
      state: "finished",
      action: "remove-old-copy",
      restarted: false,
      removed: { drive: "Macintosh HD", bytes: 78_100_000_000 },
    };
    const { door, asked } = scripted({
      status: FIXTURE_MOVED,
      dismiss: { state: "idle" },
      "remove-old-copy": removed,
    });
    await mount(door, remeasure);
    expect(heading()).toBe("Your vault is on Studio SSD");
    await press("Remove old copy…");
    expect(asked).toContainEqual({ action: "remove-old-copy", copy: "c0old001" });
    expect(sheet()).toBeNull();
    expect(remeasure).toHaveBeenCalledOnce();
    strict(asked);
  });

  it("a cancelled operation main kept is dismissed without a sheet; a wizard's result is left alone", async () => {
    const { door, asked } = scripted({
      status: { state: "cancelled", action: "export" },
      dismiss: { state: "idle" },
    });
    await mount(door);
    expect(sheet()).toBeNull();
    expect(asked.map((request) => request.action)).toEqual(["status", "dismiss"]);
    await act(async () => root.unmount());
    root = createRoot(container);
    const other = scripted({
      status: { state: "finished", action: "backup", restarted: true },
    });
    await mount(other.door);
    expect(sheet()).toBeNull();
    expect(other.asked.map((request) => request.action)).toEqual(["status"]);
  });
});

describe("Import your data", () => {
  it("opens main's picker, checks the folder, picks this Mac, imports by refs, and names what did not travel", async () => {
    const { door, asked, hang } = scripted({
      "choose-import": FIXTURE_CHOSEN,
      drives: { state: "drives", drives: [...FIXTURE_IMPORT_DRIVES] },
      status: [{ state: "idle" }, FIXTURE_IMPORTING, FIXTURE_IMPORTED],
      import: FIXTURE_IMPORTED,
      dismiss: { state: "idle" },
    });
    await mount(door);
    await act(async () => openImportSheet());
    await flush();
    expect(heading()).toBe("Import your data");
    expect(sheet()?.textContent).toContain("VibeField Vault, 17 DecArchive Disk · 80.2 GB");
    await press("Open");
    expect(heading()).toBe("VibeField Vault, 17 Dec");
    const rows = [...(sheet()?.querySelectorAll("dt") ?? [])].map(
      (dt) => `${dt.textContent}=${dt.nextElementSibling?.textContent}`,
    );
    expect(rows).toEqual([
      "Boards=23, with 410 pictures",
      "Sparks=6, with 148 conversations",
      "History=1,240 sessions",
      "Apps and pages=37, with 61 versions",
      "App and plugin data=12 apps, 4 plugins",
      "Your setup=Settings, 3 agent profiles, 9 skills, 6 spark folders",
    ]);
    expect(sheet()?.querySelector('[data-picked="true"]')?.textContent).toContain(
      "212.0 GB free · it needs 80.2 GB",
    );
    expect(sheet()?.textContent).toContain("External · your data opens only while it’s connected");
    hang();
    await press("Import");
    expect(asked).toContainEqual({ action: "import", source: "s0imp001", drive: "d0mac001" });
    await tick();
    expect(heading()).toBe("Importing…");
    expect(sheet()?.textContent).toContain("Keep Archive Disk connected.");
    expect(sheet()?.querySelector(".vf-vault-sheet__bytes")?.textContent).toBe("24.9 of 80.2 GB");
    expect(sheet()?.textContent).toContain("Copying it to Macintosh HD");
    await tick();
    expect(heading()).toBe("Your data is here");
    expect(sheet()?.textContent).toContain(
      "23 boards, 6 sparks, 1,240 sessions, 37 apps and pages, and your setup.",
    );
    await press("Done");
    expect(asked.at(-1)).toEqual({ action: "dismiss" });
    strict(asked);
  });

  it("says why main refused a folder, and lets the person choose again", async () => {
    const { door } = scripted({
      "choose-import": [{ state: "refused", reason: "newer" }, FIXTURE_CHOSEN],
    });
    await mount(door);
    await act(async () => openImportSheet());
    await flush();
    expect(sheet()?.querySelector('[role="alert"]')?.textContent).toBe(
      "A newer VibeField made this export. Update VibeField, then try again.",
    );
    await press("Choose…");
    expect(sheet()?.textContent).toContain("VibeField Vault, 17 Dec");
    expect(sheet()?.querySelector('[role="alert"]')).toBeNull();
  });

  it("closes when the picker is put back with nothing chosen", async () => {
    const { door } = scripted({ "choose-import": { state: "cancelled" } });
    await mount(door);
    await act(async () => openImportSheet());
    await flush();
    expect(sheet()).toBeNull();
  });
});

describe("Settings → Storage's props", () => {
  it("removes the old copy by main's ref after main's own question, and the page measures again", async () => {
    const remeasure = vi.fn();
    const { door, asked } = scripted({
      "old-copies": {
        state: "old-copies",
        copies: [
          { ref: "c0old001", drive: "Macintosh HD", bytes: 78_100_000_000, connected: true },
        ],
      },
      "remove-old-copy": {
        state: "finished",
        action: "remove-old-copy",
        restarted: false,
        removed: { drive: "Macintosh HD", bytes: 78_100_000_000 },
      },
      dismiss: { state: "idle" },
    });
    await mount(door, remeasure);
    await act(async () => props.onRemoveOldCopy?.());
    await flush();
    expect(asked.map((request) => request.action)).toEqual([
      "status",
      "old-copies",
      "remove-old-copy",
      "dismiss",
    ]);
    expect(props.oldCopy).toEqual({ removing: false, said: null });
    expect(remeasure).toHaveBeenCalledOnce();
    // the window drew no question of its own
    expect(sheet()).toBeNull();
    strict(asked);
  });

  it("says why an old copy wasn't removed: its drive away, or main's cause", async () => {
    const away = scripted({
      "old-copies": {
        state: "old-copies",
        copies: [{ ref: "c0old001", drive: "Old Disk", bytes: 1_000_000_000, connected: false }],
      },
    });
    await mount(away.door);
    await act(async () => props.onRemoveOldCopy?.());
    await flush();
    expect(props.oldCopy.said).toBe(
      "The old copy’s drive isn’t connected. Connect it, then try again.",
    );
    expect(away.asked.map((request) => request.action)).not.toContain("remove-old-copy");
    const changed = scripted({
      "old-copies": {
        state: "old-copies",
        copies: [{ ref: "c0old001", drive: "Old Disk", bytes: 1_000_000_000, connected: true }],
      },
      "remove-old-copy": {
        state: "failed",
        action: "remove-old-copy",
        reason: "verification",
        cause: "changed",
      },
    });
    await mount(changed.door);
    await act(async () => props.onRemoveOldCopy?.());
    await flush();
    expect(props.oldCopy.said).toBe(
      "The old copy changed after the move, so VibeField left it as it is.",
    );
  });

  it("with no door from main there is no act and no sheet", async () => {
    await mount(undefined);
    expect(props.onMove).toBeUndefined();
    expect(props.onExport).toBeUndefined();
    expect(props.onRemoveOldCopy).toBeUndefined();
    await act(async () => openImportSheet());
    expect(sheet()).toBeNull();
  });
});
