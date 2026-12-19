import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createOwnerCheck } from "../src/main/owner-check";

// Delete all data (2026-12-19) — the system's owner check as main holds it. Every ask here is answered by a fake: no
// row calls the real addon's `ask` or `available`, so nothing here ever puts the system's sheet on this Mac's screen.

const ADDON = resolve(
  import.meta.dirname,
  "../../../apps/desktop/build/native/macos/desktop-owner-check.node",
);
const fake = (ask: (reason: string) => Promise<number>, available = () => true) =>
  createOwnerCheck({
    platform: "darwin",
    path: "/b/owner-check.node",
    exists: () => true,
    load: () => ({ ask, available }),
  });

describe("where the system can ask its owner", () => {
  it("is nowhere but macOS, and loads nothing elsewhere", async () => {
    const load = vi.fn();
    for (const platform of ["win32", "linux"]) {
      const check = createOwnerCheck({ platform, path: "/b/owner-check.node", load });
      expect(check.available()).toBe(false);
      expect(await check.ask("delete all your data")).toBe(false);
    }
    expect(load).not.toHaveBeenCalled();
  });

  it("is not in a build made without the addon", async () => {
    expect(createOwnerCheck({ platform: "darwin", path: null }).available()).toBe(false);
    const absent = createOwnerCheck({
      platform: "darwin",
      path: "/nowhere/owner-check.node",
      exists: () => false,
    });
    expect(absent.available()).toBe(false);
    expect(await absent.ask("delete all your data")).toBe(false);
  });

  it("is not where the addon would not start, said once and never retried", () => {
    const onError = vi.fn();
    const load = vi.fn(() => {
      throw new Error("dlopen refused");
    });
    const check = createOwnerCheck({
      platform: "darwin",
      path: "/b/owner-check.node",
      exists: () => true,
      load,
      onError,
    });
    expect(check.available()).toBe(false);
    expect(check.available()).toBe(false);
    expect(load).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledOnce();
  });

  it("is not where what loaded is another shape, or the path is relative", () => {
    for (const [path, raw] of [
      ["/b/owner-check.node", {}],
      ["/b/owner-check.node", { ask: async () => 0 }],
      ["owner-check.node", { ask: async () => 0, available: () => true }],
    ] as const) {
      const check = createOwnerCheck({
        platform: "darwin",
        path,
        exists: () => true,
        load: () => raw,
      });
      expect(check.available()).toBe(false);
    }
  });

  it("is what the system says: a Mac with no password set cannot be asked", () => {
    expect(
      fake(
        async () => 0,
        () => false,
      ).available(),
    ).toBe(false);
    expect(
      fake(
        async () => 0,
        () => true,
      ).available(),
    ).toBe(true);
    const onError = vi.fn();
    const broken = createOwnerCheck({
      platform: "darwin",
      path: "/b/owner-check.node",
      exists: () => true,
      load: () => ({
        ask: async () => 0,
        available: () => {
          throw new Error("the system refused");
        },
      }),
      onError,
    });
    expect(broken.available()).toBe(false);
    expect(onError).toHaveBeenCalledOnce();
  });
});

describe("an ask", () => {
  it("is a yes only when the system says the owner allowed it", async () => {
    const ask = vi.fn(async () => 0);
    expect(await fake(ask).ask("delete all your data")).toBe(true);
    expect(ask).toHaveBeenCalledExactlyOnceWith("delete all your data");
  });

  it("is a no for a cancel, a failed try, a sheet the system took away, and an addon that failed", async () => {
    // LAError: -2 the person cancelled, -1 the try failed, -4 the system cancelled, -5 no password is set
    for (const code of [-2, -1, -4, -5, 1, Number.NaN])
      expect(await fake(async () => code).ask("delete all your data"), String(code)).toBe(false);
    const onError = vi.fn();
    const failing = createOwnerCheck({
      platform: "darwin",
      path: "/b/owner-check.node",
      exists: () => true,
      load: () => ({
        available: () => true,
        ask: async () => {
          throw new Error("the addon failed");
        },
      }),
      onError,
    });
    expect(await failing.ask("delete all your data")).toBe(false);
    expect(onError).toHaveBeenCalledOnce();
  });

  it("asks the system each time: an earlier yes is never kept", async () => {
    const ask = vi.fn<(reason: string) => Promise<number>>().mockResolvedValueOnce(0);
    ask.mockResolvedValueOnce(-2);
    const check = fake(ask);
    expect(await check.ask("delete all your data")).toBe(true);
    expect(await check.ask("delete all your data")).toBe(false);
    expect(ask).toHaveBeenCalledTimes(2);
  });
});

describe.runIf(process.platform === "darwin" && existsSync(ADDON))(
  "the built addon on this Mac (loaded, never asked)",
  () => {
    it("exports the two calls main holds it by", () => {
      const raw = createRequire(import.meta.url)(ADDON) as Record<string, unknown>;
      expect(typeof raw["available"]).toBe("function");
      expect(typeof raw["ask"]).toBe("function");
    });
  },
);
