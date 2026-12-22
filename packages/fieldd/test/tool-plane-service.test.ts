import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type AgentProfileSet,
  type IndexSearchResult,
  type NativeDoorOpen,
  personaSetsOf,
  type SparkRecord,
} from "@vibefield/contracts";
import { AuditActionV1 } from "@vibefield/contracts/diagnostics";
import { afterEach, describe, expect, it } from "vitest";
import {
  type ToolPlaneAudit,
  ToolPlaneService,
  type ToolPlaneServiceOptions,
} from "../src/tool-plane";
import { REASK_MS } from "../src/tool-plane/door";
import { MCP_MODERN } from "../src/tool-plane/mcp";
import { NeedsQueue } from "../src/tool-plane/rooms/you/queue";
import { NeedsStore } from "../src/tool-plane/rooms/you/store";

// MT-0 — the tool plane end to end inside fieldd, with the floor and the lane link faked (CP-1b's witness, widened).
// Each caller is listed its audience's rows (MT-D2): a spark every served row, a settled plain run the `agent` rows
// (History and the projects list), and a pane, the outside and an unsettled run nothing, with one plain line each.
// Every call is held to its row again at the call (MT-L2), held to the caller's own profiles, written to the audit log
// as the caller's before it answers (CP-L6), and refused as a fact the model reads, never a protocol error. CP-3 adds
// the you room over a real needs-you queue: a spark's ask_user and every settled agent's notify. TU-1 (Q3) places a
// plain run by the one rule the rooms read (`profileSetOfRun`).

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const META = {
  "io.modelcontextprotocol/protocolVersion": MCP_MODERN,
  "io.modelcontextprotocol/clientCapabilities": {},
};
const SPARK: SparkRecord = {
  format: 1,
  id: "sp-7k2m9q4x",
  name: "Vela",
  face: { seed: 7 },
  agent: "claude",
  profiles: ["native"],
  thinksUnder: "native",
  folder: "/f/sparks/vela",
  createdAt: "2026-10-29T11:00:00.000Z",
  updatedAt: "2026-10-29T11:00:00.000Z",
};
const set = (id: string, runtimeId: string): AgentProfileSet => ({
  id,
  kind: id === "native" ? "native" : "managed",
  label: id,
  default: id === "native",
  createdAt: "2026-10-01T00:00:00.000Z",
  personas: [
    {
      provider: "claude",
      profileId: `claude:${id}`,
      label: "claude",
      kind: "managed",
      createdAt: "2026-10-01T00:00:00.000Z",
      identity: { loggedIn: true, verifiedAt: "2026-10-01T00:00:00.000Z" },
      runtimeId,
    },
  ],
});
const SETS = [set("native", "rt-native"), set("work", "rt-work")];

const door = (connId: string, laneId: number, terminalSessionId?: string): NativeDoorOpen => ({
  connId,
  laneId,
  state: "open",
  caller: { pid: 4242, startedAtMs: 1793270000000 },
  ...(terminalSessionId ? { pane: { terminalSessionId, depth: 1 } } : {}),
});

// The lanes: 1001 a spark, 1002 a plain run filed under "work", 1003 a run naming a spark no store holds, 1004 a run
// whose record does not verify, 1005 a pane with no run, 1006 a caller outside every pane.
const DOORS = [
  door("c-spark", 1001, "sess-vela"),
  door("c-plain", 1002, "sess-plain"),
  door("c-forged", 1003, "sess-forged"),
  door("c-unread", 1004, "sess-unread"),
  door("c-pane", 1005, "sess-shell"),
  door("c-out", 1006),
];

function harness(
  opts: {
    /** doors beyond DOORS (TU-1's) */
    doors?: readonly NativeDoorOpen[];
    /** the monitor's persona map; null before its first frame */
    personaSets?: ReadonlyMap<string, string> | null;
    /** OB-3d — the run a helper root names */
    runForRoot?: ToolPlaneServiceOptions["runForRoot"];
    /** panes whose run has ended: they hold none */
    endedPanes?: ReadonlySet<string>;
  } = {},
) {
  let personaSets = opts.personaSets === undefined ? personaSetsOf(SETS) : opts.personaSets;
  const clock = { t: 1_000_000 };
  const handlers = new Map<number, (p: Uint8Array) => void>();
  const sent = new Map<number, string>();
  const searched: string[] = [];
  const audited: {
    action: string;
    target: { kind: string; id: string };
    principal: unknown;
    reason?: unknown;
    outcome?: string | undefined;
    item?: unknown;
  }[] = [];
  const audit: ToolPlaneAudit = {
    required: async (ctx, mutation, effect, describe) => {
      // the real writer refuses an action outside the audit's own grammar: the fake holds the plane to it as well
      AuditActionV1.parse(mutation.action);
      const value = await effect();
      audited.push({
        action: mutation.action,
        target: mutation.target,
        principal: ctx.principal,
        ...(mutation.attrs?.reason !== undefined ? { reason: mutation.attrs.reason } : {}),
        outcome: describe?.(value).outcome,
        item: describe?.(value).attrs?.item,
      });
      return value;
    },
  };
  const root = mkdtempSync(join(tmpdir(), "vf-plane-needs-"));
  roots.push(root);
  const notices: unknown[] = [];
  /** TH-1 — what the plane told the spark's transcript: its acts, and each call a spark's run made */
  const acts: unknown[] = [];
  const served: unknown[] = [];
  const needs = new NeedsQueue({
    store: new NeedsStore({ dir: join(root, "needs"), keyPath: join(root, "needs.key") }),
    inputs: { wake: () => true, enqueue: () => ({ id: "in-1", position: 1 }) },
    run: () => undefined,
    personaSets: () => personaSets,
    sparkSession: () => "run-12",
    spark: (id) => (id === SPARK.id ? SPARK : undefined),
    open: async () => {
      throw new Error("unused");
    },
    spawn: async () => {
      throw new Error("unused");
    },
    agentLabel: () => undefined,
  });
  needs.onNotice((notice) => notices.push(notice));
  const plane = new ToolPlaneService({
    native: {
      subscribe: async () => ({
        snapshot: { doors: [...DOORS, ...(opts.doors ?? [])] },
        dispose: () => undefined,
      }),
      request: async () => ({ closed: true }),
    },
    lanes: {
      onLane: (id, h) => handlers.set(id, h),
      offLane: (id) => handlers.delete(id),
      send: (id, p) => {
        sent.set(id, (sent.get(id) ?? "") + new TextDecoder().decode(p));
        return true;
      },
      flush: async () => undefined,
    },
    runForTerminal: (tid) =>
      opts.endedPanes?.has(tid)
        ? undefined
        : tid === "sess-vela"
          ? { runtimeRunId: "run-12", verified: true, spark: SPARK.id, profileSet: "native" }
          : tid === "sess-plain"
            ? { runtimeRunId: "run-7", verified: true, profileSet: "work" }
            : tid === "sess-forged"
              ? { runtimeRunId: "run-9", verified: true, spark: "sp-forged00" }
              : tid === "sess-unread"
                ? { runtimeRunId: "run-8", verified: false }
                : tid === "sess-persona"
                  ? // TU-1 — a record from before AR-S5: its persona, no filed set
                    { runtimeRunId: "run-6", verified: true, profileId: "claude:work" }
                  : tid === "sess-orphan"
                    ? { runtimeRunId: "run-5", verified: true, profileId: "claude:gone" }
                    : undefined,
    runForRoot: opts.runForRoot ?? (() => undefined),
    personaSets: () => personaSets,
    spark: (id) => (id === SPARK.id ? SPARK : undefined),
    verbs: {
      profileSets: async () => SETS,
      personaSets: () => personaSets,
      agentLabel: () => undefined,
      models: async () => {
        throw new Error("unused");
      },
      runs: () => [],
      runFacts: () => undefined,
      projects: () => [{ key: "p-vibe", name: "vibe-field", folders: ["/p/vibe-field"] }],
      indexSessionFor: async () => undefined,
      indexPhase: async () => "live",
      indexSessionProfile: async () => ({}),
      timeline: async () => {
        throw new Error("unused");
      },
      search: async (_q, runtimeId): Promise<IndexSearchResult> => {
        searched.push(runtimeId);
        return {
          answered: true,
          state: { readiness: "ready" },
          hits: [
            {
              sessionId: `s-${runtimeId}`,
              timelineId: "t",
              kind: "user",
              snippet: `[routes] from ${runtimeId}`,
              at: 100,
              provider: "claude",
            },
          ],
        } as IndexSearchResult;
      },
    },
    you: {
      queue: needs,
      label: (run) => (run === "run-7" ? "claude·7" : run),
      appendAct: (spark, run, act) => void acts.push({ spark, run, ...act }),
    },
    onServed: (caller) => void served.push(caller),
    audit,
    version: "0.1.0",
    now: () => clock.t,
  });
  const ask = (laneId: number, msg: object) =>
    handlers.get(laneId)?.(
      new TextEncoder().encode(`${JSON.stringify({ jsonrpc: "2.0", ...msg })}\n`),
    );
  const call = (laneId: number, id: number, name: string, args: object = {}) =>
    ask(laneId, { id, method: "tools/call", params: { _meta: META, name, arguments: args } });
  const answers = (laneId: number) =>
    (sent.get(laneId) ?? "")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l));
  const settle = () => new Promise((r) => setTimeout(r, 0));
  /** The monitor's sets frame lands. */
  const frame = (sets: readonly AgentProfileSet[]) => {
    personaSets = personaSetsOf(sets);
  };
  return {
    plane,
    ask,
    call,
    answers,
    audited,
    searched,
    settle,
    needs,
    notices,
    clock,
    frame,
    acts,
    served,
  };
}

const names = (answer: { result: { tools: { name: string }[] } }) =>
  answer.result.tools.map((t) => t.name);

/** EY-2 (2b) — the pages room's 29 rows, every agent's, in catalog order, written out so that a row served or dropped is
 * a change this file says. */
const PAGES_ROWS = [
  "browser_tools_profiles",
  "browser_open",
  "browser_read",
  "browser_snapshot",
  "browser_back",
  "browser_forward",
  "browser_reload",
  "browser_click",
  "browser_fill",
  "browser_type",
  "browser_press",
  "browser_check",
  "browser_uncheck",
  "browser_select",
  "browser_scroll",
  "browser_wait_ms",
  "browser_wait_for_selector",
  "browser_wait_for_text",
  "browser_wait_for_load",
  "browser_screenshot",
  "browser_get_text",
  "browser_get_url",
  "browser_get_title",
  "browser_tab_new",
  "browser_tab_list",
  "browser_tab_switch",
  "browser_tab_close",
  "browser_eval",
  "browser_close",
];

/** PB-1 (2026-12-04) — the artifacts room's five rows, every agent's, after the pages' in catalog order (PB-D3 (a): an
 * agent publishes and never shares, so no row of it shares). PB-8 (2026-12-04) — and a page's two, after them. */
const SIMULATOR_ROWS = [
  "simulator_models",
  "simulator_open",
  "simulator_status",
  "simulator_screenshot",
  "simulator_tap",
  "simulator_swipe",
  "simulator_type",
  "simulator_press",
];

const ARTIFACTS_ROWS = [
  "artifacts_list",
  "artifact_preview",
  "app_publish",
  "app_update",
  "artifact_unpublish",
  "page_publish",
  "page_update",
];

/** The fact a refusal leads with: an isError result carries no structuredContent, so a validating client keeps it. */
const factOf = (answer: { result: { content: { text: string }[] } }) =>
  /^[a-z-]+/.exec(answer.result.content[0]?.text ?? "")?.[0];

describe("the tool plane in fieldd (MT-0)", () => {
  it("lists each caller its audience's rows, and an unnamed caller nothing with one plain line", async () => {
    const h = harness();
    await h.plane.ensureStarted();
    for (const d of DOORS)
      h.ask(d.laneId, { id: 1, method: "tools/list", params: { _meta: META } });
    await h.settle();
    // CP-1's six reads, since CP-2 its six acting rows (start, watch, talk), since CP-3 the person's two, since OB-3b
    // the desk's eight, since EY-2 (2b) the pages room's 29, and since PB-1 (2026-12-04) the artifacts room's five (seven since PB-8), in
    // catalog order
    expect(names(h.answers(1001)[0])).toEqual([
      "agents_available",
      "agent_spawn",
      "agents_list",
      "agent_read",
      "agent_watch",
      "agent_unwatch",
      "agent_send",
      "agent_interrupt",
      "agent_stop",
      "history_search",
      "history_read",
      "projects_list",
      "canvas_kinds",
      "canvas_list",
      "canvas_place",
      "canvas_remove",
      "object_open",
      "object_read",
      "object_act",
      "object_release",
      "ask_user",
      "notify",
      ...PAGES_ROWS,
      ...SIMULATOR_ROWS,
      ...ARTIFACTS_ROWS,
    ]);
    expect(h.answers(1001)[0].result.tools[0].annotations).toEqual({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
    // MT-D11: telling the person is every agent's; asking is a spark's. The pages are every agent's (MT-D2), and so is
    // publishing (PB-D3 (a)).
    expect(names(h.answers(1002)[0])).toEqual([
      "history_search",
      "history_read",
      "projects_list",
      "canvas_kinds",
      "canvas_list",
      "canvas_place",
      "canvas_remove",
      "object_open",
      "object_read",
      "object_act",
      "object_release",
      "notify",
      ...PAGES_ROWS,
      ...SIMULATOR_ROWS,
      ...ARTIFACTS_ROWS,
    ]);
    for (const lane of [1003, 1004, 1005, 1006]) {
      expect(names(h.answers(lane)[0]), String(lane)).toEqual([]);
      expect(h.answers(lane)[0].result.ttlMs, String(lane)).toBe(0);
    }
    expect(h.answers(1002)[0].result.ttlMs).toBeGreaterThan(0);
    expect(
      h.audited.map((a) => `${a.action} ${a.target.id} ${String(a.reason)} ${a.outcome}`).sort(),
    ).toEqual([
      "tools.door.plain c-forged spark-unverified denied",
      "tools.door.plain c-out outside denied",
      "tools.door.plain c-pane pane denied",
      "tools.door.plain c-unread record-unverified denied",
    ]);
    expect([...h.plane.doors()].map(([id, c]) => `${id}:${c.kind}`).sort()).toEqual([
      "c-forged:run",
      "c-out:outside",
      "c-pane:pane",
      "c-plain:run",
      "c-spark:spark",
      "c-unread:run",
    ]);
  });

  // History's profile bound is verbs.ts's join alone (profile sets → personas → runtimes): the index's doors carry no
  // profile (the rooms survey, 2026-10-30 23:45Z). This row is what holds it for a plain run.
  it("holds a plain run's History to the profile it is filed under: another profile's session never shows", async () => {
    const h = harness();
    await h.plane.ensureStarted();
    h.call(1002, 2, "history_search", { query: "routes" });
    await h.settle();
    const out = h.answers(1002)[0].result.structuredContent;
    expect(h.searched).toEqual(["rt-work"]);
    expect(out.hits.map((x: { profile: string }) => x.profile)).toEqual(["work"]);
    expect(h.audited).toEqual([
      {
        action: "tools.history_search",
        target: { kind: "run", id: "run-7" },
        principal: { kind: "mcp-agent", sessionId: "run-7", scopes: [] },
        outcome: "succeeded",
      },
    ]);
    h.call(1001, 3, "history_search", { query: "routes" });
    await h.settle();
    expect(h.searched).toEqual(["rt-work", "rt-native"]);
  });

  it("refuses a plain run a spark's row at the call, as the fact `forbidden`, and records it", async () => {
    const h = harness();
    await h.plane.ensureStarted();
    h.call(1002, 4, "agents_list");
    await h.settle();
    expect(h.answers(1002)[0].result).toMatchObject({
      isError: true,
      content: [{ text: expect.stringMatching(/^forbidden: /) }],
    });
    expect(h.audited).toEqual([
      {
        action: "tools.agents_list",
        target: { kind: "run", id: "run-7" },
        principal: { kind: "mcp-agent", sessionId: "run-7", scopes: [] },
        outcome: "denied",
      },
    ]);
  });

  it("answers an unknown tool, a planned one and bad input as facts, before any audit line", async () => {
    const h = harness();
    await h.plane.ensureStarted();
    h.call(1001, 5, "nope");
    // a row still planned (CP-4's) is served to no one yet
    h.call(1001, 6, "flow_run", { flow: "f" });
    h.call(1001, 7, "agent_read");
    await h.settle();
    expect(h.answers(1001).map(factOf)).toEqual(["unknown-tool", "unknown-tool", "bad-input"]);
    for (const a of h.answers(1001)) expect(a.result.isError).toBe(true);
    expect(h.audited).toEqual([]);
  });

  it("writes a spark's call to the audit log as the spark's before it answers, and a room's refusal as its fact", async () => {
    const h = harness();
    await h.plane.ensureStarted();
    h.call(1001, 8, "agents_list");
    await h.settle();
    expect(h.answers(1001)[0].result.structuredContent).toEqual({ sessions: [] });
    expect(h.audited).toEqual([
      {
        action: "tools.agents_list",
        target: { kind: "spark", id: SPARK.id },
        principal: { kind: "mcp-agent", sessionId: "run-12", scopes: [] },
        outcome: "succeeded",
      },
    ]);
    h.call(1001, 9, "agent_read", { session: "run-404" });
    await h.settle();
    expect(h.answers(1001)[1].result).toMatchObject({
      isError: true,
      content: [{ text: expect.stringMatching(/^not-found: /) }],
    });
  });

  it("builds each caller's instructions from its rows, and gives an unnamed caller one line", async () => {
    const h = harness();
    await h.plane.ensureStarted();
    for (const lane of [1001, 1002, 1005])
      h.ask(lane, { id: 10, method: "server/discover", params: { _meta: META } });
    await h.settle();
    const spark = h.answers(1001)[0].result.instructions as string;
    const run = h.answers(1002)[0].result.instructions as string;
    const pane = h.answers(1005)[0].result.instructions as string;
    expect(spark).toContain("see which agents you can start");
    expect(spark).toContain("Every call is recorded.");
    // EY-2 (2b): the pages room's words close the list. *2026-12-04 (PB-1):* the artifacts room now comes after the
    // pages in the catalog, and "… or the user hands you and publish apps …" read as if the user published; the plane
    // keeps the pages' words last, so they still close the list and the artifacts room's come before them.
    expect(run).toContain(
      "search and read History, list the user's projects, see and place objects on the user's desk, work the objects you placed or the user handed you, reach the user, work with dedicated iPhones on the desk, publish apps and pages and use the browser pages you open or the user hands you, under your Agent Profiles.",
    );
    expect(spark).toContain(
      "reach the user, work with dedicated iPhones on the desk, publish apps and pages and use the browser pages you open or the user hands you, under your Agent Profiles.",
    );
    // EY-2 (2026-11-24): the desk's sentences promise an undo and an object_open first; a page has neither, so a caller
    // holding the pages room is told so, after them
    const PAGES_WORDS =
      "The browser tools work a page by its desk ref, with no object_open first. Unlike an object's acts, what you do on a page reaches its site, and the user can't undo it.";
    for (const words of [spark, run]) {
      expect(words).toContain(PAGES_WORDS);
      expect(words).toContain("Call simulator_open only when asked for a new phone.");
      expect(words).toContain("simulator_status and simulator_screenshot");
      expect(words.indexOf(PAGES_WORDS)).toBeGreaterThan(words.indexOf("the user can undo it."));
      // Claude Code cuts a server's instructions at 4,096 characters
      expect(words.length).toBeLessThan(4096);
    }
    // L3 (2026-11-24): asked for a browser on the desk, an agent reached for its own computer tool and opened another
    // browser on the user's machine; the server's words make the desk's browser the plain choice, after the pages'
    const DESK_BROWSER =
      "When the user asks for a page or a browser on their desk, or here, open it with browser_open: it opens in a pane on their desk, where they can see it. Never open or drive another browser or app on their computer for that.";
    for (const words of [spark, run]) {
      expect(words).toContain(DESK_BROWSER);
      expect(words.indexOf(DESK_BROWSER)).toBeGreaterThan(words.indexOf(PAGES_WORDS));
      expect(words.length).toBeLessThan(4096);
    }
    expect(run).not.toContain("agents you can start");
    expect(run).toContain("never as the user's words");
    expect(pane).toBe(
      "VibeField has not named this session, so it holds none of VibeField's tools yet.",
    );
  });
});

// OB-3d — Codex and Grok run their MCP servers from a helper outside the terminal, so a door names them by the helper
// root fieldd told the floor. The helper dials while puppeteer's spawn is still running, before fieldd has written the
// run's record, so a harness that lists once must not be told the session holds nothing. The settle rule is unchanged.
describe("a run's helper root at the door (OB-3d)", () => {
  const rooted = (connId: string, laneId: number, rootId: string): NativeDoorOpen => ({
    ...door(connId, laneId),
    root: { rootId, depth: 1 },
  });
  const LIST = { id: 1, method: "tools/list", params: { _meta: META } };
  const RUN_7 = { runtimeRunId: "run-7", verified: true, profileSet: "work" };

  it("maps a root to the run it became, which settles as a pane's run does", async () => {
    const h = harness({
      doors: [rooted("c-root", 1101, "attempt-1")],
      runForRoot: (id) => (id === "attempt-1" ? RUN_7 : undefined),
    });
    await h.plane.ensureStarted();
    h.ask(1101, LIST);
    h.ask(1002, LIST); // a plain run in a pane: what the audience holds
    await h.settle();
    expect(names(h.answers(1101)[0])).toEqual(names(h.answers(1002)[0]));
    expect(names(h.answers(1101)[0])).toContain("projects_list");
    expect(h.answers(1101)[0].result.ttlMs).toBeGreaterThan(0);
    expect(h.plane.doors().get("c-root")).toMatchObject({ kind: "run", runtimeRunId: "run-7" });
  });

  it("lists a birth still entering the rows it will hold, and answers its calls unavailable until the record verifies", async () => {
    let entered = false;
    const h = harness({
      doors: [rooted("c-birth", 1102, "attempt-2")],
      runForRoot: () => (entered ? RUN_7 : { entering: true }),
    });
    await h.plane.ensureStarted();
    h.ask(1102, LIST);
    h.ask(1002, LIST); // a plain run in a pane: what the audience holds
    await h.settle();
    expect(names(h.answers(1102)[0])).toEqual(names(h.answers(1002)[0]));
    expect(names(h.answers(1102)[0])).toContain("projects_list");
    expect(h.answers(1102)[0].result.ttlMs, "unsettled: never cached").toBe(0);
    expect(h.audited, "a caller about to hold rows is not a plain caller").toEqual([]);

    h.call(1102, 2, "projects_list");
    await h.settle();
    expect(h.answers(1102)[1].result.isError).toBe(true);
    expect(factOf(h.answers(1102)[1])).toBe("unavailable");
    expect(h.audited, "nothing is served before the record verifies").toEqual([]);

    entered = true;
    h.clock.t += REASK_MS;
    h.call(1102, 3, "projects_list");
    await h.settle();
    expect(h.answers(1102)[2].result.isError).toBeUndefined();
    expect(h.audited.map((a) => a.target.id)).toEqual(["run-7"]);
  });

  it("stops serving a birth that failed: its first list is no claim, and a call keeps answering unavailable", async () => {
    let failed = false;
    const h = harness({
      doors: [rooted("c-failed", 1106, "attempt-6")],
      runForRoot: () => (failed ? undefined : { entering: true }),
    });
    await h.plane.ensureStarted();
    h.ask(1106, LIST);
    await h.settle();
    expect(names(h.answers(1106)[0])).toContain("projects_list");

    failed = true;
    h.clock.t += REASK_MS;
    h.call(1106, 2, "projects_list");
    await h.settle();
    expect(h.answers(1106)[1].result.isError).toBe(true);
    expect(factOf(h.answers(1106)[1])).toBe("unavailable");
    expect(h.audited.map((a) => a.action)).not.toContain("tools.projects_list");

    h.ask(1106, { ...LIST, id: 3 });
    await h.settle();
    expect(names(h.answers(1106)[2])).toEqual([]);
    expect(h.answers(1106)[2].result.ttlMs).toBe(0);
    h.call(1106, 4, "projects_list");
    await h.settle();
    expect(factOf(h.answers(1106)[3])).toBe("unavailable");
  });

  it("answers unavailable while a run's record is unreadable, and serves a retried call once it verifies", async () => {
    let verified = false;
    const h = harness({
      doors: [rooted("c-unread-root", 1107, "attempt-7")],
      runForRoot: () => ({ ...RUN_7, verified }),
    });
    await h.plane.ensureStarted();
    h.call(1107, 1, "projects_list");
    await h.settle();
    expect(factOf(h.answers(1107)[0])).toBe("unavailable");
    expect(h.plane.doors().get("c-unread-root")).toEqual({
      kind: "root",
      rootId: "attempt-7",
      unsettled: "record-unverified",
    });
    expect(h.audited.map((a) => `${a.action} ${String(a.reason)}`)).toEqual([
      "tools.door.plain record-unverified",
    ]);

    verified = true;
    h.clock.t += REASK_MS;
    h.call(1107, 2, "projects_list");
    await h.settle();
    expect(h.answers(1107)[1].result.isError).toBeUndefined();
    expect(h.audited.map((a) => a.target.id)).toContain("run-7");
  });

  it("leaves a door with no root and a pane with no run as they were: refused, never unavailable", async () => {
    const h = harness();
    await h.plane.ensureStarted();
    h.call(1005, 1, "projects_list"); // a pane with no run
    h.call(1006, 1, "projects_list"); // a caller outside every pane and root
    await h.settle();
    expect(factOf(h.answers(1005)[0])).toBe("forbidden");
    expect(factOf(h.answers(1006)[0])).toBe("forbidden");
  });

  // CP-5c (2026-12-22) — a harness whose servers run under a helper lists once and reads the server's instructions once,
  // both inside its spawn, before the record exists. So a spark's birth is told what the spark will hold, as a plain
  // birth is; it is NAMED as no one until the record and the spark both verify, and served nothing.
  const DISCOVER = { id: 9, method: "server/discover", params: { _meta: META } };
  const SPARK_RUN = { runtimeRunId: "run-12", verified: true, spark: SPARK.id };

  it("lists a spark's birth still entering every row the spark will hold, in the spark's own words, and names it as no one", async () => {
    const h = harness({
      doors: [rooted("c-spark-birth", 1103, "attempt-3")],
      runForRoot: () => ({ entering: true, spark: SPARK.id }),
    });
    await h.plane.ensureStarted();
    h.ask(1103, LIST);
    h.ask(1001, LIST); // the spark in its pane: what the audience holds
    h.ask(1103, DISCOVER);
    h.ask(1001, DISCOVER);
    await h.settle();
    expect(names(h.answers(1103)[0])).toEqual(names(h.answers(1001)[0]));
    expect(names(h.answers(1103)[0])).toContain("agent_spawn");
    expect(h.answers(1103)[0].result.ttlMs, "unsettled: never cached").toBe(0);
    expect(h.answers(1103)[1].result.instructions).toBe(h.answers(1001)[1].result.instructions);
    // no spark, no run: a root, so nothing downstream can read a name off it
    expect(h.plane.doors().get("c-spark-birth")).toEqual({
      kind: "root",
      rootId: "attempt-3",
      unsettled: "entering",
      birth: "spark",
    });
    expect(h.audited, "a caller about to hold rows is not a plain caller").toEqual([]);

    for (const [id, name] of ["agents_list", "agent_spawn", "notify", "projects_list"].entries())
      h.call(1103, 20 + id, name);
    await h.settle();
    for (const answer of h.answers(1103).slice(2)) {
      expect(answer.result.isError).toBe(true);
      expect(factOf(answer)).toBe("unavailable");
    }
    expect(h.audited, "nothing is served, or written as anyone's, before it verifies").toEqual([]);
    expect(h.served, "and no transcript hears of it").toEqual([]);
  });

  it("serves a spark's birth as the spark once its record and its spark verify, and a sibling's only as its own", async () => {
    const entered = new Set<string>();
    const h = harness({
      doors: [
        rooted("c-spark-birth", 1103, "attempt-3"),
        rooted("c-plain-birth", 1108, "attempt-8"),
      ],
      runForRoot: (id) =>
        id === "attempt-3"
          ? entered.has(id)
            ? SPARK_RUN
            : { entering: true, spark: SPARK.id }
          : entered.has(id)
            ? RUN_7
            : { entering: true },
    });
    await h.plane.ensureStarted();
    h.ask(1103, LIST);
    h.ask(1108, LIST);
    await h.settle();
    const before = names(h.answers(1103)[0]);
    expect(
      names(h.answers(1108)[0]),
      "a plain birth beside it is listed a plain run's",
    ).not.toContain("agent_spawn");

    entered.add("attempt-3");
    entered.add("attempt-8");
    h.clock.t += REASK_MS;
    h.call(1103, 2, "agents_list");
    h.call(1108, 2, "agents_list");
    h.ask(1103, { ...LIST, id: 3 });
    await h.settle();
    expect(h.answers(1103)[1].result.isError).toBeUndefined();
    expect(names(h.answers(1103)[2]), "the list it was born with stands").toEqual(before);
    expect(h.plane.doors().get("c-spark-birth")).toMatchObject({
      kind: "spark",
      sparkId: SPARK.id,
      runtimeRunId: "run-12",
    });
    // the plain run beside it holds no spark's row, whatever it asks
    expect(factOf(h.answers(1108)[1])).toBe("forbidden");
    expect(
      h.audited.map((a) => `${a.target.kind}:${a.target.id} ${a.action} ${a.outcome}`),
    ).toEqual([
      `spark:${SPARK.id} tools.agents_list succeeded`,
      "run:run-7 tools.agents_list denied",
    ]);
  });

  it("stops listing a spark's birth that failed, or whose record names a spark no store holds", async () => {
    const state = new Map<string, "entering" | "gone" | "forged">([
      ["attempt-3", "entering"],
      ["attempt-9", "entering"],
    ]);
    const h = harness({
      doors: [
        rooted("c-failed-spark", 1103, "attempt-3"),
        rooted("c-forged-birth", 1109, "attempt-9"),
      ],
      runForRoot: (id) => {
        const at = state.get(id);
        if (at === "entering") return { entering: true, spark: SPARK.id };
        return at === "forged"
          ? { runtimeRunId: "run-9", verified: true, spark: "sp-forged00" }
          : undefined;
      },
    });
    await h.plane.ensureStarted();
    h.ask(1103, LIST);
    h.ask(1109, LIST);
    await h.settle();
    expect(names(h.answers(1103)[0])).toContain("agent_spawn");
    expect(names(h.answers(1109)[0])).toContain("agent_spawn");

    state.set("attempt-3", "gone");
    state.set("attempt-9", "forged");
    h.clock.t += REASK_MS;
    for (const lane of [1103, 1109]) {
      h.call(lane, 2, "agents_list");
      h.ask(lane, { ...LIST, id: 3 });
    }
    await h.settle();
    for (const lane of [1103, 1109]) {
      expect(factOf(h.answers(lane)[1])).toBe("unavailable");
      expect(names(h.answers(lane)[2])).toEqual([]);
    }
    expect(h.plane.doors().get("c-failed-spark")).toEqual({ kind: "root", rootId: "attempt-3" });
    expect(h.plane.doors().get("c-forged-birth")).toEqual({
      kind: "root",
      rootId: "attempt-9",
      unsettled: "spark-unverified",
    });
    expect(h.audited.map((a) => a.action)).not.toContain("tools.agents_list");
  });

  it("asks a door again when its caller's run ends: what the run left running holds nothing, and a run beside it keeps its rows (CP-5c)", async () => {
    const ended = new Set<string>();
    const h = harness({
      doors: [
        rooted("c-spark-helper", 1103, "attempt-3"),
        rooted("c-run-helper", 1101, "attempt-1"),
      ],
      runForRoot: (id) =>
        ended.has(id)
          ? undefined
          : id === "attempt-3"
            ? SPARK_RUN
            : { ...RUN_7, runtimeRunId: "run-21" },
      endedPanes: ended,
    });
    await h.plane.ensureStarted();
    const LANES = [1103, 1101, 1001, 1002];
    for (const lane of LANES) h.call(lane, 1, "agents_list");
    for (const lane of LANES) h.ask(lane, { ...LIST, id: 2 });
    await h.settle();
    expect(names(h.answers(1103)[1])).toContain("agent_spawn");
    expect(names(h.answers(1001)[1])).toContain("agent_spawn");
    const audited = h.audited.length;

    // the spark's run by its helper and the plain run in its pane end. Within the re-ask bound, so no clock has moved
    ended.add("attempt-3").add("sess-plain");
    h.plane.runEnded("run-12");
    h.plane.runEnded("run-7");
    for (const lane of LANES) {
      h.call(lane, 3, "agents_list");
      h.ask(lane, { ...LIST, id: 4 });
    }
    await h.settle();
    expect(factOf(h.answers(1103)[2])).toBe("unavailable");
    expect(names(h.answers(1103)[3])).toEqual([]);
    expect(names(h.answers(1002)[3])).toEqual([]);
    expect(h.plane.doors().get("c-spark-helper")).toEqual({ kind: "root", rootId: "attempt-3" });
    expect(h.plane.doors().get("c-plain")).toEqual({
      kind: "pane",
      terminalSessionId: "sess-plain",
    });
    // the runs that did not end are served as before: the plain helper's, and the spark's own pane (still its run's)
    expect(names(h.answers(1101)[3])).toEqual(names(h.answers(1101)[1]));
    expect(names(h.answers(1001)[3])).toEqual(names(h.answers(1001)[1]));
    // and each door that lost its caller says so once
    expect(h.audited.slice(audited).map((a) => `${a.action} ${a.target.id}`)).toEqual(
      expect.arrayContaining(["tools.door.plain c-spark-helper", "tools.door.plain c-plain"]),
    );
  });

  it("serves a root it cannot place nothing, recorded once under the root", async () => {
    const h = harness({ doors: [rooted("c-unknown", 1104, "attempt-4")] });
    await h.plane.ensureStarted();
    h.ask(1104, LIST);
    await h.settle();
    expect(names(h.answers(1104)[0])).toEqual([]);
    expect(h.audited.map((a) => `${a.action} ${a.target.id} ${String(a.reason)}`)).toEqual([
      "tools.door.plain c-unknown root",
    ]);
  });

  it("keeps the pane's answer when a row names a pane: a pane wins and the root is never asked", async () => {
    const asked: string[] = [];
    const h = harness({
      doors: [{ ...door("c-both", 1105, "sess-plain"), root: { rootId: "attempt-5", depth: 0 } }],
      runForRoot: (id) => {
        asked.push(id);
        return undefined;
      },
    });
    await h.plane.ensureStarted();
    expect(h.plane.doors().get("c-both")).toMatchObject({ kind: "run", runtimeRunId: "run-7" });
    expect(asked).toEqual([]);
  });
});

describe("the door places a plain run by the one rule (TU-1, Q3; critique 6)", () => {
  const PERSONA_DOORS = [
    door("c-persona", 1007, "sess-persona"),
    door("c-orphan", 1008, "sess-orphan"),
  ];
  /** Each door's caller, as fieldd named it: its kind, the profiles it holds, and whether it is settled. */
  const callers = (h: ReturnType<typeof harness>) =>
    Object.fromEntries(
      [...h.plane.doors()]
        .filter(([id]) => id === "c-persona" || id === "c-orphan" || id === "c-plain")
        .map(([id, c]) => [
          id,
          c.kind === "run" ? { profiles: c.profiles, unsettled: c.unsettled } : c.kind,
        ]),
    );

  it("holds a run filed under none to the profile listing its persona, as the rooms place it; a persona no profile lists holds none, settled", async () => {
    const h = harness({ doors: PERSONA_DOORS });
    await h.plane.ensureStarted();
    expect(callers(h)).toEqual({
      "c-plain": { profiles: ["work"], unsettled: undefined },
      "c-persona": { profiles: ["work"], unsettled: undefined },
      "c-orphan": { profiles: [], unsettled: undefined },
    });
    h.call(1007, 40, "history_search", { query: "routes" });
    h.call(1008, 41, "history_search", { query: "routes" });
    await h.settle();
    expect(h.searched).toEqual(["rt-work"]);
    expect(h.answers(1008)[0].result.structuredContent).toMatchObject({
      hits: [],
      note: "No History is filed under your profiles yet.",
    });
  });

  it("fails closed until the profiles are read: a persona's run filed under none holds none, unsettled, and is placed once the frame lands", async () => {
    const h = harness({ doors: PERSONA_DOORS, personaSets: null });
    await h.plane.ensureStarted();
    expect(callers(h)).toEqual({
      "c-plain": { profiles: ["work"], unsettled: undefined },
      "c-persona": { profiles: [], unsettled: "profiles-unread" },
      "c-orphan": { profiles: [], unsettled: "profiles-unread" },
    });
    h.ask(1007, { id: 1, method: "tools/list", params: { _meta: META } });
    await h.settle();
    expect(names(h.answers(1007)[0])).toEqual([]);
    expect(h.answers(1007)[0].result.ttlMs).toBe(0);
    expect(h.audited.map((a) => `${a.action} ${a.target.id} ${String(a.reason)}`)).toEqual([
      "tools.door.plain c-persona profiles-unread",
    ]);
    h.frame(SETS);
    h.clock.t += REASK_MS;
    expect(callers(h)).toEqual({
      "c-plain": { profiles: ["work"], unsettled: undefined },
      "c-persona": { profiles: ["work"], unsettled: undefined },
      "c-orphan": { profiles: [], unsettled: undefined },
    });
    h.ask(1007, { id: 2, method: "tools/list", params: { _meta: META } });
    await h.settle();
    expect(names(h.answers(1007)[1])).toEqual([
      "history_search",
      "history_read",
      "projects_list",
      "canvas_kinds",
      "canvas_list",
      "canvas_place",
      "canvas_remove",
      "object_open",
      "object_read",
      "object_act",
      "object_release",
      "notify",
      ...PAGES_ROWS,
      ...SIMULATOR_ROWS,
      ...ARTIFACTS_ROWS,
    ]);
  });
});

describe("the you room (CP-3; MT-D11, CP3-D2 A, CP3-D5 A)", () => {
  it("answers a spark's ask_user with the item it waits in, and names the item on the audit outcome", async () => {
    const h = harness();
    await h.plane.ensureStarted();
    h.call(1001, 20, "ask_user", { question: "Push the fix?", choices: ["Push", "Hold"] });
    await h.settle();
    const out = h.answers(1001)[0].result.structuredContent;
    expect(out).toEqual({ item: expect.stringMatching(/^ny-/), queued: true });
    expect(h.needs.list()).toEqual([
      expect.objectContaining({ id: out.item, choices: ["Push", "Hold", "Not now"] }),
    ]);
    expect(h.audited).toEqual([
      {
        action: "tools.ask_user",
        target: { kind: "spark", id: SPARK.id },
        principal: { kind: "mcp-agent", sessionId: "run-12", scopes: [] },
        outcome: "succeeded",
        item: out.item,
      },
    ]);
    // a choice that is VibeField's own is the schema's refusal, before any line
    h.call(1001, 21, "ask_user", { question: "?", choices: ["Not now"] });
    await h.settle();
    expect(factOf(h.answers(1001)[1])).toBe("bad-input");
    expect(h.audited).toHaveLength(1);
  });

  it("tells the person a plain run's notify under its name, and refuses its ask_user as `forbidden` (MT-L2)", async () => {
    const h = harness();
    await h.plane.ensureStarted();
    h.call(1002, 22, "notify", { text: "the build\nis green" });
    h.call(1002, 23, "ask_user", { question: "?", choices: ["Yes"] });
    h.call(1001, 24, "notify", { text: "done" });
    await h.settle();
    expect(h.answers(1002)[0].result.structuredContent).toEqual({ sent: true });
    expect(factOf(h.answers(1002)[1])).toBe("forbidden");
    // each lane answers in its own order; across lanes either may be first
    expect(h.notices).toHaveLength(2);
    expect(h.notices).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          from: { name: "claude·7", session: "run-7" },
          words: "the build is green",
        }),
        expect.objectContaining({
          from: { name: "Vela", session: "run-12", spark: SPARK.id },
          words: "done",
        }),
      ]),
    );
    expect(h.audited.map((a) => `${a.action} ${a.outcome}`).sort()).toEqual([
      "tools.ask_user denied",
      "tools.notify succeeded",
      "tools.notify succeeded",
    ]);
  });

  it("TH-1 — keeps a spark's notify in its transcript, and tells it each call its run made, answered or refused; a plain run's neither (CO-Q1 (b), TH-Q1 (ii))", async () => {
    const h = harness();
    await h.plane.ensureStarted();
    h.call(1001, 31, "notify", { text: "the build is green" });
    h.call(1002, 32, "notify", { text: "done" });
    h.call(1001, 33, "no_such_tool");
    await h.settle();
    expect(h.acts).toEqual([
      { spark: SPARK.id, run: "run-12", what: "notify", text: "the build is green" },
    ]);
    expect(h.served).toEqual([
      { sparkId: SPARK.id, runtimeRunId: "run-12" },
      { sparkId: SPARK.id, runtimeRunId: "run-12" },
    ]);
  });

  it("refuses a seventh notify in a minute from one session as the fact `limit`", async () => {
    const h = harness();
    await h.plane.ensureStarted();
    for (let i = 0; i < 7; i += 1) h.call(1002, 30 + i, "notify", { text: `n${i}` });
    await h.settle();
    const facts = h.answers(1002).map((a) => a.result.structuredContent);
    expect(facts.slice(0, 6)).toEqual(Array.from({ length: 6 }, () => ({ sent: true })));
    expect(facts[6]).toBeUndefined();
    expect(factOf(h.answers(1002)[6])).toBe("limit");
    expect(h.notices).toHaveLength(6);
  });
});
