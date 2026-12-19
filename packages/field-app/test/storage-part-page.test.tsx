// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { StorageDetailResult, StorageUsageResult } from "@vibefield/contracts";
import type { FielddClient } from "@vibefield/fieldd-client";
import { FielddProvider } from "@vibefield/fieldd-client/react";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StorageSettings } from "../src/panels/StorageSettings";
import { StoragePartPageView } from "../src/panels/storage/StoragePartPage";
import { mapTileWords } from "../src/panels/storage/StorageTreemap";
import { NO_NAMES, tileRowsOf } from "../src/panels/storage/storage-detail";
import { storageModelOf } from "../src/panels/storage/storage-model";

// A part's own page (DESIGN.md §8 "Settings → Storage", Manage, 2026-12-19): its total and where it is, its treemap and
// a chip per tile (the keyboard's way in), the largest picked, and the picked tile's panel; rows from `storage.detail`
// named by the desktop's own doors; a list not measured says so.

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const here = dirname(fileURLToPath(import.meta.url));
const json = (name: string): unknown =>
  JSON.parse(readFileSync(join(here, "../../contracts/fixtures", `${name}.json`), "utf8"));
const EVERYDAY = StorageUsageResult.parse(json("storage-usage.valid"));
const AWAY = StorageUsageResult.parse(json("storage-usage.away"));
const PREFS = StorageDetailResult.parse(json("storage-detail.prefs"));
const VAULT = StorageDetailResult.parse(json("storage-detail.vault"));
const VAULT_UNMEASURED = StorageDetailResult.parse(json("storage-detail.vault-unmeasured"));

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
const render = (node: ReactElement) => act(async () => root.render(node));
const text = () => container.textContent ?? "";
const chips = () =>
  [...container.querySelectorAll(".vf-storage-chip")].map((chip) => chip.textContent);
const panel = () => container.querySelector("[data-storage-panel]");
function button(label: string) {
  const hit = Array.from(container.querySelectorAll("button")).find(
    (node) => node.textContent === label,
  );
  if (!hit) throw new Error(`Missing ${label}`);
  return hit;
}
const model = storageModelOf(EVERYDAY, false);

describe("the three pages", () => {
  it("App preferences: its total, where it is, a chip per tile largest first, the largest picked, its rows", async () => {
    await render(
      createElement(StoragePartPageView, {
        part: "prefs",
        model,
        picked: null,
        onPick: () => undefined,
        rows: tileRowsOf("prefs", PREFS, {
          ...NO_NAMES,
          profiles: new Map([
            ["work", "Work"],
            ["personal", "Personal"],
          ]),
        }),
      }),
    );
    expect(container.querySelector(".vf-storage-numeral")?.textContent).toBe("11.9GB");
    expect(text()).toContain(
      // until the export is built, a backup is what carries your setup
      "On Macintosh HD. It stays here when your vault moves; your setup goes with a backup.",
    );
    expect(chips()).toEqual([
      "Agents’ folders9.4 GB",
      "Browser data1.3 GB",
      "Your setup840 MB",
      "VibeField’s files370 MB",
    ]);
    expect(container.querySelector('[aria-pressed="true"]')?.textContent).toBe(
      "Agents’ folders9.4 GB",
    );
    expect(panel()?.textContent).toContain("Agents’ own folders9.4 GB");
    expect(panel()?.textContent).toContain(
      "Each agent’s sign-in, its settings, and the session files it keeps for itself.",
    );
    const rows = [...container.querySelectorAll(".vf-storage-panel__row")].map(
      (row) => row.textContent,
    );
    expect(rows).toEqual([
      "Claude CodeWork · Sign-in, settings and session files6.1 GB",
      "CodexWork · Sign-in, settings and session files2.2 GB",
      "Claude CodePersonal · Sign-in, settings and session files1.1 GB",
    ]);
    expect(panel()?.textContent).toContain(
      "They’re the agents’ own. VibeField reads their sessions into History and leaves the folders to them.",
    );
  });

  it("VibeField's own files say what they hold, and claim no more than that they are not cleared here", async () => {
    await render(
      createElement(StoragePartPageView, {
        part: "prefs",
        model,
        picked: "own",
        onPick: () => undefined,
        rows: tileRowsOf("prefs", PREFS, NO_NAMES),
      }),
    );
    expect(panel()?.textContent).toBe(
      "VibeField’s own files370 MBWhat VibeField keeps to run here, and files left over from before your vault or an earlier version.Not cleared from this page.",
    );
  });

  it("Your setup lists what it holds with counts, and is tagged as going with a backup", async () => {
    await render(
      createElement(StoragePartPageView, {
        part: "prefs",
        model,
        picked: "setup",
        onPick: () => undefined,
        rows: tileRowsOf("prefs", PREFS, NO_NAMES),
      }),
    );
    expect(panel()?.textContent).toContain("Your setupGoes with a backup840 MB");
    expect(panel()?.textContent).toContain("It goes with a backup.");
    expect(
      [...container.querySelectorAll(".vf-storage-panel__row")].map((row) => row.textContent),
    ).toEqual([
      "Spark folders6 folders610 MB",
      "Skills14 skills180 MB",
      "Settings and MCP servers1.4 MB",
      "Agent Profiles2 profiles48 KB",
      "Flow scripts3 scripts22 KB",
    ]);
  });

  it("Vault: its 30-day change, its tiles, a tile with a page of its own drawn whole, apps by their titles", async () => {
    const onPick = vi.fn();
    const rows = tileRowsOf("vault", VAULT, {
      ...NO_NAMES,
      apps: new Map([["01JF8Z3K7M2Q4R6T8V0W1X3Y5Z", "Sales dashboard"]]),
      boards: new Map([["01JF8Z4A1B2C3D4E5F6G7H8J9K", "Kyoto trip"]]),
    });
    await render(
      createElement(StoragePartPageView, {
        part: "vault",
        model,
        picked: null,
        onPick,
        rows,
        slots: { history: createElement("p", { id: "history-page" }, "History's own page") },
      }),
    );
    expect(container.querySelector(".vf-storage-numeral")?.textContent).toBe("52.0GB");
    expect(text()).toMatch(/On Studio SSD · up \d+(?:\.\d)? (?:MB|GB) since /u);
    expect(chips()).toEqual([
      "History36.0 GB",
      "Published15.0 GB",
      "Boards700 MB",
      "App data252 MB",
      "Sparks48 MB",
    ]);
    expect(container.querySelector("#history-page")?.textContent).toBe("History's own page");
    await act(async () => button("Published15.0 GB").click());
    expect(onPick).toHaveBeenCalledWith("published");
    await render(
      createElement(StoragePartPageView, {
        part: "vault",
        model,
        picked: "published",
        onPick,
        rows,
      }),
    );
    expect(
      [...container.querySelectorAll(".vf-storage-panel__row")].map((row) => row.textContent),
    ).toEqual(["Sales dashboard20 versions9.8 GB", "An app or page3 versions5.2 GB"]);
    await render(
      createElement(StoragePartPageView, { part: "vault", model, picked: "boards", onPick, rows }),
    );
    expect(
      [...container.querySelectorAll(".vf-storage-panel__row")].map((row) => row.textContent),
    ).toEqual([
      // each board by its own document, no picture count where none is known; their pictures on one row after them
      "Kyoto trip5.2 MB",
      "A board1.8 MB",
      "Pictures on your boards410 pictures, each kept once however many boards show it690 MB",
    ]);
  });

  it("Published: versions older than 30 days, one row over the list, asked once in the page, no size before", async () => {
    const older = {
      apps: 12,
      ready: true,
      asking: false,
      running: false,
      refused: null,
      pending: null,
      onAsk: vi.fn(),
      onConfirm: vi.fn(),
      onCancel: vi.fn(),
    };
    const props = {
      part: "vault" as const,
      model,
      picked: "published",
      onPick: () => undefined,
      rows: tileRowsOf("vault", VAULT, NO_NAMES),
    };
    await render(createElement(StoragePartPageView, { ...props, older }));
    const row = container.querySelector('[data-row="older"]');
    expect(row?.textContent).toBe(
      "Versions older than 30 daysIn 12 apps. Each keeps the version on show.Remove…",
    );
    await act(async () => button("Remove…").click());
    expect(older.onAsk).toHaveBeenCalledOnce();
    await render(
      createElement(StoragePartPageView, { ...props, older: { ...older, asking: true } }),
    );
    expect(container.querySelector('[role="alertdialog"]')?.textContent).toBe(
      "Remove versions older than 30 days?From 12 apps and pages. Each keeps the version on show and its newest version, so its link keeps working. A version removed can’t be shown again.RemoveCancel",
    );
    await act(async () => button("Remove").click());
    expect(older.onConfirm).toHaveBeenCalledOnce();
    // while the versions go, the pill says so in its own verb
    await render(
      createElement(StoragePartPageView, { ...props, older: { ...older, running: true } }),
    );
    expect(button("Removing…").disabled).toBe(true);
    // nothing old: no row; another tile: no row
    await render(createElement(StoragePartPageView, { ...props, older: { ...older, apps: 0 } }));
    expect(container.querySelector('[data-row="older"]')).toBeNull();
    await render(
      createElement(StoragePartPageView, { ...props, picked: "boards", older: { ...older } }),
    );
    expect(container.querySelector('[data-row="older"]')).toBeNull();
  });

  it("a list the detail leaves null says it was not measured; one still asked says counting", async () => {
    await render(
      createElement(StoragePartPageView, {
        part: "vault",
        model,
        picked: "published",
        onPick: () => undefined,
        rows: tileRowsOf("vault", VAULT_UNMEASURED, NO_NAMES),
      }),
    );
    expect(panel()?.textContent).toContain("Not measured yet.");
    await render(
      createElement(StoragePartPageView, {
        part: "prefs",
        model,
        picked: null,
        onPick: () => undefined,
        rows: tileRowsOf("prefs", null, NO_NAMES),
      }),
    );
    expect(panel()?.textContent).toContain("Counting…");
  });

  it("Cache: safe to clear, its five tiles hatched, each named", async () => {
    await render(
      createElement(StoragePartPageView, {
        part: "cache",
        model,
        picked: null,
        onPick: () => undefined,
      }),
    );
    expect(text()).toContain("Safe to clear: nothing you made is in it.");
    expect(chips()).toEqual([
      "Browser cache6.2 GB",
      "Previews1.9 GB",
      // a page made from History goes with the export it was made from
      "From History1.1 GB",
      "Logs620 MB",
      "Temporary320 MB",
    ]);
    expect(panel()?.textContent).toContain(
      "Browser cache6.2 GBPages, scripts and pictures your panes’ browsers keep to open sites faster. Sign-ins stay.",
    );
    // the two tiles' lines say what each holds now that History's copies count with the pages made from them
    const line = async (picked: string) => {
      await render(
        createElement(StoragePartPageView, {
          part: "cache",
          model,
          picked,
          onPick: () => undefined,
        }),
      );
      return panel()?.querySelector(".vf-storage-panel__line")?.textContent;
    };
    expect(await line("captured")).toBe(
      "Pages your agents made, and the copies taken from History to show them.",
    );
    expect(await line("temporary")).toBe("What History used while bringing sessions in.");
    // a clear removes the previews VibeField can draw again, and keeps the rest on purpose
    expect(await line("previews")).toBe(
      "Pictures of your apps, pages and boards. A clear removes the ones VibeField can draw again.",
    );
  });

  it("Cache: Clear cache at the head clears all; the picked tile's own press clears it alone", async () => {
    const onClearCache = vi.fn();
    await render(
      createElement(StoragePartPageView, {
        part: "cache",
        model,
        picked: "previews",
        onPick: () => undefined,
        onClearCache,
      }),
    );
    expect(panel()?.textContent).toContain("Clear cache, above, clears all five at once.");
    await act(async () => button("Clear previews").click());
    expect(onClearCache).toHaveBeenLastCalledWith("previews");
    await act(async () => button("Clear cache").click());
    expect(onClearCache).toHaveBeenLastCalledWith();
    await render(
      createElement(StoragePartPageView, {
        part: "cache",
        model,
        picked: "previews",
        onPick: () => undefined,
        onClearCache,
        clear: {
          state: "done",
          whole: false,
          freed: 1_900_000_000,
          said: [],
          anything: true,
          complete: true,
        },
      }),
    );
    expect(text()).toContain("Cleared just now: 1.9 GB back.");
  });

  it("Cache: a clear that cleared nothing never says cleared; it says why in the attention ink and the press stays", async () => {
    const said = ["Couldn’t clear previews now."];
    await render(
      createElement(StoragePartPageView, {
        part: "cache",
        model,
        picked: "previews",
        onPick: () => undefined,
        onClearCache: () => undefined,
        clear: { state: "done", whole: false, freed: 0, said, anything: false, complete: false },
      }),
    );
    expect(text()).not.toContain("Cleared");
    expect(text()).toContain("Safe to clear: nothing you made is in it.");
    const why = container.querySelector('.vf-storage-whole__line[data-tone="attention"]');
    expect(why?.textContent).toBe("Couldn’t clear previews now.");
    expect(button("Clear cache").disabled).toBe(false);
    expect(button("Clear previews").disabled).toBe(false);
  });

  it("Cache: while a reading runs, a clear waits for it", async () => {
    await render(
      createElement(StoragePartPageView, {
        part: "cache",
        model,
        picked: "previews",
        onPick: () => undefined,
        onClearCache: () => undefined,
        looking: true,
      }),
    );
    expect(button("Clear cache").disabled).toBe(true);
    expect(button("Clear previews").disabled).toBe(true);
  });

  it("with the vault's drive away, the vault's page is as last checked", async () => {
    await render(
      createElement(StoragePartPageView, {
        part: "vault",
        model: storageModelOf(AWAY, false),
        picked: null,
        onPick: () => undefined,
      }),
    );
    expect(text()).toContain("On Studio SSD, which isn’t connected: as last checked");
    expect(chips()[0]).toBe("History36.0 GB");
  });
});

describe("the map", () => {
  it("lays a tile per part where the map has width, the picked one ringed, and the map is for the pointer", async () => {
    const width = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
    Object.defineProperty(HTMLElement.prototype, "clientWidth", {
      configurable: true,
      get() {
        return (this as HTMLElement).classList.contains("vf-storage-map") ? 640 : 0;
      },
    });
    try {
      await render(
        createElement(StoragePartPageView, {
          part: "vault",
          model,
          picked: "boards",
          onPick: () => undefined,
        }),
      );
    } finally {
      if (width) Object.defineProperty(HTMLElement.prototype, "clientWidth", width);
    }
    const map = container.querySelector("[data-storage-map]");
    expect(map?.getAttribute("aria-hidden")).toBe("true");
    const tiles = [...container.querySelectorAll(".vf-storage-map__tile")];
    expect(tiles.map((tile) => tile.getAttribute("data-tile"))).toEqual([
      "history",
      "published",
      "boards",
      "appdata",
      "sparks",
    ]);
    expect(container.querySelector("[data-picked]")?.getAttribute("data-tile")).toBe("boards");
    expect(tiles[0]?.querySelector(".vf-storage-map__name")?.textContent).toBe("History");
  });

  it("says a tile's name and size where both fit, its short name or its size alone where less fits", () => {
    const tile = {
      key: "pub",
      name: "Published apps and pages",
      short: "Published",
      bytes: 19.8e9,
      partial: false,
    };
    expect(mapTileWords(tile, 300, 200, false)).toEqual({
      name: "Published apps and pages",
      size: "19.8 GB",
    });
    expect(mapTileWords(tile, 120, 200, false)).toEqual({ name: "Published", size: "19.8 GB" });
    expect(mapTileWords(tile, 120, 30, false)).toEqual({ name: null, size: "19.8 GB" });
    expect(mapTileWords(tile, 40, 200, false)).toEqual({ name: null, size: null });
    // a size the reading did not count whole says so on the map as everywhere
    expect(mapTileWords({ ...tile, partial: true }, 300, 200, false).size).toBe("at least 19.8 GB");
    expect(mapTileWords({ ...tile, bytes: 0, partial: true }, 300, 200, false).size).toBe(
      "Couldn’t measure",
    );
  });

  it("a part read only in part says at least in its chips and its panel, and Couldn't measure where it counted none", async () => {
    const partial = StorageUsageResult.parse({
      ...EVERYDAY,
      profile: {
        ...EVERYDAY.profile!,
        partial: true,
        categories: EVERYDAY.profile!.categories.map((row) =>
          row.kind === "agents"
            ? { ...row, partial: true }
            : row.kind === "setup"
              ? { ...row, bytes: 0, partial: true }
              : row,
        ),
      },
    });
    await render(
      createElement(StoragePartPageView, {
        part: "prefs",
        model: storageModelOf(partial, false),
        picked: "setup",
        onPick: () => undefined,
      }),
    );
    expect(chips()).toContain("Agents’ foldersat least 9.4 GB");
    expect(chips()).toContain("Your setupCouldn’t measure");
    expect(chips().join(" ")).not.toMatch(/(?<![\d.])0 (?:bytes|KB|MB|GB)\b/u);
    expect(panel()?.querySelector(".vf-storage-panel__size")?.textContent).toBe("Couldn’t measure");
  });

  it("a half of a tile the detail did not measure says so in one quiet row after the rest", () => {
    const half = StorageDetailResult.parse({ ...VAULT, appData: null, pictures: null });
    const rows = tileRowsOf("vault", half, NO_NAMES);
    const said = (key: string) => {
      const list = rows[key];
      if (list === undefined || list === "counting" || list === "unmeasured") throw new Error(key);
      return list.map((row) => (row.quiet ? `(${row.line})` : row.name));
    };
    expect(said("appdata")).toEqual(["A plugin", "(Apps: not measured yet.)"]);
    expect(said("boards")).toEqual(["A board", "A board", "(Pictures: not measured yet.)"]);
  });
});

describe("the controller", () => {
  it("Manage opens the part's page, hands its head to the dialog, asks its detail once, and Back returns", async () => {
    const request = vi.fn(async (method: string) => {
      if (method === "storage.usage") return EVERYDAY;
      if (method === "storage.detail") return PREFS;
      throw new Error(`no ${method}`);
    });
    const onSubpage = vi.fn();
    const client = { request } as unknown as FielddClient;
    await render(
      createElement(FielddProvider, { client }, createElement(StorageSettings, { onSubpage })),
    );
    const manage = container.querySelector<HTMLButtonElement>(
      '[data-storage-part="prefs"] .vf-storage-part__act button',
    );
    await act(async () => manage?.click());
    expect(request).toHaveBeenCalledWith(
      "storage.detail",
      { part: "prefs" },
      { timeoutMs: 180000 },
    );
    const head = onSubpage.mock.calls.at(-1)?.[0];
    expect(head).toMatchObject({
      title: "App preferences",
      description:
        "Your settings and sign-ins, and the files your agents keep for themselves. It stays on this Mac.",
      backLabel: "Back to Storage",
    });
    expect(container.querySelectorAll(".vf-storage-panel__row")).toHaveLength(3);
    // the focus is on the part's page's head, and Back returns it to that part's Manage
    expect(document.activeElement?.getAttribute("aria-label")).toBe("App preferences");
    await act(async () => head.onBack());
    expect(onSubpage).toHaveBeenLastCalledWith(null);
    expect(container.querySelector("[data-storage-part]")).not.toBeNull();
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Manage App preferences");
  });

  it("a detail door that does not answer leaves its lists not measured, never empty", async () => {
    const request = vi.fn(async (method: string) => {
      if (method === "storage.usage") return EVERYDAY;
      throw new Error(`no ${method}`);
    });
    const client = { request } as unknown as FielddClient;
    await render(
      createElement(
        FielddProvider,
        { client },
        createElement(StorageSettings, { onSubpage: () => undefined }),
      ),
    );
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>(
          '[data-storage-part="prefs"] .vf-storage-part__act button',
        )
        ?.click(),
    );
    expect(panel()?.textContent).toContain("Not measured yet.");
  });
});
