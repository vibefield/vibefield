import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  AGENT_CATALOG_READERS,
  type AgentCatalogReaders,
  ComposeSparksHistoryResult,
  createAgentCatalogReaders,
  IndexBulksResult,
  type IndexDiscovery,
  type StoreRow,
  type StoreSessionRow,
  type StoresResponse,
} from "@vibefield/contracts";
import { describe, expect, it } from "vitest";
import {
  HistoryBulks,
  type HistoryBulksOptions,
  keptBytesOf,
  type SparkFacts,
} from "../src/history-bulks";
import type { BulkDef, BulkId, BulkRecordPort, StoreClientPort } from "../src/history-ports";
import { RpcCallError } from "../src/native-link";

// HR-V4 (2026-11-26; S16 items 1 and 7) — History's bulks, read: `index.bulks` and `compose.sparks.history`,
// over fakes of the ports of `history-ports.ts`. A read changes nothing: every fake here throws on a call that would.
// The kinds and agent ids are the catalog's own rows, read through its readers (test files are outside R23b).

const FIXTURES = join(import.meta.dirname, "../../contracts/fixtures");
// biome-ignore lint/suspicious/noExplicitAny: a fixture is any JSON
const fixture = (name: string): any =>
  JSON.parse(readFileSync(join(FIXTURES, `${name}.json`), "utf8"));

const CATALOG = AGENT_CATALOG_READERS;
/** a catalog agent's rosetta kind, read from the table */
const kindOf = (agent: string): string => {
  const kind = CATALOG.kindFor(agent);
  if (kind === undefined) throw new Error(`the catalog has no rosetta kind for ${agent}`);
  return kind;
};
const CLAUDE = kindOf("claude");
const CODEX = kindOf("codex");
const HOMES = ["/u/f1/sparks", "/private/u/f1/sparks"];

const store = (name: string, over: Partial<StoreRow> = {}): StoreRow => ({
  name,
  state: "live",
  named: true,
  sources: [],
  sessions: 0,
  bytes: 0,
  canonical_ready: true,
  ...over,
});

const discovery = (kind: string, over: Partial<IndexDiscovery> = {}): IndexDiscovery => ({
  kind,
  dataRoot: `~/.${kind}`,
  installed: true,
  files: 1,
  bytes: 1,
  newestModifiedMs: 1,
  consented: false,
  ...over,
});

const session = (over: Partial<StoreSessionRow> & { session: string }): StoreSessionRow => {
  const { session: id, ...rest } = over;
  return {
    kind: CLAUDE,
    root: null,
    runtime_id: "rt-1",
    native_session_id: id,
    session_id: `r-${id}`,
    cwd: null,
    first_at: null,
    last_at: null,
    bytes: null,
    ...rest,
  };
};

interface World {
  defs: BulkDef[];
  unfinished?: { bulk: BulkId; store: string }[];
  stores?: StoresResponse | Error;
  sessions?: Record<string, StoreSessionRow[] | Error>;
  census?: IndexDiscovery[] | Error;
  sparks?: SparkFacts[] | Error;
  reading?: Record<string, number>;
  /** the catalog the bulks read (default: THE table's readers) */
  catalog?: AgentCatalogReaders;
}

/** The fakes of the ports, recording every call; anything that would change the record or a store throws. */
function harness(world: World) {
  const calls: string[] = [];
  const refuse = (what: string) => () => {
    throw new Error(`a read called ${what}`);
  };
  const record: BulkRecordPort = {
    bulks: () => {
      calls.push("bulks");
      return world.defs;
    },
    unfinished: () => world.unfinished ?? [],
    members: refuse("members"),
    wouldPublish: refuse("wouldPublish"),
    written: refuse("written"),
    bringIn: refuse("bringIn"),
    clear: refuse("clear"),
    endProfile: refuse("endProfile"),
    apply: refuse("apply"),
  };
  const client: StoreClientPort = {
    stores: async () => {
      calls.push("stores");
      if (world.stores instanceof Error) throw world.stores;
      return world.stores ?? { format: 2, stores: [], legacy: null, split: null };
    },
    storeSessions: async (name) => {
      calls.push(`storeSessions:${name}`);
      const rows = world.sessions?.[name];
      if (rows instanceof Error) throw rows;
      return rows ?? [];
    },
    reloadEnrollment: refuse("reloadEnrollment"),
    deleteStore: refuse("deleteStore"),
  };
  const options: HistoryBulksOptions = {
    record,
    client,
    census: async () => {
      calls.push("census");
      if (world.census instanceof Error) throw world.census;
      return world.census ?? [];
    },
    sparks: () => {
      if (world.sparks instanceof Error) throw world.sparks;
      return world.sparks ?? [];
    },
    homes: HOMES,
    marks: {
      live: () => [],
      tombs: () => [],
      tombstone: refuse("tombstone"),
      isMarked: () => false,
    },
    runs: {
      settled: () => true,
      liveIn: () => [],
      stopIn: refuse("stopIn"),
    },
    now: () => new Date("2026-11-27T06:30:00.000Z"),
    ...(world.reading !== undefined
      ? { readingOf: (name: string) => world.reading?.[name] ?? null }
      : {}),
    ...(world.catalog !== undefined ? { catalog: world.catalog } : {}),
  };
  return { bulks: new HistoryBulks(options), calls };
}

/** The story S16 item 1's example tells: This Mac's two kinds for one agent, a second agent waiting, a profile, the
 * sparks. */
function story(): World {
  return {
    defs: [
      { id: "sparks", store: "sparks" },
      { id: "profile:work", store: "profile-work", profileSet: "work", label: "Work" },
      { id: `ran:${CLAUDE}`, store: `here-${CLAUDE}`, kind: CLAUDE },
      {
        id: `out:${CLAUDE}`,
        store: `out-${CLAUDE}`,
        kind: CLAUDE,
        broughtInAt: "2026-11-26T05:31:00Z",
      },
    ],
    stores: {
      format: 2,
      stores: [
        store("sparks", { sessions: 212, bytes: 671088640 }),
        store("profile-work", {
          sessions: 88,
          bytes: 440401920,
          sources: [
            {
              kind: CODEX,
              root: "/u/f1/agents/profiles/work/codex-1",
              runtime_id: "a",
              state: "active",
            },
            {
              kind: CLAUDE,
              root: "/u/f1/agents/profiles/work/claude-1",
              runtime_id: "b",
              state: "active",
            },
          ],
        }),
        store(`here-${CLAUDE}`, { sessions: 312, bytes: 1288490188 }),
        store(`out-${CLAUDE}`, { sessions: 1842, bytes: 4402341478 }),
      ],
      legacy: null,
      split: null,
    },
    census: [
      discovery(CLAUDE, { dataRoot: "~/.claude", bytes: 99, files: 9 }),
      discovery(CODEX, {
        dataRoot: "~/.codex",
        bytes: 318767104,
        files: 41,
        newestModifiedMs: 1764100000000,
      }),
    ],
    sparks: Array.from({ length: 14 }, (_, at) => ({
      id: `sp-${at.toString(16).padStart(16, "0")}`,
      folder: `${HOMES[0]}/s${at}`,
    })),
  };
}

/** A fixture row's `readBytes: null` is the unread figure of a bulk that is not being read; the read writes the key
 * only while a bulk is being read. */
const withoutIdleReadBytes = (answer: { bulks: Record<string, unknown>[] }) => ({
  ...answer,
  bulks: answer.bulks.map(({ readBytes, ...row }) =>
    readBytes === null && row.state !== "reading" ? row : { ...row, readBytes },
  ),
});

describe("the vault drive reading on the local History inventory", () => {
  it("projects only free space, total and the warning, independently of History bytes", async () => {
    const { bulks } = harness({ defs: [] });
    const original = await bulks.list();
    expect(original).not.toHaveProperty("vaultSpace");
    const answer = await bulks.list(() => ({
      free: 0,
      total: 4000,
      low: true,
      reserved: 37,
      path: "/private",
    }));
    expect(answer).toEqual({ ...original, vaultSpace: { free: 0, total: 4000, low: true } });
    expect(IndexBulksResult.parse(answer)).toEqual(answer);
  });

  it("keeps the stores readable when the volume sample is missing or inconsistent", async () => {
    const { bulks } = harness({ defs: [] });
    const expected = { ...(await bulks.list()), vaultSpace: null };
    expect(
      await bulks.list(() => {
        throw new Error("offline");
      }),
    ).toEqual(expected);
    expect(await bulks.list(() => ({ free: 8, total: 7, low: false }))).toEqual(expected);
    expect(await bulks.list(() => ({ free: -1, total: 7, low: true }))).toEqual(expected);
  });
});

describe("index.bulks (S16 item 1)", () => {
  it("reads S16's example story into the contracts' fixture, row for row, its kept bytes the defined sum", async () => {
    const { bulks } = harness(story());
    const answer = await bulks.list();
    expect(IndexBulksResult.parse(answer)).toEqual(answer);
    expect(answer).toEqual(withoutIdleReadBytes(fixture("history-bulks.valid")));
    expect(answer.keptBytes).toBe(6802322226);
  });

  it("changes nothing: it reads the record, the stores and the roll call, and asks for no store's sessions", async () => {
    const { bulks, calls } = harness(story());
    await bulks.list();
    expect([...new Set(calls)].sort()).toEqual(["bulks", "census", "stores"]);
  });

  it("an agent that ran here with no census row keeps its ran row, its root the catalog's, and waits for nothing", async () => {
    const world = story();
    world.census = [];
    const { bulks } = harness(world);
    const answer = await bulks.list();
    const ran = answer.bulks.find((bulk) => bulk.id === `ran:${CLAUDE}`);
    expect([ran?.agent, ran?.agentKind, ran?.root, ran?.state]).toEqual([
      "claude",
      CLAUDE,
      CATALOG.entry("claude")?.layoutRoot,
      "kept",
    ]);
    expect(answer.bulks.some((bulk) => bulk.state === "waiting")).toBe(false);
  });

  it("a census-only kind is waiting with its census; one not installed, one the catalog offers no history for and one it does not map are not listed", async () => {
    const noHistory = CATALOG.table.find((row) => row.seams.rosetta && !row.offers.history);
    const world: World = {
      defs: [],
      census: [
        discovery(CODEX, { bytes: 5, files: 2, newestModifiedMs: 7 }),
        discovery("not-a-kind"),
        ...(noHistory?.seams.rosetta ? [discovery(noHistory.seams.rosetta.kind)] : []),
        discovery(CLAUDE, { installed: false }),
      ],
    };
    const { bulks } = harness(world);
    const answer = await bulks.list();
    expect(answer.bulks.filter((bulk) => bulk.kind === "outside")).toEqual([
      {
        id: `out:${CODEX}`,
        kind: "outside",
        agent: "codex",
        agentKind: CODEX,
        root: CATALOG.entry("codex")?.layoutRoot,
        state: "waiting",
        sessions: null,
        bytes: null,
        census: { bytes: 5, files: 2, newestModifiedMs: 7 },
      },
    ]);
    // a waiting bulk keeps nothing: the kept figure is the sparks' empty store alone
    expect(answer.keptBytes).toBe(0);
  });

  // HR-V4 (2026-11-28): the waiting row's "visible" rule had no row.
  it("a kind whose catalog row is not shown is never waiting, though it is installed and offers history", async () => {
    const codex = CATALOG.table.find((row) => row.seams.rosetta?.kind === CODEX);
    expect(codex?.offers.history).toBe(true);
    const hidden = createAgentCatalogReaders(
      CATALOG.table.map((row) => (row === codex ? { ...row, status: "declined" as const } : row)),
    );
    const world: World = {
      defs: [],
      census: [discovery(CODEX, { bytes: 5, files: 2, newestModifiedMs: 7 })],
      catalog: hidden,
    };
    const answer = await harness(world).bulks.list();
    expect(answer.bulks.filter((bulk) => bulk.kind === "outside")).toEqual([]);
    // the same census with the table as it is: waiting
    const shown = await harness({ ...world, catalog: CATALOG }).bulks.list();
    expect(shown.bulks.filter((bulk) => bulk.kind === "outside").map((bulk) => bulk.id)).toEqual([
      `out:${CODEX}`,
    ]);
  });

  it("a brought-in kind is listed once, from the record, never again as waiting", async () => {
    const { bulks } = harness(story());
    const answer = await bulks.list();
    expect(
      answer.bulks.filter((bulk) => bulk.id === `out:${CLAUDE}`).map((bulk) => bulk.state),
    ).toEqual(["kept"]);
  });

  it("a store being built is reading, with the bytes it has streamed and no figures; the kept figure is then unmeasured", async () => {
    const world = story();
    const stores = world.stores as StoresResponse;
    world.stores = {
      ...stores,
      stores: stores.stores.map((row) =>
        row.name === `out-${CLAUDE}` ? { ...row, state: "building", canonical_ready: false } : row,
      ),
    };
    world.reading = { [`out-${CLAUDE}`]: 2147483648 };
    const answer = await harness(world).bulks.list();
    const out = answer.bulks.find((bulk) => bulk.id === `out:${CLAUDE}`);
    expect([out?.state, out?.sessions, out?.bytes, out?.readBytes]).toEqual([
      "reading",
      null,
      null,
      2147483648,
    ]);
    expect(answer.keptBytes).toBeNull();
    // the contracts' measuring fixture, but for its waiting row, which that fixture leaves out, and for `retired`
    // (2026-11-27), which the read always writes and that fixture, as an older answer, does not carry
    expect(
      withoutIdleReadBytes({
        ...answer,
        bulks: answer.bulks.filter((bulk) => bulk.state !== "waiting"),
      }),
    ).toEqual({ ...withoutIdleReadBytes(fixture("history-bulks.measuring")), retired: null });
  });

  it("reading also: a live store not yet ready, every starting word, a store rosetta has not listed, and a readBytes unsaid", async () => {
    for (const over of [
      { state: "live" as const, canonical_ready: false },
      { state: "starting" as const },
      { state: "splitting" as const },
      { state: "rebuilding" as const },
    ]) {
      const world = story();
      const stores = world.stores as StoresResponse;
      world.stores = {
        ...stores,
        stores: stores.stores.map((row) =>
          row.name === "profile-work" ? { ...row, ...over } : row,
        ),
      };
      const answer = await harness(world).bulks.list();
      const profile = answer.bulks.find((bulk) => bulk.id === "profile:work");
      expect(
        [profile?.state, profile?.sessions, profile?.bytes, profile?.readBytes],
        JSON.stringify(over),
      ).toEqual(["reading", null, null, null]);
    }
    const world = story();
    const stores = world.stores as StoresResponse;
    world.stores = {
      ...stores,
      stores: stores.stores.filter((row) => row.name !== `here-${CLAUDE}`),
    };
    const answer = await harness(world).bulks.list();
    expect(answer.bulks.find((bulk) => bulk.id === `ran:${CLAUDE}`)?.state).toBe("reading");
    expect(answer.keptBytes).toBeNull();
  });

  it("while today's index is still being split into stores, every bulk reads `reading` and nothing is measured", async () => {
    const world = story();
    const stores = world.stores as StoresResponse;
    world.stores = { ...stores, split: { state: "running", stores_done: 1, stores_total: 4 } };
    const answer = await harness(world).bulks.list();
    expect(
      answer.bulks
        .filter((bulk) => bulk.state !== "waiting")
        .map((bulk) => [bulk.id, bulk.state, bulk.sessions]),
    ).toEqual([
      [`ran:${CLAUDE}`, "reading", null],
      [`out:${CLAUDE}`, "reading", null],
      ["profile:work", "reading", null],
      ["sparks", "reading", null],
    ]);
    expect(answer.keptBytes).toBeNull();
  });

  it("a failed store, a retired one and a word this build does not know are unavailable; a store being deleted and an unfinished clear are clearing", async () => {
    const world = story();
    const stores = world.stores as StoresResponse;
    const states: Record<string, StoreRow["state"]> = {
      [`here-${CLAUDE}`]: "failed",
      [`out-${CLAUDE}`]: "unknown",
      "profile-work": "deleting",
    };
    world.stores = {
      ...stores,
      stores: stores.stores.map((row) => ({ ...row, state: states[row.name] ?? row.state })),
    };
    world.unfinished = [{ bulk: "sparks", store: "sparks" }];
    const answer = await harness(world).bulks.list();
    expect(answer.bulks.map((bulk) => [bulk.id, bulk.state, bulk.sessions, bulk.bytes])).toEqual([
      [`ran:${CLAUDE}`, "unavailable", null, null],
      [`out:${CLAUDE}`, "unavailable", null, null],
      [`out:${CODEX}`, "waiting", null, null],
      ["profile:work", "clearing", 88, 440401920],
      ["sparks", "clearing", 212, 671088640],
    ]);
    expect(answer.keptBytes).toBeNull();
    const retired = story();
    const kept = retired.stores as StoresResponse;
    retired.stores = {
      ...kept,
      stores: kept.stores.map((row) =>
        row.name === "sparks" ? { ...row, state: "retired" } : row,
      ),
    };
    expect(
      (await harness(retired).bulks.list()).bulks.find((bulk) => bulk.id === "sparks")?.state,
    ).toBe("unavailable");
  });

  it("when rosetta's list of stores cannot be read, every bulk of the record is unavailable, never a blank, and nothing is measured", async () => {
    const world = story();
    world.stores = new Error("connect ECONNREFUSED");
    const answer = await harness(world).bulks.list();
    expect(answer.bulks.map((bulk) => [bulk.id, bulk.state, bulk.sessions, bulk.bytes])).toEqual([
      [`ran:${CLAUDE}`, "unavailable", null, null],
      [`out:${CLAUDE}`, "unavailable", null, null],
      [`out:${CODEX}`, "waiting", null, null],
      ["profile:work", "unavailable", null, null],
      ["sparks", "unavailable", null, null],
    ]);
    expect([answer.keptBytes, answer.legacy]).toEqual([null, null]);
  });

  it("when the roll call cannot be read, the record's bulks stand and no waiting row is invented", async () => {
    const world = story();
    world.census = new Error("not ready");
    const answer = await harness(world).bulks.list();
    expect(answer.bulks.map((bulk) => bulk.id)).toEqual([
      `ran:${CLAUDE}`,
      `out:${CLAUDE}`,
      "profile:work",
      "sparks",
    ]);
    // the root still comes from the catalog
    expect(answer.bulks[0]?.root).toBe(CATALOG.entry("claude")?.layoutRoot);
  });

  it("a deleted profile whose history was kept keeps its label and says it was deleted; a profile with no listed store names no agents", async () => {
    const world = story();
    world.defs = world.defs.map((def) =>
      def.id === "profile:work" ? { ...def, retired: true } : def,
    );
    world.defs.push({
      id: "profile:client-a",
      store: "profile-client-a",
      profileSet: "client-a",
      label: "Client A",
    });
    const answer = await harness(world).bulks.list();
    const work = answer.bulks.find((bulk) => bulk.id === "profile:work");
    expect([work?.label, work?.deleted, work?.agents]).toEqual(["Work", true, ["claude", "codex"]]);
    const client = answer.bulks.find((bulk) => bulk.id === "profile:client-a");
    expect([client?.label, client?.deleted, client?.agents, client?.state]).toEqual([
      "Client A",
      false,
      undefined,
      "reading",
    ]);
    // profiles in the record's order, after This Mac's rows and before the sparks'
    expect(answer.bulks.map((bulk) => bulk.id).slice(-3)).toEqual([
      "profile:work",
      "profile:client-a",
      "sparks",
    ]);
  });

  it("the sparks' bulk with no store yet keeps nothing and still counts the sparks; a count that cannot be read is left out", async () => {
    const world = story();
    world.defs = world.defs.filter((def) => def.id !== "sparks");
    const answer = await harness(world).bulks.list();
    expect(answer.bulks.at(-1)).toEqual({
      id: "sparks",
      kind: "sparks",
      state: "kept",
      sessions: 0,
      bytes: 0,
      sparks: 14,
    });
    world.sparks = new RpcCallError("UNAVAILABLE", "records unreadable", true, {
      service: "compose",
    });
    const blind = await harness(world).bulks.list();
    expect(blind.bulks.at(-1)?.sparks).toBeUndefined();
  });

  it("the remnant is listed and counted in the kept bytes; unmeasured, it makes them unmeasured", async () => {
    const world = story();
    const stores = world.stores as StoresResponse;
    world.stores = { ...stores, legacy: { state: "kept", bytes: 734003200 } };
    const answer = await harness(world).bulks.list();
    expect(answer.legacy).toEqual({ state: "kept", bytes: 734003200 });
    expect(answer.keptBytes).toBe(6802322226 + 734003200);
    world.stores = { ...stores, legacy: { state: "serving" } };
    const unmeasured = await harness(world).bulks.list();
    expect([unmeasured.legacy, unmeasured.keptBytes]).toEqual([
      { state: "serving", bytes: null },
      null,
    ]);
  });

  // HR-V4 (2026-11-27, S16 item 1 as amended): a lost record leaves an outside store, and the store of a profile
  // deleted with its history kept, retired in rosetta's list and named by no bulk: still served, and counted nowhere
  it("a retired store no bulk names is counted in `retired` and in the kept bytes; unmeasured, it makes them unmeasured", async () => {
    const world = story();
    const stores = world.stores as StoresResponse;
    const lost = store(`out-${CODEX}`, {
      state: "retired",
      named: false,
      sessions: 5,
      bytes: 5000,
    });
    world.stores = { ...stores, stores: [...stores.stores, lost] };
    const answer = await harness(world).bulks.list();
    expect(IndexBulksResult.parse(answer)).toEqual(answer);
    expect(answer.retired).toEqual({ stores: 1, bytes: 5000 });
    expect(answer.keptBytes).toBe(6802322226 + 5000);
    // it is no bulk's row: the agent still reads as not brought in
    expect(answer.bulks.find((bulk) => bulk.id === `out:${CODEX}`)?.state).toBe("waiting");
    // a second one rosetta has not measured yet: counted, and the sums are unsaid
    world.stores = {
      ...stores,
      stores: [...stores.stores, lost, store("profile-old", { state: "retired", bytes: null })],
    };
    const unmeasured = await harness(world).bulks.list();
    expect([unmeasured.retired, unmeasured.keptBytes]).toEqual([{ stores: 2, bytes: null }, null]);
  });

  it("`retired` is null with no such store: a bulk's own store read retired is that bulk's, rosetta's own names are never counted, and an unread list says none", async () => {
    expect((await harness(story()).bulks.list()).retired).toBeNull();
    const world = story();
    const stores = world.stores as StoresResponse;
    world.stores = {
      ...stores,
      // the remnant's and the format-1 store's names are rosetta's own (the remnant is `legacy`'s to count)
      stores: [
        ...stores.stores.map((row) =>
          row.name === "profile-work" ? { ...row, state: "retired" as const } : row,
        ),
        store("_legacy", { state: "retired", named: false, bytes: 7 }),
        store("_home", { state: "retired", named: false, bytes: 9 }),
      ],
    };
    const answer = await harness(world).bulks.list();
    expect(answer.retired).toBeNull();
    expect(answer.bulks.find((bulk) => bulk.id === "profile:work")?.state).toBe("unavailable");
    world.stores = new Error("connect ECONNREFUSED");
    const unread = await harness(world).bulks.list();
    expect([unread.retired, unread.keptBytes]).toEqual([null, null]);
  });

  // HR-V4 (2026-11-28): while a lost record is not yet written again it names no bulk, and rosetta lists every store
  // folder as retired, the sparks' store among them. That store is the Sparks bulk's whatever the record names (I7):
  // it is never one of the stores "no bulk names", which "clear all" deletes.
  it("a store by the sparks' name that rosetta reads retired and no bulk names: never counted in `retired`; the Sparks bulk reads unavailable, never as keeping nothing, and the kept bytes are unmeasured", async () => {
    const lost = (name: string, sessions: number) =>
      store(name, { state: "retired", named: false, sessions, bytes: sessions * 1000 });
    const world: World = {
      defs: [],
      stores: {
        format: 2,
        stores: [lost("sparks-g3", 3), lost(`here-${CLAUDE}`, 2)],
        legacy: null,
        split: null,
      },
      sparks: [{ id: "sp-000000000000000a", folder: `${HOMES[0]}/vela` }],
    };
    const answer = await harness(world).bulks.list();
    expect(IndexBulksResult.parse(answer)).toEqual(answer);
    expect(answer.bulks).toEqual([
      {
        id: "sparks",
        kind: "sparks",
        state: "unavailable",
        sessions: null,
        bytes: null,
        sparks: 1,
      },
    ]);
    expect(answer.retired).toEqual({ stores: 1, bytes: 2000 });
    expect(answer.keptBytes).toBeNull();
    // a name that only looks like the sparks' is a store no bulk names, and the Sparks bulk keeps nothing
    world.stores = { format: 2, stores: [lost("sparks-old", 3)], legacy: null, split: null };
    const other = await harness(world).bulks.list();
    expect(other.retired).toEqual({ stores: 1, bytes: 3000 });
    expect(other.bulks.at(-1)).toMatchObject({
      id: "sparks",
      state: "kept",
      sessions: 0,
      bytes: 0,
    });
    expect(other.keptBytes).toBe(3000);
  });

  it("keptBytesOf: the sum of every bulk but a waiting one, the remnant and the retired stores; null for any unsaid part or no answer at all", () => {
    const kept = (bytes: number | null) => ({ state: "kept" as const, bytes });
    expect(keptBytesOf([kept(1), kept(2), { state: "waiting", bytes: null }], null)).toBe(3);
    expect(keptBytesOf([kept(1)], { bytes: 4 })).toBe(5);
    expect(keptBytesOf([kept(1), kept(null)], null)).toBeNull();
    expect(keptBytesOf([kept(1)], { bytes: null })).toBeNull();
    expect(keptBytesOf([kept(1)], undefined)).toBeNull();
    // nothing kept is a 0, and "nothing to clear" is read from the bulks, never from it
    expect(keptBytesOf([kept(0)], null)).toBe(0);
    // the retired stores no bulk names (2026-11-27)
    expect(keptBytesOf([kept(1)], { bytes: 4 }, { bytes: 8 })).toBe(13);
    expect(keptBytesOf([kept(1)], null, { bytes: null })).toBeNull();
    expect(keptBytesOf([kept(1)], null, null)).toBe(1);
  });

  it("an id the record holds that this build does not read is left out, never guessed", async () => {
    const world = story();
    world.defs.push({ id: "team:x" as BulkId, store: "team-x" });
    const answer = await harness(world).bulks.list();
    expect(answer.bulks.some((bulk) => bulk.id === "team:x")).toBe(false);
  });
});

describe("compose.sparks.history (S16 item 7)", () => {
  const vela = { id: "sp-000000000000000a", folder: `${HOMES[0]}/vela` };
  const orion = { id: "sp-000000000000000b", folder: `${HOMES[0]}/orion` };
  const lyra = { id: "sp-000000000000000c", folder: `${HOMES[0]}/lyra`, historyClearedAt: null };

  function sparksWorld(rows: StoreSessionRow[], over: Partial<World> = {}): World {
    return {
      defs: [{ id: "sparks", store: "sparks-g2" }],
      stores: {
        format: 2,
        stores: [store("sparks-g2", { sessions: rows.length, bytes: 671088640 })],
      },
      sessions: { "sparks-g2": rows },
      sparks: [vela, orion, lyra],
      ...over,
    };
  }

  it("groups the sparks store's sessions by each spark's folder, as spelled or realpath'd, and counts the rest as deleted sparks'", async () => {
    const rows = [
      session({ session: "a1", cwd: `${HOMES[0]}/vela`, last_at: 5, bytes: 10 }),
      session({ session: "a2", cwd: `${HOMES[1]}/vela/sub`, last_at: 9, bytes: 20 }),
      session({ session: "b1", cwd: `${HOMES[0]}/orion`, last_at: 3, bytes: null }),
      // a folder that only starts like a spark's is another's
      session({ session: "g1", cwd: `${HOMES[0]}/vela-old`, bytes: 1 }),
      session({ session: "g2", cwd: `${HOMES[1]}/vela-old/x`, bytes: 2 }),
      session({ session: "g3", cwd: `${HOMES[0]}/gone`, bytes: 3 }),
      // a conversation that names no folder under the homes is counted, never given a spark
      session({ session: "x1", cwd: null, bytes: 4 }),
    ];
    const { bulks, calls } = harness(sparksWorld(rows));
    const answer = await bulks.sparks();
    expect(ComposeSparksHistoryResult.parse(answer)).toEqual(answer);
    expect(answer).toEqual({
      state: "kept",
      sparks: [
        { id: vela.id, conversations: 2, lastActiveAt: 9, bytes: 30 },
        { id: orion.id, conversations: 1, lastActiveAt: 3, bytes: null },
        { id: lyra.id, conversations: 0, lastActiveAt: null, bytes: 0 },
      ],
      deleted: { sparks: 2, conversations: 4, bytes: 10 },
      total: { sparks: 3, conversations: 7, bytes: 671088640 },
      clearedAt: null,
    });
    expect(calls).toContain("storeSessions:sparks-g2");
  });

  it("says when spark history was last cleared, in epoch ms, from the sparks' own records", async () => {
    const world = sparksWorld([], {
      sparks: [
        { ...vela, historyClearedAt: "2026-11-26T06:30:00.000Z" },
        { ...orion, historyClearedAt: "2026-11-26T09:12:00.000Z" },
        lyra,
      ],
    });
    const answer = await harness(world).bulks.sparks();
    expect(answer.clearedAt).toBe(Date.parse("2026-11-26T09:12:00.000Z"));
  });

  it("with no sparks store yet, keeps nothing and lists every spark at zero", async () => {
    const answer = await harness({ defs: [], sparks: [vela] }).bulks.sparks();
    expect(answer).toEqual({
      state: "kept",
      sparks: [{ id: vela.id, conversations: 0, lastActiveAt: null, bytes: 0 }],
      deleted: { sparks: 0, conversations: 0, bytes: 0 },
      total: { sparks: 1, conversations: 0, bytes: 0 },
      clearedAt: null,
    });
  });

  // HR-V4 (2026-11-28): the lost record's window (no bulk named, the sparks' store served as retired)
  it("with no Sparks bulk in the record while rosetta serves a retired store of the sparks' name, refuses UNAVAILABLE: never a page that says the sparks keep nothing", async () => {
    const world: World = {
      defs: [],
      stores: {
        format: 2,
        stores: [store("sparks", { state: "retired", named: false, sessions: 3, bytes: 3000 })],
      },
      sessions: { sparks: [session({ session: "a1", cwd: `${HOMES[0]}/vela` })] },
      sparks: [vela],
    };
    const { bulks, calls } = harness(world);
    const refused = await bulks.sparks().catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(RpcCallError);
    expect([
      (refused as RpcCallError).kind,
      (refused as RpcCallError).retryable,
      (refused as RpcCallError).details,
    ]).toEqual(["UNAVAILABLE", true, { service: "index", state: "unavailable" }]);
    expect(calls.some((call) => call.startsWith("storeSessions"))).toBe(false);
  });

  it("a sparks store being read says so, and its sessions are read as far as they are listed", async () => {
    const world = sparksWorld([session({ session: "a1", cwd: `${HOMES[0]}/vela` })]);
    world.stores = {
      format: 2,
      stores: [store("sparks-g2", { state: "building", canonical_ready: false })],
    };
    const answer = await harness(world).bulks.sparks();
    expect([answer.state, answer.total.conversations, answer.total.bytes]).toEqual([
      "reading",
      1,
      null,
    ]);
  });

  it("refuses UNAVAILABLE when History cannot be read, or the sparks store's sessions cannot: never an empty page", async () => {
    for (const world of [
      sparksWorld([], { stores: new Error("down") }),
      sparksWorld([], { sessions: { "sparks-g2": new Error("404") } }),
    ]) {
      const refused = await harness(world)
        .bulks.sparks()
        .catch((error: unknown) => error);
      expect(refused).toBeInstanceOf(RpcCallError);
      expect([(refused as RpcCallError).kind, (refused as RpcCallError).retryable]).toEqual([
        "UNAVAILABLE",
        true,
      ]);
    }
    // the sparks' own store failing to read is that store's refusal, as it stands
    const blind = sparksWorld([], {
      sparks: new RpcCallError("UNAVAILABLE", "records unreadable", true, { service: "compose" }),
    });
    await expect(harness(blind).bulks.sparks()).rejects.toMatchObject({ kind: "UNAVAILABLE" });
  });
});
