// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  type BrowserCacheRequest,
  type BrowserCacheResult,
  StorageUsageResult,
} from "@vibefield/contracts";
import type { FielddClient } from "@vibefield/fieldd-client";
import { FielddProvider } from "@vibefield/fieldd-client/react";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cacheClearWords, clearCache } from "../src/frame/storage-clear";
import { setHost } from "../src/host";
import { StorageSettings } from "../src/panels/StorageSettings";

// Clear cache, one press (DESIGN.md §8 "Settings → Storage", 2026-12-19): fieldd clears its four kinds, main every
// browser profile's cache through its preview and its nonce; what it freed is said, and what stayed in use, and what
// could not be cleared now. A tile's own press clears that tile alone. Nothing names a path.

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const here = dirname(fileURLToPath(import.meta.url));
const json = (name: string): unknown =>
  JSON.parse(readFileSync(join(here, "../../contracts/fixtures", `${name}.json`), "utf8"));
const EVERYDAY = StorageUsageResult.parse(json("storage-usage.valid"));
const CLEARED = json("storage-cache-clear.valid");
const NONCE = "4f10dd4b-e0d4-43b3-830f-bcf9a644c8d8";

function browserDoor(finished: Partial<Extract<BrowserCacheResult, { state: "finished" }>> = {}) {
  return vi.fn(async (request: BrowserCacheRequest): Promise<BrowserCacheResult> => {
    if (request.action === "preview")
      return { state: "ready", nonce: NONCE, profiles: 2, bytes: 6_200_000_000 };
    return {
      state: "finished",
      profiles: 2,
      cleared: 2,
      open: 0,
      before: 6_200_000_000,
      after: 0,
      ...finished,
    };
  });
}

describe("clearCache", () => {
  it("clears fieldd's four kinds and every browser profile at once, and says what stayed", async () => {
    const request = vi.fn(async () => CLEARED);
    const browser = browserDoor({ open: 1 });
    const outcome = await clearCache({ request } as unknown as FielddClient, browser);
    expect(request).toHaveBeenCalledExactlyOnceWith(
      "storage.cache.clear",
      { kinds: ["previews", "captured-pages", "temporary", "diagnostics"] },
      { timeoutMs: 120000 },
    );
    expect(browser.mock.calls).toEqual([
      [{ action: "preview" }],
      [{ action: "clear", nonce: NONCE }],
    ]);
    // temporary files could not be counted, so the whole is not said as a figure
    expect(outcome).toEqual({ freed: null, inUse: ["browser", "captured"], notNow: ["temporary"] });
    expect(cacheClearWords(outcome)).toEqual([
      "Some of it is in use and stayed: the graphics cache of browsers open now and pages from History.",
      "Couldn’t clear temporary files now.",
    ]);
  });

  it("adds what each owner freed when every one counts it", async () => {
    const request = vi.fn(async () => ({
      cleared: [
        { kind: "previews", state: "cleared", freed: 1_900_000_000 },
        { kind: "diagnostics", state: "cleared", freed: 600_000_000 },
      ],
    }));
    const outcome = await clearCache({ request } as unknown as FielddClient, browserDoor(), [
      "browser",
      "previews",
      "logs",
    ]);
    expect(outcome).toEqual({ freed: 8_700_000_000, inUse: [], notNow: [] });
    expect(cacheClearWords(outcome)).toEqual([]);
  });

  it("a tile's own press clears that tile alone", async () => {
    const request = vi.fn(async () => ({
      cleared: [{ kind: "previews", state: "cleared", freed: 10 }],
    }));
    const browser = browserDoor();
    await clearCache({ request } as unknown as FielddClient, browser, ["previews"]);
    expect(request).toHaveBeenCalledWith(
      "storage.cache.clear",
      { kinds: ["previews"] },
      { timeoutMs: 120000 },
    );
    expect(browser).not.toHaveBeenCalled();
    const fieldd = vi.fn();
    await clearCache({ request: fieldd } as unknown as FielddClient, browser, ["browser"]);
    expect(fieldd).not.toHaveBeenCalled();
    expect(browser).toHaveBeenCalledTimes(2);
  });

  it("a door that does not answer, a stale preview, or no browser door: not cleared now, never said cleared", async () => {
    const refused = vi.fn(async () => {
      throw new Error("no door");
    });
    const stale = vi.fn(async (): Promise<BrowserCacheResult> => ({ state: "stale" }));
    const outcome = await clearCache({ request: refused } as unknown as FielddClient, stale);
    expect(outcome).toEqual({
      freed: null,
      inUse: [],
      notNow: ["browser", "previews", "captured", "temporary", "logs"],
    });
    expect(cacheClearWords(outcome)).toEqual([
      "Couldn’t clear the browser cache, previews, pages from History, temporary files and logs and reports now.",
    ]);
    expect(
      (await clearCache({ request: refused } as unknown as FielddClient, undefined, ["browser"]))
        .notNow,
    ).toEqual(["browser"]);
  });

  it("an empty browser cache frees nothing and asks nothing more", async () => {
    const empty = vi.fn(async (): Promise<BrowserCacheResult> => ({ state: "empty" }));
    const outcome = await clearCache({ request: vi.fn() } as unknown as FielddClient, empty, [
      "browser",
    ]);
    expect(outcome).toEqual({ freed: 0, inUse: [], notNow: [] });
    expect(empty).toHaveBeenCalledOnce();
  });
});

describe("the page's press", () => {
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
  const button = (label: string) => {
    const hit = Array.from(container.querySelectorAll("button")).find(
      (node) => node.textContent === label,
    );
    if (!hit) throw new Error(`Missing ${label}`);
    return hit;
  };

  it("Clear cache clears in one press, says what came back, and the page reads again", async () => {
    const request = vi.fn(async (method: string) => {
      if (method === "storage.usage") return EVERYDAY;
      if (method === "storage.cache.clear")
        return {
          cleared: [
            { kind: "previews", state: "cleared", freed: 1_900_000_000 },
            { kind: "captured-pages", state: "cleared", freed: 1_100_000_000 },
            { kind: "temporary", state: "partly", freed: 300_000_000 },
            { kind: "diagnostics", state: "cleared", freed: 620_000_000 },
          ],
        };
      throw new Error(`no ${method}`);
    });
    setHost({ browserCache: browserDoor() } as never);
    await act(async () =>
      root.render(
        createElement(
          FielddProvider,
          { client: { request } as unknown as FielddClient },
          createElement(StorageSettings, { onSubpage: () => undefined }),
        ),
      ),
    );
    const row = () => container.querySelector('[data-storage-act="cache"]')?.textContent ?? "";
    expect(row()).toContain("Frees 10.1 GB.");
    await act(async () => button("Clear cache").click());
    expect(row()).toContain(
      "Cleared just now: 10.1 GB back. Some of it is in use and stayed: temporary files. The cache fills again as you work.",
    );
    expect(row()).toContain("Cleared");
    expect(request.mock.calls.filter(([method]) => method === "storage.usage")).toHaveLength(2);
  });
});
