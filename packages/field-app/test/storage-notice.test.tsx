// @vitest-environment happy-dom

import type { StorageCapacityResult } from "@vibefield/contracts";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { settingsOpening } from "../src/field/shell-presentation";
import { StatusLine } from "../src/frame/StatusLine";
import {
  getStatusNotice,
  resetStatusLineForTest,
  sayStatus,
  statusLineSaid,
  withdrawStatus,
} from "../src/frame/status-line";
import { useStorageNotice } from "../src/frame/storage-notice";
import { setHost } from "../src/host";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const interval = 300_000;
const open = vi.fn();
const ready = { fieldd: null };
const low = { total: 994_000_000_000, free: 1_800_000_000, low: true };
const ok = { total: 994_000_000_000, free: 95_000_000_000, low: false };
const NAMES = { profile: "Macintosh HD", vault: "Studio SSD", both: null } as const;
const sample = (...volumes: Omit<StorageCapacityResult["volumes"][number], "name">[]) => ({
  measuredAt: 1,
  cache: null,
  volumes: volumes.map((volume) => ({ ...volume, name: NAMES[volume.holds] })),
});
const profile = sample({ holds: "profile", capacity: low });
const healthy = sample({ holds: "profile", capacity: ok });
let container: HTMLDivElement;
let root: Root;

function visible(value: boolean) {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => !value });
  document.dispatchEvent(new Event("visibilitychange"));
}

beforeEach(() => {
  vi.useFakeTimers();
  visible(true);
  open.mockClear();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  Reflect.deleteProperty(document, "hidden");
  resetStatusLineForTest();
  setHost(null as never);
  vi.useRealTimers();
});

function Frame({
  client,
  desktop = ready,
  switching = false,
}: {
  client: Parameters<typeof useStorageNotice>[0];
  desktop?: Parameters<typeof useStorageNotice>[1];
  switching?: boolean;
}) {
  useStorageNotice(client, desktop, switching, open);
  return createElement(StatusLine);
}
const render = (props: Parameters<typeof Frame>[0]) =>
  act(async () => root.render(createElement(Frame, props)));
const tick = (ms = 0) => act(async () => vi.advanceTimersByTimeAsync(ms));
function click(label: string) {
  const button = [...container.querySelectorAll("button")].find((b) => b.textContent === label);
  if (!button) throw new Error(`Missing ${label}`);
  act(() => button.click());
}

it("asks only for capacity, parks while hidden and never replays missed checks", async () => {
  const client = { request: vi.fn().mockResolvedValue(healthy) };
  await render({ client, desktop: null });
  await tick(interval);
  await render({ client, desktop: {} });
  await tick(interval);
  await render({ client, desktop: { ...ready, quitting: true } });
  await tick(interval);
  await render({ client, switching: true });
  await tick(interval);
  visible(false);
  await render({ client });
  await tick(interval);
  expect(client.request).not.toHaveBeenCalled();
  visible(true);
  await tick();
  expect(client.request).toHaveBeenCalledExactlyOnceWith(
    "storage.capacity",
    {},
    { timeoutMs: 10_000 },
  );
  visible(false);
  await tick(100);
  visible(true);
  await tick(interval - 101);
  expect(client.request).toHaveBeenCalledTimes(1);
  await tick(1);
  expect(client.request).toHaveBeenCalledTimes(2);
  visible(false);
  await tick(10 * interval);
  visible(true);
  await tick();
  expect(client.request).toHaveBeenCalledTimes(3);
  expect(getStatusNotice()).toBeNull();
});

it("says it once, snoozes through missing samples, and re-arms after recovery", async () => {
  const client = { request: vi.fn().mockResolvedValue(profile) };
  await render({ client });
  await tick(interval * 2);
  expect(statusLineSaid()).toHaveLength(1);
  expect(container.querySelector('[role="status"]')?.textContent).toContain(
    "Macintosh HD is almost full: 1.8 GB free. Your boards still save; big imports wait until there’s room.",
  );
  click("Dismiss");
  expect(open).not.toHaveBeenCalled();
  client.request.mockResolvedValueOnce(sample({ holds: "profile", capacity: null }));
  await tick(interval * 2);
  await render({ client, switching: true });
  await render({ client });
  await tick();
  expect(getStatusNotice()).toBeNull();
  client.request.mockResolvedValueOnce(healthy);
  await tick(interval * 2);
  expect(statusLineSaid()).toHaveLength(2);
  click("Open Storage");
  expect(open).toHaveBeenCalledExactlyOnceWith("storage");
  expect(settingsOpening("storage")).toEqual({ page: "storage" });
  await tick(interval);
  expect(getStatusNotice()).toBeNull();
});

it("keeps blocking notices in front and reports newly low drives independently", async () => {
  const client = { request: vi.fn().mockResolvedValue(profile) };
  sayStatus({ id: "service", text: "Reconnecting", hold: true });
  await render({ client });
  await tick();
  expect(getStatusNotice()?.id).toBe("service");
  act(() => withdrawStatus("service"));
  click("Dismiss");
  client.request.mockResolvedValue(
    sample({ holds: "profile", capacity: low }, { holds: "vault", capacity: low }),
  );
  await tick(interval);
  // one notice per drive: the profile's was silenced, the vault's drive is its own
  expect(getStatusNotice()?.text).toBe(
    "Studio SSD is almost full: 1.8 GB free. Your vault is on it: your boards still save; big imports wait until there’s room.",
  );
  expect(getStatusNotice()?.act?.label).toBe("Open Storage");
  expect(getStatusNotice()?.secondAct).toBeUndefined();
  client.request.mockResolvedValue(healthy);
  await tick(interval);
  expect(getStatusNotice()).toBeNull();
});

it("offers Clear cache where the drive holds the cache, clears, and says the room now", async () => {
  const request = vi.fn(async (method: string): Promise<unknown> => {
    if (method === "storage.cache.clear") return { cleared: [] };
    return { ...profile, cache: { bytes: 9_500_000_000, measuredAt: 1 } };
  });
  const browserCache = vi.fn(async () => ({ state: "empty" }));
  setHost({ browserCache } as never);
  await render({ client: { request } });
  await tick();
  // the cache's size is both drives': on a drive that holds the profile alone it is not printed
  expect(getStatusNotice()?.act?.label).toBe("Clear cache");
  expect(getStatusNotice()?.secondAct?.label).toBe("Open Storage");
  request.mockImplementation(
    async (method: string): Promise<unknown> =>
      method === "storage.cache.clear" ? { cleared: [] } : { ...healthy, cache: null },
  );
  click("Clear cache");
  await tick();
  expect(request).toHaveBeenCalledWith(
    "storage.cache.clear",
    { kinds: ["previews", "captured-pages", "temporary", "diagnostics"] },
    { timeoutMs: 120000 },
  );
  expect(browserCache).toHaveBeenCalledWith({ action: "preview" });
  expect(statusLineSaid().at(-1)?.text).toBe("Macintosh HD has 95.0 GB free now.");
  await tick(3000);
  expect(getStatusNotice()).toBeNull();
});

it("prints what Clear cache frees only where one drive holds both the profile and the vault", async () => {
  const client = {
    request: vi.fn().mockResolvedValue({
      ...sample({ holds: "both", capacity: low }),
      cache: { bytes: 9_500_000_000, measuredAt: 1 },
    }),
  };
  await render({ client });
  await tick();
  expect(getStatusNotice()?.act?.label).toBe("Clear cache · 9.5 GB");
});

it("a cache the last reading knows is empty offers no Clear cache", async () => {
  const client = {
    request: vi.fn().mockResolvedValue({ ...profile, cache: { bytes: 0, measuredAt: 1 } }),
  };
  await render({ client });
  await tick();
  expect(getStatusNotice()?.act?.label).toBe("Open Storage");
  expect(getStatusNotice()?.secondAct).toBeUndefined();
});

it("ignores older daemon errors and bad reports, and drops a previous user's late reply", async () => {
  let resolve!: (answer: StorageCapacityResult) => void;
  const pending = new Promise<StorageCapacityResult>((done) => {
    resolve = done;
  });
  const previous = { request: vi.fn().mockReturnValue(pending) };
  await render({ client: previous });
  await tick(interval * 3);
  expect(previous.request).toHaveBeenCalledTimes(1);
  const client = {
    request: vi
      .fn()
      .mockRejectedValueOnce(new Error("METHOD_NOT_FOUND"))
      .mockResolvedValueOnce({ ...profile, path: "/private" })
      .mockResolvedValue(sample({ holds: "both", capacity: low })),
  };
  await render({ client });
  await tick();
  resolve(profile);
  await tick(interval);
  expect(statusLineSaid()).toEqual([]);
  await tick(interval);
  expect(getStatusNotice()?.text).toContain("This Mac’s drive is almost full");
  const previousAction = getStatusNotice()?.act;
  await render({ client, switching: true });
  previousAction?.run();
  expect(open).not.toHaveBeenCalled();
  expect(getStatusNotice()).toBeNull();
});
