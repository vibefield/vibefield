import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  AGENT_FIELD,
  AgentFieldRow,
  type AgentListResult,
  type AgentSessionSummary,
  AgentSubscribeParams,
  type Principal,
} from "@vibefield/contracts";
import type { AgentMonitorState } from "@vibefield/puppeteer-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  attachableRows,
  boardFloor,
  createFieldSubscription,
  diffFieldRows,
  FieldProjection,
  folderNameOf,
  malformedBoardAsk,
  projectDeskRow,
  projectFieldRow,
  refuseBoardAsk,
  routedBoardAsk,
} from "../src/agent-field";
import { foldStatus, mirrorOf } from "../src/agent-sessions";
import { managedSummary as summary } from "./agent-field-summary";

/** puppeteer's own state, at the pinned revision. */
const STATE = JSON.parse(
  readFileSync(
    join(
      dirname(fileURLToPath(import.meta.url)),
      "../../contracts/fixtures/agent-monitor-state.valid.json",
    ),
    "utf8",
  ),
) as AgentMonitorState;

// S2 (the landing review, 2026-10-01) — who may ask which board, as ONE pure
// function the handler and the subscription forwarder both ask: every refusal,
// and the asks that stand, by principal kind.
describe("refuseBoardAsk — who may ask which board", () => {
  const refused = (principal: Principal["kind"], ask: Parameters<typeof refuseBoardAsk>[1]) => {
    const error = refuseBoardAsk(principal, ask);
    return error === null
      ? null
      : { kind: error.kind, retryable: error.retryable, details: error.details };
  };

  it("keeps the full fold on its device: refused to a peer, to the mesh, and with a cadence it cannot honour", () => {
    // absent params ARE the full fold
    expect(refused("peer-fieldd", {})).toEqual({
      kind: "FORBIDDEN_SCOPE",
      retryable: false,
      details: { projection: "full" },
    });
    expect(refused("peer-fieldd", { projection: "full" })?.kind).toBe("FORBIDDEN_SCOPE");
    expect(refused("local-token", { projection: "full", scope: "mesh" })?.kind).toBe(
      "PRECONDITION_FAILED",
    );
    expect(refused("local-token", { projection: "full", minIntervalMs: 250 })?.kind).toBe(
      "PRECONDITION_FAILED",
    );
    expect(refused("local-token", { heartbeatMs: 1_000 })?.kind).toBe("PRECONDITION_FAILED");
    // …and a window, the shell and a plugin read it here as they always have
    for (const principal of ["local-token", "shell-main", "plugin"] as const)
      expect(refused(principal, {}), principal).toBeNull();
  });

  it("keeps the full fold off the phone too (SP-L4, DS wave 2 landing): a bare ask from a tailnet principal is refused, field stands", () => {
    // a phone's `agent.subscribe {}` used to be the whole fold at the 16 ms tick
    expect(refused("tailnet", {})).toEqual({
      kind: "FORBIDDEN_SCOPE",
      retryable: false,
      details: { projection: "full" },
    });
    expect(refused("tailnet", { projection: "full" })?.kind).toBe("FORBIDDEN_SCOPE");
    expect(refused("tailnet", { projection: "field" })).toBeNull();
    expect(refused("tailnet", { projection: "field", scope: "mesh" })).toBeNull();
  });

  it("PG-2 — serves the remote cut to the phone at its home's mesh (SP-L4 as amended) and to a self peer daemon at the local scope", () => {
    expect(refused("tailnet", { projection: "remote", scope: "mesh" })).toBeNull();
    expect(refused("tailnet", { projection: "remote" })).toBeNull();
    expect(
      refused("peer-fieldd", { projection: "remote", minIntervalMs: 100, heartbeatMs: 1_000 }),
    ).toBeNull();
    expect(refused("local-token", { projection: "remote" })).toBeNull();
    // a peer asking the mesh is one daemon aggregating another's (DS-L4)
    expect(refused("peer-fieldd", { projection: "remote", scope: "mesh" })).toEqual({
      kind: "FORBIDDEN_SCOPE",
      retryable: false,
      details: { scope: "mesh" },
    });
    // and the model stays this desktop's windows', with the phone pointed at remote
    expect(refuseBoardAsk("tailnet", { projection: "model" })?.message).toContain("remote");
    expect(refuseBoardAsk("peer-fieldd", { projection: "model" })?.message).toContain("remote");
  });

  it("PG-2 — `desk` retired into `remote`: an ask for it is malformed, whoever asks", () => {
    // the door parses every ask before the gate: an older desktop's relay asking
    // `desk` is refused PRECONDITION_FAILED and reads this desktop as another version
    expect(AgentSubscribeParams.safeParse({ projection: "desk" }).success).toBe(false);
    expect(AgentSubscribeParams.safeParse({ projection: "desk", scope: "mesh" }).success).toBe(
      false,
    );
    expect(malformedBoardAsk().message).not.toContain("desk");
  });

  it("keeps the mesh for this desktop's clients (DS-L4), without a heartbeat", () => {
    for (const projection of ["field", "remote"] as const) {
      expect(refused("peer-fieldd", { projection, scope: "mesh" }), projection).toEqual({
        kind: "FORBIDDEN_SCOPE",
        retryable: false,
        details: { scope: "mesh" },
      });
      expect(
        refused("local-token", { projection, scope: "mesh", heartbeatMs: 1_000 }),
        projection,
      ).toMatchObject({ kind: "PRECONDITION_FAILED" });
    }
    expect(refused("tailnet", { projection: "field", scope: "mesh" })).toBeNull();
    expect(refused("local-token", { projection: "field", scope: "mesh" })).toBeNull();
  });

  it("PG-9 — a cursor is asked of the mesh board alone: `since` on one desktop's board or the full fold is refused, and a routed ask never carries one", () => {
    const since = { "dev-b": { epoch: "boot-dev-b.3", revision: 41 } };
    // the mesh board answers cursors: a phone and a window may name them there
    expect(refused("tailnet", { projection: "remote", scope: "mesh", since })).toBeNull();
    expect(refused("local-token", { projection: "model", scope: "mesh", since })).toBeNull();
    // one desktop's board keeps no cursor answer, and an option that cannot be honoured is refused (MF-1h)
    for (const ask of [
      { projection: "remote" as const, since },
      { projection: "field" as const, since },
      { since },
    ])
      for (const principal of ["local-token", "peer-fieldd", "tailnet"] as const) {
        const answer = refused(principal, ask);
        expect(answer, `${principal} ${JSON.stringify(ask)}`).not.toBeNull();
        expect(answer?.kind === "PRECONDITION_FAILED" || answer?.kind === "FORBIDDEN_SCOPE").toBe(
          true,
        );
      }
    expect(refused("local-token", { projection: "remote", since })?.kind).toBe(
      "PRECONDITION_FAILED",
    );
    // a routed board ask is one desktop's board at its owner: a cursor never rides it to an owner
    expect(() =>
      routedBoardAsk("tailnet", { projection: "remote", device: "dev-b", since }),
    ).toThrow(expect.objectContaining({ kind: "PRECONDITION_FAILED" }));
    expect(routedBoardAsk("tailnet", { projection: "remote", device: "dev-b" })).not.toHaveProperty(
      "since",
    );
  });

  it("lets the content-free field through for everyone who reaches the door", () => {
    for (const principal of ["tailnet", "local-token", "peer-fieldd", "shell-main"] as const) {
      expect(refused(principal, { projection: "field" }), principal).toBeNull();
      expect(
        refused(principal, { projection: "field", minIntervalMs: 250, heartbeatMs: 1_000 }),
        principal,
      ).toBeNull();
    }
  });

  it("says what a malformed ask should have been", () => {
    const error = malformedBoardAsk();
    expect(error.kind).toBe("PRECONDITION_FAILED");
    expect(error.retryable).toBe(false);
    expect(error.message).toContain('projection?: "full" | "field" | "model" | "remote"');
  });
});

// PG-2 (PG-D8 (a)) — the floor each board ask is served at, by projection and
// the caller's kind, in the one function the handler and the forwarder share.
describe("boardFloor — the floor a board is served at", () => {
  it("serves the phone's remote at 1 s and every other screen's at 100 ms, slower on ask, never faster", () => {
    expect(boardFloor("tailnet", { projection: "remote" })).toBe(
      AGENT_FIELD.REMOTE_PHONE_MIN_INTERVAL_MS,
    );
    expect(boardFloor("tailnet", { projection: "remote", minIntervalMs: 100 })).toBe(1_000);
    expect(boardFloor("tailnet", { projection: "remote", minIntervalMs: 5_000 })).toBe(5_000);
    for (const principal of ["peer-fieldd", "local-token", "shell-main"] as const) {
      expect(boardFloor(principal, { projection: "remote" }), principal).toBe(
        AGENT_FIELD.REMOTE_MIN_INTERVAL_MS,
      );
      expect(boardFloor(principal, { projection: "remote", minIntervalMs: 16 }), principal).toBe(
        100,
      );
    }
    // the phone's 1 s is the remote cut's alone: its field stays at the field's floor
    expect(boardFloor("tailnet", { projection: "field" })).toBe(AGENT_FIELD.MIN_INTERVAL_MS);
    expect(boardFloor("local-token", { projection: "model" })).toBe(AGENT_FIELD.FULL_TICK_MS);
    expect(boardFloor("local-token", { projection: "model", minIntervalMs: 50 })).toBe(50);
  });
});

// MF-1 (§5, §10.2) — the field projection, its revision counters, and one
// subscriber's cadence. The fold rows come from `agent-field-summary.ts`,
// which says why they are built here rather than borrowed from the renderer.

const board = (...sessions: AgentSessionSummary[]): AgentListResult => ({ sessions });

/** THE ALLOWLIST. The contract names the field row's vocabulary, so the
 * contract is where this test reads it — a denylist of content names could
 * only ever refuse the leaks someone thought of, and `AgentFieldRow` is
 * `.passthrough()`, so one stray property in `projectFieldRow` would ride to
 * every phone unnoticed. */
const CONTRACT_KEYS = Object.keys(AgentFieldRow.shape).sort();
/** what the producer emits: the contract's keys, minus the counter the
 * projection itself does not stamp */
const PRODUCED_KEYS = CONTRACT_KEYS.filter((key) => key !== "revision");

/** A fold row carrying EVERY fact the projection can read and every piece of
 * content it must refuse. */
const maximalSummary = (): AgentSessionSummary => ({
  ...summary({
    status: "blocked",
    permissionTool: "Bash",
    alive: true,
    // pending + alive is the one summary that carries both the mirror and the
    // AR-4 pending fact, so the row can show every optional at once
    pending: "the adapter would not attach",
    cumulativeTokens: 900,
    contextPercent: 41,
    effort: { value: "high", intent: "observed" },
    git: { branch: "main" },
    lastAssistantText: "a reply that must never travel",
    title: "a title that must never travel",
  }),
  profileId: "work",
  lastActivityAt: "2026-09-13T10:06:00.000Z",
  // SP-1b — whose session it is, and who started it, the origin carrying a key the contract does not name
  spark: "sp-vela01",
  origin: { by: "flow", run: "fr-1", call: 2, note: "rides the passthrough and must never travel" },
  // ST-D5 — a person's Stop held for the run: its clock and stage, content-free
  stop: {
    sentAt: "2026-09-13T10:05:30.000Z",
    stage: "resent",
    unheardAt: "2026-09-13T10:05:36.000Z",
  },
  // TU-1 — the run has worked, and the profile it is filed under
  turnedAt: "2026-09-13T10:04:10.000Z",
  profileSet: "work-7f3a",
});

describe("projectFieldRow — facts kept, content dropped (§10.1)", () => {
  it("emits EXACTLY the keys the contract names — an allowlist, not a denylist", () => {
    // Over a summary that carries every content field there is, the produced
    // row's key set is the contract's own. A new property in `projectFieldRow`
    // — however innocently named — fails here, which is the only check that
    // scales: the row is `.passthrough()`, so nothing downstream would stop it.
    expect(Object.keys(projectFieldRow(maximalSummary())).sort()).toEqual(PRODUCED_KEYS);
    // and a sparse row is a SUBSET of the same vocabulary, never a superset
    for (const row of [
      projectFieldRow(summary({ monitor: false })),
      projectFieldRow(summary({})),
    ]) {
      for (const key of Object.keys(row)) expect(PRODUCED_KEYS).toContain(key);
    }
  });

  it("speaks the same vocabulary as the goldens the phone decodes", () => {
    // The contracts suite asserts the GOLDEN carries no content; this asserts
    // the PRODUCER and those goldens cannot drift apart — a fixture nobody
    // produces is a fixture that can quietly stop describing the product.
    // PJ-7 — the native id joined the row in a golden of its own: the slice's
    // is the kit's mirror and stays byte for byte as it shipped. SP-1b — the
    // spark and the origin joined it in another golden of their own, and
    // ST-D5's Stop the same way, and TU-1's turn and filed set.
    const rows = [
      "agent-field-slice.valid.json",
      "agent-field-snapshot.native-session.json",
      "agent-field-snapshot.spark.json",
      "agent-field-snapshot.stop.json",
      "agent-field-snapshot.turned.json",
    ].flatMap(
      (name) =>
        (
          JSON.parse(
            readFileSync(
              join(
                dirname(fileURLToPath(import.meta.url)),
                "..",
                "..",
                "contracts",
                "fixtures",
                name,
              ),
              "utf8",
            ),
          ) as { rows: Array<Record<string, unknown>> }
        ).rows,
    );
    const goldenKeys = [...new Set(rows.flatMap((row) => Object.keys(row)))].sort();
    // the golden exercises every field the contract names — no more, no less
    expect(goldenKeys).toEqual(CONTRACT_KEYS);
    // and every key this producer can emit is one that golden shows
    expect(PRODUCED_KEYS.filter((key) => !goldenKeys.includes(key))).toEqual([]);
  });

  it("carries no content, whatever the fold's row holds", () => {
    const row = projectFieldRow(
      summary({
        permissionTool: "Bash",
        lastAssistantText: "I will now rewrite the universe",
        title: "the universe",
      }),
    );
    const keys = Object.keys(row);
    for (const absent of ["monitor", "lastAssistantMessage", "title", "workspace", "sessionId"]) {
      expect(keys, `field row must not carry ${absent}`).not.toContain(absent);
    }
    // and the blocker keeps its shape, not its words
    expect(row.blockers).toEqual([
      { id: "perm-1", kind: "permission", since: "2026-09-13T10:04:00.000Z", tool: "Bash" },
    ]);
  });

  it("reads a permission's tool from puppeteer's real shape, and tolerates its absence", () => {
    expect(projectFieldRow(summary({ permissionTool: "Edit" })).blockers[0]?.tool).toBe("Edit");
    // a permission observed before its tool is known carries none — upstream's
    // own field is optional, so this must not invent one
    expect(projectFieldRow(summary({ permissionTool: null })).blockers[0]?.tool).toBeUndefined();
    expect(projectFieldRow(summary({})).blockers).toEqual([]);
  });

  it("rebuilds usage and context instead of spreading the mirror's own objects", () => {
    const row = projectFieldRow(summary({ cumulativeTokens: 900, contextPercent: 41 }));
    // no samples, no asOf — the phone keeps those ledgers itself
    expect(row.usage).toEqual({ cumulativeTokens: 900, burnRatePerMin: 120 });
    expect(row.context).toEqual({ usedPercent: 41, usedTokens: 82_000, windowTokens: 200_000 });
    expect(row.model).toEqual({ id: "claude-opus-5", displayName: "Opus 5" });
  });

  it("says no window's size while nothing is in it: an agent may name one first and work in another", () => {
    expect(projectFieldRow(summary({ contextPercent: 0 })).context).toEqual({
      usedPercent: 0,
      usedTokens: 0,
    });
  });

  // 2026-12-22 — puppeteer's state gives a window's figures as far as the agent does. Kimi's adapter counts a request's
  // tokens and never knows the window; OpenCode's knows it only where it is configured, and nothing here configures it.
  it.each([
    ["Kimi's", { usedTokens: 48, percentageSource: "unavailable" }, undefined],
    [
      "OpenCode's, no window configured",
      { usedTokens: 1_200, percentageSource: "unavailable" },
      undefined,
    ],
    [
      "one that says all of it",
      { usedTokens: 18, capacityTokens: 100, usedPercent: 18, percentageSource: "derived" },
      { usedPercent: 18, usedTokens: 18, windowTokens: 100 },
    ],
    ["one that says its share alone", { usedPercent: 18 }, { usedPercent: 18 }],
  ])(
    "a state keeps its row whatever it says of its window, and has a share only where it says one: %s",
    (_whose, context, share) => {
      const usage = { ...STATE.usage, costUsd: 0.5, costCoverage: "complete" };
      const { mirror } = mirrorOf({ ...STATE, usage, context } as AgentMonitorState);
      const row = projectDeskRow({ ...summary({}), monitor: mirror, status: foldStatus(mirror) });
      expect(row).toMatchObject({
        status: "blocked",
        statusSince: STATE.statusSince,
        model: { id: "model-card-v2" },
        usage: { cumulativeTokens: 12_345, costUsd: 0.5 },
      });
      expect(row.context).toEqual(share);
    },
  );

  it("reads effort tolerantly — it rides the mirror's passthrough, not its schema", () => {
    expect(
      projectFieldRow(summary({ effort: { value: "high", intent: "observed" } })).effort,
    ).toEqual({ value: "high", intent: "observed" });
    // `configured`/`asOf` are upstream's, not the field's
    expect(
      projectFieldRow(summary({ effort: { value: "low", configured: "high", asOf: "x" } })).effort,
    ).toEqual({ value: "low" });
    // a shape this projection cannot read is simply absent, never a throw
    expect(projectFieldRow(summary({ effort: { configured: "high" } })).effort).toBeUndefined();
    expect(projectFieldRow(summary({})).effort).toBeUndefined();
  });

  it("PJ-7 (Q3 (a)) — carries the conversation's provider-native id, so a History row finds the card it jumps to; the id, never the folder", () => {
    const row = projectFieldRow(summary({ cwd: "/Users/james/Projects/repo" }));
    expect(row.nativeSessionId).toBe("run-1-native");
    // the fold's own key stays home; only the id travels, by its contract name
    expect(Object.keys(row)).not.toContain("sessionId");
    expect(JSON.stringify(row)).not.toContain("/Users/james");
    // the id moves with the fold's (a configured claim corrected by observation)
    const corrected = projectFieldRow({ ...summary({}), sessionId: "observed-later" });
    expect(corrected.nativeSessionId).toBe("observed-later");
  });

  it("SP-1b — carries whose session it is and who started it, the origin rebuilt from its named fields", () => {
    const own = projectFieldRow({ ...summary({}), spark: "sp-vela01", origin: { by: "you" } });
    expect(own.spark).toBe("sp-vela01");
    expect(own.origin).toEqual({ by: "you" });
    const started = projectFieldRow({
      ...summary({}),
      origin: { by: "flow", run: "fr-1", call: 2, note: "rides the passthrough" },
    });
    // rebuilt, never spread: a key the contract does not name stays home
    expect(started.origin).toEqual({ by: "flow", run: "fr-1", call: 2 });
    // a run that is neither carries neither key at all
    const plain = Object.keys(projectFieldRow(summary({})));
    expect(plain).not.toContain("spark");
    expect(plain).not.toContain("origin");
  });

  it("SP-1e2 — a spark's agent carries its crew on the origin, rebuilt like the rest", () => {
    const crewed = projectFieldRow({
      ...summary({}),
      origin: { by: "spark", spark: "sp-vela01", crew: "cr-3n8w5t1v", note: "stays home" },
    });
    expect(crewed.origin).toEqual({ by: "spark", spark: "sp-vela01", crew: "cr-3n8w5t1v" });
    // an origin with no crew carries no crew key
    const uncrewed = projectFieldRow({
      ...summary({}),
      origin: { by: "spark", spark: "sp-vela01" },
    });
    expect(uncrewed.origin).toEqual({ by: "spark", spark: "sp-vela01" });
  });

  it("ST-D5 — carries the person's Stop, rebuilt from its named fields", () => {
    const stop = {
      sentAt: "2026-09-13T10:05:30.000Z",
      stage: "resent",
      unheardAt: "2026-09-13T10:05:36.000Z",
    };
    const held = projectFieldRow({
      ...summary({}),
      stop: { ...stop, note: "rides the passthrough" },
    });
    // rebuilt, never spread: a key the contract does not name stays home
    expect(held.stop).toEqual(stop);
    const heard = projectFieldRow({
      ...summary({}),
      stop: { sentAt: stop.sentAt, stage: "heard", heardBy: "status" },
    });
    expect(heard.stop).toEqual({ sentAt: stop.sentAt, stage: "heard", heardBy: "status" });
    // a run with no Stop carries no key at all
    expect(Object.keys(projectFieldRow(summary({})))).not.toContain("stop");
  });

  it("TU-1 — keeps the fold's turnedAt as it says it — a time, null kept, absent left off — and its filed set", () => {
    const fresh = projectFieldRow({ ...summary({}), turnedAt: null, profileSet: "work-7f3a" });
    expect(fresh.turnedAt).toBeNull();
    expect(fresh.profileSet).toBe("work-7f3a");
    const turned = projectFieldRow({ ...summary({}), turnedAt: "2026-09-13T10:04:10.000Z" });
    expect(turned.turnedAt).toBe("2026-09-13T10:04:10.000Z");
    // a fold row that says neither (a record from before TU-1, a run filed nowhere) carries neither key at all
    const older = Object.keys(projectFieldRow(summary({})));
    expect(older).not.toContain("turnedAt");
    expect(older).not.toContain("profileSet");
  });

  it("names the FOLDER and never the path (EL7 B1), honestly about git", () => {
    // The path carried the OS username and the shape of a person's disk to
    // every tailnet node the app admits; a card only ever drew the basename.
    expect(projectFieldRow(summary({ cwd: "/Users/james/Projects/repo" })).project).toEqual({
      name: "repo",
    });
    expect(
      JSON.stringify(projectFieldRow(summary({ cwd: "/Users/james/Projects/repo" }))),
    ).not.toContain("james");

    expect(projectFieldRow(summary({ cwd: "/repo", git: { branch: "mf/fd1" } })).project).toEqual({
      name: "repo",
      branch: "mf/fd1",
    });
    // looked, and this is not a repo — null is a fact a card can draw
    expect(projectFieldRow(summary({ cwd: "/repo", git: null })).project).toEqual({
      name: "repo",
      branch: null,
    });
    // a repo with no branch (a detached head) is the same honest null
    expect(projectFieldRow(summary({ cwd: "/repo", git: { branch: null } })).project).toEqual({
      name: "repo",
      branch: null,
    });
  });

  it("folderNameOf: both platforms' separators, and nothing to name at a root", () => {
    expect(folderNameOf("/Users/james/Projects/vibe-field")).toBe("vibe-field");
    expect(folderNameOf("/Users/james/Projects/vibe-field/")).toBe("vibe-field");
    expect(folderNameOf("/Users/james/Projects/vibe-field///")).toBe("vibe-field");
    expect(folderNameOf("C:\\Users\\james\\Projects\\repo")).toBe("repo");
    expect(folderNameOf("C:\\Users\\james\\Projects\\repo\\")).toBe("repo");
    expect(folderNameOf("\\\\server\\share\\repo")).toBe("repo");
    expect(folderNameOf("repo")).toBe("repo");
    // a root, a drive root, an empty path and an absent one name nothing
    expect(folderNameOf("/")).toBeUndefined();
    expect(folderNameOf("\\")).toBeUndefined();
    expect(folderNameOf("C:\\")).toBeUndefined();
    expect(folderNameOf("")).toBeUndefined();
    expect(folderNameOf(undefined)).toBeUndefined();
    // and a run with a root cwd and a branch still carries the branch
    expect(projectFieldRow(summary({ cwd: "/", git: { branch: "main" } })).project).toEqual({
      branch: "main",
    });
  });

  it("keeps the terminal join verbatim — it is what a card attaches through (G3)", () => {
    const terminal = {
      hosted: "local" as const,
      runtimeSessionId: "pty-9",
      cellBootId: "cell-2",
      workloadClass: "agent",
      replaced: "pty-8",
    };
    expect(projectFieldRow(summary({ terminal })).terminal).toEqual(terminal);
    expect(projectFieldRow(summary({ terminal: { hosted: "none" } })).terminal).toEqual({
      hosted: "none",
    });
  });

  it("takes liveness from the mirror when there is one", () => {
    expect(projectFieldRow(summary({ alive: true })).alive).toBe(true);
    expect(projectFieldRow(summary({ alive: false })).alive).toBe(false);
  });

  it("a pending row is ALIVE while its PTY is hosted — unobserved is not gone", () => {
    // AR-4 (ruled 2026-09-13). This run has no monitor: fieldd could not
    // re-attach, so nothing is driving it. Its PTY is still on this device's
    // floor and fieldd will re-adopt or resume it, so the run IS alive, and
    // `pending` is the field that says nobody is at the wheel. Answering
    // `alive: false` here would read as GONE and drop a live agent off a phone.
    const pending = projectFieldRow(
      summary({ monitor: false, pending: "the adapter would not attach", status: "unknown" }),
    );
    expect(pending.alive).toBe(true);
    expect(pending.pending).toBe("resume-when-idle");
    expect(pending.terminal?.hosted).toBe("local");
    // and its `statusSince` falls back to the moment this boot learned of it
    expect(pending.statusSince).toBe("2026-09-13T10:05:00.000Z");
    expect(pending.blockers).toEqual([]);
  });

  it("a witnessed exit outranks the mirror and the pane (MF-1f)", () => {
    // The run's process is over — fieldd watched it end — while the floor
    // still lists the PTY so the deck can show the dead pane with its resume
    // verb. The mirror may not have caught up (a reading in flight), and the
    // terminal is still `local`; neither may be allowed to report a corpse as
    // a working agent.
    const stale = projectFieldRow(summary({ exited: true, alive: true, status: "working" }));
    expect(stale.alive).toBe(false);
    expect(stale.terminal?.hosted).toBe("local");
    // and it is NOT pending — a different question, and a different verb
    expect(stale.pending).toBeUndefined();
    // after a restart nothing observed it at all, and the answer is the same
    const restarted = projectFieldRow(summary({ exited: true, monitor: false }));
    expect(restarted.alive).toBe(false);
  });

  it("without a mirror, the floor's listing is the whole witness", () => {
    // the PTY is gone: no mirror, nothing hosted, nothing to claim
    const gone = projectFieldRow(
      summary({
        monitor: false,
        pending: "the adapter would not attach",
        terminal: { hosted: "none" },
      }),
    );
    expect(gone.alive).toBe(false);
    // and a row carrying no terminal at all is not alive either — absence of a
    // PTY is not evidence of one
    const homeless = projectFieldRow(summary({ monitor: false, noTerminal: true }));
    expect(homeless.alive).toBe(false);
  });
});

describe("FieldProjection — the revision that makes an idle board free (§10.2)", () => {
  it("bumps a row's revision only when its PROJECTION changed", () => {
    const projection = new FieldProjection();
    expect(projection.apply(board(summary({ cumulativeTokens: 100 })))).not.toBeNull();
    expect(projection.snapshot().rows[0]?.revision).toBe(1);

    // the mirror revised (a usage sample landed) but nothing the field carries
    // moved: no frame at all
    const quiet = summary({ cumulativeTokens: 100 });
    quiet.monitor = { ...quiet.monitor!, revision: 99 };
    expect(projection.apply(board(quiet))).toBeNull();
    expect(projection.snapshot().rows[0]?.revision).toBe(1);

    // now a field fact moves
    expect(projection.apply(board(summary({ cumulativeTokens: 200 })))).not.toBeNull();
    expect(projection.snapshot().rows[0]?.revision).toBe(2);
  });

  it("an idle board sends nothing, ever", () => {
    const projection = new FieldProjection();
    projection.apply(board(summary(), summary({ runtimeRunId: "run-2" })));
    for (let i = 0; i < 50; i += 1) {
      expect(projection.apply(board(summary(), summary({ runtimeRunId: "run-2" })))).toBeNull();
    }
    expect(projection.revision).toBe(1);
  });

  it("chains `since` → `revision` across frames, and withdraws a row that left", () => {
    const projection = new FieldProjection();
    projection.apply(board(summary(), summary({ runtimeRunId: "run-2" })));
    expect(projection.revision).toBe(1);

    const first = projection.apply(board(summary({ status: "working" })));
    expect(first).toMatchObject({ since: 1, revision: 2, removed: ["run-2"] });
    expect(first?.upserts.map((row) => row.runtimeRunId)).toEqual(["run-1"]);

    const second = projection.apply(board(summary({ status: "blocked", permissionTool: "Bash" })));
    // a client applies this on top of what the first frame left it at
    expect(second).toMatchObject({ since: 2, revision: 3, removed: [] });
    expect(second?.upserts[0]?.revision).toBe(3);
    expect(projection.snapshot()).toMatchObject({ revision: 3 });
  });

  it("hands out copies, so a consumer cannot mutate the board it will diff against", () => {
    const projection = new FieldProjection();
    projection.apply(board(summary()));
    const snapshot = projection.snapshot();
    snapshot.rows[0]!.status = "blocked";
    expect(projection.snapshot().rows[0]?.status).toBe("idle");
    expect(projection.apply(board(summary()))).toBeNull();
  });
});

describe("attachableRows — F-M4 on the model's promise (PG-1a)", () => {
  // a desk row's two attach promises: the `terminal` join, and the backend's
  // own word on its model row, which knows nothing of this device's doors
  const promise = {
    id: "m-1",
    kind: "agent",
    status: "idle",
    attachable: true,
    writable: true,
    device: "desk-a",
  };
  const deskRow = (monitorRow?: Record<string, unknown>): AgentFieldRow =>
    ({
      ...projectFieldRow(summary({ status: "idle" })),
      revision: 3,
      ...(monitorRow !== undefined ? { monitorRow } : {}),
    }) as AgentFieldRow;

  it("withdraws the model row's attach and write promise with the join while the doors are down", () => {
    expect(deskRow(promise).terminal, "the row promised a join").toBeDefined();
    const [held] = attachableRows([deskRow(promise)], false);
    expect(held?.terminal).toBeUndefined();
    expect(held?.["monitorRow"]).toEqual({ ...promise, attachable: false, writable: false });
    // the keys keep their order, so a frame's bytes move by the two values alone
    expect(Object.keys(held?.["monitorRow"] as object)).toEqual(Object.keys(promise));
    // the ROW survives: an agent nothing can attach to is still working
    expect(held).toMatchObject({ kind: "claude", revision: 3 });
  });

  it("leaves both promises whole while the doors are up", () => {
    const [open] = attachableRows([deskRow(promise)], true);
    expect(open?.terminal).toBeDefined();
    expect(open?.["monitorRow"]).toEqual(promise);
  });

  it("adds no `writable` the backend did not declare, and leaves a row with no model row as it was", () => {
    const { writable: _undeclared, ...attachOnly } = promise;
    const [held] = attachableRows([deskRow(attachOnly)], false);
    expect(held?.["monitorRow"]).toEqual({ ...attachOnly, attachable: false });
    expect(held?.["monitorRow"]).not.toHaveProperty("writable");
    const plain = deskRow();
    const [bare] = attachableRows([plain], false);
    expect("monitorRow" in (bare as object)).toBe(false);
    // a model row that promised nothing is returned as the same object
    const quiet = deskRow({ ...promise, attachable: false, writable: false });
    const [same] = attachableRows([quiet], false);
    expect(same?.["monitorRow"]).toBe((quiet as Record<string, unknown>)["monitorRow"]);
  });
});

describe("diffFieldRows", () => {
  const row = (runtimeRunId: string, revision: number) =>
    ({ ...projectFieldRow(summary({ runtimeRunId })), revision }) as never;

  it("upserts what moved, removes what left, and repeats nothing", () => {
    const prev = [row("a", 1), row("b", 4)];
    const next = [row("a", 1), row("b", 5), row("c", 1)];
    const diff = diffFieldRows(prev, next);
    expect(diff.upserts.map((r) => r.runtimeRunId)).toEqual(["b", "c"]);
    expect(diff.removed).toEqual([]);
    expect(diffFieldRows(next, [row("a", 1)])).toEqual({ upserts: [], removed: ["b", "c"] });
  });
});

describe("createFieldSubscription — one subscriber's floor (§5)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  /** the fold's own publish stream, as `AgentRuntimeService.subscribe` gives it */
  function fold(initial: AgentListResult) {
    let current = initial;
    const listeners = new Set<(rows: AgentListResult) => void>();
    return {
      list: () => current,
      subscribe: (fn: (rows: AgentListResult) => void) => {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
      publish(next: AgentListResult) {
        current = next;
        for (const fn of [...listeners]) fn(next);
      },
      get subscribers() {
        return listeners.size;
      },
    };
  }

  it("answers a snapshot now and coalesces a burst into one trailing frame", () => {
    const source = fold(board(summary()));
    const frames: unknown[] = [];
    const sub = createFieldSubscription({
      list: source.list,
      subscribe: source.subscribe,
      emit: (delta) => frames.push(delta),
      minIntervalMs: 250,
    });
    expect(sub.snapshot).toMatchObject({ revision: 1 });
    expect(sub.snapshot.rows).toHaveLength(1);

    // twenty publishes inside one window
    for (let i = 0; i < 20; i += 1) {
      source.publish(board(summary({ status: i % 2 === 0 ? "working" : "idle" })));
    }
    source.publish(board(summary({ status: "blocked", permissionTool: "Bash" })));
    expect(frames).toHaveLength(0);
    vi.advanceTimersByTime(249);
    expect(frames).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(frames).toHaveLength(1);
    // ONE frame, carrying the LAST state — the flaps in between are not
    // history the field owes anyone, they are what a 250 ms floor MEANS
    expect(frames[0]).toMatchObject({ since: 1, revision: 2 });
    const [frame] = frames as [{ upserts: { status: string }[] }];
    expect(frame.upserts.map((row) => row.status)).toEqual(["blocked"]);
    sub.dispose();
  });

  it("withholds the attach join on the SNAPSHOT and on every DELTA (F-M4)", () => {
    // The door is the field's second carrier, and the withholding used to live
    // in the store publisher alone. Both legs of one board now read the same
    // gate through one function, so a card cannot be tappable over one and bare
    // over the other.
    const source = fold(board(summary({ status: "idle" })));
    const frames: Array<{ upserts: Array<Record<string, unknown>> }> = [];
    let published = false;
    const sub = createFieldSubscription({
      list: source.list,
      subscribe: source.subscribe,
      emit: (delta) => frames.push(delta as never),
      minIntervalMs: 250,
      terminalPublished: () => published,
    });
    expect(sub.snapshot.rows[0]?.terminal, "the snapshot withholds it").toBeUndefined();
    // the ROW survives — an agent nothing can attach to is still working
    expect(sub.snapshot.rows[0]).toMatchObject({ kind: "claude", alive: true });

    source.publish(board(summary({ status: "working" })));
    vi.advanceTimersByTime(250);
    expect(frames[0]?.upserts[0]?.["terminal"], "and so does the delta").toBeUndefined();

    // the doors come up: the next frame carries the join again
    published = true;
    source.publish(board(summary({ status: "blocked", permissionTool: "Bash" })));
    vi.advanceTimersByTime(250);
    expect(frames[1]?.upserts[0]?.["terminal"]).toMatchObject({ hosted: "local" });
    sub.dispose();
  });

  it("re-presents the board at its revision when the gate flips, with no change of its own (PG-1d)", () => {
    // F-M4's residual: the gate is read at SEND time, so an idle board kept a
    // stale join, and since PG-1a a stale attach promise, until its next
    // change. `represent()` sends ONE snapshot at the revision the subscriber
    // holds: the rows' own facts did not move, so the revision does not either
    // (MF-1h), and the chain goes on from it.
    const source = fold(board(summary({ status: "idle" })));
    const frames: Array<{ frame: Record<string, unknown>; kind: string }> = [];
    let published = true;
    const sub = createFieldSubscription({
      list: source.list,
      subscribe: source.subscribe,
      emit: (frame, kind) => frames.push({ frame: frame as never, kind }),
      minIntervalMs: 250,
      epoch: "boot.1",
      terminalPublished: () => published,
    });
    expect(sub.snapshot.rows[0]?.terminal).toMatchObject({ hosted: "local" });
    const revision = sub.snapshot.revision;
    const rowsOf = (at: number) => frames[at]?.frame["rows"] as Array<Record<string, unknown>>;

    published = false;
    sub.represent();
    expect(frames, "at the floor, like any frame").toHaveLength(0);
    vi.advanceTimersByTime(250);
    expect(frames).toHaveLength(1);
    expect(frames[0]).toMatchObject({ kind: "snapshot", frame: { epoch: "boot.1", revision } });
    expect(rowsOf(0)[0]?.["terminal"], "the join withdrawn").toBeUndefined();
    expect(rowsOf(0)[0], "the row stands").toMatchObject({ kind: "claude", alive: true });

    // the chain goes on from the snapshot's revision
    source.publish(board(summary({ status: "working" })));
    vi.advanceTimersByTime(250);
    expect(frames[1]).toMatchObject({
      kind: "delta",
      frame: { since: revision, revision: revision + 1 },
    });

    // and back: the join restored, still at the revision the subscriber holds
    published = true;
    sub.represent();
    vi.advanceTimersByTime(250);
    expect(frames[2]).toMatchObject({ kind: "snapshot", frame: { revision: revision + 1 } });
    expect(rowsOf(2)[0]?.["terminal"]).toMatchObject({ hosted: "local" });
    vi.advanceTimersByTime(1_000);
    expect(frames, "one snapshot per flip, nothing after").toHaveLength(3);
    sub.dispose();
  });

  it("carries the join by default — a caller with no tailnet question to ask", () => {
    const source = fold(board(summary({ status: "idle" })));
    const sub = createFieldSubscription({
      list: source.list,
      subscribe: source.subscribe,
      emit: () => {},
    });
    expect(sub.snapshot.rows[0]?.terminal).toMatchObject({ hosted: "local" });
    sub.dispose();
  });

  it("sends nothing for a burst that ends where it started", () => {
    // The honest consequence of a trailing-edge floor: a run that flapped
    // working → idle → working inside one window is, at the end of that
    // window, exactly what the subscriber already believes. Sending a frame
    // would cost a phone's radio to tell it nothing.
    const source = fold(board(summary({ status: "idle" })));
    const frames: unknown[] = [];
    const sub = createFieldSubscription({
      list: source.list,
      subscribe: source.subscribe,
      emit: (delta) => frames.push(delta),
      minIntervalMs: 250,
    });
    for (const status of ["working", "blocked", "working", "idle"] as const) {
      source.publish(board(summary({ status })));
    }
    vi.advanceTimersByTime(250);
    expect(frames).toEqual([]);
    sub.dispose();
  });

  it("stays silent when the window's publishes changed nothing the field carries", () => {
    const source = fold(board(summary({ cumulativeTokens: 10 })));
    const frames: unknown[] = [];
    const sub = createFieldSubscription({
      list: source.list,
      subscribe: source.subscribe,
      emit: (delta) => frames.push(delta),
      minIntervalMs: 250,
    });
    for (let i = 0; i < 5; i += 1) {
      const quiet = summary({ cumulativeTokens: 10 });
      quiet.monitor = { ...quiet.monitor!, revision: 100 + i };
      source.publish(board(quiet));
    }
    vi.advanceTimersByTime(1_000);
    expect(frames).toEqual([]);
    sub.dispose();
  });

  it("keeps each subscriber's cadence and revision chain to itself", () => {
    const source = fold(board(summary()));
    const fast: unknown[] = [];
    const slow: unknown[] = [];
    const a = createFieldSubscription({
      list: source.list,
      subscribe: source.subscribe,
      emit: (delta) => fast.push(delta),
      minIntervalMs: 100,
    });
    const b = createFieldSubscription({
      list: source.list,
      subscribe: source.subscribe,
      emit: (delta) => slow.push(delta),
      minIntervalMs: 1_000,
    });
    source.publish(board(summary({ status: "working" })));
    vi.advanceTimersByTime(100);
    expect(fast).toHaveLength(1);
    expect(slow).toHaveLength(0);

    source.publish(board(summary({ status: "blocked", permissionTool: "Bash" })));
    vi.advanceTimersByTime(900);
    expect(fast).toHaveLength(2);
    // the slow reader got ONE frame carrying both moves, chained from its own
    // snapshot revision — not from the fast reader's
    expect(slow).toHaveLength(1);
    expect(slow[0]).toMatchObject({ since: 1, revision: 2 });
    a.dispose();
    b.dispose();
  });

  it("defaults to the registry's floor and lets go of the fold on dispose", () => {
    const source = fold(board(summary()));
    const frames: unknown[] = [];
    const sub = createFieldSubscription({
      list: source.list,
      subscribe: source.subscribe,
      emit: (delta) => frames.push(delta),
    });
    expect(source.subscribers).toBe(1);
    source.publish(board(summary({ status: "working" })));
    vi.advanceTimersByTime(249);
    expect(frames).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(frames).toHaveLength(1);

    sub.dispose();
    expect(source.subscribers).toBe(0);
    source.publish(board(summary({ status: "blocked" })));
    vi.advanceTimersByTime(5_000);
    expect(frames).toHaveLength(1);
  });

  it("logs a throwing consumer instead of tearing the fold's publish down", () => {
    const source = fold(board(summary()));
    const errors: unknown[] = [];
    const sub = createFieldSubscription({
      list: source.list,
      subscribe: source.subscribe,
      emit: () => {
        throw new Error("socket died mid-frame");
      },
      minIntervalMs: 10,
      onError: (error) => errors.push(error),
    });
    source.publish(board(summary({ status: "working" })));
    expect(() => vi.advanceTimersByTime(10)).not.toThrow();
    expect(errors).toHaveLength(1);
    sub.dispose();
  });
});
