// 2026-12-22 — ONE COUNT, end to end in the world of history-road-world.ts: a real fieldd over a real floor, and the REAL
// rosettad counting and pricing what a scripted agent wrote in the agent's own records. The row a window draws, the
// steps, models and members `agent.spend` answers, and History's own figures of the same sessions are one number:
//
// 1. for the pane's own work and a subagent's; 2. over a `/clear`; 3. over a fork, whose copied lines were counted once
// already; 4. in the new pane of a conversation opened again from History; 5. after a restart of fieldd and rosettad;
// 6. over a fork made after it, when rosettad has only the lines themselves to say who made them.
//
// Beside it, the time: when `agent.spend` says the pane was open, laid end to end, is the clock of its header, in every
// one of those states.
//
// No price is written here: every turn is the same turn, so N of them cost N times the first.
import { join } from "node:path";
import {
  type AgentModelDeskRow,
  AgentSpendResult,
  type IndexProjectResult,
  type IndexSessionResult,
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
async function rowOf(world: RoadWorld, runId: string): Promise<AgentModelDeskRow | undefined> {
  const { subId, snapshot } = (await world.win.call("agent.subscribe", {
    projection: "model",
  })) as {
    subId: string;
    snapshot: { rows: AgentModelDeskRow[] };
  };
  await world.win.call("system.unsubscribe", { subId });
  return snapshot.rows.find((row) => row.runtimeRunId === runId);
}

const added = (parts: readonly { costMicroUsd?: number | null | undefined }[] = []): number =>
  parts.reduce((all, part) => all + (part.costMicroUsd ?? 0), 0);

/** The pane's whole life, as the header's card asks for it. */
const spentBy = async (world: RoadWorld, runtimeRunId: string): Promise<AgentSpendResult> =>
  AgentSpendResult.parse(
    await world.win.call("agent.spend", { runtimeRunId, sinceMs: 0, stepMs: 1_000 }),
  );

/** When the pane was open is its header's clock, one stretch for each time it was opened and open for all of it. A first
 * record made just before the pane's birth is time that clock counts too, once the record has said how long the session
 * had worked by then: a stretch of its own, and on a busy machine longer than that. */
async function clocked(world: RoadWorld, runId: string, runs: number): Promise<void> {
  let last: unknown;
  await waitFor(
    "when the pane was open, laid end to end, being its header's clock",
    async () => {
      const { untilMs, sessions } = await spentBy(world, runId);
      const row = await rowOf(world, runId);
      const open = sessions[0]?.open ?? [];
      last = { open, untilMs, createdAt: row?.createdAt, ran: row?.local?.ran };
      expect(open.filter(({ fromMs }) => fromMs !== sessions[0]?.firstMs)).toHaveLength(runs);
      for (const { fromMs, toMs, openMs } of open)
        if (fromMs === sessions[0]?.firstMs) expect(openMs).toBeLessThanOrEqual(toMs - fromMs);
        else expect(openMs).toBe(toMs - fromMs);
      const clock =
        (row?.local?.ran?.beforeMs ?? Number.NaN) + untilMs - Date.parse(row?.createdAt ?? "");
      return open.reduce((all, { openMs }) => all + openMs, 0) === clock ? true : undefined;
    },
    10_000,
  ).catch((error: Error) => {
    throw new Error(`${error.message}; last read ${JSON.stringify(last)}`);
  });
}

/** Every reading of the pane, once its row counts `turns` turns: one number, in millionths of a dollar. `runs` is how
 * many times it was opened. */
async function agreed(world: RoadWorld, runId: string, turns: number, runs = 1): Promise<number> {
  let last: unknown;
  const row = await waitFor(
    `the row counting ${turns} turns`,
    async () => {
      const now = await rowOf(world, runId);
      const { cost, tokens } = now?.monitorRow ?? {};
      last = { cost, tokens };
      // `partial`: it stands at the last figure known, or the record has not read all of it yet
      const whole = cost?.recorded === true && cost.coverage === "complete";
      return whole && tokens?.total === turns * TURN ? now : undefined;
    },
    90_000,
  ).catch((error: Error) => {
    throw new Error(`${error.message}; the row said ${JSON.stringify(last)}`);
  });
  const answer = await spentBy(world, runId);
  const [session] = answer.sessions;
  const micro = session?.total.costMicroUsd ?? Number.NaN;
  expect(micro).toBeGreaterThan(0);
  expect(row.monitorRow?.cost?.usd).toBe(micro / 1e6);
  expect(session?.total.tokens).toBe(turns * TURN);
  expect(session?.window.costMicroUsd).toBe(micro);
  for (const parts of [session?.steps, session?.models, session?.members])
    expect(added(parts)).toBe(micro);
  // its whole life was asked for: from the pane's birth, or from a first record made just before it
  const open = session?.open ?? [];
  const first = Math.min(open[0]?.fromMs ?? Number.NaN, session?.firstMs ?? Number.NaN);
  expect(answer).toMatchObject({ sinceMs: first, stepMs: 1_000 });
  await clocked(world, runId, runs);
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
    expect((await rowOf(world, runId))?.monitorRow?.cost?.burnPerHour).toBeCloseTo(
      (3 * one * 12) / 1e6,
      9,
    );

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
    expect(await agreed(world, resumed.runId, 6, 2)).toBe(6 * one);

    world = await world.restart();
    expect(await agreed(world, resumed.runId, 6, 2)).toBe(6 * one);
    world.agent.fork(resumed.runId);
    expect(await agreed(world, resumed.runId, 7, 2)).toBe(7 * one);
    expect(await historys(world, sessionId)).toBe(7 * one);
  }, 480_000);
});
