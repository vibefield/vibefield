import { execFile } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import type { BrowserWindow, Dialog } from "electron";
import type { FielddHandleCoordinator } from "./fieldd-handle-coordinator";
import { readCensus, readPlainCensus, requestConsentedStop } from "./pair-stop";
import type { DesktopResources } from "./resources";
import {
  type VaultDialogs,
  VaultRefusal,
  type VaultRunner,
  type VaultScope,
} from "./vault-maintenance";

function tools(resources: DesktopResources, env: NodeJS.ProcessEnv) {
  // Preview only. Never send an unrecognised verb to a released fieldd:
  // an older binary would interpret this as a request to start the daemon.
  if (resources.packaged || !resources.fielddNeedsNodeMode) return null;
  const entry = env["FIELDD_BIN"] ?? resources.fielddArgs[0];
  if (!entry || !isAbsolute(entry) || basename(entry) !== "bin.cjs") return null;
  const dir = dirname(entry);
  const exe = (name: string) => join(dir, process.platform === "win32" ? name + ".exe" : name);
  const rosettad = exe("rosettad");
  const native = exe("field-native");
  const sidecar = exe("truffle-sidecar");
  if (
    (env["FIELDD_ROSETTAD_BIN"] || resources.rosettadPath) !== rosettad ||
    (env["FIELDD_NATIVE_BIN"] ?? resources.fieldNativePath) !== native ||
    env["FIELD_NATIVE_SIDECAR_PATH"] !== sidecar
  )
    return null;
  try {
    const path = join(dir, "vault-tools.v1.json");
    const marker = lstatSync(path);
    if (
      !marker.isFile() ||
      marker.size > 2048 ||
      JSON.parse(readFileSync(path, "utf8"))?.version !== 1
    )
      return null;
    const suffixes =
      process.platform === "win32"
        ? ["-msvc"]
        : process.platform === "linux"
          ? ["-gnu", "-musl"]
          : [""];
    const bindings = suffixes
      .map((suffix) =>
        join(dir, "mille." + process.platform + "-" + process.arch + suffix + ".node"),
      )
      .filter((name) => lstatSync(name, { throwIfNoEntry: false })?.isFile());
    const mille = bindings[0];
    if (
      !mille ||
      bindings.length !== 1 ||
      (env["VF_MILLE_BINDING"] && env["VF_MILLE_BINDING"] !== mille)
    )
      return null;
    if (
      ![
        entry,
        rosettad,
        native,
        sidecar,
        join(dir, "vf_record_acl.node"),
        join(dir, "files-host.cjs"),
        join(dir, "loro_wasm_bg.wasm"),
      ].every((file) => lstatSync(file).isFile())
    )
      return null;
    return { entry, rosettad, mille };
  } catch {
    return null;
  }
}

export function vaultRunner(resources: DesktopResources, env = process.env): VaultRunner | null {
  if (!tools(resources, env)) return null;
  return (args, confirmation, activeProfile) =>
    new Promise((resolve, reject) => {
      const bound = tools(resources, env);
      if (!bound) throw new VaultRefusal("verification");
      const workerEnv: NodeJS.ProcessEnv = {
        ELECTRON_RUN_AS_NODE: "1",
        FIELDD_ROSETTAD_BIN: bound.rosettad,
        VF_MILLE_BINDING: bound.mille,
        ...(confirmation ? { VF_VAULT_CONFIRMATION: confirmation } : {}),
        ...(activeProfile ? { VF_VAULT_ACTIVE_PROFILE: activeProfile } : {}),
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
      execFile(
        resources.fielddCommand,
        [bound.entry, "--vault", ...args],
        {
          env: workerEnv,
          windowsHide: true,
          encoding: "utf8",
          maxBuffer: 1024 * 1024,
          ...(args[0] === "capabilities" ? { timeout: 15000 } : {}),
        },
        (error, stdout, stderr) => {
          // Neither argv nor an error (which can contain the full argv) crosses IPC.
          if (error) {
            const codes = [
              "confirmation",
              "space",
              "destination",
              "verification",
              "operation",
            ] as const;
            const code = codes.find(
              (value) => stderr.trim() === "Vault operation failed [" + value + "]",
            );
            reject(new VaultRefusal(code ?? (confirmation ? "operation" : "verification")));
            return;
          }
          try {
            const report: unknown = JSON.parse(stdout);
            if (typeof report === "object" && report !== null && !Array.isArray(report)) {
              resolve(report as Record<string, unknown>);
              return;
            }
          } catch {
            /* malformed output cannot authorize a write */
          }
          reject(new VaultRefusal(confirmation ? "operation" : "verification"));
        },
      );
    });
}

export function vaultDialogs(owner: BrowserWindow, dialog: Dialog): VaultDialogs {
  return {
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
    async confirm(message, detail, button) {
      const result = await dialog.showMessageBox(owner, {
        type: "question",
        message,
        detail,
        buttons: ["Cancel", button],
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
  current: () => boolean;
  quitting: () => boolean;
  handles: FielddHandleCoordinator;
}): VaultScope {
  const { handles, userId, profile, dialogs, current, quitting } = options;
  let release: (() => void) | null = null;
  let asked = false;
  return {
    profile,
    dialogs,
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
