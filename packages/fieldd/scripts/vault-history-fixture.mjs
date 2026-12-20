// What a person's History holds, brought in and found again through a running fieldd's own doors as a desktop window
// goes through them. The agent's home is a folder of the smoke's own, seeded with real transcripts: rosetta's recorded
// ground truth, from the pinned rosetta checkout beside this tree, never anybody's home. The window brings that agent
// in, waits until History has read the store and lists every session, and reads each session whole by its turns. On a
// vault an import made of it, a window finds the same sessions and the same turns, and History's stores healthy.
import { strict as assert } from "node:assert";
import { cpSync, readdirSync } from "node:fs";
import { basename, join, sep } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { AGENT_CATALOG } from "@vibefield/contracts";
import { FielddClient } from "@vibefield/fieldd-client";

/** The kind whose transcripts are seeded: Claude Code's, which rosetta's ground truth records in several scenarios. */
const KIND = "claude-code";
/** rosetta's checkout beside this tree. The smoke and its bundle sit at the same depth in this package. */
const GROUNDTRUTH = fileURLToPath(new URL("../../../../rosetta-pin/groundtruth/", import.meta.url));
const WAIT_MS = 120_000;

/** Copies every recorded scenario of the kind's newest version into `home`, where the agent keeps its own (the catalog
 * row's `layoutRoot`). Answers the native id of each transcript copied, one per session. */
function seed(home) {
  const row = AGENT_CATALOG.find((each) => each.seams.rosetta?.kind === KIND);
  assert(row?.layoutRoot, `no catalog row reads ${KIND}`);
  const fixtures = join(GROUNDTRUTH, KIND, "fixtures");
  const version = readdirSync(fixtures)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .at(-1);
  assert(version, `${fixtures}: no recorded version`);
  const to = join(home, row.layoutRoot.replace(/^~\//, ""));
  for (const scenario of readdirSync(join(fixtures, version), { withFileTypes: true })) {
    if (!scenario.isDirectory()) continue;
    const at = join(fixtures, version, scenario.name);
    const roots = readdirSync(at, { withFileTypes: true }).filter((entry) => entry.isDirectory());
    assert.equal(roots.length, 1, `${at}: expected one data root`);
    // every scenario has the agent's own settings file beside its transcript: the first one copied stays
    cpSync(join(at, roots[0].name), to, { recursive: true, force: false });
  }
  const natives = readdirSync(join(to, "projects"), { recursive: true })
    .filter((name) => name.endsWith(".jsonl") && name.split(sep).length === 2)
    .map((name) => basename(name, ".jsonl"))
    .sort();
  assert(natives.length > 1, `${to}: expected several transcripts, found ${natives.length}`);
  return natives;
}

/** Act as the desktop's window in the fieldd at `port`, with History's scopes. */
async function asWindow(port, shellToken, act) {
  const url = `ws://127.0.0.1:${port}`;
  const shell = new FielddClient({ clientKind: "shell-main", url, token: shellToken });
  let window;
  try {
    const { token } = await shell.request("system.mintWindowToken", {
      scopes: ["index.read", "index.search", "index.manage"],
      label: "smoke history",
      rendererParticipant: {
        participantId: "renderer:smoke:history",
        incarnation: "renderer:smoke:history:document-1",
      },
    });
    window = new FielddClient({ clientKind: "renderer", url, token });
    return await act(window);
  } finally {
    window?.close();
    shell.close();
  }
}

/** Asks `read` until `done` holds of its answer; a door that refuses meanwhile is an answer too. Fails with the last. */
async function until(what, read, done) {
  const deadline = Date.now() + WAIT_MS;
  for (;;) {
    let last;
    try {
      last = await read();
    } catch (error) {
      last = { refused: error instanceof Error ? error.message : String(error) };
    }
    if (done(last)) return last;
    if (Date.now() > deadline)
      assert.fail(
        `${what}: not in ${WAIT_MS / 1000} s. History last answered ${JSON.stringify(last)}`,
      );
    await wait(500);
  }
}

/** Every top-level session History lists, every page. */
async function listed(window) {
  const rows = [];
  let cursor;
  for (let page = 0; page < 50; page++) {
    const answer = await window.request("index.sessions", {
      limit: 500,
      ...(cursor === undefined ? {} : { cursor }),
    });
    rows.push(...answer.rows);
    cursor = answer.cursor;
    if (cursor === undefined) break;
  }
  return rows.filter((row) => row.rootSessionId === row.sessionId);
}

/** Every turn of one session, every page, through the ticket a window is minted (the room's own road). A session whose
 * rows are still behind rosetta's admission barrier answers `withheld`. */
async function turnsOf(window, sessionId) {
  const ticket = await window.request("index.openTicket", { sessionId });
  const turns = [];
  let older = {};
  for (let page = 0; page < 100; page++) {
    const query = new URLSearchParams({ limit: "100", ...older });
    const answer = await fetch(
      `${ticket.endpoints.restUrl}/api/sessions/${encodeURIComponent(sessionId)}/turns?${query}`,
      { headers: { authorization: `Rosetta-Grant ${ticket.grant}` } },
    );
    if (!answer.ok)
      throw new Error(`the turns of ${sessionId}: ${answer.status} ${await answer.text()}`);
    const read = await answer.json();
    if (read.withheld) return { withheld: true, turns: [] };
    turns.unshift(...read.turns);
    if (!read.more_before) return { withheld: false, turns };
    older = { before: String(read.turns[0].first_ordinal), watermark: read.watermark };
  }
  throw new Error(`the turns of ${sessionId}: more than 100 pages`);
}

/** What a session is, as History lists it: the same on every computer it is read on. */
const identity = (row) => ({
  sessionId: row.sessionId,
  nativeSessionId: row.nativeSessionId,
  provider: row.provider,
  cwd: row.cwd,
});

/** Each seeded session as History lists it now and its turns, once every one is listed and read. */
async function readAll(window, natives) {
  const rows = await until(
    `History listing the ${natives.length} sessions brought in`,
    () => listed(window),
    (rows) =>
      Array.isArray(rows) && natives.every((n) => rows.some((r) => r.nativeSessionId === n)),
  );
  const read = new Map();
  for (const native of natives) {
    const row = rows.find((each) => each.nativeSessionId === native);
    const { turns } = await until(
      `History reading the session ${native}`,
      () => turnsOf(window, row.sessionId),
      (answer) => answer.withheld === false && answer.turns.length > 0,
    );
    // whole: no part of any turn was left out of the page
    assert.deepEqual(
      turns.filter((turn) => turn.parts_omitted !== 0).map((turn) => turn.key),
      [],
      `the session ${native} read whole`,
    );
    read.set(native, { row: identity(row), turns });
  }
  return read;
}

/** History's own standing: the daemon ready, and what each bulk and every store no bulk names holds. */
async function standing(window) {
  const status = await window.request("index.status", {});
  const bulks = await window.request("index.bulks", {});
  return {
    phase: status.phase,
    daemon: status.rosettad.phase,
    detail: status.rosettad.detail,
    search: status.search?.reachable ?? null,
    bulks: bulks.bulks.map(({ id, kind, state, sessions, bytes }) => ({
      id,
      kind,
      state,
      sessions,
      bytes,
    })),
    retired: bulks.retired ?? null,
    keptBytes: bulks.keptBytes,
  };
}

/** One person's History: an agent's home under `home` with real transcripts. `bringIn` brings that agent in and reads
 * every session; `find`, on another computer's start, finds each again as it was read. `facts` is what both saw. */
export function personsHistory(home) {
  const natives = seed(home);
  let before;
  const facts = { sessions: natives.length };
  return {
    facts,
    bringIn: (port, shellToken) =>
      asWindow(port, shellToken, async (window) => {
        await window.request("index.enroll", { kinds: [KIND] });
        const kept = await until(
          "History keeping the store it read",
          () => standing(window),
          (now) =>
            now.bulks?.some(
              (bulk) =>
                bulk.id === `out:${KIND}` &&
                bulk.state === "kept" &&
                bulk.sessions === natives.length,
            ),
        );
        before = await readAll(window, natives);
        facts.broughtIn = before.size;
        facts.turns = [...before.values()].reduce((sum, each) => sum + each.turns.length, 0);
        console.log(
          `HISTORY_BROUGHT_IN ${JSON.stringify({ natives, turns: facts.turns, ...kept })}`,
        );
      }),
    find: (port, shellToken) =>
      asWindow(port, shellToken, async (window) => {
        assert(before, "History was never brought in");
        const after = await readAll(window, natives);
        for (const [native, was] of before) {
          const now = after.get(native);
          assert.deepEqual(now.row, was.row, `the session ${native} as History lists it`);
          const { session } = await window.request("index.session", {
            sessionId: was.row.sessionId,
          });
          assert.equal(session.sessionId, was.row.sessionId);
          assert.deepEqual(now.turns, was.turns, `the turns of the session ${native}`);
        }
        facts.listedAfterImport = after.size;
        facts.readWhole = after.size;
        facts.turnsAfterImport = [...after.values()].reduce(
          (sum, each) => sum + each.turns.length,
          0,
        );
        // Healthy: no bulk that History cannot answer for, is still reading or is clearing, the store that came
        // History's still (kept by a bulk, or served retired: the record of this computer does not name it), and the
        // daemon ready and searching. Two things are said and not asked. What History keeps is `null` while a store is
        // unmeasured, and rosetta 0.1.15 serves a retired store with no measure of its size. And with no store it
        // serves reading anything, rosetta's status has no daemon block, which fieldd folds to the phase `unknown`.
        const now = await until(
          "History settled on the store that came",
          () => standing(window),
          (now) =>
            Array.isArray(now.bulks) &&
            now.bulks.every((bulk) => ["waiting", "kept"].includes(bulk.state)) &&
            (now.bulks.some((bulk) => bulk.state === "kept" && bulk.sessions >= natives.length) ||
              (now.retired?.stores ?? 0) > 0),
        );
        console.log(`HISTORY_AFTER_IMPORT ${JSON.stringify(now)}`);
        assert.equal(now.daemon, "ready");
        assert(!["failed", "stopped"].includes(now.phase), `History's phase ${now.phase}`);
        assert.notEqual(now.search, false, "History's search unreachable");
        facts.storesHealthy = true;
        facts.retiredStores = now.retired?.stores ?? 0;
        facts.keptBytes = now.keptBytes;
      }),
  };
}
