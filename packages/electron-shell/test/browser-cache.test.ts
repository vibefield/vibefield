import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import {
  BrowserCache,
  type RestingCaches,
  restingCachesOnDisk,
} from "../src/main/live-surfaces/browser-cache";

// Settings → Storage's browser cache (DESIGN.md §8, 2026-12-19): an open session is cleared through itself (HTTP and
// code caches), a profile with no session open in this run has its cache folders removed by main, and nothing else of
// a profile is touched.

function profile(bytes = 4000) {
  return {
    getCacheSize: vi.fn(async () => bytes),
    clearCache: vi.fn(async () => {
      bytes = 0;
    }),
    clearCodeCaches: vi.fn(async () => undefined),
    clearStorageData: vi.fn(),
    clearAuthCache: vi.fn(),
    cookies: { flushStore: vi.fn() },
    reload: vi.fn(),
  };
}

/** Resting profiles' cache folders, by path: their sizes, removed by `remove`. */
function folders(sizes: Record<string, number> = {}) {
  const bytes = new Map(Object.entries(sizes));
  return {
    size: vi.fn(async (path: string) => bytes.get(path) ?? 0),
    remove: vi.fn(async (path: string) => {
      bytes.set(path, 0);
    }),
  } satisfies RestingCaches;
}

const here = () => true;
async function preview(owner: BrowserCache) {
  const plan = await owner.request(1, { action: "preview" }, here);
  if (plan.state !== "ready") throw new Error(plan.state);
  return plan;
}

it("clears open sessions through themselves and resting profiles' folders, the user's known profiles only, and remeasures", async () => {
  const held = profile(),
    removed = profile();
  const resting = folders({ "not-opened": 1000 });
  const owner = new BrowserCache(() => ["current", "not-opened", "alias"], resting);
  owner.opened("current", held);
  owner.opened("alias", held);
  owner.opened("removed", removed);
  const plan = await preview(owner);
  expect(plan).toMatchObject({ bytes: 5000, profiles: 2 });
  expect(held.clearCache).not.toHaveBeenCalled();
  expect(resting.remove).not.toHaveBeenCalled();
  const confirm = { action: "clear", nonce: plan.nonce } as const;
  expect(await owner.request(2, confirm, here)).toEqual({ state: "stale" });
  expect(await owner.request(1, confirm, here)).toEqual({
    state: "finished",
    before: 5000,
    after: 0,
    profiles: 2,
    cleared: 2,
    open: 1,
  });
  expect(await owner.request(1, confirm, here)).toEqual({ state: "stale" });
  expect(held.clearCache).toHaveBeenCalledOnce();
  expect(held.clearCodeCaches).toHaveBeenCalledOnce();
  expect(resting.remove.mock.calls).toEqual([["not-opened"]]);
  expect(removed.getCacheSize).not.toHaveBeenCalled();
  for (const op of [
    removed.clearCache,
    removed.clearCodeCaches,
    held.clearAuthCache,
    held.clearStorageData,
    held.cookies.flushStore,
    held.reload,
  ])
    expect(op).not.toHaveBeenCalled();
});

it("revokes cancelled, replaced, expired or detached previews before mutation", async () => {
  let now = 0;
  const cache = profile(),
    replacement = profile();
  const resting = folders();
  const owner = new BrowserCache(
    () => ["active"],
    resting,
    () => now,
  );
  owner.opened("active", cache);
  const first = await preview(owner);
  expect(await owner.request(1, { action: "cancel", nonce: first.nonce }, here)).toEqual({
    state: "cancelled",
  });
  expect(await owner.request(1, { action: "clear", nonce: first.nonce }, here)).toEqual({
    state: "stale",
  });
  const timed = await preview(owner);
  now = 120000;
  expect(await owner.request(1, { action: "clear", nonce: timed.nonce }, here)).toEqual({
    state: "stale",
  });
  const third = await preview(owner);
  owner.opened("active", replacement);
  expect(await owner.request(1, { action: "clear", nonce: third.nonce }, here)).toEqual({
    state: "stale",
  });
  const final = await preview(owner);
  owner.dispose();
  expect(await owner.request(1, { action: "clear", nonce: final.nonce }, here)).toEqual({
    state: "stale",
  });
  expect(cache.clearCache).not.toHaveBeenCalled();
  expect(replacement.clearCache).not.toHaveBeenCalled();
  expect(resting.remove).not.toHaveBeenCalled();
});

it("leaves a resting profile's folders alone once a session opens it, before or during the clear", async () => {
  const resting = folders({ quiet: 2000, later: 3000 });
  const owner = new BrowserCache(() => ["quiet", "later"], resting);
  const before = await preview(owner);
  owner.opened("later", profile());
  expect(await owner.request(1, { action: "clear", nonce: before.nonce }, here)).toEqual({
    state: "stale",
  });
  expect(resting.remove).not.toHaveBeenCalled();

  const second = new BrowserCache(() => ["quiet", "later"], resting);
  const plan = await preview(second);
  resting.remove.mockImplementationOnce(async () => {
    second.opened("later", profile());
  });
  expect(await second.request(1, { action: "clear", nonce: plan.nonce }, here)).toEqual({
    state: "finished",
    profiles: 2,
    cleared: 1,
    open: 0,
    before: 5000,
    after: null,
  });
  expect(resting.remove.mock.calls).toEqual([["quiet"]]);
});

it("stops an in-flight clear on user change and refuses a second concurrent clear", async () => {
  const a = profile(),
    b = profile();
  const owner = new BrowserCache(() => ["a", "b"], folders());
  owner.opened("a", a);
  owner.opened("b", b);
  const plan = await preview(owner);
  const confirm = { action: "clear", nonce: plan.nonce } as const;
  let active = true;
  a.clearCache.mockImplementationOnce(async () => {
    active = false;
  });
  const changed = owner.request(1, confirm, () => active);
  expect(await owner.request(1, confirm, here)).toEqual({ state: "busy" });
  expect(await changed).toEqual({
    state: "finished",
    profiles: 2,
    cleared: 1,
    open: 2,
    before: 8000,
    after: null,
  });
  expect(b.clearCache).not.toHaveBeenCalled();
});

it("treats unavailable sizes as unknown and reports partial failure with the actual remaining size", async () => {
  const a = profile(),
    b = profile();
  const owner = new BrowserCache(() => ["a", "b"], folders());
  expect(await owner.request(1, { action: "preview" }, here)).toEqual({ state: "empty" });
  owner.opened("a", a);
  owner.opened("b", b);
  a.getCacheSize.mockResolvedValueOnce(-1);
  expect(await owner.request(1, { action: "preview" }, here)).toEqual({ state: "unavailable" });
  const plan = await preview(owner);
  b.clearCache.mockRejectedValueOnce(new Error("private path"));
  expect(await owner.request(1, { action: "clear", nonce: plan.nonce }, here)).toEqual({
    state: "finished",
    profiles: 2,
    cleared: 1,
    open: 2,
    before: 8000,
    after: 4000,
  });
});

const made: string[] = [];
afterEach(async () => {
  for (const dir of made.splice(0)) await rm(dir, { recursive: true, force: true });
});

it("on disk: measures and removes exactly the three cache folders, never cookies, sign-ins or site data", async () => {
  const dir = await mkdtemp(join(tmpdir(), "vf-browser-cache-"));
  made.push(dir);
  for (const folder of ["Cache", "Code Cache", "GPUCache", "Local Storage", "IndexedDB"])
    await mkdir(join(dir, folder, "inner"), { recursive: true });
  await writeFile(join(dir, "Cache", "inner", "a"), "x".repeat(100));
  await writeFile(join(dir, "Code Cache", "b"), "x".repeat(20));
  await writeFile(join(dir, "GPUCache", "c"), "x".repeat(3));
  await writeFile(join(dir, "Cookies"), "kept");
  await writeFile(join(dir, "Local Storage", "inner", "d"), "kept");
  expect(await restingCachesOnDisk.size(dir)).toBe(123);
  await restingCachesOnDisk.remove(dir);
  expect((await readdir(dir)).sort()).toEqual(["Cookies", "IndexedDB", "Local Storage"]);
  expect(await restingCachesOnDisk.size(dir)).toBe(0);
  expect(await restingCachesOnDisk.size(join(dir, "missing"))).toBe(0);
});
