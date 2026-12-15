import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  CONTRACTS_VERSION,
  FIELDD_VAULT_EXIT,
  FielddVaultState,
  SOCKET_ALIAS_PARENT_ENV,
} from "@vibefield/contracts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  assertDataRootUsable,
  createFielddSupervisor,
  type FielddSupervisorEvent,
  type FielddSupervisorOptions,
  SupervisorError,
} from "../src/index";
import {
  createHarness,
  FIXTURE_EXIT_1,
  FIXTURE_IDLE,
  FIXTURE_READY,
  type Harness,
  waitDead,
  waitForEvent,
} from "./helpers";

// §12.2 spawn-when-none, child-exit-before-readiness, bounded readiness
// timeout, concurrent ensure() dedup, and the sun_path pre-spawn guard. The
// fixtures are real child processes (process.execPath) that stand in for
// fieldd: FIXTURE_READY writes run files pointing at the in-test ProductApi.

let h: Harness;
beforeEach(() => {
  h = createHarness();
});
afterEach(async () => {
  await h.cleanup();
});

/** Grab the spawned pid out of the supervisor's own log line, so even a child
 * from a rejected ensure() gets cleaned up. */
function spawnedPid(events: FielddSupervisorEvent[]): number | undefined {
  const event = events.find(
    (candidate) =>
      candidate.kind === "lifecycle" && candidate.event === "fieldd.supervisor.spawned",
  );
  return event?.kind === "lifecycle" && typeof event.attrs?.["pid"] === "number"
    ? event.attrs["pid"]
    : undefined;
}

function trackSpawnedPid(events: FielddSupervisorEvent[]) {
  h.trackPid(spawnedPid(events));
}

function hasLifecycle(
  events: FielddSupervisorEvent[],
  event: Extract<FielddSupervisorEvent, { kind: "lifecycle" }>["event"],
): boolean {
  return events.some((candidate) => candidate.kind === "lifecycle" && candidate.event === event);
}

function spawnSup(
  root: string,
  fixture: string,
  env: Record<string, string | undefined>,
  events: FielddSupervisorEvent[],
  extra?: Partial<FielddSupervisorOptions>,
) {
  const script = h.writeFixture(join(root, "fx"), "fieldd.mjs", fixture);
  return h.track(
    createFielddSupervisor({
      dataRoot: root,
      spawn: { command: process.execPath, args: [script] },
      environment: { CV: CONTRACTS_VERSION, ...env },
      shutdownPolicy: "leave-running",
      adoptProbeMs: 300,
      readinessDeadlineMs: 3000,
      onEvent: (event) => events.push(event),
      ...extra,
    }),
  );
}

describe("spawn: no adoptable fieldd exists", () => {
  it.each(FielddVaultState.options)("projects %s without attaching the log tail", async (state) => {
    const events: FielddSupervisorEvent[] = [];
    const fixture = `console.error("never relay this tail"); process.exit(${FIELDD_VAULT_EXIT[state]});`;
    const sup = spawnSup(h.mkRoot(), fixture, {}, events);
    await expect(sup.ensure()).rejects.toMatchObject({
      kind: state,
      message: `fieldd: startup paused (${state})`,
    });
    trackSpawnedPid(events);
    expect(hasLifecycle(events, "fieldd.supervisor.ready")).toBe(false);
  });
  it("spawns the fixture, reaches readiness, ownership spawned + childPid set", async () => {
    const { port, token } = await h.startProduct();
    const root = h.mkRoot();
    const logs: FielddSupervisorEvent[] = [];
    const sup = spawnSup(
      root,
      FIXTURE_READY,
      { TEST_PRODUCT_PORT: String(port), SHELL_TOKEN: token },
      logs,
    );

    const handle = await sup.ensure();
    trackSpawnedPid(logs);
    h.trackPid(handle.childPid);

    expect(handle.ownership).toBe("spawned");
    expect(handle.childPid).toBeGreaterThan(0);
    // readiness bound to the fixture's recorded (real) port
    expect(handle.info.port).toBe(port);
    expect(handle.info.pid).toBe(handle.childPid);
    expect(handle.client.status).toBe("ready");
    // item 75 — `ensure()` answered from the run files; the readiness LINE is the child's stdout and may land after
    await waitForEvent(logs, (event) => event.kind === "readiness", "the fixture's readiness line");
    expect(logs.filter((event) => event.kind === "readiness")).toEqual([
      {
        kind: "readiness",
        signal: { ready: true, port, bootId: "boot-fixture" },
      },
    ]);
    expect(logs.some((event) => event.kind === "unexpected-stdout")).toBe(false);
  });

  it("passes the expected development build identity to a spawned fieldd", async () => {
    const { port, token } = await h.startProduct();
    const root = h.mkRoot();
    const logs: FielddSupervisorEvent[] = [];
    const sup = spawnSup(
      root,
      FIXTURE_READY,
      { TEST_PRODUCT_PORT: String(port), SHELL_TOKEN: token },
      logs,
      { expectedBuildId: "dev-spawn-current" },
    );

    const handle = await sup.ensure();
    trackSpawnedPid(logs);
    h.trackPid(handle.childPid);
    expect(handle.ownership).toBe("spawned");
    expect(handle.info.buildId).toBe("dev-spawn-current");
  });

  it("replaces dead run files from an older development build", async () => {
    const staleProduct = await h.startProduct();
    staleProduct.api.close();
    const liveProduct = await h.startProduct();
    const root = h.mkRoot();
    h.writeRunFiles(root, {
      port: staleProduct.port,
      pid: 4242,
      token: staleProduct.token,
      buildId: "dev-stale",
    });
    const logs: FielddSupervisorEvent[] = [];
    const sup = spawnSup(
      root,
      FIXTURE_READY,
      {
        TEST_PRODUCT_PORT: String(liveProduct.port),
        SHELL_TOKEN: liveProduct.token,
      },
      logs,
      { expectedBuildId: "dev-current" },
    );

    const handle = await sup.ensure();
    h.trackPid(handle.childPid);
    expect(handle.ownership).toBe("spawned");
    expect(handle.info.buildId).toBe("dev-current");
  });

  it("child exits before readiness → rejects PROMPTLY with kind child-exit + stderr tail", async () => {
    const root = h.mkRoot();
    const logs: FielddSupervisorEvent[] = [];
    // no ProductApi: the fixture dies before it could ever become ready
    const sup = spawnSup(root, FIXTURE_EXIT_1, {}, logs, { readinessDeadlineMs: 5000 });

    const started = Date.now();
    const err = await sup.ensure().then(
      () => null,
      (e: unknown) => e,
    );
    trackSpawnedPid(logs);

    expect(err).toBeInstanceOf(SupervisorError);
    const se = err as SupervisorError;
    expect(se.kind).toBe("child-exit");
    expect(se.message).toContain("boom: fieldd refused to start"); // the stderr tail
    // prompt: nowhere near the 5s deadline (woke on the exit event)
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("never-ready child → bounded readiness-timeout with the probe detail", async () => {
    const root = h.mkRoot();
    const logs: FielddSupervisorEvent[] = [];
    const sup = spawnSup(root, FIXTURE_IDLE, {}, logs, {
      shutdownPolicy: "stop-owned",
      readinessDeadlineMs: 1500,
    });

    const started = Date.now();
    const err = await sup.ensure().then(
      () => null,
      (e: unknown) => e,
    );
    trackSpawnedPid(logs);

    expect(err).toBeInstanceOf(SupervisorError);
    const se = err as SupervisorError;
    expect(se.kind).toBe("readiness-timeout");
    expect(se.message).toContain("no-run-files"); // last probe detail
    const elapsed = Date.now() - started;
    expect(elapsed).toBeGreaterThanOrEqual(1400);
    expect(elapsed).toBeLessThan(4000); // honored the deadline (+ bounded stop)
    // review P1: the rejection must not leave the never-ready child running
    const pid = spawnedPid(logs);
    expect(pid).toBeGreaterThan(0);
    expect(await waitDead(pid as number)).toBe(true);
  });

  it("a timed-out attempt kills its child; a Retry spawns fresh — never two", async () => {
    const { port, token } = await h.startProduct();
    const root = h.mkRoot();
    const logs: FielddSupervisorEvent[] = [];
    // attempt 1: an idle stand-in that never becomes ready. leave-running on
    // purpose — the attempt-terminal stop is POLICY-INDEPENDENT (a child that
    // never reached readiness is no daemon; the two-plane law doesn't apply).
    const script = h.writeFixture(join(root, "fx"), "fieldd.mjs", FIXTURE_IDLE);
    const sup = h.track(
      createFielddSupervisor({
        dataRoot: root,
        spawn: { command: process.execPath, args: [script] },
        environment: { CV: CONTRACTS_VERSION, TEST_PRODUCT_PORT: String(port), SHELL_TOKEN: token },
        shutdownPolicy: "leave-running",
        adoptProbeMs: 200,
        readinessDeadlineMs: 900,
        onEvent: (event) => logs.push(event),
      }),
    );

    const err = await sup.ensure().then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(SupervisorError);
    expect((err as SupervisorError).kind).toBe("readiness-timeout");
    const pid1 = spawnedPid(logs);
    h.trackPid(pid1);
    expect(pid1).toBeGreaterThan(0);
    expect(await waitDead(pid1 as number)).toBe(true); // dead BEFORE the retry

    // attempt 2: the same script path now behaves like a healthy fieldd — the
    // retry must spawn fresh and own it, with exactly one child alive
    h.writeFixture(join(root, "fx"), "fieldd.mjs", FIXTURE_READY);
    const handle = await sup.ensure();
    h.trackPid(handle.childPid);
    expect(handle.ownership).toBe("spawned");
    expect(handle.childPid).toBeGreaterThan(0);
    expect(handle.childPid).not.toBe(pid1);
    expect(handle.client.status).toBe("ready");
  });

  it("concurrent ensure() before readiness share ONE handle and spawn exactly once", async () => {
    const { port, token } = await h.startProduct();
    const root = h.mkRoot();
    const marker = join(root, "spawns.log");
    const logs: FielddSupervisorEvent[] = [];
    const sup = spawnSup(
      root,
      FIXTURE_READY,
      { TEST_PRODUCT_PORT: String(port), SHELL_TOKEN: token, SPAWN_MARKER: marker },
      logs,
    );

    const p1 = sup.ensure();
    const p2 = sup.ensure(); // second call while the first is in flight
    const [a, b] = await Promise.all([p1, p2]);
    trackSpawnedPid(logs);
    h.trackPid(a.childPid);

    expect(a).toBe(b); // the exact same live handle object
    // the marker got exactly one line: spawnFieldd ran once, not twice
    const starts = readFileSync(marker, "utf8").trim().split("\n").filter(Boolean);
    expect(starts).toHaveLength(1);
  });

  it("positive owned-child exit retires the ready handle instead of reconnecting forever", async () => {
    const { port, token } = await h.startProduct();
    const root = h.mkRoot();
    const logs: FielddSupervisorEvent[] = [];
    const sup = spawnSup(
      root,
      FIXTURE_READY,
      { TEST_PRODUCT_PORT: String(port), SHELL_TOKEN: token },
      logs,
    );
    const first = await sup.ensure();
    h.trackPid(first.childPid);
    expect(first.childPid).toBeGreaterThan(0);

    process.kill(first.childPid as number, "SIGKILL");
    expect(await waitDead(first.childPid as number)).toBe(true);
    await expect.poll(() => first.client.status).toBe("closed");
    expect(hasLifecycle(logs, "fieldd.supervisor.owned_child_exited")).toBe(true);

    // This fixture's ProductApi lives in the test process, so the new attempt
    // adopts its still-live endpoint. The critical fact is that ensure does
    // run a new attempt and cannot hand the dead child's handle back.
    const second = await sup.ensure();
    expect(second).not.toBe(first);
    expect(second.client.status).toBe("ready");
  });

  it("ignores observer failures so diagnostics cannot control daemon ownership", async () => {
    const { port, token } = await h.startProduct();
    const root = h.mkRoot();
    const script = h.writeFixture(join(root, "fx"), "fieldd.mjs", FIXTURE_READY);
    const sup = h.track(
      createFielddSupervisor({
        dataRoot: root,
        spawn: { command: process.execPath, args: [script] },
        environment: {
          CV: CONTRACTS_VERSION,
          TEST_PRODUCT_PORT: String(port),
          SHELL_TOKEN: token,
        },
        shutdownPolicy: "leave-running",
        adoptProbeMs: 300,
        readinessDeadlineMs: 3_000,
        onEvent() {
          throw new Error("observer failure");
        },
      }),
    );

    const handle = await sup.ensure();
    h.trackPid(handle.childPid);
    expect(handle.ownership).toBe("spawned");
    expect(handle.client.status).toBe("ready");
  });

  it("loses the race (product.json pid ≠ ours) → adopts the incumbent, stops its own spawn", async () => {
    const { port, token } = await h.startProduct();
    const root = h.mkRoot();
    const logs: FielddSupervisorEvent[] = [];
    // the fixture writes a product.json whose pid is NOT its own (the test
    // runner's pid — alive and certainly different), so the supervisor concludes
    // another daemon already owns the root and must not claim ownership.
    const sup = spawnSup(
      root,
      FIXTURE_READY,
      { TEST_PRODUCT_PORT: String(port), SHELL_TOKEN: token, PID_OVERRIDE: String(process.pid) },
      logs,
    );

    const handle = await sup.ensure();
    const ourSpawn = spawnedPid(logs);
    h.trackPid(ourSpawn);

    expect(handle.ownership).toBe("adopted"); // never claims a daemon it didn't win
    expect(handle.childPid).toBeUndefined(); // no owned child on an adopted handle
    expect(handle.info.pid).toBe(process.pid); // the recorded (foreign) pid, verbatim
    expect(hasLifecycle(logs, "fieldd.supervisor.spawn_race_lost")).toBe(true);
    // the losing spawn is torn down, not orphaned
    expect(ourSpawn).toBeGreaterThan(0);
    expect(await waitDead(ourSpawn as number)).toBe(true);
    // and the adopted server still answers through the returned handle
    await expect(handle.client.request("system.health")).resolves.toMatchObject({ ok: true });
  });

  it("the incumbent this spawn supersedes, answering late, is no race winner: our child is kept (item 212, RV #30)", async () => {
    // The run files name a busy incumbent (bootId "incumbent") behind a gate that stays shut past the patience, so
    // the supervisor supersedes it. The gate opens as our child is spawned, and our child writes its own record only
    // once the poll has met the incumbent's late answer — the order a busy incumbent and a fresh spawn can take.
    const { port, token } = await h.startProduct();
    const gate = await h.startGatedProxy(port);
    const root = h.mkRoot();
    const childGate = join(root, "child.gate");
    h.writeRunFiles(root, { port: gate.port, pid: process.pid, token, bootId: "incumbent" });
    const logs: FielddSupervisorEvent[] = [];
    const sup = spawnSup(
      root,
      FIXTURE_READY,
      { TEST_PRODUCT_PORT: String(port), SHELL_TOKEN: token, GATE_FILE: childGate },
      logs,
      {
        readinessDeadlineMs: 2_500,
        onEvent: (event) => {
          logs.push(event);
          const name = event.kind === "lifecycle" ? event.event : null;
          if (name === "fieldd.supervisor.spawned") gate.open();
          if (name === "fieldd.supervisor.incumbent_answered_late") writeFileSync(childGate, "");
        },
      },
    );

    const handle = await sup.ensure();
    trackSpawnedPid(logs);
    h.trackPid(handle.childPid);

    expect(handle.ownership).toBe("spawned");
    expect(hasLifecycle(logs, "fieldd.supervisor.spawn_race_lost")).toBe(false);
    expect(hasLifecycle(logs, "fieldd.supervisor.incumbent_answered_late")).toBe(true);
    expect(handle.info.bootId).toBe("boot-fixture");
    expect(handle.info.pid).toBe(handle.childPid);
    // nothing stopped our child for a winner that was never in the race
    expect(() => process.kill(handle.childPid as number, 0)).not.toThrow();
    await expect(handle.client.request("system.health")).resolves.toMatchObject({ ok: true });
  }, 15_000);

  it("an owned fieldd that stops answering is said unresponsive, then ended alone, and its recorded floor is never signalled (item 212, RV #67)", async () => {
    // The child's record names the harness's ProductApi, whose system.health is never answered: the link stays open
    // and `ready` while its replies are silent, as a stalled fieldd's does (the fixture serves nothing itself, so its
    // own loop is not what goes quiet). A sleeper stands in for the floor the record names: a signal would end it.
    const { port, token } = await h.startProduct({ health: "never" });
    const floor = spawn(process.execPath, ["--eval", "setInterval(() => {}, 1e6)"], {
      stdio: "ignore",
    });
    h.trackPid(floor.pid);
    const root = h.mkRoot();
    const logs: FielddSupervisorEvent[] = [];
    const sup = spawnSup(
      root,
      FIXTURE_READY,
      { TEST_PRODUCT_PORT: String(port), SHELL_TOKEN: token, NATIVE_PID: String(floor.pid) },
      logs,
      { liveness: { intervalMs: 200, missThreshold: 2, confirmMs: 1_000 } },
    );

    const handle = await sup.ensure();
    trackSpawnedPid(logs);
    h.trackPid(handle.childPid);
    expect(handle.ownership).toBe("spawned");
    expect(handle.info.nativePid).toBe(floor.pid);
    const heard: string[] = [];
    handle.onLiveness((liveness) => heard.push(liveness.kind));

    // the wedge bound ends the child by the child-only ladder; its exit retires the handle's client
    await expect.poll(() => handle.client.status, { timeout: 8_000 }).toBe("closed");
    expect(heard).toEqual(["unresponsive", "wedged"]);
    expect(hasLifecycle(logs, "fieldd.supervisor.wedge_killed")).toBe(true);
    expect(await waitDead(handle.childPid as number)).toBe(true);
    // no floor pid rides that ladder, and no verb a stalled loop could not answer: the floor lives
    expect(() => process.kill(floor.pid as number, 0)).not.toThrow();
    expect(hasLifecycle(logs, "fieldd.supervisor.shutdown_requested_rpc")).toBe(false);
  }, 15_000);

  it("a stop-owned dispose after the wedge kill still ends the floor the record names, and forces nothing (item 212, RV #67)", async () => {
    // The wedge ladder ended the child alone. A dispose that follows before any respawn (a dev or smoke quit while the
    // shell's recovery has no new handle yet) is stop-owned's full teardown: the handle's stop must not answer with
    // the wedge ladder's promise, which ended no floor. The child is already gone, so its stop waits out nothing.
    const { port, token } = await h.startProduct({ health: "never" });
    const floor = spawn(process.execPath, ["--eval", "setInterval(() => {}, 1e6)"], {
      stdio: "ignore",
    });
    h.trackPid(floor.pid);
    const root = h.mkRoot();
    const logs: FielddSupervisorEvent[] = [];
    const sup = spawnSup(
      root,
      FIXTURE_READY,
      { TEST_PRODUCT_PORT: String(port), SHELL_TOKEN: token, NATIVE_PID: String(floor.pid) },
      logs,
      {
        shutdownPolicy: "stop-owned",
        liveness: { intervalMs: 200, missThreshold: 2, confirmMs: 1_000 },
      },
    );

    const handle = await sup.ensure();
    trackSpawnedPid(logs);
    h.trackPid(handle.childPid);
    expect(handle.ownership).toBe("spawned");
    await expect.poll(() => handle.client.status, { timeout: 8_000 }).toBe("closed");
    expect(hasLifecycle(logs, "fieldd.supervisor.wedge_killed")).toBe(true);
    expect(await waitDead(handle.childPid as number)).toBe(true);
    expect(() => process.kill(floor.pid as number, 0)).not.toThrow();

    await sup.dispose();
    expect(await waitDead(floor.pid as number), "the floor of record, at the stop").toBe(true);
    expect(hasLifecycle(logs, "fieldd.supervisor.force_killed")).toBe(false);
  }, 15_000);
});

describe("the sun_path guard (slice-0 finding 4)", () => {
  // > Correction (2026-11-12, item 345): these rows said an over-long data root
  // > is refused. Under the endpoint law such a root binds through the short
  // > alias, `<parent>/vf-<uid>/<scope>`, and fits, so the guard passes it; it
  // > refuses only a home over budget EVEN through the alias. The refusing arm
  // > names a long alias parent (`LONG_PARENT`, never made: the guard measures
  // > strings) in the environment the supervisor hands fieldd, which is where
  // > the guard reads it.
  const LONG_PARENT = `/tmp/${"p".repeat(80)}`;

  // WIN-D1 — this row drives a REAL supervisor, whose guard reads the host
  // platform with no seam to inject one, so on win32 it can only witness the
  // early return: the guard no-ops, the fixture spawns, and the assertion fails
  // for the right reason. The law itself loses no coverage — the row below
  // proves BOTH arms explicitly, and the refusal-before-spawn behavior it adds
  // is a unix-only mechanism (there is no byte budget on a pipe name).
  it.skipIf(process.platform === "win32")(
    "a home over budget even through the alias rejects data-root-too-long BEFORE any spawn",
    async () => {
      const root = h.mkLongRoot();
      const sentinel = join(root, "spawned-anyway");
      const logs: FielddSupervisorEvent[] = [];
      const sup = h.track(
        createFielddSupervisor({
          dataRoot: root,
          // if the guard failed to short-circuit, this spawn would create the file
          spawn: {
            command: process.execPath,
            args: ["--eval", `require("node:fs").writeFileSync(${JSON.stringify(sentinel)}, "x")`],
          },
          environment: { [SOCKET_ALIAS_PARENT_ENV]: LONG_PARENT },
          shutdownPolicy: "leave-running",
          readinessDeadlineMs: 2000,
          onEvent: (event) => logs.push(event),
        }),
      );

      const err = await sup.ensure().then(
        () => null,
        (e: unknown) => e,
      );
      trackSpawnedPid(logs);

      expect(err).toBeInstanceOf(SupervisorError);
      expect((err as SupervisorError).kind).toBe("data-root-too-long");
      expect(existsSync(sentinel)).toBe(false); // nothing was spawned
      expect(hasLifecycle(logs, "fieldd.supervisor.spawned")).toBe(false);
    },
  );

  it("the budget is a unix law — win32 endpoints are pipes, not paths (WIN-D1)", () => {
    const root = h.mkLongRoot();
    const over = { aliasParent: LONG_PARENT };
    expect(() => assertDataRootUsable(root, "win32", over)).not.toThrow();
    expect(() => assertDataRootUsable(root, "darwin", over)).toThrow(SupervisorError);
    // item 345: the same long root under the product's parent binds through the alias, and fits
    expect(() => assertDataRootUsable(root, "darwin")).not.toThrow();
  });
});
