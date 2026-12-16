// A stand-in native floor that is a program of its own: the mock management server in a process with a pid to state in
// its hello, which ends when it is asked to stop. Its socket closes before its process goes, as the real floor's does
// (field-native's connections end as its runtime is torn down, and the process after them). Test-local, not shipped.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { MockMgmtServer, standInEndpoint } from "../src/testing/mock-mgmt";

/** how long the process outlives its socket */
const LEAVES_AFTER_MS = 300;

/** An inventory that was read and holds no session: what a consented stop with nothing to end is weighed against. */
export const NO_SESSIONS = { generation: 0, bootId: "stand-in-floor", terminals: [], workers: [] };

/** The program's body: a floor on `root`, until it is asked to stop. `pidFile` is taken away as it leaves. */
export async function runStandInFloor(root: string, pidFile: string): Promise<void> {
  mkdirSync(join(root, "native", "run"), { recursive: true });
  writeFileSync(join(root, "native", "pairing"), "ab".repeat(32));
  const floor = new MockMgmtServer(standInEndpoint(root));
  floor.helloPid = process.pid;
  floor.observedState = NO_SESSIONS;
  await floor.start();
  const asked = setInterval(() => {
    if (!floor.requestLog.some(({ method }) => method === "native.lifecycle.shutdown")) return;
    clearInterval(asked);
    void floor.stop().then(() =>
      setTimeout(() => {
        rmSync(pidFile, { force: true });
        process.exit(0);
      }, LEAVES_AFTER_MS),
    );
  }, 20);
}
