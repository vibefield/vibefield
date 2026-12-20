// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { StorageUsageResult } from "@vibefield/contracts";
import type { FielddClient } from "@vibefield/fieldd-client";
import { FielddProvider } from "@vibefield/fieldd-client/react";
import { act, createElement, Fragment, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  STORAGE_SETTINGS_STATES,
  StorageSettingsPreview,
} from "../src/design-system/StorageSettingsPreview";
import { formatBytes } from "../src/format/bytes";
import { setHost } from "../src/host";
import { SettingsDialog } from "../src/panels/SettingsDialog";
import { StorageSettings } from "../src/panels/StorageSettings";
import {
  type CacheClear,
  type StoragePageActs,
  StoragePageView,
} from "../src/panels/storage/StoragePage";
import { figureBytes, storageModelOf } from "../src/panels/storage/storage-model";
import { placeWords } from "../src/panels/storage/vault-wizard";
import {
  closeVaultSheet,
  type VaultDoor,
  VaultSheets,
} from "../src/panels/vault-sheets/VaultSheets";
import { NOT_RESTARTED } from "../src/panels/vault-sheets/vault-sheet-words";

// Settings → Storage (DESIGN.md §8 "Settings → Storage", 2026-12-19): the page in the order a person asks, in every
// state the design draws — every day, space low, after a move, the vault's drive away, measuring — and the readings a
// page must never show as nothing: partial, unmeasured, unavailable.

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name: string): StorageUsageResult =>
  StorageUsageResult.parse(
    JSON.parse(
      readFileSync(join(here, "../../contracts/fixtures", `storage-usage.${name}.json`), "utf8"),
    ),
  );
const EVERYDAY = fixture("valid");
const AWAY = fixture("away");
const MOVED = fixture("moved");
const UNBOUND = fixture("unbound");
const NOW = EVERYDAY.measuredAt + 2 * 60_000;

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
  setHost(null as never);
});
const render = (node: ReactElement) => act(async () => root.render(node));
const text = () => container.textContent ?? "";
const part = (key: string) =>
  container.querySelector(`[data-storage-part="${key}"]`)?.textContent ?? "";
const row = (key: string) => container.querySelector(`[data-storage-act="${key}"]`);
function button(label: string, scope: ParentNode = container) {
  const hit = Array.from(scope.querySelectorAll("button")).find(
    (node) => node.textContent === label,
  );
  if (!hit) throw new Error(`Missing ${label}`);
  return hit;
}
const noop = () => undefined;
function page(
  usage: StorageUsageResult | null,
  extra: Partial<StoragePageActs> & { looking?: boolean } = {},
) {
  const { looking = false, ...acts } = extra;
  return createElement(StoragePageView, {
    model: storageModelOf(usage, looking),
    now: NOW,
    looking,
    onLookAgain: noop,
    ...acts,
  });
}

describe("every day", () => {
  it("leads with the total and one bar, then the three parts in their order, then what can be done", async () => {
    await render(page(EVERYDAY, { onManage: noop, onMove: noop, onExport: noop }));
    expect(container.querySelector(".vf-storage-numeral")?.textContent).toBe("74.1GB");
    expect(text()).toContain("VibeField uses");
    expect(text()).toContain("Checked 2 min ago");
    const blocks = [...container.querySelectorAll("[data-storage-block]")];
    expect(blocks.map((block) => block.getAttribute("data-tone"))).toEqual([
      "prefs",
      "vault",
      "cache",
    ]);
    expect(blocks[1]?.getAttribute("aria-label")).toBe(
      "Vault, 52.0 GB, 70% of the total. On Studio SSD.",
    );
    expect(
      [...container.querySelectorAll("[data-storage-part]")].map((n) =>
        n.getAttribute("data-storage-part"),
      ),
    ).toEqual(["prefs", "vault", "cache"]);
    expect(part("prefs")).toContain("App preferences11.9 GB");
    expect(part("prefs")).toContain(
      "Your settings and sign-ins, and the files your agents keep for themselves. It stays on this Mac.",
    );
    expect(part("vault")).toContain("Vault52.0 GB");
    expect(part("vault")).toContain("your agents publish. On Studio SSD.");
    expect(part("cache")).toContain("Cache10.1 GB");
    expect(text()).toContain("Free up spaceThe safest first.");
    expect(row("move")?.textContent).toContain(
      "Move your vaultYour vault is on Studio SSD, with 1.2 TB free. Move it to another drive, or back to this Mac.",
    );
    expect(text()).toContain("All your dataExport it first if you might want it again.");
    expect(row("export")?.textContent).toContain(
      "A copy of your vault's folder, with your setup, about 52.8 GB, to keep or to open on another computer.",
    );
    // nothing is low, nothing was moved, and an act not given is not drawn
    expect(container.querySelector(".vf-storage-low")).toBeNull();
    expect(row("old")).toBeNull();
    expect(row("delete")).toBeNull();
    expect(row("cache")).toBeNull();
  });

  it("says a vault on this Mac's own drive frees its room by a move once the old copy can be removed, and promises none before", async () => {
    const together = StorageUsageResult.parse({
      ...EVERYDAY,
      volumes: [{ ...EVERYDAY.volumes[0]!, holds: "both" }],
    });
    // a move keeps the old copy: where the window cannot remove it (no door of main's), the row says no "Frees"
    await render(page(together, { onMove: noop }));
    expect(row("move")?.textContent).toBe(
      "Move your vault to another driveYour vault is the largest part. On an external drive, your data opens while that drive is connected.Move…",
    );
    expect(part("vault")).toContain("On Macintosh HD.");
    // once removing the old copy is given, a move frees the vault's room on this Mac: its whole folder, the cache
    // kinds on its side included (53.4 GB), not the Vault block alone (52.0 GB)
    await render(page(together, { onMove: noop, onRemoveOldCopy: noop }));
    expect(row("move")?.textContent).toContain("Frees 53.4 GB on this Mac.");
  });

  it("a press on a block marks its row; every act calls its own", async () => {
    const acts = { onManage: vi.fn(), onMove: vi.fn(), onExport: vi.fn(), onLookAgain: vi.fn() };
    await render(page(EVERYDAY, acts));
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[data-storage-block="cache"]')?.click(),
    );
    expect(
      container.querySelector('[data-storage-part="cache"]')?.hasAttribute("data-marked"),
    ).toBe(true);
    await act(async () => {
      button("Manage", container.querySelector('[data-storage-part="vault"]')!).click();
      button("Move…").click();
      button("Export…").click();
      button("Look again").click();
    });
    expect(acts.onManage).toHaveBeenCalledExactlyOnceWith("vault");
    for (const fn of [acts.onMove, acts.onExport, acts.onLookAgain])
      expect(fn).toHaveBeenCalledOnce();
  });
});

describe("partial readings and the keyboard", () => {
  it("a block the reading did not count whole says at least in its name and tip", async () => {
    const partial = StorageUsageResult.parse({
      ...EVERYDAY,
      profile: { ...EVERYDAY.profile!, partial: true },
    });
    await render(page(partial, { onManage: noop }));
    const prefs = container.querySelector('[data-storage-block="prefs"]');
    expect(prefs?.getAttribute("aria-label")).toMatch(/^App preferences, at least /u);
    expect(prefs?.querySelector(".vf-storage-bar__tip-size")?.textContent).toMatch(/^at least /u);
  });

  it("each part's Manage is named for its part", async () => {
    await render(page(EVERYDAY, { onManage: noop }));
    expect(
      [...container.querySelectorAll(".vf-storage-part__act button")].map((node) =>
        node.getAttribute("aria-label"),
      ),
    ).toEqual(["Manage App preferences", "Manage Vault", "Manage Cache"]);
  });
});

describe("a clear on the page", () => {
  const cleared = (over: Partial<Extract<CacheClear, { state: "done" }>> = {}) =>
    ({
      state: "done",
      whole: true,
      freed: 9_500_000_000,
      said: [],
      anything: true,
      complete: true,
      ...over,
    }) as const;
  const view = (
    usage: StorageUsageResult | null,
    over: { clear?: CacheClear; freedNow?: ("profile" | "vault")[]; looking?: boolean } = {},
  ) =>
    createElement(StoragePageView, {
      model: storageModelOf(usage, over.looking ?? false),
      now: NOW,
      looking: over.looking ?? false,
      onLookAgain: noop,
      onClearCache: noop,
      clear: over.clear ?? null,
      freedNow: over.freedNow ?? [],
    });

  it("a clear that cleared nothing is never said cleared and shows no check: why, in the attention ink, and the press stays", async () => {
    const why =
      "Couldn't clear the browser cache, previews, pages from History, temporary files and logs and reports now.";
    await render(
      view(EVERYDAY, {
        clear: cleared({ freed: 0, said: [why], anything: false, complete: false }),
      }),
    );
    expect(row("cache")?.textContent).not.toContain("Cleared");
    expect(row("cache")?.querySelector('b[data-tone="attention"]')?.textContent).toBe(why);
    expect(row("cache")?.querySelector(".vf-storage-act__done")).toBeNull();
    expect(button("Clear cache").disabled).toBe(false);
  });

  it("a clear that left something keeps the press beside its words; one that cleared all of it shows the check", async () => {
    await render(
      view(EVERYDAY, {
        clear: cleared({ said: ["Couldn't clear temporary files now."], complete: false }),
      }),
    );
    expect(row("cache")?.textContent).toContain(
      "Cleared just now: 9.5 GB back. Couldn't clear temporary files now.",
    );
    expect(button("Clear cache").disabled).toBe(false);
    await render(view(EVERYDAY, { clear: cleared() }));
    expect(row("cache")?.querySelector(".vf-storage-act__done")?.textContent).toBe("Cleared");
    expect(() => button("Clear cache")).toThrow();
  });

  it("Clear cache waits while a reading runs, and a cache that could not be measured can still be cleared", async () => {
    await render(view(EVERYDAY, { looking: true }));
    expect(button("Clear cache").disabled).toBe(true);
    const unmeasured = StorageUsageResult.parse({ ...EVERYDAY, profile: null, vault: null });
    await render(view(unmeasured));
    expect(row("cache")?.textContent).toBe(
      "Clear cacheNothing you made is touched: VibeField makes again what it needs.Clear cache",
    );
    expect(button("Clear cache").disabled).toBe(false);
  });

  it("names a drive's room now only for one that was low, from a reading taken after the clear", async () => {
    const roomy = StorageUsageResult.parse({
      ...EVERYDAY,
      volumes: [
        { ...EVERYDAY.volumes[0]!, capacity: { total: 994e9, free: 11_300_000_000, low: false } },
        EVERYDAY.volumes[1]!,
      ],
    });
    // the drive was low when the clear began, and this reading is the first after it
    await render(view(roomy, { freedNow: ["profile"] }));
    expect(container.querySelector('.vf-storage-low[data-tone="healthy"]')?.textContent).toBe(
      "Macintosh HD has 11.3 GB free now.",
    );
    // not low when it began, or no reading taken since: no such line
    await render(view(roomy, { clear: cleared() }));
    expect(container.querySelector('.vf-storage-low[data-tone="healthy"]')).toBeNull();
    // still low after the clear: the amber line, not the healthy one
    const still = StorageUsageResult.parse({
      ...EVERYDAY,
      volumes: [
        { ...EVERYDAY.volumes[0]!, capacity: { total: 994e9, free: 1_800_000_000, low: true } },
        EVERYDAY.volumes[1]!,
      ],
    });
    await render(view(still, { freedNow: ["profile"] }));
    expect(container.querySelector('.vf-storage-low[data-tone="healthy"]')).toBeNull();
    expect(container.querySelector(".vf-storage-low")?.textContent).toContain(
      "Macintosh HD is almost full",
    );
  });
});

describe("space is low", () => {
  it("one amber line under the total names the drive and its room, and points down", async () => {
    const low = StorageUsageResult.parse({
      ...EVERYDAY,
      volumes: [
        { ...EVERYDAY.volumes[0]!, capacity: { total: 994e9, free: 1_800_000_000, low: true } },
        EVERYDAY.volumes[1]!,
      ],
    });
    await render(page(low, { onClearCache: noop }));
    expect(container.querySelector(".vf-storage-low")?.textContent).toBe(
      "Macintosh HD is almost full: 1.8 GB free. Below, the ways to free space, the safest first.",
    );
    expect(container.querySelectorAll(".vf-storage-low")).toHaveLength(1);
    // Clear cache becomes the page's one filled button
    expect(button("Clear cache").getAttribute("data-variant")).toBe("primary");
    expect(row("cache")?.textContent).toContain(
      "Frees 10.1 GB. Nothing you made is touched: VibeField makes again what it needs.",
    );
  });
});

describe("after a move", () => {
  it("counts the old copy in the total, last in the bar, beside the vault's size", async () => {
    await render(page(MOVED, { onMove: noop }));
    expect(container.querySelector(".vf-storage-numeral")?.textContent).toBe("125.9GB");
    expect(
      [...container.querySelectorAll("[data-storage-block]")].map((block) =>
        block.getAttribute("data-tone"),
      ),
    ).toEqual(["prefs", "vault", "cache", "old"]);
    expect(part("vault")).toContain("52.0 GB+ 51.8 GB old copy");
    // where the window cannot remove the old copy (no door of main's): its row is not drawn, Move stands, and the old
    // copy's block says only that nothing uses it, never that Free up space removes it
    expect(row("old")).toBeNull();
    expect(row("move")).not.toBeNull();
    const oldBlock = container.querySelector('[data-storage-block="old"]');
    expect(oldBlock?.getAttribute("aria-label")).toMatch(/\. Nothing uses it\.$/u);
    expect(oldBlock?.textContent).toContain("Left on Macintosh HD when your vault moved.");
    expect(text()).not.toContain("Free up space removes it");
  });

  it("draws Remove your vault's old copy in Move's place once its act is given, and its block says Free up space removes it", async () => {
    await render(page(MOVED, { onMove: noop, onRemoveOldCopy: noop }));
    expect(row("move")).toBeNull();
    expect(row("old")?.textContent).toBe(
      "Remove your vault's old copyFrees 51.8 GB on Macintosh HD. Your vault moved to Studio SSD; nothing uses this copy.Remove…",
    );
    expect(
      container.querySelector('[data-storage-block="old"]')?.getAttribute("aria-label"),
    ).toMatch(/\. Free up space removes it\.$/u);
  });

  it("the old copy's row runs while main asks and removes, and says main's answer where it isn't done", async () => {
    const view = (oldCopy: { removing: boolean; said: string | null }) =>
      createElement(StoragePageView, {
        model: storageModelOf(MOVED, false),
        now: NOW,
        looking: false,
        onLookAgain: noop,
        onRemoveOldCopy: noop,
        oldCopy,
      });
    await render(view({ removing: true, said: null }));
    expect(button("Removing…").disabled).toBe(true);
    const said = "The old copy's drive isn't connected. Connect it, then try again.";
    await render(view({ removing: false, said }));
    expect(row("old")?.querySelector('b[data-tone="attention"]')?.textContent).toBe(said);
    expect(button("Remove…").disabled).toBe(false);
  });
});

describe("the vault's drive is not connected", () => {
  it("says so once at the head, keeps the vault as last known, dashed, and counts this Mac's cache", async () => {
    await render(page(AWAY, { onManage: noop, onMove: noop, onExport: noop }));
    expect(container.querySelector(".vf-storage-away")?.textContent).toMatch(
      /^Studio SSD isn't connected\. Your vault is on it: your boards, sparks, History and apps open again when it's back\. Its size here is as last checked, .+\.$/u,
    );
    expect(text()).toContain("This Mac checked");
    expect(text()).toContain("With your vault as last checked.");
    expect(container.querySelector('[data-storage-block="vault"]')?.getAttribute("data-tone")).toBe(
      "last",
    );
    expect(part("vault")).toContain("52.0 GBlast known");
    expect(part("vault")).toContain("On Studio SSD, which isn't connected.");
    expect(part("cache")).toContain("8.7 GB");
    expect(part("cache")).not.toContain("at least");
    expect(row("move")?.textContent).toContain(
      "Your vault is on Studio SSD, which isn't connected.",
    );
    expect(button("Move…").disabled).toBe(true);
    expect(button("Export…").disabled).toBe(true);
  });

  it("with no last reading kept, says it couldn't measure the vault, never nothing", async () => {
    await render(page(StorageUsageResult.parse({ ...AWAY, vaultLast: null })));
    expect(part("vault")).toContain("Couldn't measure");
    expect(part("vault")).not.toMatch(/(?<![\d.])0 (?:bytes|KB|MB|GB)\b/u);
    expect(container.querySelector('[data-storage-block="vault"]')).toBeNull();
  });
});

describe("measuring, and readings never shown as nothing", () => {
  it("measuring: the numeral says so over a still bar, every part is counting, Manage waits", async () => {
    await render(page(null, { looking: true, onManage: noop }));
    expect(container.querySelector(".vf-storage-numeral")?.textContent).toBe("Measuring…");
    expect(container.querySelector('.vf-storage-bar__block[data-tone="still"]')).not.toBeNull();
    for (const key of ["prefs", "vault", "cache"]) expect(part(key)).toContain("Counting…");
    const manage = container.querySelectorAll<HTMLButtonElement>(".vf-storage-part__act button");
    expect(manage).toHaveLength(3);
    for (const press of manage) expect(press.disabled).toBe(true);
    expect(container.querySelector(".vf-storage-whole__checked")?.textContent).toBe("Measuring…");
  });

  it("an unanswered reading says it is unavailable, and couldn't measure, never 0", async () => {
    await render(page(null));
    expect(text()).toContain("Storage information is unavailable");
    expect(part("prefs")).toContain("Couldn't measure");
    expect(text()).not.toMatch(/(?<![\d.])0 (?:bytes|KB|MB|GB)\b/u);
  });

  it("a reading that missed some files says at least what it counted; one that counted nothing, couldn't measure", async () => {
    const partial = StorageUsageResult.parse({
      ...EVERYDAY,
      profile: { ...EVERYDAY.profile!, partial: true },
    });
    await render(page(partial));
    expect(part("prefs")).toContain("at least 11.9 GB");
    expect(container.querySelector(".vf-storage-numeral")?.textContent).toBe("at least74.1GB");
    const nothing = StorageUsageResult.parse({
      ...EVERYDAY,
      profile: { ...EVERYDAY.profile!, partial: true, bytes: 0, categories: [] },
    });
    await render(page(nothing));
    expect(part("prefs")).toContain("Couldn't measure");
    expect(text()).not.toMatch(/(?<![\d.])0 (?:bytes|KB|MB|GB)\b/u);
  });

  it("a profile with no vault keeps every kind in its own part", async () => {
    await render(page(UNBOUND, { onMove: noop }));
    expect(part("vault")).toContain("Vault4.0 GB");
    expect(part("vault")).not.toContain("On ");
    // placing a vault frees nothing: today's act, in today's words
    expect(row("move")?.textContent).toBe(
      "Choose a vault locationReview the required space and confirm before copying. Your original files stay in place.Choose location…",
    );
    expect(text()).not.toContain("Move your vault");
    expect(row("export")).toBeNull();
  });
});

describe("the controller", () => {
  it("reads once, refuses extra fields, and reads again only when asked", async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce({ ...EVERYDAY, path: "private" })
      .mockResolvedValue(EVERYDAY);
    const client = { request } as unknown as FielddClient;
    await render(
      createElement(
        FielddProvider,
        { client },
        createElement(StorageSettings, { onSubpage: () => undefined }),
      ),
    );
    expect(request).toHaveBeenCalledExactlyOnceWith("storage.usage", {}, { timeoutMs: 180000 });
    expect(text()).not.toContain("private");
    expect(text()).toContain("unavailable");
    await act(async () => button("Look again").click());
    expect(request).toHaveBeenCalledTimes(2);
    expect(text()).toContain("Checked");
    expect(text()).not.toContain("unavailable");
  });

  it("a bound vault: Move… and Export… open the vault's sheets with the sizes the page measured", async () => {
    const request = vi.fn().mockResolvedValue(EVERYDAY);
    const client = { request } as unknown as FielddClient;
    const door = vi.fn(async (asked: { action: string }) =>
      asked.action === "drives" ? { state: "drives", drives: [] } : { state: "idle" },
    );
    setHost({ vaultMaintenance: door } as never);
    await render(
      createElement(
        Fragment,
        null,
        createElement(
          FielddProvider,
          { client },
          createElement(StorageSettings, { onSubpage: () => undefined }),
        ),
        createElement(VaultSheets, { door: door as unknown as VaultDoor }),
      ),
    );
    expect(row("export")?.textContent).toContain(
      "A copy of your vault's folder, with your setup, about 52.8 GB, to keep or to open on another computer.",
    );
    await act(async () => button("Move…").click());
    expect(document.querySelector(".vf-vault-sheet__heading")?.textContent).toBe("Move your vault");
    await act(async () => closeVaultSheet());
    await act(async () => button("Export…").click());
    expect(document.querySelector(".vf-vault-sheet__heading")?.textContent).toBe(
      "Export your data",
    );
    await act(async () => closeVaultSheet());
    // no row of a sealed backup or a private restore: those acts are gone
    expect(text()).not.toMatch(/Back up…|Restore privately…|Encrypted backup/u);
    // the vault's sheets are the page's door: no placement is asked of a bound vault
    expect(door).not.toHaveBeenCalledWith({ action: "place" });
  });

  it("after a move, Remove… asks main for the old copy, whose own question it asks, and the page measures again", async () => {
    const request = vi.fn().mockResolvedValue(MOVED);
    const client = { request } as unknown as FielddClient;
    const copy = { ref: "c0a1b2", drive: "Macintosh HD", bytes: 51_800_000_000, connected: true };
    const door = vi.fn(async (asked: { action: string }) => {
      if (asked.action === "old-copies") return { state: "old-copies", copies: [copy] };
      if (asked.action === "remove-old-copy")
        return {
          state: "finished",
          action: "remove-old-copy",
          restarted: true,
          removed: { drive: "Macintosh HD", bytes: 51_800_000_000 },
        };
      return { state: "idle" };
    });
    setHost({ vaultMaintenance: door } as never);
    await render(
      createElement(
        FielddProvider,
        { client },
        createElement(StorageSettings, { onSubpage: () => undefined }),
      ),
    );
    expect(row("move")).toBeNull();
    await act(async () => button("Remove…").click());
    expect(door).toHaveBeenCalledWith({ action: "old-copies" });
    expect(door).toHaveBeenCalledWith({ action: "remove-old-copy", copy: "c0a1b2" });
    // the window draws no question of its own: main asks it
    expect(container.querySelector('[role="alertdialog"]')).toBeNull();
    expect(request.mock.calls.filter(([method]) => method === "storage.usage")).toHaveLength(2);
    // a copy whose drive is away is not removed; main's word for it stands in the row's line
    door.mockImplementation(async (asked: { action: string }) =>
      asked.action === "old-copies"
        ? { state: "old-copies", copies: [{ ...copy, connected: false }] }
        : { state: "idle" },
    );
    await act(async () => button("Remove…").click());
    expect(row("old")?.querySelector('b[data-tone="attention"]')?.textContent).toBe(
      "The old copy's drive isn't connected. Connect it, then try again.",
    );
  });

  it("a profile with no vault places its first one through main's own wizard, and follows it", async () => {
    const request = vi.fn().mockResolvedValue(UNBOUND);
    const client = { request } as unknown as FielddClient;
    const door = vi.fn(async (asked: { action: string }) =>
      asked.action === "place"
        ? { state: "finished", action: "place", restarted: true }
        : { state: "idle" },
    );
    setHost({ vaultMaintenance: door } as never);
    await render(
      createElement(
        FielddProvider,
        { client },
        createElement(StorageSettings, { onSubpage: () => undefined }),
      ),
    );
    expect(row("export")).toBeNull();
    expect(row("old")).toBeNull();
    await act(async () => button("Choose location…").click());
    expect(door).toHaveBeenCalledWith({ action: "place" });
    expect(text()).toContain("Vault created. The original files remain in your profile.");
    expect(request.mock.calls.filter(([method]) => method === "storage.usage")).toHaveLength(2);
  });

  it("says services a first placement paused that didn't start again in the vault's sheets' one sentence", () => {
    expect(placeWords({ state: "finished", action: "place", restarted: false })).toEqual({
      text: `Vault created. The original files remain in your profile. ${NOT_RESTARTED}`,
      attention: true,
    });
    expect(placeWords({ state: "failed", action: "place", reason: "restart" })).toEqual({
      text: NOT_RESTARTED,
      attention: true,
    });
  });

  it("follows its own placement while main's picker and first question stand, before main says it runs", async () => {
    vi.useFakeTimers();
    try {
      const request = vi.fn().mockResolvedValue(UNBOUND);
      const client = { request } as unknown as FielddClient;
      let status: unknown = { state: "idle" };
      let answer: (value: unknown) => void = () => undefined;
      const door = vi.fn((asked: { action: string }) =>
        asked.action === "place"
          ? new Promise((resolve) => {
              answer = resolve;
            })
          : Promise.resolve(status),
      );
      setHost({ vaultMaintenance: door } as never);
      await render(
        createElement(
          FielddProvider,
          { client },
          createElement(StorageSettings, { onSubpage: () => undefined }),
        ),
      );
      await act(async () => button("Choose location…").click());
      expect(text()).toContain("Follow the prompts to select files and folders.");
      // main's status says nothing of it yet (its picker is open): the page keeps following
      await act(async () => vi.advanceTimersByTimeAsync(900));
      expect(text()).toContain("Follow the prompts to select files and folders.");
      status = { state: "running", action: "place", phase: "writing", cancellable: false };
      await act(async () => vi.advanceTimersByTimeAsync(900));
      expect(text()).toContain("Copying and verifying files. Keep both drives connected.");
      await act(async () => answer({ state: "finished", action: "place", restarted: true }));
      expect(text()).toContain("Vault created. The original files remain in your profile.");
    } finally {
      vi.useRealTimers();
    }
  });

  it("draws no Move…, Export… or Remove… where main has no vault door", async () => {
    const client = { request: vi.fn().mockResolvedValue(EVERYDAY) } as unknown as FielddClient;
    setHost({} as never);
    await render(
      createElement(
        FielddProvider,
        { client },
        createElement(StorageSettings, { onSubpage: () => undefined }),
      ),
    );
    expect(row("move")).toBeNull();
    expect(row("export")).toBeNull();
    expect(text()).not.toContain("All your data");
  });

  describe("Delete all data", () => {
    /** Settings → Storage beside the one host of the vault's sheets, on main's two doors. */
    async function deletePage(
      usage: StorageUsageResult,
      status: { state: string } = { state: "idle" },
      linked = false,
    ) {
      const client = { request: vi.fn().mockResolvedValue(usage) } as unknown as FielddClient;
      const deleteDoor = vi.fn(async (_asked: { action: string }) => status);
      const vaultDoor = vi.fn(async (asked: { action: string }) =>
        asked.action === "drives" ? { state: "drives", drives: [] } : { state: "idle" },
      );
      setHost({ deleteAllData: deleteDoor, vaultMaintenance: vaultDoor } as never);
      await render(
        createElement(
          Fragment,
          null,
          createElement(
            FielddProvider,
            { client },
            createElement(StorageSettings, { onSubpage: () => undefined, linked }),
          ),
          createElement(VaultSheets, { door: vaultDoor as unknown as VaultDoor }),
        ),
      );
      // main's answer to the row's one question, whether this Mac offers the act
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      return { deleteDoor };
    }
    const sheet = () => document.querySelector(".vf-delall-sheet");
    const sheetSize = (key: string) =>
      sheet()?.querySelector(`[data-part="${key}"] dd`)?.textContent ?? null;
    afterEach(async () => {
      await act(async () => closeVaultSheet());
    });

    it("the row opens the sheet, whose sizes are the ones the page's reading shows", async () => {
      const { deleteDoor } = await deletePage(EVERYDAY, { state: "idle" }, true);
      expect(deleteDoor).toHaveBeenCalledWith({ action: "status" });
      const model = storageModelOf(EVERYDAY, false);
      const bytes = {
        prefs: figureBytes(model.parts.prefs.figure),
        vault: figureBytes(model.parts.vault.figure),
        cache: figureBytes(model.parts.cache.figure),
      };
      const total = (bytes.prefs ?? 0) + (bytes.vault ?? 0) + (bytes.cache ?? 0);
      expect(row("delete")?.textContent).toContain(
        `Removes everything above, ${formatBytes(total)}. VibeField starts again from its welcome.`,
      );
      expect(sheet()).toBeNull();
      await act(async () => button("Delete…").click());
      expect(sheet()?.querySelector("h2")?.textContent).toBe("Delete all your VibeField data?");
      for (const key of ["prefs", "vault", "cache"] as const) {
        const said = formatBytes(bytes[key] ?? -1);
        expect(sheetSize(key), key).toBe(said);
        // the same figure the page's part says
        expect(part(key), key).toContain(said);
      }
      expect(sheetSize("total")).toBe(formatBytes(total));
      expect(sheet()?.textContent).toContain(
        `Export it first: a copy of your vault’s folder, about ${formatBytes(model.exportBytes ?? -1)}, that VibeField opens on any computer.`,
      );
      // linked to the person's devices: the sheet says this Mac stays listed; no move left an old copy
      expect(sheet()?.textContent).toContain(
        "This Mac stays listed among your devices in Tailscale",
      );
      expect(sheet()?.textContent).not.toContain("old copy");
      // Cancel closes it, and nothing was asked but where things stand
      await act(async () => button("Cancel", sheet() ?? container).click());
      expect(sheet()).toBeNull();
      expect(deleteDoor.mock.calls.map(([asked]) => asked.action)).not.toContain("delete");
    });

    it("Export first… closes the sheet and opens the Export sheet in its place", async () => {
      await deletePage(EVERYDAY);
      await act(async () => button("Delete…").click());
      await act(async () => button("Export first…", sheet() ?? container).click());
      expect(sheet()).toBeNull();
      expect(document.querySelector(".vf-vault-sheet__heading")?.textContent).toBe(
        "Export your data",
      );
    });

    it("after a move or an import, the old copy stays: said on the sheet, and counted by neither the row nor the sheet", async () => {
      await deletePage(MOVED);
      const model = storageModelOf(MOVED, false);
      const three =
        (figureBytes(model.parts.prefs.figure) ?? 0) +
        (figureBytes(model.parts.vault.figure) ?? 0) +
        (figureBytes(model.parts.cache.figure) ?? 0);
      expect(row("delete")?.textContent).toContain(
        `Removes everything above but the old copy, ${formatBytes(three)}. VibeField starts again from its welcome.`,
      );
      expect(row("delete")?.textContent).not.toContain("old copy included");
      await act(async () => button("Delete…").click());
      expect(sheetSize("total")).toBe(formatBytes(three));
      expect(sheet()?.querySelector(".vf-delall-stays")?.textContent).toContain(
        "The old copy of your vault stays where it is.",
      );
      expect(sheet()?.textContent).not.toContain("Tailscale");
    });

    it("draws no row where main has no door for it, or its door says this Mac does not offer it", async () => {
      await deletePage(EVERYDAY, { state: "unavailable" });
      expect(row("delete")).toBeNull();
      await act(async () => root.unmount());
      root = createRoot(container);
      const client = { request: vi.fn().mockResolvedValue(EVERYDAY) } as unknown as FielddClient;
      setHost({} as never);
      await render(
        createElement(
          FielddProvider,
          { client },
          createElement(StorageSettings, { onSubpage: () => undefined }),
        ),
      );
      expect(row("delete")).toBeNull();
      expect(text()).not.toContain("Delete all data");
    });
  });

  it("follows a placement still running after Settings opens again, and leaves the sheets' operations to them", async () => {
    const client = { request: vi.fn().mockResolvedValue(UNBOUND) } as unknown as FielddClient;
    setHost({
      vaultMaintenance: vi.fn().mockResolvedValue({
        state: "running",
        phase: "writing",
        action: "place",
        cancellable: false,
      }),
    } as never);
    await render(
      createElement(
        FielddProvider,
        { client },
        createElement(StorageSettings, { onSubpage: () => undefined }),
      ),
    );
    expect(text()).toContain("Copying and verifying files. Keep both drives connected.");
    // a move in main's status is the Move sheet's to say, never this page's
    await act(async () => root.unmount());
    root = createRoot(container);
    setHost({
      vaultMaintenance: vi.fn().mockResolvedValue({
        state: "running",
        phase: "writing",
        action: "move",
        cancellable: true,
      }),
    } as never);
    await render(
      createElement(
        FielddProvider,
        { client },
        createElement(StorageSettings, { onSubpage: () => undefined }),
      ),
    );
    expect(text()).not.toContain("Copying and verifying files");
  });
});

it("selects Storage from the shipping settings rail, with the page's own line", async () => {
  const onSelectPage = vi.fn();
  await render(
    createElement(SettingsDialog, {
      activePage: "storage",
      onSelectPage,
      onClose: noop,
      onUndo: noop,
      onRedo: noop,
      historyBusy: false,
      undoAvailable: false,
      redoAvailable: false,
      children: page(EVERYDAY),
    }),
  );
  const nav = container.querySelector<HTMLButtonElement>('button[aria-label="Storage settings"]');
  expect(nav?.getAttribute("aria-current")).toBe("page");
  expect(container.querySelector("h1")?.textContent).toBe("Storage");
  expect(text()).toContain("How much room VibeField takes, and what it's for.");
  await act(async () => nav?.click());
  expect(onSelectPage).toHaveBeenCalledWith("storage");
});

it("the catalog's plates stand every state on the shipping views, a part's page handing its head to the dialog", async () => {
  const said: Record<string, string> = {};
  for (const state of STORAGE_SETTINGS_STATES) {
    const onSubpage = vi.fn();
    await render(createElement(StorageSettingsPreview, { key: state, state, onSubpage }));
    said[state] = text();
    const head = onSubpage.mock.calls.at(-1)?.[0];
    expect(head?.title ?? null, state).toBe(
      { "app preferences": "App preferences", vault: "Vault", cache: "Cache" }[state as string] ??
        null,
    );
  }
  expect(said["every day"]).toContain("Move your vault to another drive");
  expect(said["space low"]).toContain("Macintosh HD is almost full: 1.8 GB free.");
  expect(said["after a move"]).toContain("+ 78.1 GB old copy");
  // the after-a-move face draws the old copy's row, in Move's place
  expect(said["after a move"]).toContain(
    "Remove your vault's old copyFrees 78.1 GB on Macintosh HD. Your vault moved to Studio SSD; nothing uses this copy.",
  );
  for (const face of Object.values(said)) expect(face).not.toMatch(/Back up…|Restore privately…/u);
  // the page's last row, as a Mac that can ask its owner draws it
  expect(said["every day"]).toContain("Delete all data");
  expect(said["drive away"]).toContain("Studio SSD isn't connected.");
  expect(said.measuring).toContain("Measuring…");
  expect(said["app preferences"]).toContain("Claude Code");
  // the vault's largest tile, History, as its tile draws it: by agent, the foot asking for a tick
  expect(said.vault).toContain("Run in VibeField");
  expect(said.vault).toContain("Tick what to clear");
  expect(said.cache).toContain("Clear cache, above, clears all five at once.");
});
