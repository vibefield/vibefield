import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  AGENT_CATALOG,
  AGENT_SESSION_RECORD_FORMAT,
  LAYOUT,
  type ReloadSelectedRow,
  type SessionMarkFacts,
  SOCKETS,
  type SparkId,
  type SparkRecord,
  SparkTranscriptOpenTicketResult,
  SparkTranscriptSessionLine,
  type StoreSessionRow,
} from "@vibefield/contracts";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { bootstrap, type FielddDaemon, SessionRecordStore } from "../src/index";
import type { SecretStore } from "../src/plugin-settings";
import type { SessionBound } from "../src/run-entry";
import { SparkSpine, type SpineCatalogRow, withSpine } from "../src/spark-spine";
import {
  SparkTranscriptRecorder,
  SparkTranscripts,
  type TranscriptBody,
} from "../src/spark-transcripts";
import { profileHomes } from "../src/store-homes";
import { MockMgmtServer } from "../src/testing/mock-mgmt";
import { SparkStore } from "../src/tool-plane/sparks";
import type { TranscriptHostLaunch } from "../src/transcripts/launch";
import { TEST_LOGIN, writeLinkFixture } from "./link-fixture";
import { nativeEndpoint } from "./native-harness";
import { sparksHomeIn } from "./sparks-home";
import { transcriptHostLaunch } from "./transcript-host-bundle";
import { helloAs, until, WsRpc } from "./ws-rpc";

// HR-V2 (vfs-6, 2026-11-28; S17 items 1, 2, 3 and 5) — THE THREAD'S SPINE, WRITTEN. A spark run's own file names the
// sessions rosetta holds of it, by rosetta's id, at the time of each move and in move order while rosetta lists them:
// a later id it lists is written though an earlier one waits, and an earlier line written after a later one is followed
// by the run's latest line again, so the file read in order ends on the session the run is in; the same id is never
// written twice in a row; what waits is asked again at the next boot from the marks. The sparks store's sessions under
// a spark's folder that no mark and no line names are attached to the run whose span holds their first activity. Over
// the real transcript store (signed lines in a temp
// folder) and the recorder's `session()`; rosetta's listings, the marks and the sparks are stand-ins. No agent id
// literal: the provider and its kind are this file's own words.

const roots: string[] = [];
const spines: SparkSpine[] = [];
afterEach(() => {
  for (const spine of spines.splice(0)) spine.dispose();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const FIXTURES = join(import.meta.dirname, "../../contracts/fixtures");
const PROVIDER = "provider-under-test";
const KIND = "kind-under-test";
const VELA = "sp-vela00000000" as SparkId;
const KIWI = "sp-kiwi00000000" as SparkId;
const RUN = "run-vela-1";
const RUN2 = "run-vela-2";
const T = (minute: number): string => new Date(Date.UTC(2026, 10, 28, 4, minute)).toISOString();
const MS = (minute: number): number => Date.parse(T(minute));
/** rosetta's id of a native session, in these rows */
const ID = (native: string): string => `rs-${native}`;

function world() {
  const root = mkdtempSync(join(tmpdir(), "vf-spine-"));
  roots.push(root);
  const dir = join(root, "spark-files");
  const transcripts = new SparkTranscripts({
    home: sparksHomeIn(root),
    keyPath: join(root, "spark-files.key"),
  });
  const recorder = new SparkTranscriptRecorder(transcripts);
  const catalog: SpineCatalogRow[] = [];
  const store: { rows: StoreSessionRow[] | null; reads: number } = { rows: null, reads: 0 };
  const homes = join(root, "homes");
  const sparks: { id: SparkId; folder: string }[] = [];
  const marks: SessionMarkFacts[] = [];
  const spine = () => {
    const made = new SparkSpine({
      recorder,
      transcripts,
      kindOf: (agent) => (agent === PROVIDER ? KIND : undefined),
      catalogRows: () => catalog,
      sparksSessions: async () => {
        store.reads += 1;
        return store.rows;
      },
      sparks: () => sparks,
      marks: () => marks,
      sweepSpacingMs: 5,
    });
    spines.push(made);
    return made;
  };
  /** A run's file begun with its run line, as the recorder's entry writes it, at a time of the row's own. */
  const begin = (spark: SparkId, run: string, at: string, fresh = true) => {
    const body = { kind: "run", runtimeRunId: run, fresh, at } as TranscriptBody;
    expect(transcripts.append(spark, run, body), `${run} begun`).toBeDefined();
  };
  /** The run's `session` lines as a reader reads them back (each verified), in file order. */
  const spineOf = (spark: SparkId, run: string) => {
    const read = transcripts.read(spark, run);
    if (!("lines" in read)) return [];
    return read.lines
      .filter((line) => line.kind === "session")
      .map((line) => {
        const parsed = SparkTranscriptSessionLine.parse(line);
        return { session: parsed.session, at: parsed.at, seq: parsed.seq };
      });
  };
  const sparkHome = (spark: SparkId) => {
    const folder = join(homes, spark);
    mkdirSync(folder, { recursive: true });
    sparks.push({ id: spark, folder });
    return folder;
  };
  /** A `turn` line with edge `failed`, as the run writes one when its agent fails a turn. */
  const failTurn = (spark: SparkId, run: string, at: string) => {
    const body = { kind: "turn", edge: "failed", at } as TranscriptBody;
    expect(transcripts.append(spark, run, body), "the failed line").toBeDefined();
  };
  /** S20.2 — each failed line's session as the Mac's and the phone's threads read it, in FILE order: the run's last
   * `session` line before it (field-app's thread-facts.ts, the kit's ChatThreadRules.swift). */
  const failedOf = (spark: SparkId, run: string) => {
    const read = transcripts.read(spark, run);
    if (!("lines" in read)) return [];
    let session: string | null = null;
    const of: (string | null)[] = [];
    for (const line of read.lines) {
      if (line.kind === "session") session = line.session;
      if (line.kind === "turn" && line.edge === "failed") of.push(session);
    }
    return of;
  };
  return {
    dir,
    transcripts,
    recorder,
    catalog,
    store,
    sparks,
    marks,
    spine,
    begin,
    spineOf,
    sparkHome,
    failTurn,
    failedOf,
  };
}

/** S17 item 3 — a run's chain: its lines by `at`, then `seq`, each id at its last line. */
const chainOf = (lines: readonly { session: string; at: string; seq: number }[]): string[] => {
  const ordered = [...lines].sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.seq - b.seq);
  const chain: string[] = [];
  for (const line of ordered) {
    const held = chain.indexOf(line.session);
    if (held !== -1) chain.splice(held, 1);
    chain.push(line.session);
  }
  return chain;
};

/** A spark's own run moved to `native` at `at`. */
function move(
  native: string,
  at: string,
  opts: { run?: string; spark?: SparkId; learned?: SessionBound["learned"] } = {},
): SessionBound {
  return {
    runtimeRunId: opts.run ?? RUN,
    provider: PROVIDER,
    nativeSessionId: native,
    cwd: "/stand-in/spark",
    spark: opts.spark ?? VELA,
    at,
    learned: opts.learned ?? "change",
  };
}

const listed = (
  native: string,
  state: ReloadSelectedRow["state"] = "listed",
): ReloadSelectedRow => ({
  store: "sparks",
  kind: KIND,
  root: null,
  native_session_id: native,
  session_id: ID(native),
  state,
});

const catalogRow = (native: string, firstAt?: number): SpineCatalogRow => ({
  kind: KIND,
  nativeSessionId: native,
  sessionId: ID(native),
  ...(firstAt !== undefined ? { activity: { firstAt } } : {}),
});

const storeRow = (native: string, cwd: string | null, firstAt: number | null): StoreSessionRow => ({
  kind: KIND,
  root: null,
  runtime_id: "rt-under-test",
  native_session_id: native,
  session_id: ID(native),
  cwd,
  first_at: firstAt,
  last_at: firstAt,
  bytes: null,
});

const mark = (
  native: string,
  at: string,
  opts: { run?: string; spark?: SparkId; learned?: string; cwd?: string } = {},
): SessionMarkFacts => ({
  agent: PROVIDER,
  session: native,
  run: opts.run ?? RUN,
  cwd: opts.cwd ?? "/stand-in/spark",
  ...(opts.spark !== undefined ? { spark: opts.spark } : {}),
  at,
  learned: opts.learned ?? "change",
});

describe("the thread's spine: a run's moves, in move order (S17 item 1)", () => {
  it("A, B, A writes three lines in move order, each at the time of its move, rosetta's ids alone", () => {
    const w = world();
    w.begin(VELA, RUN, T(0));
    w.catalog.push(catalogRow("nat-a"), catalogRow("nat-b"));
    const spine = w.spine();
    spine.bound(move("nat-a", T(1)));
    spine.bound(move("nat-b", T(2)));
    spine.bound(move("nat-a", T(3)));
    const lines = w.spineOf(VELA, RUN);
    expect(lines.map(({ session, at }) => [session, at])).toEqual([
      [ID("nat-a"), T(1)],
      [ID("nat-b"), T(2)],
      [ID("nat-a"), T(3)],
    ]);
    expect(lines.map((line) => line.seq)).toEqual([2, 3, 4]);
    // AR-L1: the agent's own id is in no line of the file
    const raw = readFileSync(join(w.dir, VELA, `${RUN}.jsonl`), "utf8");
    expect(raw).not.toContain('"nat-a"');
    expect(spine.waiting()).toBe(0);
  });

  it("B listed before A is written at once, at its own time; A, listed later, is written after it in the file and before it by `at`, and B's line follows it again, so the chain and the file both end on B", () => {
    // HR-V2 (vfs-6, 2026-11-28; S17 item 1 as amended): this row said B waits behind A while
    // rosetta does not list A. An earlier move that is never listed then held the run's session out of its thread
    // for good; a later move rosetta lists is written now, and the chain's order is `at`'s.
    // HR-V2 (vfs-6, 2026-11-28): the file ended on A's line, so the readers of the file in order (the
    // recorder's twice-in-a-row check, a failed line's session) read the run as in A; B's line is said again after it
    const w = world();
    w.begin(VELA, RUN, T(0));
    const spine = w.spine();
    spine.bound(move("nat-a", T(1)));
    spine.bound(move("nat-b", T(2)));
    spine.selected([listed("nat-b")]);
    expect(w.spineOf(VELA, RUN).map(({ session, at }) => [session, at])).toEqual([
      [ID("nat-b"), T(2)],
    ]);
    expect(spine.waiting(), "A waits").toBe(1);
    // a row rosetta has not listed yet names nothing
    spine.selected([listed("nat-a", "pending")]);
    expect(w.spineOf(VELA, RUN)).toHaveLength(1);
    spine.selected([listed("nat-a")]);
    const lines = w.spineOf(VELA, RUN);
    expect(lines.map(({ session, at }) => [session, at])).toEqual([
      [ID("nat-b"), T(2)],
      [ID("nat-a"), T(1)],
      [ID("nat-b"), T(2)],
    ]);
    expect(spine.waiting()).toBe(0);
    expect(chainOf(lines)).toEqual([ID("nat-a"), ID("nat-b")]);
  });

  it("A listed after B was written, then the run goes back to A: the move back is written, so the chain ends on A, the session the run is in (S17 item 3)", () => {
    // HR-V2 (vfs-6, 2026-11-28; S17 items 1 and 3): A's line, written after B's, was the file's last
    // `session` line, so the move back to A read as the same id twice in a row and was never written: the chain read
    // [A, B] while the run was in A
    const w = world();
    w.begin(VELA, RUN, T(0));
    const spine = w.spine();
    spine.bound(move("nat-a", T(1)));
    spine.bound(move("nat-b", T(2)));
    spine.selected([listed("nat-b")]);
    spine.selected([listed("nat-a")]);
    spine.bound(move("nat-a", T(3)));
    const lines = w.spineOf(VELA, RUN);
    expect(lines.map(({ session, at }) => [session, at])).toEqual([
      [ID("nat-b"), T(2)],
      [ID("nat-a"), T(1)],
      [ID("nat-b"), T(2)],
      [ID("nat-a"), T(3)],
    ]);
    expect(chainOf(lines)).toEqual([ID("nat-b"), ID("nat-a")]);
    expect(spine.waiting()).toBe(0);
  });

  it("A listed after B was written: a turn the run fails while in B is B's, as the Mac and the phone read a failed line's session in file order (S20.2)", () => {
    // HR-V2 (vfs-6, 2026-11-28; S20.2, a failed line and its session): A's line, written after B's, stood
    // between B's and the failed line, so both threads put B's failed turn on A
    const w = world();
    w.begin(VELA, RUN, T(0));
    const spine = w.spine();
    spine.bound(move("nat-a", T(1)));
    spine.bound(move("nat-b", T(2)));
    spine.selected([listed("nat-b")]);
    w.failTurn(VELA, RUN, T(3));
    spine.selected([listed("nat-a")]);
    w.failTurn(VELA, RUN, T(4));
    expect(w.failedOf(VELA, RUN)).toEqual([ID("nat-b"), ID("nat-b")]);
    expect(chainOf(w.spineOf(VELA, RUN)).at(-1)).toBe(ID("nat-b"));
  });

  it("a run bound to A at its spawn that moved to B before A was ever written: B's line is written now, and again at a boot that restores both from the marks; A holds nothing back", () => {
    // HR-V2 (vfs-6, 2026-11-28): A is never listed (no file of it was ever written), so it
    // stayed at the head of the run's moves, B's line was never written, and every boot's restore put A back first
    const w = world();
    w.begin(VELA, RUN, T(0));
    const live = w.spine();
    live.bound(move("nat-a", T(1), { learned: "spawn" }));
    live.bound(move("nat-b", T(2)));
    live.selected([listed("nat-b")]);
    expect(w.spineOf(VELA, RUN).map(({ session, at }) => [session, at])).toEqual([
      [ID("nat-b"), T(2)],
    ]);
    expect(live.waiting(), "A waits, alone").toBe(1);
    live.dispose();
    // a boot whose run file holds no line of B yet (the fieldd before it ended first): restore writes it
    const fresh = world();
    fresh.begin(VELA, RUN, T(0));
    fresh.marks.push(
      mark("nat-a", T(1), { spark: VELA, learned: "spawn" }),
      mark("nat-b", T(2), { spark: VELA }),
    );
    fresh.catalog.push(catalogRow("nat-b"));
    const boot = fresh.spine();
    boot.restore();
    expect(fresh.spineOf(VELA, RUN).map(({ session, at }) => [session, at])).toEqual([
      [ID("nat-b"), T(2)],
    ]);
    expect(boot.waiting()).toBe(1);
    boot.dispose();
    // and a boot over the file that holds it writes nothing twice
    const again = fresh.spine();
    again.restore();
    expect(fresh.spineOf(VELA, RUN)).toHaveLength(1);
    expect(again.waiting()).toBe(1);
  });

  it("A, B, A with B not listed yet: the second A waits behind B (its id is the run's last line), and once B is listed both are written, so the chain ends on A", () => {
    const w = world();
    w.begin(VELA, RUN, T(0));
    w.catalog.push(catalogRow("nat-a"));
    const spine = w.spine();
    spine.bound(move("nat-a", T(1)));
    spine.bound(move("nat-b", T(2)));
    spine.bound(move("nat-a", T(3)));
    expect(w.spineOf(VELA, RUN).map(({ session }) => session)).toEqual([ID("nat-a")]);
    expect(spine.waiting()).toBe(2);
    w.catalog.push(catalogRow("nat-b"));
    spine.drain();
    const lines = w.spineOf(VELA, RUN);
    expect(lines.map(({ session, at }) => [session, at])).toEqual([
      [ID("nat-a"), T(1)],
      [ID("nat-b"), T(2)],
      [ID("nat-a"), T(3)],
    ]);
    expect(chainOf(lines)).toEqual([ID("nat-b"), ID("nat-a")]);
    expect(spine.waiting()).toBe(0);
  });

  it("A, B, A with A not listed yet: B is written, the two moves of A stand as the later one, and A is written at its last move once listed", () => {
    const w = world();
    w.begin(VELA, RUN, T(0));
    w.catalog.push(catalogRow("nat-b"));
    const spine = w.spine();
    spine.bound(move("nat-a", T(1)));
    spine.bound(move("nat-b", T(2)));
    spine.bound(move("nat-a", T(3)));
    expect(w.spineOf(VELA, RUN).map(({ session }) => session)).toEqual([ID("nat-b")]);
    expect(spine.waiting(), "one move of A waits").toBe(1);
    w.catalog.push(catalogRow("nat-a"));
    spine.drain();
    const lines = w.spineOf(VELA, RUN);
    expect(lines.map(({ session, at }) => [session, at])).toEqual([
      [ID("nat-b"), T(2)],
      [ID("nat-a"), T(3)],
    ]);
    expect(chainOf(lines)).toEqual([ID("nat-b"), ID("nat-a")]);
  });

  it("X, C, A, X with C never listed and A listed last: once A is written the second X is owed and written though C still waits, so the chain ends on X", () => {
    const w = world();
    w.begin(VELA, RUN, T(0));
    w.catalog.push(catalogRow("nat-x"));
    const spine = w.spine();
    spine.bound(move("nat-x", T(1)));
    spine.bound(move("nat-c", T(2)));
    spine.bound(move("nat-a", T(3)));
    spine.bound(move("nat-x", T(4)));
    // the run's last line names X, so its second move waits behind C and A
    expect(w.spineOf(VELA, RUN).map(({ session }) => session)).toEqual([ID("nat-x")]);
    expect(spine.waiting()).toBe(3);
    w.catalog.push(catalogRow("nat-a"));
    spine.drain();
    const lines = w.spineOf(VELA, RUN);
    expect(lines.map(({ session, at }) => [session, at])).toEqual([
      [ID("nat-x"), T(1)],
      [ID("nat-a"), T(3)],
      [ID("nat-x"), T(4)],
    ]);
    expect(chainOf(lines)).toEqual([ID("nat-a"), ID("nat-x")]);
    expect(spine.waiting(), "C waits, alone").toBe(1);
  });

  it("the same id is not written twice in a row: said again at an entry, or again after its line", () => {
    const w = world();
    w.begin(VELA, RUN, T(0));
    w.catalog.push(catalogRow("nat-a"));
    const spine = w.spine();
    spine.bound(move("nat-a", T(1), { learned: "spawn" }));
    spine.bound(move("nat-a", T(1), { learned: "started" }));
    spine.bound(move("nat-a", T(9), { learned: "reattach" }));
    expect(w.spineOf(VELA, RUN).map(({ session }) => session)).toEqual([ID("nat-a")]);
  });

  it("a session line never begins a file: the move waits for the run's first line, and is written once the run enters", () => {
    const w = world();
    w.catalog.push(catalogRow("nat-a"));
    const spine = w.spine();
    spine.bound(move("nat-a", T(1)));
    expect(w.transcripts.read(VELA, RUN), "no file is made for it").toEqual({ absent: true });
    expect(spine.waiting()).toBe(1);
    w.begin(VELA, RUN, T(0));
    spine.drain();
    const read = w.transcripts.read(VELA, RUN);
    expect("lines" in read && read.lines.map((line) => line.kind)).toEqual(["run", "session"]);
  });

  it("a run that is no spark's own writes nothing, and a kind the catalog does not name waits for nothing", () => {
    const w = world();
    w.begin(VELA, RUN, T(0));
    w.catalog.push(catalogRow("nat-a"));
    const spine = w.spine();
    const { spark: _spark, ...crew } = move("nat-a", T(1));
    spine.bound(crew);
    spine.bound({ ...move("nat-a", T(1)), provider: "provider-not-in-the-catalog" });
    expect(w.spineOf(VELA, RUN)).toEqual([]);
    expect(spine.waiting()).toBe(0);
  });

  it("an id not listed yet waits in memory, and the next boot asks again from the marks; a later boot writes nothing again", () => {
    const w = world();
    w.begin(VELA, RUN, T(0));
    const first = w.spine();
    first.bound(move("nat-a", T(1)));
    first.bound(move("nat-b", T(2)));
    expect(first.waiting()).toBe(2);
    first.dispose();
    // the marks hold both moves (vfm-3 wrote them at the statement); rosetta lists them at the next boot
    w.marks.push(mark("nat-a", T(1), { spark: VELA }), mark("nat-b", T(2), { spark: VELA }));
    w.catalog.push(catalogRow("nat-a"), catalogRow("nat-b"));
    w.spine().restore();
    const written = w.spineOf(VELA, RUN);
    expect(written.map(({ session, at }) => [session, at])).toEqual([
      [ID("nat-a"), T(1)],
      [ID("nat-b"), T(2)],
    ]);
    // nothing is attached twice: a boot over the same marks finds every move written
    const again = w.spine();
    again.restore();
    expect(w.spineOf(VELA, RUN)).toEqual(written);
    expect(again.waiting()).toBe(0);
  });

  it("the boot orders a run's marks by their time, A, B, A among them, and passes over what is written", () => {
    const w = world();
    w.begin(VELA, RUN, T(0));
    w.catalog.push(catalogRow("nat-a"), catalogRow("nat-b"));
    const live = w.spine();
    live.bound(move("nat-a", T(1)));
    live.dispose();
    // the fold keeps a pair's last mark: A moved to again at 3, B at 2, read in file order
    w.marks.push(mark("nat-a", T(3), { spark: VELA }), mark("nat-b", T(2), { spark: VELA }));
    w.spine().restore();
    expect(w.spineOf(VELA, RUN).map(({ session, at }) => [session, at])).toEqual([
      [ID("nat-a"), T(1)],
      [ID("nat-b"), T(2)],
      [ID("nat-a"), T(3)],
    ]);
  });

  it("a seeded move is written at the session's first activity when that is later than the record's birth, so the run's session now stands last", async () => {
    const w = world();
    const folder = w.sparkHome(VELA);
    w.begin(VELA, RUN, T(0));
    // a run from before the upgrade: its record's last id seeded at the record's birth (0), though the run moved to
    // it later (a /clear at 7); the conversation before the /clear has no mark and is attached by its own first
    // activity (2), so by `at` it stands before the session the run is in now
    w.marks.push(mark("nat-now", T(0), { spark: VELA, learned: "seed" }));
    w.catalog.push(catalogRow("nat-now", MS(7)));
    w.store.rows = [storeRow("nat-before", folder, MS(2)), storeRow("nat-now", folder, MS(7))];
    const spine = w.spine();
    spine.restore();
    spine.listingChanged();
    await spine.idle();
    const lines = w.spineOf(VELA, RUN);
    // HR-V2 (vfs-6, 2026-11-28): the attached line is followed by the run's latest again, so the file,
    // read in order, ends on the session the run is in as the chain does
    expect(lines.map(({ session, at }) => [session, at])).toEqual([
      [ID("nat-now"), T(7)],
      [ID("nat-before"), T(2)],
      [ID("nat-now"), T(7)],
    ]);
    // the chain's order (S17 item 3: `at`, then `seq`, an id at its last line): the session the run is in now is last
    expect(chainOf(lines)).toEqual([ID("nat-before"), ID("nat-now")]);
  });

  it("a seeded move waits for a listing that times its session: a reload's row alone does not write it", async () => {
    const w = world();
    const folder = w.sparkHome(VELA);
    w.begin(VELA, RUN, T(0));
    w.marks.push(mark("nat-now", T(0), { spark: VELA, learned: "seed" }));
    const spine = w.spine();
    spine.restore();
    spine.selected([listed("nat-now")]);
    await spine.idle();
    expect(w.spineOf(VELA, RUN), "the reload's row does not time it").toEqual([]);
    expect(spine.waiting()).toBe(1);
    w.store.rows = [storeRow("nat-now", folder, MS(7))];
    spine.listingChanged();
    await spine.idle();
    expect(w.spineOf(VELA, RUN).map(({ session, at }) => [session, at])).toEqual([
      [ID("nat-now"), T(7)],
    ]);
    // a live move is the move's own time, and a reload's row names it at once
    spine.bound(move("nat-next", T(9)));
    spine.selected([listed("nat-next")]);
    expect(w.spineOf(VELA, RUN).map(({ session, at }) => [session, at])).toEqual([
      [ID("nat-now"), T(7)],
      [ID("nat-next"), T(9)],
    ]);
  });

  it("a boot that restores many runs reads a bounded number of their files at once, and the rest on the next turns", async () => {
    const w = world();
    const runs = Array.from({ length: 40 }, (_, at) => `run-vela-many-${at}`);
    for (const run of runs) {
      w.begin(VELA, run, T(0));
      w.marks.push(mark(`nat-${run}`, T(1), { spark: VELA, run }));
      w.catalog.push(catalogRow(`nat-${run}`));
    }
    const spine = w.spine();
    spine.restore();
    const written = () => runs.filter((run) => w.spineOf(VELA, run).length === 1).length;
    expect(written(), "one drain's bound").toBe(32);
    await spine.idle();
    expect(written()).toBe(40);
    expect(spine.waiting()).toBe(0);
  });

  it("runs whose files hold no line yet do not hold the drain: a pass reads each once and ends, and once they enter the next drain writes them all", async () => {
    // HR-V2 (vfs-6, 2026-11-28): a pass's rest went on from the first run again on the loop's next turn, so more
    // than DRAIN_RUNS_MAX runs whose moves could not be written yet were read again and again, the loop never idle
    const w = world();
    const runs = Array.from({ length: 40 }, (_, at) => `run-vela-early-${at}`);
    for (const run of runs) {
      w.marks.push(mark(`nat-${run}`, T(1), { spark: VELA, run }));
      w.catalog.push(catalogRow(`nat-${run}`));
    }
    const spine = w.spine();
    spine.restore();
    await spine.idle();
    expect(spine.waiting()).toBe(40);
    for (const run of runs) w.begin(VELA, run, T(0));
    spine.drain();
    await spine.idle();
    expect(runs.filter((run) => w.spineOf(VELA, run).length === 1)).toHaveLength(40);
    expect(spine.waiting()).toBe(0);
  });

  it("each spark's runs are their own: a move names the run and the spark it came from", () => {
    const w = world();
    w.begin(VELA, RUN, T(0));
    w.begin(KIWI, "run-kiwi-1", T(0));
    w.catalog.push(catalogRow("nat-a"), catalogRow("nat-k"));
    const spine = w.spine();
    spine.bound(move("nat-a", T(1)));
    spine.bound(move("nat-k", T(1), { spark: KIWI, run: "run-kiwi-1" }));
    expect(w.spineOf(VELA, RUN).map(({ session }) => session)).toEqual([ID("nat-a")]);
    expect(w.spineOf(KIWI, "run-kiwi-1").map(({ session }) => session)).toEqual([ID("nat-k")]);
  });
});

describe("the sessions no line names (S17 item 5)", () => {
  it("an unnamed session under a spark's folder is attached to the run whose span holds its first_at, else the earliest, at that first_at; nothing is attached twice", async () => {
    const w = world();
    const folder = w.sparkHome(VELA);
    w.begin(VELA, RUN, T(10));
    w.begin(VELA, RUN2, T(30), false);
    w.store.rows = [
      storeRow("nat-x", folder, MS(20)), // in the first run's span
      storeRow("nat-y", join(folder, "sub"), MS(40)), // under the folder, in the second's span
      storeRow("nat-z", folder, MS(5)), // before every run: the earliest
      storeRow("nat-elsewhere", "/stand-in/other", MS(20)), // not under the folder
      storeRow("nat-crew", folder, MS(25)), // a crew started in the spark's folder: a mark names it
      storeRow("nat-untimed", folder, null), // rosetta cannot time it: the earliest run, at that run's time
    ];
    w.marks.push(mark("nat-crew", T(25), { run: "run-crew-1", cwd: folder }));
    const spine = w.spine();
    spine.listingChanged();
    await spine.idle();
    const first = w.spineOf(VELA, RUN).map(({ session, at }) => [session, at]);
    // HR-V2 (vfs-6, 2026-11-28): z, earlier than the untimed line before it, is followed by that line
    // again, so the file read in order ends on the latest by the chain's order
    expect(first).toEqual([
      [ID("nat-untimed"), T(10)],
      [ID("nat-z"), T(5)],
      [ID("nat-untimed"), T(10)],
      [ID("nat-x"), T(20)],
    ]);
    expect(w.spineOf(VELA, RUN2).map(({ session, at }) => [session, at])).toEqual([
      [ID("nat-y"), T(40)],
    ]);
    spine.listingChanged();
    await spine.idle();
    expect(w.spineOf(VELA, RUN).map(({ session, at }) => [session, at])).toEqual(first);
    expect(w.spineOf(VELA, RUN2)).toHaveLength(1);
    // a later spine (the next boot) attaches nothing again
    const next = w.spine();
    next.listingChanged();
    await next.idle();
    expect(w.spineOf(VELA, RUN).map(({ session, at }) => [session, at])).toEqual(first);
    expect(w.spineOf(VELA, RUN2)).toHaveLength(1);
  });

  it("a session a line of the spark names, or one its own run's move will write, is not attached", async () => {
    const w = world();
    const folder = w.sparkHome(VELA);
    w.begin(VELA, RUN, T(10));
    w.begin(VELA, RUN2, T(30));
    w.catalog.push(catalogRow("nat-named"));
    const spine = w.spine();
    spine.bound(move("nat-named", T(31), { run: RUN2 }));
    expect(w.spineOf(VELA, RUN2)).toHaveLength(1);
    // the spark's own move that waits (rosetta lists it only in the store, below) is the move's to write
    w.marks.push(
      mark("nat-named", T(31), { spark: VELA, run: RUN2 }),
      mark("nat-own", T(32), { spark: VELA, run: RUN2 }),
    );
    spine.bound(move("nat-own", T(32), { run: RUN2 }));
    w.store.rows = [storeRow("nat-named", folder, MS(31)), storeRow("nat-own", folder, MS(12))];
    spine.listingChanged();
    await spine.idle();
    expect(w.spineOf(VELA, RUN), "nothing attached to the first run").toEqual([]);
    // the waiting move took its id from the sparks store's listing, in its own run, at its own time
    expect(w.spineOf(VELA, RUN2).map(({ session, at }) => [session, at])).toEqual([
      [ID("nat-named"), T(31)],
      [ID("nat-own"), T(32)],
    ]);
  });

  it("a session attached at its first_at, before the run's own latest line, is followed by that line again: the run's failed line stays its own session's", async () => {
    // HR-V2 (vfs-6, 2026-11-28; S17 items 1 and 5, S20.2): the attached line was the file's last
    // `session` line, so a turn the run failed after it read as the attached conversation's
    const w = world();
    const folder = w.sparkHome(VELA);
    w.begin(VELA, RUN, T(0));
    w.catalog.push(catalogRow("nat-own"));
    const spine = w.spine();
    spine.bound(move("nat-own", T(30)));
    // a conversation of the run before its own session, begun where VibeField could not see it start
    w.store.rows = [storeRow("nat-before", folder, MS(10))];
    spine.listingChanged();
    await spine.idle();
    const lines = w.spineOf(VELA, RUN);
    expect(lines.map(({ session, at }) => [session, at])).toEqual([
      [ID("nat-own"), T(30)],
      [ID("nat-before"), T(10)],
      [ID("nat-own"), T(30)],
    ]);
    expect(chainOf(lines)).toEqual([ID("nat-before"), ID("nat-own")]);
    w.failTurn(VELA, RUN, T(31));
    expect(w.failedOf(VELA, RUN)).toEqual([ID("nat-own")]);
  });

  it("a spark with no kept run takes nothing, and a burst of listing changes is read once", async () => {
    const w = world();
    const folder = w.sparkHome(VELA);
    w.store.rows = [storeRow("nat-x", folder, MS(20))];
    const spine = w.spine();
    spine.listingChanged();
    spine.listingChanged();
    spine.listingChanged();
    await spine.idle();
    expect(w.store.reads).toBe(1);
    expect(w.transcripts.read(VELA, RUN)).toEqual({ absent: true });
  });

  it("a read of the sparks store that fails (the daemon not ready) is asked again at the next change", async () => {
    const w = world();
    const folder = w.sparkHome(VELA);
    w.begin(VELA, RUN, T(10));
    let fail = true;
    const spine = new SparkSpine({
      recorder: w.recorder,
      transcripts: w.transcripts,
      kindOf: (agent) => (agent === PROVIDER ? KIND : undefined),
      catalogRows: () => [],
      sparksSessions: async () => {
        if (fail) throw new Error("the daemon is not ready");
        return [storeRow("nat-x", folder, MS(20))];
      },
      sparks: () => w.sparks,
      marks: () => [],
      sweepSpacingMs: 5,
    });
    spines.push(spine);
    spine.listingChanged();
    await spine.idle();
    expect(w.spineOf(VELA, RUN)).toEqual([]);
    fail = false;
    spine.listingChanged();
    await spine.idle();
    expect(w.spineOf(VELA, RUN).map(({ session }) => session)).toEqual([ID("nat-x")]);
  });
});

describe("the recorder's session() (S17 item 1) and the ticket (S17 item 2)", () => {
  it("writes a signed line the contract reads, and answers named for the same move and repeated for the same id twice in a row", () => {
    const w = world();
    expect(w.recorder.session(VELA, RUN, ID("nat-a"), T(1)), "no file yet").toBe("absent");
    w.begin(VELA, RUN, T(0));
    expect(w.recorder.session(VELA, RUN, ID("nat-a"), T(1))).toBe("written");
    expect(w.recorder.session(VELA, RUN, ID("nat-a"), T(2)), "twice in a row").toBe("repeated");
    expect(w.recorder.session(VELA, RUN, ID("nat-b"), T(3))).toBe("written");
    expect(w.recorder.session(VELA, RUN, ID("nat-a"), T(1)), "the same move").toBe("named");
    expect(w.recorder.session(VELA, RUN, ID("nat-a"), T(4))).toBe("written");
    expect(w.spineOf(VELA, RUN).map(({ session }) => session)).toEqual([
      ID("nat-a"),
      ID("nat-b"),
      ID("nat-a"),
    ]);
  });

  it("an earlier line written after a later one is followed by the run's latest line again, its id and its `at`; a line at the latest's own time or after is not; nothing is said twice in a row", () => {
    // HR-V2 (vfs-6, 2026-11-28; S17 item 1): the file's last `session` line is always the session the run
    // is in, the latest by the chain's order (`at`, then `seq`), for the readers that read a run's file in order
    const w = world();
    w.begin(VELA, RUN, T(0));
    expect(w.recorder.session(VELA, RUN, ID("nat-b"), T(2))).toBe("written");
    expect(w.recorder.session(VELA, RUN, ID("nat-a"), T(1)), "earlier than B").toBe("written");
    expect(w.recorder.session(VELA, RUN, ID("nat-c"), T(2)), "at B's own time").toBe("written");
    expect(w.recorder.session(VELA, RUN, ID("nat-a"), T(5))).toBe("written");
    expect(w.recorder.session(VELA, RUN, ID("nat-b"), T(2)), "B's move, named").toBe("named");
    expect(w.spineOf(VELA, RUN).map(({ session, at }) => [session, at])).toEqual([
      [ID("nat-b"), T(2)],
      [ID("nat-a"), T(1)],
      [ID("nat-b"), T(2)],
      [ID("nat-c"), T(2)],
      [ID("nat-a"), T(5)],
    ]);
    // a file whose follow-up the disk did not take (B's line, then A's earlier one, and no B after it): a line of B
    // earlier still is written, and B is not said again after it
    w.begin(VELA, RUN2, T(0));
    for (const [session, at] of [
      [ID("nat-b"), T(2)],
      [ID("nat-a"), T(1)],
    ] as const)
      expect(w.transcripts.append(VELA, RUN2, { kind: "session", session, at })).toBeDefined();
    expect(w.recorder.session(VELA, RUN2, ID("nat-b"), T(0))).toBe("written");
    expect(w.spineOf(VELA, RUN2).map(({ session, at }) => [session, at])).toEqual([
      [ID("nat-b"), T(2)],
      [ID("nat-a"), T(1)],
      [ID("nat-b"), T(0)],
    ]);
  });

  it("the ticket of this desktop says it writes the spine: the contract's ticket without it, through withSpine, is the spine fixture", () => {
    const fixture = JSON.parse(
      readFileSync(join(FIXTURES, "spark-transcript-ticket.spine.json"), "utf8"),
    ) as Record<string, unknown>;
    const { spine: _spine, ...before } = fixture;
    expect(SparkTranscriptOpenTicketResult.parse(before).spine).toBeUndefined();
    const ticket = withSpine(SparkTranscriptOpenTicketResult.parse(before));
    expect(ticket).toEqual(fixture);
    expect(SparkTranscriptOpenTicketResult.parse(ticket).spine).toBe(true);
  });

  it("the line it writes has the contract's session fixture's shape", () => {
    const fixture = JSON.parse(
      readFileSync(join(FIXTURES, "spark-transcript-line.session.json"), "utf8"),
    ) as Record<string, unknown>;
    const w = world();
    w.begin(VELA, RUN, T(0));
    expect(w.recorder.session(VELA, RUN, ID("nat-a"), T(1))).toBe("written");
    const read = w.transcripts.read(VELA, RUN);
    const line = "lines" in read ? read.lines[1] : undefined;
    expect(Object.keys(line ?? {}).sort()).toEqual(Object.keys(fixture).sort());
    expect(SparkTranscriptSessionLine.parse(line)).toMatchObject({ kind: "session", at: T(1) });
  });
});

// ── fieldd, wired (daemon.ts): the scripted rosettad, a spark kept from before this boot, the real transcript worker ──

const FAKE = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "fake-rosettad.mjs");
/** the catalog's first row that rosetta reads under a folder of its own, never a literal id */
const ROW = AGENT_CATALOG.find(
  (row) => row.seams.rosetta?.kind !== undefined && typeof row.layoutRoot === "string",
);
const T0 = "2026-11-28T03:00:00.000Z";

let launch: TranscriptHostLaunch;
beforeAll(async () => {
  launch = await transcriptHostLaunch();
});

const daemons: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const fn of daemons.splice(0).reverse()) {
    try {
      await fn();
    } catch {
      /* an already-stopped daemon is fine */
    }
  }
});

/** a keychain in a map: no row here reads or writes the machine's */
function keychainInMemory(): SecretStore {
  const entries = new Map<string, string>();
  return {
    get: async (service, account) => entries.get(`${service}/${account}`) ?? null,
    set: async (service, account, value) => {
      entries.set(`${service}/${account}`, value);
    },
    delete: async (service, account) => {
      entries.delete(`${service}/${account}`);
    },
  };
}

describe("the spine, wired into fieldd (HR-V2, vfs-6)", () => {
  it("at boot a spark run's seeded session and an earlier conversation under its folder are named in its file, ordered by their activity, and the ticket says the spine", async () => {
    expect(ROW, "a catalog row rosetta reads").toBeDefined();
    const provider = ROW?.id as string;
    const kind = ROW?.seams.rosetta?.kind as string;
    const dataDir = mkdtempSync(join(tmpdir(), "vf-spine-d-"));
    daemons.push(() => rmSync(dataDir, { recursive: true, force: true }));
    mkdirSync(join(dataDir, "native", "run"), { recursive: true });
    writeFileSync(join(dataDir, "native", "pairing"), "ab".repeat(32));
    writeLinkFixture(dataDir, TEST_LOGIN);
    const home = join(dataDir, "home");
    mkdirSync(join(home, String(ROW?.layoutRoot).replace(/^~\//, "")), { recursive: true });
    const folder = join(dataDir, ...LAYOUT.SPARK_HOMES_DIR, VELA);
    mkdirSync(folder, { recursive: true });
    // the spark, its run's record (exited, its last session bound: the marks seed it), and the run's file
    const spark: SparkRecord = {
      format: 1,
      id: VELA,
      name: "Vela",
      face: { seed: 7 },
      agent: provider,
      profiles: ["native"],
      thinksUnder: "native",
      folder,
      createdAt: T0,
      updatedAt: T0,
    };
    new SparkStore({
      home: profileHomes(dataDir).sparks,
      keyPath: join(dataDir, ...LAYOUT.SPARKS_KEY_FILE),
    }).write(spark);
    new SessionRecordStore({
      dir: join(dataDir, ...LAYOUT.AGENT_SESSIONS_DIR),
      keyPath: join(dataDir, ...LAYOUT.AGENT_SESSIONS_KEY_FILE),
      now: () => new Date(T0),
    }).write({
      format: AGENT_SESSION_RECORD_FORMAT,
      runtimeRunId: RUN,
      runtimeEpoch: 1,
      provider,
      cwd: folder,
      title: RUN,
      terminalSessionId: `term-${RUN}`,
      continuation: { providerId: provider, nativeSessionId: "sess-own", implementation: "native" },
      spark: VELA,
      createdAt: T0,
      updatedAt: T0,
      exited: { at: T0, exitCode: 0, signal: null, reason: "completed" },
    });
    const transcripts = new SparkTranscripts({
      home: profileHomes(dataDir).sparks,
      keyPath: join(dataDir, ...LAYOUT.SPARK_FILES_KEY_FILE),
    });
    transcripts.append(VELA, RUN, {
      kind: "run",
      runtimeRunId: RUN,
      fresh: true,
      at: T0,
    } as TranscriptBody);
    // rosetta's sparks store lists both: the run's session now (after a /clear at 3:20) and the one before it (3:05)
    const runtime = `rt-${kind}-native`;
    const idOf = (native: string) =>
      createHash("sha256").update(`${runtime}\u0000${native}`).digest("hex");
    const rowOf = (native: string, at: string): StoreSessionRow => ({
      kind,
      root: null,
      runtime_id: runtime,
      native_session_id: native,
      session_id: idOf(native),
      cwd: folder,
      first_at: Date.parse(at),
      last_at: Date.parse(at),
      bytes: null,
    });
    const knob = join(dataDir, "stores.json");
    writeFileSync(
      knob,
      JSON.stringify({
        stores: {
          sparks: {
            sessions: [
              rowOf("sess-own", "2026-11-28T03:20:00.000Z"),
              rowOf("sess-before", "2026-11-28T03:05:00.000Z"),
            ],
          },
        },
      }),
    );
    const mock = new MockMgmtServer(nativeEndpoint(dataDir, SOCKETS.MGMT));
    await mock.start();
    daemons.push(() => mock.stop());
    const daemon: FielddDaemon = await bootstrap({
      dataDir,
      controlPort: 0,
      dataPort: 0,
      allowedOrigins: ["file://"],
      secretStore: keychainInMemory(),
      // no adapter: nothing is born here, and no agent of the machine's is asked anything
      agentProviders: () => [],
      agentGateway: { enabled: false },
      agentResumeWhenIdle: { afterMs: 600_000, pollMs: 600_000 },
      filesHost: false,
      transcriptHost: launch,
      transcriptHostTimings: { RESTART_BASE_MS: 50, RESTART_MAX_MS: 200 },
      rosettadBin: "/stand-in/rosettad",
      rosettadSpawn: ((_bin: string, args: readonly string[], options: object) =>
        spawn(process.execPath, [FAKE, ...args], {
          ...options,
          env: { ...process.env, FAKE_ROSETTAD_MODE: "ok", FAKE_ROSETTAD_STORES: knob },
        })) as unknown as typeof spawn,
      rosettadHome: home,
    });
    daemons.push(() => daemon.stop());
    const spineOf = () => {
      const read = transcripts.read(VELA, RUN);
      return "lines" in read
        ? read.lines.flatMap((line) =>
            line.kind === "session" ? [{ session: line.session, at: line.at, seq: line.seq }] : [],
          )
        : [];
    };
    await until(
      () => new Set(spineOf().map((line) => line.session)).size >= 2,
      20_000,
      "the run's two sessions",
    );
    const lines = spineOf();
    // HR-V2 (vfs-6, 2026-11-28): the earlier conversation's line, attached after the run's own, is
    // followed by the run's own again, so this row reads the two moves as a set and the file's last line
    expect(
      [...new Set(lines.map(({ session, at }) => JSON.stringify([session, at])))].sort(),
    ).toEqual(
      [
        [idOf("sess-own"), "2026-11-28T03:20:00.000Z"],
        [idOf("sess-before"), "2026-11-28T03:05:00.000Z"],
      ]
        .map((pair) => JSON.stringify(pair))
        .sort(),
    );
    expect(chainOf(lines), "the session the run is in now is the chain's last").toEqual([
      idOf("sess-before"),
      idOf("sess-own"),
    ]);
    expect(lines.at(-1)?.session, "and the file's last session line").toBe(idOf("sess-own"));
    // the ticket door says this desktop writes the spine (S17 item 2), through the real worker
    await until(
      () => daemon.transcripts.supervisor.health().phase === "ready",
      20_000,
      "the transcript worker ready",
    );
    const connect = async (): Promise<WsRpc> => {
      const ws = new WebSocket(`ws://127.0.0.1:${daemon.controlPort}`);
      daemons.push(() => ws.close());
      await new Promise<void>((resolve, reject) => {
        ws.once("open", () => resolve());
        ws.once("error", reject);
      });
      return new WsRpc(ws);
    };
    const shell = await connect();
    await helloAs(shell, daemon.shellToken, "shell-main");
    const minted = (await shell.call("system.mintWindowToken", {
      scopes: ["sparks.use"],
      label: "window-spine",
      rendererParticipant: {
        participantId: "renderer:spine:w1",
        incarnation: "renderer:spine:w1:document-1",
      },
    })) as { token: string };
    const window = await connect();
    await helloAs(window, minted.token);
    const ticket = SparkTranscriptOpenTicketResult.parse(
      await window.call("compose.sparks.transcript.openTicket", { spark: VELA }),
    );
    expect(ticket.spine).toBe(true);
    expect(ticket.runs.map((run) => run.runtimeRunId)).toEqual([RUN]);
  }, 60_000);
});
