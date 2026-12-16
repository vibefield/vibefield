// WP12 L2b (`build-wp12-updater.md` §9 R2; the PM's ruling 2026-10-15 12:20Z) — `NativeSupervisor.stopFloor`,
// against a scripted link: ONE function, in this order — suppress respawn → prepareRestart → shutdown → a bounded
// wait for the management socket to close → the drain ladder only if this fieldd holds a pid and the wait passed.
// The ADOPTED case (no pid) is the update path's by construction: no ladder, and the socket closing is the witness.
// The real floor's half is the kill matrix's rows WP12-R2a/R2b.
import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import type { NativeLink } from "../src/native-link";
import { type FloorOfRecord, NativeSupervisor } from "../src/native-supervisor";

/** A link that records each request, and closes its socket when the floor is asked to stop — unless told the floor
 * will not go. */
class FakeLink extends EventEmitter {
  connected = true;
  /** the pid the floor it paired with stated; a closed link keeps it */
  lastFloorPid: number | undefined;
  readonly asked: string[] = [];
  readonly params: unknown[] = [];
  floorGoes = true;
  failPrepare = false;
  dialNow(): void {}
  async ping(): Promise<{ bootId: string; ts: number }> {
    return { bootId: "fake-native-boot", ts: Date.now() };
  }
  async request(method: string, params: unknown): Promise<unknown> {
    this.asked.push(method);
    this.params.push(params);
    if (method === "native.lifecycle.prepareRestart") {
      if (this.failPrepare) throw new Error("the floor could not record");
      return { recorded: true };
    }
    if (method === "native.lifecycle.shutdown") {
      if (this.floorGoes) setTimeout(() => this.close(), 5);
      return { stopping: true };
    }
    throw new Error(`unexpected ${method}`);
  }
  close(): void {
    if (!this.connected) return;
    this.connected = false;
    this.emit("reconnecting", 0);
  }
}

/** `pidWitness` gives the supervisor the kernel's word on the floor's pid (`pidAlive`): the floor is a process until
 * the signal it dies on. */
function rig(opts: { pid?: number; dieOn?: NodeJS.Signals; pidWitness?: boolean } = {}) {
  const link = new FakeLink();
  const kills: Array<{ pid: number; signal: string }> = [];
  const spawns: number[] = [];
  const procs = new Set<number>(opts.pid === undefined ? [] : [opts.pid]);
  const sup = new NativeSupervisor({
    link: link as unknown as NativeLink,
    probeAlive: () => Promise.resolve(false),
    spawnNative: () => {
      spawns.push(1);
      return 2000;
    },
    killNative: (pid, signal) => {
      kills.push({ pid, signal });
      if (signal === opts.dieOn) {
        procs.delete(pid);
        link.close();
      }
      return true;
    },
    ...(opts.pidWitness === true ? { pidAlive: (pid: number) => procs.has(pid) } : {}),
    ...(opts.pid === undefined ? {} : { nativePid: opts.pid }),
  });
  link.emit("connected");
  return { link, sup, kills, spawns };
}

/** The rungs, scaled down. `drainWaitMs` is the drain ladder's wait between SIGTERM and SIGKILL
 * (production: NATIVE_SUPERVISION.KILL_DRAIN_WAIT_MS). */
const FAST = { closeWaitMs: 60, rungMs: 40, drainWaitMs: 40 };

describe("NativeSupervisor.stopFloor (WP12 L2b)", () => {
  it("an ADOPTED floor (no pid): prepareRestart, then shutdown; the socket closing is the witness; no ladder", async () => {
    const { link, sup, kills, spawns } = rig();
    await expect(sup.stopFloor({ reason: "update", toVersion: "0.9.0" }, FAST)).resolves.toBe(
      "closed",
    );
    expect(link.asked).toEqual(["native.lifecycle.prepareRestart", "native.lifecycle.shutdown"]);
    expect(kills).toEqual([]);
    expect(sup.state).toBe("gone");
    // respawn stays suppressed: the closed socket's redials never become a spawn
    link.emit("reconnecting", 0);
    link.emit("reconnecting", 0);
    link.emit("reconnecting", 0);
    await new Promise((r) => setTimeout(r, 20));
    expect(spawns).toEqual([]);
  });

  // AL-2 (`draft/thinking-app-lifecycle.md`; ESR §7.3 as amended 2026-10-27) — a person's quit stops the floor by the
  // same rungs; the floor is told WHY (its intent, so its next boot reads planned), and the state says the app quit,
  // never that an update ran.
  it("a QUIT stops the floor by the same rungs, tells it why, and says the app quit — not an update", async () => {
    const { link, sup, kills } = rig();
    await expect(sup.stopFloor({ reason: "quit" }, FAST)).resolves.toBe("closed");
    expect(link.asked).toEqual(["native.lifecycle.prepareRestart", "native.lifecycle.shutdown"]);
    expect(link.params).toEqual([{ reason: "quit" }, { reason: "quit" }]);
    expect(kills).toEqual([]);
    expect(sup.state).toBe("gone");
    expect(sup.stateDetail).toBe(
      "stopped when VibeField quit; the next launch starts a fresh floor",
    );
  });

  it("an ADOPTED floor that does not close is reported lingering — never signalled", async () => {
    const { link, sup, kills } = rig();
    link.floorGoes = false;
    await expect(sup.stopFloor({ reason: "update" }, FAST)).resolves.toBe("lingering");
    expect(kills).toEqual([]);
  });

  it("a SPAWNED floor that does not close meets the ladder only after the wait: TERM, then KILL", async () => {
    const { link, sup, kills } = rig({ pid: 4242 });
    link.floorGoes = false;
    await expect(sup.stopFloor({ reason: "update" }, FAST)).resolves.toBe("forced");
    expect(link.asked).toEqual(["native.lifecycle.prepareRestart", "native.lifecycle.shutdown"]);
    expect(kills).toEqual([
      { pid: 4242, signal: "SIGTERM" },
      { pid: 4242, signal: "SIGKILL" },
    ]);
  });

  it("a SPAWNED floor that goes at TERM never sees KILL", async () => {
    const { link, sup, kills } = rig({ pid: 4242, dieOn: "SIGTERM" });
    link.floorGoes = false;
    await expect(sup.stopFloor({ reason: "update" }, FAST)).resolves.toBe("forced");
    expect(kills).toEqual([{ pid: 4242, signal: "SIGTERM" }]);
  });

  it("a SPAWNED floor the ladder saw exit leaves no floor on record, on the kernel's word", async () => {
    const { link, sup } = rig({ pid: 4242, dieOn: "SIGTERM", pidWitness: true });
    const pids: Array<number | null> = [];
    sup.on("floor-of-record", (event: FloorOfRecord) => pids.push(event.pid));
    link.floorGoes = false;
    await expect(sup.stopFloor({ reason: "update" }, FAST)).resolves.toBe("forced");
    expect(sup.recordedFloorPid).toBeNull();
    expect(pids).toEqual([null]);
  });

  it("a floor that closed in time keeps its record: a closed socket is not an exit", async () => {
    const { sup } = rig({ pid: 4242, pidWitness: true });
    const pids: Array<number | null> = [];
    sup.on("floor-of-record", (event: FloorOfRecord) => pids.push(event.pid));
    await expect(sup.stopFloor({ reason: "update" }, FAST)).resolves.toBe("closed");
    expect(sup.recordedFloorPid).toBe(4242);
    expect(pids).toEqual([]);
  });

  it("a SPAWNED floor that closes in time is never signalled at all", async () => {
    const { sup, kills } = rig({ pid: 4242 });
    await expect(sup.stopFloor({ reason: "update" }, FAST)).resolves.toBe("closed");
    expect(kills).toEqual([]);
  });

  it("a floor that cannot record its intent is still stopped (its next boot reads unplanned)", async () => {
    const { link, sup } = rig();
    link.failPrepare = true;
    await expect(sup.stopFloor({ reason: "update" }, FAST)).resolves.toBe("closed");
    expect(link.asked).toEqual(["native.lifecycle.prepareRestart", "native.lifecycle.shutdown"]);
  });
});

// What a stop that has nobody left to ask goes by (daemon.ts, the vault's routes): the link is down AND the pid the
// paired floor stated is no process. Anything less is a floor that may still run.
describe("NativeSupervisor.floorExited", () => {
  /** A floor of pid 4242 the link paired with, by the kernel's word a process until `exit`. */
  function paired(witness = true) {
    const link = new FakeLink();
    link.lastFloorPid = 4242;
    const procs = new Set([4242]);
    const sup = new NativeSupervisor({
      link: link as unknown as NativeLink,
      probeAlive: () => Promise.resolve(false),
      ...(witness ? { pidAlive: (pid: number) => procs.has(pid) } : {}),
    });
    return { link, sup, exit: () => procs.delete(4242) };
  }

  it("waits out a floor whose socket closed before its process ended", async () => {
    const { link, sup, exit } = paired();
    await expect(sup.stopFloor({ reason: "quit" }, FAST)).resolves.toBe("closed");
    expect(link.connected).toBe(false);
    setTimeout(exit, 30);
    await expect(sup.floorExited()).resolves.toBe(true);
  });

  it("a link that is down proves nothing: the pid is still a process when the bound passes", async () => {
    const { link, sup } = paired();
    link.close();
    await expect(sup.floorExited(40)).resolves.toBe(false);
  });

  it("a link that is up has a floor behind it, whatever the pid reads", async () => {
    const { sup, exit } = paired();
    exit();
    await expect(sup.floorExited(40)).resolves.toBe(false);
  });

  it("with no pid stated, or no witness to ask, it is not known to have exited", async () => {
    const unstated = paired();
    unstated.exit();
    unstated.link.close();
    unstated.link.lastFloorPid = undefined;
    await expect(unstated.sup.floorExited(40)).resolves.toBe(false);
    const unwitnessed = paired(false);
    unwitnessed.exit();
    unwitnessed.link.close();
    await expect(unwitnessed.sup.floorExited(40)).resolves.toBe(false);
  });
});
