import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  AgentsProfileSetsDeleteParams,
  AgentsProfileSetsDeleteResult,
  IndexClearParams,
  IndexClearResult,
  IndexStatus,
} from "../src/agent-index";
import { ComposeSparksListResult, SparkRecord } from "../src/compose";
import { ErrorData } from "../src/errors";
import {
  BulkId,
  bulkIdOf,
  bulkIdParts,
  ComposeSparksHistoryClearParams,
  ComposeSparksHistoryClearResult,
  ComposeSparksHistoryResult,
  HISTORY_CLEAR_REFUSALS,
  HistoryClearPreconditionDetails,
  HistoryClearUnavailableDetails,
  IndexBulksClearParams,
  IndexBulksClearResult,
  IndexBulksResult,
} from "../src/history-bulks";
import { METHODS, reachableFromTailnet } from "../src/methods";
import { PLUGIN_CAPABILITY_ELIGIBILITY } from "../src/plugins";
import { PEER_FIELDD_SCOPES, TAILNET_SCOPES } from "../src/registries";
import { HISTORY_KEPT_MOMENT, SetupMomentKey, SetupMomentParams } from "../src/setup";

// HR-V3, HR-V4 (2026-11-26) — History's bulks at the doors (S16): the read, the clear of one bulk, the sparks' own bulk
// in Settings → Sparks, and the small additions around them (a profile's delete, `index.clear`'s figures, the date a
// clear leaves on the status and on each spark, the update row's moment). What fieldd answers is fieldd's
// (`history-bulks-list.test.ts`, `history-bulks-clear.test.ts`, `spark-history-clear.test.ts` there); these hold the
// shapes both sides parse (EL9).

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");
// biome-ignore lint/suspicious/noExplicitAny: a fixture is any JSON, read and edited by each case
const fixture = (name: string): any =>
  JSON.parse(readFileSync(join(FIXTURES, `${name}.json`), "utf8"));
const roundTrip = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

describe("the doors (S16)", () => {
  const row = (method: string) => {
    const def = METHODS.find((m) => m.method === method);
    return def && { scope: def.scope, idempotent: def.idempotent, locality: def.locality };
  };

  it("reads and clears History's bulks on index.manage, a desktop's own act; only the read is idempotent", () => {
    expect(row("index.bulks")).toEqual({
      scope: "index.manage",
      idempotent: true,
      locality: "local",
    });
    expect(row("index.bulks.clear")).toEqual({
      scope: "index.manage",
      idempotent: false,
      locality: "local",
    });
  });

  // HR (mend, 2026-11-26): this case said sparks.use. That scope is in the phone's preset, so a phone's principal
  // passed the scope check of a door that deletes and only the handler refused it. Both doors moved to index.manage.
  it("reads and clears the sparks' own bulk on index.manage, the window's own, local; only the read is idempotent", () => {
    expect(row("compose.sparks.history")).toEqual({
      scope: "index.manage",
      idempotent: true,
      locality: "local",
    });
    expect(row("compose.sparks.history.clear")).toEqual({
      scope: "index.manage",
      idempotent: false,
      locality: "local",
    });
  });

  it("puts neither spark-history door's scope in TAILNET_SCOPES: a phone fails the scope check before any handler", () => {
    for (const method of ["compose.sparks.history", "compose.sparks.history.clear"]) {
      const def = METHODS.find((m) => m.method === method);
      if (def === undefined || def.scope === null) throw new Error(`${method} has no scope`);
      expect(TAILNET_SCOPES, method).not.toContain(def.scope);
      expect(PEER_FIELDD_SCOPES, method).not.toContain(def.scope);
      expect(reachableFromTailnet(def), method).toBe(false);
      expect(PLUGIN_CAPABILITY_ELIGIBILITY[def.scope], method).toBeUndefined();
    }
  });

  it("are one-shot calls, never subscriptions", () => {
    for (const method of [
      "index.bulks",
      "index.bulks.clear",
      "compose.sparks.history",
      "compose.sparks.history.clear",
    ])
      expect(METHODS.find((m) => m.method === method)?.subscription, method).toBeUndefined();
  });
});

describe("a bulk's id (S15.1)", () => {
  it("is sparks, profile:<set>, ran:<kind> or out:<kind>", () => {
    for (const id of ["sparks", "profile:work", "profile:native", "ran:claude-code", "out:codex"])
      expect(BulkId.safeParse(id).success, id).toBe(true);
    for (const id of [
      "",
      "spark",
      "sparks:x",
      "profile:",
      "profile:-work",
      "profile:Work",
      "ran:",
      "ran:Claude",
      "ran:1code",
      "out:codex/x",
      "here-claude-code",
      "team:x",
    ])
      expect(BulkId.safeParse(id).success, id).toBe(false);
  });

  it("reads into its parts and back", () => {
    expect(bulkIdParts("sparks")).toEqual({ of: "sparks" });
    expect(bulkIdParts("profile:work")).toEqual({ of: "profile", set: "work" });
    expect(bulkIdParts("ran:claude-code")).toEqual({ of: "ran-here", kind: "claude-code" });
    expect(bulkIdParts("out:codex")).toEqual({ of: "outside", kind: "codex" });
    expect(bulkIdParts("here-claude-code")).toBeUndefined();
    for (const id of ["sparks", "profile:work", "ran:claude-code", "out:codex"]) {
      const parts = bulkIdParts(id);
      expect(parts && bulkIdOf(parts), id).toBe(id);
    }
  });
});

describe("index.bulks (S16 item 1)", () => {
  it("reads each kind of bulk from the fixture, with what each names", () => {
    const raw = fixture("history-bulks.valid");
    const answer = IndexBulksResult.parse(raw);
    expect(answer.bulks.map((bulk) => [bulk.id, bulk.kind, bulk.state])).toEqual([
      ["ran:claude-code", "ran-here", "kept"],
      ["out:claude-code", "outside", "kept"],
      ["out:codex", "outside", "waiting"],
      ["profile:work", "profile", "kept"],
      ["sparks", "sparks", "kept"],
    ]);
    const [ran, outside, waiting, profile, sparks] = answer.bulks;
    expect([ran?.agent, ran?.agentKind, ran?.root, ran?.readBytes]).toEqual([
      "claude",
      "claude-code",
      "~/.claude",
      null,
    ]);
    expect(outside?.broughtInAt).toBe("2026-11-26T05:31:00Z");
    expect([waiting?.sessions, waiting?.bytes, waiting?.census?.files]).toEqual([null, null, 41]);
    expect([profile?.profileSet, profile?.label, profile?.deleted, profile?.agents]).toEqual([
      "work",
      "Work",
      false,
      ["claude", "codex"],
    ]);
    expect(sparks?.sparks).toBe(14);
    expect([answer.keptBytes, answer.legacy]).toEqual([6802322226, null]);
    expect(roundTrip(answer)).toEqual(raw);
  });

  // HR-V4 (2026-11-27, S16 item 1 as amended): the fixture said 7,408,779,264, which is no sum of its rows.
  // The kept bytes are every bulk's bytes, the sparks' included, and the remnant's; a bulk waiting to be brought in
  // keeps nothing.
  it("holds the fixture's kept bytes to the sum of its bulks' bytes and the remnant's; a waiting bulk adds nothing", () => {
    const answer = IndexBulksResult.parse(fixture("history-bulks.valid"));
    const kept = answer.bulks.filter((bulk) => bulk.state !== "waiting");
    expect(kept.every((bulk) => typeof bulk.bytes === "number")).toBe(true);
    const sum = kept.reduce((total, bulk) => total + (bulk.bytes ?? 0), 0);
    expect(sum + (answer.legacy?.bytes ?? 0)).toBe(answer.keptBytes);
    expect(answer.keptBytes).toBe(1288490188 + 4402341478 + 440401920 + 671088640);
  });

  it("reads a kind, a state and an id this build does not know, and keeps the row", () => {
    const raw = fixture("history-bulks.valid");
    raw.bulks.push({ id: "team:x", kind: "team", state: "merging", sessions: 3, bytes: null });
    const answer = IndexBulksResult.parse(raw);
    const last = answer.bulks.at(-1);
    expect([last?.id, last?.kind, last?.state]).toEqual(["team:x", "unknown", "unknown"]);
  });

  it("reads the kept bytes as null while a bulk is still unmeasured, and refuses an answer without them", () => {
    const raw = fixture("history-bulks.measuring");
    const answer = IndexBulksResult.parse(raw);
    expect(answer.keptBytes).toBeNull();
    const reading = answer.bulks.find((bulk) => bulk.state === "reading");
    expect([reading?.id, reading?.sessions, reading?.bytes, reading?.readBytes]).toEqual([
      "out:claude-code",
      null,
      null,
      2147483648,
    ]);
    expect(roundTrip(answer)).toEqual(raw);
    // the door always writes the key: a missing one is not "unmeasured"
    const { keptBytes, ...missing } = fixture("history-bulks.valid");
    expect(keptBytes).toBe(6802322226);
    expect(IndexBulksResult.safeParse(missing).success).toBe(false);
    for (const wrong of [-1, 1.5, "6802322226", true])
      expect(IndexBulksResult.safeParse({ ...raw, keptBytes: wrong }).success, String(wrong)).toBe(
        false,
      );
  });

  // HR-V4 (2026-11-27, S16 item 1 as amended): a store rosetta lists as retired that no bulk names is still
  // History's. The answer counts such stores; an older fieldd's answer has no key, and reads as none.
  it("reads the retired stores no bulk names: none in the fixture, some measured, some not; an answer without the key parses", () => {
    const raw = fixture("history-bulks.valid");
    expect(raw.retired).toBeNull();
    expect(IndexBulksResult.parse(raw).retired).toBeNull();
    const some = IndexBulksResult.parse({
      ...raw,
      retired: { stores: 2, bytes: 5000 },
      keptBytes: raw.keptBytes + 5000,
    });
    expect([some.retired, some.keptBytes]).toEqual([{ stores: 2, bytes: 5000 }, 6802327226]);
    const unmeasured = IndexBulksResult.parse({
      ...raw,
      retired: { stores: 1, bytes: null },
      keptBytes: null,
    });
    expect([unmeasured.retired, unmeasured.keptBytes]).toEqual([{ stores: 1, bytes: null }, null]);
    const { retired, ...older } = raw;
    expect(retired).toBeNull();
    expect(IndexBulksResult.parse(older).retired ?? null).toBeNull();
    for (const wrong of [
      { stores: -1, bytes: 0 },
      { stores: 1 },
      { stores: 1.5, bytes: 0 },
      3,
      "one",
    ])
      expect(
        IndexBulksResult.safeParse({ ...raw, retired: wrong }).success,
        JSON.stringify(wrong),
      ).toBe(false);
  });

  it("reads the remnant when the split left one, and an answer with none", () => {
    const raw = fixture("history-bulks.valid");
    const kept = IndexBulksResult.parse({ ...raw, legacy: { state: "kept", bytes: 734003200 } });
    expect(kept.legacy).toEqual({ state: "kept", bytes: 734003200 });
    const { legacy, ...none } = raw;
    expect(legacy).toBeNull();
    expect(IndexBulksResult.parse(none).legacy).toBeUndefined();
  });
});

describe("index.bulks.clear and index.clear (S16 items 2, 3)", () => {
  const status = fixture("index-status.valid");

  it("asks for one bulk by its id, and answers what it cleared with the status", () => {
    expect(IndexBulksClearParams.parse({ bulk: "ran:claude-code" }).bulk).toBe("ran:claude-code");
    expect(IndexBulksClearParams.safeParse({ bulk: "here-claude-code" }).success).toBe(false);
    expect(IndexBulksClearParams.safeParse({}).success).toBe(false);
    const answer = IndexBulksClearResult.parse({
      cleared: { sessions: 312, bytes: 1288490188 },
      status,
    });
    expect(answer.cleared).toEqual({ sessions: 312, bytes: 1288490188 });
    expect(
      IndexBulksClearResult.parse({ cleared: { sessions: 3, bytes: null }, status }).cleared.bytes,
    ).toBeNull();
  });

  it("answers index.clear's figures, and an older fieldd's answer without them", () => {
    expect(
      IndexClearResult.parse({ status, cleared: { sessions: 2154, bytes: 5690831666 } }).cleared,
    ).toEqual({ sessions: 2154, bytes: 5690831666 });
    expect(IndexClearResult.parse({ status }).cleared).toBeUndefined();
  });

  // HR (mend, 2026-11-26): the answers above are `.passthrough()`, so a read of `cleared` passes with or without the
  // key in the schema. A refusal only the key can cause holds it.
  it("refuses a clear's figures that are not counts: a negative session count or byte count", () => {
    for (const cleared of [
      { sessions: -1, bytes: 0 },
      { sessions: 1, bytes: -1 },
      { sessions: 1, bytes: "5" },
    ]) {
      const name = JSON.stringify(cleared);
      expect(IndexClearResult.safeParse({ status, cleared }).success, name).toBe(false);
      expect(IndexBulksClearResult.safeParse({ status, cleared }).success, name).toBe(false);
    }
    expect(
      ComposeSparksHistoryClearResult.safeParse({
        cleared: { conversations: 212, bytes: -1 },
        sparks: 14,
        stopped: 1,
      }).success,
    ).toBe(false);
  });

  it("names the refusals' words, and their details parse as UNAVAILABLE's and PRECONDITION_FAILED's", () => {
    expect(HISTORY_CLEAR_REFUSALS).toEqual({
      SERVICE_INDEX: "index",
      SERVICE_COMPOSE: "compose",
      STATE_SPLITTING: "splitting",
      STATE_READING: "reading",
      STATE_SESSIONS_RUNNING: "sessions-running",
      STATE_SPARKS_RUNNING: "sparks-running",
      STATE_CLEAR_FAILED: "clear-failed",
      STATE_CLEARING: "clearing",
      REASON_STALE_CONFIRMATION: "stale-confirmation",
      REASON_SPARKS_BULK: "sparks-bulk",
      REASON_CLEAR_ITS_BULK: "clear-its-bulk",
    });
    const running = ErrorData.parse({
      kind: "UNAVAILABLE",
      retryable: true,
      details: { service: "index", state: "sessions-running", remaining: 2 },
    });
    expect(HistoryClearUnavailableDetails.parse(running.details).remaining).toBe(2);
    // a clear committed and not finished (S16 items 2, 3 and 8 as amended 2026-11-28): not retryable, I8's to finish
    const clearing = ErrorData.parse({
      kind: "UNAVAILABLE",
      retryable: false,
      details: { service: "index", state: "clearing" },
    });
    expect(HistoryClearUnavailableDetails.parse(clearing.details).state).toBe(
      HISTORY_CLEAR_REFUSALS.STATE_CLEARING,
    );
    const splitting = HistoryClearUnavailableDetails.parse({
      service: "index",
      state: "splitting",
    });
    expect(splitting.remaining).toBeUndefined();
    expect(HistoryClearPreconditionDetails.parse({ reason: "sparks-bulk" }).reason).toBe(
      "sparks-bulk",
    );
    expect(
      HistoryClearUnavailableDetails.safeParse({ service: "index", state: "x", remaining: -1 })
        .success,
    ).toBe(false);
  });

  // HR-V4 (2026-11-27, S16 item 8 as amended): "Couldn't stop ‹N› sparks." counts sparks, and `remaining`
  // counts runs. The Sparks clear's refusal carries both; an older fieldd's carries `remaining` alone.
  it("reads the Sparks clear's refusal with the sparks that would not stop beside the runs, and one without them", () => {
    const refused = ErrorData.parse({
      kind: "UNAVAILABLE",
      retryable: true,
      details: { service: "compose", state: "sparks-running", remaining: 3, sparks: 2 },
    });
    const details = HistoryClearUnavailableDetails.parse(refused.details);
    expect([details.state, details.remaining, details.sparks]).toEqual(["sparks-running", 3, 2]);
    const older = HistoryClearUnavailableDetails.parse({
      service: "compose",
      state: "sparks-running",
      remaining: 1,
    });
    expect([older.remaining, older.sparks]).toEqual([1, undefined]);
    // the details are open to unknown keys, so only a refusal the key causes holds it
    for (const wrong of [-1, 1.5, "2", null])
      expect(
        HistoryClearUnavailableDetails.safeParse({
          service: "compose",
          state: "sparks-running",
          remaining: 1,
          sparks: wrong,
        }).success,
        JSON.stringify(wrong),
      ).toBe(false);
  });
});

describe("a profile's delete asks about its history (S16 item 5; HR-D4)", () => {
  it("takes clear or keep, and an older window's ask with neither", () => {
    expect(AgentsProfileSetsDeleteParams.parse({ set: "work", history: "clear" }).history).toBe(
      "clear",
    );
    expect(AgentsProfileSetsDeleteParams.parse({ set: "work", history: "keep" }).history).toBe(
      "keep",
    );
    expect(AgentsProfileSetsDeleteParams.parse({ set: "work" }).history).toBeUndefined();
    expect(AgentsProfileSetsDeleteParams.safeParse({ set: "work", history: "purge" }).success).toBe(
      false,
    );
  });

  it("answers what became of the history, and an older fieldd's answer without it", () => {
    const cleared = AgentsProfileSetsDeleteResult.parse({
      deleted: true,
      stopped: 0,
      history: { state: "cleared", sessions: 88, bytes: 440401920 },
    });
    expect(cleared.history).toEqual({ state: "cleared", sessions: 88, bytes: 440401920 });
    expect(
      AgentsProfileSetsDeleteResult.parse({ deleted: true, stopped: 0, history: { state: "none" } })
        .history?.state,
    ).toBe("none");
    expect(
      AgentsProfileSetsDeleteResult.parse({
        deleted: true,
        stopped: 1,
        history: { state: "moved" },
      }).history?.state,
    ).toBe("unknown");
    expect(AgentsProfileSetsDeleteResult.parse({ deleted: true, stopped: 0 }).history).toBe(
      undefined,
    );
  });
});

describe("the date a clear leaves (S16 items 6, 9)", () => {
  it("rides index.status as clearedAt, epoch ms, and a status without it still reads", () => {
    const status = IndexStatus.parse(fixture("index-status.cleared"));
    expect(status.clearedAt).toBe(Date.parse("2026-11-26T06:30:00.000Z"));
    expect(IndexStatus.parse(fixture("index-status.valid")).clearedAt).toBeUndefined();
    expect(IndexStatus.safeParse({ ...fixture("index-status.valid"), clearedAt: -1 }).success).toBe(
      false,
    );
  });

  it("rides each spark as historyClearedAt (ISO), null or absent when never cleared", () => {
    const list = ComposeSparksListResult.parse(fixture("compose-sparks-list.cleared"));
    expect(list.sparks.map((spark) => spark.historyClearedAt)).toEqual([
      "2026-11-26T06:30:00.000Z",
      undefined,
    ]);
    // a cleared spark has no session: its next run starts a new conversation
    expect(list.sparks[0]?.session).toBeUndefined();
    expect(
      ComposeSparksListResult.parse(fixture("compose-sparks-list.valid")).sparks[0]
        ?.historyClearedAt,
    ).toBeUndefined();
    const record = SparkRecord.parse({
      format: 1,
      ...fixture("compose-sparks-list.valid").sparks[1],
      historyClearedAt: null,
    });
    expect(record.historyClearedAt).toBeNull();
  });

  // HR (mend, 2026-11-26): a spark's summary and record are `.passthrough()`, so the read above holds even without the
  // key. A refusal only the key can cause holds it: a historyClearedAt that is not an ISO string is refused.
  it("refuses a historyClearedAt that is not a date's string: a boolean, an object, a number", () => {
    const list = fixture("compose-sparks-list.cleared");
    const spark = fixture("compose-sparks-list.valid").sparks[1];
    for (const wrong of [true, { at: "2026-11-26T06:30:00.000Z" }, 1795674600000]) {
      const name = JSON.stringify(wrong);
      const [first, ...rest] = list.sparks;
      expect(
        ComposeSparksListResult.safeParse({
          ...list,
          sparks: [{ ...first, historyClearedAt: wrong }, ...rest],
        }).success,
        name,
      ).toBe(false);
      expect(
        SparkRecord.safeParse({ format: 1, ...spark, historyClearedAt: wrong }).success,
        name,
      ).toBe(false);
    }
  });
});

describe("the sparks' own bulk (S16 items 7, 8)", () => {
  it("reads what it keeps: each spark, the sparks you deleted, the whole, and when it was cleared", () => {
    const raw = fixture("spark-history.valid");
    const history = ComposeSparksHistoryResult.parse(raw);
    expect(history.state).toBe("kept");
    expect(history.sparks[0]).toEqual({
      id: "sp-0a1b2c3d4e5f6a7b",
      conversations: 96,
      lastActiveAt: 1764118000000,
      bytes: null,
    });
    expect(history.deleted).toEqual({ sparks: 3, conversations: 52, bytes: null });
    expect(history.total).toEqual({ sparks: 14, conversations: 212, bytes: 671088640 });
    expect(history.clearedAt).toBeNull();
    expect(roundTrip(history)).toEqual(raw);
  });

  it("reads a clear's date as epoch ms, as the door writes it, an ISO one tolerantly, and a state it does not know as unknown", () => {
    const raw = fixture("spark-history.valid");
    expect(ComposeSparksHistoryResult.parse({ ...raw, clearedAt: 1795674600000 }).clearedAt).toBe(
      1795674600000,
    );
    expect(
      ComposeSparksHistoryResult.parse({ ...raw, clearedAt: "2026-11-26T09:12:00.000Z" }).clearedAt,
    ).toBe("2026-11-26T09:12:00.000Z");
    expect(ComposeSparksHistoryResult.parse({ ...raw, state: "trimming" }).state).toBe("unknown");
  });

  // HR (mend, 2026-11-26): the answer is `.passthrough()`; a refusal only the key can cause holds it.
  it("refuses a clear's date that is neither: a boolean, an object, a negative number", () => {
    const raw = fixture("spark-history.valid");
    for (const wrong of [false, { ms: 1795674600000 }, -1, ""])
      expect(
        ComposeSparksHistoryResult.safeParse({ ...raw, clearedAt: wrong }).success,
        JSON.stringify(wrong),
      ).toBe(false);
  });

  it("answers its clear: the conversations and bytes, the sparks, the runs it stopped", () => {
    expect(
      ComposeSparksHistoryClearResult.parse({
        cleared: { conversations: 212, bytes: 671088640 },
        sparks: 14,
        stopped: 1,
      }),
    ).toEqual({ cleared: { conversations: 212, bytes: 671088640 }, sparks: 14, stopped: 1 });
  });
});

describe("the update row History owes once (S15.5; HR-D31)", () => {
  it("is the moment history-kept, a moment key a window answers and never owes", () => {
    expect(HISTORY_KEPT_MOMENT).toBe("history-kept");
    expect(SetupMomentKey.safeParse(HISTORY_KEPT_MOMENT).success).toBe(true);
    expect(SetupMomentParams.parse({ moment: HISTORY_KEPT_MOMENT, state: "retired" }).moment).toBe(
      HISTORY_KEPT_MOMENT,
    );
    expect(
      SetupMomentParams.safeParse({ moment: HISTORY_KEPT_MOMENT, state: "owed" }).success,
    ).toBe(false);
  });
});

it("validates managed confirmations on each local clear door and keeps legacy shapes", () => {
  const clearToken = "b".repeat(64);
  for (const schema of [IndexBulksClearParams, IndexClearParams, ComposeSparksHistoryClearParams]) {
    const base = schema === IndexBulksClearParams ? { bulk: "profile:work" } : {};
    expect(schema.parse(base)).toEqual(base);
    expect(schema.parse({ ...base, clearToken })).toEqual({ ...base, clearToken });
    expect(schema.safeParse({ ...base, clearToken: "profile-work-g2" }).success).toBe(false);
  }
});
