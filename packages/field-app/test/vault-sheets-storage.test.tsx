// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { StorageUsageResult, VaultResult } from "@vibefield/contracts";
import type { FielddClient } from "@vibefield/fieldd-client";
import { FielddProvider } from "@vibefield/fieldd-client/react";
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FIXTURE_DRIVES, FIXTURE_MOVED } from "../src/design-system/vault-sheets-fixtures";
import { setHost } from "../src/host";
import { StorageSettings } from "../src/panels/StorageSettings";
import {
  closeVaultSheet,
  type VaultDoor,
  VaultSheets,
} from "../src/panels/vault-sheets/VaultSheets";

// The vault's sheets opened from Settings → Storage (track VS, 2026-12-19; DESIGN.md §8 "The vault's sheets", Move's
// Review): what the page hands Move is what a move copies, the vault's whole folder as the reading measured the vault's
// side, every kind, the cache areas the page draws under Cache included, so Review and Choose agree with main's own
// check.

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const here = dirname(fileURLToPath(import.meta.url));
/** The page's everyday reading: its vault's side holds History's pages and exports and the working files (cache
 * kinds, 1.426 GB of its 53.426 GB). */
const reading = (name: string): StorageUsageResult =>
  StorageUsageResult.parse(
    JSON.parse(
      readFileSync(join(here, `../../contracts/fixtures/storage-usage.${name}.json`), "utf8"),
    ),
  );
const EVERYDAY = reading("valid");
/** After a move: the reading keeps the old copy (`retained`, 51.8 GB on Macintosh HD). */
const MOVED = reading("moved");

/** The page and the one sheets host beside it, over a reading and a door that answers as main does. */
async function mount(root: Root, usage: StorageUsageResult, door: VaultDoor): Promise<void> {
  const client = { request: vi.fn().mockResolvedValue(usage) } as unknown as FielddClient;
  setHost({ vaultMaintenance: door } as never);
  await act(async () =>
    root.render(
      createElement(
        Fragment,
        null,
        createElement(
          FielddProvider,
          { client },
          createElement(StorageSettings, { onSubpage: () => undefined }),
        ),
        createElement(VaultSheets, { door }),
      ),
    ),
  );
}

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => closeVaultSheet());
  await act(async () => root.unmount());
  container.remove();
  setHost(null as never);
});

const sheet = (): HTMLElement | null => document.querySelector(".vf-vault-sheet__card");
function press(label: string, scope: ParentNode): Promise<void> {
  const found = [...scope.querySelectorAll("button")].find((entry) => entry.textContent === label);
  if (found === undefined) throw new Error(`no ${label}`);
  return act(async () => found.click());
}

describe("Move, opened from Settings → Storage", () => {
  it("says one figure for what a move copies on the page's row, Review and Done; the old copy's row, the reading's", async () => {
    // the vault on this Mac's own drive, where the page's Move row says what a move frees here
    const together = StorageUsageResult.parse({
      ...EVERYDAY,
      volumes: [{ ...EVERYDAY.volumes[0], holds: "both" }],
    });
    const drives = VaultResult.parse({ state: "drives", drives: [...FIXTURE_DRIVES] });
    // main's own figure for the copy it left (78.1 GB) is not the page's: Done says the page's, as Review did
    const door = vi.fn(async (asked: { action: string }) =>
      asked.action === "drives"
        ? drives
        : asked.action === "move"
          ? FIXTURE_MOVED
          : { state: "idle" },
    ) as unknown as VaultDoor;
    await mount(root, together, door);
    expect(container.querySelector('[data-storage-act="move"]')?.textContent).toContain(
      "Frees 53.4 GB on this Mac.",
    );
    await press("Move…", container);
    await press("Continue", sheet() ?? container);
    expect(sheet()?.querySelector("h2")?.textContent).toBe("Move 53.4 GB to Studio SSD?");
    expect(sheet()?.textContent).toContain("To copy53.4 GB");
    await press("Pause and move", sheet() ?? container);
    expect(sheet()?.querySelector("h2")?.textContent).toBe("Your vault is on Studio SSD");
    expect(sheet()?.textContent).toContain("The old copy is still on Macintosh HD: 53.4 GB.");
    await act(async () => closeVaultSheet());
    // after the move, the old copy's row says the size the reading has for that copy
    await act(async () => root.unmount());
    root = createRoot(container);
    await mount(root, MOVED, door);
    expect(container.querySelector('[data-storage-act="old"]')?.textContent).toContain(
      "Frees 51.8 GB on Macintosh HD.",
    );
  });

  it("is told what a move copies: the vault's side whole, its cache kinds with it", async () => {
    const vault = EVERYDAY.vault;
    if (vault === null || vault === undefined) throw new Error("the fixture binds a vault");
    const cacheKinds = vault.categories.filter((row) =>
      ["captured-pages", "history-exports", "temporary"].includes(row.kind),
    );
    // the reading this test stands on: a vault side with cache kinds in it
    expect(cacheKinds.reduce((sum, row) => sum + row.bytes, 0)).toBe(1_426_000_000);
    expect(vault.bytes).toBe(53_426_000_000);
    const request = vi.fn().mockResolvedValue(EVERYDAY);
    const client = { request } as unknown as FielddClient;
    // a drive with room for the vault's part (52.0 GB) and not for the whole folder (53.4 GB)
    const tight = {
      ref: "d0tgt001",
      name: "Tight Disk",
      internal: false,
      free: 53_000_000_000,
      total: 64_000_000_000,
      vault: false,
      format: "APFS",
    };
    const drives = VaultResult.parse({ state: "drives", drives: [...FIXTURE_DRIVES, tight] });
    const door = vi.fn(async (asked: { action: string }) =>
      asked.action === "drives" ? drives : { state: "idle" },
    );
    setHost({ vaultMaintenance: door } as never);
    await act(async () =>
      root.render(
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
      ),
    );
    await press("Move…", container);
    const card = sheet();
    if (card === null) throw new Error("no sheet");
    // Choose's room check: the whole folder does not fit on Tight Disk
    const row = [...card.querySelectorAll(".vf-vault-sheet__drive")].find((entry) =>
      entry.textContent?.includes("Tight Disk"),
    );
    expect(row?.textContent).toContain("Not enough room");
    await press("Continue", card);
    expect(sheet()?.querySelector("h2")?.textContent).toBe("Move 53.4 GB to Studio SSD?");
    const rows = [...(sheet()?.querySelectorAll("dt, dd") ?? [])].map((entry) => entry.textContent);
    expect(rows.join(" ")).toContain("To copy 53.4 GB");
    expect(rows.join(" ")).toContain("Studio SSD after 358.6 GB free");
  });
});
