// A start that fails never locks the vault (2026-12-15). fieldd signs an "external writer" record into the profile
// because a program it started can outlive it and go on writing the vault; after a crash only a reboot proves such a
// program gone (vault/orphan.ts). The record used to be signed BEFORE the boot, so a floor slow to come up (a first
// run the operating system scans) ended the boot with the record standing, though no program that writes the vault had
// been started, and every later start answered `vault-busy` until the computer restarted. The record is signed when
// the first such program starts, and a floor still starting is waited for.
//
// Every row runs fieldd's own entry (src/bin.ts, bundled as its build bundles it) as a real process on a vault.
import { type ChildProcess, spawn } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  cpSync,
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
import { afterEach, beforeAll, describe, expect, inject, it } from "vitest";
import { MockMgmtServer, standInEndpoint } from "../src/testing/mock-mgmt";
import { initializeStorage } from "../src/vault/adapters";
import { requiredName } from "../src/vault/authority";
import { Vault } from "../src/vault/storage";
import {
  FILES_HOST_BUNDLE,
  isMusl,
  milleNativeFileName,
  milleTriple,
} from "../src/workspace/launch";
import { bundleFielddBin } from "./fieldd-bin-bundle";
import { runAliasParentEnv } from "./native-harness";

/** the stand-in programs are shell scripts, which Windows does not execute */
const posix = it.skipIf(process.platform === "win32");

let entry: string;
const cleanup: Array<() => void | Promise<void>> = [];

beforeAll(async () => {
  const dir = mkdtempSync(join(inject("fielddRunRoot"), "fence-"));
  entry = (await bundleFielddBin(dir)).bin;
  copyFileSync(inject("nativeStoragePath"), join(dir, "vf_record_acl.node"));
  const loro = createRequire(import.meta.url).resolve("loro-crdt");
  const wasm = [dirname(loro), join(dirname(loro), "..", "nodejs")]
    .map((at) => join(at, "loro_wasm_bg.wasm"))
    .find((path) => existsSync(path));
  if (wasm === undefined) throw new Error(`no loro_wasm_bg.wasm beside ${loro}`);
  copyFileSync(wasm, join(dir, "loro_wasm_bg.wasm"));
}, 60_000);

afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
});

async function until(read: () => boolean, what: string, ms: number): Promise<void> {
  const deadline = Date.now() + ms;
  while (!read()) {
    if (Date.now() >= deadline) throw new Error(`${what} did not happen within ${ms} ms`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** A program that runs, writes its pid and does nothing else until this row ends. */
function idleProgram(base: string, name: string): { path: string; started: () => boolean } {
  const path = join(base, name);
  const pidFile = join(base, `${name}.pid`);
  writeFileSync(path, `#!/bin/sh\necho $$ > '${pidFile}'\nexec sleep 300\n`);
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
  return { path, started: () => pid() > 1 };
}

interface World {
  base: string;
  profile: string;
  vault: string;
  /** the signed writer record stands in the profile */
  fenced(): boolean;
  boot(
    env: NodeJS.ProcessEnv,
    entryFile?: string,
  ): { child: ChildProcess; stderr(): string; ended: Promise<void> };
  /** the floor's endpoint starts answering */
  answer(): Promise<void>;
}

async function world(): Promise<World> {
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
  await initializeStorage(profile, vault);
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
    },
  };
}

/** A later start may take the vault: attach, then let it go. */
function reattaches(profile: string): void {
  const vault = Vault.attach(profile);
  expect(vault).toBeDefined();
  vault?.close();
}

describe("a start that fails leaves the vault free for the next one", () => {
  it("when the floor it started ends at once", async () => {
    const w = await world();
    // node reading an empty stdin: a floor that runs and is gone, on every platform
    const { child, stderr, ended } = w.boot({ FIELDD_NATIVE_BIN: process.execPath });
    await ended;
    expect(child.exitCode, stderr()).toBe(1);
    expect(stderr()).toContain("field-native did not come up");
    expect(w.fenced()).toBe(false);
    reattaches(w.profile);
  }, 60_000);

  it.skipIf(process.platform === "win32").each(["SIGKILL", "SIGTERM"] as const)(
    "when %s ends it while it waits for its floor",
    async (signal) => {
      const w = await world();
      const floor = idleProgram(w.base, "floor");
      const { child, stderr, ended } = w.boot({ FIELDD_NATIVE_BIN: floor.path });
      await until(floor.started, "the floor's start", 30_000);
      await new Promise((resolve) => setTimeout(resolve, 1_500)); // well inside the boot's wait
      const asked = Date.now();
      child.kill(signal);
      await ended;
      expect(w.fenced()).toBe(false);
      if (signal === "SIGTERM") {
        // asked, it leaves at once and hands the vault back itself
        expect(child.exitCode, stderr()).toBe(143);
        expect(Date.now() - asked).toBeLessThan(2_000);
        expect(existsSync(join(w.vault, "LOCK"))).toBe(false);
      }
      reattaches(w.profile);
    },
    60_000,
  );
});

describe("a floor still starting is waited for", () => {
  posix(
    "past the first ten seconds, and the start then finishes",
    async () => {
      const w = await world();
      const floor = idleProgram(w.base, "floor");
      const { child, stderr } = w.boot({ FIELDD_NATIVE_BIN: floor.path });
      await until(floor.started, "the floor's start", 30_000);
      await new Promise((resolve) => setTimeout(resolve, 13_000));
      expect(child.exitCode, stderr()).toBeNull();
      await w.answer();
      const record = join(w.profile, ...LAYOUT.PRODUCT_JSON);
      await until(() => existsSync(record) || child.exitCode !== null, "fieldd's record", 30_000);
      expect(child.exitCode, stderr()).toBeNull();
    },
    90_000,
  );
});

describe("a program that writes the vault is still guarded against", () => {
  posix(
    "a fieldd killed while one runs leaves its record, and a clean stop takes it away",
    async () => {
      const w = await world();
      await w.answer();
      const index = idleProgram(w.base, "rosettad");
      const first = w.boot({ FIELDD_ROSETTAD_BIN: index.path });
      await until(index.started, "the index daemon's start", 30_000);
      expect(w.fenced()).toBe(true);
      first.child.kill("SIGTERM");
      await first.ended;
      expect(first.child.exitCode, first.stderr()).toBe(0);
      expect(w.fenced()).toBe(false);
      reattaches(w.profile);

      rmSync(join(w.base, "rosettad.pid"));
      const second = w.boot({ FIELDD_ROSETTAD_BIN: index.path });
      await until(index.started, "the index daemon's second start", 30_000);
      second.child.kill("SIGKILL");
      await second.ended;
      expect(w.fenced()).toBe(true);
      expect(() => Vault.attach(w.profile)).toThrow(/external writers/);
    },
    90_000,
  );

  const triple = milleTriple(process.platform, process.arch, isMusl());
  it.skipIf(triple === null)(
    "the files worker alone raises the record",
    async () => {
      const w = await world();
      await w.answer();
      // a bundle with a files worker beside it: one that only runs, so nothing but its start is read here
      const dir = join(w.base, "bin");
      cpSync(dirname(entry), dir, { recursive: true });
      writeFileSync(
        join(dir, FILES_HOST_BUNDLE),
        "process.on('disconnect', () => process.exit(0));",
      );
      writeFileSync(join(dir, milleNativeFileName(triple as string)), "");
      const { child, stderr } = w.boot({}, join(dir, "bin.cjs"));
      await until(() => w.fenced() || child.exitCode !== null, "the writer record", 30_000);
      expect(child.exitCode, stderr()).toBeNull();
      expect(w.fenced()).toBe(true);
    },
    60_000,
  );

  it("a start with no such program signs nothing, ready or not", async () => {
    const w = await world();
    await w.answer();
    const { child, stderr } = w.boot({});
    const record = join(w.profile, ...LAYOUT.PRODUCT_JSON);
    await until(() => existsSync(record) || child.exitCode !== null, "fieldd's record", 30_000);
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    expect(child.exitCode, stderr()).toBeNull();
    expect(w.fenced()).toBe(false);
  }, 60_000);
});
