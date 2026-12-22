import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { INDEX_SESSION_SOURCES_MAX } from "@vibefield/contracts";
import type { LogFields, Logger } from "@vibefield/logging";
import { afterAll, describe, expect, it } from "vitest";
import { IndexService, type IndexServiceOptions, type RootStanding } from "../src/agent-index";
import { RpcCallError } from "../src/native-link";
import type { RosettadSupervisor } from "../src/rosettad-supervisor";
import { testRecord } from "./index-record-fixture";

// Whether an agent still holds a session (2026-12-19): `IndexService`'s reads of rosetta's
// `GET /api/session-sources`. What is under test is the ONE rule the fact is read by: rosetta's plain `false` is the
// only answer that is ever acted on. "Cannot say" (rosetta's `null`, a session it does not hold, a daemon from before
// the route, a body that cannot be read, a daemon that does not answer) leaves a row unstamped and a resume started.
// The daemon is a scripted `fetchFn`, like the neighbouring suites; no agent's file is read here or anywhere in
// fieldd, which only looks whether the roots the daemon names are folders. A list asks without a fresh look, and
// rosettad answers it from a look it keeps for a minute, so a list believes `false` only of a session quiet for two
// minutes before it asked: a newer one's `false` is "cannot say". rosetta also says `false` of every session of a
// root that is not there: a list believes it where the root is gone from a place that is there, and not of an agent
// one of whose roots may be on a drive that is away (its parent folder gone too, or a link to nothing), nor of a row
// that names no agent.

const PROTOCOL = 30;
const ORIGIN = "http://127.0.0.1:65000";
const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "contracts", "fixtures");

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

interface Said {
  level: string;
  event: string;
  attrs: LogFields | undefined;
}

/** What the scripted daemon answers `/api/session-sources` with. */
interface Script {
  /** a verdict per session id; an id absent here is one the daemon does not hold */
  verdicts: Record<string, boolean | null>;
  status: number;
  /** a raw body in place of the scripted one */
  raw: string | null;
  /** the daemon does not answer at all */
  down: boolean;
  /** `GET /api/runtimes`' rows (the roots the daemon reads), or the status that route fails with */
  runtimes: unknown[] | number;
}

const service = (phase = "ready", extra: Pick<IndexServiceOptions, "lookAtRoot"> = {}) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "vf-session-sources-")));
  dirs.push(dir);
  // the home the daemon scans, holding the agent's own folder
  const home = join(dir, "home");
  mkdirSync(join(home, ".claude"), { recursive: true });
  const said: Said[] = [];
  const at =
    (level: string) =>
    (event: string, _message: string, attrs?: LogFields): void => {
      said.push({ level, event, attrs });
    };
  const logger: Logger = {
    child: () => logger,
    trace: at("trace"),
    debug: at("debug"),
    info: at("info"),
    warn: at("warn"),
    error: (event, _message, _error, attrs) => {
      said.push({ level: "error", event, attrs });
    },
    fatal: (event, _message, _error, attrs) => {
      said.push({ level: "fatal", event, attrs });
    },
    isLevelEnabled: () => true,
  };
  const script: Script = {
    verdicts: {},
    status: 200,
    raw: null,
    down: false,
    runtimes: [{ id: "rt-claude", kind: "claude-code", data_root: "~/.claude" }],
  };
  /** every ask, as its ids and whether it asked fresh (the roots' ask names no id) */
  const asks: Array<{ ids: string[]; fresh: boolean; route: string }> = [];
  const headers = { "x-rosetta-protocol-version": String(PROTOCOL) };
  const fetchFn: typeof fetch = async (input) => {
    const url = new URL(
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : (input as Request).url,
    );
    if (url.pathname === "/api/runtimes") {
      asks.push({ ids: [], fresh: false, route: url.pathname });
      return typeof script.runtimes === "number"
        ? new Response("", { status: script.runtimes, headers })
        : new Response(JSON.stringify({ runtimes: script.runtimes }), { headers });
    }
    if (url.pathname !== "/api/session-sources") throw new Error(`unexpected ask: ${url.pathname}`);
    if (script.down) throw new Error("connect ECONNREFUSED");
    const ids = (url.searchParams.get("session_id") ?? "").split(",");
    asks.push({ ids, fresh: url.searchParams.get("fresh") === "1", route: url.pathname });
    const sources = ids
      .filter((id) => id in script.verdicts)
      .map((id) => ({ session_id: id, present: script.verdicts[id] }));
    return new Response(script.raw ?? JSON.stringify({ sources }), {
      status: script.status,
      headers,
    });
  };
  const health = { phase, detail: null, pid: 4242, protocolVersion: PROTOCOL };
  const supervisor = {
    health: () => health,
    state: () => ({ ...health, origin: phase === "ready" ? ORIGIN : null, announce: null }),
  } as unknown as RosettadSupervisor;
  const index = new IndexService({
    supervisor,
    record: testRecord(join(dir, "enrollment.json"), { logger, seeded: true }),
    expectedProtocolVersion: PROTOCOL,
    fetchFn,
    home,
    logger,
    ...extra,
  });
  /** the asks of `/api/session-sources` alone, as ids and freshness */
  const sourceAsks = () =>
    asks
      .filter((ask) => ask.route === "/api/session-sources")
      .map(({ ids, fresh }) => ({ ids, fresh }));
  return { index, script, asks, sourceAsks, said, dir, home };
};

const refusal = async (call: Promise<unknown>): Promise<RpcCallError> => {
  const error = await call.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(error, "the call resolved where it had to refuse").toBeInstanceOf(RpcCallError);
  return error as RpcCallError;
};

/** Ten minutes before this file ran: a session that quiet is long past any look rosettad keeps. */
const LONG_AGO = Date.now() - 10 * 60_000;

/** A list's row of the agent whose own folder the scripted daemon reads, its session last touched `LONG_AGO` unless
 * its times are given. */
const row = (sessionId: string, times: Record<string, unknown> = { updatedAt: LONG_AGO }) => ({
  sessionId,
  title: `the ${sessionId} conversation`,
  provider: "claude",
  ...times,
});

describe("sessionSources — rosetta's verdicts, plain ones only", () => {
  it("keeps true and false by session id, and leaves out what rosetta cannot say or does not hold", async () => {
    const { index, script, sourceAsks } = service();
    script.verdicts = { held: true, cleared: false, "cannot-say": null };
    const verdicts = await index.sessionSources(["held", "cleared", "cannot-say", "unknown"]);
    expect([...verdicts]).toEqual([
      ["held", true],
      ["cleared", false],
    ]);
    expect(sourceAsks()).toEqual([
      { ids: ["held", "cleared", "cannot-say", "unknown"], fresh: false },
    ]);
  });

  it("reads rosetta's own example, the three verdicts of its wire golden", async () => {
    const { index, script } = service();
    script.raw = readFileSync(join(FIXTURES, "index-session-sources.valid.json"), "utf8");
    expect([...(await index.sessionSources(["c41e…", "7d02…", "e9b3…"]))]).toEqual([
      ["c41e…", true],
      ["7d02…", false],
    ]);
  });

  it("asks fresh only when told to, names each session once, and never more than rosetta takes in one ask", async () => {
    const { index, script, sourceAsks } = service();
    const ids = Array.from({ length: INDEX_SESSION_SOURCES_MAX + 3 }, (_, i) => `s${i}`);
    script.verdicts = Object.fromEntries(ids.map((id) => [id, true]));
    const verdicts = await index.sessionSources([...ids, "s0", "s1"], { fresh: true });
    expect(verdicts.size).toBe(ids.length);
    expect(sourceAsks().map((ask) => [ask.ids.length, ask.fresh])).toEqual([
      [INDEX_SESSION_SOURCES_MAX, true],
      [3, true],
    ]);
    expect(await index.sessionSources([])).toEqual(new Map());
    expect(sourceAsks()).toHaveLength(2);
  });

  it("a daemon from before the route (a 404) says nothing of any session", async () => {
    const { index, script } = service();
    script.status = 404;
    script.raw = "";
    expect(await index.sessionSources(["a", "b"])).toEqual(new Map());
  });

  it("refuses in the index's own states when it is not ready, errs, or answers a body it cannot read", async () => {
    const starting = service("starting");
    expect((await refusal(starting.index.sessionSources(["a"]))).details).toMatchObject({
      service: "index",
      state: "starting",
    });
    const erring = service();
    erring.script.status = 500;
    expect((await refusal(erring.index.sessionSources(["a"]))).details).toMatchObject({
      service: "index",
      state: "error",
    });
    const garbled = service();
    garbled.script.raw = JSON.stringify({ sources: "none" });
    expect((await refusal(garbled.index.sessionSources(["a"]))).details).toMatchObject({
      service: "index",
      state: "malformed",
    });
  });
});

describe("withAgentSessions — a list's rows, stamped where rosetta was plain", () => {
  it("stamps true and false, and leaves a row rosetta cannot speak for exactly as it was", async () => {
    const { index, script } = service();
    script.verdicts = { held: true, cleared: false, "cannot-say": null };
    const rows = [row("held"), row("cleared"), row("cannot-say"), row("unknown")];
    const stamped = await index.withAgentSessions(rows);
    expect(stamped).toEqual([
      { ...row("held"), agentSessionExists: true },
      { ...row("cleared"), agentSessionExists: false },
      row("cannot-say"),
      row("unknown"),
    ]);
    // the rows handed in are never written to
    expect(rows[1]).not.toHaveProperty("agentSessionExists");
  });

  it("asks only about the rows it is told to, and stamps no other even when rosetta would answer for it", async () => {
    const { index, script, sourceAsks } = service();
    script.verdicts = { here: false, there: false };
    const stamped = await index.withAgentSessions(
      [row("here"), row("there")],
      (candidate) => candidate.sessionId === "here",
    );
    expect(stamped).toEqual([{ ...row("here"), agentSessionExists: false }, row("there")]);
    expect(sourceAsks()).toEqual([{ ids: ["here"], fresh: false }]);
    // nothing to ask about: no ask at all
    expect(await index.withAgentSessions([row("there")], () => false)).toEqual([row("there")]);
    expect(sourceAsks()).toHaveLength(1);
  });

  it.each([
    ["a daemon from before the route", (script: Script) => Object.assign(script, { status: 404 })],
    ["a daemon that errs", (script: Script) => Object.assign(script, { status: 500 })],
    ["a daemon that does not answer", (script: Script) => Object.assign(script, { down: true })],
    ["a body it cannot read", (script: Script) => Object.assign(script, { raw: "<html>" })],
  ])("never refuses a list and stamps nothing: %s", async (_name, break_) => {
    const { index, script } = service();
    script.verdicts = { cleared: false };
    break_(script);
    expect(await index.withAgentSessions([row("cleared")])).toEqual([row("cleared")]);
  });

  it("an index that is not up stamps nothing either", async () => {
    const { index } = service("starting");
    expect(await index.withAgentSessions([row("cleared")])).toEqual([row("cleared")]);
  });
});

describe("withAgentSessions — a list's no, and the minute rosettad keeps its look (2026-12-19)", () => {
  /** rosettad answers a list from a look up to a minute old; a list believes `false` past two */
  const MARGIN_MS = 2 * 60_000;
  const SLACK_MS = 10_000;

  it("a session quiet since before the margin is stamped false; one touched inside it, past rosetta's own minute, is not", async () => {
    const { index, script } = service();
    script.verdicts = { before: false, inside: false, "just-now": false };
    const now = Date.now();
    const rows = [
      row("before", { updatedAt: now - MARGIN_MS - SLACK_MS }),
      // older than the minute rosettad keeps a look, still inside the room the margin leaves
      row("inside", { updatedAt: now - MARGIN_MS + SLACK_MS }),
      row("just-now", { updatedAt: now, startedAt: now }),
    ];
    expect(await index.withAgentSessions(rows)).toEqual([
      { ...rows[0], agentSessionExists: false },
      rows[1],
      rows[2],
    ]);
  });

  it("a true stands whatever the session's age: only a no waits for the margin", async () => {
    const { index, script } = service();
    script.verdicts = { "just-now": true };
    const now = Date.now();
    const fresh = row("just-now", { updatedAt: now, startedAt: now });
    expect(await index.withAgentSessions([fresh])).toEqual([
      { ...fresh, agentSessionExists: true },
    ]);
  });

  it("every time a row gives must be quiet: its start, its source's last change, its conversation's first and last messages", async () => {
    const { index, script } = service();
    const now = Date.now();
    const old = now - MARGIN_MS - SLACK_MS;
    const rows = [
      // begun long ago, its source written just now
      row("written", { startedAt: old, updatedAt: now }),
      // its source quiet, its start inside the margin
      row("begun", { startedAt: now - SLACK_MS, updatedAt: old }),
      // its source quiet, its last message new
      row("spoken", { updatedAt: old, activity: { firstAt: old, lastAt: now } }),
      // every time quiet: the one stamped
      row("quiet", { startedAt: old, updatedAt: old, activity: { firstAt: old, lastAt: old } }),
    ];
    script.verdicts = Object.fromEntries(rows.map((each) => [each.sessionId, false]));
    expect(await index.withAgentSessions(rows)).toEqual([
      rows[0],
      rows[1],
      rows[2],
      { ...rows[3], agentSessionExists: false },
    ]);
  });

  it("a row that gives no time, or a time ahead of the clock, is not known to be quiet: its no stamps nothing", async () => {
    const { index, script } = service();
    script.verdicts = { untimed: false, ahead: false, "no-activity": false };
    const rows = [
      row("untimed", {}),
      row("ahead", { updatedAt: Date.now() + 60 * 60_000 }),
      // an activity the index has no evidence for is no time, and the row's other time decides
      row("no-activity", { updatedAt: LONG_AGO, activity: null }),
    ];
    expect(await index.withAgentSessions(rows)).toEqual([
      rows[0],
      rows[1],
      { ...rows[2], agentSessionExists: false },
    ]);
  });
});

describe("withAgentSessions — a root gone is gone, a root on a drive that is away says nothing (2026-12-19)", () => {
  it("an agent one of whose roots may be on a drive that is away (its parent folder gone too) is stamped no false; its true stands, and another agent's false stands", async () => {
    const { index, script, dir } = service();
    const codexRoot = join(dir, "codex-root");
    mkdirSync(codexRoot);
    script.runtimes = [
      // the agent's own folder is here, its Agent Profile's sign-in root is on a drive that is not connected: the
      // folder above it is gone with the drive
      { id: "rt-claude", kind: "claude-code", data_root: "~/.claude" },
      { id: "rt-claude-work", kind: "claude-code", data_root: join(dir, "unplugged", ".claude") },
      { id: "rt-codex", kind: "codex", data_root: codexRoot, provenance: "enrolled" },
    ];
    script.verdicts = { gone: false, held: true, "codex-gone": false };
    const rows = [row("gone"), row("held"), { ...row("codex-gone"), provider: "codex" }];
    expect(await index.withAgentSessions(rows)).toEqual([
      rows[0],
      { ...rows[1], agentSessionExists: true },
      { ...rows[2], agentSessionExists: false },
    ]);
  });

  it("the agent's own folder removed from a home that is there is gone, and its false stands; with the home gone too it may be away", async () => {
    const { index, script, home } = service();
    script.verdicts = { gone: false };
    const said = { ...row("gone"), agentSessionExists: false };
    expect(await index.withAgentSessions([row("gone")])).toEqual([said]);
    // deleted (the person reset the agent, or it never ran on this computer): its `~` read against the daemon's home
    rmSync(join(home, ".claude"), { recursive: true });
    expect(await index.withAgentSessions([row("gone")])).toEqual([said]);
    // the folder above it gone too, as a drive that is not connected leaves it
    rmSync(home, { recursive: true });
    expect(await index.withAgentSessions([row("gone")])).toEqual([row("gone")]);
  });

  it("a link to a folder that is not there may name a drive that is away; a file in the root's place is gone", async () => {
    const { index, script, dir } = service();
    script.verdicts = { gone: false };
    const linked = join(dir, "linked-root");
    symlinkSync(join(dir, "drive", "claude"), linked);
    script.runtimes = [{ id: "rt-claude", kind: "claude-code", data_root: linked }];
    expect(await index.withAgentSessions([row("gone")])).toEqual([row("gone")]);
    // the daemon's roots are kept a while: another service for another root
    const other = service();
    other.script.verdicts = { gone: false };
    const file = join(other.dir, "file-root");
    writeFileSync(file, "not a folder");
    other.script.runtimes = [{ id: "rt-claude", kind: "claude-code", data_root: file }];
    expect(await other.index.withAgentSessions([row("gone")])).toEqual([
      { ...row("gone"), agentSessionExists: false },
    ]);
  });

  it("roots that cannot be read, or a row that names no agent, stamp no false; a true still stands", async () => {
    const { index, script } = service();
    script.runtimes = 500;
    script.verdicts = { gone: false, held: true };
    expect(await index.withAgentSessions([row("gone"), row("held")])).toEqual([
      row("gone"),
      { ...row("held"), agentSessionExists: true },
    ]);
    const unnamed = service();
    unnamed.script.verdicts = { gone: false };
    const { provider: _provider, ...nameless } = row("gone");
    expect(await unnamed.index.withAgentSessions([nameless])).toEqual([nameless]);
  });

  it("a look at a root that does not answer in time counts as cannot say for its agent: the list waits no longer, and no second look starts beside it", async () => {
    const looks: string[] = [];
    let hanging = true;
    let answer: ((standing: RootStanding) => void) | undefined;
    const { index, script } = service("ready", {
      // a share that dropped: the look holds until it is answered
      lookAtRoot: async (root) => {
        looks.push(root);
        if (!hanging) return "here";
        return await new Promise<RootStanding>((resolve) => {
          answer = resolve;
        });
      },
    });
    script.verdicts = { gone: false };
    const first = Date.now();
    expect(await index.withAgentSessions([row("gone")])).toEqual([row("gone")]);
    expect(Date.now() - first).toBeLessThan(2_000);
    // asked again while that look still holds: answered without waiting for it, and no second look
    const second = Date.now();
    expect(await index.withAgentSessions([row("gone")])).toEqual([row("gone")]);
    expect(Date.now() - second).toBeLessThan(400);
    expect(looks).toHaveLength(1);
    // the share answers at last: the next list looks again and believes the no
    hanging = false;
    answer?.("here");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await index.withAgentSessions([row("gone")])).toEqual([
      { ...row("gone"), agentSessionExists: false },
    ]);
    expect(looks).toHaveLength(2);
  });

  it("the roots are not asked about where no session is answered gone", async () => {
    const { index, script, asks } = service();
    script.verdicts = { held: true, "cannot-say": null };
    await index.withAgentSessions([row("held"), row("cannot-say")]);
    expect(asks.map((ask) => ask.route)).toEqual(["/api/session-sources"]);
  });
});

describe("agentSessionHeld — the exact ask before a resume", () => {
  it("asks fresh, and answers rosetta's plain verdict, with no margin: it is asked by id, not by a row", async () => {
    const { index, script, sourceAsks } = service();
    script.verdicts = { held: true, cleared: false };
    expect(await index.agentSessionHeld("held")).toBe(true);
    expect(await index.agentSessionHeld("cleared")).toBe(false);
    expect(sourceAsks()).toEqual([
      { ids: ["held"], fresh: true },
      { ids: ["cleared"], fresh: true },
    ]);
  });

  it("is undefined, never false, for everything that is not a plain verdict", async () => {
    const unsaid = service();
    unsaid.script.verdicts = { "cannot-say": null };
    expect(await unsaid.index.agentSessionHeld("cannot-say")).toBeUndefined();
    expect(await unsaid.index.agentSessionHeld("unknown")).toBeUndefined();
    const older = service();
    older.script.status = 404;
    expect(await older.index.agentSessionHeld("a")).toBeUndefined();
    const down = service();
    down.script.down = true;
    expect(await down.index.agentSessionHeld("a")).toBeUndefined();
    expect(down.said.map((line) => [line.level, line.event])).toContainEqual([
      "warn",
      "fieldd.index.session_sources_unread",
    ]);
    expect(await service("starting").index.agentSessionHeld("a")).toBeUndefined();
  });
});

describe("agentSessionCleared — what a new conversation may be begun on (CP-5c, 2026-12-22)", () => {
  it("is the exact ask's plain no, while every root of that agent is here; never a cannot say", async () => {
    const { index, script, sourceAsks } = service();
    script.verdicts = { cleared: false, held: true, "cannot-say": null };
    expect(await index.agentSessionCleared("cleared", "claude")).toBe(true);
    expect(sourceAsks()).toEqual([{ ids: ["cleared"], fresh: true }]);
    expect(await index.agentSessionCleared("held", "claude")).toBe(false);
    expect(await index.agentSessionCleared("cannot-say", "claude")).toBe(false);
  });

  it("a root of the agent on a drive that is away has cleared nothing; nor has one that cannot be read", async () => {
    const { index, script, dir } = service();
    script.runtimes = [
      { id: "rt-claude", kind: "claude-code", data_root: join(dir, "unplugged", ".claude") },
      { id: "rt-codex", kind: "codex", data_root: dir, provenance: "enrolled" },
    ];
    script.verdicts = { gone: false, "codex-gone": false };
    expect(await index.agentSessionCleared("gone", "claude")).toBe(false);
    expect(await index.agentSessionCleared("codex-gone", "codex")).toBe(true);
    const unread = service();
    unread.script.runtimes = 500;
    unread.script.verdicts = { gone: false };
    expect(await unread.index.agentSessionCleared("gone", "claude")).toBe(false);
  });
});
