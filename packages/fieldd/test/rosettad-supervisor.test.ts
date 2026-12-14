// RosettadSupervisor rows (AR-0, slice S2 + the review fixes): the kill matrix
// for the index daemon, against a SCRIPTED rosettad that speaks the real
// readiness contract (test/fixtures/fake-rosettad.mjs) — so every row runs in
// the ordinary gate with no cargo build behind it — plus opt-in rows against
// the REAL binary when FIELDD_ROSETTAD_BIN names it (`pnpm siblings:build`;
// `pnpm siblings` prints the path). State SEQUENCES are the assertions, never
// wall-clock precision: this host runs loaded.
import { type ChildProcess, type SpawnOptions, spawn } from "node:child_process";
import {
  closeSync,
  cpSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DeleteStoreResponse,
  LAYOUT,
  ReloadResponse,
  StatusStoresResponse,
  StoreSessionsResponse,
  StoresResponse,
  statusRuntimeKey,
} from "@vibefield/contracts";
import { grantAuthorization, mintGrant } from "@vibefield/rosetta-protocol/grants";
import { PROTOCOL_VERSION } from "@vibefield/rosetta-protocol/protocol-version";
import { afterEach, describe, expect, it } from "vitest";
import {
  ROSETTAD_UNCONFIGURED,
  type RosettadPhase,
  type RosettadState,
  RosettadSupervisor,
  type RosettadTimings,
  rosettadAllowOrigins,
  rosettadUnconfigured,
} from "../src/rosettad-supervisor";
import { expectPrivatePath, privateTempDir } from "./native-fs";
import { killDaemonTree } from "./native-harness";

const FAKE = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "fake-rosettad.mjs");

const T: Partial<RosettadTimings> = {
  STARTUP_TIMEOUT_MS: 1_500,
  SHUTDOWN_TIMEOUT_MS: 2_000,
  KILL_WAIT_MS: 1_000,
  RESTART_BASE_MS: 20,
  RESTART_MAX_MS: 80,
  STABLE_AFTER_MS: 10_000,
  RESTART_MAX: 3,
  RESTART_WINDOW_MS: 5_000,
};

/** Item 92 — the bounds every row whose words trail the exit runs under (FAKE_ROSETTAD_LATE_STDERR_MS). The words
 * trail the exit by the delay plus the fake's helper waking after it, and at nice 19 under a load of 362 that wake ran
 * past the product's 1 s (`STDERR_DRAIN_MS`): the crash row read "its stderr still open after 1000 ms", and the old
 * binary was retried. What those rows prove is that the exit is composed when stderr ENDS, so they test what the
 * words classify, never a bound, and both bounds a trail can meet stand wide of any wake:
 * - the drain (5 s);
 * - the startup bound, counted from the spawn (6 s). The rig's 1.5 s answered "did not become ready in time" first
 *   once the wake passed ~1.2 s. It stays above the drain, so a stderr held past the drain still reads as the drain's
 *   answer.
 * What happens AT a bound is its own row, on `T` (the drain's: 200 ms against a 3 s trail). */
const LATE_DRAIN: Partial<RosettadTimings> = {
  ...T,
  STDERR_DRAIN_MS: 5_000,
  STARTUP_TIMEOUT_MS: 6_000,
};

let sups: RosettadSupervisor[] = [];
let dirs: string[] = [];
let strays: ChildProcess[] = [];

afterEach(async () => {
  for (const s of sups) await s.stop();
  sups = [];
  // Item 363: a stray rosettad writes under its root until it is gone, so its exit is awaited before the removal.
  await Promise.all(strays.map((p) => killDaemonTree(p)));
  strays = [];
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
  dirs = [];
});

function tmp(): string {
  const d = privateTempDir(join(tmpdir(), "vf-rosettad-"));
  dirs.push(d);
  return d;
}

// The fixture's stderr is part of the protocol being tested. Nx adds
// FORCE_COLOR even under NO_COLOR, which makes Node print a startup warning
// before the fake daemon has spoken. Keep the child independent of Nx's UI.
function fakeEnvironment(overrides: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env = { ...process.env, ...overrides };
  delete env["FORCE_COLOR"];
  return env;
}

/** The fake speaks through the spawn seam: `bin` stays the honest "what would
 * be spawned" string while the child is node running the script. */
function fakeSpawner(mode: string, extraEnv: Record<string, string> = {}): typeof spawn {
  return ((_bin: string, args: readonly string[], options: SpawnOptions) =>
    spawn(process.execPath, [FAKE, ...args], {
      ...options,
      env: fakeEnvironment({ ...options.env, FAKE_ROSETTAD_MODE: mode, ...extraEnv }),
    })) as unknown as typeof spawn;
}

/** AR-8b — where a root's per-start credential files go (LAYOUT's segments,
 * spelled from the registry like daemon.ts spells them) */
function authFiles(root: string): { tokenFile: string; grantKeyFile: string } {
  return {
    tokenFile: join(root, ...LAYOUT.INDEX_TOKEN_FILE),
    grantKeyFile: join(root, ...LAYOUT.INDEX_GRANT_KEY_FILE),
  };
}

function rig(
  mode: string,
  extra: Partial<ConstructorParameters<typeof RosettadSupervisor>[0]> & { root?: string } = {},
) {
  const { root: givenRoot, ...options } = extra;
  const root = givenRoot ?? tmp();
  const transitions: RosettadState[] = [];
  const sup = new RosettadSupervisor({
    bin: "/nonexistent/rosettad-stand-in",
    dbPath: join(root, "index", "rosetta.db"),
    announceDir: join(root, "index", "daemons"),
    ...authFiles(root),
    expectedProtocolVersion: PROTOCOL_VERSION,
    spawnProcess: fakeSpawner(mode),
    timings: T,
    ...options,
  });
  sup.on("transition", (s: RosettadState) => transitions.push(s));
  sups.push(sup);
  return { sup, root, transitions, phases: () => transitions.map((s) => s.phase) };
}

const until = async (cond: () => boolean, ms = 4_000, what = "condition"): Promise<void> => {
  const deadline = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > deadline) throw new Error(`until(${what}): never held within ${ms}ms`);
    await new Promise((r) => setTimeout(r, 15));
  }
};

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** A daemon NOT under any supervisor — the orphan a dead fieldd leaves behind.
 * Resolves once it has said ready (its announce file exists by then). */
async function orphan(
  bin: string,
  root: string,
  env: Record<string, string> = {},
  extraArgs: readonly string[] = [],
): Promise<{ pid: number; origin: string; announce: string; proc: ChildProcess }> {
  const args = [
    "serve",
    "--db",
    join(root, "index", "rosetta.db"),
    "--addr",
    "127.0.0.1:0",
    "--json",
    "--announce",
    "--announce-dir",
    join(root, "index", "daemons"),
    "--home",
    join(root, "home"),
    ...extraArgs,
  ];
  mkdirSync(join(root, "index"), { recursive: true });
  const proc =
    bin === FAKE
      ? spawn(process.execPath, [FAKE, ...args], { env: fakeEnvironment(env) })
      : spawn(bin, args, { env: { ...process.env, ...env } });
  strays.push(proc);
  return new Promise((resolve, reject) => {
    let out = "";
    let err = "";
    proc.stdout?.setEncoding("utf8");
    proc.stderr?.setEncoding("utf8");
    proc.stderr?.on("data", (c: string) => {
      err += c;
    });
    proc.on("exit", (code) => reject(new Error(`orphan exited ${code} before ready: ${err}`)));
    proc.stdout?.on("data", (chunk: string) => {
      out += chunk;
      const line = out.split("\n").find((l) => l.includes('"ready"'));
      if (line === undefined) return;
      const ready = JSON.parse(line) as { origin: string; announce: string };
      resolve({ pid: proc.pid as number, origin: ready.origin, announce: ready.announce, proc });
    });
  });
}

describe("RosettadSupervisor — the index daemon's kill matrix (AR-0 S2)", () => {
  it("ready → announce file present → stop() requests shutdown, awaits the exit, the file is gone", async () => {
    const { sup, root } = rig("ok");
    const origin = await sup.start();
    expect(origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    const s = sup.state();
    expect(s.phase).toBe("ready");
    expect(s.origin).toBe(origin);
    expect(s.protocolVersion).toBe(PROTOCOL_VERSION);
    expect(s.pid).not.toBeNull();
    const pid = s.pid as number;
    // the announce file is rosetta's contract with sibling apps (RFC 007): a
    // pid-named JSON under the announce dir — HERE fieldd's private one, never
    // rosetta's shared default — and the ready line names it
    expect(s.announce).toBe(join(root, "index", "daemons", `${pid}.json`));
    expect(existsSync(s.announce as string)).toBe(true);
    const announced = JSON.parse(readFileSync(s.announce as string, "utf8"));
    expect(announced.origin).toBe(origin);
    expect(announced.schema).toBe("rosetta-daemon/1");
    // the projection (FielddHealth.rosettad) is the phase — the origin and the
    // announce path are fieldd-internal (EL7: rosettad is unauthenticated)
    expect(sup.health()).toEqual({
      phase: "ready",
      detail: null,
      pid,
      protocolVersion: PROTOCOL_VERSION,
    });
    expect(Object.keys(sup.health()).sort()).toEqual(["detail", "phase", "pid", "protocolVersion"]);

    await sup.stop();
    expect(sup.state().phase).toBe("stopped");
    expect(alive(pid)).toBe(false); // stop() resolved AFTER the real exit
    expect(readdirSync(join(root, "index", "daemons"))).toEqual([]); // the shutdown guard ran
    expect(sup.state().origin).toBeNull();
  });

  it("a crash after ready restarts the daemon: a NEW pid, ready again, the interim state carries its last stderr", async () => {
    const { sup, transitions, phases } = rig("crash-after-ready");
    const first = await sup.start();
    expect(first).not.toBeNull();
    const firstPid = sup.state().pid as number;
    // the fake exits 3 shortly after ready; the supervisor must notice, say so,
    // and bring a fresh generation up — never two children at once
    await until(
      () => sup.state().phase === "ready" && sup.state().pid !== firstPid,
      4_000,
      "a second ready generation",
    );
    expect(phases()).toContain("restarting");
    const restarting = transitions.find((t) => t.phase === "restarting");
    // the detail names the exit AND what the daemon said last — the lock error
    // or the panic is what a human needs, never a bare code
    expect(restarting?.detail).toMatch(/exited \(3\)/);
    expect(restarting?.detail).toMatch(/simulated crash after ready/);
    expect(alive(firstPid)).toBe(false);
    expect(sup.state().origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    await sup.stop();
  });

  it("a bogus binary path is TERMINAL: failed, no child, no retry, and start() resolves null", async () => {
    const root = tmp();
    const sup = new RosettadSupervisor({
      bin: join(root, "does-not-exist", "rosettad"),
      dbPath: join(root, "index", "rosetta.db"),
      announceDir: join(root, "index", "daemons"),
      ...authFiles(root),
      expectedProtocolVersion: PROTOCOL_VERSION,
      timings: T,
    });
    sups.push(sup);
    const phases: RosettadPhase[] = [];
    sup.on("transition", (s: RosettadState) => phases.push(s.phase));
    expect(await sup.start()).toBeNull();
    await until(() => sup.state().phase === "failed", 2_000, "failed");
    const s = sup.state();
    expect(s.detail).toMatch(/ENOENT/);
    expect(s.detail).toContain("does-not-exist");
    expect(s.pid).toBeNull();
    // the control: an honest terminal state STAYS — nothing schedules a retry
    await new Promise((r) => setTimeout(r, 250));
    expect(sup.state().phase).toBe("failed");
    expect(phases.filter((p) => p === "restarting")).toEqual([]);
  });

  it("a protocol mismatch is TERMINAL and the wrong daemon is put down", async () => {
    const { sup } = rig("wrong-protocol");
    expect(await sup.start()).toBeNull();
    const s = sup.state();
    expect(s.phase).toBe("failed");
    expect(s.detail).toMatch(/protocol 1 .* expects \d+/);
    const pid = s.pid;
    await until(() => sup.state().pid === null, 3_000, "the mismatched child reaped");
    if (pid !== null) expect(alive(pid)).toBe(false);
    expect(sup.state().phase).toBe("failed"); // still terminal after the reap
  });

  it("a non-loopback origin is refused as terminal (the daemon must never be reachable off-host)", async () => {
    const { sup } = rig("bad-origin");
    expect(await sup.start()).toBeNull();
    expect(sup.state().phase).toBe("failed");
    expect(sup.state().detail).toMatch(/non-loopback/);
  });

  it("a daemon that never says ready is restarted with backoff, then bounded: failed + requestRestart", async () => {
    const { sup, phases } = rig("silent", {
      timings: { ...T, STARTUP_TIMEOUT_MS: 120, RESTART_MAX: 2, RESTART_WINDOW_MS: 10_000 },
    });
    expect(await sup.start()).toBeNull();
    await until(() => sup.state().phase === "failed", 6_000, "intensity trip");
    expect(sup.state().detail).toMatch(/restart intensity exceeded/);
    // exactly RESTART_MAX retries were scheduled before the machine gave up
    expect(phases().filter((p) => p === "restarting").length).toBeGreaterThanOrEqual(2);
    // the affordance: a human says try again → the window resets, one launch runs
    const again = sup.requestRestart();
    await until(
      () => sup.state().phase === "starting" || sup.state().phase === "restarting",
      1_000,
    );
    expect(await again).toBeNull(); // the fake is still silent — but it TRIED
    await sup.stop();
  });

  it("a crash before any output restarts (non-terminal) with its stderr in the detail, and stop() during the retry window is clean", async () => {
    const { sup, transitions } = rig("crash-on-start");
    expect(await sup.start()).toBeNull();
    await until(() => sup.state().phase === "restarting", 2_000);
    expect(transitions.find((t) => t.phase === "restarting")?.detail).toMatch(
      /exited \(2\) — fake rosettad: refusing to start/,
    );
    await sup.stop();
    expect(sup.state().phase).toBe("stopped");
    await new Promise((r) => setTimeout(r, 150));
    expect(sup.state().phase).toBe("stopped"); // the pending retry was cancelled
  });

  // Item 65 — the exit is composed when stderr has ENDED. Node fires 'exit' before the child's stdio drains, so on a
  // loaded host the last words (a refusal, the wrong binary's flag error, rosetta's schema mismatch) could land after
  // the detail was written and the retry scheduled. FAKE_ROSETTAD_LATE_STDERR_MS makes that order deterministic: a
  // grandchild holding the inherited stderr writes them after the fake has exited.
  const LATE = { FAKE_ROSETTAD_LATE_STDERR_MS: "300" };

  it("item 65 — a crash whose last words reach stderr AFTER its exit still carries them in the detail", async () => {
    const { sup, transitions } = rig("crash-on-start", {
      spawnProcess: fakeSpawner("crash-on-start", LATE),
      timings: LATE_DRAIN,
    });
    expect(await sup.start()).toBeNull();
    await until(() => sup.state().phase === "restarting", 4_000);
    expect(transitions.find((t) => t.phase === "restarting")?.detail).toMatch(
      /exited \(2\) — fake rosettad: refusing to start/,
    );
    await sup.stop();
  });

  it("item 65 — an older binary whose words trail its exit is TERMINAL at once: never retried as a crash", async () => {
    const handed: Handed[] = [];
    const { sup, phases } = rig("old-binary", {
      spawnProcess: handingSpawner("old-binary", handed, LATE),
      timings: LATE_DRAIN,
    });
    expect(await sup.start()).toBeNull();
    await until(() => sup.state().phase === "failed", 4_000, "failed");
    expect(sup.state().detail).toMatch(/does not know --token-file.*wrong binary/);
    // and stays there: one generation, no retry scheduled for it
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(sup.state().phase).toBe("failed");
    expect(handed).toHaveLength(1);
    expect(phases()).not.toContain("restarting");
  });

  it("item 65 — a stderr something else holds open past the drain bound: the exit is composed AT the bound, and the detail says the stream was still open", async () => {
    const { sup, transitions } = rig("crash-on-start", {
      spawnProcess: fakeSpawner("crash-on-start", { FAKE_ROSETTAD_LATE_STDERR_MS: "3000" }),
      timings: { ...T, STDERR_DRAIN_MS: 200 },
    });
    const started = Date.now();
    expect(await sup.start()).toBeNull();
    await until(() => sup.state().phase === "restarting", 2_000);
    // composed at the bound, never when the grandchild lets go of the pipe (3 s)
    expect(Date.now() - started).toBeLessThan(2_500);
    expect(transitions.find((t) => t.phase === "restarting")?.detail).toBe(
      "rosettad exited (2); its stderr still open after 200 ms",
    );
    await sup.stop();
  });

  it("requestRestart on a LIVE daemon bounces it — a new pid, ready again — without charging the intensity window", async () => {
    // RESTART_MAX 1: a single charged stamp inside the window means the NEXT
    // crash trips to "failed". A requested exit must not be that stamp.
    const { sup, transitions } = rig("ok", { timings: { ...T, RESTART_MAX: 1 } });
    await sup.start();
    const firstPid = sup.state().pid as number;
    const origin = await sup.requestRestart();
    expect(origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect(sup.state().phase).toBe("ready");
    const secondPid = sup.state().pid as number;
    expect(secondPid).not.toBe(firstPid);
    expect(alive(firstPid)).toBe(false);
    expect(
      transitions.some((t) => t.phase === "restarting" && t.detail === "restart requested"),
    ).toBe(true);
    // the witness: one genuine crash is still within the budget, so the daemon
    // comes back — had the request burnt a stamp, this would be "failed"
    process.kill(secondPid, "SIGKILL");
    await until(
      () => sup.state().phase === "ready" && sup.state().pid !== secondPid,
      4_000,
      "a third generation after one real crash",
    );
    expect(sup.state().phase).toBe("ready");
    await sup.stop();
  });

  it("HD-1 — restartAround runs its work while nothing of rosettad's runs, as one launch; a throw still gets the daemon back", async () => {
    const { sup, transitions } = rig("ok", { timings: { ...T, RESTART_MAX: 1 } });
    await sup.start();
    const firstPid = sup.state().pid as number;
    let seen: { alive: boolean; pid: number | null; joined: boolean } | null = null;
    let joined: Promise<string | null> | null = null;
    const ORIGIN = /^http:\/\/127\.0\.0\.1:\d+$/;
    await sup.restartAround(async () => {
      // a requested restart that arrives meanwhile joins this launch: it spawns nothing under the work
      joined = sup.requestRestart();
      await new Promise((resolve) => setTimeout(resolve, 60));
      seen = {
        alive: alive(firstPid),
        pid: sup.state().pid,
        joined: sup.state().phase === "restarting",
      };
    }, "clearing History");
    expect(seen).toEqual({ alive: false, pid: null, joined: true });
    expect(
      transitions.some((t) => t.phase === "restarting" && t.detail === "clearing History"),
    ).toBe(true);
    // the restart that waited then runs its own bounce, over the generation this launched
    expect(await (joined as unknown as Promise<string | null>)).toMatch(ORIGIN);
    expect(sup.state().phase).toBe("ready");
    const bouncedPid = sup.state().pid as number;
    expect(bouncedPid).not.toBe(firstPid);
    // alone, it answers the fresh generation's origin
    expect(await sup.restartAround(() => undefined, "clearing History")).toMatch(ORIGIN);
    const secondPid = sup.state().pid as number;
    expect(secondPid).not.toBe(bouncedPid);
    expect(alive(bouncedPid)).toBe(false);

    // work that throws: the throw is the caller's, and a daemon is serving again
    await expect(
      sup.restartAround(() => {
        throw new Error("the move failed");
      }, "clearing History"),
    ).rejects.toThrow("the move failed");
    expect(sup.state().phase).toBe("ready");
    expect(sup.state().pid).not.toBe(secondPid);
    expect(alive(secondPid)).toBe(false);
    // uncharged: one real crash after it still comes back (RESTART_MAX 1)
    const thirdPid = sup.state().pid as number;
    process.kill(thirdPid, "SIGKILL");
    await until(
      () => sup.state().phase === "ready" && sup.state().pid !== thirdPid,
      4_000,
      "a generation after one real crash",
    );
    await sup.stop();
    expect(await sup.restartAround(() => undefined, "clearing History")).toBeNull();
  });

  it("an orphan rosettad over the same projection (a dead fieldd's child) is put down before the new generation starts", async () => {
    const root = tmp();
    const left = await orphan(FAKE, root, { FAKE_ROSETTAD_MODE: "ok" });
    expect(existsSync(left.announce)).toBe(true);
    expect(alive(left.pid)).toBe(true);
    // a status probe on the announced origin answers as rosettad — the
    // identity the orphan pass requires before it signals anything
    const status = await fetch(`${left.origin}/api/status`);
    expect(status.headers.get("x-rosetta-protocol-version")).toBe(String(PROTOCOL_VERSION));

    const { sup } = rig("ok", { root });
    const origin = await sup.start();
    expect(origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect(sup.state().pid).not.toBe(left.pid);
    expect(alive(left.pid)).toBe(false); // put down first
    expect(existsSync(left.announce)).toBe(false);
    // only the new generation's file remains
    expect(readdirSync(join(root, "index", "daemons"))).toEqual([`${sup.state().pid}.json`]);
    await sup.stop();
  });

  it("the orphan pass removes a stale file (dead pid) and leaves a live pid that does not answer as rosettad alone", async () => {
    const root = tmp();
    const dir = join(root, "index", "daemons");
    mkdirSync(dir, { recursive: true });
    // a pid that is certainly dead: a child that already exited
    const gone = spawn(process.execPath, ["-e", ""]);
    await new Promise<void>((resolve) => gone.on("exit", () => resolve()));
    const deadPid = gone.pid as number;
    const announce = (pid: number, origin: string) =>
      `${JSON.stringify({
        schema: "rosetta-daemon/1",
        origin,
        pid,
        protocol_version: PROTOCOL_VERSION,
        db: join(root, "index", "rosetta.db"),
        started_at: Date.now(),
      })}\n`;
    writeFileSync(join(dir, `${deadPid}.json`), announce(deadPid, "http://127.0.0.1:65000"));
    // OUR OWN pid is alive, but nothing rosetta-shaped answers on port 1 —
    // an unproven identity is never signalled (pid reuse is the risk)
    writeFileSync(join(dir, `${process.pid}.json`), announce(process.pid, "http://127.0.0.1:1"));
    writeFileSync(join(dir, "garbage.json"), "not json\n");
    writeFileSync(
      join(dir, "other-schema.json"),
      `${JSON.stringify({ schema: "rosetta-daemon/99" })}\n`,
    );

    const { sup } = rig("ok", { root, timings: { ...T, ORPHAN_PROBE_TIMEOUT_MS: 500 } });
    expect(await sup.start()).toMatch(/^http:/);
    const remaining = readdirSync(dir).sort();
    expect(remaining).toContain(`${process.pid}.json`); // left alone
    expect(remaining).toContain("other-schema.json"); // not ours to judge
    expect(remaining).not.toContain(`${deadPid}.json`); // stale, removed
    expect(remaining).not.toContain("garbage.json"); // never an announcement
    expect(remaining).toContain(`${sup.state().pid}.json`);
    await sup.stop();
  });

  it("the unconfigured projection is honest, frozen, and carries no origin field at all", () => {
    expect(ROSETTAD_UNCONFIGURED.phase).toBe("unconfigured");
    expect(ROSETTAD_UNCONFIGURED.detail).toContain("FIELDD_ROSETTAD_BIN");
    expect(Object.isFrozen(ROSETTAD_UNCONFIGURED)).toBe(true);
    expect(Object.keys(ROSETTAD_UNCONFIGURED).sort()).toEqual([
      "detail",
      "phase",
      "pid",
      "protocolVersion",
    ]);
  });

  it("a packaged fieldd says it in a person's words — no variable, no daemon's name (AR-8, L3)", () => {
    // vitest runs fieldd from source, so the constant above is the developer's
    // sentence; the packaged one is the single executable's
    // (verify-history-package.mjs reads it from the real SEA).
    const packaged = rosettadUnconfigured(true);
    expect(packaged).toEqual({ ...ROSETTAD_UNCONFIGURED, detail: packaged.detail });
    expect(Object.isFrozen(packaged)).toBe(true);
    expect(rosettadUnconfigured(false)).toEqual(ROSETTAD_UNCONFIGURED);
    const words = packaged.detail ?? "";
    expect(words).not.toMatch(/FIELDD|rosettad|_BIN|\(/);
    expect(words).toContain("VibeField");
    // it completes the frame every door says it in, so it starts lower-case
    expect(`the agent index is unconfigured: ${words}`).toMatch(
      /^the agent index is unconfigured: [a-z]/,
    );
  });
});

/** What the supervisor handed one spawn, read AT the spawn — the files exist
 * then and are gone once the generation is ready. */
interface Handed {
  args: string[];
  tokenFile: string;
  grantKeyFile: string;
  token: string;
  key: Buffer;
}

function handingSpawner(
  mode: string,
  handed: Handed[],
  extraEnv: Record<string, string> = {},
): typeof spawn {
  return ((_bin: string, args: readonly string[], options: SpawnOptions) => {
    const value = (flag: string): string => args[args.indexOf(flag) + 1] as string;
    const tokenFile = value("--token-file");
    const grantKeyFile = value("--grant-key-file");
    expectPrivatePath(tokenFile, 0o600);
    expectPrivatePath(grantKeyFile, 0o600);
    expectPrivatePath(dirname(tokenFile), 0o700);
    if (process.platform === "win32") {
      expect(options.env?.["ROSETTAD_STOP_ON_STDIN_EOF"]).toBe("1");
      expect(options.stdio).toEqual(["pipe", "pipe", "pipe"]);
    }
    handed.push({
      args: [...args],
      tokenFile,
      grantKeyFile,
      token: readFileSync(tokenFile, "latin1"),
      key: readFileSync(grantKeyFile),
    });
    return spawn(process.execPath, [FAKE, ...args], {
      ...options,
      env: fakeEnvironment({ ...options.env, FAKE_ROSETTAD_MODE: mode, ...extraEnv }),
    });
  }) as unknown as typeof spawn;
}

const statusWith = async (
  origin: string,
  authorization?: string,
): Promise<{ status: number; reason: string | null; protocol: string | null }> => {
  const response = await fetch(
    `${origin}/api/status`,
    authorization === undefined ? {} : { headers: { authorization } },
  );
  await response.body?.cancel();
  return {
    status: response.status,
    reason: response.headers.get("x-rosetta-auth"),
    protocol: response.headers.get("x-rosetta-protocol-version"),
  };
};

// AR-8b (RO-1, RO-10; rosetta docs/AUTH.md) — every generation behind a
// credential: a fresh bearer and grant key per start, owner-only files the
// daemon reads once and fieldd removes the moment it is ready, the pair held in
// memory beside the origin and never in the state; a daemon that does not
// enforce access, or does not know the flags, is the wrong binary.
describe("RosettadSupervisor — MA-3f's export root", () => {
  const flagOf = (args: readonly string[]) =>
    args.flatMap((arg, at) => (arg === "--export-root" ? [args[at + 1]] : []));

  it("names it on `serve`, and names nothing when fieldd could not make the folder", async () => {
    const handed: Handed[] = [];
    const { sup } = rig("ok", {
      spawnProcess: handingSpawner("ok", handed),
      exportRoot: "/users/u/drive/import",
    });
    await sup.start();
    expect(flagOf((handed[0] as Handed).args)).toEqual(["/users/u/drive/import"]);
    await sup.stop();

    const bare: Handed[] = [];
    const { sup: without } = rig("ok", { spawnProcess: handingSpawner("ok", bare) });
    await without.start();
    expect(flagOf((bare[0] as Handed).args)).toEqual([]);
    await without.stop();
  });
});

describe("RosettadSupervisor — every generation behind a credential (AR-8b)", () => {
  it("hands each start a fresh bearer and grant key: owner-only files and the three flags, gone once ready; credentials() pairs with the origin", async () => {
    const handed: Handed[] = [];
    const { sup, root } = rig("ok", {
      spawnProcess: handingSpawner("ok", handed),
      allowOrigins: ["file://", "vibefield-app://shell", "http://localhost:5173"],
    });
    expect(sup.credentials()).toBeNull();
    const origin = (await sup.start()) as string;
    expect(origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect(handed).toHaveLength(1);
    const [first] = handed as [Handed];
    // where LAYOUT says, both flags, and only the origins rosetta accepts
    expect(first.tokenFile).toBe(join(root, ...LAYOUT.INDEX_TOKEN_FILE));
    expect(first.grantKeyFile).toBe(join(root, ...LAYOUT.INDEX_GRANT_KEY_FILE));
    const flagValues = (flag: string) =>
      first.args.flatMap((arg, at) => (arg === flag ? [first.args[at + 1]] : []));
    expect(flagValues("--token-file")).toEqual([first.tokenFile]);
    expect(flagValues("--grant-key-file")).toEqual([first.grantKeyFile]);
    expect(flagValues("--allow-origin")).toEqual([
      "vibefield-app://shell",
      "http://localhost:5173",
    ]);
    // AUTH.md §4's bounds (access checked at the spawn before the files go away)
    expect(first.token).toMatch(/^[\x21-\x7e]{32,1024}$/);
    expect(first.key.length).toBeGreaterThanOrEqual(32);
    // read once before it bound: gone once it is ready (AUTH.md §7)
    expect(existsSync(first.tokenFile)).toBe(false);
    expect(existsSync(first.grantKeyFile)).toBe(false);
    // the modes it reported, never the secrets
    expect(sup.state().auth).toEqual({
      bearer: true,
      grants: true,
      origins: ["vibefield-app://shell", "http://localhost:5173"],
    });
    const credentials = sup.credentials();
    expect(credentials?.authorization).toBe(`Bearer ${first.token}`);
    expect(Buffer.from(credentials?.grantKey ?? []).equals(first.key)).toBe(true);
    // a copy: a holder that scribbles on it changes nothing
    credentials?.grantKey.fill(0);
    expect(Buffer.from(sup.credentials()?.grantKey ?? []).equals(first.key)).toBe(true);
    // the daemon wants the bearer, and the bearer is what fieldd holds
    expect(await statusWith(origin)).toMatchObject({ status: 401, reason: "missing" });
    expect(await statusWith(origin, credentials?.authorization)).toMatchObject({ status: 200 });
    // and none of it reaches the state, the projection or the log-bound detail
    const serialized = JSON.stringify([sup.state(), sup.health()]);
    expect(serialized).not.toContain(first.token);
    expect(serialized).not.toContain(first.key.toString("base64url"));
    expect(Object.keys(sup.health()).sort()).toEqual(["detail", "phase", "pid", "protocolVersion"]);
    await sup.stop();
    expect(sup.credentials()).toBeNull();
    expect(existsSync(first.tokenFile)).toBe(false);
  });

  it("a restart mints both again — the old bearer opens nothing on the new generation — and no phase but ready holds credentials", async () => {
    const handed: Handed[] = [];
    const { sup } = rig("ok", { spawnProcess: handingSpawner("ok", handed) });
    const held: Array<{ phase: RosettadPhase; credentials: boolean; origin: boolean }> = [];
    sup.on("transition", (state: RosettadState) =>
      held.push({
        phase: state.phase,
        credentials: sup.credentials() !== null,
        origin: state.origin !== null,
      }),
    );
    await sup.start();
    const before = sup.credentials()?.authorization as string;
    await sup.requestRestart();
    await until(() => sup.state().phase === "ready", 4_000, "the second generation ready");
    expect(handed).toHaveLength(2);
    const [first, second] = handed as [Handed, Handed];
    expect(second.token).not.toBe(first.token);
    expect(second.key.equals(first.key)).toBe(false);
    expect(sup.credentials()?.authorization).toBe(`Bearer ${second.token}`);
    const origin = sup.state().origin as string;
    expect(await statusWith(origin, before)).toMatchObject({ status: 401, reason: "bad-token" });
    expect(await statusWith(origin, sup.credentials()?.authorization)).toMatchObject({
      status: 200,
    });
    // the credentials go wherever the origin goes, at every transition
    expect(held.some((h) => h.phase === "restarting")).toBe(true);
    for (const h of held) expect(h.credentials, h.phase).toBe(h.origin && h.phase === "ready");
  });

  it("a daemon whose ready line says nothing about access is the wrong binary: TERMINAL, never retried, no credentials", async () => {
    const handed: Handed[] = [];
    const { sup, phases } = rig("no-auth", { spawnProcess: handingSpawner("no-auth", handed) });
    expect(await sup.start()).toBeNull();
    await until(() => sup.state().phase === "failed", 3_000, "failed");
    expect(sup.state().detail).toMatch(/without access control/);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(sup.state().phase).toBe("failed");
    expect(handed).toHaveLength(1);
    expect(phases()).not.toContain("ready");
    expect(phases()).not.toContain("restarting");
    expect(sup.credentials()).toBeNull();
    expect(existsSync(handed[0]?.tokenFile as string)).toBe(false);
  });

  it("an older binary that does not know --token-file is TERMINAL too, however its exit races its words", async () => {
    const handed: Handed[] = [];
    const { sup, phases } = rig("old-binary", {
      spawnProcess: handingSpawner("old-binary", handed),
    });
    expect(await sup.start()).toBeNull();
    await until(
      () =>
        sup.state().phase === "failed" &&
        /does not know --token-file/.test(sup.state().detail ?? ""),
      4_000,
      "failed, naming the flag",
    );
    // the exit is composed once stderr has ended (item 65), so the line that
    // says why is read first; a retry can slip out only when the stream stays
    // open past STDERR_DRAIN_MS, and the answer still settles on the honest
    // terminal one and stays there
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(sup.state().phase).toBe("failed");
    expect(sup.state().detail).toMatch(/wrong binary/);
    expect(handed.length).toBeLessThanOrEqual(2);
    expect(phases().slice(phases().lastIndexOf("failed") + 1)).toEqual([]);
    expect(sup.credentials()).toBeNull();
  });

  it("passes rosettad only the origins it accepts at start — a refused one would take the index down", () => {
    expect(
      rosettadAllowOrigins([
        "file://",
        "null",
        "*",
        "",
        "VibeField-App://Shell",
        "vibefield-app://shell",
        "http://localhost:5173",
        "https://x.test/path",
        "https://user@x.test",
        "https://*.x.test",
        "1http://x",
      ]),
    ).toEqual(["vibefield-app://shell", "http://localhost:5173"]);
  });

  it("an orphan a credentialed fieldd left behind is still identified — its 401 carries the protocol header — and put down", async () => {
    const root = tmp();
    const tokenFile = join(root, "orphan.token");
    writeFileSync(tokenFile, "x".repeat(40), { mode: 0o600 });
    const left = await orphan(FAKE, root, { FAKE_ROSETTAD_MODE: "ok" }, [
      "--token-file",
      tokenFile,
    ]);
    const probe = await statusWith(left.origin);
    expect(probe).toMatchObject({
      status: 401,
      reason: "missing",
      protocol: String(PROTOCOL_VERSION),
    });
    const { sup } = rig("ok", { root });
    expect(await sup.start()).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect(alive(left.pid)).toBe(false);
    expect(sup.state().pid).not.toBe(left.pid);
  });
});

// DEBTS (fix7, PJ-7's first phone run) — a projection of another schema is the
// FIRST thing every user meets after a rosetta schema bump: `serve` fails closed
// by design (rosetta store/src/schema.rs), and five retries of a binary that can
// never open it ended in "use the restart affordance" — which no window offers.
// The upgrade path is rosetta's own explicit rebuild, run by the supervisor.
describe("RosettadSupervisor — a projection of another schema is rebuilt, not retried (DEBTS)", () => {
  type Rebuild = { pid: number; args: string[] };

  /** The fake over a projection stamped 24 (it expects 27), a home and a
   * record, its rebuild scripted; `rebuilds()` reads each rebuild's argv. */
  function upgradeRig(
    rebuild: "ok" | "fail" | "noop",
    options: { timings?: Partial<RosettadTimings>; env?: Record<string, string> } = {},
  ) {
    const root = tmp();
    const stamp = join(root, "schema-stamp");
    writeFileSync(stamp, "24\n");
    const log = join(root, "rebuilds.ndjson");
    const home = join(root, "home");
    mkdirSync(home, { recursive: true });
    const enrollFile = join(root, "index", "enrollment.json");
    mkdirSync(dirname(enrollFile), { recursive: true });
    writeFileSync(enrollFile, JSON.stringify({ format: 1, enabled_kinds: [], runtimes: [] }));
    const env = {
      FAKE_ROSETTAD_SCHEMA_FILE: stamp,
      FAKE_ROSETTAD_REBUILD: rebuild,
      FAKE_ROSETTAD_REBUILD_LOG: log,
      ...options.env,
    };
    // MA-3f: `--export-root` is serve's alone; the exact rebuild args below hold that.
    const exportRoot = join(root, "drive-import");
    mkdirSync(exportRoot, { recursive: true });
    const r = rig("ok", {
      root,
      home,
      enrollFile,
      exportRoot,
      spawnProcess: fakeSpawner("ok", env),
      ...(options.timings !== undefined ? { timings: options.timings } : {}),
    });
    const rebuilds = (): Rebuild[] =>
      existsSync(log)
        ? readFileSync(log, "utf8")
            .split("\n")
            .filter((line) => line.length > 0)
            .map((line) => JSON.parse(line) as Rebuild)
        : [];
    return { ...r, stamp, home, enrollFile, rebuilds };
  }

  it("mismatch → rebuild (the same binary, serve's --db, --home and --enroll) → serving: rebuilding, then ready", async () => {
    const { sup, transitions, phases, root, stamp, home, enrollFile, rebuilds } = upgradeRig("ok");
    // the first generation exits on the mismatch: start() answers for it
    expect(await sup.start()).toBeNull();
    await until(() => sup.state().phase === "ready", 6_000, "served after the rebuild");
    expect(sup.state().origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect(rebuilds().map((r) => r.args)).toEqual([
      [
        "rebuild",
        "--db",
        join(root, "index", "rosetta.db"),
        "--home",
        home,
        "--enroll",
        enrollFile,
      ],
    ]);
    expect(readFileSync(stamp, "utf8").trim()).toBe("27");
    const rebuilding = transitions.find((t) => t.phase === "rebuilding");
    // said in the numbers rosetta gave, while no serve child is alive
    expect(rebuilding?.detail).toMatch(/schema 24.*27/);
    expect(rebuilding?.pid).toBeNull();
    expect(rebuilding?.origin).toBeNull();
    expect(phases()).not.toContain("failed");
    // (a "restarting" can precede it only when stderr stays open past
    // STDERR_DRAIN_MS, item 65; the retry it scheduled is taken back — the
    // intensity row)
    expect(phases().indexOf("rebuilding")).toBeLessThan(phases().lastIndexOf("ready"));
    await sup.stop();
  });

  it("item 65 — a mismatch whose words trail the exit is REBUILT, never retried as a crash first", async () => {
    const { sup, phases, rebuilds } = upgradeRig("ok", {
      env: { FAKE_ROSETTAD_LATE_STDERR_MS: "300" },
      timings: LATE_DRAIN,
    });
    expect(await sup.start()).toBeNull();
    await until(() => sup.state().phase === "ready", 6_000, "served after the rebuild");
    expect(rebuilds()).toHaveLength(1);
    // the mismatch was read before the exit was composed: rebuilding, then ready, no retry in between
    expect(phases().slice(0, phases().indexOf("rebuilding"))).not.toContain("restarting");
    expect(phases()).not.toContain("failed");
    await sup.stop();
  });

  it("a rebuild that fails ends in failed with rosetta's own reason — never the restart affordance — and stays there", async () => {
    const { sup, root, stamp, rebuilds } = upgradeRig("fail");
    expect(await sup.start()).toBeNull();
    await until(() => sup.state().phase === "failed", 6_000, "failed");
    const detail = sup.state().detail ?? "";
    expect(detail).toContain(`no ledger at ${join(root, "index", "rosetta.ledger")}`);
    expect(detail).not.toMatch(/restart affordance|restart intensity/);
    // the old index is untouched and nothing is retried
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(sup.state().phase).toBe("failed");
    expect(rebuilds()).toHaveLength(1);
    expect(readFileSync(stamp, "utf8").trim()).toBe("24");
    expect(sup.state().pid).toBeNull();
  });

  it("no rebuild loop: a second mismatch right after a rebuild is a real failure, said as one", async () => {
    const { sup, phases, rebuilds } = upgradeRig("noop");
    expect(await sup.start()).toBeNull();
    await until(() => sup.state().phase === "failed", 6_000, "failed");
    expect(sup.state().detail).toMatch(/schema 24.*27.*after (?:a|its) rebuild/);
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(sup.state().phase).toBe("failed");
    expect(rebuilds()).toHaveLength(1);
    expect(phases().filter((p) => p === "rebuilding")).toHaveLength(1);
  });

  it("the restart intensity is left untouched by a mismatch: one real crash after it still comes back", async () => {
    // RESTART_MAX 1: had the mismatch's exit been charged, the crash below
    // would trip to "failed" (the witness the requested-restart row uses)
    const { sup } = upgradeRig("ok", { timings: { ...T, RESTART_MAX: 1 } });
    await sup.start();
    await until(() => sup.state().phase === "ready", 6_000, "served after the rebuild");
    const served = sup.state().pid as number;
    process.kill(served, "SIGKILL");
    await until(
      () => sup.state().phase === "ready" && sup.state().pid !== served,
      6_000,
      "ready again after one real crash",
    );
    await sup.stop();
  });

  it("stop() during a rebuild puts the rebuild down and settles stopped — no serve after it", async () => {
    const { sup, phases, rebuilds } = upgradeRig("ok", {
      env: { FAKE_ROSETTAD_REBUILD_MS: "30000" },
    });
    void sup.start();
    await until(() => rebuilds().length === 1, 6_000, "the rebuild running");
    const rebuild = rebuilds()[0] as Rebuild;
    expect(sup.state().phase).toBe("rebuilding");
    await sup.stop();
    expect(alive(rebuild.pid)).toBe(false);
    expect(sup.state().phase).toBe("stopped");
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(phases().slice(phases().indexOf("stopped") + 1)).toEqual([]);
  });

  // HR-V2 (2026-11-26, S15.6) — under a record of stores rosettad rebuilds each store's projection itself, so a
  // mismatch exit is TERMINAL there: never the external whole rebuild, never a retry, nothing charged. The rows
  // above hold the format-1 record's upgrade unchanged.
  const STORES_RECORD = JSON.stringify({ format: 2, stores: [{ name: "empty", sources: [] }] });
  const pidsOf = (transitions: readonly RosettadState[]): Set<number> =>
    new Set(transitions.flatMap((t) => (t.pid === null ? [] : [t.pid])));

  it("HR-V2 — a format-2 record over a mismatched stamp is TERMINAL: failed naming both schemas, no rebuild spawned, no retry", async () => {
    // LATE_DRAIN: the exit is composed once stderr ends, so the words are read before it
    const { sup, transitions, phases, stamp, enrollFile, rebuilds } = upgradeRig("ok", {
      timings: LATE_DRAIN,
    });
    writeFileSync(enrollFile, STORES_RECORD);
    expect(await sup.start()).toBeNull();
    await until(() => sup.state().phase === "failed", 6_000, "failed");
    expect(sup.state().detail).toMatch(/schema 24 where this rosettad reads 27/);
    expect(sup.state().detail).toMatch(/rebuilds a store's projection itself/);
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(sup.state().phase).toBe("failed");
    expect(rebuilds()).toEqual([]);
    expect(readFileSync(stamp, "utf8").trim()).toBe("24");
    // one generation, never retried: nothing went to the restart limit
    expect(pidsOf(transitions).size).toBe(1);
    expect(phases()).not.toContain("restarting");
    expect(phases()).not.toContain("rebuilding");
    expect(sup.state().pid).toBeNull();
  });

  it("HR-V2 — the same when the words trail the exit: the retry the exit scheduled is taken back, no rebuild runs", async () => {
    // the exit is composed at the drain bound, before the words; its retry waits long enough to be taken back
    const { sup, transitions, phases, enrollFile, rebuilds } = upgradeRig("ok", {
      env: { FAKE_ROSETTAD_LATE_STDERR_MS: "1500" },
      timings: {
        ...T,
        STDERR_DRAIN_MS: 200,
        STARTUP_TIMEOUT_MS: 6_000,
        RESTART_BASE_MS: 20_000,
        RESTART_MAX_MS: 20_000,
      },
    });
    writeFileSync(enrollFile, STORES_RECORD);
    expect(await sup.start()).toBeNull();
    await until(() => sup.state().phase === "failed", 8_000, "failed");
    expect(sup.state().detail).toMatch(/schema 24 where this rosettad reads 27/);
    expect(rebuilds()).toEqual([]);
    expect(phases()).not.toContain("rebuilding");
    expect(pidsOf(transitions).size).toBe(1);
  });

  it("HR-V2 — a missing or an unreadable record still rebuilds, as today", async () => {
    for (const unreadable of [false, true]) {
      const { sup, phases, enrollFile, rebuilds } = upgradeRig("ok");
      if (unreadable) writeFileSync(enrollFile, "{ not a record");
      else rmSync(enrollFile);
      expect(await sup.start()).toBeNull();
      await until(() => rebuilds().length === 1, 6_000, "the rebuild run");
      expect(rebuilds()[0]?.args.slice(0, 1)).toEqual(["rebuild"]);
      expect(phases()).toContain("rebuilding");
      await sup.stop();
    }
  });
});

// HR-V2 (2026-11-26) — the scripted rosettad reads the record in format 2 (S1) and serves the stores (S2.1, S2.2,
// S3, S4.1, S5 items 3 and 4): every V2 and V4 row of fieldd scripts the daemon by it. Its words are checked by
// contracts' fixtures, and every answer is read with contracts' mirror of rosetta's wire.
const CONTRACT_FIXTURES = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "contracts",
  "fixtures",
);
type RecordRow = { case: string; accepted?: boolean; record: unknown };
type Format2Record = {
  stores: Array<{ name: string; sources: Array<{ include?: { sessions?: string[] } }> }>;
  delete?: string[];
};
const RECORD_ROWS = JSON.parse(
  readFileSync(join(CONTRACT_FIXTURES, "index-enrollment.format2.refusals.json"), "utf8"),
) as RecordRow[];
const VIBEFIELD_RECORD = JSON.parse(
  readFileSync(join(CONTRACT_FIXTURES, "index-enrollment.format2.vibefield.json"), "utf8"),
) as Format2Record;
const OWN_CLAUDE = 'root "~/.claude")';
/** What each refusal's one line names after `--enroll <file>: ` (S1's `<where>`); null for the whole record. */
const WHERE: Record<string, string | null> = {
  "format-unknown": null,
  "store-name-grammar": 'store "Alpha"',
  "store-name-reserved": 'store "_x"',
  "store-name-duplicate": 'store "alpha"',
  "store-in-delete": 'store "alpha"',
  "delete-name-grammar": 'delete #1 ("Delta")',
  "source-kind-unknown": 'store "beta" source #1 (kind "nope", root "/srv/agents/p1/x")',
  "source-root-relative-1": 'store "alpha" source #1 (kind "claude-code", root "~/x")',
  "source-root-relative-2": 'store "alpha" source #1 (kind "claude-code", root "x/y")',
  "source-root-own": 'store "alpha" source #1 (kind "claude-code", root "/home/u/.claude")',
  "source-root-shared": `store "alpha" source #2 (kind "claude-code", ${OWN_CLAUDE}`,
  "roots-nest": 'store "beta" source #1 (kind "claude-code", root "/srv/agents/p1/claude")',
  "filter-session-id-1": `store "alpha" source #1 (kind "claude-code", ${OWN_CLAUDE}`,
  "filter-session-id-2": `store "alpha" source #1 (kind "claude-code", ${OWN_CLAUDE}`,
  "filter-session-id-3": `store "alpha" source #1 (kind "claude-code", ${OWN_CLAUDE}`,
  "filter-project-relative": `store "alpha" source #1 (kind "claude-code", ${OWN_CLAUDE}`,
  "format1-keys": null,
};

/** The supervisor over a record, with the home `/home/u` both sides judge `source-root-own` by (S1). The fake only
 * spells paths under it, so the home need not exist. */
function recordRig(
  record: unknown,
  extra: Partial<ConstructorParameters<typeof RosettadSupervisor>[0]> = {},
) {
  const root = tmp();
  const enrollFile = join(root, "index", "enrollment.json");
  mkdirSync(dirname(enrollFile), { recursive: true });
  writeFileSync(enrollFile, JSON.stringify(record));
  return { ...rig("ok", { root, enrollFile, home: "/home/u", ...extra }), enrollFile };
}

describe("RosettadSupervisor — the scripted rosettad reads a record of stores (HR-V2, S1)", () => {
  const ONE_TRY: Partial<RosettadTimings> = { ...T, RESTART_MAX: 0 };

  it("knows every refusal case of contracts' fixture", () => {
    const refusals = RECORD_ROWS.filter((row) => row.accepted !== true).map((row) => row.case);
    expect([...refusals].sort()).toEqual(Object.keys(WHERE).sort());
  });

  for (const row of RECORD_ROWS.filter((candidate) => candidate.accepted !== true)) {
    it(`refuses ${row.case} before ready: one --enroll line, held whole in enrollRefusals`, async () => {
      const { sup, phases, enrollFile } = recordRig(row.record, { timings: ONE_TRY });
      expect(await sup.start()).toBeNull();
      await until(() => sup.state().phase === "failed", 4_000, "failed");
      expect(phases()).not.toContain("ready");
      const lines = sup.state().enrollRefusals;
      expect(lines).toHaveLength(1);
      const head = `rosettad: --enroll ${enrollFile}: `;
      const line = lines[0] ?? "";
      expect(line.startsWith(head), line).toBe(true);
      const where = WHERE[row.case];
      expect(where, row.case).not.toBeUndefined();
      if (where === null || where === undefined) {
        // the whole record's: no store and no delete entry is named
        expect(line.slice(head.length)).not.toMatch(/^(?:store "|delete #)/);
      } else {
        expect(line.slice(head.length).startsWith(`${where}: `), line).toBe(true);
      }
      if (row.case === "source-kind-unknown")
        expect(line).toBe(`${head}${where}: unknown agent kind`);
    });
  }

  const readable = [
    ...RECORD_ROWS.filter((row) => row.accepted === true),
    { case: "the vibefield record", record: VIBEFIELD_RECORD },
  ];
  for (const row of readable) {
    it(`reads ${row.case} and reaches ready`, async () => {
      const { sup } = recordRig(row.record);
      expect(await sup.start(), sup.state().detail ?? "").toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
      expect(sup.state().enrollRefusals).toEqual([]);
    });
  }

  it("a root that does not exist is a warning: its line is said, and never held as a refusal", async () => {
    const row = RECORD_ROWS.find((candidate) => candidate.case === "accepted-missing-root");
    const said: string[] = [];
    const inner = fakeSpawner("crash-after-ready");
    const teeing = ((bin: string, args: readonly string[], options: SpawnOptions) => {
      const proc = inner(bin, args, options);
      proc.stderr?.on("data", (chunk: Buffer | string) => said.push(String(chunk)));
      return proc;
    }) as unknown as typeof spawn;
    // the generation reaches ready, then dies: had it kept the warning, its exit would publish it
    const { sup, transitions, enrollFile } = recordRig(row?.record, {
      spawnProcess: teeing,
      timings: ONE_TRY,
    });
    expect(await sup.start()).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    await until(() => sup.state().phase === "failed", 4_000, "failed after the crash");
    expect(said.join("").split("\n")).toContain(
      `rosettad: warning: --enroll ${enrollFile}: store "alpha" source #1 (kind "claude-code", root "/srv/agents/missing/claude"): root does not exist yet; its source reads missing`,
    );
    expect(transitions.filter((t) => t.enrollRefusals.length > 0)).toEqual([]);
  });
});

// HR-V2 (mend of 2026-11-27) — where the scripted daemon read a record otherwise than rosetta's parser does (rosettad
// stores/spec.rs): roots are compared with `.` and `..` resolved, a source with no root is spelled by its kind's own
// layout, and the record's shape is serde's (a `root` of null is absent; a list, a filter, a name or a kind of another
// type refuses the whole record, with no `<where>`).
describe("RosettadSupervisor — the scripted rosettad reads a record as rosetta's parser does (HR-V2, S1)", () => {
  const ONE_TRY: Partial<RosettadTimings> = { ...T, RESTART_MAX: 0 };
  const recordOf = (sources: unknown[], more: Record<string, unknown> = {}) => ({
    format: 2,
    stores: [{ name: "alpha", sources }],
    ...more,
  });
  const claude = (more: Record<string, unknown> = {}) => ({ kind: "claude-code", ...more });
  const atSource = (n: number, kind: string, root: string) =>
    `store "alpha" source #${n} (kind "${kind}", root "${root}")`;

  /** case, record, and what the one line says after `--enroll <file>: ` */
  const REFUSED: Array<[string, unknown, string]> = [
    [
      "two spellings of one root nest",
      recordOf([claude({ root: "/srv/a/r" }), claude({ root: "/srv/a/x/../r" })]),
      `${atSource(2, "claude-code", "/srv/a/x/../r")}: is nested with store "alpha" source #1; one root is walked by one source`,
    ],
    [
      "a root of null is the kind's own root",
      recordOf([claude({ root: null }), claude()]),
      `${atSource(2, "claude-code", "~/.claude")}: shares its kind and root with source #1`,
    ],
    [
      "opencode's own root is spelled as its layout",
      recordOf([{ kind: "opencode" }, { kind: "opencode" }]),
      `${atSource(2, "opencode", "~/.local/share/opencode")}: shares its kind and root with source #1`,
    ],
    [
      "antigravity's own root is spelled as its layout",
      recordOf([{ kind: "antigravity" }, { kind: "antigravity" }]),
      `${atSource(2, "antigravity", "~/.gemini/antigravity-cli")}: shares its kind and root with source #1`,
    ],
    [
      "a root inside another kind's own root",
      recordOf([{ kind: "opencode" }, claude({ root: "/home/u/.local/share/opencode/claude" })]),
      `${atSource(2, "claude-code", "/home/u/.local/share/opencode/claude")}: is nested with store "alpha" source #1; one root is walked by one source`,
    ],
  ];
  const WHOLE: Array<[string, unknown]> = [
    ["exclude is null", recordOf([claude({ exclude: null })])],
    ["a store with no sources", { format: 2, stores: [{ name: "alpha" }] }],
    ["an include that is not a filter", recordOf([claude({ include: "everything" })])],
    ["a delete that is not a list", recordOf([], { delete: "old" })],
    ["a delete entry that is not a name", recordOf([], { delete: [5] })],
    ["a store that is not a store", { format: 2, stores: [5] }],
    ["a store name that is not a string", { format: 2, stores: [{ name: 7, sources: [] }] }],
    ["a kind that is not a string", recordOf([{ kind: 7 }])],
    ["a root that is not a string", recordOf([claude({ root: 5 })])],
    ["a label that is not a string", recordOf([claude({ label: 5 })])],
    ["a session id that is not a string", recordOf([claude({ exclude: { sessions: [5] } })])],
    ["stores that are not a list", { format: 2, stores: { alpha: [] } }],
  ];
  const ACCEPTED: Array<[string, unknown]> = [
    [
      "a root that climbs back to a sibling",
      recordOf([claude({ root: "/srv/a/r" }), claude({ root: "/srv/a/r/../s" })]),
    ],
    [
      "a root that climbs out of the kind's own root",
      recordOf([claude({ root: "/home/u/.claude/../work" })]),
    ],
    ["a root of null", recordOf([claude({ root: null, label: null, include: null })])],
  ];

  async function refusalOf(record: unknown): Promise<string> {
    const { sup, phases, enrollFile } = recordRig(record, { timings: ONE_TRY });
    expect(await sup.start()).toBeNull();
    await until(() => sup.state().phase === "failed", 4_000, "failed");
    expect(phases()).not.toContain("ready");
    const lines = sup.state().enrollRefusals;
    expect(lines).toHaveLength(1);
    const head = `rosettad: --enroll ${enrollFile}: `;
    const line = lines[0] ?? "";
    expect(line.startsWith(head), line).toBe(true);
    return line.slice(head.length);
  }

  for (const [name, record, said] of REFUSED)
    it(`refuses ${name}, as rosetta does`, async () => {
      expect(await refusalOf(record)).toBe(said);
    });

  for (const [name, record] of WHOLE)
    it(`refuses the whole record when ${name}, with no <where>`, async () => {
      expect(await refusalOf(record)).toMatch(/^not a valid enrollment file: \S/);
    });

  for (const [name, record] of ACCEPTED)
    it(`reads ${name} and reaches ready`, async () => {
      const { sup } = recordRig(record);
      expect(await sup.start(), sup.state().detail ?? "").toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
      expect(sup.state().enrollRefusals).toEqual([]);
    });
});

/** One ask of the scripted daemon over node's own HTTP (it may send an Origin): the status, the body (JSON when it
 * parses) and rosetta's refusal reason. */
function askDaemon(
  url: string,
  method: string,
  headers: Record<string, string>,
): Promise<{ status: number; body: unknown; auth: string | null }> {
  return new Promise((resolve, reject) => {
    const ask = httpRequest(url, { method, headers }, (response) => {
      let text = "";
      response.setEncoding("utf8");
      response.on("data", (chunk: string) => {
        text += chunk;
      });
      response.on("end", () => {
        let body: unknown = text;
        try {
          body = text === "" ? null : JSON.parse(text);
        } catch {
          // rosetta's 401 is plain text
        }
        const auth = response.headers["x-rosetta-auth"];
        resolve({
          status: response.statusCode ?? 0,
          body,
          auth: typeof auth === "string" ? auth : null,
        });
      });
    });
    ask.on("error", reject);
    ask.end();
  });
}

describe("RosettadSupervisor — the scripted rosettad serves the stores (HR-V2, S2.1, S2.2, S3, S4.1, S5)", () => {
  const PROFILE_ROOT = "/…/users/f1/agents/profiles/work/claude-1a2b3c4d";
  const sessionRow = (id: string) => ({
    kind: "claude-code",
    root: PROFILE_ROOT,
    runtime_id: "rt-profile",
    native_session_id: `nat-${id}`,
    session_id: id,
    cwd: "/w/app",
    first_at: 1_000,
    last_at: 2_000,
    bytes: null,
  });

  /** The vibefield record (or another), FAKE_ROSETTAD_STORES as `knob`, and an `ask` with the bearer fieldd holds. */
  async function storesRig(knob: unknown = {}, record: unknown = VIBEFIELD_RECORD) {
    const knobFile = join(tmp(), "stores.json");
    writeFileSync(knobFile, JSON.stringify(knob));
    const { sup, enrollFile } = recordRig(record, {
      spawnProcess: fakeSpawner("ok", { FAKE_ROSETTAD_STORES: knobFile }),
    });
    const origin = (await sup.start()) as string;
    expect(origin, sup.state().detail ?? "").toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    const ask = (
      path: string,
      init: { method?: string; authorization?: string; origin?: string } = {},
    ) =>
      askDaemon(`${origin}${path}`, init.method ?? "GET", {
        authorization: init.authorization ?? sup.credentials()?.authorization ?? "",
        ...(init.origin !== undefined ? { origin: init.origin } : {}),
      });
    const reload = () => ask("/api/enrollment/reload?wait_ms=2000", { method: "POST" });
    const names = async () =>
      StoresResponse.parse((await ask("/api/stores")).body).stores.map((s) => s.name);
    return {
      sup,
      ask,
      reload,
      names,
      setRecord: (next: unknown) => writeFileSync(enrollFile, JSON.stringify(next)),
      setKnob: (next: unknown) => writeFileSync(knobFile, JSON.stringify(next)),
      enrollFile,
    };
  }

  it("GET /api/stores: the record's stores in its order, then a scripted unnamed one; a deleted name never listed", async () => {
    const { ask, setKnob } = await storesRig({
      stores: { "old-work": {}, "here-claude-code": { sessions: [sessionRow("s-1")] } },
    });
    const answer = await ask("/api/stores");
    expect(answer.status).toBe(200);
    const listed = StoresResponse.parse(answer.body);
    expect(listed.format).toBe(2);
    expect(listed.stores.map((s) => [s.name, s.named, s.state])).toEqual([
      ["sparks", true, "live"],
      ["profile-work", true, "live"],
      ["here-claude-code-g2", true, "live"],
      ["out-codex", true, "live"],
      ["old-work", false, "retired"],
    ]);
    // a root that does not exist reads `missing`; the kind's own root is `null`, at format 1's runtime id
    expect(listed.stores.find((s) => s.name === "profile-work")?.sources).toEqual([
      {
        kind: "claude-code",
        root: PROFILE_ROOT,
        runtime_id: expect.stringMatching(/^rt-claude-code-[0-9a-f]{12}$/),
        label: "Work",
        state: "missing",
      },
    ]);
    expect(listed.stores.find((s) => s.name === "here-claude-code-g2")?.sources).toEqual([
      {
        kind: "claude-code",
        root: null,
        runtime_id: "rt-claude-code-native",
        label: null,
        state: "active",
      },
    ]);
    expect(
      listed.stores.every((s) => s.sessions === 0 && s.bytes === null && s.error === null),
    ).toBe(true);
    expect([listed.legacy, listed.split]).toEqual([null, null]);
    // the split's remnant and the split, as scripted; the remnant's rows are its sessions, never a key of its own
    setKnob({
      legacy: { state: "serving", bytes: 7, sessions: [sessionRow("l-1")] },
      split: { state: "done", stores_done: 4, stores_total: 4, unassigned_sessions: 0 },
    });
    const again = StoresResponse.parse((await ask("/api/stores")).body);
    expect(again.legacy).toEqual({ state: "serving", bytes: 7 });
    expect(again.split).toEqual({
      state: "done",
      stores_done: 4,
      stores_total: 4,
      unassigned_sessions: 0,
    });
    const legacy = StoreSessionsResponse.parse((await ask("/api/stores/_legacy/sessions")).body);
    expect(legacy.sessions.map((s) => s.session_id)).toEqual(["l-1"]);
  });

  it("GET /api/stores/{name}/sessions: in two pages by session id, a bounded limit, a 404 for no such store", async () => {
    const { ask } = await storesRig({
      stores: {
        "profile-work": { sessions: [sessionRow("c3"), sessionRow("a1"), sessionRow("b2")] },
      },
    });
    const first = StoreSessionsResponse.parse(
      (await ask("/api/stores/profile-work/sessions?limit=2")).body,
    );
    expect(first.name).toBe("profile-work");
    expect(first.sessions.map((s) => s.session_id)).toEqual(["a1", "b2"]);
    expect(first.next).not.toBeNull();
    const second = StoreSessionsResponse.parse(
      (
        await ask(
          `/api/stores/profile-work/sessions?limit=2&cursor=${encodeURIComponent(first.next ?? "")}`,
        )
      ).body,
    );
    expect(second.sessions.map((s) => s.session_id)).toEqual(["c3"]);
    expect(second.next).toBeNull();
    const whole = StoreSessionsResponse.parse(
      (await ask("/api/stores/profile-work/sessions")).body,
    );
    expect(whole.sessions).toHaveLength(3);
    expect(whole.next).toBeNull();
    for (const limit of ["0", "5001", "x"]) {
      const refused = await ask(`/api/stores/profile-work/sessions?limit=${limit}`);
      expect(refused.status, limit).toBe(400);
      expect(refused.body).toMatchObject({ error: { code: "bad_request" } });
    }
    const unknown = await ask("/api/stores/nobody/sessions");
    expect(unknown.status).toBe(404);
    expect(unknown.body).toMatchObject({ error: { code: "not_found" } });
    const listed = StoresResponse.parse((await ask("/api/stores")).body);
    expect(listed.stores.find((s) => s.name === "profile-work")?.sessions).toBe(3);
  });

  it("POST /api/enrollment/reload: a session newly named in an include is selected, scripted pending; a second reload changes nothing", async () => {
    const { reload, setRecord, setKnob } = await storesRig({
      reload: { states: { "added-1": "pending" } },
    });
    const grown = structuredClone(VIBEFIELD_RECORD);
    grown.stores
      .find((s) => s.name === "here-claude-code-g2")
      ?.sources[0]?.include?.sessions?.push("added-1");
    setRecord(grown);
    const answer = await reload();
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    const applied = ReloadResponse.parse(answer.body);
    expect(applied.format).toBe(2);
    // only a deleted store carries its figures: every other change leaves them out
    expect(applied.stores).toEqual([
      { name: "sparks", change: "unchanged" },
      { name: "profile-work", change: "unchanged" },
      { name: "here-claude-code-g2", change: "updated" },
      { name: "out-codex", change: "unchanged" },
    ]);
    expect(applied.selected).toEqual([
      {
        store: "here-claude-code-g2",
        kind: "claude-code",
        root: null,
        native_session_id: "added-1",
        session_id: expect.stringMatching(/^[0-9a-f]{64}$/),
        state: "pending",
      },
    ]);
    expect([applied.removed_sessions, applied.split]).toEqual([0, null]);
    const same = ReloadResponse.parse((await reload()).body);
    expect(same.stores.every((s) => s.change === "unchanged")).toBe(true);
    expect(same.selected).toEqual([]);
    // unscripted, a newly named id reads listed
    setKnob({});
    grown.stores
      .find((s) => s.name === "here-claude-code-g2")
      ?.sources[0]?.include?.sessions?.push("added-2");
    setRecord(grown);
    const listed = ReloadResponse.parse((await reload()).body);
    expect(listed.selected.map((s) => [s.native_session_id, s.state])).toEqual([
      ["added-2", "listed"],
    ]);
  });

  it("POST /api/enrollment/reload: a refused record is 400 with its line and changes nothing; a record of format 1 is 409", async () => {
    const { reload, setRecord, names, enrollFile, ask } = await storesRig();
    const before = await names();
    setRecord({ format: 2, stores: [{ name: "Bad", sources: [] }] });
    const refused = await reload();
    expect(refused.status).toBe(400);
    expect(refused.body).toMatchObject({
      error: {
        code: "bad_request",
        message: `--enroll ${enrollFile}: store "Bad": a store name matches ^[a-z0-9][a-z0-9-]{0,62}$`,
      },
    });
    expect(await names()).toEqual(before);
    setRecord({ format: 1, enabled_kinds: [], runtimes: [] });
    const other = await reload();
    expect(other.status).toBe(409);
    expect(other.body).toMatchObject({ error: { code: "invalid_transition" } });
    expect(await names()).toEqual(before);
    const long = await ask("/api/enrollment/reload?wait_ms=10001", { method: "POST" });
    expect(long.status).toBe(400);
  });

  it("under a format-1 record: one store `_home`, a reload is 400, `_home` is never deleted, and the status is today's", async () => {
    const { ask, reload } = await storesRig(
      {},
      { format: 1, enabled_kinds: ["claude-code"], runtimes: [] },
    );
    const listed = StoresResponse.parse((await ask("/api/stores")).body);
    expect(listed.format).toBe(1);
    expect(listed.stores.map((s) => [s.name, s.named, s.state])).toEqual([["_home", true, "live"]]);
    expect(listed.stores[0]?.sources).toEqual([
      {
        kind: "claude-code",
        root: null,
        runtime_id: "rt-claude-code-native",
        label: null,
        state: "active",
      },
    ]);
    expect([listed.legacy, listed.split]).toEqual([null, null]);
    const home = StoreSessionsResponse.parse((await ask("/api/stores/_home/sessions")).body);
    expect(home).toEqual({ name: "_home", sessions: [], next: null });
    const refused = await reload();
    expect(refused.status).toBe(400);
    expect(refused.body).toMatchObject({ error: { code: "bad_request" } });
    expect((await ask("/api/stores/_home/delete", { method: "POST" })).status).toBe(400);
    const status = (await ask("/api/status")).body as {
      daemon: Record<string, unknown> & { runtimes: object[]; ingest: { runtimes: object[] } };
    };
    expect(Object.keys(status.daemon)).not.toContain("stores");
    expect(status.daemon.runtimes).toHaveLength(1);
    for (const row of [...status.daemon.runtimes, ...status.daemon.ingest.runtimes])
      expect(Object.keys(row)).not.toContain("store");
  });

  it("POST /api/stores/{name}/delete: 409 while named, 200 once the record drops it, 400 for `_home`, and a reload deletes what `delete` names", async () => {
    const { ask, reload, setRecord, setKnob, names } = await storesRig({
      stores: { "profile-work": { sessions: [sessionRow("p-1"), sessionRow("p-2")], bytes: 1234 } },
    });
    const named = await ask("/api/stores/profile-work/delete", { method: "POST" });
    expect(named.status).toBe(409);
    expect(named.body).toMatchObject({ error: { code: "invalid_transition" } });
    // left out and not deleted: retired, and still listed
    const dropped = structuredClone(VIBEFIELD_RECORD);
    dropped.stores = dropped.stores.filter((s) => s.name !== "profile-work");
    setRecord(dropped);
    const retired = ReloadResponse.parse((await reload()).body);
    expect(retired.stores.find((s) => s.name === "profile-work")).toEqual({
      name: "profile-work",
      change: "retired",
    });
    const listed = StoresResponse.parse((await ask("/api/stores")).body);
    expect(listed.stores.find((s) => s.name === "profile-work")).toMatchObject({
      named: false,
      state: "retired",
      sessions: 2,
    });
    const deleted = await ask("/api/stores/profile-work/delete", { method: "POST" });
    expect(deleted.status).toBe(200);
    expect(DeleteStoreResponse.parse(deleted.body)).toEqual({
      deleted: "profile-work",
      sessions: 2,
      bytes: 1234,
      removed: true,
    });
    expect(await names()).not.toContain("profile-work");
    expect((await ask("/api/stores/profile-work/delete", { method: "POST" })).status).toBe(404);
    const homeAsk = await ask("/api/stores/_home/delete", { method: "POST" });
    expect(homeAsk.status).toBe(400);
    expect(homeAsk.body).toMatchObject({ error: { code: "bad_request" } });
    // the reload deletes a store `delete` names, with what it held; never measured, its bytes are left out
    dropped.stores = dropped.stores.filter((s) => s.name !== "out-codex");
    dropped.delete = [...(dropped.delete ?? []), "out-codex"];
    setRecord(dropped);
    const gone = ReloadResponse.parse((await reload()).body);
    expect(gone.stores.find((s) => s.name === "out-codex")).toEqual({
      name: "out-codex",
      change: "deleted",
      sessions: 0,
      removed: true,
    });
    expect(await names()).not.toContain("out-codex");
    // the remnant: refused while the split runs, deleted once it is done
    setKnob({ legacy: { state: "kept", bytes: null }, split: { state: "running" } });
    expect((await ask("/api/stores/_legacy/delete", { method: "POST" })).status).toBe(409);
    setKnob({
      legacy: { state: "kept", bytes: null },
      split: { state: "done", unassigned_sessions: 0 },
    });
    const remnant = await ask("/api/stores/_legacy/delete", { method: "POST" });
    expect(DeleteStoreResponse.parse(remnant.body)).toEqual({
      deleted: "_legacy",
      sessions: 0,
      bytes: null,
      removed: true,
    });
    expect(StoresResponse.parse((await ask("/api/stores")).body).legacy).toBeNull();
  });

  it("GET /api/status: each named store in record order, a store on every runtime row, the phase folded over them", async () => {
    const { ask, setKnob } = await storesRig({
      stores: { "out-codex": { state: "building", canonical_ready: false } },
    });
    const body = (await ask("/api/status")).body as {
      canonical_ready: boolean;
      daemon: { ingest: { phase: string } };
    };
    const status = StatusStoresResponse.parse(body);
    expect(status.daemon.stores?.map((s) => [s.name, s.state, s.phase])).toEqual([
      ["sparks", "live", "live"],
      ["profile-work", "live", "live"],
      ["here-claude-code-g2", "live", "live"],
      ["out-codex", "building", "backfilling"],
    ]);
    const names = new Set(VIBEFIELD_RECORD.stores.map((s) => s.name));
    for (const rows of [status.daemon.runtimes ?? [], status.daemon.ingest?.runtimes ?? []]) {
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((row) => typeof row.store === "string" && names.has(row.store))).toBe(true);
      // keyed by (store, runtime id): one runtime appears once per store over it, never twice in one
      expect(new Set(rows.map(statusRuntimeKey)).size).toBe(rows.length);
    }
    expect([body.daemon.ingest.phase, body.canonical_ready]).toEqual(["backfilling", false]);
    setKnob({});
    const live = (await ask("/api/status")).body as typeof body;
    expect([live.daemon.ingest.phase, live.canonical_ready]).toEqual(["live", true]);
  });

  it("a grant on each new route is 401 wrong-route, and the two doors refuse a browser Origin that is not loopback", async () => {
    const { sup, ask } = await storesRig();
    const key = sup.credentials()?.grantKey as Uint8Array;
    const grant = grantAuthorization(
      mintGrant(key, { v: 1, sid: "s-1", cid: "c-1", exp: Date.now() + 60_000, scope: ["read"] }),
    );
    for (const [method, path] of [
      ["GET", "/api/stores"],
      ["GET", "/api/stores/sparks/sessions"],
      ["POST", "/api/enrollment/reload"],
      ["POST", "/api/stores/old-work/delete"],
    ] as const) {
      const refused = await ask(path, { method, authorization: grant });
      expect([refused.status, refused.auth], `${method} ${path}`).toEqual([401, "wrong-route"]);
    }
    for (const path of ["/api/enrollment/reload", "/api/stores/old-work/delete"]) {
      const foreign = await ask(path, { method: "POST", origin: "https://example.test" });
      expect(foreign.status, path).toBe(403);
    }
    const loopback = await ask("/api/enrollment/reload", {
      method: "POST",
      origin: "http://localhost:5173",
    });
    expect(loopback.status).toBe(200);
  });
});

// The live rows: the REAL rosettad, opt-in. `pnpm siblings:build` then
// FIELDD_ROSETTAD_BIN=$(node scripts/siblings.mjs bin) \
//   pnpm --filter @vibefield/fieldd test -- rosettad-supervisor
const REAL_BIN = process.env["FIELDD_ROSETTAD_BIN"];
/** rosetta's own ground-truth Claude Code home (one session), from the pinned
 * checkout — the transcript agent-index-search's real row seeds too */
const GROUNDTRUTH = join(
  dirname(fileURLToPath(import.meta.url)),
  ...["..", "..", "..", "..", "rosetta-pin", "groundtruth", "claude-code", "fixtures"],
  ...["2.1.241", "basic-chat", "claude-config"],
);
describe.skipIf(REAL_BIN === undefined || REAL_BIN === "" || !existsSync(REAL_BIN))(
  "RosettadSupervisor — the real rosettad (opt-in via FIELDD_ROSETTAD_BIN)",
  () => {
    it("serves a fresh projection: ready on a loopback port at the client's protocol, announce file in the private dir, clean shutdown", async () => {
      const root = tmp();
      const sup = new RosettadSupervisor({
        bin: REAL_BIN as string,
        dbPath: join(root, "index", "rosetta.db"),
        announceDir: join(root, "index", "daemons"),
        // an EMPTY home: the daemon discovers no runtimes and serves a bare
        // projection — the row proves the seam, not the indexing
        home: join(root, "home"),
        ...authFiles(root),
        expectedProtocolVersion: PROTOCOL_VERSION,
        timings: { STARTUP_TIMEOUT_MS: 30_000 },
      });
      sups.push(sup);
      const origin = await sup.start();
      expect(origin, sup.state().detail ?? "").toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
      const status = await fetch(`${origin}/api/status`);
      expect(status.headers.get("x-rosetta-protocol-version")).toBe(String(PROTOCOL_VERSION));
      expect(sup.state().announce).toBe(
        join(root, "index", "daemons", `${sup.state().pid as number}.json`),
      );
      expect(existsSync(sup.state().announce as string)).toBe(true);
      const pid = sup.state().pid as number;
      await sup.stop();
      expect(alive(pid)).toBe(false);
      expect(existsSync(join(root, "index", "daemons", `${pid}.json`))).toBe(false);
    });

    it("AR-8b: the pin's rosettad comes up behind the three flags — its ready line says so, the bearer opens it, nothing else does", async () => {
      const root = tmp();
      const sup = new RosettadSupervisor({
        bin: REAL_BIN as string,
        dbPath: join(root, "index", "rosetta.db"),
        announceDir: join(root, "index", "daemons"),
        home: join(root, "home"),
        ...authFiles(root),
        allowOrigins: ["vibefield-app://shell", "file://"],
        expectedProtocolVersion: PROTOCOL_VERSION,
        timings: { STARTUP_TIMEOUT_MS: 30_000 },
      });
      sups.push(sup);
      const origin = await sup.start();
      expect(origin, sup.state().detail ?? "").toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
      expect(sup.state().auth).toEqual({
        bearer: true,
        grants: true,
        origins: ["vibefield-app://shell"],
      });
      expect(existsSync(join(root, ...LAYOUT.INDEX_TOKEN_FILE))).toBe(false);
      expect(existsSync(join(root, ...LAYOUT.INDEX_GRANT_KEY_FILE))).toBe(false);
      const bare = await statusWith(origin as string);
      expect(bare).toMatchObject({
        status: 401,
        reason: "missing",
        protocol: String(PROTOCOL_VERSION),
      });
      expect(
        await statusWith(origin as string, "Bearer not-the-token-not-the-token-xx"),
      ).toMatchObject({
        status: 401,
        reason: "bad-token",
      });
      expect(await statusWith(origin as string, sup.credentials()?.authorization)).toMatchObject({
        status: 200,
      });
      await sup.stop();
    });

    it("the projection lock is real (the control): a second rosettad over a live projection exits on it, naming the owner", async () => {
      const root = tmp();
      const first = await orphan(REAL_BIN as string, root);
      const second = spawn(
        REAL_BIN as string,
        [
          "serve",
          "--db",
          join(root, "index", "rosetta.db"),
          "--addr",
          "127.0.0.1:0",
          "--json",
          "--home",
          join(root, "home"),
        ],
        { stdio: ["ignore", "pipe", "pipe"] },
      );
      strays.push(second);
      let err = "";
      second.stderr?.setEncoding("utf8");
      second.stderr?.on("data", (c: string) => {
        err += c;
      });
      // item 139 — 'close', never 'exit': Node can fire 'exit' before the piped stderr has drained (item 65's reason,
      // the supervisor's own composition since cc5b9d675), and the refusal is the words this row reads
      const code = await new Promise<number | null>((resolve) => second.on("close", resolve));
      expect(code).not.toBe(0);
      expect(err).toMatch(/already owned by another/);
      first.proc.kill("SIGINT");
      await until(() => !alive(first.pid), 10_000, "the first daemon gone");
    });

    it("an orphan REAL rosettad holding the projection lock is put down, and the new generation becomes ready", async () => {
      const root = tmp();
      const left = await orphan(REAL_BIN as string, root);
      const sup = new RosettadSupervisor({
        bin: REAL_BIN as string,
        dbPath: join(root, "index", "rosetta.db"),
        announceDir: join(root, "index", "daemons"),
        home: join(root, "home"),
        ...authFiles(root),
        expectedProtocolVersion: PROTOCOL_VERSION,
        timings: { STARTUP_TIMEOUT_MS: 30_000 },
      });
      sups.push(sup);
      const origin = await sup.start();
      expect(origin, sup.state().detail ?? "").toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
      expect(alive(left.pid)).toBe(false);
      expect(existsSync(left.announce)).toBe(false);
      expect(sup.state().pid).not.toBe(left.pid);
      await sup.stop();
    });

    it.skipIf(!existsSync(GROUNDTRUTH))(
      "DEBTS: a projection stamped with an older schema is rebuilt by the pin's own binary — its words matched, its rebuild run — and served",
      async () => {
        const root = tmp();
        const home = join(root, "home");
        // rosetta's own ground-truth transcript in an empty home: nothing of the
        // developer's is read, and the ledger the rebuild replays is real
        cpSync(GROUNDTRUTH, join(home, ".claude"), { recursive: true });
        const enrollFile = join(root, "index", "enrollment.json");
        mkdirSync(dirname(enrollFile), { recursive: true });
        writeFileSync(
          enrollFile,
          JSON.stringify({ format: 1, enabled_kinds: ["claude-code"], runtimes: [] }),
        );
        const dbPath = join(root, "index", "rosetta.db");
        const options = {
          bin: REAL_BIN as string,
          dbPath,
          announceDir: join(root, "index", "daemons"),
          home,
          enrollFile,
          ...authFiles(root),
          expectedProtocolVersion: PROTOCOL_VERSION,
          timings: { STARTUP_TIMEOUT_MS: 30_000 },
        };
        const first = new RosettadSupervisor(options);
        sups.push(first);
        const origin = await first.start();
        expect(origin, first.state().detail ?? "").toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
        await untilIngestLive(origin as string, first, 30_000);
        await first.stop();
        // SQLite's own header: the user version (rosetta's schema stamp) is
        // the big-endian word at byte 60 — set back three versions
        const current = schemaStamp(dbPath);
        expect(current).toBeGreaterThan(3);
        stampSchema(dbPath, current - 3);

        const second = new RosettadSupervisor(options);
        sups.push(second);
        const seen: RosettadState[] = [];
        second.on("transition", (s: RosettadState) => seen.push(s));
        expect(await second.start()).toBeNull(); // the mismatched generation
        await until(
          () => second.state().phase === "ready" || second.state().phase === "failed",
          60_000,
          "served or failed",
        );
        expect(second.state().phase, second.state().detail ?? "").toBe("ready");
        expect(seen.find((s) => s.phase === "rebuilding")?.detail).toContain(
          `schema ${current - 3} where this rosettad reads ${current}`,
        );
        await second.stop();
        expect(schemaStamp(dbPath)).toBe(current);
      },
    );
  },
);

/** SQLite's header word at byte 60, the user version (rosetta's stamp). */
function schemaStamp(db: string): number {
  return readFileSync(db).readUInt32BE(60);
}

function stampSchema(db: string, version: number): void {
  const word = Buffer.alloc(4);
  word.writeUInt32BE(version, 0);
  const fd = openSync(db, "r+");
  try {
    writeSync(fd, word, 0, 4, 60);
  } finally {
    closeSync(fd);
  }
}

/** The daemon's ingest says `live`: the ledger the rebuild needs is written. */
async function untilIngestLive(origin: string, sup: RosettadSupervisor, ms: number): Promise<void> {
  const deadline = Date.now() + ms;
  for (;;) {
    const credentials = sup.credentials();
    if (credentials !== null) {
      const body = (await fetch(`${origin}/api/status`, {
        headers: { authorization: credentials.authorization },
      })
        .then((response) => response.json())
        .catch(() => null)) as { daemon?: { ingest?: { phase?: string } } } | null;
      if (body?.daemon?.ingest?.phase === "live") return;
    }
    if (Date.now() > deadline) throw new Error(`the ingest never said live within ${ms}ms`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}
