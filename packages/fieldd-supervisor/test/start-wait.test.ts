// A fieldd this supervisor started is waited for while it lives (2026-12-15): an ordinary start's twenty seconds was
// also the most a slow one got, and a first run the operating system scans went past it, so the supervisor ended a
// start that was going well. The wait is measured on fake clocks against a child that never says ready.
import { CONTRACTS_VERSION, START_WAIT } from "@vibefield/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFielddSupervisor, SupervisorError } from "../src/index";
import { createHarness, FIXTURE_IDLE, type Harness } from "./helpers";

let h: Harness;
beforeEach(() => {
  h = createHarness();
});
afterEach(async () => {
  vi.useRealTimers();
  await h.cleanup();
});

describe("the default wait for a spawned fieldd", () => {
  it("is START_WAIT.FIELDD_MS while the child lives, and says so when it ends", async () => {
    const root = h.mkRoot();
    const script = h.writeFixture(`${root}/fx`, "fieldd.mjs", FIXTURE_IDLE);
    let pid: number | undefined;
    // only Date is faked: the poll's own timers stay real, and each turn of it reads this clock
    vi.useFakeTimers({ toFake: ["Date"] });
    const sup = h.track(
      createFielddSupervisor({
        dataRoot: root,
        spawn: { command: process.execPath, args: [script] },
        environment: { CV: CONTRACTS_VERSION },
        shutdownPolicy: "leave-running",
        adoptProbeMs: 200,
        onEvent: (event) => {
          if (event.kind === "lifecycle" && event.event === "fieldd.supervisor.spawned")
            pid = event.attrs?.["pid"] as number;
        },
      }),
    );
    let ended: unknown = null;
    const attempt = sup.ensure().then(
      () => undefined,
      (error: unknown) => {
        ended = error;
      },
    );
    await vi.waitFor(() => expect(pid).toBeGreaterThan(0), { timeout: 10_000 });
    h.trackPid(pid);
    const started = Date.now();
    vi.setSystemTime(started + 60_000); // three times the ordinary bound
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    expect(ended).toBeNull();
    vi.setSystemTime(started + START_WAIT.FIELDD_MS + 1_000);
    await attempt;
    expect(ended).toBeInstanceOf(SupervisorError);
    expect((ended as SupervisorError).kind).toBe("readiness-timeout");
    expect((ended as SupervisorError).message).toContain(`${START_WAIT.FIELDD_MS}ms`);
  }, 30_000);
});
