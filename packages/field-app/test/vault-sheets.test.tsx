// @vitest-environment happy-dom

import { VaultRequest, VaultResult } from "@vibefield/contracts";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import {
  FIXTURE_DRIVES,
  FIXTURE_EXPORTED,
  FIXTURE_EXPORTING,
  FIXTURE_MOVED,
  FIXTURE_MOVING,
} from "../src/design-system/vault-sheets-fixtures";
import { setHost } from "../src/host";
import {
  closeVaultSheet,
  openVaultSheet,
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
  setHost(null as never);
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
    expect(sheet()?.textContent).toContain("Can't hold a vault (exFAT). It can hold an export.");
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
    expect(sheet()?.textContent).toContain("This isn't available right now.");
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
    expect(sheet()?.textContent).not.toContain("hasn't moved");
  });
});

describe("Choose a folder…", () => {
  it("a folder that can't take the vault stands with its reason, isn't picked, and Review isn't offered for it", async () => {
    const folder = (ref: string, extra: object) => ({
      ref,
      internal: false,
      total: 2_000_000_000_000,
      vault: false,
      folder: "Vaults",
      ...extra,
    });
    const { door, asked, hang } = scripted({
      drives: { state: "drives", drives: [...FIXTURE_DRIVES] },
      "choose-folder": [
        VaultResult.parse({
          state: "drives",
          drives: [
            folder("d0fld001", {
              name: "Archive Disk",
              free: 1_200_000_000_000,
              format: "exFAT",
              refused: "format",
            }),
          ],
        }),
        VaultResult.parse({
          state: "drives",
          drives: [
            folder("d0fld002", { name: "Pocket SSD", free: 40_000_000_000, format: "APFS" }),
          ],
        }),
        VaultResult.parse({
          state: "drives",
          drives: [
            folder("d0fld003", { name: "Studio SSD", free: 412_000_000_000, format: "APFS" }),
          ],
        }),
      ],
    });
    await mount(door);
    await act(async () => props.onMove?.());
    await flush();
    const row = (name: string): Element | undefined =>
      [...(sheet()?.querySelectorAll(".vf-vault-sheet__drive") ?? [])].find(
        (entry) => entry.textContent?.includes(name) && entry.textContent.includes("Vaults"),
      );
    const continues = (): boolean | undefined =>
      [...(sheet()?.querySelectorAll("button") ?? [])].find((b) => b.textContent === "Continue")
        ?.disabled;
    // a folder on a drive whose format can't hold a vault
    await press("Choose a folder…");
    expect(row("Archive Disk")?.textContent).toContain(
      "Can't hold a vault (exFAT). It can hold an export.",
    );
    expect(row("Archive Disk")?.getAttribute("data-picked")).toBeNull();
    expect(sheet()?.querySelector('[data-picked="true"]')).toBeNull();
    expect(continues()).toBe(true);
    await press("Continue");
    expect(heading()).toBe("Move your vault");
    // a folder on a drive with too little room for it
    await press("Choose a folder…");
    expect(row("Pocket SSD")?.textContent).toContain("Not enough room");
    expect(continues()).toBe(true);
    // a folder that can take it is picked, and Review names it
    await press("Choose a folder…");
    expect(row("Studio SSD")?.getAttribute("data-picked")).toBe("true");
    await press("Continue");
    expect(heading()).toBe("Move 78.1 GB to Studio SSD?");
    expect(sheet()?.textContent).toContain("Studio SSD · Vaults · VibeField Vault");
    hang();
    await press("Pause and move");
    expect(asked).toContainEqual({ action: "move", drive: "d0fld003" });
    expect(asked).not.toContainEqual({ action: "move", drive: "d0fld001" });
    strict(asked);
  });
});

describe("a folder chosen again", () => {
  it("drops the folder chosen before, whose ref main has voided, so no pick ends in a refusal", async () => {
    const folder = (ref: string, name: string) => ({
      ref,
      name,
      internal: false,
      free: 412_000_000_000,
      total: 1_000_000_000_000,
      vault: false,
      format: "APFS",
      folder: "Vaults",
    });
    const { door } = scripted({
      drives: { state: "drives", drives: [...FIXTURE_DRIVES] },
      "choose-folder": [
        VaultResult.parse({ state: "drives", drives: [folder("d0fldaaa", "Studio SSD")] }),
        VaultResult.parse({ state: "drives", drives: [folder("d0fldbbb", "Pocket SSD")] }),
      ],
    });
    await mount(door);
    await act(async () => props.onMove?.());
    await flush();
    const folders = (): (string | null)[] =>
      [...(sheet()?.querySelectorAll(".vf-vault-sheet__drive") ?? [])]
        .filter((row) => row.textContent?.includes("Vaults"))
        .map((row) => row.querySelector(".vf-vault-sheet__drive-name")?.textContent ?? null);
    await press("Choose a folder…");
    expect(folders()).toEqual(["Studio SSD"]);
    await press("Choose a folder…");
    expect(folders()).toEqual(["Pocket SSD"]);
    expect([...(sheet()?.querySelectorAll(".vf-vault-sheet__drive") ?? [])].length).toBe(
      FIXTURE_DRIVES.length + 1,
    );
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
    expect(sheet()?.textContent).toContain("VibeField is paused until it's copied and checked.");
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
      status: { state: "finished", action: "place", restarted: true },
    });
    await mount(other.door);
    expect(sheet()).toBeNull();
    expect(other.asked.map((request) => request.action)).toEqual(["status"]);
  });
});

describe("Done, where VibeField's services didn't start again", () => {
  const alert = (): string | null | undefined =>
    sheet()?.querySelector('[role="alert"]')?.textContent;
  const line = (): string | null | undefined =>
    sheet()?.querySelector(".vf-vault-sheet__line")?.textContent;

  it("a move: says what was done and that they didn't start, and Try again has main start them", async () => {
    const replaceRenderer = vi.fn(async () => ({ replacing: true }));
    setHost({ replaceRenderer } as never);
    const { door, asked } = scripted({
      drives: { state: "drives", drives: [...FIXTURE_DRIVES] },
      move: { ...FIXTURE_MOVED, restarted: false } as VaultResult,
      // main's word once its services have started: what it keeps of the move says so
      status: [{ state: "idle" }, FIXTURE_MOVED],
      dismiss: { state: "idle" },
    });
    await mount(door);
    await act(async () => props.onMove?.());
    await flush();
    await press("Continue");
    await press("Pause and move");
    expect(heading()).toBe("Your vault is on Studio SSD");
    expect(line()).toBe("Every file was checked.");
    expect(sheet()?.textContent).not.toContain("using it now");
    expect(alert()).toBe(
      "VibeField's services didn't start again. Check the drive, then try again.",
    );
    await press("Try again");
    expect(replaceRenderer).toHaveBeenCalledExactlyOnceWith("field-service");
    // they started, as main now says: Done says its own line, and the attention line goes
    expect(asked.at(-1)).toEqual({ action: "status" });
    expect(line()).toBe("Every file was checked, and VibeField is using it now.");
    expect(alert()).toBeUndefined();
    expect(sheet()?.textContent).toContain("The old copy is still on Macintosh HD: 78.1 GB.");
  });

  it("after Try again, says what main says: services main still holds down stay said", async () => {
    setHost({ replaceRenderer: vi.fn(async () => ({ replacing: true })) } as never);
    const down = { ...FIXTURE_MOVED, restarted: false } as VaultResult;
    const { door } = scripted({ status: down, dismiss: { state: "idle" } });
    await mount(door);
    expect(line()).toBe("Every file was checked.");
    await press("Try again");
    expect(line()).toBe("Every file was checked.");
    expect(alert()).toBe(
      "VibeField's services didn't start again. Check the drive, then try again.",
    );
  });

  it("an export a window made again finds: Try again that doesn't start them stands to be taken again", async () => {
    let refuse: (reason: Error) => void = () => undefined;
    const replaceRenderer = vi.fn(
      () =>
        new Promise((_resolve, reject) => {
          refuse = reject;
        }),
    );
    setHost({ replaceRenderer } as never);
    const { door } = scripted({
      status: { ...FIXTURE_EXPORTED, restarted: false } as VaultResult,
      dismiss: { state: "idle" },
    });
    await mount(door);
    expect(heading()).toBe("Exported");
    expect(line()).toBe("Every file was checked.");
    expect(sheet()?.textContent).not.toContain("running again");
    await press("Try again");
    const again = (): HTMLButtonElement | undefined =>
      [...(sheet()?.querySelectorAll("button") ?? [])].find((b) => b.textContent === "Try again");
    expect(again()?.disabled).toBe(true);
    await act(async () => refuse(new Error("not started")));
    await flush();
    expect(again()?.disabled).toBe(false);
    expect(alert()).toContain("VibeField's services didn't start again.");
    expect(line()).toBe("Every file was checked.");
  });

  it("a stop on restart: what the move stopped on, the one sentence and Try again; then main's word", async () => {
    setHost({ replaceRenderer: vi.fn(async () => ({ replacing: true })) } as never);
    const { door } = scripted({
      drives: { state: "drives", drives: [...FIXTURE_DRIVES] },
      move: { state: "failed", action: "move", reason: "restart", first: "operation" },
      // once the services have started, main says how the move itself ended
      status: [{ state: "idle" }, { state: "failed", action: "move", reason: "operation" }],
      dismiss: { state: "idle" },
    });
    await mount(door);
    await act(async () => props.onMove?.());
    await flush();
    await press("Continue");
    await press("Pause and move");
    const alerts = (): (string | null)[] =>
      [...(sheet()?.querySelectorAll('[role="alert"]') ?? [])].map((line) => line.textContent);
    expect(alerts()).toEqual([
      "Couldn't verify completion. Keep both locations intact until you check the vault.",
      "VibeField's services didn't start again. Check the drive, then try again.",
    ]);
    expect(sheet()?.textContent).not.toContain("hasn't moved");
    await press("Try again");
    expect(alerts()).toEqual([
      "Couldn't verify completion. Keep both locations intact until you check the vault.",
    ]);
    expect(
      [...(sheet()?.querySelectorAll("button") ?? [])].map((b) => b.textContent),
    ).not.toContain("Try again");
  });

  it("with no way to ask main to start them, the words stand alone", async () => {
    const { door } = scripted({ status: { ...FIXTURE_EXPORTED, restarted: false } as VaultResult });
    await mount(door);
    expect(alert()).toContain("VibeField's services didn't start again.");
    expect(
      [...(sheet()?.querySelectorAll("button") ?? [])].map((b) => b.textContent),
    ).not.toContain("Try again");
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
      "The old copy's drive isn't connected. Connect it, then try again.",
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
    await act(async () => openVaultSheet({ kind: "move", vaultBytes: null }));
    expect(sheet()).toBeNull();
  });
});
