// @vitest-environment node
/**
 * DK-9 — THE RENDERER MOVE, CARRIED OUT (plugin-host/replace-renderer.ts): the board is saved FIRST, then the
 * shell's door replaces this renderer (main reloads the page — its own `location.reload()` is a navigation the
 * shell refuses outside dev, which the restart smoke caught: the window drained its board and sat on a closed
 * lane, no new document). A host with no door reloads the page itself; a board that is not saved is never reloaded
 * under (2026-12-16); a door that refuses falls back to the page's own reload.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RendererLogger } from "../src/logging";
import { replaceThisRenderer } from "../src/plugin-host/replace-renderer";

function logger() {
  const said: string[] = [];
  const log = {
    info: (event: string) => said.push(event),
    error: (event: string) => said.push(event),
    warn: (event: string) => said.push(event),
  } as unknown as RendererLogger;
  return { log, said };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("replaceThisRenderer (DK-9)", () => {
  it("saves the board FIRST, then asks the shell's door — and never reloads the page itself", async () => {
    const order: string[] = [];
    const reload = vi.fn();
    const { log } = logger();
    await replaceThisRenderer({
      letGo: async () => {
        order.push("save");
      },
      door: async (reason) => {
        order.push(`door ${reason}`);
        return { replacing: true };
      },
      reload,
      log,
    });
    expect(order).toEqual(["save", "door plugin-kinds"]);
    expect(reload).not.toHaveBeenCalled();
  });

  it("with no door (a browser harness) the page reloads itself, after the save", async () => {
    const order: string[] = [];
    const { log } = logger();
    await replaceThisRenderer({
      letGo: async () => {
        order.push("save");
      },
      door: undefined,
      reload: () => order.push("reload"),
      log,
    });
    expect(order).toEqual(["save", "reload"]);
  });

  it("waits for the save, however long, and never reloads a window that holds what no disk has", async () => {
    vi.useFakeTimers();
    const door = vi.fn(async () => ({ replacing: true }));
    const reload = vi.fn();
    const { log } = logger();
    let land = () => {};
    const done = replaceThisRenderer({
      letGo: () =>
        new Promise<void>((resolve) => {
          land = resolve;
        }),
      door,
      reload,
      log,
    });
    await vi.advanceTimersByTimeAsync(24 * 3_600_000);
    expect(door).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
    land();
    await done;
    expect(door).toHaveBeenCalledTimes(1);
  });

  it("a door that refuses is said, and the page reloads itself", async () => {
    const reload = vi.fn();
    const { log, said } = logger();
    await replaceThisRenderer({
      letGo: async () => undefined,
      door: async () => {
        throw new Error("an older shell: no handler registered for the renderer replacement");
      },
      reload,
      log,
    });
    expect(said).toContain("renderer.plugins.replace_refused");
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
