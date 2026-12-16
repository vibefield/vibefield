// HR-V4 (prf-6, 2026-11-28; S15.4, S15.7, S16 items 2, 3, 5, 6, 8 and 9, through the real daemon S3 and S4) — HISTORY'S
// ROAD, CLEARING, end to end, in the world of history-road-world.ts: a real fieldd over a real floor, the REAL rosettad,
// the scripted agent in the place of one catalog row. Each row starts from a fresh stage of its own.
//
// 1. Clearing an agent's outside bulk removes those sessions alone, and the store's folder: what ran here stays.
// 2. Clearing what ran here tombstones it: with the agent's outside sessions brought in they do not come back through
//    them; a new run of the same session brings it back whole.
// 3. Clear all of History leaves the Sparks bulk; the Sparks clear removes it and says when, on the spark's record
//    (`historyClearedAt`) and in the index status every caller reads (`clearedAt`, the phone's too).
// 4. An Agent Profile deleted with its history removes its bulk, and its sparks' sessions stay listed.
// 4b. An Agent Profile deleted with its history kept, by default (no `history`, as an older window asks) or asked
//    `keep`, keeps every session of it listed and its bulk counted, marked deleted (S16 items 1 and 5).
// 5. A restart of the daemon: the index says it is not ready, then ready on a new pid, and an open thread's session
//    is read again whole (HR-D5's road at the daemon).
// The four the settlement added:
// 6. Clearing an outside bulk while the sparks' store holds a session under the homes that no run marked leaves that
//    session listed (I7).
// 7. (4's second half) a profile deleted with its history leaves its sparks' sessions listed.
// 8. A marked session rosetta had not listed when its bulk was cleared stays out once its file appears.
// 9. A clear while the bulk's store is still reading is refused `reading`, retryable, and removes nothing.
//
// No agent id literal: the scripted agent stands in for the catalog row that reads the kind this world writes.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  type AgentsProfileSetsSetResult,
  type ComposeSparksHistoryResult,
  type ComposeSparksListResult,
  type IndexBulk,
  type IndexBulksClearResult,
  type IndexBulksResult,
  LAYOUT,
  SPARK_KEPT_FILE,
  SparkId,
} from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import { profileHomes } from "../src/store-homes";
import { SparkKeptStore } from "../src/tool-plane/spark-kept";
import { SparkStore } from "../src/tool-plane/sparks";
import {
  AGENT,
  daemonPid,
  endRoadWorlds,
  ROAD_RUNS,
  readyPid,
  roadWorld,
  rowsOf,
  shellOf,
  turnsOf,
  untilListed,
  WRITTEN_KIND,
  waitFor,
} from "./history-road-world";
import type { WsRpc } from "./ws-rpc";

afterEach(endRoadWorlds);

const KIND = WRITTEN_KIND;
const RAN = `ran:${KIND}`;
const OUT = `out:${KIND}`;
const SPARK = "sp-0a1b2c3d4e5f6a7b";
/** the one session the written kind's recorded fixture holds (rosetta's groundtruth, basic-chat) */
const FIXTURE_NATIVE = "665e3e71-7c12-4810-925a-e8b92cb6f29d";

/** The bulk once it is as asked. */
async function bulkOnce(
  win: WsRpc,
  id: string,
  ok: (bulk: IndexBulk | undefined) => boolean,
  ms = 60_000,
): Promise<IndexBulk | undefined> {
  const found = await waitFor(
    `the bulk ${id} as asked`,
    async () => {
      const { bulks } = (await win.call("index.bulks", {})) as IndexBulksResult;
      const bulk = bulks.find((each) => each.id === id);
      return ok(bulk) ? { bulk } : undefined;
    },
    ms,
  );
  return found.bulk;
}

const kept = (sessions: number) => (bulk: IndexBulk | undefined) =>
  bulk?.state === "kept" && bulk.sessions === sessions;

/** Waits until History no longer lists `native`. */
async function untilGone(win: WsRpc, native: string, ms = 60_000): Promise<void> {
  await waitFor(
    `History no longer listing ${native}`,
    async () => ((await rowsOf(win, native)).length === 0 ? true : undefined),
    ms,
  );
}

/** A clear asked through a window, refused or answered. */
async function refusal(
  win: WsRpc,
  method: string,
  params: unknown,
): Promise<{ kind?: string; retryable?: boolean; details?: Record<string, unknown> }> {
  const refused = await win.callErr(method, params);
  return (refused.data ?? {}) as {
    kind?: string;
    retryable?: boolean;
    details?: Record<string, unknown>;
  };
}

const storeFolder = (dataDir: string, name: string) =>
  join(dataDir, ...LAYOUT.INDEX_DB.slice(0, -1), `${LAYOUT.INDEX_DB.at(-1)}.stores`, name);

describe.skipIf(!ROAD_RUNS)("History's road, clearing — the real rosettad (prf-6)", () => {
  it("clearing an agent's outside bulk removes those sessions alone, and the store's folder; what ran here stays", async () => {
    const world = await roadWorld({ seedKinds: [KIND] });
    await readyPid(world.daemon);
    const { runId, native } = await world.agent.run({ cwd: join(world.work, "app") });
    await untilListed(world.win, native, 90_000);
    await world.win.call("index.enroll", { kinds: [KIND] });
    await untilListed(world.win, FIXTURE_NATIVE, 90_000);
    await bulkOnce(world.win, OUT, kept(1));
    expect(existsSync(storeFolder(world.dataDir, `out-${KIND}`))).toBe(true);
    await world.agent.end(runId);
    const answer = (await world.win.call("index.bulks.clear", {
      bulk: OUT,
    })) as IndexBulksClearResult;
    expect(answer.cleared.sessions).toBe(1);
    await untilGone(world.win, FIXTURE_NATIVE);
    await waitFor(
      "the outside store's folder gone",
      async () => (existsSync(storeFolder(world.dataDir, `out-${KIND}`)) ? undefined : true),
      30_000,
    );
    expect((await world.daemon.index.stores()).stores.map((row) => row.name)).not.toContain(
      `out-${KIND}`,
    );
    // what ran here stays, and the agent's outside sessions wait to be brought in again
    expect(await rowsOf(world.win, native)).toHaveLength(1);
    await bulkOnce(world.win, RAN, kept(1));
    await bulkOnce(world.win, OUT, (bulk) => bulk?.state === "waiting");
  }, 300_000);

  it("clearing what ran here tombstones it: brought in, its outside sessions do not bring it back; a new run of it brings it back whole", async () => {
    const world = await roadWorld({ seedKinds: [KIND] });
    await readyPid(world.daemon);
    const app = join(world.work, "app");
    const { runId, native } = await world.agent.run({ cwd: app });
    world.agent.turn(runId, "Read the notes.", "Read them.");
    const row = await untilListed(world.win, native, 90_000);
    await world.win.call("index.enroll", { kinds: [KIND] });
    await untilListed(world.win, FIXTURE_NATIVE, 90_000);
    await world.agent.end(runId);
    await bulkOnce(world.win, RAN, kept(1));
    const answer = (await world.win.call("index.bulks.clear", {
      bulk: RAN,
    })) as IndexBulksClearResult;
    expect(answer.cleared.sessions).toBe(1);
    await untilGone(world.win, native);
    // the session's own file gains a line, and a session from outside is written beside it: the outside store reads
    // the new one, and still not the cleared one
    world.agent.turn(runId, "One more, after the clear.", "Noted.");
    const witness = world.agent.outside(app, "Asked outside, after the clear.");
    await untilListed(world.win, witness, 60_000);
    expect(await rowsOf(world.win, native)).toEqual([]);
    // a new run of the same session: listed again, every turn of it
    const again = await world.agent.resume(runId);
    expect(again.native).toBe(native);
    const back = await untilListed(world.win, native, 90_000);
    expect(back.nativeSessionId).toBe(row.nativeSessionId);
    await waitFor(
      "every turn of the session read again",
      async () => ((await turnsOf(world.win, back.sessionId)) >= 4 ? true : undefined),
      30_000,
    );
  }, 300_000);

  it("clear all leaves the Sparks bulk; the Sparks clear removes it and says when, on the spark's record and in the status", async () => {
    const world = await roadWorld({ sparks: [SPARK] });
    await readyPid(world.daemon);
    const spark = await world.agent.run({ spark: SPARK });
    const here = await world.agent.run({ cwd: join(world.work, "app") });
    await untilListed(world.win, spark.native, 90_000);
    await untilListed(world.win, here.native, 90_000);
    await world.agent.end(here.runId);
    await world.agent.end(spark.runId);
    await bulkOnce(world.win, "sparks", kept(1));
    await bulkOnce(world.win, RAN, kept(1));
    const all = (await world.win.call("index.clear", {})) as { cleared?: { sessions: number } };
    expect(all.cleared?.sessions).toBe(1);
    await untilGone(world.win, here.native);
    expect(await rowsOf(world.win, spark.native)).toHaveLength(1);
    const before = (await world.win.call(
      "compose.sparks.history",
      {},
    )) as ComposeSparksHistoryResult;
    expect(before.total.conversations).toBe(1);
    expect(before.sparks.find((row) => row.id === SPARK)?.conversations).toBe(1);
    // what the clear never touches (S16 item 8): the spark's home, a person's working folder, with a file of theirs in
    // it; the spark's kept record (`kept.json`, in fieldd's own folder for the spark, never in its home); and the
    // spark's record, whose name and folder stay
    const homeFolder = join(world.sparksHome, SPARK);
    const marker = join(homeFolder, "notes.txt");
    writeFileSync(marker, "keep me\n");
    const keptPath = join(world.dataDir, ...LAYOUT.SPARK_FILES_DIR, SPARK, SPARK_KEPT_FILE);
    if (!existsSync(keptPath))
      new SparkKeptStore({
        home: profileHomes(world.dataDir).sparks,
        keyPath: join(world.dataDir, ...LAYOUT.SPARK_FILES_KEY_FILE),
      }).update(SparkId.parse(SPARK), (kept) => kept);
    const keptBytes = readFileSync(keptPath);
    const records = new SparkStore({
      home: profileHomes(world.dataDir).sparks,
      keyPath: join(world.dataDir, ...LAYOUT.SPARKS_KEY_FILE),
    });
    const recordBefore = records.get(SparkId.parse(SPARK));
    expect(recordBefore?.folder).toBe(homeFolder);
    const cleared = (await world.win.call("compose.sparks.history.clear", {})) as {
      cleared: { conversations: number };
    };
    expect(cleared.cleared.conversations).toBe(1);
    await untilGone(world.win, spark.native);
    expect(existsSync(homeFolder)).toBe(true);
    expect(readFileSync(marker, "utf8")).toBe("keep me\n");
    expect(readFileSync(keptPath).equals(keptBytes)).toBe(true);
    const recordFile = JSON.parse(
      readFileSync(join(world.dataDir, ...LAYOUT.SPARKS_DIR, `${SPARK}.json`), "utf8"),
    ) as { name?: string; folder?: string };
    expect(recordFile.name).toBe(recordBefore?.name);
    expect(recordFile.folder).toBe(homeFolder);
    const recordAfter = records.get(SparkId.parse(SPARK));
    expect(recordAfter?.name).toBe(recordBefore?.name);
    expect(recordAfter?.folder).toBe(homeFolder);
    expect(typeof recordAfter?.historyClearedAt).toBe("string");
    const list = (await world.win.call("compose.sparks.list", {})) as ComposeSparksListResult;
    const record = list.sparks.find((row) => row.id === SPARK) as
      | { historyClearedAt?: string | null }
      | undefined;
    expect(typeof record?.historyClearedAt).toBe("string");
    const status = (await world.win.call("index.status", {})) as { clearedAt?: number };
    expect(typeof status.clearedAt).toBe("number");
    const after = (await world.win.call(
      "compose.sparks.history",
      {},
    )) as ComposeSparksHistoryResult;
    expect(after.total.conversations).toBe(0);
  }, 300_000);

  it("an Agent Profile deleted with its history removes its bulk, and its sparks' sessions stay listed", async () => {
    const world = await roadWorld({ profile: true, sparks: [SPARK] });
    await readyPid(world.daemon);
    const made = (await world.win.call("agents.profileSets.create", {
      label: "Work",
    })) as AgentsProfileSetsSetResult;
    const set = made.set.id;
    await world.win.call("agents.profiles.create", { set, provider: AGENT });
    const folder = join(world.dataDir, ...LAYOUT.AGENT_PROFILE_SETS_DIR, set);
    const signIn = join(folder, readdirSync(folder)[0] as string);
    const app = join(world.work, "app");
    const worked = await world.agent.run({ cwd: app, profileSet: set });
    const before = world.agent.outside(
      app,
      "Asked in this sign-in before VibeField knew it.",
      signIn,
    );
    const sparked = await world.agent.run({ spark: SPARK, profileSet: set });
    for (const native of [worked.native, before, sparked.native])
      await untilListed(world.win, native, 90_000);
    await bulkOnce(world.win, `profile:${set}`, kept(2));
    await bulkOnce(world.win, "sparks", kept(1));
    const deleted = (await world.win.call("agents.profileSets.delete", {
      set,
      history: "clear",
    })) as { history?: { state: string; sessions?: number } };
    expect(deleted.history?.state).toBe("cleared");
    await untilGone(world.win, worked.native);
    await untilGone(world.win, before);
    await bulkOnce(world.win, `profile:${set}`, (bulk) => bulk === undefined);
    // the profile's spark's session is the sparks' bulk's, and stays
    expect(await rowsOf(world.win, sparked.native)).toHaveLength(1);
    await bulkOnce(world.win, "sparks", kept(1));
  }, 300_000);

  it("an Agent Profile deleted with its history kept, asked so or by default, keeps every session of it listed", async () => {
    const world = await roadWorld({ profile: true, sparks: [SPARK], seedKinds: [KIND] });
    await readyPid(world.daemon);
    // This Mac's outside sessions brought in (its root holds the recorded fixture from the boot on), so a session
    // written there later is the witness that History has read past the deletes
    await world.win.call("index.enroll", { kinds: [KIND] });
    await untilListed(world.win, FIXTURE_NATIVE, 90_000);
    const app = join(world.work, "app");
    /** a set with a sign-in, a run under it and a session in its root that no run reported */
    const staged = async (label: string) => {
      const made = (await world.win.call("agents.profileSets.create", {
        label,
      })) as AgentsProfileSetsSetResult;
      const set = made.set.id;
      await world.win.call("agents.profiles.create", { set, provider: AGENT });
      const folder = join(world.dataDir, ...LAYOUT.AGENT_PROFILE_SETS_DIR, set);
      const signIn = join(folder, readdirSync(folder)[0] as string);
      const worked = await world.agent.run({ cwd: app, profileSet: set });
      const before = world.agent.outside(
        app,
        `Asked in the ${label} sign-in before VibeField knew it.`,
        signIn,
      );
      return { set, worked, before };
    };
    const byDefault = await staged("Work");
    const asked = await staged("Home");
    const sparked = await world.agent.run({ spark: SPARK, profileSet: byDefault.set });
    const sessionsOf = (one: { worked: { native: string }; before: string }) => [
      one.worked.native,
      one.before,
    ];
    for (const native of [...sessionsOf(byDefault), ...sessionsOf(asked), sparked.native])
      await untilListed(world.win, native, 90_000);
    for (const one of [byDefault, asked]) {
      await world.agent.end(one.worked.runId);
      await bulkOnce(world.win, `profile:${one.set}`, kept(2));
    }
    await world.agent.end(sparked.runId);
    await bulkOnce(world.win, "sparks", kept(1));
    // an older window asks no history at all: absent is "keep" (S16 item 5)
    const deletedByDefault = (await world.win.call("agents.profileSets.delete", {
      set: byDefault.set,
    })) as { history?: { state: string } };
    expect(deletedByDefault.history?.state).toBe("kept");
    const deletedAsked = (await world.win.call("agents.profileSets.delete", {
      set: asked.set,
      history: "keep",
    })) as { history?: { state: string } };
    expect(deletedAsked.history?.state).toBe("kept");
    const witness = world.agent.outside(app, "Asked on This Mac, after the deletes.");
    await untilListed(world.win, witness, 90_000);
    for (const native of [...sessionsOf(byDefault), ...sessionsOf(asked)])
      expect(await rowsOf(world.win, native)).toHaveLength(1);
    for (const one of [byDefault, asked]) {
      // the deleted profile's row stays, counted (S16 item 1): read once its figures are measured again
      const bulk = await bulkOnce(
        world.win,
        `profile:${one.set}`,
        (row) => row?.deleted === true && row.sessions !== null,
      );
      expect(bulk?.kind).toBe("profile");
      expect(bulk?.deleted).toBe(true);
      expect(bulk?.state).toBe("kept");
      expect(bulk?.sessions).toBe(2);
    }
    expect(await rowsOf(world.win, sparked.native)).toHaveLength(1);
    await bulkOnce(world.win, "sparks", kept(1));
  }, 300_000);

  it("a restart of the daemon: not ready, then ready on a new pid, and an open thread's session is read again whole", async () => {
    const world = await roadWorld();
    const pid = await readyPid(world.daemon);
    const { runId, native } = await world.agent.run({ cwd: join(world.work, "app") });
    world.agent.turn(runId, "Hold this thread.", "Holding it.");
    const row = await untilListed(world.win, native, 90_000);
    await waitFor(
      "the thread's two turns",
      async () => ((await turnsOf(world.win, row.sessionId)) === 2 ? true : undefined),
      30_000,
    );
    const phases: string[] = [];
    const listen = (state: { phase: string }) => phases.push(state.phase);
    world.daemon.rosettad?.on("transition", listen);
    const shell = await shellOf(world.daemon);
    await shell.call("system.index.restart", {});
    const next = await waitFor(
      "the daemon ready again on a new pid",
      async () => {
        const now = world.daemon.health().rosettad;
        return now.phase === "ready" && typeof now.pid === "number" && now.pid !== pid
          ? now.pid
          : undefined;
      },
      60_000,
    );
    world.daemon.rosettad?.off("transition", listen);
    expect(next).not.toBe(pid);
    expect(phases.some((phase) => phase !== "ready")).toBe(true);
    expect(phases.at(-1)).toBe("ready");
    expect(daemonPid(world.daemon)).toBe(next);
    // the thread's session, read again whole through a ticket of the new generation
    await waitFor(
      "the thread read again",
      async () => ((await turnsOf(world.win, row.sessionId)) === 2 ? true : undefined),
      60_000,
    );
    expect(await rowsOf(world.win, native)).toHaveLength(1);
  }, 300_000);

  it("clearing an outside bulk while the sparks' store holds a session under the homes no run marked leaves that session listed", async () => {
    const world = await roadWorld({ sparks: [SPARK] });
    await readyPid(world.daemon);
    // the sparks' store is first written with its first session: a run of the spark's own
    const spark = await world.agent.run({ spark: SPARK });
    await untilListed(world.win, spark.native, 90_000);
    await world.agent.end(spark.runId);
    const homeOfSpark = join(world.sparksHome, SPARK);
    const unmarked = world.agent.outside(
      homeOfSpark,
      "Asked in the spark's folder, outside any run.",
    );
    const elsewhere = world.agent.outside(join(world.work, "app"), "Asked elsewhere.");
    // brought in, the agent's own root is read whole, so the sparks' store's project clause opens the folder there
    // (S1 rule 7) and takes the session no run marked
    await world.win.call("index.enroll", { kinds: [KIND] });
    await untilListed(world.win, unmarked, 90_000);
    await untilListed(world.win, elsewhere, 90_000);
    await bulkOnce(world.win, "sparks", kept(2));
    await bulkOnce(world.win, OUT, kept(1));
    await world.win.call("index.bulks.clear", { bulk: OUT });
    await untilGone(world.win, elsewhere);
    // what the sparks' store keeps stays: a skipped clause limits what a source opens, never what its store keeps
    expect(await rowsOf(world.win, unmarked)).toHaveLength(1);
    await bulkOnce(world.win, "sparks", kept(2));
  }, 300_000);

  it("a marked session rosetta had not listed when its bulk was cleared stays out once its file appears", async () => {
    const world = await roadWorld();
    await readyPid(world.daemon);
    const app = join(world.work, "app");
    const listedRun = await world.agent.run({ cwd: app });
    const quiet = await world.agent.run({ cwd: app, quiet: true });
    await untilListed(world.win, listedRun.native, 90_000);
    // the quiet run's session is marked, and rosetta has no file of it to list
    expect(world.daemon.marks.isMarked(AGENT, quiet.native)).toBe(true);
    expect(await rowsOf(world.win, quiet.native)).toEqual([]);
    await world.win.call("index.enroll", { kinds: [KIND] });
    await world.agent.end(listedRun.runId);
    await world.agent.end(quiet.runId);
    await bulkOnce(world.win, RAN, kept(1));
    await bulkOnce(world.win, OUT, kept(0));
    await world.win.call("index.bulks.clear", { bulk: RAN });
    await untilGone(world.win, listedRun.native);
    // its file appears late: the outside store reads a witness written beside it, never the cleared session
    world.agent.turn(quiet.runId, "Written after the clear.", "Too late.");
    const witness = world.agent.outside(app, "Asked outside, after the clear.");
    await untilListed(world.win, witness, 60_000);
    expect(await rowsOf(world.win, quiet.native)).toEqual([]);
    expect(world.daemon.marks.tombs().some((tomb) => tomb.session === quiet.native)).toBe(true);
  }, 300_000);

  it("a clear while the bulk's store is still reading is refused reading, retryable, and removes nothing", async () => {
    const world = await roadWorld();
    await readyPid(world.daemon);
    const app = join(world.work, "app");
    const { native } = await world.agent.run({ cwd: app });
    await untilListed(world.win, native, 90_000);
    // enough of the agent's own sessions that its first read outlasts the reload that brings it in (8,000 read in
    // about two seconds here, 2026-11-28: the margin is the reload's answer to the clear's ask)
    const many: string[] = [];
    for (let n = 0; n < 20_000; n++)
      many.push(world.agent.outside(join(world.work, `p${n % 40}`), `Question ${n}.`));
    await world.win.call("index.enroll", { kinds: [KIND] });
    const refused = await refusal(world.win, "index.bulks.clear", { bulk: OUT });
    expect(refused.kind).toBe("UNAVAILABLE");
    expect(refused.retryable).toBe(true);
    expect(refused.details).toMatchObject({ service: "index", state: "reading" });
    const refusedAt = Date.now();
    // nothing was removed: the bring-in stands, what ran here stays, the outside store reads on to the end
    const status = (await world.win.call("index.status", {})) as {
      enrollment?: { enabledKinds?: string[] };
    };
    expect(status.enrollment?.enabledKinds).toContain(KIND);
    expect(await rowsOf(world.win, native)).toHaveLength(1);
    await bulkOnce(world.win, OUT, kept(many.length), 240_000);
    console.info(
      `the outside store read ${many.length} sessions ${Date.now() - refusedAt} ms after the refusal`,
    );
    // once read, the same clear is taken
    const answer = (await world.win.call("index.bulks.clear", {
      bulk: OUT,
    })) as IndexBulksClearResult;
    expect(answer.cleared.sessions).toBe(many.length);
  }, 600_000);
});
