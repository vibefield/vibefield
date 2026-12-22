// CP-5c (2026-12-22) — a spark whose agent keeps its tool servers under a HELPER and cannot be attached to again
// (run-helper-world.ts): the real floor, the real fieldd, and words said to it as a person says them in Chat. A fieldd
// that restarts alone finds such a spark's run HELD (AR-4): its pane lives, and nothing fieldd says reaches it. So the
// words are what brings it back, into a new run of the same conversation, once each; and at every end the spark's
// thread says what became of them.
import { afterEach, describe, expect, it } from "vitest";
import { HelperWorld } from "./run-helper-world";
import type { WsRpc } from "./ws-rpc";

let world: HelperWorld | undefined;
afterEach(async () => {
  await world?.end();
  world = undefined;
});

/** The words of a request, once they reached the agent. */
const delivered = (on: HelperWorld, win: WsRpc, id: string, text: string, request: string) =>
  on.until(`"${text}" delivered`, async () =>
    (await on.say(win, id, text, request)) === "delivered" ? true : undefined,
  );

/** The spark's run held by this boot: its pane lives on, and the agent claims no re-attach. */
const held = (on: HelperWorld, win: WsRpc, runId: string) =>
  on.until("the run held", async () =>
    (await on.row(win, runId))?.continuation?.pending === "resume-when-idle" ? true : undefined,
  );

const ended = (on: HelperWorld, runId: string) =>
  on.until("the run ended", () => (on.record(runId).exited === undefined ? undefined : true));

/** The run a spark thinks in, by the row that is its own. */
async function runOf(win: WsRpc, id: string): Promise<string | undefined> {
  const { sessions } = (await win.call("agent.list", {})) as {
    sessions: { runtimeRunId: string; spark?: string; continuation?: { exited?: unknown } }[];
  };
  const live = sessions.filter((row) => row.spark === id && row.continuation?.exited === undefined);
  expect(live.length, "never two runs of one spark").toBeLessThan(2);
  return live[0]?.runtimeRunId;
}

/** A spark that heard words once, then a fieldd that restarted alone under it: by its own stop, or by a crash. */
async function heldSpark(how: "stop" | "crash", opts: { index?: true } = {}) {
  const on = await HelperWorld.open(opts);
  world = on;
  const first = await on.window();
  const spark = await on.hatch(first, "Vela");
  await delivered(on, first, spark.id, "one", "words-one");
  await (how === "stop" ? on.stopFieldd() : on.crashFieldd());
  await on.bootFieldd();
  const win = await on.window();
  await held(on, win, spark.runId);
  return { on, win, spark };
}

describe("CP-5c — words said to a spark whose run fieldd's restart left held", () => {
  it("bring its conversation back in a run of its own, and arrive there once; the receipt and the thread say delivered", async () => {
    const { on, win, spark } = await heldSpark("stop");
    expect(await on.say(win, spark.id, "two", "words-two")).toBe("waking");
    await delivered(on, win, spark.id, "two", "words-two");

    expect(on.births).toHaveLength(2);
    const [, next] = on.births;
    expect(next?.resume, "the same conversation").toBe(spark.birth.sessionId);
    expect(next?.typed).toEqual([expect.stringContaining("two")]);
    expect(await runOf(win, spark.id)).not.toBe(spark.runId);
    expect(on.outcomes(spark.id, "two").at(-1)).toBe("delivered");
    expect(on.record(spark.runId).exited).toMatchObject({ reason: "replaced" });
  }, 150_000);

  it("wait while the index says its agent is still at work, and go with it into the run that continues it", async () => {
    const { on, win, spark } = await heldSpark("crash", { index: true });
    await on.indexed(win);
    on.moved(spark.birth.sessionId, 1_000);
    expect(await on.say(win, spark.id, "two", "words-two")).toBe("queued");
    expect(on.births, "nothing ended an agent at work").toHaveLength(1);
    expect(spark.birth.helper.alive()).toBe(true);

    on.moved(spark.birth.sessionId, 31_000);
    await delivered(on, win, spark.id, "two", "words-two");
    expect(on.births).toHaveLength(2);
    expect(on.births[1]?.resume).toBe(spark.birth.sessionId);
    expect(on.births[1]?.typed).toEqual([expect.stringContaining("two")]);
    expect(on.outcomes(spark.id, "two").at(-1)).toBe("delivered");
  }, 150_000);

  it("kept from before the restart go on with it too, through a birth slower than this boot's settle", async () => {
    world = await HelperWorld.open();
    const on = world;
    const first = await on.window();
    const spark = await on.hatch(first, "Vela");
    on.turns = "work";
    await delivered(on, first, spark.id, "one", "words-one");
    expect(await on.say(first, spark.id, "two", "words-two")).toBe("queued");
    await on.stopFieldd();
    on.turns = "end";
    // the settle asks once a second what became of the runs the last fieldd left, and drops the words of one that ended
    on.beforeBirth = () => new Promise((resolve) => setTimeout(resolve, 2_500));
    await on.bootFieldd();
    const win = await on.window();
    await on.wake(win, spark.id);
    await delivered(on, win, spark.id, "two", "words-two");
    expect(on.births[1]?.typed).toEqual([expect.stringContaining("two")]);
    expect(on.outcomes(spark.id, "two").at(-1)).toBe("delivered");
  }, 150_000);

  it("are told not delivered when the held run ends before it is continued", async () => {
    const { on, win, spark } = await heldSpark("crash", { index: true });
    await on.indexed(win);
    on.moved(spark.birth.sessionId, 1_000);
    expect(await on.say(win, spark.id, "two", "words-two")).toBe("queued");
    await win.call("terminal.terminate", { sessionId: spark.birth.runtimeSessionId });
    await ended(on, spark.runId);
    await on.until("the thread's word on it", () =>
      on.outcomes(spark.id, "two").at(-1) === "dropped" ? true : undefined,
    );
    expect(await on.say(win, spark.id, "two", "words-two")).toBe("dropped");
  }, 150_000);
});

describe("CP-5c — a spark's session continued through another door than its Wake", () => {
  it("keeps its conversation: the run that replaced it ends, and the next Wake continues that one", async () => {
    const { on, win, spark } = await heldSpark("stop");
    const again = await on.resume(win, spark.runId);
    await win.call("terminal.terminate", { sessionId: again.birth.runtimeSessionId });
    await ended(on, again.runId);

    const woken = await on.wake(win, spark.id);
    expect(woken.birth.resume, "never a conversation of its own beside it").toBe(
      spark.birth.sessionId,
    );
    expect(await runOf(win, spark.id)).toBe(woken.runId);
  }, 150_000);

  it("is one run: a Wake while that door's resume is under way waits for it", async () => {
    const { on, win, spark } = await heldSpark("stop");
    let begun = false;
    let open = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    on.beforeBirth = () => {
      begun = true;
      return gate;
    };
    const resumed = win.call("agent.resume", { runtimeRunId: spark.runId });
    await on.until("the resume's birth begun", () => (begun ? true : undefined));
    const woken = win.call("compose.sparks.open", { spark: spark.id });
    open();
    const [{ session }, opened] = (await Promise.all([resumed, woken])) as [
      { session: { runtimeRunId: string } },
      { spark: { session?: { runtimeRunId: string; live: boolean } } },
    ];
    expect(opened.spark.session).toMatchObject({ runtimeRunId: session.runtimeRunId, live: true });
    expect(on.births).toHaveLength(2);
    expect(on.births[1]?.resume).toBe(spark.birth.sessionId);
  }, 150_000);
});

describe("CP-5c — what ends with a spark's run", () => {
  it("the helper a crash of fieldd left running: gone before its conversation is continued, and gone when the held run is stopped", async () => {
    const { on, win, spark } = await heldSpark("crash");
    const orphan = spark.birth.helper;
    expect(orphan.alive(), "work in flight is let finish").toBe(true);
    let atBirth: boolean | undefined;
    on.beforeBirth = () => {
      atBirth = orphan.alive();
    };
    const woken = await on.wake(win, spark.id);
    expect(atBirth, "two processes on one conversation is what a resume must never make").toBe(
      false,
    );

    on.beforeBirth = undefined;
    await on.crashFieldd();
    await on.bootFieldd();
    const after = await on.window();
    await held(on, after, woken.runId);
    expect(woken.birth.helper.alive()).toBe(true);
    await after.call("terminal.terminate", { sessionId: woken.birth.runtimeSessionId });
    await on.until("its helper gone with it", () =>
      woken.birth.helper.alive() ? undefined : true,
    );
  }, 150_000);

  it("words that waited for a turn's end: the thread says they were not delivered", async () => {
    world = await HelperWorld.open();
    const win = await world.window();
    const spark = await world.hatch(win, "Vela");
    world.turns = "work";
    await delivered(world, win, spark.id, "one", "words-one");
    expect(await world.say(win, spark.id, "two", "words-two")).toBe("queued");
    await win.call("terminal.terminate", { sessionId: spark.birth.runtimeSessionId });
    await ended(world, spark.runId);
    await world.until("the thread's word on it", () =>
      world?.outcomes(spark.id, "two").at(-1) === "dropped" ? true : undefined,
    );
    expect(world.outcomes(spark.id, "one").at(-1)).toBe("delivered");
  }, 150_000);
});

describe("CP-5c — a helper that dies while its run lives", () => {
  it("puts its spark to sleep, and the next words wake it in the same conversation", async () => {
    world = await HelperWorld.open();
    const win = await world.window();
    const spark = await world.hatch(win, "Vela");
    await delivered(world, win, spark.id, "one", "words-one");
    await spark.birth.helper.stop("SIGKILL");
    await ended(world, spark.runId);
    await delivered(world, win, spark.id, "two", "words-two");
    expect(world.births).toHaveLength(2);
    expect(world.births[1]?.resume).toBe(spark.birth.sessionId);
    expect(world.births[1]?.typed).toEqual([expect.stringContaining("two")]);
  }, 150_000);

  it("leaves a person's own run as it stands: its pane may hold words of theirs", async () => {
    world = await HelperWorld.open();
    const win = await world.window();
    const run = await world.spawn(win);
    await run.birth.helper.stop("SIGKILL");
    // longer than the watch would take to be heard, and nothing ended
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    expect((await world.row(win, run.runId))?.continuation?.exited).toBeUndefined();
    expect(world.record(run.runId).exited).toBeUndefined();
    await win.call("terminal.terminate", { sessionId: run.birth.runtimeSessionId });
    await ended(world, run.runId);
  }, 150_000);
});

describe("CP-5c — a turn that failed", () => {
  it("leaves its spark able to hear the words that waited for its end, and the next ones", async () => {
    world = await HelperWorld.open();
    const win = await world.window();
    const spark = await world.hatch(win, "Vela");
    world.turns = "work";
    await delivered(world, win, spark.id, "one", "words-one");
    expect(await world.say(win, spark.id, "two", "words-two")).toBe("queued");
    world.turns = "fail";
    spark.birth.tell({ type: "turn:failed", error: "the model did not answer" });
    await delivered(world, win, spark.id, "two", "words-two");
    await world.until("the failure on its row", async () =>
      (await world?.row(win, spark.runId))?.monitor?.status === "blocked" ? true : undefined,
    );
    world.turns = "end";
    await delivered(world, win, spark.id, "three", "words-three");
    expect(spark.birth.typed).toHaveLength(3);
  }, 150_000);
});
