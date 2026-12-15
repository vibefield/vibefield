import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import {
  AGENT_CATALOG,
  LAYOUT,
  readSessionMarksLine,
  SESSION_MARKS_FORMAT,
  SESSION_MARKS_LINE_VERSION,
} from "@vibefield/contracts";
import type { LogFields, Logger } from "@vibefield/logging";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { SystemAudit } from "../src/agent-runtime";
import type { AuditMutation } from "../src/audit-service";
import type { SessionBound } from "../src/run-entry";
import { SessionMarks } from "../src/session-marks";
import { RecordSigner } from "../src/signed-record";
import { SCRIPTED_ROW } from "./agent-catalog-fixture";
import { expectPrivatePath, exposeFile, privateTempDir, restrictFileRead } from "./native-fs";

// HR-V1 (2026-11-26) — the marks record's store (S14.1, S14.3): marks and tombs appended in one write and one sync,
// the fold (a tomb undone only by a later move), the seed at every boot, and a file that fails keeping its verified
// prefix. Contracts' four fixtures are re-signed here under a test key (EL9's second side). Provider ids come from the
// catalog, never a literal.

/** HR-V1 (mend of 2026-11-27) — the record's moves (`renameSync`, `linkSync`) as the store and every module under it
 * make them, the real calls unless a row says otherwise: `dieAfter` N is a fieldd that died right after its N-th move
 * (every later move throws and does nothing, as nothing is done after a death), and `noLink` a disk that makes no
 * hard link. */
const moves = vi.hoisted(() => ({
  count: 0,
  dieAfter: undefined as number | undefined,
  dead: false,
  noLink: false,
  reset() {
    this.count = 0;
    this.dieAfter = undefined;
    this.dead = false;
    this.noLink = false;
  },
}));

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  const moved =
    <A extends unknown[]>(real: (...args: A) => void, link: boolean) =>
    (...args: A): void => {
      if (moves.dead)
        throw Object.assign(new Error("fieldd died before this move"), { code: "EDIED" });
      if (link && moves.noLink)
        throw Object.assign(new Error("this disk makes no hard link"), { code: "EPERM" });
      real(...args);
      moves.count += 1;
      if (moves.dieAfter !== undefined && moves.count >= moves.dieAfter) moves.dead = true;
    };
  const renameSync = moved(actual.renameSync, false);
  const linkSync = moved(actual.linkSync, true);
  return { ...actual, renameSync, linkSync, default: { ...actual, renameSync, linkSync } };
});

const AGENT = SCRIPTED_ROW.id;
const OTHER = (() => {
  const row = AGENT_CATALOG.find((entry) => entry.id !== AGENT);
  if (row === undefined) throw new Error("the catalog has a row beside the scripted one");
  return row.id;
})();
const BULK = "ran:test-kind";
const STORE = "here-test-kind";
const T = Date.parse("2026-11-26T06:30:00.000Z");
const iso = (ms: number): string => new Date(ms).toISOString();
const FIXTURES = join(import.meta.dirname, "..", "..", "contracts", "fixtures");
const fixture = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(join(FIXTURES, `session-marks.${name}.json`), "utf8"));

const roots: string[] = [];
afterEach(() => {
  moves.reset();
  for (const root of roots.splice(0)) {
    // a row may leave a file it made unreadable to show a disk that does not answer
    try {
      chmodSync(join(root, "users", "f1", ...LAYOUT.INDEX_MARKS_FILE), 0o600);
    } catch {
      // not there
    }
    rmSync(root, { recursive: true, force: true });
  }
});

type Logged = { level: "debug" | "warn" | "error"; event: string; attrs: LogFields | undefined };

function capture(events: Logged[]): Logger {
  const logger: Logger = {
    child: () => logger,
    trace: () => undefined,
    debug: (event, _m, attrs) => void events.push({ level: "debug", event, attrs }),
    info: () => undefined,
    warn: (event, _m, attrs) => void events.push({ level: "warn", event, attrs }),
    error: (event, _m, _e, attrs) => void events.push({ level: "error", event, attrs }),
    fatal: () => undefined,
    isLevelEnabled: () => true,
  };
  return logger;
}

/** A user root with the marks record's two files where LAYOUT puts them, and the store's seams. */
function env() {
  const root = privateTempDir(join(tmpdir(), "vf-session-marks-"));
  roots.push(root);
  const user = join(root, "users", "f1");
  const e = {
    root,
    path: join(user, ...LAYOUT.INDEX_MARKS_FILE),
    keyPath: join(user, ...LAYOUT.INDEX_MARKS_KEY_FILE),
    logged: [] as Logged[],
    audits: [] as AuditMutation[],
    syncs: 0,
    failSync: false,
    clock: T,
    /** a store over the record, with the ledger given (a recording one by default; `null` for none) */
    make(opts: { audit?: SystemAudit | null; path?: string } = {}): SessionMarks {
      const recording: SystemAudit = async (mutation, effect) => {
        e.audits.push(mutation);
        return await effect();
      };
      return new SessionMarks({
        path: opts.path ?? e.path,
        keyPath: e.keyPath,
        now: () => new Date(e.clock),
        logger: capture(e.logged),
        audit: opts.audit === null ? undefined : (opts.audit ?? recording),
        sync: () => {
          e.syncs += 1;
          if (e.failSync) throw Object.assign(new Error("the disk failed"), { code: "EIO" });
        },
      });
    },
    /** a store that has read the record */
    loaded(opts: { audit?: SystemAudit | null } = {}): SessionMarks {
      const store = e.make(opts);
      store.load();
      return store;
    },
  };
  return e;
}
type Env = ReturnType<typeof env>;

let runs = 0;
/** A run's statement, as agent-runtime says it. */
function bound(over: Partial<SessionBound> = {}): SessionBound {
  runs += 1;
  return {
    runtimeRunId: `run-${runs}`,
    provider: AGENT,
    nativeSessionId: `sess-${runs}-${"a".repeat(8)}`,
    cwd: "/work/app",
    profileSet: "native",
    at: iso(T - 60_000),
    learned: "spawn",
    ...over,
  };
}

const textOf = (path: string): string => readFileSync(path, "utf8");
const linesOf = (path: string): Record<string, unknown>[] =>
  textOf(path)
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Record<string, unknown>);
const rawLinesOf = (path: string): string[] => textOf(path).split("\n").filter(Boolean);
const asides = (path: string): string[] =>
  readdirSync(dirname(path)).filter((name) => name.startsWith(`${basename(path)}.`));
const events = (e: Env, event: string): Logged[] => e.logged.filter((one) => one.event === event);
const audited = (e: Env, action: string): AuditMutation[] =>
  e.audits.filter((one) => one.action === action);
const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/** Lines signed in order under the record's key, as the store signs them: {prev, line without mac}. */
function signed(keyPath: string, lines: readonly Record<string, unknown>[], prev = ""): string {
  const signer = new RecordSigner({ keyPath });
  let text = "";
  for (const line of lines) {
    const mac = signer.sign({ prev, line });
    text += `${JSON.stringify({ ...line, mac })}\n`;
    prev = mac;
  }
  return text;
}

/** The mac of a raw line. */
const macOf = (raw: string): string => String((JSON.parse(raw) as Record<string, unknown>)["mac"]);

/** A file the record's own key signed, written where the store reads it (0600 in 0700). */
function writeRecord(e: Env, text: string): void {
  mkdirSync(dirname(e.path), { recursive: true, mode: 0o700 });
  writeFileSync(e.path, text, { mode: 0o600 });
}

const head = (at = iso(T - 3_600_000)) => ({
  v: SESSION_MARKS_LINE_VERSION,
  seq: 1,
  at,
  kind: "head",
  format: SESSION_MARKS_FORMAT,
});
const markLine = (seq: number, session: string, at: string, learned = "spawn") => ({
  v: SESSION_MARKS_LINE_VERSION,
  seq,
  at,
  kind: "mark",
  agent: AGENT,
  session,
  run: `run-line-${seq}`,
  set: "native",
  learned,
});
const tombLine = (seq: number, session: string, at: string) => ({
  v: SESSION_MARKS_LINE_VERSION,
  seq,
  at,
  kind: "tomb",
  agent: AGENT,
  session,
  set: "native",
  bulk: BULK,
  store: STORE,
  learned: "cleared",
});

/** A record the store wrote: its head and three marks (b1, b2, b3), four lines. */
function written(e: Env) {
  const store = e.loaded();
  const marks = [bound(), bound(), bound()];
  for (const one of marks) expect(store.note(one)).toBe(true);
  expect(rawLinesOf(e.path)).toHaveLength(4);
  return { marks, raw: rawLinesOf(e.path) };
}

/** The file was set aside for `why`: the aside holds what was there, the fresh file the kept lines as they were, the
 * act is logged and audited, and the next append chains on what was kept. */
async function expectSetAside(e: Env, why: string, before: string, kept: readonly string[]) {
  const store = e.make();
  store.load();
  await settle();
  const aside = asides(e.path).filter((name) => name.startsWith(`${basename(e.path)}.${why}-`));
  expect(aside, `one file set aside as ${why}`).toHaveLength(1);
  expect(textOf(join(dirname(e.path), aside[0] ?? ""))).toBe(before);
  if (kept.length === 0) expect(existsSync(e.path), "an empty prefix leaves no file").toBe(false);
  else {
    expect(rawLinesOf(e.path)).toEqual(kept);
    expectPrivatePath(e.path, 0o600);
  }
  const said = events(e, "fieldd.index.marks.set_aside");
  expect(said).toHaveLength(1);
  expect(said[0]?.level).toBe("error");
  expect(said[0]?.attrs).toMatchObject({ why, kept: kept.length });
  expect(audited(e, "index.marks.set_aside").map((one) => one.attrs)).toEqual([
    { why, kept: kept.length },
  ]);
  // the next append chains on the kept prefix, and a later boot reads it whole
  const next = bound();
  expect(store.note(next)).toBe(true);
  const again = e.loaded();
  await settle();
  expect(asides(e.path)).toHaveLength(1);
  expect(again.isMarked(AGENT, next.nativeSessionId)).toBe(true);
  const lines = linesOf(e.path);
  expect(lines.map((line) => line["seq"])).toEqual(lines.map((_line, index) => index + 1));
  expect(lines[0]?.["kind"]).toBe("head");
  return store;
}

describe("SessionMarks — the marks record's store (HR-V1, 2026-11-26)", () => {
  it("reads contracts' four fixtures as the contract says, and their bodies re-signed fold to one mark and one tomb", async () => {
    const names = ["head", "mark", "tomb", "unknown-kind"] as const;
    const bodies = names.map((name) => fixture(name));
    expect(bodies.map((body) => readSessionMarksLine(body).state)).toEqual([
      "known",
      "known",
      "known",
      "unknown",
    ]);
    const e = env();
    const lines = bodies.map(({ mac: _mac, ...body }, index) => ({ ...body, seq: index + 1 }));
    writeRecord(e, signed(e.keyPath, lines));
    const store = e.loaded();
    await settle();
    const [, mark, tomb] = bodies;
    expect(store.live()).toEqual([
      {
        agent: mark?.["agent"],
        session: mark?.["session"],
        run: mark?.["run"],
        cwd: mark?.["cwd"],
        set: mark?.["set"],
        spark: mark?.["spark"],
        at: mark?.["at"],
        learned: mark?.["learned"],
      },
    ]);
    expect(store.tombs()).toEqual([
      {
        agent: tomb?.["agent"],
        session: tomb?.["session"],
        set: tomb?.["set"],
        bulk: tomb?.["bulk"],
        store: tomb?.["store"],
        at: tomb?.["at"],
      },
    ]);
    // the unknown kind is passed over quietly, and the chain is kept: no set-aside, and the next line chains
    expect(asides(e.path)).toEqual([]);
    expect(events(e, "fieldd.index.marks.skipped")).toEqual([]);
    expect(audited(e, "index.marks.skipped")).toEqual([]);
    const next = bound();
    expect(store.note(next)).toBe(true);
    const again = e.loaded();
    expect(asides(e.path)).toEqual([]);
    expect(again.live().map((facts) => facts.session)).toEqual([
      mark?.["session"],
      next.nativeSessionId,
    ]);
    expect(linesOf(e.path).at(-1)?.["seq"]).toBe(5);
  });

  it("appends and folds: the head with the first line, 0600 in a 0700 folder, one sync per append", async () => {
    const e = env();
    const store = e.loaded();
    expect(existsSync(e.path), "no file before the first mark").toBe(false);
    expect(store.live()).toEqual([]);
    const first = bound();
    expect(store.note(first)).toBe(true);
    expect(e.syncs).toBe(1);
    const lines = linesOf(e.path);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({
      v: SESSION_MARKS_LINE_VERSION,
      seq: 1,
      at: iso(T),
      kind: "head",
      format: SESSION_MARKS_FORMAT,
    });
    expect(lines[1]).toEqual({
      v: SESSION_MARKS_LINE_VERSION,
      seq: 2,
      at: first.at,
      kind: "mark",
      agent: AGENT,
      session: first.nativeSessionId,
      run: first.runtimeRunId,
      cwd: first.cwd,
      set: "native",
      learned: "spawn",
      mac: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
    expectPrivatePath(e.path, 0o600);
    expectPrivatePath(dirname(e.path), 0o700);
    expectPrivatePath(e.keyPath, 0o600);
    // a live pair is not marked twice, however it was learned again
    expect(store.note({ ...first, learned: "change", at: iso(T) })).toBe(false);
    expect(store.note({ ...first, runtimeRunId: "run-other", learned: "started" })).toBe(false);
    expect(linesOf(e.path)).toHaveLength(2);
    expect(e.syncs).toBe(1);
    // the same session id under another agent is another pair
    expect(store.isMarked(AGENT, first.nativeSessionId)).toBe(true);
    expect(store.isMarked(OTHER, first.nativeSessionId)).toBe(false);
    const spark = bound({ spark: "sp-abc123", cwd: "", profileSet: "work" });
    const { profileSet: _set, ...unfiled } = bound();
    expect(store.note(spark)).toBe(true);
    expect(store.note(unfiled)).toBe(true);
    expect(e.syncs).toBe(3);
    const [, , sparkLine, unfiledLine] = linesOf(e.path);
    expect(sparkLine).toMatchObject({ spark: "sp-abc123", set: "work" });
    expect(sparkLine).not.toHaveProperty("cwd");
    expect(unfiledLine).not.toHaveProperty("set");
    for (const line of linesOf(e.path)) expect(line).not.toHaveProperty("root");
    expect(store.live()).toEqual([
      {
        agent: AGENT,
        session: first.nativeSessionId,
        run: first.runtimeRunId,
        cwd: first.cwd,
        set: "native",
        at: first.at,
        learned: "spawn",
      },
      {
        agent: AGENT,
        session: spark.nativeSessionId,
        run: spark.runtimeRunId,
        set: "work",
        spark: "sp-abc123",
        at: spark.at,
        learned: "spawn",
      },
      {
        agent: AGENT,
        session: unfiled.nativeSessionId,
        run: unfiled.runtimeRunId,
        cwd: unfiled.cwd,
        at: unfiled.at,
        learned: "spawn",
      },
    ]);
    // each mark is audited after its line, with no native id
    await settle();
    expect(audited(e, "index.mark")).toEqual([
      {
        action: "index.mark",
        target: { kind: "agent-session", id: first.runtimeRunId },
        attrs: { provider: AGENT, learned: "spawn", spark: false },
      },
      {
        action: "index.mark",
        target: { kind: "agent-session", id: spark.runtimeRunId },
        attrs: { provider: AGENT, learned: "spawn", spark: true },
      },
      {
        action: "index.mark",
        target: { kind: "agent-session", id: unfiled.runtimeRunId },
        attrs: { provider: AGENT, learned: "spawn", spark: false },
      },
    ]);
    expect(JSON.stringify(e.audits)).not.toContain(first.nativeSessionId);
    // a second store reads the same fold back
    expect(e.loaded().live()).toEqual(store.live());
    expect(asides(e.path)).toEqual([]);
  });

  it("never marks an id the index grammar refuses, and no log line holds an id", async () => {
    const e = env();
    const store = e.loaded();
    const refused = ["sess/with-slash", "", "x".repeat(257), "nul\u0000id"];
    for (const id of refused) {
      expect(store.note(bound({ nativeSessionId: id }))).toBe(false);
      expect(store.seed([bound({ nativeSessionId: id, learned: "seed" })])).toBe(0);
      expect(store.tombstone([{ agent: AGENT, session: id }], { bulk: BULK, store: STORE })).toBe(
        0,
      );
    }
    expect(existsSync(e.path)).toBe(false);
    expect(e.syncs).toBe(0);
    expect(events(e, "fieldd.index.marks.unmarkable")).toHaveLength(refused.length * 3);
    // the grammar's longest id is marked
    const longest = bound({ nativeSessionId: "y".repeat(256) });
    expect(store.note(longest)).toBe(true);
    expect(store.isMarked(AGENT, "y".repeat(256))).toBe(true);
    // a line the contract refuses for another field is never written, said with the run and the field
    const badSet = bound({ profileSet: "Not A Set" });
    expect(store.note(badSet)).toBe(false);
    expect(events(e, "fieldd.index.marks.refused")[0]?.attrs).toMatchObject({
      runtimeRunId: badSet.runtimeRunId,
      reason: "set",
    });
    expect(linesOf(e.path)).toHaveLength(2);
    await settle();
    const said = JSON.stringify(e.logged);
    for (const id of ["sess/with-slash", "x".repeat(257), "y".repeat(256), badSet.nativeSessionId])
      expect(said).not.toContain(id);
  });

  describe("a tomb is undone only by a later move", () => {
    /** A tomb at T over a live mark, then the three moves of S14.1 item 1: before the clear, a re-attach after it, a
     * start after it. */
    function threeMoves(store: SessionMarks, e: Env, cleared: SessionBound) {
      const before = linesOf(e.path).length;
      expect(store.note({ ...cleared, learned: "started", at: iso(T - 1_000) })).toBe(false);
      expect(store.note({ ...cleared, learned: "reattach", at: iso(T + 1_000) })).toBe(false);
      expect(store.note({ ...cleared, learned: "started", at: iso(T) }), "equal is not later").toBe(
        false,
      );
      expect(store.note({ ...cleared, learned: "started", at: "not a time" })).toBe(false);
      expect(linesOf(e.path), "nothing appended for a mark the tomb outranks").toHaveLength(before);
      expect(store.isMarked(AGENT, cleared.nativeSessionId)).toBe(false);
      expect(store.tombs().map((tomb) => tomb.session)).toEqual([cleared.nativeSessionId]);
      expect(store.note({ ...cleared, learned: "started", at: iso(T + 1_000) })).toBe(true);
      expect(linesOf(e.path)).toHaveLength(before + 1);
      expect(store.isMarked(AGENT, cleared.nativeSessionId)).toBe(true);
      expect(store.tombs()).toEqual([]);
      expect(store.live().find((facts) => facts.session === cleared.nativeSessionId)?.at).toBe(
        iso(T + 1_000),
      );
    }

    function cleared(e: Env) {
      const store = e.loaded();
      const one = bound();
      expect(store.note(one)).toBe(true);
      e.clock = T;
      expect(
        store.tombstone([{ agent: AGENT, session: one.nativeSessionId, set: "native" }], {
          bulk: BULK,
          store: STORE,
        }),
      ).toBe(1);
      expect(store.tombs()).toEqual([
        {
          agent: AGENT,
          session: one.nativeSessionId,
          set: "native",
          bulk: BULK,
          store: STORE,
          at: iso(T),
        },
      ]);
      expect(store.live()).toEqual([]);
      return { store, one };
    }

    it("in the store that wrote the tomb, and in a second store's reload of it", () => {
      const e = env();
      const { store, one } = cleared(e);
      e.clock = T + 5_000;
      threeMoves(store, e, one);
      const again = e.loaded();
      expect(again.isMarked(AGENT, one.nativeSessionId)).toBe(true);
      expect(again.tombs()).toEqual([]);
      expect(again.live()).toEqual(store.live());
    });

    it("through a second store that loads the file the tomb is in", () => {
      const e = env();
      const { one } = cleared(e);
      e.clock = T + 5_000;
      const second = e.loaded();
      threeMoves(second, e, one);
      expect(e.loaded().live()).toEqual(second.live());
    });

    it("in the fold of a file it reads: a mark line after a tomb revives only by a later move", () => {
      const e = env();
      writeRecord(
        e,
        signed(e.keyPath, [
          head(),
          markLine(2, "s-early", iso(T - 9_000)),
          markLine(3, "s-replay", iso(T - 9_000)),
          markLine(4, "s-later", iso(T - 9_000)),
          tombLine(5, "s-early", iso(T)),
          tombLine(6, "s-replay", iso(T)),
          tombLine(7, "s-later", iso(T)),
          markLine(8, "s-early", iso(T - 1_000), "started"),
          markLine(9, "s-replay", iso(T + 1_000), "reattach"),
          markLine(10, "s-later", iso(T + 1_000), "started"),
        ]),
      );
      const store = e.loaded();
      expect(asides(e.path)).toEqual([]);
      expect(store.tombs().map((tomb) => tomb.session)).toEqual(["s-early", "s-replay"]);
      expect(store.live().map((facts) => [facts.session, facts.learned])).toEqual([
        ["s-later", "started"],
      ]);
    });

    it("a re-attach outranks only a standing tomb: with none, it marks, in the store and in the fold of a file", () => {
      const e = env();
      const store = e.loaded();
      const reattached = bound({ learned: "reattach" });
      expect(store.note(reattached)).toBe(true);
      expect(store.isMarked(AGENT, reattached.nativeSessionId)).toBe(true);
      expect(linesOf(e.path).at(-1)).toMatchObject({ kind: "mark", learned: "reattach" });
      expect(
        e
          .loaded()
          .live()
          .map((facts) => [facts.session, facts.learned]),
      ).toEqual([[reattached.nativeSessionId, "reattach"]]);
      const f = env();
      writeRecord(f, signed(f.keyPath, [head(), markLine(2, "s-reattached", iso(T), "reattach")]));
      const read = f.loaded();
      expect(asides(f.path)).toEqual([]);
      expect(read.isMarked(AGENT, "s-reattached")).toBe(true);
      expect(read.live().map((facts) => [facts.session, facts.learned])).toEqual([
        ["s-reattached", "reattach"],
      ]);
    });

    it('a tomb with no store folds as store "" and still keeps its session out', () => {
      const e = env();
      const { store: _store, ...storeless } = tombLine(3, "s-old", iso(T));
      writeRecord(e, signed(e.keyPath, [head(), markLine(2, "s-old", iso(T - 9_000)), storeless]));
      const store = e.loaded();
      expect(store.tombs()).toEqual([
        { agent: AGENT, session: "s-old", set: "native", bulk: BULK, store: "", at: iso(T) },
      ]);
      expect(store.isMarked(AGENT, "s-old")).toBe(false);
      // a clear that names a store writes its own tomb over it
      e.clock = T + 1_000;
      expect(
        store.tombstone([{ agent: AGENT, session: "s-old" }], { bulk: BULK, store: STORE }),
      ).toBe(1);
      expect(store.tombs()[0]?.store).toBe(STORE);
    });
  });

  it("seeds only pairs with no line, at every boot, never revives a tomb, and audits once with its count", async () => {
    const e = env();
    const store = e.loaded();
    const live = bound();
    const tombed = bound();
    expect(store.note(live)).toBe(true);
    expect(
      store.tombstone([{ agent: AGENT, session: tombed.nativeSessionId }], {
        bulk: BULK,
        store: STORE,
      }),
    ).toBe(1);
    const fresh = [
      bound({ learned: "seed" }),
      bound({ learned: "seed" }),
      bound({ learned: "seed" }),
    ];
    const twice = { ...fresh[0], runtimeRunId: "run-again" } as SessionBound;
    const records: SessionBound[] = [
      { ...live, learned: "seed", at: iso(T - 99_000) },
      { ...tombed, learned: "seed", at: iso(T + 99_000) },
      ...fresh,
      twice,
      bound({ nativeSessionId: "bad/id", learned: "seed" }),
    ];
    const syncs = e.syncs;
    expect(store.seed(records)).toBe(3);
    expect(e.syncs, "one sync for every seeded line").toBe(syncs + 1);
    const lines = linesOf(e.path);
    expect(lines.slice(-3).map((line) => [line["session"], line["learned"], line["run"]])).toEqual(
      fresh.map((one) => [one.nativeSessionId, "seed", one.runtimeRunId]),
    );
    expect(store.isMarked(AGENT, tombed.nativeSessionId), "a seed never revives a tomb").toBe(
      false,
    );
    expect(store.tombs().map((tomb) => tomb.session)).toEqual([tombed.nativeSessionId]);
    expect(store.live().find((facts) => facts.session === live.nativeSessionId)?.learned).toBe(
      "spawn",
    );
    await settle();
    expect(audited(e, "index.marks.seeded")).toEqual([
      { action: "index.marks.seeded", target: { kind: "index", id: "marks" }, attrs: { count: 3 } },
    ]);
    expect(audited(e, "index.mark")).toHaveLength(1);
    // a second boot: the same records seed nothing, a new one seeds alone
    const boot = e.loaded();
    const added = bound({ learned: "seed" });
    expect(boot.seed([...records, added])).toBe(1);
    expect(boot.seed([...records, added])).toBe(0);
    await settle();
    expect(audited(e, "index.marks.seeded").map((one) => one.attrs)).toEqual([
      { count: 3 },
      { count: 1 },
    ]);
    expect(
      e
        .loaded()
        .live()
        .map((facts) => facts.session),
    ).toEqual([
      live.nativeSessionId,
      ...fresh.map((one) => one.nativeSessionId),
      added.nativeSessionId,
    ]);
  });

  it("tombstones one line per row with its store in one sync, and skips a row already tombed for that store", () => {
    const e = env();
    const store = e.loaded();
    const a = bound();
    const b = bound();
    const unmarked = bound();
    expect(store.note(a)).toBe(true);
    expect(store.note(b)).toBe(true);
    e.clock = T;
    const syncs = e.syncs;
    const rows = [
      { agent: AGENT, session: a.nativeSessionId, set: "native" },
      { agent: AGENT, session: b.nativeSessionId },
      { agent: AGENT, session: unmarked.nativeSessionId, set: "native" },
      { agent: AGENT, session: a.nativeSessionId, set: "native" },
    ];
    expect(store.tombstone(rows, { bulk: BULK, store: STORE })).toBe(3);
    expect(e.syncs).toBe(syncs + 1);
    const tombs = linesOf(e.path).slice(-3);
    expect(
      tombs.map((line) => [line["kind"], line["session"], line["store"], line["bulk"]]),
    ).toEqual([a, b, unmarked].map((one) => ["tomb", one.nativeSessionId, STORE, BULK]));
    expect(tombs.map((line) => line["learned"])).toEqual(["cleared", "cleared", "cleared"]);
    expect(tombs[1]).not.toHaveProperty("set");
    expect(tombs.map((line) => line["at"])).toEqual([iso(T), iso(T), iso(T)]);
    expect(store.live()).toEqual([]);
    // the same clear again writes nothing; another store's clear writes its own tomb
    expect(store.tombstone(rows, { bulk: BULK, store: STORE })).toBe(0);
    expect(e.syncs).toBe(syncs + 1);
    expect(
      store.tombstone([rows[0] as (typeof rows)[0]], { bulk: BULK, store: `${STORE}-g2` }),
    ).toBe(1);
    expect(store.tombs().map((tomb) => [tomb.session, tomb.store])).toEqual([
      [b.nativeSessionId, STORE],
      [unmarked.nativeSessionId, STORE],
      [a.nativeSessionId, `${STORE}-g2`],
    ]);
    expect(e.loaded().tombs()).toEqual(store.tombs());
    // a tomb the contract refuses throws, and writes nothing
    const lines = linesOf(e.path).length;
    expect(() =>
      store.tombstone([{ agent: AGENT, session: "s-new" }], { bulk: BULK, store: "x".repeat(65) }),
    ).toThrow();
    expect(linesOf(e.path)).toHaveLength(lines);
  });

  it("throws from tombstone when its sync fails, and then folds no new tomb", () => {
    const e = env();
    const store = e.loaded();
    const a = bound();
    expect(store.note(a)).toBe(true);
    const before = textOf(e.path);
    e.failSync = true;
    expect(() =>
      store.tombstone([{ agent: AGENT, session: a.nativeSessionId }], { bulk: BULK, store: STORE }),
    ).toThrow("the disk failed");
    expect(store.tombs()).toEqual([]);
    expect(store.isMarked(AGENT, a.nativeSessionId)).toBe(true);
    expect(textOf(e.path), "the lines that were not made durable are taken off").toBe(before);
    // a mark that cannot be made durable answers false and folds nothing
    const b = bound();
    expect(store.note(b)).toBe(false);
    expect(store.isMarked(AGENT, b.nativeSessionId)).toBe(false);
    expect(store.seed([bound({ learned: "seed" })])).toBe(0);
    expect(events(e, "fieldd.index.marks.write_failed")).toHaveLength(3);
    // the disk answers again: the next tomb chains, and a reload reads every line
    e.failSync = false;
    expect(
      store.tombstone([{ agent: AGENT, session: a.nativeSessionId }], { bulk: BULK, store: STORE }),
    ).toBe(1);
    const again = e.loaded();
    expect(asides(e.path)).toEqual([]);
    expect(again.tombs().map((tomb) => tomb.session)).toEqual([a.nativeSessionId]);
  });

  it("holds a file whose head is newer: nothing written or served, and tombstone throws", () => {
    const e = env();
    const text = signed(e.keyPath, [
      { ...head(), format: SESSION_MARKS_FORMAT + 1 },
      markLine(2, "s-newer", iso(T)),
    ]);
    writeRecord(e, text);
    const store = e.loaded();
    expect(store.live()).toEqual([]);
    expect(store.tombs()).toEqual([]);
    expect(store.isMarked(AGENT, "s-newer")).toBe(false);
    expect(store.note(bound())).toBe(false);
    expect(store.seed([bound({ learned: "seed" })])).toBe(0);
    expect(() =>
      store.tombstone([{ agent: AGENT, session: "s-newer" }], { bulk: BULK, store: STORE }),
    ).toThrow();
    expect(textOf(e.path)).toBe(text);
    expect(asides(e.path)).toEqual([]);
    expect(e.syncs).toBe(0);
    expect(events(e, "fieldd.index.marks.held")).toHaveLength(1);
  });

  it("leaves a file the disk does not answer where it is, and serves and writes nothing", () => {
    if (process.getuid?.() === 0) return; // a file root can always read proves nothing here
    const e = env();
    const { raw } = written(e);
    const restore = restrictFileRead(e.path);
    try {
      expect(() => readFileSync(e.path)).toThrow();
      const store = e.loaded();
      expect(store.live()).toEqual([]);
      expect(store.note(bound())).toBe(false);
      expect(() =>
        store.tombstone([{ agent: AGENT, session: "s-any" }], { bulk: BULK, store: STORE }),
      ).toThrow();
    } finally {
      restore();
    }
    expect(rawLinesOf(e.path)).toEqual(raw);
    expect(asides(e.path)).toEqual([]);
    expect(events(e, "fieldd.index.marks.unavailable")).toHaveLength(1);
  });

  // HR-V1 (mend of 2026-11-27): a record moved or shortened under a running store answered false to every mark and
  // threw from every clear until fieldd restarted
  it("a record moved away or shortened under a running store is read again once, and the line is written over it", async () => {
    const e = env();
    const store = e.loaded();
    const first = bound();
    expect(store.note(first)).toBe(true);
    renameSync(e.path, join(e.root, "moved.jsonl"));
    const second = bound();
    expect(store.note(second), "the mark after the move").toBe(true);
    const said = events(e, "fieldd.index.marks.shortened");
    expect(said).toHaveLength(1);
    expect(said[0]?.level).toBe("error");
    expect(linesOf(e.path).map((line) => [line["seq"], line["kind"]])).toEqual([
      [1, "head"],
      [2, "mark"],
    ]);
    expect(store.isMarked(AGENT, second.nativeSessionId)).toBe(true);
    expect(store.isMarked(AGENT, first.nativeSessionId), "its record left the path").toBe(false);
    const third = bound();
    expect(store.note(third)).toBe(true);
    expect(events(e, "fieldd.index.marks.shortened")).toHaveLength(1);
    // shortened in place to its head: the clear reads it again and tombs what it reads now
    truncateSync(e.path, Buffer.byteLength(`${rawLinesOf(e.path)[0]}\n`, "utf8"));
    e.clock = T + 1_000;
    const rows = [second, third].map((one) => ({ agent: AGENT, session: one.nativeSessionId }));
    expect(store.tombstone(rows, { bulk: BULK, store: STORE })).toBe(2);
    expect(events(e, "fieldd.index.marks.shortened")).toHaveLength(2);
    expect(linesOf(e.path).map((line) => [line["seq"], line["kind"]])).toEqual([
      [1, "head"],
      [2, "tomb"],
      [3, "tomb"],
    ]);
    const again = e.loaded();
    await settle();
    expect(asides(e.path)).toEqual([]);
    expect(again.tombs().map((tomb) => tomb.session)).toEqual(rows.map((row) => row.session));
    expect(events(e, "fieldd.index.marks.write_failed")).toEqual([]);
  });

  describe("a file that fails keeps its verified prefix", () => {
    it("a forged middle line", async () => {
      const e = env();
      const { raw } = written(e);
      const forged = JSON.parse(raw[2] ?? "") as Record<string, unknown>;
      const lines = [raw[0], raw[1], JSON.stringify({ ...forged, cwd: "/elsewhere" }), raw[3]];
      const before = `${lines.join("\n")}\n`;
      writeFileSync(e.path, before);
      const store = await expectSetAside(e, "forged", before, raw.slice(0, 2));
      expect(store.live().map((facts) => facts.session)).toHaveLength(2);
    });

    it("a moved line: its seq is not its place", async () => {
      const e = env();
      const { raw } = written(e);
      const moved = signed(e.keyPath, [markLine(4, "s-moved", iso(T))], macOf(raw[1] ?? ""));
      const before = `${raw[0]}\n${raw[1]}\n${moved}`;
      writeFileSync(e.path, before);
      await expectSetAside(e, "forged", before, raw.slice(0, 2));
    });

    it("a line copied from another file of the same key, at its own place: only the chain refuses it", async () => {
      const e = env();
      const { raw } = written(e);
      e.clock = T + 1_000;
      const otherPath = join(dirname(e.path), "other.jsonl");
      const other = e.make({ path: otherPath });
      other.load();
      for (let line = 0; line < 3; line += 1) expect(other.note(bound())).toBe(true);
      // the other file's third line, put third: its seq is its place, so only its `prev` is wrong (mend of
      // 2026-11-27: the line copied was the other file's second, which its seq refused before the chain was read)
      const copied = rawLinesOf(otherPath)[2] ?? "";
      expect(JSON.parse(copied)).toMatchObject({ seq: 3, kind: "mark" });
      const before = `${[raw[0], raw[1], copied, raw[3]].join("\n")}\n`;
      writeFileSync(e.path, before);
      e.audits.length = 0;
      await expectSetAside(e, "forged", before, raw.slice(0, 2));
    });

    it("an unsigned line", async () => {
      const e = env();
      const { raw } = written(e);
      const { mac: _mac, ...unsigned } = JSON.parse(raw[3] ?? "") as Record<string, unknown>;
      const before = `${[raw[0], raw[1], raw[2], JSON.stringify(unsigned)].join("\n")}\n`;
      writeFileSync(e.path, before);
      await expectSetAside(e, "unsigned", before, raw.slice(0, 3));
    });

    it("a line that does not parse", async () => {
      const e = env();
      const { raw } = written(e);
      const before = `${[raw[0], "{not a line", raw[2]].join("\n")}\n`;
      writeFileSync(e.path, before);
      await expectSetAside(e, "unreadable", before, raw.slice(0, 1));
    });

    it("a first line that is not a head", async () => {
      const e = env();
      const before = signed(e.keyPath, [markLine(1, "s-headless", iso(T))]);
      writeRecord(e, before);
      await expectSetAside(e, "forged", before, []);
    });

    it("an exposed file: read and verified all the same, set aside, its lines kept 0600", async () => {
      const e = env();
      const { raw, marks } = written(e);
      exposeFile(e.path);
      const store = await expectSetAside(e, "exposed", `${raw.join("\n")}\n`, raw);
      expect(
        store
          .live()
          .slice(0, 3)
          .map((facts) => facts.session),
      ).toEqual(marks.map((one) => one.nativeSessionId));
    });

    it("a key set aside: every line reads forged, and the prefix is empty", async () => {
      const e = env();
      const { raw } = written(e);
      exposeFile(e.keyPath);
      const store = await expectSetAside(e, "forged", `${raw.join("\n")}\n`, []);
      expect(store.live()).toHaveLength(1);
      expect(
        readdirSync(dirname(e.keyPath)).filter((name) =>
          name.startsWith(`${basename(e.keyPath)}.exposed-`),
        ),
      ).toHaveLength(1);
    });

    // HR-V1 (mend of 2026-11-27): a plain `mkdir` makes the folder 0755, which reads as exposed before it reads as a
    // folder; it stopped the store at every boot and was never set aside
    for (const mode of [0o755, 0o700]) {
      it(`a folder at the record's path (mode ${mode.toString(8)}) is set aside unreadable, and the next mark writes a head`, async () => {
        const e = env();
        mkdirSync(e.path, { recursive: true });
        chmodSync(e.path, mode);
        const store = e.loaded();
        await settle();
        const aside = asides(e.path);
        expect(aside).toHaveLength(1);
        expect(aside[0]?.startsWith(`${basename(e.path)}.unreadable-`), aside[0]).toBe(true);
        expect(statSync(join(dirname(e.path), aside[0] ?? "")).isDirectory()).toBe(true);
        expect(events(e, "fieldd.index.marks.unavailable")).toEqual([]);
        expect(audited(e, "index.marks.set_aside").map((one) => one.attrs)).toEqual([
          { why: "unreadable", kept: 0 },
        ]);
        const one = bound();
        expect(store.note(one)).toBe(true);
        expect(linesOf(e.path).map((line) => line["kind"])).toEqual(["head", "mark"]);
        expect(e.loaded().isMarked(AGENT, one.nativeSessionId)).toBe(true);
        expect(asides(e.path)).toHaveLength(1);
      });
    }

    // HR-V1 (mend of 2026-11-27): the set-aside renamed the record away before the kept prefix was renamed in, so a
    // fieldd that died between the two left no record at the path, and a session cleared before it read live again
    // once the next boot's seed marked it
    it("a fieldd that dies inside a set-aside leaves a record at the path: the next boot keeps the prefix and its tombs", async () => {
      const e = env();
      const store = e.loaded();
      const [live, cleared, later] = [bound(), bound(), bound()];
      expect(store.note(live)).toBe(true);
      expect(store.note(cleared)).toBe(true);
      expect(
        store.tombstone([{ agent: AGENT, session: cleared.nativeSessionId }], {
          bulk: BULK,
          store: STORE,
        }),
      ).toBe(1);
      expect(store.note(later)).toBe(true);
      const kept = rawLinesOf(e.path);
      const before = `${[...kept, "{not a line"].join("\n")}\n`;
      writeFileSync(e.path, before);
      // These simulated boots share a PID. Give them distinct times so the restart cannot
      // collide with the first boot's abandoned <pid>-<ms>.tmp on a fast disk.
      const clock = vi.spyOn(Date, "now").mockReturnValue(T);
      onTestFinished(() => clock.mockRestore());
      moves.dieAfter = 1;
      e.make().load();
      moves.reset();
      expect(existsSync(e.path), "a record stands at the path after the death").toBe(true);
      expect(textOf(e.path), "the record at the path is the one that was read").toBe(before);
      // the next boot reads it again, sets it aside whole, keeps its prefix, and the seed brings nothing back
      clock.mockReturnValue(T + 1_000);
      const boot = e.loaded();
      await settle();
      const unavailable = events(e, "fieldd.index.marks.unavailable");
      expect(unavailable.map((one) => one.attrs?.["code"])).toEqual(["EDIED"]);
      expect(rawLinesOf(e.path)).toEqual(kept);
      expect(boot.tombs().map((tomb) => tomb.session)).toEqual([cleared.nativeSessionId]);
      expect(boot.seed([live, cleared, later].map((one) => ({ ...one, learned: "seed" })))).toBe(0);
      expect(boot.isMarked(AGENT, cleared.nativeSessionId)).toBe(false);
      expect(boot.live().map((facts) => facts.session)).toEqual([
        live.nativeSessionId,
        later.nativeSessionId,
      ]);
      const unreadable = asides(e.path).filter((name) =>
        name.startsWith(`${basename(e.path)}.unreadable-`),
      );
      expect(unreadable.length).toBeGreaterThanOrEqual(1);
      for (const name of unreadable) expect(textOf(join(dirname(e.path), name))).toBe(before);
    });

    it("on a disk that makes no hard link, the set-aside renames as before", async () => {
      const e = env();
      const { raw } = written(e);
      const before = `${[raw[0], raw[1], "{not a line"].join("\n")}\n`;
      writeFileSync(e.path, before);
      moves.noLink = true;
      await expectSetAside(e, "unreadable", before, raw.slice(0, 2));
    });

    it("never for a signed line of a known kind whose body this build refuses: it is skipped", async () => {
      const e = env();
      const { agent: _agent, ...agentless } = markLine(3, "s-unreadable", iso(T));
      writeRecord(
        e,
        signed(e.keyPath, [
          head(),
          markLine(2, "s-before", iso(T)),
          agentless,
          markLine(4, "s-after", iso(T)),
        ]),
      );
      const store = e.loaded();
      await settle();
      expect(asides(e.path)).toEqual([]);
      expect(store.live().map((facts) => facts.session)).toEqual(["s-before", "s-after"]);
      expect(events(e, "fieldd.index.marks.skipped").map((one) => one.attrs)).toEqual([
        { file: basename(e.path), seq: 3, kind: "mark" },
      ]);
      expect(audited(e, "index.marks.skipped").map((one) => one.attrs)).toEqual([{ count: 1 }]);
      const next = bound();
      expect(store.note(next)).toBe(true);
      expect(linesOf(e.path).at(-1)?.["seq"]).toBe(5);
      expect(
        e
          .loaded()
          .live()
          .map((facts) => facts.session),
      ).toEqual(["s-before", "s-after", next.nativeSessionId]);
      expect(asides(e.path)).toEqual([]);
    });

    it("a torn last piece is dropped before the next line, never set aside", () => {
      const e = env();
      const { raw } = written(e);
      appendFileSync(e.path, '{"v":1,"seq":5,"at":"2026-11-');
      const store = e.loaded();
      expect(asides(e.path)).toEqual([]);
      expect(store.live()).toHaveLength(3);
      expect(events(e, "fieldd.index.marks.piece")).toHaveLength(1);
      const next = bound();
      expect(store.note(next)).toBe(true);
      expect(rawLinesOf(e.path).slice(0, 4)).toEqual(raw);
      expect(textOf(e.path).endsWith("\n")).toBe(true);
      expect(linesOf(e.path).map((line) => line["seq"])).toEqual([1, 2, 3, 4, 5]);
      expect(events(e, "fieldd.index.marks.piece_dropped")).toHaveLength(1);
      expect(e.loaded().live()).toHaveLength(4);
      expect(asides(e.path)).toEqual([]);
    });
  });

  it("an audit that rejects never fails the mark", async () => {
    const e = env();
    const rejecting: SystemAudit = async () => {
      throw new Error("the ledger is down");
    };
    const store = e.loaded({ audit: rejecting });
    const one = bound();
    expect(store.note(one)).toBe(true);
    await settle();
    expect(events(e, "fieldd.index.marks.audit_failed")).toHaveLength(1);
    expect(events(e, "fieldd.index.marks.audit_failed")[0]?.attrs).toMatchObject({
      action: "index.mark",
    });
    const throwing = (() => {
      throw new Error("no ledger");
    }) as SystemAudit;
    const other = e.loaded({ audit: throwing });
    const two = bound();
    expect(other.note(two)).toBe(true);
    expect(
      e
        .loaded({ audit: null })
        .live()
        .map((facts) => facts.session),
    ).toEqual([one.nativeSessionId, two.nativeSessionId]);
  });

  it("tells onChange once per append that wrote, never for a no-op, and a throwing listener does not stop the next", async () => {
    const e = env();
    const store = e.loaded();
    let told = 0;
    store.onChange(() => {
      throw new Error("a listener that throws");
    });
    const stop = store.onChange(() => {
      told += 1;
    });
    const one = bound();
    expect(store.note(one)).toBe(true);
    expect(told).toBe(1);
    expect(store.note(one)).toBe(false);
    expect(store.seed([{ ...one, learned: "seed" }])).toBe(0);
    expect(store.seed([bound({ learned: "seed" }), bound({ learned: "seed" })])).toBe(2);
    expect(told).toBe(2);
    const row = { agent: AGENT, session: one.nativeSessionId };
    expect(store.tombstone([row], { bulk: BULK, store: STORE })).toBe(1);
    expect(store.tombstone([row], { bulk: BULK, store: STORE })).toBe(0);
    expect(told).toBe(3);
    expect(events(e, "fieldd.index.marks.listener_failed")).toHaveLength(3);
    stop();
    expect(store.note(bound())).toBe(true);
    expect(told).toBe(3);
    // a set-aside is told too
    const raw = rawLinesOf(e.path);
    writeFileSync(e.path, `${[raw[0], raw[1], "{torn"].join("\n")}\n`);
    const reread = e.make();
    let toldAside = 0;
    reread.onChange(() => {
      toldAside += 1;
    });
    reread.load();
    expect(toldAside).toBe(1);
  });
});
