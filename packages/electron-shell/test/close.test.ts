import { EventEmitter } from "node:events";
import { type CloseRequest, IPC_CHANNELS } from "@vibefield/contracts";
import type { BrowserWindow, WebContents } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const electron = vi.hoisted(() => ({
  ipcMain: {
    on: vi.fn(),
    off: vi.fn(),
  },
  dialog: {
    showMessageBox: vi.fn(),
  },
}));

vi.mock("electron", () => electron);

import { installDurableClose, rendererSaved } from "../src/main/close";

describe("installDurableClose", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("announces the closing generation synchronously and only once", () => {
    let closeListener: ((event: { preventDefault(): void }) => void) | undefined;
    const webContents = {
      once: vi.fn(),
      off: vi.fn(),
      send: vi.fn(),
    };
    const window = {
      id: 7,
      webContents,
      isDestroyed: () => false,
      close: vi.fn(),
      on: vi.fn((event: string, listener: typeof closeListener) => {
        if (event === "close") closeListener = listener;
      }),
    } as unknown as BrowserWindow;
    const onClosing = vi.fn();
    installDurableClose(window, undefined, onClosing);
    const event = { preventDefault: vi.fn() };

    closeListener?.(event);
    closeListener?.(event);

    expect(onClosing).toHaveBeenCalledTimes(1);
    expect(event.preventDefault).toHaveBeenCalledTimes(2);
    expect(webContents.send).toHaveBeenCalledTimes(1);
    vi.clearAllTimers();
  });
});

describe("rendererSaved (2026-12-16)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  /** A page that answers each ask with the next of `answers`; to an undefined one, or with none left, it says nothing. */
  function page(answers: Array<boolean | undefined>) {
    const asked: string[] = [];
    const ipc = new EventEmitter();
    electron.ipcMain.on.mockImplementation((channel: string, fn: () => void) => {
      ipc.on(channel, fn);
    });
    electron.ipcMain.off.mockImplementation((channel: string, fn: () => void) => {
      ipc.off(channel, fn);
    });
    let gone = false;
    const contents = Object.assign(new EventEmitter(), {
      id: 3,
      isDestroyed: () => gone,
      send: (channel: string, request: CloseRequest) => {
        expect(channel).toBe(IPC_CHANNELS.prepareClose);
        asked.push(request.reason);
        const ok = answers.shift();
        if (ok === undefined) return;
        queueMicrotask(() =>
          ipc.emit(
            IPC_CHANNELS.closeResult,
            { sender: contents },
            { requestId: request.requestId, ok },
          ),
        );
      },
    });
    return {
      asked,
      contents: contents as unknown as WebContents,
      destroy: () => {
        gone = true;
        contents.emit("destroyed");
      },
    };
  }
  function watch(contents: WebContents) {
    const state = { done: false };
    void rendererSaved(contents).then(() => {
      state.done = true;
    });
    return state;
  }

  it("asks a page that is still saving again and again, and is done when it is", async () => {
    const p = page([false, false, false, true]);
    const state = watch(p.contents);
    await vi.advanceTimersByTimeAsync(2_500);
    expect(state.done).toBe(false);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(state.done).toBe(true);
    expect(p.asked).toEqual(["restart", "restart", "restart", "restart"]);
  });

  it("does not take one silence for a hang: a Mac that slept with an ask out wakes past its time", async () => {
    const p = page([undefined, false, undefined, true]);
    const state = watch(p.contents);
    await vi.advanceTimersByTimeAsync(32_000);
    expect(state.done).toBe(false);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(state.done).toBe(true);
    expect(p.asked).toHaveLength(4);
  });

  it("does not wait for a page that hangs, nor for one that is gone", async () => {
    const hung = page([false]);
    const state = watch(hung.contents);
    await vi.advanceTimersByTimeAsync(31_000);
    expect(state.done).toBe(false);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(state.done).toBe(true);

    const closing = page([]);
    const other = watch(closing.contents);
    await vi.advanceTimersByTimeAsync(10);
    closing.destroy();
    await vi.advanceTimersByTimeAsync(0);
    expect(other.done).toBe(true);
  });
});
