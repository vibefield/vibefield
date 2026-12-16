// fieldd's own entry (src/bin.ts, bundled as its build bundles it) run as a real process on a vault: what
// vault-boot-fence.test.ts and vault-quit.test.ts share. Everything a row starts is stopped by `undoAll`. Test-local,
// not shipped.
import { type ChildProcess, spawn } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { LAYOUT } from "@vibefield/contracts";
import { expect, inject } from "vitest";
import { MockMgmtServer, standInEndpoint } from "../src/testing/mock-mgmt";
import { initializeStorage } from "../src/vault/adapters";
import { requiredName } from "../src/vault/authority";
import { Vault } from "../src/vault/storage";
import { bundleFielddBin } from "./fieldd-bin-bundle";
import { runAliasParentEnv } from "./native-harness";

/** Undone by `undoAll`, the last one first. */
export const cleanup: Array<() => void | Promise<void>> = [];
export async function undoAll(): Promise<void> {
  for (const fn of cleanup.splice(0).reverse()) await fn();
}

/** Bundle the entry into a folder of the run's, with the native files it looks for beside itself. */
export async function bundledEntry(): Promise<string> {
  const dir = mkdtempSync(join(inject("fielddRunRoot"), "fence-"));
  const entry = (await bundleFielddBin(dir)).bin;
  copyFileSync(inject("nativeStoragePath"), join(dir, "vf_record_acl.node"));
  const loro = createRequire(import.meta.url).resolve("loro-crdt");
  const wasm = [dirname(loro), join(dirname(loro), "..", "nodejs")]
    .map((at) => join(at, "loro_wasm_bg.wasm"))
    .find((path) => existsSync(path));
  if (wasm === undefined) throw new Error(`no loro_wasm_bg.wasm beside ${loro}`);
  copyFileSync(wasm, join(dir, "loro_wasm_bg.wasm"));
  return entry;
}

export async function until(read: () => boolean, what: string, ms: number): Promise<void> {
  const deadline = Date.now() + ms;
  while (!read()) {
    if (Date.now() >= deadline) throw new Error(`${what} did not happen within ${ms} ms`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

export interface Program {
  path: string;
  pidFile: string;
  /** the pid the latest start wrote, 0 before the first */
  pid(): number;
  started(): boolean;
}

/** A program that writes its pid and becomes `command` (a shell's words); ended with the row if it still runs. */
export function program(base: string, name: string, command: string): Program {
  const path = join(base, name);
  const pidFile = join(base, `${name}.pid`);
  writeFileSync(path, `#!/bin/sh\necho $$ > '${pidFile}'\nexec ${command}\n`);
  chmodSync(path, 0o755);
  const pid = (): number => Number(existsSync(pidFile) ? readFileSync(pidFile, "utf8") : "");
  cleanup.push(() => {
    if (pid() > 1) {
      try {
        process.kill(pid(), "SIGKILL");
      } catch {
        // already gone
      }
    }
  });
  return { path, pidFile, pid, started: () => pid() > 1 };
}

/** A program that runs, writes its pid and does nothing else until this row ends. */
export const idleProgram = (base: string, name: string): Program =>
  program(base, name, "sleep 300");

export interface World {
  base: string;
  profile: string;
  vault: string;
  /** the signed writer record stands in the profile */
  fenced(): boolean;
  boot(
    env: NodeJS.ProcessEnv,
    entryFile?: string,
  ): { child: ChildProcess; stderr(): string; ended: Promise<void> };
  /** the floor's endpoint starts answering: a stand-in floor in this process */
  answer(): Promise<MockMgmtServer>;
}

/** The account whose app data `earlierVault` holds. */
export const EARLIER_ACCOUNT = "login:first@example.invalid";
/** A vault as the build before boards, sparks, flow runs and plugin data lived in one bound it: History, publications
 * and one account's app data, with something kept in the first and the last. */
export async function earlierVault(profile: string, root: string): Promise<void> {
  await Vault.create(
    profile,
    root,
    [
      { kind: "history", subject: "local" },
      { kind: "publications", subject: "local" },
      { kind: "app-data", subject: EARLIER_ACCOUNT },
    ],
    async ([history, publications, appData]) => {
      if (!history || !publications || !appData) throw new Error("a dataset was not made");
      for (const path of [
        join(history.work, "export"),
        join(history.work, "history"),
        join(history.derived, "captured"),
        join(publications.data, "releases"),
      ])
        mkdirSync(path, { mode: 0o700 });
      writeFileSync(join(history.data, "kept"), "history");
      writeFileSync(join(appData.data, "kept"), "records");
    },
  );
}

export async function world(entry: string, bind = initializeStorage): Promise<World> {
  const base = realpathSync.native(mkdtempSync(join(tmpdir(), "vf-fence-")));
  cleanup.push(() => rmSync(base, { recursive: true, force: true, maxRetries: 5 }));
  const profile = join(base, "vf", ...LAYOUT.USERS_DIR, "1");
  const [logs, home, agents] = ["logs", "home", "agents"].map((name) => join(base, name)) as [
    string,
    string,
    string,
  ];
  for (const dir of [profile, logs, home, agents]) mkdirSync(dir, { recursive: true });
  const vault = join(base, "vault");
  await bind(profile, vault);
  return {
    base,
    profile,
    vault,
    fenced: () =>
      (JSON.parse(readFileSync(join(profile, requiredName), "utf8")) as { writerEpoch?: string })
        .writerEpoch !== undefined,
    boot: (env, entryFile = entry) => {
      const child = spawn(process.execPath, [entryFile], {
        env: {
          PATH: "/usr/bin:/bin",
          HOME: home,
          TMPDIR: tmpdir(),
          ...runAliasParentEnv(),
          FIELDD_USER_ROOT: profile,
          FIELDD_USER_ID: "01JTESTUSER000000000000001",
          FIELDD_CONTROL_PORT: "0",
          FIELDD_DATA_PORT: "0",
          FIELDD_AGENT_SEARCH_PATH: agents,
          FIELDD_AGENT_BREW_PREFIXES: "",
          FIELD_LOG_DIR: logs,
          FIELDD_ALLOW_LOG_DIR_OVERRIDE: "1",
          ...env,
        },
        stdio: ["ignore", "ignore", "pipe"],
      });
      let stderr = "";
      child.stderr?.on("data", (chunk: Buffer) => {
        stderr = (stderr + chunk.toString()).slice(-4_000);
      });
      const ended = new Promise<void>((resolve) => child.once("exit", () => resolve()));
      cleanup.push(async () => {
        if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
        await ended;
      });
      return { child, stderr: () => stderr, ended };
    },
    answer: async () => {
      mkdirSync(join(profile, "native", "run"), { recursive: true });
      writeFileSync(join(profile, "native", "pairing"), "ab".repeat(32));
      const floor = new MockMgmtServer(standInEndpoint(profile));
      await floor.start();
      cleanup.push(() => floor.stop());
      return floor;
    },
  };
}

/** A later start may take the vault: attach, then let it go. */
export function reattaches(profile: string): void {
  const vault = Vault.attach(profile);
  expect(vault).toBeDefined();
  vault?.close();
}
