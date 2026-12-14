import {
  AGENT_CATALOG_READERS,
  type BulkId,
  bulkIdParts,
  type IndexEnrollmentRecordV2,
  type IndexStoreSpec,
  type ReloadResponse,
  type SessionMarkFacts,
  type SessionTombFacts,
  type StoreRow,
  type StoreSessionRow,
} from "@vibefield/contracts";
import type { Logger } from "@vibefield/logging";
import { describe, expect, it } from "vitest";
import { HistoryBulks, type HistoryBulksOptions } from "../src/history-bulks";
import type {
  BulkDef,
  BulkRecordPort,
  LiveRunsPort,
  MarksPort,
  ReloadOutcome,
  StoreClientPort,
} from "../src/history-ports";
import {
  type ProfileRoot,
  placeOf,
  renderStores,
  type SetsInput,
  storeName,
  unfinishedClears,
} from "../src/index-sets";
import { RpcCallError } from "../src/native-link";

// HR-V4 (2026-11-26; S15.7, S15.3 I8, S16 items 2, 3, 5) — clearing a bulk, over fakes that record the ORDER
// of every call. The record's model here is a small one over the REAL renderer (`renderStores`, `placeOf`,
// `unfinishedClears` of `index-sets.ts`), so what a clear leaves in the next record is the renderer's own answer: a
// cleared session is in no store's include, and the sparks' store is as it was. The marks fold as S14.1 says: a tomb
// outranks the mark before it. The kinds and agent ids are the catalog's rows, read through its readers.

const CATALOG = AGENT_CATALOG_READERS;
const kindOf = (agent: string): string | undefined => CATALOG.kindFor(agent);
const agentOf = (kind: string): string => {
  const id = CATALOG.idForKind(kind);
  if (id === undefined) throw new Error(`the catalog has no row for the kind ${kind}`);
  return id;
};
const CC = "claude-code";
const CX = "codex";
const CLAUDE = agentOf(CC);
const HOME = "/home/u";
const ownRoots = new Map(
  CATALOG.table.flatMap((row) =>
    row.seams.rosetta !== null && row.layoutRoot !== null
      ? [[row.seams.rosetta.kind, row.layoutRoot.replace(/^~/, HOME)] as const]
      : [],
  ),
);
const DATA = "/data/users/f1";
const HOMES = [`${DATA}/sparks`];
const VELA = `${HOMES[0]}/vela`;
const AT = "2026-11-27T06:30:00.000Z";
const WORK: ProfileRoot = {
  kind: CC,
  root: `${DATA}/agents/profiles/work/claude-1a2b3c4d`,
  set: "work",
  label: "Work",
};

const mark = (
  agent: string,
  session: string,
  over: Partial<SessionMarkFacts> = {},
): SessionMarkFacts => ({
  agent,
  session,
  set: "native",
  cwd: "/w/app",
  at: "2026-11-26T06:00:00.000Z",
  learned: "spawn",
  ...over,
});
const row = (
  kind: string,
  session: string,
  over: Partial<StoreSessionRow> = {},
): StoreSessionRow => ({
  kind,
  root: null,
  runtime_id: `rt-${kind}`,
  native_session_id: session,
  session_id: `r-${session}`,
  cwd: "/w/app",
  first_at: null,
  last_at: null,
  bytes: null,
  ...over,
});
const keyOf = (agent: string, session: string) => JSON.stringify([agent, session]);

/** The marks record as S14 folds it: a tomb outranks the mark before it. `tombstone` throws when told to. */
class Marks implements MarksPort {
  liveMarks: SessionMarkFacts[];
  tombList: SessionTombFacts[] = [];
  failTombs = false;
  /** the one call of `tombstone` (counted from 1) that throws (HR-V4, 2026-11-27) */
  failTombsOn: number | undefined;
  #calls = 0;
  constructor(
    private readonly log: string[],
    marks: SessionMarkFacts[],
  ) {
    this.liveMarks = marks;
  }
  live() {
    return this.liveMarks;
  }
  tombs() {
    return this.tombList;
  }
  isMarked(agent: string, session: string) {
    return this.liveMarks.some((m) => m.agent === agent && m.session === session);
  }
  tombstone(
    rows: readonly { agent: string; session: string; set?: string }[],
    of: { bulk: string; store: string },
  ) {
    this.log.push(`tombstone ${of.bulk} ${of.store} ${rows.length}`);
    this.#calls += 1;
    if (this.failTombs || this.#calls === this.failTombsOn)
      throw new Error("ENOSPC: the marks record could not be made durable");
    for (const each of rows) {
      this.tombList = this.tombList.filter(
        (t) => keyOf(t.agent, t.session) !== keyOf(each.agent, each.session),
      );
      this.tombList.push({ ...each, bulk: of.bulk, store: of.store, at: AT });
    }
    const gone = new Set(rows.map((each) => keyOf(each.agent, each.session)));
    this.liveMarks = this.liveMarks.filter((m) => !gone.has(keyOf(m.agent, m.session)));
    return rows.length;
  }
}

const prefixOf = (
  store: IndexStoreSpec,
): ["sparks" | "profile" | "here" | "out", string | null] => {
  const bulk = store.bulk;
  if (bulk?.of === "sparks") return ["sparks", null];
  if (bulk?.of === "profile") return ["profile", bulk.set ?? ""];
  if (bulk?.of === "ran-here") return ["here", bulk.kind ?? ""];
  return ["out", bulk?.kind ?? ""];
};
const idOf = (store: IndexStoreSpec): BulkId => {
  const [prefix, key] = prefixOf(store);
  if (prefix === "sparks") return "sparks";
  if (prefix === "profile") return `profile:${key}`;
  return prefix === "here" ? `ran:${key}` : `out:${key}`;
};

/** The record's model, as small as the port asks, over the real renderer (the renderer's note: the caller's half). */
class Model implements BulkRecordPort {
  record: IndexEnrollmentRecordV2;
  generations: Record<string, number> = {};
  deleted: string[] = [];
  broughtIn = new Map<string, string>([[CX, "2026-11-24T10:00:00Z"]]);
  profileRoots: ProfileRoot[] = [WORK];
  clearedAt: string | undefined;
  /** names deleted since the last apply, answered in the reload's `deleted` rows */
  pending: string[] = [];
  /** what apply answers: applied (default), or a state, or a throw */
  answer: "applied" | ReloadOutcome["state"] | "throw" = "applied";
  failClear = false;
  /** sessions the reload's `deleted` row answers beyond what was listed, each 1000 bytes and one more, so its figures
   * are not step 3's (HR-V4, 2026-11-27) */
  reloadAdds = 0;
  constructor(
    private readonly log: string[],
    readonly marks: Marks,
    private readonly held: () => Record<string, number>,
  ) {
    this.record = renderStores(this.input());
    this.#take(this.record);
  }
  input(over: Partial<SetsInput> = {}): SetsInput {
    return {
      ownRoots,
      kindOf,
      homes: HOMES,
      profileRoots: this.profileRoots,
      broughtIn: this.broughtIn,
      marks: this.marks.live(),
      tombs: this.marks.tombs(),
      previous: this.record ?? null,
      generations: this.generations,
      deleted: this.deleted,
      retired: [],
      ...(this.clearedAt !== undefined ? { clearedAt: this.clearedAt } : {}),
      updatedAt: AT,
      ...over,
    };
  }
  #take(record: IndexEnrollmentRecordV2) {
    this.generations = { ...(record.generations ?? {}) };
    this.deleted = [...(record.delete ?? [])];
  }
  bulks(): BulkDef[] {
    return this.record.stores.map((store) => {
      const id = idOf(store);
      const parts = bulkIdParts(id);
      return {
        id,
        store: store.name,
        ...(parts?.of === "ran-here" || parts?.of === "outside" ? { kind: parts.kind } : {}),
        ...(parts?.of === "outside" ? { broughtInAt: this.broughtIn.get(parts.kind) ?? "" } : {}),
        ...(parts?.of === "profile" ? { profileSet: parts.set, label: "Work" } : {}),
      };
    });
  }
  bringIn(): boolean {
    throw new Error("a clear brought something in");
  }
  /** S15.4 by the renderer's note: the bulk's store read from the record, its name into `deleted`, the record's generation
   * plus one; an outside bulk's kind leaves `broughtIn`. The next render names the next generation. */
  clear(bulk: BulkId, at: string) {
    this.log.push(`clear ${bulk}`);
    if (this.failClear) throw new Error("fieldd died here");
    const store = this.record.stores.find((each) => idOf(each) === bulk);
    if (store === undefined) throw new Error(`no store for ${bulk}`);
    this.#clearIn(this, store, at);
    this.pending.push(store.name);
    const parts = bulkIdParts(bulk);
    const [prefix, key] = prefixOf(store);
    const base = storeName(prefix, key, 1);
    return {
      deleting: store.name,
      next: parts?.of === "outside" ? null : storeName(prefix, key, this.generations[base] ?? 2),
    };
  }
  #clearIn(
    into: {
      generations: Record<string, number>;
      deleted: string[];
      broughtIn: Map<string, string>;
      clearedAt?: string | undefined;
    },
    store: IndexStoreSpec,
    at: string,
  ) {
    const [prefix, key] = prefixOf(store);
    const base = storeName(prefix, key, 1);
    into.deleted = [...into.deleted, store.name];
    into.generations = { ...into.generations, [base]: (this.record.generations?.[base] ?? 1) + 1 };
    if (prefix === "out" && key !== null) {
      into.broughtIn = new Map(into.broughtIn);
      into.broughtIn.delete(key);
    }
    into.clearedAt = at;
  }
  endProfile(set: string, mode: "clear" | "keep", at: string) {
    this.log.push(`endProfile ${set} ${mode}`);
    const store = this.record.stores.find((each) => idOf(each) === `profile:${set}`);
    if (mode === "keep" || store === undefined) return { deleting: null };
    this.profileRoots = this.profileRoots.filter((root) => root.set !== set);
    this.#clearIn(this, store, at);
    this.pending.push(store.name);
    return { deleting: store.name };
  }
  async apply(): Promise<ReloadOutcome> {
    this.log.push("apply");
    if (this.answer === "throw") throw new Error("the record could not be written");
    if (this.answer === "rolled-back") {
      this.pending = [];
      return { state: "rolled-back", reason: "rosetta refused the record" };
    }
    const next = renderStores(this.input());
    this.record = next;
    this.#take(next);
    const held = this.held();
    const response: ReloadResponse = {
      format: 2,
      stores: this.pending.map((name) => ({
        name,
        change: "deleted",
        sessions: (held[name] ?? 0) + this.reloadAdds,
        bytes: ((held[name] ?? 0) + this.reloadAdds) * 1000 + this.reloadAdds,
        removed: true,
      })),
      selected: [],
      removed_sessions: 0,
    };
    this.pending = [];
    if (this.answer === "applied") return { state: "applied", response };
    return this.answer === "restarting" ? { state: "restarting" } : { state: "deferred" };
  }
  members(bulk: BulkId) {
    return this.marks
      .live()
      .filter((m) => placeOf(m, HOMES, kindOf) === bulk)
      .map(({ agent, session, set }) => ({
        agent,
        session,
        ...(set !== undefined ? { set } : {}),
      }));
  }
  unfinished() {
    return unfinishedClears(this.record, this.marks.tombs());
  }
  /** the model renders its record when it starts, so it holds one it wrote (2026-11-28); a lost record not yet
   * written again is the rows' own fakes */
  written(): boolean {
    return true;
  }
  /** S15.7's try (2026-11-27): the bulk cleared and `rows` standing as tombs of its store, on a copy, rendered with
   * the real renderer; the refusal answered, nothing changed */
  refuseTry = false;
  /** S1's bound, made small (HR-V4, 2026-11-27): the try refuses a record in which a kind's standing
   * tombs and the rows tried together pass it, as `T(kind)` stands on every source of the kind whichever bulk names
   * a tomb */
  tombBound: number | undefined;
  /** the try's answer for a bulk, by S15.7's words as amended (2026-11-28): the try's own rules
   * `unseeded`, `bulk-unknown` and `not-read`, or a rule of the render's. Undefined: the render decides. */
  tryAnswer: ((bulk: BulkId) => { rule: string; message: string } | undefined) | undefined;
  wouldPublish(
    bulk: BulkId,
    rows: readonly { agent: string; session: string; set?: string }[],
    at: string,
  ) {
    this.log.push(`wouldPublish ${bulk} ${rows.length}`);
    const answered = this.tryAnswer?.(bulk);
    if (answered !== undefined) return answered;
    if (this.refuseTry)
      return { rule: "bounds", message: "exclude.sessions holds 100001, over 100000" };
    if (this.tombBound !== undefined) {
      const byKind = new Map<string, Set<string>>();
      for (const t of [...this.marks.tombs(), ...rows]) {
        const kind = kindOf(t.agent) ?? "";
        const held = byKind.get(kind) ?? new Set<string>();
        held.add(t.session);
        byKind.set(kind, held);
      }
      for (const [kind, held] of byKind)
        if (held.size > this.tombBound)
          return {
            rule: "bounds",
            message: `T(${kind}) holds ${held.size}, over ${this.tombBound}`,
          };
    }
    const copy = {
      generations: this.generations,
      deleted: this.deleted,
      broughtIn: this.broughtIn,
    } as {
      generations: Record<string, number>;
      deleted: string[];
      broughtIn: Map<string, string>;
      clearedAt?: string | undefined;
    };
    const store = this.record.stores.find((each) => idOf(each) === bulk);
    // as the record's model answers: a record that holds no store of the bulk (HR-V4, 2026-11-28)
    if (store === undefined)
      return { rule: "bulk-unknown", message: "the record holds no store of this bulk" };
    this.#clearIn(copy, store, at);
    const tombed = new Set(rows.map((t) => keyOf(t.agent, t.session)));
    try {
      renderStores(
        this.input({
          ...copy,
          marks: this.marks.live().filter((m) => !tombed.has(keyOf(m.agent, m.session))),
          tombs: [
            ...this.marks.tombs(),
            ...rows.map((t) => ({ ...t, bulk, store: store.name, at })),
          ],
        }),
      );
      return undefined;
    } catch (error) {
      return { rule: "render", message: error instanceof Error ? error.message : String(error) };
    }
  }
}

interface Setup {
  marks?: SessionMarkFacts[];
  /** rosetta's listing of each store, by the store's name */
  listed?: Record<string, StoreSessionRow[]>;
  store?: (name: string) => Partial<StoreRow>;
  split?: boolean;
  legacy?: { state: "kept" | "serving"; bytes: number | null };
  /** a store's sessions are answered once this settles */
  hold?: Promise<void>;
  /** store folders rosetta lists that the record does not name (a retired store, HR-V4 2026-11-27) */
  extra?: StoreRow[];
  /** the delete door's refusal for a store, when it has one */
  deleteRefused?: (name: string) => Error | undefined;
  /** where History's bulks log */
  logger?: Logger;
}

/** Every event History's bulks log, by name: a refusal's log line is part of what it says. */
const logged = (events: string[]): Logger => {
  const logger: Logger = {
    child: () => logger,
    trace: (event) => void events.push(event),
    debug: (event) => void events.push(event),
    info: (event) => void events.push(event),
    warn: (event) => void events.push(event),
    error: (event) => void events.push(event),
    fatal: (event) => void events.push(event),
    isLevelEnabled: () => true,
  };
  return logger;
};

/** A clear's world: This Mac's claude ran here (r1, r2), a spark's run (s1), Work's session (w1), codex brought in. */
function world(setup: Setup = {}) {
  const log: string[] = [];
  const marks = new Marks(
    log,
    setup.marks ?? [
      mark(CLAUDE, "r1"),
      mark(CLAUDE, "r2"),
      mark(CLAUDE, "s1", { cwd: VELA, spark: "sp-vela0000000000aa" }),
      mark(CLAUDE, "w1", { set: "work" }),
    ],
  );
  const listed = setup.listed ?? {};
  const model = new Model(log, marks, () =>
    Object.fromEntries(Object.entries(listed).map(([name, rows]) => [name, rows.length])),
  );
  let settled = true;
  const live: Partial<Record<BulkId, string[]>> = {};
  const runs: LiveRunsPort = {
    settled: () => settled,
    liveIn: (bulk) => (live[bulk] ?? []).map((runtimeRunId) => ({ runtimeRunId })),
    stopIn: async () => {
      throw new Error("History's clears never stop a run");
    },
  };
  let legacy = setup.legacy ?? null;
  let extra = [...(setup.extra ?? [])];
  const client: StoreClientPort = {
    stores: async () => {
      log.push("stores");
      return {
        format: 2,
        stores: [
          ...model.record.stores.map((store) => ({
            name: store.name,
            state: "live" as const,
            named: true,
            sources: [],
            sessions: listed[store.name]?.length ?? 0,
            bytes: (listed[store.name]?.length ?? 0) * 1000,
            canonical_ready: true,
            ...setup.store?.(store.name),
          })),
          ...extra,
        ],
        legacy,
        split: setup.split ? { state: "running" } : null,
      };
    },
    storeSessions: async (name) => {
      log.push(`storeSessions ${name}`);
      await setup.hold;
      return listed[name] ?? [];
    },
    reloadEnrollment: async () => {
      throw new Error("the clears reload through the record's apply");
    },
    deleteStore: async (name) => {
      log.push(`deleteStore ${name}`);
      const refused = setup.deleteRefused?.(name);
      if (refused !== undefined) throw refused;
      const row = extra.find((each) => each.name === name);
      if (row !== undefined) {
        extra = extra.filter((each) => each !== row);
        return { deleted: name, sessions: row.sessions, bytes: row.bytes, removed: true };
      }
      const bytes = legacy?.bytes ?? null;
      legacy = null;
      return { deleted: name, sessions: 7, bytes, removed: true };
    },
  };
  const options: HistoryBulksOptions = {
    record: model,
    client,
    census: async () => [],
    sparks: () => [],
    homes: HOMES,
    marks,
    runs,
    now: () => new Date(AT),
    ...(setup.logger !== undefined ? { logger: setup.logger } : {}),
  };
  return {
    options,
    bulks: new HistoryBulks(options),
    log,
    marks,
    model,
    listed,
    setSettled: (value: boolean) => {
      settled = value;
    },
    setLive: (bulk: BulkId, ids: string[]) => {
      live[bulk] = ids;
    },
    refuseTry: () => {
      model.refuseTry = true;
    },
    /** what rosetta lists beyond the record's stores, set as it stands now (a store gone, or one being deleted) */
    setExtra: (rows: StoreRow[]) => {
      extra = [...rows];
    },
  };
}

/** A store folder rosetta lists that the record does not name: retired, served read-only, in no bulk. */
const retiredStore = (name: string, sessions: number, over: Partial<StoreRow> = {}): StoreRow => ({
  name,
  state: "retired",
  named: false,
  sources: [],
  sessions,
  bytes: sessions * 1000,
  canonical_ready: true,
  ...over,
});

const HERE = "here-claude-code";
const sourcesOf = (record: IndexEnrollmentRecordV2, name: string) =>
  record.stores.find((store) => store.name === name)?.sources;
const includes = (record: IndexEnrollmentRecordV2): string[] =>
  record.stores.flatMap((store) =>
    store.sources.flatMap((source) => source.include?.sessions ?? []),
  );
const refusedWith = async (work: Promise<unknown>) => {
  const error = await work.then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  expect(error).toBeInstanceOf(RpcCallError);
  const { kind, retryable, details } = error as RpcCallError;
  return { kind, retryable, details };
};

describe("managed History clear confirmations", () => {
  const stale = {
    kind: "PRECONDITION_FAILED",
    retryable: false,
    details: { reason: "stale-confirmation" },
  };
  const managed = (setup: Setup = {}) => {
    const w = world(setup);
    const state = { enrollment: "enrollment-1", attached: true };
    const options = {
      ...w.options,
      managed: {
        enrollment: () => state.enrollment,
        checkStorage: () => {
          if (!state.attached) throw new Error("vault detached");
        },
      },
    };
    return { ...w, state, options, legacy: w.bulks, bulks: new HistoryBulks(options) };
  };

  it("binds an opaque proof to the attached user, the reviewed scope and its generation", async () => {
    const w = managed({ listed: { "profile-work": [row(CC, "w1", { root: WORK.root })] } });
    const read = await w.bulks.list();
    const work = read.bulks.find((item) => item.id === "profile:work")?.clearToken;
    expect(work).toMatch(/^[a-f0-9]{64}$/);
    expect(read.bulks.find((item) => item.id === "sparks")?.clearToken).toBeUndefined();
    expect(read.clearAllToken).toBeTruthy();
    expect(await refusedWith(w.bulks.clear("profile:work"))).toEqual(stale);
    expect(await refusedWith(w.bulks.clear("out:codex", work))).toEqual(stale);
    expect(await refusedWith(w.bulks.clearAll(work))).toEqual(stale);
    expect(await refusedWith(w.legacy.clear("profile:work", work))).toEqual(stale);
    expect(await refusedWith(new HistoryBulks(w.options).clear("profile:work", work))).toEqual(
      stale,
    );
    expect(w.marks.tombs()).toHaveLength(0);
    await w.bulks.clear("profile:work", work);
    expect(w.marks.tombs().map((t) => t.session)).toEqual(["w1"]);
    expect(w.model.record.stores.map((s) => s.name)).toEqual(
      expect.arrayContaining(["profile-work-g2", HERE, "out-codex", "sparks"]),
    );
    expect(await refusedWith(w.bulks.clear("profile:work", work))).toEqual(stale);
    expect(await refusedWith(w.bulks.clearAll(read.clearAllToken))).toEqual(stale);
    expect(w.model.record.stores.map((s) => s.name)).toContain("profile-work-g2");
  });

  it.each(["attachment", "enrollment"])(
    "refuses %s changes while a clear plans, before the first tomb",
    async (change) => {
      for (const all of [false, true]) {
        let release = () => {};
        const hold = new Promise<void>((resolve) => {
          release = resolve;
        });
        const w = managed({ listed: { [HERE]: [row(CC, "r1")] }, hold });
        const read = await w.bulks.list();
        const token = read.bulks.find((item) => item.id === "ran:claude-code")?.clearToken;
        const clearing = all
          ? w.bulks.clearAll(read.clearAllToken)
          : w.bulks.clear("ran:claude-code", token);
        while (!w.log.some((call) => call.startsWith("storeSessions")))
          await new Promise((r) => setImmediate(r));
        if (change === "attachment") w.state.attached = false;
        else w.state.enrollment = "enrollment-2";
        release();
        expect(await refusedWith(clearing)).toEqual(stale);
        expect(w.marks.tombs()).toHaveLength(0);
        expect(w.log.filter((call) => /^(clear|deleteStore|apply)/.test(call))).toEqual([]);
      }
    },
  );

  it("requires a new all confirmation for a newly retired store, and still excludes Sparks", async () => {
    const w = managed();
    const read = await w.bulks.list();
    w.setExtra([retiredStore("profile-retired", 2)]);
    expect(await refusedWith(w.bulks.clearAll(read.clearAllToken))).toEqual(stale);
    expect(w.marks.tombs()).toHaveLength(0);
    const { clearAllToken } = await w.bulks.list();
    await w.bulks.clearAll(clearAllToken);
    expect(w.log).toContain("deleteStore profile-retired");
    expect(w.model.record.stores.map((s) => s.name)).toContain("sparks");
    expect(w.marks.isMarked(CLAUDE, "s1")).toBe(true);
  });

  it("checks the Sparks proof before stopping runs and rechecks before touching conversations", async () => {
    const w = managed();
    const { clearToken } = await w.bulks.sparks();
    const { clearAllToken } = await w.bulks.list();
    expect(clearToken).toMatch(/^[a-f0-9]{64}$/);
    let stopped = false;
    let committed = false;
    const clear = (token: string | undefined) =>
      w.bulks.sparksClear(async (steps) => {
        await steps.refuseUnready();
        stopped = true;
        w.state.attached = false;
        return steps.commit(AT, () => {
          committed = true;
        });
      }, token);
    expect(await refusedWith(clear(clearAllToken))).toEqual(stale);
    expect(stopped).toBe(false);
    expect(await refusedWith(clear(clearToken))).toEqual(stale);
    expect(stopped).toBe(true);
    expect(committed).toBe(false);
    expect(w.marks.tombs()).toHaveLength(0);
  });
});

describe("clearing a bulk: S15.7's order", () => {
  it("reads the stores, the store's sessions, tries the record, tombstones, clears, applies: in that order, and nothing else", async () => {
    const w = world({ listed: { [HERE]: [row(CC, "r1"), row(CC, "r2")] } });
    w.log.length = 0;
    const cleared = await w.bulks.clear(`ran:${CC}`);
    expect(w.log).toEqual([
      "stores",
      `storeSessions ${HERE}`,
      `wouldPublish ran:${CC} 2`,
      `tombstone ran:${CC} ${HERE} 2`,
      `clear ran:${CC}`,
      "apply",
    ]);
    // step 7: the reload's deleted row
    expect(cleared).toEqual({ sessions: 2, bytes: 2000 });
  });

  // HR-V4 (2026-11-27): in every other row the reload's deleted row says what step 3 listed, so an answer read from
  // step 3 alone passed; here the two differ
  it("step 7 answers the reload's deleted row, not what step 3 listed", async () => {
    const w = world({ listed: { [HERE]: [row(CC, "r1"), row(CC, "r2")] } });
    w.model.reloadAdds = 1;
    expect(await w.bulks.clear(`ran:${CC}`)).toEqual({ sessions: 3, bytes: 3001 });
  });

  it("a ran clear tombstones every listed row and every member, each with its store, and mints the next generation, which names neither", async () => {
    // r2 is marked and not yet listed by rosetta: a member, tombstoned all the same
    const w = world({ listed: { [HERE]: [row(CC, "r1")] } });
    await w.bulks.clear(`ran:${CC}`);
    expect(w.marks.tombs().map((t) => [t.agent, t.session, t.set, t.bulk, t.store])).toEqual([
      [CLAUDE, "r1", "native", `ran:${CC}`, HERE],
      [CLAUDE, "r2", "native", `ran:${CC}`, HERE],
    ]);
    expect(w.model.record.delete).toContain(HERE);
    expect(w.model.record.stores.map((store) => store.name)).not.toContain(HERE);
    expect(includes(w.model.record)).not.toContain("r1");
    expect(includes(w.model.record)).not.toContain("r2");
    // nothing is unfinished: the record no longer lists the store the tombs name
    expect(w.model.unfinished()).toEqual([]);
  });

  it("a row's kind is mapped to its catalog agent; a row no catalog row maps is cleared with no tomb", async () => {
    const w = world({ listed: { [HERE]: [row(CC, "r1"), row("no-such-kind", "z9")] } });
    await w.bulks.clear(`ran:${CC}`);
    expect(w.marks.tombs().map((t) => [t.agent, t.session])).toEqual([
      [CLAUDE, "r1"],
      [CLAUDE, "r2"],
    ]);
  });

  it("never tombstones a row the live marks place in another bulk: a spark's session still listed by This Mac's store stays the sparks' (I7)", async () => {
    const w = world({ listed: { [HERE]: [row(CC, "r1"), row(CC, "s1", { cwd: VELA })] } });
    const sparksBefore = sourcesOf(w.model.record, "sparks");
    await w.bulks.clear(`ran:${CC}`);
    expect(w.marks.tombs().map((t) => t.session)).toEqual(["r1", "r2"]);
    expect(w.marks.isMarked(CLAUDE, "s1")).toBe(true);
    expect(sourcesOf(w.model.record, "sparks")).toEqual(sparksBefore);
  });

  it("an outside clear writes no tomb, ends the bring-in, and answers what its store held", async () => {
    const w = world({ listed: { "out-codex": [row(CX, "o1"), row(CX, "o2"), row(CX, "o3")] } });
    // an outside bulk has no running rule: its sessions were never marked
    w.setLive("out:codex", ["r-9"]);
    w.log.length = 0;
    expect(await w.bulks.clear("out:codex")).toEqual({ sessions: 3, bytes: 3000 });
    expect(w.log).toEqual([
      "stores",
      "storeSessions out-codex",
      "wouldPublish out:codex 0",
      "clear out:codex",
      "apply",
    ]);
    expect(w.marks.tombs()).toEqual([]);
    expect(w.model.broughtIn.has(CX)).toBe(false);
    expect(w.model.record.stores.map((store) => store.name)).not.toContain("out-codex");
    expect(w.model.record.delete).toContain("out-codex");
  });

  it("a kept profile's clear tombstones what its store holds and its members, under its set, and the profile reads its root again from the next generation", async () => {
    const w = world({
      listed: {
        "profile-work": [row(CC, "w1", { root: WORK.root }), row(CC, "w0", { root: WORK.root })],
      },
    });
    await w.bulks.clear("profile:work");
    expect(w.marks.tombs().map((t) => [t.session, t.set, t.bulk, t.store])).toEqual([
      ["w1", "work", "profile:work", "profile-work"],
      ["w0", "work", "profile:work", "profile-work"],
    ]);
    const next = w.model.record.stores.find((store) => store.bulk?.of === "profile");
    expect(next?.name).toBe("profile-work-g2");
    expect(next?.sources[0]?.exclude?.sessions).toEqual(expect.arrayContaining(["w0", "w1"]));
  });

  it("refuses the Sparks bulk at History's door, PRECONDITION_FAILED sparks-bulk, and an unknown bulk NOT_FOUND; neither reads anything", async () => {
    const w = world();
    w.log.length = 0;
    expect(await refusedWith(w.bulks.clear("sparks"))).toEqual({
      kind: "PRECONDITION_FAILED",
      retryable: false,
      details: { reason: "sparks-bulk" },
    });
    expect((await refusedWith(w.bulks.clear("ran:codex"))).kind).toBe("NOT_FOUND");
    expect(w.log).toEqual([]);
  });
});

describe("a clear refused changes nothing (S15.7 step 2)", () => {
  const changedNothing = (w: ReturnType<typeof world>, tombs = 0) => {
    expect(
      w.log.filter((call) => /^(tombstone|clear|apply|endProfile|deleteStore)/.test(call)),
    ).toEqual([]);
    expect(w.marks.tombs()).toHaveLength(tombs);
    expect(w.model.record.stores.map((store) => store.name)).toContain(HERE);
  };

  it("while the store is reading: building, live not ready, or not listed at all", async () => {
    for (const over of [
      { state: "building" as const, canonical_ready: false },
      { state: "live" as const, canonical_ready: false },
      // rosetta lists no folder of that name yet: the record's store has not begun to read
      { name: "another-store" },
    ]) {
      const w = world({
        listed: { [HERE]: [row(CC, "r1")] },
        store: (name) => (name === HERE ? over : {}),
      });
      expect(await refusedWith(w.bulks.clear(`ran:${CC}`))).toEqual({
        kind: "UNAVAILABLE",
        retryable: true,
        details: { service: "index", state: "reading" },
      });
      changedNothing(w);
    }
  });

  it("while today's index is being split into stores", async () => {
    const w = world({ split: true });
    expect((await refusedWith(w.bulks.clear(`ran:${CC}`))).details).toEqual({
      service: "index",
      state: "splitting",
    });
    changedNothing(w);
  });

  it("`reading` while the runs are not settled: a held run is not live yet and would be tombstoned under it", async () => {
    const w = world();
    w.setSettled(false);
    expect((await refusedWith(w.bulks.clear(`ran:${CC}`))).details).toEqual({
      service: "index",
      state: "reading",
    });
    changedNothing(w);
  });

  it("`sessions-running` with remaining while a run of the bulk is live", async () => {
    const w = world();
    w.setLive(`ran:${CC}`, ["r-1", "r-2"]);
    expect(await refusedWith(w.bulks.clear(`ran:${CC}`))).toEqual({
      kind: "UNAVAILABLE",
      retryable: true,
      details: { service: "index", state: "sessions-running", remaining: 2 },
    });
    changedNothing(w);
  });

  // HR-V4 (2026-11-28): the running rule was read once, before step 3 awaited every page of the store (for "clear
  // all", of every store). A session of the bulk that started and was marked in that window was tombstoned under its
  // run, the clear answered done, and none of that run's later marks revived the tomb (Q31: such a clear is refused).
  it("`sessions-running` also for a run that goes live while step 3 reads the store: the rule is read again before the try, for one bulk and for all", async () => {
    for (const all of [false, true]) {
      let release = () => {};
      const hold = new Promise<void>((resolve) => {
        release = resolve;
      });
      const w = world({ listed: { [HERE]: [row(CC, "r1"), row(CC, "r2")] }, hold });
      const clearing = all ? w.bulks.clearAll() : w.bulks.clear(`ran:${CC}`);
      while (!w.log.some((call) => call.startsWith("storeSessions")))
        await new Promise((r) => setImmediate(r));
      // step 2 found nothing running; now a session of the bulk starts (the person, or a spark's crew) and is marked
      w.setLive(`ran:${CC}`, ["run-r9"]);
      w.marks.liveMarks = [...w.marks.liveMarks, mark(CLAUDE, "r9", { at: AT })];
      release();
      expect(await refusedWith(clearing), String(all)).toEqual({
        kind: "UNAVAILABLE",
        retryable: true,
        details: { service: "index", state: "sessions-running", remaining: 1 },
      });
      changedNothing(w);
      expect(
        w.log.some((call) => call.startsWith("wouldPublish")),
        String(all),
      ).toBe(false);
      expect(w.marks.isMarked(CLAUDE, "r9"), String(all)).toBe(true);
    }
  });

  it("`clear-failed` when the record it would publish is refused: no tomb is written (the ceiling, S15.7 as amended)", async () => {
    const w = world({ listed: { [HERE]: [row(CC, "r1")] } });
    w.refuseTry();
    expect((await refusedWith(w.bulks.clear(`ran:${CC}`))).details).toEqual({
      service: "index",
      state: "clear-failed",
    });
    expect(w.log.some((call) => call.startsWith("wouldPublish"))).toBe(true);
    changedNothing(w);
  });

  it("`clear-failed` when the tombs cannot be made durable: the record does not change", async () => {
    const w = world({ listed: { [HERE]: [row(CC, "r1")] } });
    w.marks.failTombs = true;
    expect((await refusedWith(w.bulks.clear(`ran:${CC}`))).details).toEqual({
      service: "index",
      state: "clear-failed",
    });
    expect(w.log.filter((call) => /^(clear|apply)/.test(call))).toEqual([]);
    expect(w.model.record.stores.map((store) => store.name)).toContain(HERE);
  });
});

// HR-V4 (2026-11-28; S15.7 as amended): the try's own refusals are states a person waits out
// (`not-read`: a source the bulk's store takes in by folder is not read now; `unseeded`: a lost record not seeded
// yet), `bulk-unknown` is the bulk's door's "unknown", and every other rule is the render's, a fault. Every refusal
// of the try answered `clear-failed` before.
describe("the try's answers (S15.7, as amended 2026-11-28)", () => {
  const answer = (rule: string) => ({ rule, message: `the try answered ${rule}` });
  const nothingMoved = (w: ReturnType<typeof world>, what: string) => {
    expect(
      w.log.filter((call) => /^(tombstone|clear|apply|endProfile|deleteStore)/.test(call)),
      what,
    ).toEqual([]);
    expect(w.marks.tombs(), what).toEqual([]);
    expect(
      w.model.record.stores.map((store) => store.name),
      what,
    ).toContain(HERE);
  };
  /** every warning History's bulks log, with its fields */
  const warnings = (into: { event: string; attrs: Record<string, unknown> }[]): Logger => {
    const logger: Logger = {
      child: () => logger,
      trace: () => {},
      debug: () => {},
      info: () => {},
      warn: (event, _message, attrs) => void into.push({ event, attrs: { ...attrs } }),
      error: () => {},
      fatal: () => {},
      isLevelEnabled: () => true,
    };
    return logger;
  };

  it("`not-read` and `unseeded` refuse reading, retryable: the record tried, then no tomb, no clear, no apply", async () => {
    for (const rule of ["not-read", "unseeded"]) {
      const w = world({ listed: { [HERE]: [row(CC, "r1")] } });
      w.model.tryAnswer = () => answer(rule);
      expect(await refusedWith(w.bulks.clear(`ran:${CC}`)), rule).toEqual({
        kind: "UNAVAILABLE",
        retryable: true,
        details: { service: "index", state: "reading" },
      });
      expect(
        w.log.filter((call) => call.startsWith("wouldPublish")),
        rule,
      ).toEqual([`wouldPublish ran:${CC} 2`]);
      nothingMoved(w, rule);
    }
  });

  it("`bulk-unknown` answers NOT_FOUND at the bulk's own door, changing nothing", async () => {
    const w = world({ listed: { [HERE]: [row(CC, "r1")] } });
    w.model.tryAnswer = () => answer("bulk-unknown");
    expect(await refusedWith(w.bulks.clear(`ran:${CC}`))).toEqual({
      kind: "NOT_FOUND",
      retryable: false,
      details: { bulk: `ran:${CC}` },
    });
    nothingMoved(w, "bulk-unknown");
  });

  it("a rule of the render's is a fault: clear-failed, its rule in the log line, changing nothing", async () => {
    const said: { event: string; attrs: Record<string, unknown> }[] = [];
    const w = world({ listed: { [HERE]: [row(CC, "r1")] }, logger: warnings(said) });
    w.model.tryAnswer = () => answer("I7");
    expect(await refusedWith(w.bulks.clear(`ran:${CC}`))).toEqual({
      kind: "UNAVAILABLE",
      retryable: true,
      details: { service: "index", state: "clear-failed" },
    });
    expect(said.find((line) => line.event === "fieldd.history.clear_failed")?.attrs).toMatchObject({
      rule: "I7",
    });
    nothingMoved(w, "I7");
  });

  it("“clear all” is refused whole by the first bulk refused, with that bulk's answer: `bulk-unknown` there is reading, and nothing is deleted, the retired stores and the remnant included", async () => {
    // "clear all" tries its bulks in the record's order: Work's, This Mac's, the outside one
    for (const [answers, state] of [
      [{ "out:codex": "not-read" }, "reading"],
      [{ "profile:work": "bulk-unknown" }, "reading"],
      [{ [`ran:${CC}`]: "not-read", "out:codex": "I7" }, "reading"],
      [{ [`ran:${CC}`]: "I7", "out:codex": "not-read" }, "clear-failed"],
    ] as const) {
      const what = JSON.stringify(answers);
      const w = world({
        listed: { [HERE]: [row(CC, "r1")], "out-codex": [row(CX, "o1")] },
        legacy: { state: "kept", bytes: 5000 },
        extra: [retiredStore("out-lost", 4)],
      });
      w.model.tryAnswer = (bulk) => {
        const rule = (answers as Partial<Record<string, string>>)[bulk];
        return rule === undefined ? undefined : answer(rule);
      };
      expect(await refusedWith(w.bulks.clearAll()), what).toEqual({
        kind: "UNAVAILABLE",
        retryable: true,
        details: { service: "index", state },
      });
      nothingMoved(w, what);
      const after = await w.bulks.list();
      expect(after.retired, what).toEqual({ stores: 1, bytes: 4000 });
      expect(after.legacy, what).toBeTruthy();
    }
  });
});

// Changed in the open (HR-V4, 2026-11-28; S16 items 2, 3 and 8 as amended): a clear that is
// committed (its tombs durable) and does not finish answered `clear-failed`, and the window then said "Couldn't
// clear. Nothing was removed." while the sessions were already out of History's reach. It answers `clearing`, not
// retryable: I8 finishes it, and the bulk's row reads `clearing` until then.
const CLEARING = {
  kind: "UNAVAILABLE",
  retryable: false,
  details: { service: "index", state: "clearing" },
} as const;

describe("a clear that began is finished (S15.3 I8)", () => {
  it("dies after step 4: the tombs stand, the clear answers clearing, finishInterrupted() finishes it once, and is not run twice", async () => {
    const w = world({ listed: { [HERE]: [row(CC, "r1")] } });
    w.model.failClear = true;
    expect(await refusedWith(w.bulks.clear(`ran:${CC}`))).toEqual(CLEARING);
    // committed: the tombs name a store the record still lists
    expect(w.model.unfinished()).toEqual([{ bulk: `ran:${CC}`, store: HERE }]);
    expect((await w.bulks.list()).bulks.find((bulk) => bulk.id === `ran:${CC}`)?.state).toBe(
      "clearing",
    );
    w.model.failClear = false;
    w.log.length = 0;
    expect(await w.bulks.finishInterrupted()).toEqual([{ bulk: `ran:${CC}`, store: HERE }]);
    expect(w.log).toEqual([`clear ran:${CC}`, "apply"]);
    expect(w.model.record.stores.map((store) => store.name)).not.toContain(HERE);
    expect(includes(w.model.record)).not.toContain("r1");
    w.log.length = 0;
    expect(await w.bulks.finishInterrupted()).toEqual([]);
    expect(w.log).toEqual([]);
  });

  it("a record rosetta refused, or one that could not be written, after the tombs: the clear answers clearing, never clear-failed, and is I8's", async () => {
    for (const answer of ["rolled-back", "throw"] as const) {
      const w = world({ listed: { [HERE]: [row(CC, "r1")] } });
      w.model.answer = answer;
      expect(await refusedWith(w.bulks.clear(`ran:${CC}`)), answer).toEqual(CLEARING);
      expect(
        (await w.bulks.list()).bulks.find((bulk) => bulk.id === `ran:${CC}`)?.state,
        answer,
      ).toBe("clearing");
      expect(
        w.marks.tombs().map((t) => t.store),
        answer,
      ).toEqual([HERE, HERE]);
    }
  });

  // HR-V4 (2026-11-28): an outside bulk writes no tomb (S15.7 step 4), so I8 never sees its clear: what the record's
  // model holds (the bring-in ended, the store in `delete`) reaches rosetta with the next publish, whoever makes it.
  it("an outside bulk's clear whose record could not be published wrote no tomb: answered clearing, nothing is unfinished and its row reads kept; the next publish carries it", async () => {
    const events: string[] = [];
    const w = world({ listed: { "out-codex": [row(CX, "o1")] }, logger: logged(events) });
    w.model.answer = "throw";
    expect(await refusedWith(w.bulks.clear("out:codex"))).toEqual(CLEARING);
    // logged as what it is: no tomb stands, and the next publish carries it
    expect(events).toContain("fieldd.history.clear_unpublished");
    expect(events).not.toContain("fieldd.history.clear_unfinished");
    expect(w.marks.tombs()).toEqual([]);
    expect(w.model.unfinished()).toEqual([]);
    expect(w.bulks.clearing("out:codex")).toBe(false);
    expect((await w.bulks.list()).bulks.find((bulk) => bulk.id === "out:codex")?.state).toBe(
      "kept",
    );
    expect(await w.bulks.finishInterrupted()).toEqual([]);
    // the model ended the bring-in already; the next publish, by any path, takes the store out of the record
    expect(w.model.broughtIn.has(CX)).toBe(false);
    w.model.answer = "applied";
    await w.model.apply();
    expect(w.model.record.stores.map((store) => store.name)).not.toContain("out-codex");
    expect(w.model.record.delete).toContain("out-codex");
  });

  // HR-V4 (2026-11-27): the road a record that rolls back with the file takes. Its model still names the old store,
  // so I8 clears the bulk a second time, and that second clear adds nothing to the first.
  it("a clear whose record rosetta refused, or that could not be written, is finished by I8 over the same model: one generation on, the old name in `delete` once", async () => {
    for (const answer of ["rolled-back", "throw"] as const) {
      const w = world({ listed: { [HERE]: [row(CC, "r1")] } });
      w.model.answer = answer;
      await refusedWith(w.bulks.clear(`ran:${CC}`));
      expect(w.model.unfinished(), answer).toEqual([{ bulk: `ran:${CC}`, store: HERE }]);
      w.model.answer = "applied";
      w.log.length = 0;
      expect(await w.bulks.finishInterrupted(), answer).toEqual([
        { bulk: `ran:${CC}`, store: HERE },
      ]);
      expect(w.log, answer).toEqual([`clear ran:${CC}`, "apply"]);
      const names = w.model.record.stores.map((store) => store.name);
      expect(names, answer).toContain(`${HERE}-g2`);
      expect(names, answer).not.toContain(HERE);
      expect(names, answer).not.toContain(`${HERE}-g3`);
      expect(
        (w.model.record.delete ?? []).filter((name) => name === HERE),
        answer,
      ).toEqual([HERE]);
      expect(includes(w.model.record), answer).not.toContain("r1");
      expect(await w.bulks.finishInterrupted(), answer).toEqual([]);
    }
  });

  it("a record published and not yet applied (deferred, restarting) answers from what step 3 read", async () => {
    for (const answer of ["deferred", "restarting"] as const) {
      const w = world({ listed: { [HERE]: [row(CC, "r1"), row(CC, "r2"), row(CC, "r3")] } });
      w.model.answer = answer;
      expect(await w.bulks.clear(`ran:${CC}`), answer).toEqual({ sessions: 3, bytes: 3000 });
    }
  });

  it("a clear the model already holds and rosetta never applied is finished by the publish alone, never cleared twice", async () => {
    const log: string[] = [];
    const record: BulkRecordPort = {
      // the model moved the bulk on to its next generation; the last record rosetta took still lists the old store
      bulks: () => [{ id: `ran:${CC}`, store: `${HERE}-g2`, kind: CC }],
      unfinished: () => [{ bulk: `ran:${CC}`, store: HERE }],
      clear: () => {
        throw new Error("cleared twice");
      },
      apply: async () => {
        log.push("apply");
        return { state: "deferred" };
      },
      bringIn: () => false,
      endProfile: () => ({ deleting: null }),
      members: () => [],
      wouldPublish: () => undefined,
      written: () => true,
    };
    const w = world();
    const bulks = new HistoryBulks({
      record,
      client: { ...({} as StoreClientPort) },
      census: async () => [],
      sparks: () => [],
      homes: HOMES,
      marks: w.marks,
      runs: {
        settled: () => true,
        liveIn: () => [],
        stopIn: async () => ({ stopped: 0, remaining: 0, left: [] }),
      },
      now: () => new Date(AT),
    });
    expect(await bulks.finishInterrupted()).toEqual([{ bulk: `ran:${CC}`, store: HERE }]);
    expect(log).toEqual(["apply"]);
  });

  // HR-V4 (2026-11-28): the finish's two publishes that did not reach
  // rosetta. A rolled-back one already answered nothing finished, with no row; one that threw was answered finished.
  it("I8 whose own publish rosetta refuses, or that could not be written, answers nothing finished and says so; the next ready finishes it", async () => {
    for (const answer of ["rolled-back", "throw"] as const) {
      const events: string[] = [];
      const w = world({ listed: { [HERE]: [row(CC, "r1")] }, logger: logged(events) });
      w.model.failClear = true;
      await refusedWith(w.bulks.clear(`ran:${CC}`));
      w.model.failClear = false;
      w.model.answer = answer;
      events.length = 0;
      expect(await w.bulks.finishInterrupted(), answer).toEqual([]);
      expect(events, answer).not.toContain("fieldd.history.unfinished_finished");
      expect(w.model.unfinished(), answer).toEqual([{ bulk: `ran:${CC}`, store: HERE }]);
      w.model.answer = "applied";
      expect(await w.bulks.finishInterrupted(), answer).toEqual([
        { bulk: `ran:${CC}`, store: HERE },
      ]);
      expect(events, answer).toContain("fieldd.history.unfinished_finished");
    }
  });

  it("nothing unfinished: finishInterrupted() does nothing", async () => {
    const w = world();
    w.log.length = 0;
    expect(await w.bulks.finishInterrupted()).toEqual([]);
    expect(w.log).toEqual([]);
  });
});

describe("one clear at a time", () => {
  it("two asks for one bulk join one clear; a clear of another bulk waits for it, never interleaved", async () => {
    const w = world({ listed: { [HERE]: [row(CC, "r1")], "out-codex": [row(CX, "o1")] } });
    w.log.length = 0;
    const [a, b, c] = await Promise.all([
      w.bulks.clear(`ran:${CC}`),
      w.bulks.clear(`ran:${CC}`),
      w.bulks.clear("out:codex"),
    ]);
    expect(a).toEqual(b);
    expect(c).toEqual({ sessions: 1, bytes: 1000 });
    expect(w.log.filter((call) => call.startsWith("tombstone"))).toHaveLength(1);
    expect(w.log.filter((call) => call === "apply")).toHaveLength(2);
    // the first clear's calls all come before the second's
    expect(w.log.indexOf("apply")).toBeLessThan(w.log.indexOf("storeSessions out-codex"));
  });
});

describe("no clear of History touches the sparks' store (S15.3 I7)", () => {
  it("a ran, an outside and a kept profile's clear, a profile ended either way, and all at once: its sources and ids stay, and no tomb is the sparks'", async () => {
    const acts: [string, (w: ReturnType<typeof world>) => Promise<unknown>][] = [
      ["ran", (w) => w.bulks.clear(`ran:${CC}`)],
      ["out", (w) => w.bulks.clear("out:codex")],
      ["profile", (w) => w.bulks.clear("profile:work")],
      ["end, clear", (w) => w.bulks.endProfile("work", "clear")],
      ["end, keep", (w) => w.bulks.endProfile("work", "keep")],
      ["all", (w) => w.bulks.clearAll()],
    ];
    for (const [name, act] of acts) {
      const sparkRow = row(CC, "s1", { cwd: VELA });
      const w = world({
        listed: {
          [HERE]: [row(CC, "r1"), sparkRow],
          "profile-work": [row(CC, "w1", { root: WORK.root }), { ...sparkRow, root: WORK.root }],
          "out-codex": [row(CX, "o1")],
          sparks: [sparkRow],
        },
      });
      const before = w.model.record.stores.find((store) => store.name === "sparks");
      await act(w);
      expect(
        w.model.record.stores.find((store) => store.name === "sparks"),
        name,
      ).toEqual(before);
      expect(
        w.marks.tombs().filter((t) => t.bulk === "sparks" || t.session === "s1"),
        name,
      ).toEqual([]);
      expect(
        w.log.some((call) => /^(clear|storeSessions|tombstone).*sparks/.test(call)),
        name,
      ).toBe(false);
    }
  });
});

describe("index.clear: every bulk but the sparks' (S16 item 3)", () => {
  it("clears ran, outside and profile bulks in one record and one reload, each tomb its own bulk's, the sparks' store as it was, then the remnant", async () => {
    const w = world({
      listed: {
        [HERE]: [row(CC, "r1"), row(CC, "s1", { cwd: VELA })],
        "out-codex": [row(CX, "o1")],
        "profile-work": [row(CC, "w1", { root: WORK.root })],
        sparks: [row(CC, "s1", { cwd: VELA })],
      },
      legacy: { state: "kept", bytes: 5000 },
    });
    const sparksBefore = sourcesOf(w.model.record, "sparks");
    w.log.length = 0;
    const cleared = await w.bulks.clearAll();
    expect(
      w.log.filter((call) => /^(wouldPublish|tombstone|clear|apply|deleteStore)/.test(call)),
    ).toEqual([
      // each bulk is tried with the rows of every bulk the clear clears (w1, r1, r2): tombs of one kind add up
      "wouldPublish profile:work 3",
      `wouldPublish ran:${CC} 3`,
      "wouldPublish out:codex 3",
      "tombstone profile:work profile-work 1",
      `tombstone ran:${CC} ${HERE} 2`,
      "clear profile:work",
      `clear ran:${CC}`,
      "clear out:codex",
      "apply",
      "deleteStore _legacy",
    ]);
    expect(w.log.some((call) => call.includes("sparks"))).toBe(false);
    expect(w.marks.tombs().map((t) => [t.session, t.bulk])).toEqual([
      ["w1", "profile:work"],
      ["r1", `ran:${CC}`],
      ["r2", `ran:${CC}`],
    ]);
    expect(w.marks.isMarked(CLAUDE, "s1")).toBe(true);
    expect(sourcesOf(w.model.record, "sparks")).toEqual(sparksBefore);
    expect(w.model.broughtIn.size).toBe(0);
    // profile 1 + ran 2 + outside 1, the remnant's 7, and their bytes
    expect(cleared).toEqual({ sessions: 11, bytes: 1000 + 2000 + 1000 + 5000 });
  });

  it("is refused whole: a store reading, a split, the runs unsettled, a run live in any ran or profile bulk", async () => {
    const reading = world({ store: (name) => (name === "out-codex" ? { state: "building" } : {}) });
    expect((await refusedWith(reading.bulks.clearAll())).details).toEqual({
      service: "index",
      state: "reading",
    });
    const splitting = world({ split: true });
    expect((await refusedWith(splitting.bulks.clearAll())).details).toEqual({
      service: "index",
      state: "splitting",
    });
    const unsettled = world();
    unsettled.setSettled(false);
    expect((await refusedWith(unsettled.bulks.clearAll())).details).toEqual({
      service: "index",
      state: "reading",
    });
    const running = world();
    running.setLive(`ran:${CC}`, ["a"]);
    running.setLive("profile:work", ["b", "c"]);
    running.setLive("sparks", ["d"]);
    expect((await refusedWith(running.bulks.clearAll())).details).toEqual({
      service: "index",
      state: "sessions-running",
      remaining: 3,
    });
    for (const w of [reading, splitting, unsettled, running])
      expect(w.log.filter((call) => /^(tombstone|clear|apply|deleteStore)/.test(call))).toEqual([]);
  });

  // HR-V4 (2026-11-27): the first bulk's tombs are durable when the second's fail, so the clear is committed and I8
  // finishes that bulk; it was logged as a clear that changed nothing
  it("a later bulk's tombs that fail after an earlier bulk's are durable: clearing, logged as committed, and I8 finishes the earlier bulk", async () => {
    const events: string[] = [];
    const w = world({
      listed: { [HERE]: [row(CC, "r1")], "profile-work": [row(CC, "w1", { root: WORK.root })] },
      logger: logged(events),
    });
    w.marks.failTombsOn = 2;
    expect(await refusedWith(w.bulks.clearAll())).toEqual(CLEARING);
    expect(w.marks.tombs().map((t) => [t.session, t.bulk])).toEqual([["w1", "profile:work"]]);
    expect(events).toContain("fieldd.history.clear_unfinished");
    expect(events).not.toContain("fieldd.history.clear_failed");
    expect(w.model.unfinished()).toEqual([{ bulk: "profile:work", store: "profile-work" }]);
    expect(await w.bulks.finishInterrupted()).toEqual([
      { bulk: "profile:work", store: "profile-work" },
    ]);
  });

  it("is tried with every bulk's rows together: two bulks whose tombs pass the bound alone and not together refuse clear-failed, with no tomb, clear or apply", async () => {
    const w = world({
      listed: { [HERE]: [row(CC, "r1")], "profile-work": [row(CC, "w1", { root: WORK.root })] },
    });
    // claude's tombs: ran r1 and r2 (2), Work's w1 (1); each alone is within 2, together 3 are not
    w.model.tombBound = 2;
    const tried = (bulk: BulkId, sessions: string[]) =>
      w.model.wouldPublish(
        bulk,
        sessions.map((session) => ({ agent: CLAUDE, session })),
        AT,
      );
    expect(tried(`ran:${CC}`, ["r1", "r2"])).toBe(undefined);
    expect(tried("profile:work", ["w1"])).toBe(undefined);
    expect(tried(`ran:${CC}`, ["r1", "r2", "w1"])?.rule).toBe("bounds");
    w.log.length = 0;
    expect(await refusedWith(w.bulks.clearAll())).toEqual({
      kind: "UNAVAILABLE",
      retryable: true,
      details: { service: "index", state: "clear-failed" },
    });
    expect(w.log.filter((call) => /^(tombstone|clear|apply|deleteStore)/.test(call))).toEqual([]);
    expect(w.marks.tombs()).toEqual([]);
    expect(w.model.record.stores.map((store) => store.name)).toEqual(
      expect.arrayContaining([HERE, "profile-work"]),
    );
  });
});

// HR-V4 (2026-11-27; S16 item 3 as amended): a lost record leaves an outside store, and the store of a profile deleted
// with its history kept, retired in rosetta's list and in no bulk. "Clear all" answered done while such a store's
// sessions stayed listed and readable; now it deletes each through the delete door, as it deletes the remnant.
describe("index.clear also removes the retired stores no bulk names (S16 item 3, as amended)", () => {
  it("deletes each through the delete door after the bulks and the remnant, with no tomb, its figures in `cleared`; the next index.bulks answers `retired: null`", async () => {
    const w = world({
      listed: { [HERE]: [row(CC, "r1")], "out-codex": [row(CX, "o1")] },
      legacy: { state: "kept", bytes: 5000 },
      extra: [retiredStore("out-lost", 4), retiredStore("profile-old", 2)],
    });
    expect((await w.bulks.list()).retired).toEqual({ stores: 2, bytes: 6000 });
    w.log.length = 0;
    const cleared = await w.bulks.clearAll();
    expect(w.log.filter((call) => /^(tombstone|clear|apply|deleteStore)/.test(call))).toEqual([
      "tombstone profile:work profile-work 1",
      `tombstone ran:${CC} ${HERE} 2`,
      "clear profile:work",
      `clear ran:${CC}`,
      "clear out:codex",
      "apply",
      "deleteStore _legacy",
      "deleteStore out-lost",
      "deleteStore profile-old",
    ]);
    // no tomb names a retired store: an outside store's sessions were never marked, a deleted profile's root is gone
    expect(w.marks.tombs().map((t) => t.store)).toEqual(["profile-work", HERE, HERE]);
    // ran 1 + outside 1 + profile 0, the remnant's 7, the retired stores' 4 and 2, and their bytes
    expect(cleared).toEqual({ sessions: 2 + 7 + 4 + 2, bytes: 1000 + 1000 + 5000 + 4000 + 2000 });
    const after = await w.bulks.list();
    expect(after.retired).toBeNull();
    // the sparks' store is no retired store's business
    expect(
      w.log.some((call) => /^(clear|storeSessions|tombstone|deleteStore).*sparks/.test(call)),
    ).toBe(false);
  });

  // HR-V4 (2026-11-28): a retired store deleted through the door keeps no
  // generation. The record is not touched, so a later bring-in composes the same name again; no tomb names it (none
  // is written for a retired store, nor for an outside bulk), so that bulk is no clear left unfinished.
  it("a retired outside store it deleted keeps no generation: bringing that kind in again publishes the same name, no tomb names it, and nothing reads it as unfinished", async () => {
    const lost = storeName("out", CC, 1);
    const w = world({ listed: { [HERE]: [row(CC, "r1")] }, extra: [retiredStore(lost, 4)] });
    expect(w.model.bulks().map((def) => def.store)).not.toContain(lost);
    await w.bulks.clearAll();
    expect(w.log).toContain(`deleteStore ${lost}`);
    expect(w.model.record.delete ?? []).not.toContain(lost);
    // Claude Code's history from outside is brought in again, and the record published
    w.model.broughtIn = new Map([...w.model.broughtIn, [CC, AT]]);
    await w.model.apply();
    const store = w.model.record.stores.find(
      (each) => each.bulk?.of === "outside" && each.bulk.kind === CC,
    );
    expect(store?.name).toBe(lost);
    expect(w.marks.tombs().some((tomb) => tomb.store === lost)).toBe(false);
    expect(w.model.unfinished()).toEqual([]);
    expect(w.bulks.clearing(`out:${CC}`)).toBe(false);
    expect((await w.bulks.list()).bulks.find((bulk) => bulk.id === `out:${CC}`)?.state).toBe(
      "kept",
    );
  });

  it("with no bulk to clear, the retired stores still go; a bulk's own store read retired, and rosetta's own names, are never deleted so", async () => {
    const log: string[] = [];
    let listed: StoreRow[] = [
      // the sparks' store is the Sparks bulk's, whatever rosetta reads it as: "clear all" never touches it (I7)
      retiredStore("sparks", 3, { named: true }),
      retiredStore("_home", 1),
      retiredStore("out-lost", 4),
    ];
    const record: BulkRecordPort = {
      bulks: () => [{ id: "sparks", store: "sparks" }],
      unfinished: () => [],
      clear: () => {
        throw new Error("a bulk was cleared");
      },
      apply: async () => {
        throw new Error("a record was published");
      },
      bringIn: () => false,
      endProfile: () => ({ deleting: null }),
      members: () => [],
      wouldPublish: () => undefined,
      written: () => true,
    };
    const w = world();
    const bulks = new HistoryBulks({
      record,
      client: {
        stores: async () => ({ format: 2, stores: listed, legacy: null, split: null }),
        storeSessions: async () => [],
        reloadEnrollment: async () => {
          throw new Error("reloaded outside the record");
        },
        deleteStore: async (name) => {
          log.push(`deleteStore ${name}`);
          const gone = listed.find((each) => each.name === name);
          listed = listed.filter((each) => each !== gone);
          return {
            deleted: name,
            sessions: gone?.sessions ?? 0,
            bytes: gone?.bytes ?? null,
            removed: true,
          };
        },
      },
      census: async () => [],
      sparks: () => [],
      homes: HOMES,
      marks: w.marks,
      runs: {
        settled: () => true,
        liveIn: () => [],
        stopIn: async () => ({ stopped: 0, remaining: 0, left: [] }),
      },
      now: () => new Date(AT),
    });
    expect(await bulks.clearAll()).toEqual({ sessions: 4, bytes: 4000 });
    expect(log).toEqual(["deleteStore out-lost"]);
    expect((await bulks.list()).retired).toBeNull();
  });

  it("a retired store already gone, or already being deleted, is not a failure; one the door will not delete stays, counted, and the clear still answers", async () => {
    const events: string[] = [];
    const w = world({
      listed: { [HERE]: [row(CC, "r1")] },
      extra: [
        retiredStore("out-gone", 4),
        retiredStore("out-going", 2),
        retiredStore("out-stuck", 9),
      ],
      deleteRefused: (name) => {
        // by the time the door is asked, one folder is gone and one reads `deleting`: the door refuses both, and
        // both left History with this clear; the third it will not delete now
        w.setExtra([
          retiredStore("out-going", 2, { state: "deleting" }),
          retiredStore("out-stuck", 9),
        ]);
        return new Error(name === "out-stuck" ? "503: the daemon is busy" : "404: no such store");
      },
      logger: logged(events),
    });
    w.log.length = 0;
    const cleared = await w.bulks.clearAll();
    expect(w.log.filter((call) => call.startsWith("deleteStore"))).toEqual([
      "deleteStore out-gone",
      "deleteStore out-going",
      "deleteStore out-stuck",
    ]);
    // ran 1 (and r2's tomb), the two that were already on their way out as rosetta listed them; the stuck one not
    expect(cleared).toEqual({ sessions: 1 + 4 + 2, bytes: 1000 + 4000 + 2000 });
    expect(events.filter((event) => event === "fieldd.history.retired_kept")).toHaveLength(1);
    expect((await w.bulks.list()).retired).toEqual({ stores: 1, bytes: 9000 });
  });

  it("a clear refused, or committed and not published, deletes no retired store", async () => {
    const extra = [retiredStore("out-lost", 4)];
    const running = world({ extra });
    running.setLive(`ran:${CC}`, ["a"]);
    expect((await refusedWith(running.bulks.clearAll())).details).toEqual({
      service: "index",
      state: "sessions-running",
      remaining: 1,
    });
    const splitting = world({ extra, split: true });
    expect((await refusedWith(splitting.bulks.clearAll())).details).toEqual({
      service: "index",
      state: "splitting",
    });
    const unpublished = world({ extra, listed: { [HERE]: [row(CC, "r1")] } });
    unpublished.model.answer = "rolled-back";
    // committed and not published: clearing (changed in the open, HR-V4 2026-11-28)
    expect(await refusedWith(unpublished.bulks.clearAll())).toEqual(CLEARING);
    for (const w of [running, splitting, unpublished]) {
      expect(w.log.filter((call) => call.startsWith("deleteStore"))).toEqual([]);
      expect((await w.bulks.list()).retired).toEqual({ stores: 1, bytes: 4000 });
    }
  });

  // HR-V4 (2026-11-28): while a lost record is not yet written again, the record names no bulk and rosetta, running on
  // a record that names no store, lists EVERY store folder as retired: the sparks' store, This Mac's, each profile's.
  // "Clear all" took them for stores no bulk names and deleted each through the door with no tomb, the sparks' store
  // among them (I7), and answered done; the record's first publish then named This Mac's store again with every live
  // mark in it, and the sessions answered as cleared were read back.
  it("a lost record not yet written (no bulk named, every store read retired): refused reading, nothing deleted and no tomb; with nothing listed retired a record that names no bulk is only an empty History", async () => {
    const log: string[] = [];
    let listed: StoreRow[] = [
      retiredStore("sparks", 3),
      retiredStore(HERE, 2),
      retiredStore("profile-work", 1),
    ];
    const record: BulkRecordPort = {
      // as the record's model answers while the record it last wrote is none
      bulks: () => [],
      unfinished: () => [],
      clear: () => {
        throw new Error("a bulk was cleared");
      },
      apply: async () => {
        throw new Error("a record was published");
      },
      bringIn: () => false,
      endProfile: () => ({ deleting: null }),
      members: () => [],
      wouldPublish: () => ({ rule: "unseeded", message: "the record was lost and is not seeded" }),
      written: () => false,
    };
    const w = world();
    const bulks = new HistoryBulks({
      record,
      client: {
        stores: async () => ({ format: 2, stores: listed, legacy: null, split: null }),
        storeSessions: async () => [],
        reloadEnrollment: async () => {
          throw new Error("reloaded outside the record");
        },
        deleteStore: async (name) => {
          log.push(`deleteStore ${name}`);
          const gone = listed.find((each) => each.name === name);
          listed = listed.filter((each) => each !== gone);
          return {
            deleted: name,
            sessions: gone?.sessions ?? 0,
            bytes: gone?.bytes ?? null,
            removed: true,
          };
        },
      },
      census: async () => [],
      sparks: () => [],
      homes: HOMES,
      marks: w.marks,
      runs: {
        settled: () => true,
        liveIn: () => [],
        stopIn: async () => ({ stopped: 0, remaining: 0, left: [] }),
      },
      now: () => new Date(AT),
    });
    // the window's page: the sparks' store is not a store "no bulk names", and the Sparks bulk does not read as
    // keeping nothing while a store of its name is served
    const before = await bulks.list();
    expect(before.bulks.find((bulk) => bulk.id === "sparks")).toMatchObject({
      state: "unavailable",
      sessions: null,
      bytes: null,
    });
    expect(before.retired).toEqual({ stores: 2, bytes: 3000 });
    expect(before.keptBytes).toBeNull();
    expect(await refusedWith(bulks.clearAll())).toEqual({
      kind: "UNAVAILABLE",
      retryable: true,
      details: { service: "index", state: "reading" },
    });
    expect(log).toEqual([]);
    expect(w.marks.tombs()).toEqual([]);
    expect(listed.map((each) => each.name)).toEqual(["sparks", HERE, "profile-work"]);
    // the sparks' store alone still listed so: the same window, the same refusal
    listed = [retiredStore("sparks", 3)];
    expect((await refusedWith(bulks.clearAll())).details).toEqual({
      service: "index",
      state: "reading",
    });
    expect(log).toEqual([]);
    // HR-V4 (vh-6, 2026-11-28; §Q3 item 5) — changed in the open: the window is read by `written()`, never by its
    // look. A record not written again refuses even over a History that lists nothing retired (it answered "nothing
    // to clear" by the look before); the next row holds the other side, a written record that names no bulk.
    listed = [];
    expect((await refusedWith(bulks.clearAll())).details).toEqual({
      service: "index",
      state: "reading",
    });
    expect(log).toEqual([]);
  });

  // HR-V4 (vh-6, 2026-11-28; settle-4 AFTER vf-doors.1 row 2) — a WRITTEN record that names no bulk beside a retired
  // store is no lost record's window: "clear all" deletes that store through the door, with no tomb. The interim
  // (the window by its look) refused it `reading` for good.
  it("a written record that names no bulk beside a retired store: clear all deletes it, no tomb; written() false refuses", async () => {
    const log: string[] = [];
    let listed: StoreRow[] = [retiredStore("out-codex", 2)];
    let written = true;
    const record: BulkRecordPort = {
      bulks: () => [],
      unfinished: () => [],
      clear: () => {
        throw new Error("a bulk was cleared");
      },
      apply: async () => {
        throw new Error("a record was published");
      },
      bringIn: () => false,
      endProfile: () => ({ deleting: null }),
      members: () => [],
      wouldPublish: () => undefined,
      written: () => written,
    };
    const w = world();
    const bulks = new HistoryBulks({
      record,
      client: {
        stores: async () => ({ format: 2, stores: listed, legacy: null, split: null }),
        storeSessions: async () => [],
        reloadEnrollment: async () => {
          throw new Error("reloaded outside the record");
        },
        deleteStore: async (name) => {
          log.push(`deleteStore ${name}`);
          const gone = listed.find((each) => each.name === name);
          listed = listed.filter((each) => each !== gone);
          return {
            deleted: name,
            sessions: gone?.sessions ?? 0,
            bytes: gone?.bytes ?? null,
            removed: true,
          };
        },
      },
      census: async () => [],
      sparks: () => [],
      homes: HOMES,
      marks: w.marks,
      runs: {
        settled: () => true,
        liveIn: () => [],
        stopIn: async () => ({ stopped: 0, remaining: 0, left: [] }),
      },
      now: () => new Date(AT),
    });
    written = false;
    expect((await refusedWith(bulks.clearAll())).details).toEqual({
      service: "index",
      state: "reading",
    });
    expect(log).toEqual([]);
    written = true;
    const cleared = await bulks.clearAll();
    expect(log).toEqual(["deleteStore out-codex"]);
    expect(cleared.sessions).toBe(2);
    expect(w.marks.tombs()).toEqual([]);
    expect((await bulks.list()).retired).toBeNull();
  });

  it("a store by the sparks' name, at any generation, is never a retired store no bulk names, whatever the record names: not counted, not deleted; a name that only looks like one is", async () => {
    // a record that names This Mac's, Work's and the outside store, and no Sparks bulk (no spark's session is marked)
    const w = world({
      marks: [mark(CLAUDE, "r1"), mark(CLAUDE, "w1", { set: "work" })],
      listed: { [HERE]: [row(CC, "r1")] },
      extra: [
        retiredStore("sparks", 3),
        retiredStore("sparks-g2", 5),
        retiredStore("sparks-g12", 7),
        // no generation of the sparks' store is named so: these are stores no bulk names
        retiredStore("sparks-old", 1),
        retiredStore("sparks-g02", 1),
        retiredStore("out-lost", 4),
      ],
    });
    expect(w.model.bulks().map((def) => def.id)).not.toContain("sparks");
    const before = await w.bulks.list();
    expect(before.retired).toEqual({ stores: 3, bytes: 6000 });
    // what the Sparks bulk keeps is not "nothing" while a store of its name is served
    expect(before.bulks.find((bulk) => bulk.id === "sparks")?.state).toBe("unavailable");
    w.log.length = 0;
    const cleared = await w.bulks.clearAll();
    // the three stores of the sparks' name are not asked of the door
    expect(w.log.filter((call) => call.startsWith("deleteStore"))).toEqual([
      "deleteStore sparks-old",
      "deleteStore sparks-g02",
      "deleteStore out-lost",
    ]);
    // ran 1 (1000 bytes), Work's and the outside store's nothing, and the three retired stores' 1, 1 and 4
    expect(cleared).toEqual({ sessions: 1 + 1 + 1 + 4, bytes: 1000 + 1000 + 1000 + 4000 });
    expect(w.marks.tombs().some((tomb) => tomb.bulk === "sparks")).toBe(false);
    expect(w.log.some((call) => /^(clear|storeSessions|tombstone) .*sparks/.test(call))).toBe(
      false,
    );
    expect((await w.bulks.list()).retired).toBeNull();
  });
});

describe("a clear in flight reads `clearing`", () => {
  it("a bulk's clear, and the Sparks clear, from the moment each is asked to its answer", async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const w = world({ listed: { [HERE]: [row(CC, "r1")] }, hold: held });
    const clearing = w.bulks.clear(`ran:${CC}`);
    while (!w.log.includes(`storeSessions ${HERE}`)) await new Promise((r) => setImmediate(r));
    expect(w.bulks.clearing(`ran:${CC}`)).toBe(true);
    expect(w.bulks.clearing("out:codex")).toBe(false);
    expect((await w.bulks.list()).bulks.find((bulk) => bulk.id === `ran:${CC}`)?.state).toBe(
      "clearing",
    );
    release();
    await clearing;
    expect(w.bulks.clearing(`ran:${CC}`)).toBe(false);

    // the Sparks clear: said under way from the ask, `clearing` while its work runs
    let finish = () => {};
    const working = new Promise<void>((resolve) => {
      finish = resolve;
    });
    expect(w.bulks.sparksClearUnderWay()).toBe(undefined);
    let inside = false;
    const sparks = w.bulks.sparksClear(async () => {
      inside = true;
      await working;
    });
    expect(w.bulks.sparksClearUnderWay()).toBeInstanceOf(Promise);
    while (!inside) await new Promise((r) => setImmediate(r));
    expect(w.bulks.clearing("sparks")).toBe(true);
    finish();
    await sparks;
    await new Promise((r) => setImmediate(r));
    expect(w.bulks.clearing("sparks")).toBe(false);
    expect(w.bulks.sparksClearUnderWay()).toBe(undefined);
  });
});

// HR-V4 (2026-11-28): a clear queued behind another read `kept`, and
// `clearing(bulk)` answered false, until its turn on the one lock came; only the Sparks clear was said from its ask.
describe("a clear asked behind another reads `clearing` from its ask", () => {
  it("one bulk's clear, and every bulk of “clear all”, while an earlier clear holds the lock; none once each has answered", async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const w = world({ listed: { [HERE]: [row(CC, "r1")] }, hold: held });
    const first = w.bulks.clear(`ran:${CC}`);
    while (!w.log.includes(`storeSessions ${HERE}`)) await new Promise((r) => setImmediate(r));
    const outside = w.bulks.clear("out:codex");
    // the bulk asked, and no other, until "clear all" is asked too
    expect(w.bulks.clearing("out:codex")).toBe(true);
    expect(w.bulks.clearing("profile:work")).toBe(false);
    const all = w.bulks.clearAll();
    for (const bulk of ["out:codex", "profile:work"] as const) {
      expect(w.bulks.clearing(bulk), bulk).toBe(true);
      expect((await w.bulks.list()).bulks.find((each) => each.id === bulk)?.state, bulk).toBe(
        "clearing",
      );
    }
    expect(w.bulks.clearing("sparks")).toBe(false);
    release();
    await Promise.all([first, outside, all]);
    for (const bulk of [`ran:${CC}`, "out:codex", "profile:work"] as const)
      expect(w.bulks.clearing(bulk), bulk).toBe(false);
  });
});

describe("a profile's delete asks about its history (S16 item 5)", () => {
  it("with its history: its store is deleted, no tomb is written, the sparks' store is as it was", async () => {
    const w = world({ listed: { "profile-work": [row(CC, "w1", { root: WORK.root })] } });
    const sparksBefore = sourcesOf(w.model.record, "sparks");
    w.log.length = 0;
    expect(await w.bulks.endProfile("work", "clear")).toEqual({
      state: "cleared",
      sessions: 1,
      bytes: 1000,
    });
    expect(w.log).toEqual(["stores", "endProfile work clear", "apply"]);
    expect(w.marks.tombs()).toEqual([]);
    expect(w.model.record.stores.map((store) => store.name)).not.toContain("profile-work");
    expect(w.model.record.delete).toContain("profile-work");
    expect(sourcesOf(w.model.record, "sparks")).toEqual(sparksBefore);
  });

  it("with its history while a split runs: refused splitting, nothing deleted", async () => {
    const w = world({ split: true });
    expect((await refusedWith(w.bulks.endProfile("work", "clear"))).details).toEqual({
      service: "index",
      state: "splitting",
    });
    expect(w.log.filter((call) => /^(endProfile|apply)/.test(call))).toEqual([]);
  });

  // HR-V4 (2026-11-27): a publish that throws, or that rosetta refuses, after the record's model ended the profile
  // went out as a raw error, or as a clear that changed nothing
  it("a publish that fails after the model ended the profile is clear-failed, logged as unpublished, never as nothing changed", async () => {
    for (const [mode, answer] of [
      ["clear", "throw"],
      ["clear", "rolled-back"],
      ["keep", "throw"],
    ] as const) {
      const events: string[] = [];
      const w = world({
        listed: { "profile-work": [row(CC, "w1", { root: WORK.root })] },
        logger: logged(events),
      });
      w.model.answer = answer;
      expect(await refusedWith(w.bulks.endProfile("work", mode)), `${mode} ${answer}`).toEqual({
        kind: "UNAVAILABLE",
        retryable: true,
        details: { service: "index", state: "clear-failed" },
      });
      expect(w.log.filter((call) => /^(endProfile|apply)/.test(call))).toEqual([
        `endProfile work ${mode}`,
        "apply",
      ]);
      expect(events, `${mode} ${answer}`).toContain("fieldd.history.profile_end_unpublished");
      expect(events, `${mode} ${answer}`).not.toContain("fieldd.history.clear_failed");
    }
  });

  it("keeping its history keeps its store and says what it holds; a set with no bulk answers none", async () => {
    const w = world({ listed: { "profile-work": [row(CC, "w1", { root: WORK.root })] } });
    expect(await w.bulks.endProfile("work", "keep")).toEqual({
      state: "kept",
      sessions: 1,
      bytes: 1000,
    });
    expect(w.model.record.stores.map((store) => store.name)).toContain("profile-work");
    expect(w.marks.tombs()).toEqual([]);
    expect(await w.bulks.endProfile("side", "clear")).toEqual({ state: "none" });
  });
});
