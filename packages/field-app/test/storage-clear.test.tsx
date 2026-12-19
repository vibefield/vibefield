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
    // temporary files could not be cleared now: they freed nothing, so the rest's figure stands
    expect(outcome).toEqual({
      freed: 6_200_000_000 + 1_900_000_000 + 880_000_000,
      inUse: ["browser", "captured"],
      notNow: ["temporary"],
      anything: true,
    });
    expect(cacheClearWords(outcome)).toEqual([
      // most of what stays is kept on purpose, not in use: the sentence says VibeField still needs it, and names it
      "VibeField still needs some of it, so it stayed: the graphics cache of browsers open now and pages from History.",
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
    expect(outcome).toEqual({ freed: 8_700_000_000, inUse: [], notNow: [], anything: true });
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
    // nothing cleared: nothing freed, and it is never said cleared
    expect(outcome).toEqual({
      freed: 0,
      inUse: [],
      notNow: ["browser", "previews", "captured", "temporary", "logs"],
      anything: false,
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
    expect(outcome).toEqual({ freed: 0, inUse: [], notNow: [], anything: true });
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

  /** fieldd as the page asks it: each `storage.usage` waits until the test answers it, in order */
  function fieldd() {
    const readings: ((value: unknown) => void)[] = [];
    let clearDone: (() => void) | null = null;
    const request = vi.fn((method: string) => {
      if (method === "storage.usage")
        return new Promise((resolve) => {
          readings.push(resolve);
        });
      if (method === "storage.cache.clear")
        return new Promise((resolve) => {
          clearDone = () =>
            resolve({
              cleared: [
                { kind: "previews", state: "cleared", freed: 1_900_000_000 },
                { kind: "captured-pages", state: "cleared", freed: 1_100_000_000 },
                { kind: "temporary", state: "partly", freed: 300_000_000 },
                { kind: "diagnostics", state: "cleared", freed: 620_000_000 },
              ],
            });
        });
      return Promise.reject(new Error(`no ${method}`));
    });
    return {
      request,
      answer: (index: number) => act(async () => readings[index]?.(EVERYDAY)),
      finishClear: () => act(async () => clearDone?.()),
      asked: () => readings.length,
    };
  }
  const mount = async (request: ReturnType<typeof vi.fn>) => {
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
  };
  const row = () => container.querySelector('[data-storage-act="cache"]')?.textContent ?? "";

  it("Clear cache clears in one press and says what came back until the reading taken after it", async () => {
    const daemon = fieldd();
    await mount(daemon.request);
    await daemon.answer(0);
    expect(row()).toContain("Frees 10.1 GB.");
    await act(async () => button("Clear cache").click());
    await daemon.finishClear();
    expect(row()).toContain(
      "Cleared just now: 10.1 GB back. VibeField still needs some of it, so it stayed: temporary files. The cache fills again as you work.",
    );
    // something stayed in use: the press stays beside the words
    expect(button("Clear cache")).toBeTruthy();
    expect(daemon.asked()).toBe(2);
    // the reading taken after the clear ends what it said
    await daemon.answer(1);
    expect(row()).not.toContain("Cleared just now");
    expect(row()).toContain("Frees 10.1 GB.");
  });

  it("a reading under way when a clear ends began before it: the page waits for it and asks again", async () => {
    const daemon = fieldd();
    await mount(daemon.request);
    await daemon.answer(0);
    await act(async () => button("Clear cache").click());
    // Look again while the clear runs: a reading that began before the clear ended
    await act(async () => button("Look again").click());
    expect(daemon.asked()).toBe(2);
    await daemon.finishClear();
    // no second reading joins the one in flight
    expect(daemon.asked()).toBe(2);
    await daemon.answer(1);
    // that reading is not the one after the clear: what it said stands, and the page asks again
    expect(row()).toContain("Cleared just now: 10.1 GB back.");
    expect(daemon.asked()).toBe(3);
    await daemon.answer(2);
    expect(row()).not.toContain("Cleared just now");
  });
});
