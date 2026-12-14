import { expect, it, vi } from "vitest";
import { BrowserCache } from "../src/main/live-surfaces/browser-cache";

function profile(bytes = 4000) {
  return {
    getCacheSize: vi.fn(async () => bytes),
    clearCache: vi.fn(async () => {
      bytes = 0;
    }),
    clearStorageData: vi.fn(),
    clearAuthCache: vi.fn(),
    cookies: { flushStore: vi.fn() },
    reload: vi.fn(),
  };
}

const here = () => true;
async function preview(owner: BrowserCache) {
  const plan = await owner.request(1, { action: "preview" }, here);
  if (plan.state !== "ready") throw new Error(plan.state);
  return plan;
}

it("only clears previously opened, currently recognized persistent sessions and remeasures", async () => {
  const held = profile(),
    removed = profile();
  const owner = new BrowserCache(() => ["current", "not-opened", "alias"]);
  owner.opened("current", held);
  owner.opened("alias", held);
  owner.opened("removed", removed);
  const plan = await preview(owner);
  expect(plan).toMatchObject({ bytes: 4000, profiles: 1 });
  expect(held.clearCache).not.toHaveBeenCalled();
  const confirm = { action: "clear", nonce: plan.nonce } as const;
  expect(await owner.request(2, confirm, here)).toEqual({ state: "stale" });
  expect(await owner.request(1, confirm, here)).toEqual({
    state: "finished",
    before: 4000,
    after: 0,
    profiles: 1,
    cleared: 1,
  });
  expect(await owner.request(1, confirm, here)).toEqual({ state: "stale" });
  expect(held.clearCache).toHaveBeenCalledOnce();
  expect(held.getCacheSize).toHaveBeenCalledTimes(3);
  expect(removed.getCacheSize).not.toHaveBeenCalled();
  for (const op of [
    removed.clearCache,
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
  const owner = new BrowserCache(
    () => ["active"],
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
});

it("stops an in-flight clear on user change and refuses a second concurrent clear", async () => {
  const a = profile(),
    b = profile();
  const owner = new BrowserCache(() => ["a", "b"]);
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
    before: 8000,
    after: null,
  });
  expect(b.clearCache).not.toHaveBeenCalled();
});

it("treats unavailable sizes as unknown and reports partial failure with the actual remaining size", async () => {
  const a = profile(),
    b = profile();
  const owner = new BrowserCache(() => ["a", "b"]);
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
    before: 8000,
    after: 4000,
  });
});
