// @vitest-environment happy-dom

import type { BrowserCacheRequest, BrowserCacheResult } from "@vibefield/contracts";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { StorageCache } from "../src/panels/StorageCache";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let container: HTMLDivElement, root: Root;
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});
async function click(label: string) {
  const button = [...container.querySelectorAll("button")].find(
    (button) => button.textContent === label,
  );
  if (!button) throw new Error("Button missing");
  await act(async () => button.click());
}

const nonce = "610322d6-e758-440f-bd5a-ab18cd6576b1";
it("asks before clearing, allows cancellation and requests a fresh drive measurement afterward", async () => {
  const host = vi.fn(async (request: BrowserCacheRequest): Promise<BrowserCacheResult> => {
    if (request.action === "preview")
      return { state: "ready", nonce, profiles: 2, bytes: 1_000_000 };
    if (request.action === "cancel") return { state: "cancelled" };
    return { state: "finished", profiles: 2, cleared: 2, open: 1, before: 1_000_000, after: 2000 };
  });
  const remeasure = vi.fn();
  await act(async () => root.render(createElement(StorageCache, { host, remeasure })));
  expect(host).not.toHaveBeenCalled();
  await click("Check cache");
  expect(container.querySelector('[role="alertdialog"]')?.textContent).toContain("1 MB");
  expect(container.textContent).toContain("sign-ins");
  await click("Cancel");
  expect(host.mock.calls).toEqual([[{ action: "preview" }], [{ action: "cancel", nonce }]]);
  expect(remeasure).not.toHaveBeenCalled();
  await click("Check cache");
  await click("Clear cache");
  expect(host).toHaveBeenLastCalledWith({ action: "clear", nonce });
  expect(remeasure).toHaveBeenCalledOnce();
  expect(container.textContent).toContain("from 1 MB to 2 KB");
});

it("reports stale estimates and failures without disclosing a host path", async () => {
  const host = vi
    .fn()
    .mockResolvedValueOnce({ state: "stale" })
    .mockRejectedValueOnce(new Error("/private/profile"));
  await act(async () => root.render(createElement(StorageCache, { host, remeasure: vi.fn() })));
  await click("Check cache");
  expect(container.textContent).toContain("preview expired");
  await click("Check cache");
  expect(container.textContent).toContain("Couldn’t verify");
  expect(container.textContent).not.toContain("/private");
});
