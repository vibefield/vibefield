import type { SpawnOptions, spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { PROTOCOL_VERSION } from "@vibefield/rosetta-protocol/protocol-version";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RosettadSupervisor } from "../src/rosettad-supervisor";

const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const stop of cleanup.splice(0)) await stop();
});

type Mode =
  | "ok"
  | "no-ack"
  | "no-capacity"
  | "no-sqlite"
  | "old-sqlite-version"
  | "wrong-sqlite"
  | "no-grant"
  | "unsupported"
  | "mismatch"
  | "detach"
  | "detach-before-rebuild"
  | "stuck"
  | "startup"
  | "rebuilding"
  | "stuck-rebuild";

function fixture(mode: Mode = "ok", managed = true, beforeWriter?: () => void) {
  const root = mkdtempSync(join(realpathSync.native(tmpdir()), "rosettad-storage-"));
  const data = join(root, "vault", "data");
  const scratchRoot = join(root, "vault", "work", "history");
  const profile = join(root, "profile");
  const tokenFile = join(profile, "auth", "token");
  const grantKeyFile = join(profile, "auth", "key");
  mkdirSync(data, { recursive: true });
  mkdirSync(scratchRoot, { recursive: true });
  let attached = true;
  let releaseChild: (() => void) | undefined;
  let signals = 0;
  const launches: Array<{ args: readonly string[]; env: SpawnOptions["env"] }> = [];
  const spawnProcess = ((_bin: string, args: readonly string[], options: SpawnOptions) => {
    launches.push({ args, env: options.env });
    const first = launches.length === 1;
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    const stdin = new PassThrough();
    const child = Object.assign(new EventEmitter(), {
      pid: 7654,
      exitCode: null as number | null,
      signalCode: null,
      stdout,
      stderr,
      stdin,
      kill: () => {
        signals++;
        if (mode === "stuck" || mode === "stuck-rebuild") {
          queueMicrotask(() => child.emit("error", new Error("signal failed")));
          return false;
        }
        queueMicrotask(() => exit(0));
        return true;
      },
    });
    function exit(code: number) {
      if (child.exitCode !== null) return;
      child.exitCode = code;
      stdout.end();
      stderr.end();
      child.emit("exit", code, null);
      child.emit("close", code, null);
    }
    stdin.on("finish", () => child.kill());
    stdin.on("data", (chunk) => {
      if (chunk.toString() === "stop\n") child.kill();
    });
    releaseChild = () => exit(0);
    setImmediate(() => {
      if (mode === "startup") return;
      if (managed && mode !== "unsupported" && mode !== "no-grant")
        stdout.write("@vf-capacity/2 1 67108864\n");
      if (args[0] === "rebuild") {
        if (mode === "rebuilding" || mode === "stuck-rebuild") return;
        return exit(0);
      }
      if (mode === "unsupported") {
        stderr.write("rosettad: unknown flag --scratch-root\n");
        return exit(1);
      }
      if (
        first &&
        ["mismatch", "detach-before-rebuild", "rebuilding", "stuck-rebuild"].includes(mode)
      ) {
        if (mode === "detach-before-rebuild") attached = false;
        stderr.write("rosettad: projection schema version 24 does not match 27\n");
        return exit(1);
      }
      if (mode === "detach") attached = false;
      const ready = {
        event: "ready",
        protocol_version: PROTOCOL_VERSION,
        origin: "http://127.0.0.1:11211",
        auth: { bearer: true, grants: true },
        ...(mode === "no-capacity" ? {} : { vault_capacity: 1 }),
        ...(mode === "no-sqlite"
          ? {}
          : {
              sqlite_version: mode === "old-sqlite-version" ? "3.53.2" : "3.54.1",
              sqlite_source_id:
                mode === "wrong-sqlite"
                  ? "unknown"
                  : "2026-10-16 14:45:20 555e07ef33f69a0957d24d8e555b702464a131d6f1607f4c3c1e4551e8e6ca76",
            }),
        ...(mode === "no-ack" ? {} : { capture_scratch: 1 }),
      };
      stdout.write(`${JSON.stringify(ready)}\n`);
    });
    return child;
  }) as unknown as typeof spawn;
  const supervisor = new RosettadSupervisor({
    bin: "rosettad",
    dbPath: join(data, "rosetta.db"),
    ...(managed
      ? {
          scratchRoot,
          reserveHistory: () => () => {},
          ...(beforeWriter === undefined ? {} : { beforeWriter }),
          checkStorage: () => {
            if (!attached) throw new Error("attachment lost");
          },
        }
      : {}),
    expectedProtocolVersion: PROTOCOL_VERSION,
    announceDir: join(profile, "daemons"),
    tokenFile,
    grantKeyFile,
    spawnProcess,
    timings: { STARTUP_TIMEOUT_MS: 20_000, SHUTDOWN_TIMEOUT_MS: 80, KILL_WAIT_MS: 80 },
  });
  cleanup.push(async () => {
    releaseChild?.();
    await supervisor.stop();
    rmSync(root, { recursive: true, force: true });
  });
  return {
    supervisor,
    launches,
    signals: () => signals,
    releaseChild: () => releaseChild?.(),
    data,
    scratchRoot,
    tokenFile,
    grantKeyFile,
    setAttached: (value: boolean) => {
      attached = value;
    },
  };
}

describe("managed History child storage", () => {
  it("keeps ownership after an unconfirmed exit instead of replacing a writer or allowing a clear", async () => {
    const { supervisor, launches, releaseChild } = fixture("stuck");
    expect(await supervisor.start()).toBeTruthy();
    expect(await supervisor.requestRestart()).toBeNull();
    expect(supervisor.state()).toMatchObject({ phase: "failed", pid: 7654, origin: null });
    expect(supervisor.credentials()).toBeNull();
    expect(await supervisor.start()).toBeNull();
    const clear = vi.fn();
    await expect(supervisor.restartAround(clear, "clearing")).rejects.toThrow(/did not exit/);
    expect(clear).not.toHaveBeenCalled();
    expect(launches).toHaveLength(1);
    await expect(supervisor.stop()).rejects.toThrow(/did not exit/);
    releaseChild();
    await expect(supervisor.stop()).resolves.toBeUndefined();
  });

  it.each(["startup", "rebuilding"] as const)(
    "ends a child if storage detaches before readiness during %s",
    async (mode) => {
      const { supervisor, launches, setAttached, signals } = fixture(mode);
      const pending = supervisor.start();
      const count = mode === "startup" ? 1 : 2;
      await vi.waitFor(() => expect(launches).toHaveLength(count));
      setAttached(false);
      await vi.waitFor(() => expect(signals()).toBeGreaterThan(0), { timeout: 6000 });
      expect(await pending).toBeNull();
      expect(supervisor.state()).toMatchObject({ phase: "failed", origin: null });
      expect(supervisor.credentials()).toBeNull();
      expect(launches).toHaveLength(count);
    },
  );

  it("does not release the vault on a stuck rebuild that reports a signal error", async () => {
    const { supervisor, launches, releaseChild } = fixture("stuck-rebuild");
    await supervisor.start();
    await vi.waitFor(() => expect(launches).toHaveLength(2));
    await expect(supervisor.stop()).rejects.toThrow(/did not exit/);
    releaseChild();
    await expect(supervisor.stop()).resolves.toBeUndefined();
    expect(launches).toHaveLength(2);
  });

  it("takes down a ready writer on detach and waits for an explicit verified restart", async () => {
    const { supervisor, setAttached, launches } = fixture();
    expect(await supervisor.start()).toBeTruthy();
    setAttached(false);
    await vi.waitFor(
      () => expect(supervisor.state()).toMatchObject({ phase: "failed", origin: null, pid: null }),
      { timeout: 10000 },
    );
    expect(supervisor.credentials()).toBeNull();
    expect(launches).toHaveLength(1);
    expect(await supervisor.requestRestart()).toBeNull();
    expect(launches).toHaveLength(1);
    setAttached(true);
    expect(await supervisor.requestRestart()).toBeTruthy();
    expect(launches).toHaveLength(2);
  }, 20000);
  it("binds serve, the schema rebuild and its new generation to the original scratch root", async () => {
    const { supervisor, launches, scratchRoot } = fixture("mismatch");
    await supervisor.start();
    await vi.waitFor(() => expect(supervisor.state().phase).toBe("ready"), { timeout: 10_000 });
    expect(launches.map(({ args }) => args[0])).toEqual(["serve", "rebuild", "serve"]);
    for (const { args, env } of launches) {
      expect(args).toContain("--scratch-root");
      expect(args).toContain("--capacity-stdio-v1");
      expect(args[args.indexOf("--scratch-root") + 1]).toBe(scratchRoot);
      expect(env).toMatchObject({
        TMPDIR: scratchRoot,
        TMP: scratchRoot,
        TEMP: scratchRoot,
        SQLITE_TMPDIR: scratchRoot,
      });
      expect(process.env.TMPDIR).not.toBe(scratchRoot);
    }
  });

  it("signs the vault's writer record before every serve and rebuild", async () => {
    const before: number[] = [];
    const world = fixture("mismatch", true, () => before.push(world.launches.length));
    await world.supervisor.start();
    await vi.waitFor(() => expect(world.supervisor.state().phase).toBe("ready"), {
      timeout: 10_000,
    });
    expect(world.launches.map(({ args }) => args[0])).toEqual(["serve", "rebuild", "serve"]);
    // each call found one launch fewer than the one it stood before
    expect(before).toEqual([0, 1, 2]);
  });

  it("starts nothing when the writer record cannot be signed", async () => {
    const { supervisor, launches, tokenFile } = fixture("ok", true, () => {
      throw new Error("the binding changed");
    });
    expect(await supervisor.start()).toBeNull();
    expect(supervisor.state().phase).toBe("failed");
    expect(launches).toHaveLength(0);
    expect(existsSync(tokenFile)).toBe(false);
  });

  it.each([
    "no-ack",
    "no-capacity",
    "no-sqlite",
    "old-sqlite-version",
    "wrong-sqlite",
    "no-grant",
    "unsupported",
    "detach",
    "detach-before-rebuild",
  ] as const)("fails closed without credentials or a retry on %s", async (mode) => {
    const { supervisor, launches, tokenFile, grantKeyFile } = fixture(mode);
    expect(await supervisor.start()).toBeNull();
    await vi.waitFor(() => expect(supervisor.state().phase).toBe("failed"), { timeout: 10_000 });
    expect(supervisor.state().origin).toBeNull();
    expect(supervisor.credentials()).toBeNull();
    await supervisor.stop();
    expect(launches).toHaveLength(1);
    expect(existsSync(tokenFile)).toBe(false);
    expect(existsSync(grantKeyFile)).toBe(false);
  });

  it.each(["data", "scratchRoot"] as const)("never recreates a missing managed %s", async (key) => {
    const rig = fixture();
    rmSync(rig[key], { recursive: true });
    expect(await rig.supervisor.start()).toBeNull();
    expect(rig.supervisor.state().phase).toBe("failed");
    expect(rig.launches).toHaveLength(0);
    expect(existsSync(rig[key])).toBe(false);
  });

  it("checks the attachment again before a clear while the child is down", async () => {
    const { supervisor, launches, scratchRoot } = fixture();
    expect(await supervisor.start()).toBe("http://127.0.0.1:11211");
    rmSync(scratchRoot, { recursive: true });
    const clear = vi.fn();
    await expect(supervisor.restartAround(clear, "clearing")).rejects.toThrow();
    expect(clear).not.toHaveBeenCalled();
    expect(launches).toHaveLength(1);
    expect(supervisor.state().phase).toBe("failed");
    expect(existsSync(scratchRoot)).toBe(false);
  });

  it("continues to support legacy daemons and creates the legacy data directory", async () => {
    const { supervisor, launches, data } = fixture("no-ack", false);
    rmSync(data, { recursive: true });
    expect(await supervisor.start()).toBe("http://127.0.0.1:11211");
    expect(existsSync(data)).toBe(true);
    expect(launches[0]?.args).not.toContain("--scratch-root");
  });
});

// The pinned Rosetta release supports managed capture. Exercise it whenever
// the normal verification job provides a binary, honoring a dedicated test build.
const managedBin = process.env["FIELDD_MANAGED_ROSETTAD_BIN"] || process.env["FIELDD_ROSETTAD_BIN"];
it.skipIf(!managedBin)(
  "serves a managed family and fences a detached restart with the real rosettad",
  async () => {
    const root = mkdtempSync(join(realpathSync.native(tmpdir()), "rosettad-vault-real-"));
    const profile = join(root, "profile");
    const data = join(root, "attachment", "data");
    const scratchRoot = join(root, "attachment", "work", "history");
    const exportRoot = join(root, "attachment", "work", "export");
    const home = join(root, "empty-home");
    for (const directory of [profile, data, scratchRoot, exportRoot, home]) {
      mkdirSync(directory, { recursive: true, mode: 0o700 });
    }
    const enrollFile = join(profile, "enrollment.json");
    const names = ["profile-work", "sparks"];
    writeFileSync(
      enrollFile,
      JSON.stringify({
        format: 2,
        stores: names.map((name) => ({ name, sources: [] })),
      }),
    );
    let attached = true;
    let heldBytes = 0;
    const supervisor = new RosettadSupervisor({
      bin: managedBin as string,
      home,
      dbPath: join(data, "rosetta.db"),
      scratchRoot,
      exportRoot,
      reserveHistory(peak) {
        heldBytes += peak;
        return () => {
          heldBytes -= peak;
        };
      },
      checkStorage() {
        if (!attached) throw new Error("attachment lost");
      },
      expectedProtocolVersion: PROTOCOL_VERSION,
      enrollFile,
      announceDir: join(profile, "daemons"),
      tokenFile: join(profile, "auth", "token"),
      grantKeyFile: join(profile, "auth", "key"),
      timings: { STARTUP_TIMEOUT_MS: 30_000 },
    });
    cleanup.push(async () => {
      await supervisor.stop();
      rmSync(root, { recursive: true, force: true });
    });
    const origin = await supervisor.start();
    expect(heldBytes).toBeGreaterThanOrEqual(64 * 1024 * 1024);
    expect(origin ?? "", supervisor.state().detail ?? "").toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    const response = await fetch(`${origin}/api/stores`, {
      headers: { authorization: supervisor.credentials()?.authorization ?? "" },
    });
    expect(response.status).toBe(200);
    const { stores } = (await response.json()) as { stores: Array<{ name: string }> };
    expect(stores.map((store) => store.name).sort()).toEqual(names);
    await vi.waitFor(
      () => {
        for (const name of names) {
          expect(existsSync(join(data, "rosetta.db.stores", name, "store.db"))).toBe(true);
        }
      },
      { timeout: 15_000 },
    );
    expect(existsSync(join(profile, "rosetta.db.stores"))).toBe(false);
    attached = false;
    expect(await supervisor.requestRestart()).toBeNull();
    expect(heldBytes).toBe(0);
    expect(supervisor.state().phase).toBe("failed");
    expect(supervisor.credentials()).toBeNull();
  },
  60_000,
);
