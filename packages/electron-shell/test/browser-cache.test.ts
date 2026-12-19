import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import {
  BrowserCache,
  ProfileSessions,
  type RestingCaches,
  restingCachesUnder,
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
  const sessions = new ProfileSessions();
  const owner = new BrowserCache(() => ["current", "not-opened", "alias"], resting, sessions);
  sessions.made("current", held);
  sessions.made("alias", held);
  sessions.made("removed", removed);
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
  const sessions = new ProfileSessions();
  const owner = new BrowserCache(
    () => ["active"],
    resting,
    sessions,
    () => now,
  );
  sessions.made("active", cache);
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
  sessions.made("active", replacement);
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
  const sessions = new ProfileSessions();
  const owner = new BrowserCache(() => ["quiet", "later"], resting, sessions);
  const before = await preview(owner);
  sessions.made("later", profile());
  expect(await owner.request(1, { action: "clear", nonce: before.nonce }, here)).toEqual({
    state: "stale",
  });
  expect(resting.remove).not.toHaveBeenCalled();

  const later = new ProfileSessions();
  const second = new BrowserCache(() => ["quiet", "later"], resting, later);
  const plan = await preview(second);
  resting.remove.mockImplementationOnce(async () => {
    later.made("later", profile());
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
  const sessions = new ProfileSessions();
  const owner = new BrowserCache(() => ["a", "b"], folders(), sessions);
  sessions.made("a", a);
  sessions.made("b", b);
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
  const sessions = new ProfileSessions();
  const owner = new BrowserCache(() => ["a", "b"], folders(), sessions);
  expect(await owner.request(1, { action: "preview" }, here)).toEqual({ state: "empty" });
  sessions.made("a", a);
  sessions.made("b", b);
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
  const user = await mkdtemp(join(tmpdir(), "vf-browser-cache-"));
  made.push(user);
  const root = join(user, "browser", "profiles");
  const dir = join(root, "a".repeat(40));
  for (const folder of ["Cache", "Code Cache", "GPUCache", "Local Storage", "IndexedDB"])
    await mkdir(join(dir, folder, "inner"), { recursive: true });
  await writeFile(join(dir, "Cache", "inner", "a"), "x".repeat(100));
  await writeFile(join(dir, "Code Cache", "b"), "x".repeat(20));
  await writeFile(join(dir, "GPUCache", "c"), "x".repeat(3));
  await writeFile(join(dir, "Cookies"), "kept");
  await writeFile(join(dir, "Local Storage", "inner", "d"), "kept");
  const disk = restingCachesUnder(root);
  expect(await disk.size(dir)).toBe(123);
  await disk.remove(dir);
  expect((await readdir(dir)).sort()).toEqual(["Cookies", "IndexedDB", "Local Storage"]);
  expect(await disk.size(dir)).toBe(0);
  expect(await disk.size(join(root, "missing"))).toBe(0);
});

it("on disk: a profile folder that is a link, or a profiles' root reached through one, is neither measured nor removed", async () => {
  const user = await mkdtemp(join(tmpdir(), "vf-browser-cache-"));
  const elsewhere = await mkdtemp(join(tmpdir(), "vf-browser-cache-elsewhere-"));
  made.push(user, elsewhere);
  await mkdir(join(elsewhere, "Cache"), { recursive: true });
  await writeFile(join(elsewhere, "Cache", "kept"), "x".repeat(50));
  const root = join(user, "browser", "profiles");
  await mkdir(root, { recursive: true });
  const linked = join(root, "b".repeat(40));
  await symlink(elsewhere, linked);
  const disk = restingCachesUnder(root);
  expect(await disk.size(linked)).toBe(0);
  await expect(disk.remove(linked)).rejects.toThrow();
  expect(await readdir(join(elsewhere, "Cache"))).toEqual(["kept"]);
  // a folder outside the profiles' root, named as if under it, is refused the same way
  expect(await disk.size(join(elsewhere))).toBe(0);
  await expect(disk.remove(elsewhere)).rejects.toThrow();
  // the profiles' root itself a link out of the user's root
  const other = await mkdtemp(join(tmpdir(), "vf-browser-cache-other-"));
  made.push(other);
  const away = join(other, "browser", "profiles");
  const folder = join(away, "c".repeat(40));
  await mkdir(join(folder, "Cache"), { recursive: true });
  await writeFile(join(folder, "Cache", "kept"), "x".repeat(7));
  const moved = await mkdtemp(join(tmpdir(), "vf-browser-cache-moved-"));
  made.push(moved);
  await mkdir(join(moved, "browser"), { recursive: true });
  await symlink(away, join(moved, "browser", "profiles"));
  const movedDisk = restingCachesUnder(join(moved, "browser", "profiles"));
  const through = join(moved, "browser", "profiles", "c".repeat(40));
  expect(await movedDisk.size(through)).toBe(0);
  await expect(movedDisk.remove(through)).rejects.toThrow();
  expect(await readdir(join(folder, "Cache"))).toEqual(["kept"]);
});

it("a profile a session was made for in this process is never resting, whoever is attached now", async () => {
  // Clear browsing data made a session for "cleared" under the person before; a switch makes a new door
  const sessions = new ProfileSessions();
  const kept = profile(700);
  sessions.made("cleared", kept);
  const resting = folders({ cleared: 900, quiet: 100 });
  const owner = new BrowserCache(() => ["cleared", "quiet"], resting, sessions);
  const plan = await preview(owner);
  expect(plan).toMatchObject({ bytes: 800, profiles: 2 });
  expect(await owner.request(1, { action: "clear", nonce: plan.nonce }, here)).toMatchObject({
    state: "finished",
    open: 1,
    cleared: 2,
  });
  expect(kept.clearCache).toHaveBeenCalledOnce();
  expect(resting.remove.mock.calls).toEqual([["quiet"]]);
});
