// @vitest-environment happy-dom

import type { DeleteAllRequest, DeleteAllResult } from "@vibefield/contracts";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DELETE_ALL_WORDS,
  DeleteAllDataSheet,
  DeleteAllDataSheetView,
  type DeleteAllStage,
} from "../src/panels/DeleteAllDataSheet";

// Delete all data's sheet (2026-12-19; DESIGN.md §8 "Settings → Storage: Delete all data"). The door here is a fake:
// nothing in this file reaches a main process, a system sheet or a disk.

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
  vi.useRealTimers();
});
const render = (node: ReactElement) => act(async () => root.render(node));
const sizes = { prefs: 9_500_000_000, vault: 78_100_000_000, cache: 9_500_000_000 };
const text = () => document.body.textContent ?? "";
const button = (label: string) => {
  const hit = Array.from(document.body.querySelectorAll("button")).find(
    (node) => node.textContent === label,
  );
  if (!hit) throw new Error(`Missing ${label}`);
  return hit;
};
const view = (stage: DeleteAllStage, over: Record<string, unknown> = {}) =>
  createElement(DeleteAllDataSheetView, {
    sizes,
    exportBytes: 80_200_000_000,
    oldCopy: false,
    linked: false,
    appsStay: false,
    stage,
    onCancel: () => undefined,
    onExport: () => undefined,
    onDelete: () => undefined,
    ...over,
  });

describe("the question", () => {
  it("lists what goes with each size and their sum, offers the export first, and says what stays", async () => {
    await render(view({ step: "ask" }));
    const rows = Array.from(container.querySelectorAll(".vf-delall-parts > div")).map((row) => [
      row.querySelector("strong")?.textContent,
      row.querySelector("dd")?.textContent,
    ]);
    expect(rows).toEqual([
      ["App preferences", "9.5 GB"],
      ["Vault", "78.1 GB"],
      ["Cache", "9.5 GB"],
      ["All of it", "97.1 GB"],
    ]);
    expect(text()).toContain(DELETE_ALL_WORDS.title);
    expect(text()).toContain("It can't be undone.");
    expect(text()).toContain("about 80.2 GB, that VibeField opens on any computer.");
    expect(text()).toContain("other people on this Mac aren't touched");
    expect(text()).toContain("Not deleted:");
    expect(text()).toContain("a sign-in it saved in your keychain");
    // 2026-12-20: the deletion removes only what the vault itself made in its folder
    expect(text()).toContain(
      "Anything else you keep in your vault's folder, outside VibeField's own folders, stays there.",
    );
    expect(text()).not.toContain("old copy");
    expect(text()).not.toContain("Tailscale");
    expect(text()).not.toContain("Applications");
    expect(container.querySelector('[aria-current="step"]')?.textContent).toBe("Delete");
  });

  it("never says a size nobody measured, in a part or in the sum, and names no size for the export", async () => {
    await render(view({ step: "ask" }, { sizes: { ...sizes, cache: null }, exportBytes: null }));
    const figures = Array.from(container.querySelectorAll(".vf-delall-parts dd")).map(
      (node) => node.textContent,
    );
    expect(figures).toEqual(["9.5 GB", "78.1 GB", "Not measured", "Not measured"]);
    expect(text()).toContain("a copy of your vault's folder that VibeField opens on any computer.");
    expect(text()).not.toContain("about");
    expect(text()).not.toMatch(/\b0 bytes\b/);
  });

  it("says an old copy stays, when a move or an import left one, in words true of both", async () => {
    await render(view({ step: "ask" }, { oldCopy: true }));
    expect(container.querySelector(".vf-delall-stays")?.textContent).toContain(
      "The old copy of your vault stays where it is.",
    );
    expect(text()).not.toMatch(/a move left|when your vault moved/u);
  });

  it("says this Mac stays listed among the person's devices, when it is connected to them", async () => {
    await render(view({ step: "ask" }, { linked: true }));
    expect(container.querySelector(".vf-delall-stays")?.textContent).toContain(
      "This Mac stays listed among your devices in Tailscale, offline, until you remove it in Tailscale's admin console.",
    );
  });

  it("says the apps installed from VibeField stay in Applications, when this run cannot move them to the Trash", async () => {
    await render(view({ step: "ask" }, { appsStay: true }));
    expect(container.querySelector(".vf-delall-stays")?.textContent).toContain(
      "The apps installed from VibeField stay in Applications until they are moved to the Trash.",
    );
  });

  it("draws no Export first… where nothing can open an export", async () => {
    await render(view({ step: "ask" }, { onExport: undefined }));
    expect(text()).not.toContain("Export first…");
    expect(text()).toContain("Want to keep your data?");
  });

  it("presses its three acts, and none of them while the system asks", async () => {
    const onCancel = vi.fn();
    const onExport = vi.fn();
    const onDelete = vi.fn();
    await render(view({ step: "ask" }, { onCancel, onExport, onDelete }));
    button("Export first…").click();
    button("Cancel").click();
    button("Delete everything…").click();
    expect([onExport, onCancel, onDelete].map((each) => each.mock.calls.length)).toEqual([1, 1, 1]);
    await render(view({ step: "confirm" }, { onCancel, onExport, onDelete }));
    for (const label of ["Export first…", "Cancel", "Delete everything…"])
      expect(button(label).disabled, label).toBe(true);
    expect(text()).toContain("Waiting for Touch ID or your Mac's password…");
    expect(container.querySelector('[aria-current="step"]')?.textContent).toBe("Confirm");
  });

  it.each([
    ["stop", "couldn't stop your agents"],
    ["drive", "Your vault's drive isn't connected"],
    ["refused", "couldn't check your data"],
    ["busy", "VibeField is busy with a vault or a drive"],
    ["switching", "VibeField is switching people"],
    ["unread", "VibeField couldn't read your vault's drive"],
  ] as const)(
    "a refusal (%s) says nothing was deleted, and the question stands",
    async (refusal, says) => {
      await render(view({ step: "ask", refusal }));
      const alert = container.querySelector('[role="alert"]')?.textContent ?? "";
      expect(alert).toContain(says);
      expect(alert).toContain("nothing was deleted");
      expect(button("Delete everything…").disabled).toBe(false);
    },
  );
});

describe("while it deletes", () => {
  it("does not say it cannot be stopped while the first line stands: a refusal there still hands the person back whole", async () => {
    await render(view({ step: "deleting", phase: "stopping" }));
    expect(document.body.querySelector('[data-state="now"]')?.textContent).toBe(
      "Stopping your agents and closing your vault",
    );
    expect(text()).not.toContain("It can't be stopped now");
    for (const phase of ["vault", "rest", "opening"] as const) {
      await render(view({ step: "deleting", phase }));
      expect(text(), phase).toContain(
        "It can't be stopped now. Keep VibeField open until it's done.",
      );
    }
  });

  it("says VibeField must be quit when main says it cannot finish in this run, and can be closed", async () => {
    const onCancel = vi.fn();
    await render(view({ step: "quit" }, { onCancel }));
    expect(text()).toContain("Quit VibeField to finish deleting your data");
    expect(text()).toContain("Quit it and open it again: it deletes the rest when it starts");
    expect(text()).not.toContain("Keep VibeField open");
    expect(text()).not.toContain("Opening the welcome");
    expect(Array.from(container.querySelectorAll("button")).map((b) => b.textContent)).toEqual([
      "Close",
    ]);
    button("Close").click();
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it("says the four things in order, which one stands, and that it cannot be stopped", async () => {
    await render(view({ step: "deleting", phase: "vault" }));
    const phases = Array.from(container.querySelectorAll(".vf-delall-phases li")).map((row) => [
      row.textContent,
      row.getAttribute("data-state"),
    ]);
    expect(phases).toEqual([
      ["Stopping your agents and closing your vault", "done"],
      ["Deleting your vault", "now"],
      ["Deleting App preferences and the cache", "next"],
      ["Opening the welcome", "next"],
    ]);
    expect(text()).toContain("Deleting your data…");
    expect(text()).toContain("It can't be stopped now. Keep VibeField open until it's done.");
    expect(container.querySelectorAll("button")).toHaveLength(0);
    // no figure: nothing measures a removal while it runs
    expect(text()).not.toMatch(/\d+(\.\d+)? (GB|MB|KB|bytes)/);
  });
});

describe("on main's door", () => {
  const mount = (
    door: (request: DeleteAllRequest) => Promise<DeleteAllResult>,
    onClose = vi.fn(),
  ) =>
    render(
      createElement(DeleteAllDataSheet, {
        door,
        sizes,
        exportBytes: null,
        oldCopy: false,
        linked: false,
        onClose,
      }),
    );
  const settle = () => act(async () => undefined);

  it("sends the act by name alone, follows main's phases, and offers no way out once it runs", async () => {
    vi.useFakeTimers();
    let finish: (result: DeleteAllResult) => void = () => undefined;
    let phase: DeleteAllResult = { state: "idle" };
    const door = vi.fn(async (request: DeleteAllRequest) =>
      request.action === "status"
        ? phase
        : new Promise<DeleteAllResult>((resolve) => {
            finish = resolve;
          }),
    );
    const onClose = vi.fn();
    await mount(door, onClose);
    await settle();
    expect(door.mock.calls).toEqual([[{ action: "status" }]]);
    await act(async () => button("Delete everything…").click());
    expect(door.mock.calls[1]).toEqual([{ action: "delete" }]);
    expect(text()).toContain("Waiting for Touch ID");

    phase = { state: "running", phase: "vault" };
    await act(async () => vi.advanceTimersByTime(700));
    await settle();
    expect(document.body.querySelector('[data-state="now"]')?.textContent).toBe(
      "Deleting your vault",
    );
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(onClose).not.toHaveBeenCalled();

    await act(async () => finish({ state: "finished", opened: true }));
    expect(document.body.querySelector('[data-state="now"]')?.textContent).toBe(
      "Opening the welcome",
    );
  });

  it("a deletion that cannot finish in this run: the sheet says to quit, and Escape and Close let it go", async () => {
    const door = vi.fn(
      async (request: DeleteAllRequest): Promise<DeleteAllResult> =>
        request.action === "status" ? { state: "idle" } : { state: "finished", opened: false },
    );
    const onClose = vi.fn();
    await mount(door, onClose);
    await act(async () => button("Delete everything…").click());
    await settle();
    expect(text()).toContain("Quit VibeField to finish deleting your data");
    expect(document.body.querySelector(".vf-delall-phases")).toBeNull();
    await act(async () => button("Close").click());
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("reads from main, as it opens, whether the installed apps stay, and says it", async () => {
    const stays = vi.fn(async (): Promise<DeleteAllResult> => ({ state: "idle", appsStay: true }));
    await mount(stays);
    await settle();
    expect(stays.mock.calls).toEqual([[{ action: "status" }]]);
    expect(text()).toContain("The apps installed from VibeField stay in Applications");
    await act(async () => root.unmount());
    root = createRoot(container);
    await mount(vi.fn(async (): Promise<DeleteAllResult> => ({ state: "idle" })));
    await settle();
    expect(text()).not.toContain("Applications");
  });

  it("a cancelled owner check returns to the question with nothing said, and Escape then closes", async () => {
    const door = vi.fn(
      async (request: DeleteAllRequest): Promise<DeleteAllResult> =>
        request.action === "status" ? { state: "idle" } : { state: "cancelled" },
    );
    const onClose = vi.fn();
    await mount(door, onClose);
    await act(async () => button("Delete everything…").click());
    await settle();
    expect(document.body.querySelector('[role="alert"]')).toBeNull();
    expect(button("Delete everything…").disabled).toBe(false);
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it.each([
    [{ state: "failed", reason: "drive" }, "Your vault's drive isn't connected"],
    [{ state: "failed", reason: "stop" }, "couldn't stop your agents"],
    [{ state: "unavailable" }, "couldn't check your data"],
    // 2026-12-20: where the sheet said nothing
    [{ state: "failed", reason: "busy" }, "VibeField is busy with a vault or a drive"],
    [{ state: "failed", reason: "switching" }, "VibeField is switching people"],
    [{ state: "failed", reason: "unread" }, "VibeField couldn't read your vault's drive"],
  ] as const)("a refusal from main (%j) is said as nothing deleted", async (answer, says) => {
    const door = vi.fn(
      async (request: DeleteAllRequest): Promise<DeleteAllResult> =>
        request.action === "status" ? { state: "idle" } : answer,
    );
    await mount(door);
    await act(async () => button("Delete everything…").click());
    await settle();
    expect(document.body.querySelector('[role="alert"]')?.textContent).toContain(says);
  });

  it("a door that throws, or answers another shape, is a refusal and never a deletion in progress", async () => {
    const door = vi.fn(async (request: DeleteAllRequest) => {
      if (request.action === "status") return { state: "idle" } as DeleteAllResult;
      return { state: "finished", opened: true, path: "/Volumes/x" } as unknown as DeleteAllResult;
    });
    await mount(door);
    await act(async () => button("Delete everything…").click());
    await settle();
    expect(document.body.querySelector('[role="alert"]')?.textContent).toContain(
      "nothing was deleted",
    );
    expect(document.body.querySelector(".vf-delall-phases")).toBeNull();
  });

  it("opened while main already deletes, it shows where that stands", async () => {
    const door = vi.fn(async (): Promise<DeleteAllResult> => ({ state: "running", phase: "rest" }));
    await mount(door);
    await settle();
    expect(document.body.querySelector('[data-state="now"]')?.textContent).toBe(
      "Deleting App preferences and the cache",
    );
  });
});
