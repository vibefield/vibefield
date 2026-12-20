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
//    (`agentSessionExists`). rosetta keeps one look at an agent's folder for a minute, so a session begun since that
//    look is answered "not there" to a list: a list never says so of a session written in the last two minutes,
//    while it runs or once it has ended. With its file gone a resume by its id is refused `missing-session` before
//    anything starts, however new the session; the lists say the same only of a session quiet for longer than that;
//    the session is read as before; put back, the same ask starts it.
// 8. What the daemon cannot say is never said as gone: a kind whose sessions are rows of one database carries no
//    `agentSessionExists` at all, beside a kind whose sessions are files, each said to be held.
// 9. An agent's folder that is not there (2026-12-19): rosetta says "not there" of every session of a root that is
//    not there. Removed from a place that is there, the root is gone, and the lists say its sessions are; with the
//    folder above it gone too (what a drive that is not connected leaves), that says nothing of what the agent
//    cleared, so no list says it. Either way a resume of one is refused `missing-session` before anything starts:
//    the agent cannot continue it from that root now.
//
// No agent id literal: the scripted agent stands in for the catalog row that reads the kind this world writes.

import { existsSync, mkdirSync, readdirSync, renameSync, utimesSync } from "node:fs";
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
  type RoadWorld,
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

/** rosetta's one recorded session of the kind this world writes, quiet for longer than a list's two minutes: its
 * records are from when it was recorded, and its file's own time, which the copy made now, is set ten minutes back
 * before the kind is brought in. Answers its id, the agent's root, and its row once listed as held. */
async function quietRecorded(world: RoadWorld) {
  const layoutRoot = READ_ROWS.find((each) => each.kind === WRITTEN_KIND)?.layoutRoot as string;
  const agentRoot = join(world.home, layoutRoot.replace(/^~\//, ""));
  const projects = join(agentRoot, "projects");
  const recorded = readdirSync(projects).flatMap((folder) =>
    readdirSync(join(projects, folder))
      .filter((name) => name.endsWith(".jsonl"))
      .map((name) => join(projects, folder, name)),
  );
  expect(recorded).toHaveLength(1);
  const native = basename(recorded[0] as string, ".jsonl");
  const tenMinutesBack = new Date(Date.now() - 10 * 60_000);
  utimesSync(recorded[0] as string, tenMinutesBack, tenMinutesBack);
  await world.win.call("index.enroll", { kinds: [WRITTEN_KIND] });
  const row = await waitFor(
    "the recorded session listed as held",
    async () => {
      const [now] = await rowsOf(world.win, native);
      return now?.agentSessionExists === true ? now : undefined;
    },
    120_000,
  );
  return { native, agentRoot, row };
}

/** A resume of `native` by its id, refused `missing-session` by the exact ask before the birth (a fresh look), with
 * nothing started. Its folder is never on this computer, so it names one that is. */
async function refusedFreshly(world: RoadWorld, native: string): Promise<void> {
  const refused = await world.win.callErr("agent.resume", {
    provider: AGENT,
    nativeSessionId: native,
    cwd: world.work,
  });
  expect(refused.data?.kind).toBe("PRECONDITION_FAILED");
  expect(refused.data?.details).toMatchObject({ reason: "missing-session" });
}

/** One session's header as `index.session` answers it. */
async function headerOf(world: RoadWorld, sessionId: string): Promise<Record<string, unknown>> {
  return (
    (await world.win.call("index.session", { sessionId })) as { session: Record<string, unknown> }
  ).session;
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

  it("the agent's own copy: a session begun since the index last looked is never said to be gone; its file gone, a resume by its id is refused missing-session before anything starts, and the lists say so only of a session old enough to be sure of; put back, it resumes", async () => {
    const world = await roadWorld({ seedKinds: [WRITTEN_KIND] });
    await readyPid(world.daemon);
    /** the session's row once the list says `held` of the agent's own copy */
    const said = async (native: string, held: boolean, ms: number) =>
      await waitFor(
        `the session ${native} listed with agentSessionExists ${held}`,
        async () => {
          const [now] = await rowsOf(world.win, native);
          return now?.agentSessionExists === held ? now : undefined;
        },
        ms,
      );
    const refusedResume = async (native: string, cwd?: string) => {
      const refused = await world.win.callErr("agent.resume", {
        provider: AGENT,
        nativeSessionId: native,
        ...(cwd === undefined ? {} : { cwd }),
      });
      expect(refused.data?.kind).toBe("PRECONDITION_FAILED");
      expect(refused.data?.details).toMatchObject({
        reason: "missing-session",
        nativeSessionId: native,
      });
    };
    const aside = (file: string): string => {
      const to = join(world.root, "set-aside", basename(file));
      mkdirSync(join(world.root, "set-aside"), { recursive: true });
      renameSync(file, to);
      return to;
    };

    // A session the agent left a while ago: rosetta's one recorded session. Its records are from when it was recorded,
    // and its file's own time, which the copy made now, is set ten minutes back before the kind is brought in: no
    // time rosetta gives for it falls inside a list's two minutes.
    const layoutRoot = READ_ROWS.find((each) => each.kind === WRITTEN_KIND)?.layoutRoot as string;
    const projects = join(world.home, layoutRoot.replace(/^~\//, ""), "projects");
    const recorded = readdirSync(projects).flatMap((folder) =>
      readdirSync(join(projects, folder))
        .filter((name) => name.endsWith(".jsonl"))
        .map((name) => join(projects, folder, name)),
    );
    expect(recorded).toHaveLength(1);
    const oldFile = recorded[0] as string;
    const old = basename(oldFile, ".jsonl");
    const tenMinutesBack = new Date(Date.now() - 10 * 60_000);
    utimesSync(oldFile, tenMinutesBack, tenMinutesBack);
    await world.win.call("index.enroll", { kinds: [WRITTEN_KIND] });
    const oldRow = await said(old, true, 120_000);

    // A session begun now. The index's kept look at the agent's folder (the one the list above was answered from) is
    // from before it began and names no file of it, so rosetta answers a list "not there" for up to a minute. A list
    // never says so of a session this new.
    const { runId, native } = await world.agent.run({ cwd: join(world.work, "app") });
    world.agent.turn(runId, "What is in this folder?", "Two files and a note.");
    const row = await untilListed(world.win, native, 90_000);
    for (const until = Date.now() + 3_000; Date.now() < until; ) {
      const [now] = await rowsOf(world.win, native);
      expect(now?.agentSessionExists, "a session begun since the index last looked").not.toBe(
        false,
      );
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    await world.agent.end(runId);
    // …nor of one run and ended just now, by a list asked straight after
    const [ended] = await rowsOf(world.win, native);
    expect(ended?.agentSessionExists, "a session run and ended just now").not.toBe(false);
    const turns = await waitFor(
      "the run's two turns read",
      async () => {
        const read = await turnsOf(world.win, row.sessionId);
        return read >= 2 ? read : undefined;
      },
      30_000,
    );

    // The agent clears the new session: its own file leaves the agent's folder. The ask before a resume is exact
    // however new the session is: refused, and nothing started (the scripted agent writes a session's file at birth).
    const file = world.agent.fileOf(runId);
    const fileAside = aside(file);
    await refusedResume(native);
    expect(existsSync(file)).toBe(false);
    // …while the lists still say nothing of a session this new, and History reads it whole
    const [listedNow] = await rowsOf(world.win, native);
    expect(listedNow?.sessionId).toBe(row.sessionId);
    const lastWritten = Math.max(listedNow?.updatedAt ?? 0, listedNow?.activity?.lastAt ?? 0);
    expect(Date.now() - lastWritten, "the session still inside a list's two minutes").toBeLessThan(
      100_000,
    );
    expect(listedNow !== undefined && "agentSessionExists" in listedNow).toBe(false);
    const header = async (sessionId: string) =>
      (
        (await world.win.call("index.session", { sessionId })) as {
          session: { agentSessionExists?: boolean };
        }
      ).session;
    expect("agentSessionExists" in (await header(row.sessionId))).toBe(false);
    expect(await turnsOf(world.win, row.sessionId)).toBe(turns);
    // the file back where the agent keeps it: the same ask starts the agent, in the session's own file, and the
    // resume's fresh look is the lists' look from then on
    renameSync(fileAside, file);
    const again = await world.agent.resumeSession(native);
    expect(again.native).toBe(native);
    expect(again.runId).not.toBe(runId);
    await said(native, true, 10_000);

    // The old session's file gone too. Its folder was never on this Mac, so the resume names one; it is refused the
    // same. This session is old enough to be sure of, so the lists say it at once, off the resume's fresh look.
    aside(oldFile);
    await refusedResume(old, world.work);
    const gone = await said(old, false, 10_000);
    expect(gone.sessionId).toBe(oldRow.sessionId);
    expect((await header(oldRow.sessionId)).agentSessionExists).toBe(false);
    expect(await turnsOf(world.win, oldRow.sessionId)).toBeGreaterThan(0);
  }, 300_000);

  it("an agent's folder removed from a home that is there: a resume of its session is refused before anything starts, and the lists say the session is gone", async () => {
    const world = await roadWorld({ seedKinds: [WRITTEN_KIND] });
    await readyPid(world.daemon);
    const { native, agentRoot, row } = await quietRecorded(world);
    // the agent's whole folder deleted (renamed out of the home, which stays)
    renameSync(agentRoot, join(world.root, "agent-root-deleted"));
    await refusedFreshly(world, native);
    // that look was fresh and says "not there"; the root is gone from a place that is there, so the lists say so
    const gone = await waitFor(
      "the session listed as gone",
      async () => {
        const [now] = await rowsOf(world.win, native);
        return now?.agentSessionExists === false ? now : undefined;
      },
      10_000,
    );
    expect(gone.sessionId).toBe(row.sessionId);
    expect((await headerOf(world, row.sessionId)).agentSessionExists).toBe(false);
    expect(await turnsOf(world.win, row.sessionId)).toBeGreaterThan(0);
  }, 300_000);

  it("an agent's folder whose parent folder is gone too, as a drive that is not connected leaves it: no list says its session is gone, and a resume of it is still refused before anything starts", async () => {
    const world = await roadWorld({ seedKinds: [WRITTEN_KIND] });
    await readyPid(world.daemon);
    const { native, row } = await quietRecorded(world);
    // the folder above the agent's (the home the daemon scans) taken away with it
    const away = join(world.root, "home-away");
    renameSync(world.home, away);
    try {
      await refusedFreshly(world, native);
      // that look says "not there" of the session, and the lists read it: none says it is gone
      for (const until = Date.now() + 3_000; Date.now() < until; ) {
        const [now] = await rowsOf(world.win, native);
        expect(now?.sessionId).toBe(row.sessionId);
        expect(
          now !== undefined && "agentSessionExists" in now,
          "a session of a root whose drive may be away",
        ).toBe(false);
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      expect("agentSessionExists" in (await headerOf(world, row.sessionId))).toBe(false);
      // History still reads it whole
      expect(await turnsOf(world.win, row.sessionId)).toBeGreaterThan(0);
    } finally {
      if (existsSync(away) && !existsSync(world.home)) renameSync(away, world.home);
    }
  }, 300_000);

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
