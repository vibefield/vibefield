// A start that fails never locks the vault (2026-12-15). fieldd signs an "external writer" record into the profile
// because a program it started can outlive it and go on writing the vault; after a crash only a reboot proves such a
// program gone (vault/orphan.ts). The record used to be signed BEFORE the boot, so a floor slow to come up (a first
// run the operating system scans) ended the boot with the record standing, though no program that writes the vault had
// been started, and every later start answered `vault-busy` until the computer restarted. The record is signed when
// the first such program starts, and a floor still starting is waited for.
//
// Every row runs fieldd's own entry (src/bin.ts, bundled as its build bundles it) as a real process on a vault.
import { randomUUID } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { LAYOUT, LOG_STREAMS } from "@vibefield/contracts";
import { pairLogRoot } from "@vibefield/logging";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { LOCAL_KINDS } from "../src/vault/homes";
import * as metadata from "../src/vault/metadata";
import { Vault } from "../src/vault/storage";
import {
  FILES_HOST_BUNDLE,
  isMusl,
  milleNativeFileName,
  milleTriple,
} from "../src/workspace/launch";
import {
  bundledEntry,
  EARLIER_ACCOUNT,
  earlierVault,
  idleProgram,
  reattaches,
  undoAll,
  until,
  world,
} from "./vault-entry-world";

/** the stand-in programs are shell scripts, which Windows does not execute */
const posix = it.skipIf(process.platform === "win32");

let entry: string;
beforeAll(async () => {
  entry = await bundledEntry();
}, 60_000);

afterEach(undoAll);

describe("a start that fails leaves the vault free for the next one", () => {
  it("when the floor it started ends at once", async () => {
    const w = await world(entry);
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
      const w = await world(entry);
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
      const w = await world(entry);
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
      const w = await world(entry);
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
      const w = await world(entry);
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
    const w = await world(entry);
    await w.answer();
    const { child, stderr } = w.boot({});
    const record = join(w.profile, ...LAYOUT.PRODUCT_JSON);
    await until(() => existsSync(record) || child.exitCode !== null, "fieldd's record", 30_000);
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    expect(child.exitCode, stderr()).toBeNull();
    expect(w.fenced()).toBe(false);
  }, 60_000);
});

it.skipIf(process.platform === "win32")(
  "a board its drive will not read is named in fieldd's log by the vault, never by where the vault is",
  async () => {
    const w = await world(entry);
    const vault = Vault.attach(w.profile);
    const board = join(vault?.dataset("boards", "local").data ?? "", "docs", randomUUID());
    vault?.close();
    mkdirSync(board);
    writeFileSync(join(board, "current.json"), "{}", { mode: 0o000 });
    await w.answer();
    const { child, stderr } = w.boot({});
    const record = join(w.profile, ...LAYOUT.PRODUCT_JSON);
    await until(() => existsSync(record) || child.exitCode !== null, "fieldd's record", 30_000);
    expect(child.exitCode, stderr()).toBeNull();
    const log = join(
      pairLogRoot(join(w.base, "logs"), w.profile),
      `${LOG_STREAMS.SYSTEM_FIELDD}.ndjson`,
    );
    const said = () =>
      existsSync(log)
        ? readFileSync(log, "utf8")
            .split("\n")
            .find((row) => row.includes("current.json"))
        : undefined;
    await until(() => said() !== undefined, "the log's line", 10_000);
    const line = said();
    expect(line).toMatch(/open '<vault>\/datasets\/[0-9a-f-]+\/data\/docs\//);
    expect(line).not.toContain(basename(w.base));
  },
  60_000,
);

describe("a vault bound before boards and sparks lived in one opens again (2026-12-16)", () => {
  // Each is how an earlier run can leave a vault that it had opened without trouble. fieldd answered `vault-offline` to
  // both at every start, with the drive connected, and nothing in the app could clear it.
  const left: Record<string, (profile: string) => void> = {
    "a grant its last run never settled": (profile) => {
      const vault = Vault.attach(profile);
      const lease = vault?.session("history", "local").acquire("data", "write");
      lease?.reserve({ peak: 64 * 1024 * 1024, priority: "background" });
      lease?.abandon();
      vault?.detachLost();
    },
    "another account's dataset half made": (profile) => {
      const vault = Vault.attach(profile);
      const cut = vi.spyOn(metadata, "syncParent").mockImplementation((path) => {
        if (path.endsWith("descriptor.json")) throw new Error("the run ends here");
      });
      expect(() => vault?.dataset("app-data", "login:second@example.invalid", true)).toThrow();
      cut.mockRestore();
      vault?.close();
    },
  };
  it.each(Object.keys(left))(
    "with %s",
    async (what) => {
      const w = await world(entry, earlierVault);
      left[what]?.(w.profile);
      await w.answer();
      const record = join(w.profile, ...LAYOUT.PRODUCT_JSON);
      for (const start of ["first", "second"]) {
        rmSync(record, { force: true });
        const { child, stderr, ended } = w.boot({});
        await until(() => existsSync(record) || child.exitCode !== null, "fieldd's record", 30_000);
        expect(child.exitCode, `${start} start: ${stderr()}`).toBeNull();
        child.kill("SIGTERM");
        await ended;
        // Windows ends a process at once for any signal, so this one never stopped and the vault is still its own
        if (process.platform === "win32") return;
        expect(child.exitCode, stderr()).toBe(0);
      }
      const vault = Vault.attach(w.profile);
      if (vault === undefined) throw new Error("the vault did not attach");
      const catalog = vault.catalog();
      const kept = (kind: string, subject: string) =>
        readFileSync(join(vault.dataset(kind, subject).data, "kept"), "utf8");
      expect(kept("history", "local")).toBe("history");
      expect(kept("app-data", EARLIER_ACCOUNT)).toBe("records");
      vault.close();
      expect(new Set(catalog.datasets.map((d) => d.kind))).toEqual(
        new Set([...LOCAL_KINDS, "app-data"]),
      );
    },
    90_000,
  );
});
