import { spawn } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import type { BrowserWindow, Dialog, Shell } from "electron";
import type { FielddHandleCoordinator } from "./fieldd-handle-coordinator";
import { readCensus, readPlainCensus, requestConsentedStop } from "./pair-stop";
import type { DesktopResources } from "./resources";
import {
  type VaultDialogs,
  VaultRefusal,
  type VaultRunner,
  type VaultScope,
  vaultProgress,
  vaultRefusal,
} from "./vault-maintenance";

import { vaultStage } from "./vault-pairing";

/** The most of the worker's answer and of its own words that is kept: a report names fifty files at most. */
const ANSWER_MAX = 1024 * 1024;

export function vaultRunner(
  resources: DesktopResources,
  env = process.env,
  bound = vaultStage(resources, env),
): VaultRunner | null {
  if (!bound) return null;
  return async (args, options = {}) => {
    const { confirmation, activeProfile, said, stop, outcome } = options;
    try {
      await bound.verify();
    } catch {
      throw new VaultRefusal("verification");
    }
    return new Promise((resolve, reject) => {
      const telling = said !== undefined || stop !== undefined;
      const workerEnv: NodeJS.ProcessEnv = {
        ...(resources.fielddNeedsNodeMode ? { ELECTRON_RUN_AS_NODE: "1" } : {}),
        FIELDD_ROSETTAD_BIN: bound.rosettad,
        VF_MILLE_BINDING: bound.mille,
        ...(confirmation ? { VF_VAULT_CONFIRMATION: confirmation } : {}),
        ...(activeProfile ? { VF_VAULT_ACTIVE_PROFILE: activeProfile } : {}),
        ...(telling ? { VF_VAULT_PROGRESS: "lines" } : {}),
      };
      for (const key of [
        "HOME",
        "USERPROFILE",
        "SystemRoot",
        "LOCALAPPDATA",
        "APPDATA",
        "TMP",
        "TEMP",
        "TMPDIR",
        "PATH",
      ]) {
        if (env[key] !== undefined) workerEnv[key] = env[key];
      }
      const child = spawn(
        resources.fielddCommand,
        [...(resources.fielddNeedsNodeMode ? [bound.entry] : []), "--vault", ...args],
        { env: workerEnv, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] },
      );
      // The worker says each step on a line of its own before its answer, which is the last line that is none
      // (fieldd's vault/progress.ts). Malformed output cannot authorize a write: only a whole object is an answer.
      let answer: Record<string, unknown> | undefined;
      let pending = "";
      let words = "";
      let over = false;
      function line(text: string) {
        let value: unknown;
        try {
          value = JSON.parse(text);
        } catch {
          return;
        }
        if (typeof value !== "object" || value === null || Array.isArray(value)) return;
        const record = value as Record<string, unknown>;
        const progress =
          Object.keys(record).length === 1 ? vaultProgress(record["progress"]) : null;
        if (progress) said?.(progress);
        else answer = record;
      }
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => {
        pending += chunk;
        if (pending.length > ANSWER_MAX) over = true;
        if (over) return;
        const lines = pending.split("\n");
        pending = lines.pop() ?? "";
        for (const each of lines) if (each.trim()) line(each);
      });
      child.stderr.setEncoding("utf8");
      child.stderr.on("data", (chunk: string) => {
        if (words.length < ANSWER_MAX) words += chunk;
      });
      // The one word the worker reads. It answers as stopped, or finishes what can no longer be stopped.
      const ask = () => {
        if (child.stdin.writable) child.stdin.write("stop\n");
      };
      child.stdin.on("error", () => {});
      if (stop?.aborted) ask();
      else stop?.addEventListener("abort", ask, { once: true });
      const limit = args[0] === "capabilities" ? setTimeout(() => child.kill(), 15_000) : undefined;
      let settled = false;
      function end(ok: boolean) {
        if (settled) return;
        settled = true;
        clearTimeout(limit);
        stop?.removeEventListener("abort", ask);
        if (!over && pending.trim()) line(pending);
        if (ok && !over && answer) resolve(answer);
        // Neither argv nor an error (which can contain the full argv) crosses IPC.
        else
          reject(
            vaultRefusal(
              words,
              outcome ?? (confirmation ? "operation" : "verification"),
              answer?.["file"],
            ),
          );
      }
      child.on("error", () => end(false));
      child.on("close", (code) => end(code === 0));
    });
  };
}

export function vaultDialogs(owner: BrowserWindow, dialog: Dialog, shell: Shell): VaultDialogs {
  return {
    reveal: (path) => shell.showItemInFolder(path),
    async directory(title) {
      const choice = await dialog.showOpenDialog(owner, {
        title,
        properties: ["openDirectory", "createDirectory"],
      });
      return choice.canceled ? null : (choice.filePaths[0] ?? null);
    },
    async file(title, extension) {
      const choice = await dialog.showOpenDialog(owner, {
        title,
        properties: ["openFile"],
        filters: [{ name: title, extensions: [extension] }],
      });
      return choice.canceled ? null : (choice.filePaths[0] ?? null);
    },
    async confirm(message, detail, button, decline = "Cancel") {
      const result = await dialog.showMessageBox(owner, {
        type: "question",
        message,
        detail,
        buttons: [decline, button],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      });
      return result.response === 1;
    },
    async notice(message, detail) {
      if (!owner.isDestroyed())
        await dialog.showMessageBox(owner, { type: "info", message, detail, buttons: ["OK"] });
    },
  };
}

function exited(pid: number) {
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ESRCH";
  }
}

export function vaultScope(options: {
  profile: string;
  userId: string;
  dialogs: VaultDialogs;
  places?: VaultScope["places"];
  settingUp?: VaultScope["settingUp"];
  current: () => boolean;
  quitting: () => boolean;
  handles: FielddHandleCoordinator;
}): VaultScope {
  const { handles, userId, profile, dialogs, current, quitting, places, settingUp } = options;
  let release: (() => void) | null = null;
  let asked = false;
  return {
    profile,
    dialogs,
    ...(places ? { places } : {}),
    ...(settingUp ? { settingUp } : {}),
    current,
    async pause() {
      release = handles.holdForMaintenance();
      if (!release) throw new VaultRefusal("pause");
      await handles.settled();
      const handle = handles.currentHandle;
      if (
        !current() ||
        !handle ||
        handle.info.userId !== userId ||
        handle.client.status !== "ready"
      )
        throw new VaultRefusal("pause");
      const snapshots = await Promise.all([
        readCensus(() => handle.client),
        readPlainCensus(() => handle.client),
      ]);
      if (snapshots.some((c) => !c.known || c.sessions.length !== 0))
        throw new VaultRefusal("sessions");
      if (!current() || handles.currentHandle !== handle) throw new VaultRefusal("pause");
      const stop = await requestConsentedStop(
        handle.client,
        { reason: "idle", sessions: [], native: true },
        30_000,
      );
      if (!stop.ok) throw new VaultRefusal(stop.live ? "sessions" : "pause");
      asked = true;
      const pids = [
        handle.info.pid,
        ...(handle.info.nativePid === null ? [] : [handle.info.nativePid]),
      ];
      // An RPC acknowledgement precedes exit. Never signal either daemon,
      // and let the worker independently check locks and live endpoints.
      const deadline = Date.now() + 40_000;
      while (!pids.every(exited)) {
        if (Date.now() >= deadline) throw new VaultRefusal("pause");
        await wait(100);
      }
      handle.client.close();
      if (stop.native !== "closed") throw new VaultRefusal("pause");
    },
    async resume() {
      release?.();
      release = null;
      if (!asked || quitting() || handles.isHeld) return true;
      await handles.ensure({ person: true });
      return true;
    },
  };
}
