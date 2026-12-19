// HR-V2, HR-V3 and HR-P3 (prf-5, 2026-11-28; S23.5 and, through the real daemon, S1 to S5 and S13 to S17) — HISTORY'S
// ROAD, TAKING IN, end to end: a real fieldd over a real floor and the REAL rosettad, a scripted agent in the place of
// one catalog row (history-road-world.ts). Each row starts from a fresh stage of its own.
//
// 1. Nothing brought in: a session run here is in History and readable by its turns, and a session from outside in
//    the same folder is not (defect 2 of the design: today's road asks first and reads nothing until asked). This row
//    is RED on a tree of main with the released daemon, the control of this proof.
// 2. Each of the nine agents rosetta reads: nothing of it is listed until it is brought in (`index.enroll`), then its
//    own sessions are; a session run here keeps its one row and its id.
// 3. A `/clear` and a fork inside a run are each in History with nothing brought in.
// 4. An Agent Profile's sign-in root is listed whole with nothing brought in, and a session of it under the sparks'
//    homes is the sparks' bulk, never the profile's.
// 5. A run added while the daemon runs is listed with no restart of the daemon (its pid read from fieldd's own health).
// 6. HR-P3: a `/clear` made while fieldd was down is marked at the next attach and listed. The trip held is fieldd's
//    attach record through puppeteer's real runtime to the SCRIPTED provider's record and back; the builtin Claude
//    provider and its adapter's spool are not in this trip (puppeteer's own tests hold that half).
// 7. The agent's own copy (2026-12-19, rosettad 0.1.16's `/api/session-sources`): a session the agent holds says so
//    (`agentSessionExists`); with its file gone a resume by its id is refused `missing-session` before anything
//    starts, the lists then say the same and the session is read as before; put back, the same ask starts the agent.
// 8. What the daemon cannot say is never said as gone: a kind whose sessions are rows of one database carries no
//    `agentSessionExists` at all, beside a kind whose sessions are files, each said to be held.
//
// No agent id literal: the scripted agent stands in for the catalog row that reads the kind this world writes.

import { existsSync, mkdirSync, readdirSync, renameSync } from "node:fs";
import { basename, join } from "node:path";
import {
  type AgentsProfileSetsSetResult,
  type IndexBulk,
  type IndexBulksResult,
  LAYOUT,
} from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import {
  AGENT,
  daemonPid,
  endRoadWorlds,
  listed,
  READ_ROWS,
  ROAD_RUNS,
  readyPid,
  roadWorld,
  rowsOf,
  turnsOf,
  untilListed,
  WRITTEN_KIND,
  waitFor,
} from "./history-road-world";

afterEach(endRoadWorlds);

/** A kind whose sessions are rows of one database of the agent's own, never a file each: rosetta's adapter cannot
 * tell from the folder whether the agent still holds one, so the daemon says nothing of it. */
const DATABASE_KIND = "hermes";

/** The bulks once every one named is measured, and the one asked for. */
async function bulkOnce(
  win: { call(method: string, params: unknown): Promise<unknown> },
  id: string,
  ok: (bulk: IndexBulk) => boolean,
  ms = 60_000,
): Promise<IndexBulk> {
  return await waitFor(
    `the bulk ${id} as asked`,
    async () => {
      const { bulks } = (await win.call("index.bulks", {})) as IndexBulksResult;
      const bulk = bulks.find((each) => each.id === id);
      return bulk !== undefined && ok(bulk) ? bulk : undefined;
    },
    ms,
  );
}

describe.skipIf(!ROAD_RUNS)("History's road, taking in — the real rosettad (prf-5)", () => {
  it("nothing brought in: a session run here is in History and readable by its turns; one from outside in the same folder is not", async () => {
    const world = await roadWorld();
    const pid = await readyPid(world.daemon);
    const cwd = join(world.work, "app");
    const { runId, native } = await world.agent.run({ cwd });
    world.agent.turn(runId, "What is in this folder?", "Two files and a note.");
    const outside = world.agent.outside(cwd, "A question asked in a terminal of its own.");
    const row = await untilListed(world.win, native, 90_000);
    expect(row.provider).toBe(AGENT);
    expect(row.cwd).toBe(cwd);
    // both turns of the run's session are read, through the ticket a window is minted
    await waitFor(
      "the run's two turns read",
      async () => ((await turnsOf(world.win, row.sessionId)) >= 2 ? true : undefined),
      30_000,
    );
    // nothing was asked: no kind is brought in, and the session from outside is not in History
    const status = (await world.win.call("index.status", {})) as {
      enrollment?: { enabledKinds?: string[] };
    };
    expect(status.enrollment?.enabledKinds ?? []).toEqual([]);
    expect(await rowsOf(world.win, outside)).toEqual([]);
    // the daemon was not restarted to take the run in
    expect(daemonPid(world.daemon)).toBe(pid);
    // History keeps the run's session in what ran here, and keeps nothing from outside: no outside bulk is kept
    const kind = READ_ROWS.find((each) => each.agent === AGENT)?.kind as string;
    await bulkOnce(
      world.win,
      `ran:${kind}`,
      (bulk) => bulk.state === "kept" && bulk.sessions === 1,
    );
    const { bulks } = (await world.win.call("index.bulks", {})) as IndexBulksResult;
    expect(bulks.filter((bulk) => bulk.kind === "outside" && bulk.state !== "waiting")).toEqual([]);
    expect(await rowsOf(world.win, outside)).toEqual([]);
  }, 240_000);

  it("each of the nine agents: nothing of it is listed until it is brought in, then its own sessions are; a session run here keeps its one row", async () => {
    expect(READ_ROWS).toHaveLength(9);
    const world = await roadWorld({ seedKinds: READ_ROWS.map((row) => row.kind) });
    await readyPid(world.daemon);
    const { native } = await world.agent.run({ cwd: join(world.work, "app") });
    const here = await untilListed(world.win, native, 90_000);
    const others = (rows: Awaited<ReturnType<typeof listed>>, agent: string) =>
      rows.filter((row) => row.provider === agent && row.nativeSessionId !== native);
    const brought: string[] = [];
    for (const row of READ_ROWS) {
      const now = await listed(world.win);
      // no agent not brought in yet has a session listed, this one included
      for (const later of READ_ROWS.filter((each) => !brought.includes(each.kind)))
        expect(others(now, later.agent), `${later.agent} before it is brought in`).toEqual([]);
      await world.win.call("index.enroll", { kinds: [row.kind] });
      brought.push(row.kind);
      const own = await waitFor(
        `${row.agent}'s own sessions listed once brought in`,
        async () => {
          const rows = others(await listed(world.win), row.agent);
          return rows.length > 0 ? rows : undefined;
        },
        120_000,
      );
      for (const each of own) expect(each.provider).toBe(row.agent);
      // the session run here is listed once, under the id it had
      const ran = await rowsOf(world.win, native);
      expect(
        ran.map((each) => each.sessionId),
        `after ${row.agent}`,
      ).toEqual([here.sessionId]);
    }
    const status = (await world.win.call("index.status", {})) as {
      enrollment?: { enabledKinds?: string[] };
    };
    expect([...(status.enrollment?.enabledKinds ?? [])].sort()).toEqual([...brought].sort());
  }, 900_000);

  it("a /clear and a fork inside a run are each in History with nothing brought in", async () => {
    const world = await roadWorld();
    await readyPid(world.daemon);
    const { runId, native } = await world.agent.run({ cwd: join(world.work, "app") });
    await untilListed(world.win, native, 90_000);
    const cleared = world.agent.clear(runId);
    await untilListed(world.win, cleared, 60_000);
    const forked = world.agent.fork(runId);
    await untilListed(world.win, forked, 60_000);
    // the run moved with its clear, and kept its session at the fork
    expect(world.agent.nativeOf(runId)).toBe(cleared);
    // each is a mark of the run, as the runtime said it
    const marks = world.daemon.marks.live();
    const learned = (session: string) => marks.find((mark) => mark.session === session)?.learned;
    expect(learned(native)).toBeDefined();
    // the runtime says the move twice, at the start it heard and at the continuation it then holds: the first stands
    expect(["started", "change"]).toContain(learned(cleared));
    expect(learned(forked)).toBe("fork");
    // the first session is still listed, once
    expect(await rowsOf(world.win, native)).toHaveLength(1);
    const status = (await world.win.call("index.status", {})) as {
      enrollment?: { enabledKinds?: string[] };
    };
    expect(status.enrollment?.enabledKinds ?? []).toEqual([]);
  }, 240_000);

  it("an Agent Profile's sign-in root is listed whole with nothing brought in; its session under the sparks' homes is the sparks' bulk, never the profile's", async () => {
    const world = await roadWorld({ profile: true });
    await readyPid(world.daemon);
    const made = (await world.win.call("agents.profileSets.create", {
      label: "Work",
    })) as AgentsProfileSetsSetResult;
    const set = made.set.id;
    await world.win.call("agents.profiles.create", { set, provider: AGENT });
    const folder = join(world.dataDir, ...LAYOUT.AGENT_PROFILE_SETS_DIR, set);
    const signIn = join(folder, readdirSync(folder)[0] as string);
    const app = join(world.work, "app");
    // a run under the profile, a session in its root no run reported, and a run in a spark's folder under it
    const { native: worked } = await world.agent.run({ cwd: app, profileSet: set });
    const before = world.agent.outside(
      app,
      "Asked in this sign-in before VibeField knew it.",
      signIn,
    );
    const { native: sparked } = await world.agent.run({
      cwd: join(world.sparksHome, "sp-0a1b2c3d4e5f6a7b"),
      profileSet: set,
    });
    for (const native of [worked, before, sparked]) await untilListed(world.win, native, 90_000);
    const profile = await bulkOnce(world.win, `profile:${set}`, (bulk) => bulk.sessions === 2);
    expect(profile.kind).toBe("profile");
    const sparks = await bulkOnce(world.win, "sparks", (bulk) => bulk.sessions === 1);
    expect(sparks.kind).toBe("sparks");
    const status = (await world.win.call("index.status", {})) as {
      enrollment?: { enabledKinds?: string[] };
    };
    expect(status.enrollment?.enabledKinds ?? []).toEqual([]);
  }, 240_000);

  it("a run added while the daemon runs is listed with no restart of it: the same pid, as fieldd's own health says it", async () => {
    const world = await roadWorld();
    const pid = await readyPid(world.daemon);
    const first = await world.agent.run({ cwd: join(world.work, "app") });
    await untilListed(world.win, first.native, 90_000);
    expect(daemonPid(world.daemon)).toBe(pid);
    const second = await world.agent.run({ cwd: join(world.work, "other") });
    world.agent.turn(second.runId, "And here?", "One file.");
    await untilListed(world.win, second.native, 60_000);
    expect(daemonPid(world.daemon)).toBe(pid);
    expect(world.daemon.health().rosettad.phase).toBe("ready");
  }, 240_000);

  it("HR-P3: a /clear made while fieldd was down is marked at the next attach and listed; the attach record made the trip", async () => {
    const world = await roadWorld();
    await readyPid(world.daemon);
    const { runId, native } = await world.agent.run({ cwd: join(world.work, "app") });
    await untilListed(world.win, native, 90_000);
    await world.stop();
    // fieldd is down; the agent clears, and only its own spool says so
    const cleared = world.agent.clearAway(runId);
    const second = await world.restart();
    await readyPid(second.daemon);
    await untilListed(second.win, cleared, 90_000);
    // the attach was handed the record the first boot kept, and it named the agent's spool
    const attach = second.attaches.at(-1);
    expect(attach?.sessionId).toBe(native);
    expect(typeof (attach?.record as { state?: unknown } | undefined)?.state).toBe("string");
    const mark = second.daemon.marks.live().find((each) => each.session === cleared);
    expect(mark?.learned).toBe("started");
    expect(mark?.run).toBe(runId);
    // the session the run was in before is still listed, once
    expect(await rowsOf(second.win, native)).toHaveLength(1);
  }, 300_000);

  it("the agent's own copy: a session it holds says so; its file gone, a resume by its id is refused missing-session before anything starts, the lists say the same and it is read as before; put back, it resumes", async () => {
    const world = await roadWorld();
    await readyPid(world.daemon);
    const { runId, native } = await world.agent.run({ cwd: join(world.work, "app") });
    world.agent.turn(runId, "What is in this folder?", "Two files and a note.");
    const row = await untilListed(world.win, native, 90_000);
    /** the session's row once the list says `held` of the agent's own copy */
    const said = async (held: boolean, ms: number) =>
      await waitFor(
        `the session listed with agentSessionExists ${held}`,
        async () => {
          const [now] = await rowsOf(world.win, native);
          return now?.agentSessionExists === held ? now : undefined;
        },
        ms,
      );
    await said(true, 30_000);
    await world.agent.end(runId);
    const turns = await waitFor(
      "the run's two turns read",
      async () => {
        const read = await turnsOf(world.win, row.sessionId);
        return read >= 2 ? read : undefined;
      },
      30_000,
    );

    // the agent clears the session: its own file leaves the agent's folder (set aside under the stage, outside it)
    const file = world.agent.fileOf(runId);
    const aside = join(world.root, "set-aside", basename(file));
    mkdirSync(join(world.root, "set-aside"), { recursive: true });
    renameSync(file, aside);
    const refused = await world.win.callErr("agent.resume", {
      provider: AGENT,
      nativeSessionId: native,
    });
    expect(refused.data?.kind).toBe("PRECONDITION_FAILED");
    expect(refused.data?.details).toMatchObject({
      reason: "missing-session",
      nativeSessionId: native,
    });
    // nothing was started: the scripted agent writes a session's file at its birth, and there is none
    expect(existsSync(file)).toBe(false);
    // the resume's look was a fresh one, so the lists say it at once (a list's own look may be a minute old)
    const gone = await said(false, 10_000);
    expect(gone.sessionId).toBe(row.sessionId);
    const one = (await world.win.call("index.session", { sessionId: row.sessionId })) as {
      session: { agentSessionExists?: boolean };
    };
    expect(one.session.agentSessionExists).toBe(false);
    // History keeps the session and reads it whole
    expect(await turnsOf(world.win, row.sessionId)).toBe(turns);

    // the file back where the agent keeps it: the same ask starts the agent, in the session's own file
    renameSync(aside, file);
    const again = await world.agent.resumeSession(native);
    expect(again.native).toBe(native);
    expect(again.runId).not.toBe(runId);
    await said(true, 10_000);
  }, 240_000);

  it("what the daemon cannot say is never said as gone: a kind whose sessions are rows of one database carries no agentSessionExists, beside a kind of files whose every session is said to be held", async () => {
    const kinds = [WRITTEN_KIND, DATABASE_KIND];
    const world = await roadWorld({ seedKinds: kinds });
    await readyPid(world.daemon);
    await world.win.call("index.enroll", { kinds });
    const own = async (kind: string) => {
      const agent = READ_ROWS.find((each) => each.kind === kind)?.agent;
      return (await listed(world.win)).filter((row) => row.provider === agent);
    };
    // the kind of files: each session is a file under its own name, and the daemon says the agent holds it
    await waitFor(
      "every session of the kind of files said to be held",
      async () => {
        const rows = await own(WRITTEN_KIND);
        return rows.length > 0 && rows.every((row) => row.agentSessionExists === true)
          ? rows
          : undefined;
      },
      120_000,
    );
    // the kind of one database: listed, and nothing said of the agent's own copy, by the key's absence
    const rows = await waitFor(
      "the sessions of the kind of one database listed",
      async () => {
        const listedNow = await own(DATABASE_KIND);
        return listedNow.length > 0 ? listedNow : undefined;
      },
      120_000,
    );
    for (const each of rows) expect("agentSessionExists" in each, each.sessionId).toBe(false);
    // asked again, the same: no session at all is said to be gone, and that kind's still say nothing
    const all = await listed(world.win);
    expect(all.filter((each) => each.agentSessionExists === false)).toEqual([]);
    for (const each of await own(DATABASE_KIND))
      expect("agentSessionExists" in each, each.sessionId).toBe(false);
  }, 300_000);
});
