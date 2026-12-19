import { IPC_CHANNELS } from "@vibefield/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Delete all data (2026-12-19) — the door between a window and main. Captured from `exposeInMainWorld` and
// `ipcMain.handle`, preload-browser-data's pattern.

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

const { registerDeleteAllData } = await import("../src/main/ipc");
await import("../src/preload/index");

const exposed = (): Record<string, unknown> => {
  if (stub.exposed === undefined) throw new Error("preload exposed nothing");
  return stub.exposed;
};

beforeEach(() => {
  stub.invoke.mockReset();
});

describe("Storage → Delete all data", () => {
  it("carries an act by name alone, and refuses an answer that says more than a state", async () => {
    const invoke = exposed().deleteAllData as (input: unknown) => Promise<unknown>;
    await expect(invoke({ action: "delete", userId: "other" })).rejects.toThrow();
    await expect(invoke({ action: "delete", profile: "/tmp/users/2" })).rejects.toThrow();
    await expect(invoke({ action: "finish" })).rejects.toThrow();
    expect(stub.invoke).not.toHaveBeenCalled();
    stub.invoke.mockResolvedValueOnce({ state: "finished", path: "/Volumes/Drive/Vault" });
    await expect(invoke({ action: "delete" })).rejects.toThrow();
    stub.invoke.mockResolvedValueOnce({ state: "running", phase: "vault" });
    await expect(invoke({ action: "status" })).resolves.toEqual({
      state: "running",
      phase: "vault",
    });
    expect(stub.invoke.mock.calls).toEqual([
      [IPC_CHANNELS.deleteAllData, { action: "delete" }],
      [IPC_CHANNELS.deleteAllData, { action: "status" }],
    ]);
  });

  it("is the primary window's own main frame, focused for the act and not for a read", async () => {
    const sender = { isFocused: () => false, isDestroyed: () => false, mainFrame: {} };
    const owner = { webContents: sender, isDestroyed: () => false };
    const run = vi.fn().mockResolvedValue({ state: "idle" });
    registerDeleteAllData({ primary: () => owner, owns: () => true } as never, run);
    const request = handlers.get(IPC_CHANNELS.deleteAllData);
    if (request === undefined) throw new Error("the door was not registered");
    const event = { sender, senderFrame: sender.mainFrame };
    await expect(request(event, { action: "status" })).resolves.toEqual({ state: "idle" });
    await expect(request(event, { action: "delete" })).rejects.toThrow("focused");
    sender.isFocused = () => true;
    await expect(request({ ...event, senderFrame: {} }, { action: "delete" })).rejects.toThrow();
    await expect(
      request({ ...event, sender: { ...sender } }, { action: "delete" }),
    ).rejects.toThrow();
    await expect(request(event, { action: "delete", userId: "x" })).rejects.toThrow();
    await expect(request(event, { action: "delete" })).resolves.toEqual({ state: "idle" });
    expect(run).toHaveBeenCalledTimes(2);
    const current = run.mock.calls[1]?.[2] as () => boolean;
    expect(current()).toBe(true);
    sender.mainFrame = {};
    expect(current()).toBe(false);
  });

  it("never lets main answer a window with more than the contract's states", async () => {
    const sender = { isFocused: () => true, isDestroyed: () => false, mainFrame: {} };
    const owner = { webContents: sender, isDestroyed: () => false };
    const run = vi.fn().mockResolvedValue({ state: "failed", reason: "ENOENT: /Users/x" });
    registerDeleteAllData({ primary: () => owner, owns: () => true } as never, run);
    const request = handlers.get(IPC_CHANNELS.deleteAllData);
    if (request === undefined) throw new Error("the door was not registered");
    await expect(
      request({ sender, senderFrame: sender.mainFrame }, { action: "delete" }),
    ).rejects.toThrow();
  });
});
