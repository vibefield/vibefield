// CP-5c (2026-12-22) — a spark is its brief and its tools: one whose agent cannot be given them is not born, and the
// person is told why where they asked. On the real floor, with a scripted agent whose adapter refuses a launch that
// carries the door (run-helper-world.ts), as Codex's does when the person's own config names a server `vibefield`, or
// when the installed one is too old. Until this slice such a birth was made once more with neither (item 124, which a
// person's own run keeps): a plain agent in the spark's folder, read as Ready.
import { existsSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { SCRIPTED_ROW } from "./agent-catalog-fixture";
import { HelperWorld } from "./run-helper-world";
import type { WsRpc } from "./ws-rpc";

let world: HelperWorld | undefined;
afterEach(async () => {
  await world?.end();
  world = undefined;
});

interface Refused {
  message?: string;
  data?: { kind?: string; retryable?: boolean; details?: Record<string, unknown> };
}

const sparksOf = async (win: WsRpc) =>
  (
    (await win.call("compose.sparks.list", {})) as {
      sparks: { id: string; name: string; folder: string; session?: { live?: boolean } }[];
    }
  ).sparks;

const HATCH = {
  name: "Vela",
  face: { seed: 7 },
  agent: SCRIPTED_ROW.id,
  profiles: ["native"],
  thinksUnder: "native",
};

describe("CP-5c — a spark whose agent cannot be given VibeField's tools", () => {
  it("is not hatched: Create says which server is in the way, leaves no spark and no folder, and takes the same name once it is gone", async () => {
    world = await HelperWorld.open();
    const win = await world.window();
    world.refusesDoor = "CONFLICTING_LAUNCH_FIELD";
    const refused = (await win.callErr("compose.sparks.hatch", HATCH)) as Refused;
    expect(refused.data).toMatchObject({
      kind: "PRECONDITION_FAILED",
      retryable: false,
      details: { reason: "spark-door-refused", refusal: "CONFLICTING_LAUNCH_FIELD" },
    });
    expect(refused.message).toBe(
      `${SCRIPTED_ROW.label} already has an MCP server named vibefield in its config, the name a spark's tools need. Rename or remove it, then try again.`,
    );
    expect(world.births, "never born without them").toHaveLength(0);
    expect(await sparksOf(win)).toEqual([]);

    world.refusesDoor = undefined;
    await world.hatch(win, "Vela");
    const [vela, ...rest] = await sparksOf(win);
    expect(rest).toEqual([]);
    expect(vela?.folder, "the refused one left none behind").toMatch(/vela$/);
    expect(existsSync(`${vela?.folder}-2`)).toBe(false);
  }, 90_000);

  it("is not woken without them: Wake says so and the spark sleeps on, then wakes in the same conversation", async () => {
    world = await HelperWorld.open();
    const win = await world.window();
    const spark = await world.hatch(win, "Vela");
    await win.call("terminal.terminate", { sessionId: spark.birth.runtimeSessionId });
    await world.until("asleep", () =>
      world?.record(spark.runId).exited === undefined ? undefined : true,
    );

    world.refusesDoor = "UNSUPPORTED_LAUNCH_FIELD";
    const refused = (await win.callErr("compose.sparks.open", { spark: spark.id })) as Refused;
    expect(refused.data).toMatchObject({
      kind: "PRECONDITION_FAILED",
      details: { reason: "spark-door-refused", refusal: "UNSUPPORTED_LAUNCH_FIELD" },
    });
    expect(refused.message).toBe(
      `${SCRIPTED_ROW.label} can't take VibeField's tools: it is too old, or its config has an error. Update it or fix the config, then try again.`,
    );
    expect(world.births, "and no new conversation beside it").toHaveLength(1);
    expect((await sparksOf(win))[0]?.session?.live).toBe(false);

    world.refusesDoor = undefined;
    const woken = await world.wake(win, spark.id);
    expect(woken.birth.resume).toBe(spark.birth.sessionId);
    expect(woken.birth.briefing.instructions).toContain("You are Vela");
  }, 90_000);

  it("a person's own run starts all the same, without the door (item 124)", async () => {
    world = await HelperWorld.open();
    const win = await world.window();
    world.refusesDoor = "CONFLICTING_LAUNCH_FIELD";
    const run = await world.spawn(win);
    expect(run.birth.server).toBeUndefined();
    expect((await world.row(win, run.runId))?.door).toBe("off");
  }, 90_000);
});

describe("CP-5c — a spark whose agent no longer holds its conversation", () => {
  it("wakes in a new one, as a session that cannot be resumed does; one the index cannot speak for is resumed", async () => {
    world = await HelperWorld.open({ index: true });
    const win = await world.window();
    await world.indexed(win);
    const spark = await world.hatch(win, "Vela");
    const { sessionId } = spark.birth;
    const sleep = async (run: { runId: string; birth: { runtimeSessionId: string } }) => {
      await win.call("terminal.terminate", { sessionId: run.birth.runtimeSessionId });
      await world?.until("asleep", () =>
        world?.record(run.runId).exited === undefined ? undefined : true,
      );
    };
    await sleep(spark);
    // the index holds the conversation and says nothing of the agent's own copy: resumed, as ever
    world.moved(sessionId, 60_000);
    const resumed = await world.wake(win, spark.id);
    expect(resumed.birth.resume).toBe(sessionId);
    await sleep(resumed);

    world.agentHolds(sessionId, false);
    const fresh = await world.wake(win, spark.id);
    expect(fresh.birth.resume, "never the conversation that is gone").toBeUndefined();
    expect(fresh.birth.sessionId).not.toBe(sessionId);
    expect(fresh.birth.briefing.instructions).toContain("You are Vela");
    expect((await sparksOf(win)).map((one) => one.name)).toEqual(["Vela"]);
  }, 120_000);
});
