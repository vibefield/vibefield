import {
  type CloseReason,
  type CloseRequest,
  type CloseResult,
  IPC_CHANNELS,
} from "@vibefield/contracts";
import type { Logger } from "@vibefield/logging";
import { type BrowserWindow, dialog, ipcMain, type WebContents } from "electron";

// The durable-close protocol, main side (ESR §6.4): one active attempt per
// window, request ids bind replies, sender is checked, renderer destruction is
// a FAILED drain, and force quit is the user's decision — never the default.

let closeRequestSequence = 0;

/** The page said nothing: it is gone, or it hangs. */
class RendererSilent extends Error {}

function askRenderer(page: WebContents, reason: CloseReason, timeoutMs: number): Promise<void> {
  const requestId = `${page.id}:${++closeRequestSequence}`;
  return new Promise((resolve, reject) => {
    const finish = (error?: Error) => {
      clearTimeout(timeout);
      ipcMain.off(IPC_CHANNELS.closeResult, onReply);
      page.off("destroyed", onDestroyed);
      if (error === undefined) resolve();
      else reject(error);
    };
    const onReply = (event: Electron.IpcMainEvent, result: CloseResult) => {
      if (event.sender !== page || result?.requestId !== requestId) return;
      if (result.ok) finish();
      else finish(new Error(result.error ?? "renderer could not persist the document"));
    };
    const onDestroyed = () => finish(new RendererSilent("renderer exited before saving completed"));
    const timeout = setTimeout(
      () => finish(new RendererSilent(`document shutdown timed out after ${timeoutMs}ms`)),
      timeoutMs,
    );
    ipcMain.on(IPC_CHANNELS.closeResult, onReply);
    page.once("destroyed", onDestroyed);
    page.send(IPC_CHANNELS.prepareClose, { requestId, reason } satisfies CloseRequest);
  });
}

export function prepareRendererClose(win: BrowserWindow, timeoutMs = 15_000): Promise<void> {
  return askRenderer(win.webContents, "window", timeoutMs);
}

/** fieldd restarted, and this page's document is replaced next (2026-12-16). What was drawn while fieldd was away is in
 * the page alone, so it is asked until it says its board is saved. Resolves then, or when the page has said nothing to two
 * asks in a row: a page that hangs saves nothing, and a new document is its repair. One silence proves nothing: a Mac that
 * slept with an ask out wakes past its time, before the page can speak. */
export async function rendererSaved(
  page: WebContents,
  timeoutMs = 15_000,
  againMs = 1_000,
): Promise<void> {
  let silent = 0;
  while (!page.isDestroyed()) {
    try {
      return await askRenderer(page, "restart", timeoutMs);
    } catch (error) {
      silent = error instanceof RendererSilent ? silent + 1 : 0;
      if (silent === 2 || page.isDestroyed()) return;
      await new Promise((resolve) => setTimeout(resolve, againMs));
    }
  }
}

/** The person this page showed has deleted all their data (2026-12-19), and its document is replaced next. The page is
 * asked once to forget the pictures it alone kept of their boards and pages: the shelf they lie on is shared by every
 * person on this computer, and only the page that listed the boards can name them. True when it said it did. A page
 * that is gone, says nothing in `timeoutMs` or could not is left at that: nothing of the deletion waits on it longer. */
export async function rendererForgets(page: WebContents, timeoutMs = 5_000): Promise<boolean> {
  if (page.isDestroyed()) return false;
  try {
    await askRenderer(page, "deleted", timeoutMs);
    return true;
  } catch {
    return false;
  }
}

export function installDurableClose(
  win: BrowserWindow,
  logger?: Logger,
  onClosing?: () => void,
  /** AL-D6 — the OS is ending the session: a failed drain closes without its box (loginwindow aborts a logout that an
   * app holds 45 s), said in the log */
  unattended?: () => boolean,
): void {
  let closeAllowed = false;
  let busy = false;
  let closingAnnounced = false;

  const attemptClose = async (): Promise<void> => {
    if (busy || win.isDestroyed()) return;
    busy = true;
    try {
      await prepareRendererClose(win);
      closeAllowed = true;
      win.close();
    } catch (error) {
      logger?.error(
        "desktop.window.close_prepare_failed",
        "The renderer could not complete its durable close",
        error,
        { windowId: String(win.id) },
      );
      if (unattended?.() === true) {
        logger?.warn(
          "desktop.window.close_forced_unattended",
          "The OS is ending the session: the window closed without a successful renderer drain",
          { windowId: String(win.id) },
        );
        closeAllowed = true;
        if (!win.isDestroyed()) win.close();
        return;
      }
      const detail = error instanceof Error ? error.message : String(error);
      const choice = await dialog.showMessageBox(win, {
        type: "error",
        title: "Document Not Saved",
        message: "VibeField could not finish saving this document.",
        detail,
        buttons: ["Retry", "Quit Without Saving"],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      });
      busy = false;
      if (choice.response === 0) {
        logger?.info("desktop.window.close_retry_requested", "The user retried durable close", {
          windowId: String(win.id),
        });
        void attemptClose();
      } else if (!win.isDestroyed()) {
        logger?.warn(
          "desktop.window.close_forced",
          "The user closed the window without a successful renderer drain",
          { windowId: String(win.id) },
        );
        closeAllowed = true;
        win.close();
      }
    }
  };

  win.on("close", (event) => {
    if (closeAllowed) return;
    event.preventDefault();
    if (!closingAnnounced) {
      closingAnnounced = true;
      onClosing?.();
    }
    void attemptClose();
  });
}
