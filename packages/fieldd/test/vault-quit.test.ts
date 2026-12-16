// A quit gives the vault back (2026-12-16). Once rosettad or the files worker has started, the profile holds a signed
// "external writer" record, and only a daemon stop that finished takes it away (bin.ts). An ordinary quit stops the
// native floor FIRST, so the stop's first step, withdrawing the vault's routes from the floor, had nobody to ask: it
// failed, the stop rejected, the record stood, and every later start answered `vault-busy` until the computer
// restarted. A floor that has exited serves no route, so its exit, on the kernel's word, stands for the withdrawal.
//
// The rows run fieldd's own entry as a real process on a vault (the idle stop's runs the daemon in this process, whose
// idle span no environment variable scales). The floor is a stand-in (stand-in-floor.ts, or the mock management server
// in this process), and the writer is a program that only runs.
import { spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { LAYOUT } from "@vibefield/contracts";
import { build } from "esbuild";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { bootstrap } from "../src";
import { attachStorage } from "../src/vault/adapters";
import { Vault } from "../src/vault/storage";
import { runAliasParentEnv } from "./native-harness";
import { NO_SESSIONS } from "./stand-in-floor";
import {
  bundledEntry,
  cleanup,
  idleProgram,
  type Program,
  program,
  reattaches,
  undoAll,
  until,
  type World,
  world,
} from "./vault-entry-world";
import { helloAs, WsRpc } from "./ws-rpc";

let entry: string;
beforeAll(async () => {
  entry = await bundledEntry();
}, 60_000);

afterEach(undoAll);

/** The stand-in floor as a program of its own, in the world's folder. */
async function floorProgram(w: World): Promise<Program> {
  const script = join(w.base, "floor.cjs");
  const pidFile = join(w.base, "floor.pid");
  await build({
    stdin: {
      contents:
        'import { runStandInFloor } from "./stand-in-floor";' +
        'void runStandInFloor(process.env["FIELD_NATIVE_DATA_DIR"], process.argv[2]);',
      resolveDir: import.meta.dirname,
    },
    outfile: script,
    bundle: true,
    platform: "node",
    format: "cjs",
    logLevel: "silent",
  });
  return program(w.base, "floor", `'${process.execPath}' '${script}' '${pidFile}'`);
}

/** The shell's connection to a fieldd that is ready. */
async function shellOf(w: World): Promise<{ ws: WebSocket; rpc: WsRpc }> {
  const record = join(w.profile, ...LAYOUT.PRODUCT_JSON);
  await until(() => existsSync(record), "fieldd's record", 30_000);
  const { port } = JSON.parse(readFileSync(record, "utf8")) as { port: number };
  const ws = new WebSocket(`ws://127.0.0.1:${port}`);
  cleanup.push(() => ws.terminate());
  await new Promise<void>((resolve, reject) => {
    ws.once("open", () => resolve());
    ws.once("error", reject);
  });
  const rpc = new WsRpc(ws);
  const token = readFileSync(join(w.profile, ...LAYOUT.SHELL_TOKEN), "utf8").trim();
  await helloAs(rpc, token, "shell-main");
  return { ws, rpc };
}

/** The shell's consented stop of the pair, asked again while the floor's inventory has not been read. Answers how the
 * floor went. */
async function stopPair(w: World, reason: "quit" | "update"): Promise<unknown> {
  const { rpc } = await shellOf(w);
  const deadline = Date.now() + 30_000;
  for (;;) {
    const answer = await rpc.attempt("system.shutdown", {
      reason,
      native: { stop: true, sessions: [] },
    });
    if (answer.ok) return (answer.result as { native?: unknown }).native;
    if (answer.error.data?.retryable !== true || Date.now() > deadline)
      throw new Error(`the stop was refused: ${answer.error.message}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

/** The steps of fieldd's stop that failed, as its log says them. */
function failedSteps(w: World): unknown[] {
  return readFileSync(join(w.base, "logs", "users", "1", "system", "fieldd.ndjson"), "utf8")
    .split("\n")
    .filter((line) => line.includes('"fieldd.lifecycle.stop_step_failed"'))
    .map((line) => (JSON.parse(line) as { attrs: { step: unknown } }).attrs.step);
}

describe.skipIf(process.platform === "win32")(
  "a stop whose floor has gone gives the vault back",
  () => {
    it.each(["quit", "update"] as const)(
      "the consented stop for %s, and the next start gets its vault",
      async (reason) => {
        const w = await world(entry);
        const floor = await floorProgram(w);
        const index = idleProgram(w.base, "rosettad");
        const env = { FIELDD_NATIVE_BIN: floor.path, FIELDD_ROSETTAD_BIN: index.path };
        const first = w.boot(env);
        await until(index.started, "the index daemon's start", 30_000);
        expect(w.fenced()).toBe(true);

        expect(await stopPair(w, reason)).toBe("closed");
        await first.ended;
        expect(failedSteps(w)).toEqual([]);
        expect(first.child.exitCode, first.stderr()).toBe(0);
        expect(w.fenced()).toBe(false);
        expect(existsSync(join(w.vault, "LOCK"))).toBe(false);

        rmSync(index.pidFile);
        const second = w.boot(env);
        await until(
          () => index.started() || second.child.exitCode !== null,
          "the index daemon's second start",
          30_000,
        );
        expect(second.child.exitCode, second.stderr()).toBeNull();
        expect(w.fenced()).toBe(true);
      },
      90_000,
    );

    it("the idle stop: no shell and no session for its whole span", async () => {
      const w = await world(entry);
      const floor = await floorProgram(w);
      spawn(floor.path, [], {
        env: { PATH: "/usr/bin:/bin", FIELD_NATIVE_DATA_DIR: w.profile, ...runAliasParentEnv() },
        stdio: "ignore",
      });
      await until(floor.started, "the floor's start", 30_000);
      const attachment = attachStorage(w.profile);
      if (attachment === undefined) throw new Error("the profile has no vault");
      cleanup.push(() => {
        try {
          attachment.vault.close();
        } catch {
          // the record stands: the row has said so already, and this process's end lets the lock go
        }
      });
      const index = idleProgram(w.base, "rosettad");
      const daemon = await bootstrap({
        dataDir: w.profile,
        storage: attachment.storage,
        logRoot: join(w.base, "logs", "users", "1"),
        rosettadBin: index.path,
        rosettadHome: join(w.base, "home"),
        agentSearchPath: join(w.base, "agents"),
        agentBrewPrefixes: [],
        filesHost: false,
        transcriptHost: false,
        shellRelaunch: null,
        shellAbsenceTimings: { IDLE_EXIT_MS: 300, IDLE_POLL_MS: 50 },
      });
      cleanup.push(() => daemon.stop().catch(() => undefined));
      let asked = false;
      daemon.onShutdownRequest(() => {
        asked = true;
      });
      await until(index.started, "the index daemon's start", 30_000);
      expect(w.fenced()).toBe(true);
      const { ws, rpc } = await shellOf(w);
      await rpc.call("system.shell.attach", {});
      ws.close();
      await until(() => asked, "the idle stop", 30_000);
      expect(daemon.nativeSupervisor.stateDetail).toContain("no window and no session used it");
      // bin.ts's own order: the record goes only after the daemon's stop resolved
      await daemon.stop();
      attachment.vault.confirmWritersStopped();
      attachment.vault.close();
      expect(failedSteps(w)).toEqual([]);
      expect(w.fenced()).toBe(false);
      reattaches(w.profile);
    }, 90_000);

    it("a signal, after the floor crashed", async () => {
      const w = await world(entry);
      const floor = await floorProgram(w);
      const index = idleProgram(w.base, "rosettad");
      const { child, stderr, ended } = w.boot({
        FIELDD_NATIVE_BIN: floor.path,
        FIELDD_ROSETTAD_BIN: index.path,
      });
      await until(index.started, "the index daemon's start", 30_000);
      process.kill(floor.pid(), "SIGKILL");
      child.kill("SIGTERM");
      await ended;
      expect(failedSteps(w)).toEqual([]);
      expect(child.exitCode, stderr()).toBe(0);
      expect(w.fenced()).toBe(false);
      reattaches(w.profile);
    }, 90_000);
  },
);

describe.skipIf(process.platform === "win32")("a floor that still runs keeps the record", () => {
  /** A ready fieldd with a writer, on a floor in this process: its pid is one that runs. */
  async function ready() {
    const w = await world(entry);
    const floor = await w.answer();
    floor.helloPid = process.pid;
    floor.observedState = NO_SESSIONS;
    const index = idleProgram(w.base, "rosettad");
    const booted = w.boot({ FIELDD_ROSETTAD_BIN: index.path });
    await until(index.started, "the index daemon's start", 30_000);
    return { w, floor, ...booted };
  }
  function kept(w: World): void {
    expect(failedSteps(w)).toEqual(["vault-routes"]);
    expect(w.fenced()).toBe(true);
    expect(() => Vault.attach(w.profile)).toThrow(/external writers/);
  }

  it("when it refuses to take a route down", async () => {
    const { w, floor, child, stderr, ended } = await ready();
    floor.meshServes.set("artifact-made-kept", {
      serveId: "artifact-made-kept",
      name: "made",
      listenPort: 4100,
      target: { kind: "dir", path: "/vault/capture" },
      url: "https://mock.ts.net:4100",
    });
    // every removal, not the next one alone: a reconcile of fieldd's own may ask before the stop does
    Object.defineProperty(floor, "failNextServeRemove", { get: () => true, set: () => undefined });
    child.kill("SIGTERM");
    await ended;
    expect(child.exitCode, stderr()).toBe(1);
    expect(floor.meshServes.has("artifact-made-kept")).toBe(true);
    kept(w);
  }, 90_000);

  it("when it cannot be reached: a link that is down is not an exit", async () => {
    const { w, floor, child, stderr, ended } = await ready();
    await floor.stop();
    child.kill("SIGTERM");
    await ended;
    expect(child.exitCode, stderr()).toBe(1);
    kept(w);
  }, 90_000);

  it("when it lingers past a consented stop and no longer answers", async () => {
    const { w, floor, child, stderr, ended } = await ready();
    floor.silentMethods.add("native.mesh.serve.list");
    expect(await stopPair(w, "quit")).toBe("lingering");
    await ended;
    expect(child.exitCode, stderr()).toBe(1);
    kept(w);
  }, 90_000);
});
