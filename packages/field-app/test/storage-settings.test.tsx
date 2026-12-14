// @vitest-environment happy-dom

import { StorageUsageResult } from "@vibefield/contracts";
import type { FielddClient } from "@vibefield/fieldd-client";
import { FielddProvider } from "@vibefield/fieldd-client/react";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { STORAGE_SETTINGS_FIXTURE } from "../src/design-system/storage-settings-fixture";
import { SettingsDialog } from "../src/panels/SettingsDialog";
import { StorageSettings, StorageSettingsView } from "../src/panels/StorageSettings";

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
  const onReviewHistory = vi.fn(),
    onReviewSparks = vi.fn(),
    onRefresh = vi.fn();
  await render(
    createElement(StorageSettingsView, {
      usage: StorageUsageResult.parse(STORAGE_SETTINGS_FIXTURE),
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
    volumes: [{ holds: "profile", capacity: null }],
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
