// What a person's History holds, brought in and found again through a running fieldd's own doors as a desktop window
// goes through them. The agent's home is a folder of the smoke's own, seeded with real transcripts: rosetta's recorded
// ground truth, from the pinned rosetta checkout beside this tree, never anybody's home. The window brings that agent
// in, waits until History has read the store and lists every session, and reads each session whole by its turns. On a
// vault an import made of it, a window finds the same sessions and the same turns, and History's stores healthy. Then
// two things the import owes are asked, each a verdict the smoke fails on after its summary: a Sparks or This Mac's
// store that came is named on the new computer (an outside store is not, until its agent is brought in there, and what
// it keeps stays unmeasured until then: said, never failed), and a bring-in there of the same agent home keeps one
// entry per conversation and names the store that came.
import { strict as assert } from "node:assert";
import { cpSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join, relative, sep } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { AGENT_CATALOG } from "@vibefield/contracts";
import { FielddClient } from "@vibefield/fieldd-client";

/** The kind whose transcripts are seeded: Claude Code's, which rosetta's ground truth records in several scenarios. */
const KIND = "claude-code";
/** rosetta's checkout beside this tree. The smoke and its bundle sit at the same depth in this package. */
const GROUNDTRUTH = fileURLToPath(new URL("../../../../rosetta-pin/groundtruth/", import.meta.url));
const WAIT_MS = 120_000;

/** Copies every recorded scenario of the kind's newest version into `home`, where the agent keeps its own (the catalog
 * row's `layoutRoot`). Answers that folder and the native id of each transcript copied, one per session. */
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
  return { folder: to, natives };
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

/** Asks `read` until `done` holds of its answer or the wait is out, and answers the last. A door that refuses meanwhile
 * is an answer too. */
async function settle(read, done) {
  const deadline = Date.now() + WAIT_MS;
  for (;;) {
    let last;
    try {
      last = await read();
    } catch (error) {
      last = { refused: error instanceof Error ? error.message : String(error) };
    }
    if (done(last) || Date.now() > deadline) return last;
    await wait(500);
  }
}

/** `settle`, failing with the last answer when `done` never held. */
async function until(what, read, done) {
  const last = await settle(read, done);
  if (!done(last))
    assert.fail(
      `${what}: not in ${WAIT_MS / 1000} s. History last answered ${JSON.stringify(last)}`,
    );
  return last;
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

/** A store of the Sparks or of This Mac's runs, by the name rosetta keeps it under (`sparks`, `here-<kind>`). */
const namedByImport = (store) => /^(sparks|here-)/.test(store);
/** The state of the Sparks bulk in a standing, or undefined when it lists none. */
const sparksOf = (now) => now.bulks?.find((bulk) => bulk.id === "sparks")?.state;
/** The bulks of the agent brought in, in a standing. */
const outOf = (now) => now.bulks?.filter((bulk) => bulk.id === `out:${KIND}`) ?? [];
const retiredIn = (now) => now.retired?.stores ?? 0;
const measured = (now) => typeof now.keptBytes === "number";

/** One person's History: an agent's home under `home` with real transcripts. `bringIn` brings that agent in and reads
 * every session; `copyTo` puts the same transcripts in another computer's home; `find`, on that computer's start, finds
 * each session again as it was read, then asks what the import owes. `facts` is what was seen, and `facts.red` each
 * verdict that did not hold, with what the doors answered. */
export function personsHistory(home) {
  const { folder, natives } = seed(home);
  let before;
  const red = [];
  const facts = { sessions: natives.length, red };
  /** The stores of History the export carried, by name. */
  let came = [];
  const verdict = (check, held, answered) => {
    if (!held) red.push({ check, answered });
    return held;
  };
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
    /** Reads which of History's stores an export's folder carries: the store folders rosetta keeps beside its
     * projection (`rosetta.db.stores/<name>`), in the History dataset the manifest names. */
    carried: (folder) => {
      const m = JSON.parse(readFileSync(join(folder, "vibefield-export.json"), "utf8"));
      const { id } = m.catalog.datasets.find((d) => d.kind === "history");
      const stores = join(folder, "vault", "datasets", id, "data", "rosetta.db.stores");
      came = existsSync(stores)
        ? readdirSync(stores, { withFileTypes: true })
            .filter((entry) => entry.isDirectory())
            .map((entry) => entry.name)
            .sort()
        : [];
      assert(
        came.some((store) => store.startsWith(`out-${KIND}`)),
        `the export carries the store History read: found ${JSON.stringify(came)}`,
      );
      facts.storesThatCame = came;
    },
    /** The same agent home on another computer, under its own `home`: the person's agent there kept the same files. */
    copyTo: (other) => cpSync(folder, join(other, relative(home, folder)), { recursive: true }),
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
        // History's still (kept by a bulk, or served retired), and the daemon ready and searching. With no store it
        // serves reading anything, rosetta's status has no daemon block, which fieldd folds to the phase `unknown`: the
        // phase is asked only not to be failed or stopped.
        const now = await until(
          "History settled on the store that came",
          () => standing(window),
          (now) =>
            Array.isArray(now.bulks) &&
            now.bulks.every((bulk) => ["waiting", "kept"].includes(bulk.state)) &&
            (now.bulks.some((bulk) => bulk.state === "kept" && bulk.sessions >= natives.length) ||
              retiredIn(now) > 0),
        );
        console.log(`HISTORY_AFTER_IMPORT ${JSON.stringify(now)}`);
        assert.equal(now.daemon, "ready");
        assert(!["failed", "stopped"].includes(now.phase), `History's phase ${now.phase}`);
        assert.notEqual(now.search, false, "History's search unreachable");
        facts.storesHealthy = true;

        // Owed 1: a Sparks or This Mac's store that came is named on this computer: only the other stores that came
        // may be served retired, and the Sparks bulk is never `unavailable`. An outside store is named by its bring-in
        // (owed 2), so before it the store is listed and read whole (above) and what History keeps is unmeasured
        // (rosetta 0.1.15 measures no retired store): said, never failed. With no Sparks or This Mac's store among
        // those that came, the check has nothing to ask, and says so.
        const named = came.filter(namedByImport);
        const mayStayRetired = came.length - named.length;
        const now1 = await settle(
          () => standing(window),
          (now) =>
            Array.isArray(now.bulks) &&
            retiredIn(now) <= mayStayRetired &&
            sparksOf(now) !== "unavailable",
        );
        facts.retiredStores = retiredIn(now1);
        facts.keptBytes = measured(now1) ? now1.keptBytes : null;
        facts.sparksBulk = sparksOf(now1) ?? null;
        facts.sparksAndRanHereNamed =
          named.length === 0
            ? "vacuous"
            : verdict(
                "sparksAndRanHereNamedAfterImport",
                retiredIn(now1) <= mayStayRetired &&
                  sparksOf(now1) !== undefined &&
                  sparksOf(now1) !== "unavailable",
                { came, ...now1 },
              );

        // Owed 2: a bring-in here of the same agent home (`copyTo`, before this start) keeps ONE entry per
        // conversation. The sessions stay as many, under the ids they had, each read whole with the same turns, and
        // the bring-in reads into the store that came: one bulk of the agent's, and no store left retired beside it.
        let brought;
        try {
          await window.request("index.enroll", { kinds: [KIND] });
          brought = await settle(
            () => standing(window),
            (now) =>
              outOf(now).length === 1 &&
              outOf(now)[0].state === "kept" &&
              outOf(now)[0].sessions === natives.length &&
              retiredIn(now) === 0 &&
              measured(now),
          );
        } catch (error) {
          brought = { refused: error instanceof Error ? error.message : String(error) };
        }
        console.log(`HISTORY_BROUGHT_IN_AFTER_IMPORT ${JSON.stringify(brought)}`);
        const out = outOf(brought);
        facts.bringInSessions = out.length === 1 ? out[0].sessions : null;
        facts.bringInRetiredStores = retiredIn(brought);
        facts.keptBytesAfterBringIn = measured(brought) ? brought.keptBytes : null;
        verdict(
          "bringInKeptOnce",
          out.length === 1 && out[0].state === "kept" && out[0].sessions === natives.length,
          brought,
        );
        verdict("bringInNoSecondStore", out.length === 1 && retiredIn(brought) === 0, brought);
        let rows;
        try {
          rows = await listed(window);
        } catch (error) {
          rows = { refused: error instanceof Error ? error.message : String(error) };
        }
        const entries = (native) =>
          Array.isArray(rows) ? rows.filter((row) => row.nativeSessionId === native) : [];
        facts.bringInOneEntryPerConversation = verdict(
          "bringInOneEntryPerConversation",
          natives.every(
            (native) =>
              entries(native).length === 1 &&
              entries(native)[0].sessionId === before.get(native).row.sessionId,
          ),
          Array.isArray(rows) ? rows.map(identity) : rows,
        );
        let whole = 0;
        for (const [native, was] of before) {
          const read = await settle(
            () => turnsOf(window, was.row.sessionId),
            (answer) => answer.withheld === false && answer.turns?.length > 0,
          );
          const same = read.withheld === false && isDeepStrictEqual(read.turns, was.turns);
          if (same) whole++;
          else
            red.push({
              check: `bringInReadWhole ${native}`,
              answered: read.refused ?? {
                withheld: read.withheld,
                turns: read.turns?.length,
                before: was.turns.length,
                same,
              },
            });
        }
        facts.bringInReadWhole = whole;
      }),
  };
}
