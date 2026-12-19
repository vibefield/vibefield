import { setTimeout as wait } from "node:timers/promises";
import type { FielddHandleCoordinator } from "./fieldd-handle-coordinator";
import { readCensus, requestConsentedStop } from "./pair-stop";

// Delete all data (2026-12-19) — the stop of the person's pair that a deletion begins with. It is the house's own
// consented stop (pair-stop.ts), asked as a person's quit is: the terminals that live are named, the agent runs end
// with fieldd, the floor goes with it, and fieldd confirms its vault's writers stopped. The consent is the system's
// owner check the person just passed, under a sheet that says their agents are stopped. Neither daemon is ever
// signalled: a pair that does not stop by being asked is a refusal, and nothing is deleted.

function gone(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ESRCH";
  }
}

export interface DeletionStop {
  /** Stops both daemons and waits for them to be gone. Throws when they did not stop cleanly. */
  stop(): Promise<void>;
  /** Lets the pair start again, and starts it. Only ever asked when nothing was deleted. */
  resume(): Promise<void>;
}

export function deletionStop(options: {
  readonly handles: Pick<
    FielddHandleCoordinator,
    "holdForMaintenance" | "settled" | "currentHandle" | "isHeld" | "ensure"
  >;
  readonly userId: string;
  /** Still this window and this person. */
  readonly current: () => boolean;
  readonly quitting: () => boolean;
  /** How long both daemons get to be gone after fieldd said it is stopping. */
  readonly departureMs?: number;
  readonly exited?: (pid: number) => boolean;
}): DeletionStop {
  const { handles, userId, current, quitting } = options;
  const exited = options.exited ?? gone;
  let release: (() => void) | null = null;
  return {
    async stop() {
      release = handles.holdForMaintenance();
      if (release === null) throw new Error("the pair is held by another stop");
      await handles.settled();
      const handle = handles.currentHandle;
      if (
        !current() ||
        handle === null ||
        handle.info.userId !== userId ||
        handle.client.status !== "ready"
      )
        throw new Error("the attached pair is not this person's, or is not up");
      // A session born between the census and the stop refuses it, naming what lives: the census is read again.
      let native: string | undefined;
      for (let attempt = 0; ; attempt += 1) {
        const census = await readCensus(() => handle.client);
        if (!census.known) throw new Error("what is running could not be read");
        if (!current() || handles.currentHandle !== handle)
          throw new Error("the attached pair changed");
        const outcome = await requestConsentedStop(
          handle.client,
          { reason: "quit", sessions: census.sessions.map((each) => each.sessionId), native: true },
          30_000,
        );
        if (outcome.ok) {
          native = outcome.native;
          break;
        }
        if (outcome.live === undefined || attempt === 2) throw new Error(outcome.reason);
      }
      const pids = [
        handle.info.pid,
        ...(handle.info.nativePid === null ? [] : [handle.info.nativePid]),
      ];
      // The answer comes before the exit. The worker checks the locks and the endpoints again by itself.
      const deadline = Date.now() + (options.departureMs ?? 40_000);
      while (!pids.every(exited)) {
        if (Date.now() >= deadline) throw new Error("the pair did not exit");
        await wait(100);
      }
      handle.client.close();
      if (native !== "closed") throw new Error("the floor did not close cleanly");
    },
    async resume() {
      release?.();
      release = null;
      if (quitting() || handles.isHeld) return;
      await handles.ensure({ person: true });
    },
  };
}
