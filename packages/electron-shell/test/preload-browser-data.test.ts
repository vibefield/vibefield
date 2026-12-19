import { IPC_CHANNELS } from "@vibefield/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";

// BP-D4 (thinking-browser-profile.md §3·3, 2026-10-26) — Settings' "Clear browsing data" was one door with no argument
// (`browserData.clear`), and main read an ask with nothing as all. BP mend (2026-11-27): RETIRED. Its card went at
// BP-S6, when the Browser's rows began to clear through the browser profiles' door (`browserProfiles.clear`, BP-S3), and
// the door went after it: the page is handed no BP-D4 door, and main's Clear, which the browser profiles' `clear` rides
// on the same channel, takes no ask without a request. `check:retired` holds the door's names absent everywhere else;
// this file is allowed them, to hold it so. Captured from `exposeInMainWorld`, preload-update's pattern.

const handlers = new Map<string, (event: unknown, raw?: unknown) => unknown>();
const stub = vi.hoisted(() => ({
  exposed: undefined as Record<string, unknown> | undefined,
  invoke: vi.fn(),
}));

vi.mock("electron", () => ({
  ipcMain: {
    handle: (channel: string, handler: (event: unknown, raw?: unknown) => unknown) => {
      handlers.set(channel, handler);
    },
  },
  contextBridge: {
    exposeInMainWorld: (_key: string, value: Record<string, unknown>) => {
      stub.exposed = value;
    },
  },
  ipcRenderer: {
    on: vi.fn(),
    off: vi.fn(),
    send: vi.fn(),
    invoke: stub.invoke,
  },
  sharedTexture: {
    setSharedTextureReceiver: vi.fn(),
  },
}));
vi.mock("@vibecook/ghosttea-electron/preload", () => ({
  forwardGhostteaRendererPorts: vi.fn(),
}));

const { registerBrowserDataClear } = await import("../src/main/ipc");
await import("../src/preload/index");

const exposed = (): Record<string, unknown> => {
  if (stub.exposed === undefined) throw new Error("preload exposed nothing");
  return stub.exposed;
};

beforeEach(() => {
  stub.invoke.mockReset();
});

describe("Storage → Vault", () => {
  it("does not accept paths, identities or raw results across the bridge", async () => {
    const invoke = exposed().vaultMaintenance as (input: unknown) => Promise<unknown>;
    await expect(invoke({ action: "export", path: "/tmp" })).rejects.toThrow();
    await expect(invoke({ action: "place", userId: "other" })).rejects.toThrow();
    expect(stub.invoke).not.toHaveBeenCalled();
    stub.invoke.mockResolvedValueOnce({
      state: "finished",
      action: "place",
      restarted: true,
      path: "hidden",
    });
    await expect(invoke({ action: "place" })).rejects.toThrow();
    expect(stub.invoke.mock.calls).toEqual([[IPC_CHANNELS.vaultMaintenance, { action: "place" }]]);
  });

  it("binds each request to the primary frame and reserves actions for focused windows", async () => {
    const { registerVaultMaintenance } = await import("../src/main/ipc");
    const sender = { isFocused: () => false, isDestroyed: () => false, mainFrame: {} };
    const owner = { webContents: sender, isDestroyed: () => false };
    const run = vi.fn().mockResolvedValue({ state: "idle" });
    registerVaultMaintenance({ primary: () => owner, owns: () => true } as never, run);
    const request = handlers.get(IPC_CHANNELS.vaultMaintenance)!;
    const event = { sender, senderFrame: sender.mainFrame };
    const move = { action: "move", drive: "d0k3x9" };
    // a window that is not the one the person is looking at may read, and say it has shown a result
    for (const action of ["status", "drives", "old-copies", "dismiss"])
      await expect(request(event, { action })).resolves.toEqual({ state: "idle" });
    for (const asked of [
      move,
      { action: "cancel" },
      { action: "choose-folder" },
      { action: "reveal" },
    ])
      await expect(request(event, asked)).rejects.toThrow("focused");
    // and a path is no ref
    await expect(
      request(event, { action: "move", drive: "/Volumes/Studio SSD" }),
    ).rejects.toThrow();
    sender.isFocused = () => true;
    await expect(request({ ...event, senderFrame: {} }, move)).rejects.toThrow();
    await expect(request({ ...event, sender: { ...sender } }, move)).rejects.toThrow();
    await expect(request(event, move)).resolves.toEqual({ state: "idle" });
    expect(run).toHaveBeenCalledTimes(5);
    const current = run.mock.calls[4]![2];
    expect(current()).toBe(true);
    sender.mainFrame = {};
    expect(current()).toBe(false);
  });
});

describe("the pause screen's Quit VibeField", () => {
  it("asks main with nothing, and main quits only for the focused primary window's own page", async () => {
    const quit = exposed().quit as (...input: unknown[]) => Promise<unknown>;
    stub.invoke.mockResolvedValueOnce({ quitting: true });
    await expect(quit({ force: true })).resolves.toBeUndefined();
    expect(stub.invoke.mock.calls).toEqual([[IPC_CHANNELS.appQuit]]);

    const { registerAppQuit } = await import("../src/main/ipc");
    const sender = { isFocused: () => false, isDestroyed: () => false, mainFrame: {} };
    const owner = { webContents: sender, isDestroyed: () => false };
    const registry = { primary: () => owner as unknown, owns: () => true };
    const asked = vi.fn();
    registerAppQuit(registry as never, asked);
    const request = handlers.get(IPC_CHANNELS.appQuit)!;
    const event = { sender, senderFrame: sender.mainFrame };
    await expect(request(event)).rejects.toThrow("focused");
    sender.isFocused = () => true;
    await expect(request({ ...event, senderFrame: {} })).rejects.toThrow();
    await expect(request({ ...event, sender: { ...sender } })).rejects.toThrow();
    registry.owns = () => false;
    await expect(request(event)).rejects.toThrow();
    registry.owns = () => true;
    registry.primary = () => null;
    await expect(request(event)).rejects.toThrow();
    expect(asked).not.toHaveBeenCalled();
    registry.primary = () => owner;
    await expect(request(event, { anything: 1 })).resolves.toBeUndefined();
    expect(asked).toHaveBeenCalledTimes(1);
    expect(asked).toHaveBeenCalledWith();
  });
});

describe("Storage → Temporary browser files", () => {
  it("uses only the cache channel and rejects profile selectors or a clear without confirmation", async () => {
    const invoke = exposed().browserCache as (input: unknown) => Promise<unknown>;
    await expect(invoke({ action: "clear" })).rejects.toThrow();
    await expect(invoke({ action: "preview", profile: "all" })).rejects.toThrow();
    expect(stub.invoke).not.toHaveBeenCalled();
    stub.invoke.mockResolvedValueOnce({ state: "empty" });
    await expect(invoke({ action: "preview" })).resolves.toEqual({ state: "empty" });
    expect(stub.invoke.mock.calls).toEqual([[IPC_CHANNELS.browserCache, { action: "preview" }]]);
  });

  it("refuses background, subframe, foreign window and changed user requests", async () => {
    const { BrowserCache, ProfileSessions } = await import(
      "../src/main/live-surfaces/browser-cache"
    );
    const { registerBrowserCache } = await import("../src/main/ipc");
    const sender = { id: 3, mainFrame: {}, isDestroyed: () => false, isFocused: () => true };
    const resting = { size: vi.fn(async () => 0), remove: vi.fn(async () => undefined) };
    const sessions = new ProfileSessions();
    let owner = new BrowserCache(() => ["current"], resting, sessions);
    const clearCache = vi.fn();
    sessions.made("current", {
      getCacheSize: async () => 123,
      clearCache,
      clearCodeCaches: vi.fn(),
    });
    registerBrowserCache({ owns: (s: unknown) => s === sender } as never, () => owner);
    const ask = handlers.get(IPC_CHANNELS.browserCache)!;
    const event = { sender, senderFrame: sender.mainFrame };
    await expect(ask({ ...event, senderFrame: {} }, { action: "preview" })).rejects.toThrow(
      "focused product window",
    );
    await expect(ask({ ...event, sender: { ...sender } }, { action: "preview" })).rejects.toThrow(
      "focused product window",
    );
    sender.isFocused = () => false;
    await expect(ask(event, { action: "preview" })).rejects.toThrow("focused product window");
    sender.isFocused = () => true;
    await expect(ask(event, { action: "clear" })).rejects.toThrow();
    const plan = (await ask(event, { action: "preview" })) as { nonce: string };
    owner = new BrowserCache(() => ["current"], resting, sessions);
    await expect(ask(event, { action: "clear", nonce: plan.nonce })).resolves.toEqual({
      state: "stale",
    });
    expect(clearCache).not.toHaveBeenCalled();
    expect(resting.remove).not.toHaveBeenCalled();
  });
});

describe("BP-D4's Clear door is retired (BP mend, 2026-11-27)", () => {
  it("the page is handed no BP-D4 door: its one Clear is the browser profiles' own, on Clear's channel, with a request", async () => {
    expect(Object.keys(exposed())).not.toContain("browserData");
    const doors = exposed().browserProfiles as Record<
      string,
      (request: unknown) => Promise<unknown>
    >;
    stub.invoke.mockResolvedValueOnce({ profiles: 2, pages: 1 });
    await expect(doors.clear?.({ all: true })).resolves.toEqual({ profiles: 2, pages: 1 });
    expect(stub.invoke.mock.calls).toEqual([[IPC_CHANNELS.browserDataClear, { all: true }]]);
  });

  it("main's Clear takes no ask without a request: it throws and clears nothing; a request names what it clears", async () => {
    const window = { id: 3 };
    const clear = vi.fn(async () => ({ profiles: 1, pages: 0 }));
    registerBrowserDataClear({ owns: (s: unknown) => s === window } as never, clear);
    const handle = handlers.get(IPC_CHANNELS.browserDataClear);
    await expect(handle?.({ sender: window })).rejects.toThrow();
    expect(clear).not.toHaveBeenCalled();
    expect(await handle?.({ sender: window }, { all: true })).toEqual({ profiles: 1, pages: 0 });
    expect(clear.mock.calls).toEqual([[{ all: true }]]);
  });
});
