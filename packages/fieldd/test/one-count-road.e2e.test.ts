// 2026-12-22 — ONE COUNT, end to end in the world of history-road-world.ts: a real fieldd over a real floor, and the REAL
// rosettad counting and pricing what a scripted agent wrote in the agent's own records. The row a window draws, the
// steps, models and members `agent.spend` answers, and History's own figures of the same sessions are one number:
//
// 1. for the pane's own work and a subagent's; 2. over a `/clear`; 3. over a fork, whose copied lines were counted once
// already; 4. in the new pane of a conversation opened again from History; 5. after a restart of fieldd and rosettad;
// 6. over a fork made after it, when rosettad has only the lines themselves to say who made them.
//
// No price is written here: every turn is the same turn, so N of them cost N times the first.
import { join } from "node:path";
import {
  AgentSpendResult,
  type IndexProjectResult,
  type IndexSessionResult,
  type MonitorAgentRow,
} from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import {
  endRoadWorlds,
  ROAD_RUNS,
  type RoadWorld,
  readyPid,
  roadWorld,
  untilListed,
  waitFor,
} from "./history-road-world";

afterEach(endRoadWorlds);

/** what the scripted agent's one turn uses: 128 tokens in, 32 out */
const TURN = 160;

/** The row the window's board carries of a run. */
async function rowOf(world: RoadWorld, runId: string): Promise<MonitorAgentRow | undefined> {
  const { subId, snapshot } = (await world.win.call("agent.subscribe", {
    projection: "model",
  })) as {
    subId: string;
    snapshot: { rows: { runtimeRunId: string; monitorRow?: MonitorAgentRow }[] };
  };
  await world.win.call("system.unsubscribe", { subId });
  return snapshot.rows.find((row) => row.runtimeRunId === runId)?.monitorRow;
}

const added = (parts: readonly { costMicroUsd?: number | null | undefined }[] = []): number =>
  parts.reduce((all, part) => all + (part.costMicroUsd ?? 0), 0);

/** Every reading of the pane, once its row counts `turns` turns: one number, in millionths of a dollar. */
async function agreed(world: RoadWorld, runId: string, turns: number): Promise<number> {
  let last: unknown;
  const row = await waitFor(
    `the row counting ${turns} turns`,
    async () => {
      const now = await rowOf(world, runId);
      last = { cost: now?.cost, tokens: now?.tokens };
      // `partial`: it stands at the last figure known, or the record has not read all of it yet
      const whole = now?.cost?.recorded === true && now.cost.coverage === "complete";
      return whole && now.tokens?.total === turns * TURN ? now : undefined;
    },
    90_000,
  ).catch((error: Error) => {
    throw new Error(`${error.message}; the row said ${JSON.stringify(last)}`);
  });
  const answer = AgentSpendResult.parse(
    await world.win.call("agent.spend", {
      runtimeRunId: runId,
      sinceMs: Date.now() - 3_600_000,
      stepMs: 60_000,
    }),
  );
  const [session] = answer.sessions;
  const micro = session?.total.costMicroUsd ?? Number.NaN;
  expect(micro).toBeGreaterThan(0);
  expect(row.cost?.usd).toBe(micro / 1e6);
  expect(session?.total.tokens).toBe(turns * TURN);
  expect(session?.window.costMicroUsd).toBe(micro);
  for (const parts of [session?.steps, session?.models, session?.members])
    expect(added(parts)).toBe(micro);
  return micro;
}

/** What History's project page says the work folder's sessions cost, added up. */
async function historys(world: RoadWorld, sessionId: string): Promise<number> {
  const { session } = (await world.win.call("index.session", { sessionId })) as IndexSessionResult;
  const { contribution } = (await world.win.call("index.project", {
    projectId: session.projectId,
  })) as IndexProjectResult;
  return added(contribution);
}

describe.skipIf(!ROAD_RUNS)("one count — the real rosettad", () => {
  it("a pane's row, agent.spend and History are one number: a subagent, a /clear, a fork, a resume from History, a restart", async () => {
    let world = await roadWorld();
    await readyPid(world.daemon);
    const { runId, native } = await world.agent.run({ cwd: join(world.work, "app") });
    const { sessionId } = await untilListed(world.win, native, 90_000);
    const one = await agreed(world, runId, 1);
    expect(await historys(world, sessionId)).toBe(one);

    world.agent.turn(runId, "And the next?", "Done.");
    world.agent.subagent(runId, "Look around.", "Nothing here.");
    expect(await agreed(world, runId, 3)).toBe(3 * one);
    // all of it in the last five minutes, twelve of which make the hour
    expect((await rowOf(world, runId))?.cost?.burnPerHour).toBeCloseTo((3 * one * 12) / 1e6, 9);

    // the conversation that ended still counts, and so does the fork: its own turn, not the lines it opened with
    world.agent.clear(runId);
    expect(await agreed(world, runId, 4)).toBe(4 * one);
    world.agent.fork(runId);
    expect(await agreed(world, runId, 5)).toBe(5 * one);
    expect(await historys(world, sessionId)).toBe(5 * one);

    // closed, and opened again from History by the conversation's own id: another pane, going on from the same figure
    const cleared = world.agent.nativeOf(runId);
    await world.agent.end(runId);
    const resumed = await world.agent.resumeSession(cleared);
    expect(await agreed(world, resumed.runId, 6)).toBe(6 * one);

    world = await world.restart();
    expect(await agreed(world, resumed.runId, 6)).toBe(6 * one);
    world.agent.fork(resumed.runId);
    expect(await agreed(world, resumed.runId, 7)).toBe(7 * one);
    expect(await historys(world, sessionId)).toBe(7 * one);
  }, 480_000);
});
