// CP-5c (2026-12-22) — the kill matrix of a run whose tool servers run under a HELPER (run-helper-world.ts): the real
// floor, the real fieldd, and a helper that is a real process. Three ways fieldd goes away, each asked of a person's own
// run and of a spark:
//
//   quit     a person's Quit, or an update: the floor ends every session while fieldd is up, and fieldd goes after it
//   fieldd   fieldd's graceful stop alone, its floor left running (an app that restarts)
//   crash    fieldd gone without a word: nobody ended the helper, and it runs on with its door open, until the next
//            fieldd brings its run back or finds it ended
//
// What must hold after each: the attempt that named the old helper names nothing; no process of the old run is served;
// and the run comes back, by its resume or its Wake, under a helper of its own that is named as it.
import { afterEach, describe, expect, it } from "vitest";
import { readProcesses } from "../src/agent-typed-run";
import {
  type HelperBirth,
  type HelperBridge,
  type HelperProcess,
  HelperWorld,
  UNNAMED,
} from "./run-helper-world";
import type { WsRpc } from "./ws-rpc";

let world: HelperWorld | undefined;
afterEach(async () => {
  await world?.end();
  world = undefined;
});

/** One run under test: how a person starts it, brings it back, and whose name its doors carry. */
interface Kind {
  readonly what: string;
  start(on: HelperWorld, win: WsRpc): Promise<Started>;
  again(on: HelperWorld, win: WsRpc, old: Started): Promise<Started>;
  who(run: Started): string;
}
type Started = { id: string; runId: string; birth: HelperBirth };

const KINDS: readonly Kind[] = [
  {
    what: "a person's own run",
    start: (on, win) => on.spawn(win),
    again: (on, win, old) => on.resume(win, old.runId),
    who: (run) => `run:${run.runId}`,
  },
  {
    what: "a spark",
    start: (on, win) => on.hatch(win, "Vela"),
    again: (on, win, old) => on.wake(win, old.id),
    who: (run) => `spark:${run.id}`,
  },
];

/** A door is served once its run's record stands, and is asked again at most once a second: wait for it. */
async function named(on: HelperWorld, birth: HelperBirth): Promise<HelperBridge> {
  const { bridge } = birth;
  if (bridge === undefined) throw new Error("the birth carried no door");
  await on.until("the door named", async () =>
    UNNAMED.test((await bridge.call("agents_list")).text) ? undefined : true,
  );
  return bridge;
}

const gone = (on: HelperWorld, helper: HelperProcess): Promise<true> =>
  on.until("the helper gone", () => (helper.alive() ? undefined : true));

/** Who fieldd took the last call of `agents_list` for. */
function lastCaller(on: HelperWorld): string | undefined {
  const line = on
    .audit("tools.agents_list")
    .filter((entry) => entry.phase === "attempt")
    .at(-1);
  return line === undefined ? undefined : `${line.target.kind}:${line.target.id}`;
}

/** The run named by its helper: fieldd maps the attempt to it, verified, and the floor holds the pid. */
async function holds(on: HelperWorld, kind: Kind, run: Started): Promise<string> {
  const bridge = await named(on, run.birth);
  await bridge.call("agents_list");
  expect(lastCaller(on)).toBe(kind.who(run));
  const attempt = on.record(run.runId).creationRequestId as string;
  expect(on.daemon.agents.runForRoot(attempt)).toMatchObject({
    runtimeRunId: run.runId,
    verified: true,
  });
  expect(await on.rootRefusal(run.birth.helper.pid)).toBe("pid-held");
  return attempt;
}

/** The run back under a helper of its own, and at its end nothing of it left. */
async function comesBack(
  on: HelperWorld,
  kind: Kind,
  win: WsRpc,
  old: Started,
  attempt: string,
): Promise<void> {
  const run = await kind.again(on, win, old);
  expect(run.runId).not.toBe(old.runId);
  expect(run.birth.resume, "the same conversation").toBe(old.birth.sessionId);
  expect(run.birth.helper.pid).not.toBe(old.birth.helper.pid);
  const next = await holds(on, kind, run);
  expect(next).not.toBe(attempt);
  expect(on.daemon.agents.runForRoot(attempt), "the old attempt names nothing").toBeUndefined();

  await win.call("terminal.terminate", { sessionId: run.birth.runtimeSessionId });
  await gone(on, run.birth.helper);
  await on.until("the root let go of", () =>
    on.daemon.agents.runForRoot(next) === undefined ? true : undefined,
  );
}

describe.each(KINDS.map((kind) => [kind.what, kind] as const))(
  "CP-5c — %s across a restart, its helper outside its terminal",
  (_what, kind) => {
    it("quit: the helper ends with its run, nothing is named by the old attempt, and the run comes back under a new one", async () => {
      world = await HelperWorld.open();
      const win = await world.window();
      const run = await kind.start(world, win);
      const attempt = await holds(world, kind, run);

      await world.quit();
      await gone(world, run.birth.helper);
      await world.stopFieldd();
      await world.startFloor();
      await world.bootFieldd();
      expect(world.daemon.agents.runForRoot(attempt)).toBeUndefined();
      const { runId } = run;
      await world.until("the run read as ended", () =>
        world?.record(runId).exited === undefined ? undefined : true,
      );
      await comesBack(world, kind, await world.window(), run, attempt);
    }, 150_000);

    it("fieldd alone: the helper ends with it though the pane lives on; the run is held, named by nothing, until it is resumed", async () => {
      world = await HelperWorld.open();
      const run = await kind.start(world, await world.window());
      const attempt = await holds(world, kind, run);

      await world.stopFieldd();
      await gone(world, run.birth.helper);
      await world.bootFieldd();
      const win = await world.window();
      // the pane outlived its helper, and the agent claims no re-attach: held, as the row says
      const held = await world.until("the run held", async () => {
        const row = await world?.row(win, run.runId);
        return row?.continuation?.pending === undefined ? undefined : row;
      });
      expect(held.continuation).toMatchObject({ pending: "resume-when-idle" });
      expect(world.record(run.runId).reattach).toMatchObject({ state: "unsupported" });
      expect(world.daemon.agents.runForRoot(attempt)).toBeUndefined();
      await comesBack(world, kind, win, run, attempt);
    }, 150_000);

    it("crash: the helper nobody ended keeps its door open and is served nothing, over it or over a new one, and is gone before its run comes back", async () => {
      world = await HelperWorld.open();
      const run = await kind.start(world, await world.window());
      const attempt = await holds(world, kind, run);
      const { helper, bridge, server } = run.birth;
      if (bridge === undefined || server === undefined)
        throw new Error("the birth carried no door");

      await world.crashFieldd();
      expect(helper.alive(), "nobody was there to end it").toBe(true);
      await world.bootFieldd();
      const win = await world.window();
      await world.until("the run held", async () =>
        (await world?.row(win, run.runId))?.continuation?.pending === undefined ? undefined : true,
      );
      expect(world.daemon.agents.runForRoot(attempt)).toBeUndefined();

      const calls = world.audit("tools.agents_list").length;
      for (const door of [bridge, await helper.open(server, { shell: true })]) {
        expect(await door.tools()).toEqual([]);
        expect(await door.call("agents_list")).toEqual({
          refused: true,
          text: expect.stringMatching(UNNAMED),
        });
      }
      expect(world.audit("tools.agents_list")).toHaveLength(calls);

      // two programs never hold one conversation: the orphan is ended first, and only the new helper is the run's
      let orphan: boolean | undefined;
      world.beforeBirth = () => {
        orphan = helper.alive();
        return Promise.resolve();
      };
      const back = await kind.again(world, win, run);
      expect(orphan, "the orphan as the run's new process is started").toBe(false);
      await holds(world, kind, back);
      expect(world.daemon.agents.runForRoot(attempt)).toBeUndefined();
      await win.call("terminal.terminate", { sessionId: back.birth.runtimeSessionId });
      await gone(world, back.birth.helper);
    }, 150_000);
  },
);

describe("CP-5c — a helper on its run's record", () => {
  it("is there though the first read of the process table went unanswered, as a loaded machine's may", async () => {
    let unanswered = 0;
    world = await HelperWorld.open({
      processTable: async () =>
        unanswered-- > 0 ? undefined : readProcesses({ PATH: process.env["PATH"] ?? "" }),
    });
    const win = await world.window();
    unanswered = 1;
    const run = await world.spawn(win);
    // without it a helper that dies is not noticed, and one a crash leaves is not ended: its conversation stays taken
    expect(world.record(run.runId).helper).toMatchObject({ pid: run.birth.helper.pid });
  }, 120_000);
});
