import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { IndexDiscoveriesResult } from "@vibefield/contracts";
import { createNoopLogger } from "@vibefield/logging";
import { afterAll, describe, expect, it } from "vitest";
import { IndexService } from "../src/agent-index";
import type { RosettadSupervisor } from "../src/rosettad-supervisor";
import { testRecord } from "./index-record-fixture";

// The roll call's counts (2026-12-19): `IndexService.discoveries` over rosetta's `GET /api/discoveries`. What is under
// test is the projection of rosetta's two counts of 0.1.16, `conversations` and `held`: a count stays a count, "cannot
// say" stays `null`, a daemon before the counts leaves them out, and nothing unreadable ever becomes a number. Beside
// the rows the door answers `vault.conversations`, from `IndexService.vaultConversations`: what History holds in all,
// summed off rosetta's `GET /api/stores`, and `undefined` whenever that sum would not be the whole truth. The door's
// answer is `IndexService.discoveriesAnswer`: a row's `held` stands only beside that total, and is `null` while it
// cannot be said (a store still being read or rebuilt). The daemon is a scripted `fetchFn`, like the neighbouring
// suites.

const PROTOCOL = 30;
const ORIGIN = "http://127.0.0.1:65000";

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

/** rosetta's roll-call row as the wire spells it; `counts` are the columns under test, as written. */
const row = (kind: string, counts: Record<string, unknown> = {}) => ({
  kind,
  data_root: `~/.${kind}`,
  installed: true,
  files: 12,
  sessions: 9,
  bytes: 4096,
  newest_modified_ms: 1_700_000_000_000,
  enabled: false,
  ...counts,
});

/** One store as rosetta lists it: live and read whole unless said otherwise. */
const store = (name: string, sessions: number, over: Record<string, unknown> = {}) => ({
  name,
  state: "live",
  named: true,
  sources: [],
  sessions,
  bytes: null,
  canonical_ready: true,
  ...over,
});

/** What the scripted daemon answers each route with. */
interface Script {
  discoveries: unknown[];
  /** `GET /api/stores`' body, or the status it fails with */
  stores: Record<string, unknown> | number;
  /** what happens in the daemon as it answers the roll call (a store finishing its read, say) */
  onRollCall?: (() => void) | undefined;
}

const service = () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "vf-discoveries-")));
  dirs.push(dir);
  const logger = createNoopLogger();
  const script: Script = { discoveries: [], stores: { format: 2, stores: [] } };
  const asked: string[] = [];
  const fetchFn: typeof fetch = async (input) => {
    const url = new URL(
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : (input as Request).url,
    );
    asked.push(url.pathname);
    const headers = { "x-rosetta-protocol-version": String(PROTOCOL) };
    if (url.pathname === "/api/discoveries") {
      const body = JSON.stringify({ discoveries: script.discoveries });
      script.onRollCall?.();
      return new Response(body, { headers });
    }
    if (url.pathname === "/api/stores")
      return typeof script.stores === "number"
        ? new Response("", { status: script.stores, headers })
        : new Response(JSON.stringify(script.stores), { headers });
    throw new Error(`unexpected ask: ${url.pathname}`);
  };
  const health = { phase: "ready", detail: null, pid: 4242, protocolVersion: PROTOCOL };
  const supervisor = {
    health: () => health,
    state: () => ({ ...health, origin: ORIGIN, announce: null }),
  } as unknown as RosettadSupervisor;
  const index = new IndexService({
    supervisor,
    record: testRecord(join(dir, "enrollment.json"), { logger, seeded: true }),
    expectedProtocolVersion: PROTOCOL,
    fetchFn,
    logger,
  });
  return { index, script, asked };
};

describe("index.discoveries — the roll call's counts", () => {
  it("carries how many conversations each agent's folder holds and how many History holds already, as rosetta counted them", async () => {
    const { index, script } = service();
    script.discoveries = [
      row("claude-code", { conversations: 353, held: 312 }),
      // nothing held yet, and an agent with no conversation at all: zero is a count
      row("codex", { conversations: 41, held: 0 }),
      row("pi", { conversations: 0, held: 0 }),
    ];
    const answer = await index.discoveries();
    expect(answer.discoveries.map((d) => [d.kind, d.conversations, d.held])).toEqual([
      ["claude-code", 353, 312],
      ["codex", 41, 0],
      ["pi", 0, 0],
    ]);
    // the door's own contract reads it
    expect(IndexDiscoveriesResult.parse(answer).discoveries[0]).toMatchObject({
      kind: "claude-code",
      dataRoot: "~/.claude-code",
      files: 12,
      conversations: 353,
      held: 312,
    });
  });

  it("keeps 'cannot say' as null, never a zero: an agent whose sessions are rows of a database", async () => {
    const { index, script } = service();
    script.discoveries = [row("opencode", { conversations: null, held: null })];
    const [only] = (await index.discoveries()).discoveries;
    expect(only).toMatchObject({ conversations: null, held: null });
  });

  it("a daemon before the counts leaves them out, and the row reads as it always did", async () => {
    const { index, script } = service();
    script.discoveries = [row("claude-code")];
    const [only] = (await index.discoveries()).discoveries;
    expect(only).not.toHaveProperty("conversations");
    expect(only).not.toHaveProperty("held");
    expect(only).toMatchObject({ kind: "claude-code", installed: true, files: 12, bytes: 4096 });
  });

  it.each([
    ["a negative count", -1],
    ["a fraction", 1.5],
    ["a word", "many"],
    ["an object", { count: 3 }],
  ])("reads %s as 'cannot say', never as a number", async (_name, bad) => {
    const { index, script } = service();
    script.discoveries = [row("claude-code", { conversations: bad, held: bad })];
    const [only] = (await index.discoveries()).discoveries;
    expect(only).toMatchObject({ conversations: null, held: null });
  });

  it("reads each count on its own: one said beside one that is not", async () => {
    const { index, script } = service();
    script.discoveries = [row("claude-code", { conversations: 7 })];
    const [only] = (await index.discoveries()).discoveries;
    expect(only?.conversations).toBe(7);
    expect(only).not.toHaveProperty("held");
  });
});

describe("what History holds in all — the total `index.discoveries` answers beside its rows", () => {
  it("sums the top-level sessions of every store History reads, the ones the record no longer names among them", async () => {
    const { index, script, asked } = service();
    script.stores = {
      format: 2,
      stores: [
        store("ran-claude-code", 900),
        store("out-claude-code", 312),
        store("sparks", 0),
        // a store the record does not name is still read: an imported one, before it is named again
        store("profile-work", 196, { state: "retired", named: false }),
        // one on its way out holds nothing History will keep
        store("out-codex", 77, { state: "deleting" }),
      ],
      legacy: { state: "kept", bytes: 1 },
      split: { state: "done", stores_done: 4, stores_total: 4 },
    };
    expect(await index.vaultConversations()).toBe(1408);
    expect(asked).toEqual(["/api/stores"]);
  });

  it("the roll call's own read asks the stores nothing", async () => {
    const { index, script, asked } = service();
    script.discoveries = [row("claude-code", { conversations: 353, held: 312 })];
    expect(await index.discoveries()).not.toHaveProperty("vault");
    expect(asked).toEqual(["/api/discoveries"]);
  });

  it("zero is a count: stores that are read whole and hold nothing", async () => {
    const { index, script } = service();
    script.stores = { format: 2, stores: [store("ran-claude-code", 0), store("sparks", 0)] };
    expect(await index.vaultConversations()).toBe(0);
    // and a daemon with no store at all holds none
    script.stores = { format: 2, stores: [], legacy: null, split: null };
    expect(await index.vaultConversations()).toBe(0);
  });

  it("a daemon of one store answers by that store", async () => {
    const { index, script } = service();
    script.stores = { format: 1, stores: [store("_home", 42)], legacy: null, split: null };
    expect(await index.vaultConversations()).toBe(42);
  });

  it.each([
    ["an older index is still being split into stores", { split: { state: "running" } }],
    ["the split is in a state this build does not know", { split: { state: "paused" } }],
    ["the split's remnant still serves", { legacy: { state: "serving", bytes: 1 } }],
  ])("cannot say while %s: those sessions are in no store's count", async (_name, over) => {
    const { index, script } = service();
    script.stores = { format: 2, stores: [store("ran-claude-code", 900)], ...over };
    expect(await index.vaultConversations()).toBeUndefined();
  });

  it.each([
    ["is starting", { state: "starting" }],
    ["is being read", { state: "building", canonical_ready: false }],
    ["is being rebuilt", { state: "rebuilding", canonical_ready: false }],
    ["is live but not yet read whole", { canonical_ready: false }],
    ["has failed", { state: "failed" }],
    ["is in a state this build does not know", { state: "archived" }],
  ])("cannot say while a store %s, and never answers a part of the sum", async (_name, over) => {
    const { index, script } = service();
    script.stores = {
      format: 2,
      stores: [store("ran-claude-code", 900), store("out-claude-code", 312, over)],
    };
    expect(await index.vaultConversations()).toBeUndefined();
  });

  it.each([
    ["the stores cannot be read", 500],
    ["the daemon has no such route", 404],
    ["the stores' body cannot be read", { format: 2, stores: "none" }],
  ])("cannot say, and never refuses, when %s", async (_name, stores) => {
    const { index, script } = service();
    script.stores = stores;
    expect(await index.vaultConversations()).toBeUndefined();
  });
});

describe("index.discoveries' answer — a row's held stands only beside the total (2026-12-19)", () => {
  const rows = () => [
    row("claude-code", { conversations: 353, held: 312 }),
    row("opencode", { conversations: null, held: null }),
    // a daemon before the counts sent neither, and a row of it keeps neither
    row("codex"),
  ];

  it("beside a total, every row's counts are as rosetta counted them", async () => {
    const { index, script, asked } = service();
    script.discoveries = rows();
    script.stores = { format: 2, stores: [store("out-claude-code", 312), store("sparks", 4)] };
    const answer = await index.discoveriesAnswer();
    expect(answer.vault).toEqual({ conversations: 316 });
    expect(answer.discoveries.map((d) => [d.kind, d.conversations, d.held])).toEqual([
      ["claude-code", 353, 312],
      ["opencode", null, null],
      ["codex", undefined, undefined],
    ]);
    expect(answer.discoveries[2]).not.toHaveProperty("held");
    expect([...asked].sort()).toEqual(["/api/discoveries", "/api/stores"]);
    expect(IndexDiscoveriesResult.parse(answer)).toMatchObject({ vault: { conversations: 316 } });
  });

  it.each([
    [
      "a store is still being read",
      { stores: [store("out-claude-code", 200, { state: "building", canonical_ready: false })] },
    ],
    [
      "a store is being rebuilt",
      { stores: [store("out-claude-code", 312, { state: "rebuilding", canonical_ready: false })] },
    ],
    [
      "an older index is still being split into stores",
      { stores: [store("out-claude-code", 312)], split: { state: "running" } },
    ],
    ["a store has failed", { stores: [store("out-claude-code", 312, { state: "failed" })] }],
  ])(
    "while %s: no total, every row's held is null, its conversations stand, and a row with no held keeps none",
    async (_name, stores) => {
      const { index, script } = service();
      script.discoveries = rows();
      script.stores = { format: 2, ...stores };
      const answer = await index.discoveriesAnswer();
      expect(answer).not.toHaveProperty("vault");
      expect(answer.discoveries.map((d) => [d.kind, d.conversations, d.held])).toEqual([
        ["claude-code", 353, null],
        ["opencode", null, null],
        ["codex", undefined, undefined],
      ]);
      expect(answer.discoveries[2]).not.toHaveProperty("held");
      // the door's own contract reads it
      expect(IndexDiscoveriesResult.parse(answer).discoveries[0]).toMatchObject({ held: null });
    },
  );

  it("when the stores cannot be read: no total and no held, and the roll call is still answered", async () => {
    const { index, script } = service();
    script.discoveries = rows();
    script.stores = 500;
    const answer = await index.discoveriesAnswer();
    expect(answer).not.toHaveProperty("vault");
    expect(answer.discoveries.map((d) => [d.kind, d.conversations, d.held])).toEqual([
      ["claude-code", 353, null],
      ["opencode", null, null],
      ["codex", undefined, undefined],
    ]);
  });

  it("reads the total first, then the rows: a store that finishes reading between the two reads leaves the total out beside them, never a held counted while it read beside a total counted after", async () => {
    const { index, script, asked } = service();
    // the store is still reading, and finishes the moment the roll call is read
    script.discoveries = [row("claude-code", { conversations: 353, held: 200 })];
    script.stores = {
      format: 2,
      stores: [store("out-claude-code", 200, { state: "building", canonical_ready: false })],
    };
    script.onRollCall = () => {
      script.stores = { format: 2, stores: [store("out-claude-code", 312)] };
    };
    const answer = await index.discoveriesAnswer();
    expect(asked).toEqual(["/api/stores", "/api/discoveries"]);
    expect(answer).not.toHaveProperty("vault");
    expect(answer.discoveries[0]?.held).toBeNull();
    // asked again with the store read whole: the total, and the rows' count beside it
    script.onRollCall = undefined;
    script.discoveries = [row("claude-code", { conversations: 353, held: 312 })];
    const again = await index.discoveriesAnswer();
    expect(again.vault).toEqual({ conversations: 312 });
    expect(again.discoveries[0]?.held).toBe(312);
  });
});
