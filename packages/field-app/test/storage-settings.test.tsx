// @vitest-environment happy-dom

import { StorageUsageResult } from "@vibefield/contracts";
import type { FielddClient } from "@vibefield/fieldd-client";
import { FielddProvider } from "@vibefield/fieldd-client/react";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SplashStatus } from "../src/boot/splash-parts";
import { STORAGE_SETTINGS_FIXTURE } from "../src/design-system/storage-settings-fixture";
import { SettingsDialog } from "../src/panels/SettingsDialog";
import { StorageSettings, StorageSettingsView } from "../src/panels/StorageSettings";
import { StorageVault } from "../src/panels/StorageVault";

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
});
const render = (node: ReactElement) => act(async () => root.render(node));
const review = { onReviewHistory: () => undefined, onReviewSparks: () => undefined };
function button(label: string) {
  const hit = Array.from(container.querySelectorAll("button")).find(
    (node) => node.textContent === label,
  );
  if (!hit) throw new Error(`Missing ${label}`);
  return hit;
}

it("shows pressure, category growth and navigates to the existing owner controls", async () => {
  const { vault } = STORAGE_SETTINGS_FIXTURE;
  if (!vault) throw new Error("the fixture has a vault");
  const emptyFlows = { kind: "flows" as const, bytes: 4_096, partial: false, change: 0 };
  const onReviewHistory = vi.fn(),
    onReviewSparks = vi.fn(),
    onRefresh = vi.fn();
  await render(
    createElement(StorageSettingsView, {
      usage: StorageUsageResult.parse({
        ...STORAGE_SETTINGS_FIXTURE,
        vault: { ...vault, categories: [...vault.categories, emptyFlows] },
      }),
      looking: false,
      onRefresh,
      onReviewHistory,
      onReviewSparks,
    }),
  );
  expect(container.querySelectorAll("[data-storage-volume]")).toHaveLength(2);
  expect(container.querySelectorAll('[data-tone="attention"]')).toHaveLength(1);
  expect(container.textContent).toContain("750 MB free");
  expect(container.textContent).toContain("52.0 GB");
  expect(container.querySelector('[data-storage-category="history"]')?.textContent).toContain(
    "2.0 GB more",
  );
  expect(container.textContent).toContain("Published apps and pages");
  expect(container.textContent).toContain("Browser caches");
  expect(container.textContent).not.toContain("Flow runs"); // nothing makes one yet
  await act(async () => {
    button("Review History").click();
    button("Review Sparks").click();
    button("Look again").click();
  });
  for (const fn of [onReviewHistory, onReviewSparks, onRefresh]) expect(fn).toHaveBeenCalledOnce();
  expect(container.textContent).not.toContain("Clear all");
});

it("keeps partial, unavailable, unbound and offline states distinct", async () => {
  const props = { ...review, onRefresh: () => undefined, looking: false };
  await render(createElement(StorageSettingsView, { ...props, usage: null, looking: true }));
  expect(button("Measuring…").disabled).toBe(true);
  await render(createElement(StorageSettingsView, { ...props, usage: null }));
  expect(container.textContent).toContain("Storage information is unavailable");
  expect(container.textContent).not.toContain("0 bytes");
  const usage: StorageUsageResult = {
    measuredAt: 1000,
    profile: { ...STORAGE_SETTINGS_FIXTURE.profile!, partial: true },
    volumes: [{ holds: "profile", capacity: null, name: null }],
  };
  await render(createElement(StorageSettingsView, { ...props, usage }));
  expect(container.textContent).toContain("Partial measurement");
  expect(container.textContent).toContain("Space unavailable");
  await render(
    createElement(StorageSettingsView, {
      ...props,
      usage: { ...usage, profile: { ...usage.profile!, bytes: 0, categories: [] } },
    }),
  );
  expect(container.textContent).toContain("Unknown");
  expect(container.textContent).not.toContain("0 bytes");
  expect(container.textContent).not.toContain("Vault");
  await render(createElement(StorageSettingsView, { ...props, usage: { ...usage, vault: null } }));
  expect(container.textContent).toContain("Vault");
  expect(container.textContent).toContain("Couldn’t measure");
  expect(container.textContent).not.toContain("0 bytes");
});

it("reads once, refuses extra fields and retries an incompatible answer only on request", async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce({ ...STORAGE_SETTINGS_FIXTURE, path: "private" })
    .mockResolvedValue(STORAGE_SETTINGS_FIXTURE);
  const client = { request } as unknown as FielddClient;
  await render(createElement(FielddProvider, { client }, createElement(StorageSettings, review)));
  expect(request).toHaveBeenCalledExactlyOnceWith("storage.usage", {}, { timeoutMs: 180000 });
  expect(container.textContent).not.toContain("private");
  expect(container.textContent).toContain("unavailable");
  await act(async () => button("Look again").click());
  expect(request).toHaveBeenCalledTimes(2);
  expect(container.textContent).toContain("Last checked");
});

it("offers only supported vault actions and refreshes after a verified switch", async () => {
  const remeasure = vi.fn();
  const host = vi.fn().mockResolvedValue({ state: "unavailable" });
  await render(createElement(StorageVault, { host, managed: false, remeasure }));
  expect(container.textContent).toBe("");
  const preview = vi.fn().mockResolvedValue({ state: "idle" });
  await render(
    createElement(StorageVault, { key: "preview", host: preview, managed: false, remeasure }),
  );
  expect(button("Choose location…").disabled).toBe(false);
  expect(container.textContent).toContain("Restore privately");
  expect(container.textContent).not.toContain("Back up…");
  preview.mockResolvedValueOnce({ state: "finished", action: "place", restarted: true });
  await act(async () => button("Choose location…").click());
  expect(preview).toHaveBeenCalledWith({ action: "place" });
  expect(remeasure).toHaveBeenCalledOnce();
  expect(container.textContent).toContain("Vault created");
  await render(
    createElement(StorageVault, { key: "preview", host: preview, managed: true, remeasure }),
  );
  expect(container.textContent).toContain("Local vault");
  expect(container.textContent).toContain(
    "Your vault holds your boards and their pictures, sparks, plugin data, History, app records, and published apps and pages.",
  );
  expect(container.textContent).toContain(
    "One file with what your vault holds, and your settings, terminal settings, agent profiles, MCP servers, skills and spark folders. Not in it: sign-ins, saved keys, plugins you installed, your theme and the Godview look.",
  );
  expect(container.textContent).not.toContain("Developer preview");
  expect(button("Move vault…").disabled).toBe(false);
  expect(button("Back up…").disabled).toBe(false);
  expect(container.textContent).not.toContain("Choose location…");
});

it("shows ongoing native work after reopening and blocks another action", async () => {
  const host = vi.fn().mockResolvedValue({ state: "running", phase: "writing", action: "move" });
  await render(createElement(StorageVault, { host, managed: true, remeasure: vi.fn() }));
  expect(container.textContent).toContain("Keep both drives connected");
  expect(button("Move vault…").disabled).toBe(true);
  expect(button("Restore privately…").disabled).toBe(true);
});

it("offers private restore without waiting for the disconnected drive to start", async () => {
  const host = vi
    .fn()
    .mockResolvedValueOnce({ state: "idle" })
    .mockResolvedValue({ state: "cancelled" });
  await render(
    createElement(SplashStatus, {
      ink: "field",
      status: {
        progress: null,
        unavailable: {
          reason: "offline",
          retryable: true,
          privateRestore: host,
        },
      },
    }),
  );
  await act(async () => button("Restore privately…").click());
  expect(host.mock.calls).toEqual([[{ action: "status" }], [{ action: "restore" }]]);
});

it("selects Storage from the shipping settings rail", async () => {
  const onSelectPage = vi.fn();
  const noop = () => undefined;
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
      children: createElement(StorageSettingsView, {
        ...review,
        looking: false,
        usage: STORAGE_SETTINGS_FIXTURE,
        onRefresh: noop,
      }),
    }),
  );
  const nav = container.querySelector<HTMLButtonElement>('button[aria-label="Storage settings"]');
  expect(nav?.getAttribute("aria-current")).toBe("page");
  expect(container.querySelector("h1")?.textContent).toBe("Storage");
  await act(async () => nav?.click());
  expect(onSelectPage).toHaveBeenCalledWith("storage");
});
