// `agent.context` (2026-12-22): what stands in a running agent's context window. These rows hold who answers it, the
// words on an answer, its bounds, and what another screen is not sent. The agents and rosetta's daemon are stand-ins; a
// running agent's answer through fieldd's own daemon is `agent-session.test.ts`'s.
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
import {
  AGENT_CATALOG,
  AGENT_CATALOG_READERS,
  AGENT_CONTEXT,
  AgentContextResult,
  type AgentSessionSummary,
  INDEX_MESH,
  MONITOR_AUDIENCE,
  type Principal,
} from "@vibefield/contracts";
import { createNoopLogger } from "@vibefield/logging";
import type {
  AgentContextEntry,
  AgentContextReading,
  AgentContextReceipt,
} from "@vibefield/puppeteer-core";
import { PROTOCOL_VERSION } from "@vibefield/rosetta-protocol/protocol-version";
import { afterAll, describe, expect, it } from "vitest";
import {
  agentContext,
  type ContextSources,
  keepRecordedContext,
  recordedContext,
} from "../src/agent-context";
import { IndexService } from "../src/agent-index";
import type { RosettadSupervisor } from "../src/rosettad-supervisor";
import { managedSummary as summary } from "./agent-field-summary";
import { testRecord } from "./index-record-fixture";

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "contracts", "fixtures");
const wire = (name: string): unknown =>
  JSON.parse(readFileSync(join(FIXTURES, `${name}.json`), "utf8"));
const golden = (name: string): AgentContextResult => AgentContextResult.parse(wire(name));

/** The golden's home, with its files: a path is said only while a file stands there. */
const KAI = "/Users/kai";
const home = realpathSync(mkdtempSync(join(tmpdir(), "vf-context-")));
afterAll(() => rmSync(home, { recursive: true, force: true }));
const inHome = <T>(value: T): T =>
  JSON.parse(JSON.stringify(value), (_key, one) => {
    if (typeof one !== "string" || !one.startsWith(KAI)) return one;
    const file = join(home, one.slice(KAI.length));
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, "");
    return file;
  });

const RUN = summary({ runtimeRunId: "run-a", contextPercent: 41 });
const read = (reading: AgentContextReading): AgentContextReceipt => ({ status: "read", reading });
const NO_WAY: AgentContextReceipt = {
  status: "unavailable",
  reason: "the adapter names no way to read the context",
  retryable: false,
};

/** The door's answer to one kind of caller, as it crosses the wire. */
async function ask(
  said: AgentContextReceipt,
  {
    caller = "local-token",
    row = RUN,
    record,
    listed,
  }: {
    caller?: Principal["kind"];
    row?: AgentSessionSummary;
    record?: NonNullable<ContextSources["record"]>;
    listed?: NonNullable<ContextSources["listed"]>;
  } = {},
): Promise<AgentContextResult> {
  const answer = await agentContext(
    { kind: caller } as Principal,
    { runtimeRunId: row.runtimeRunId },
    {
      agents: { readContext: async () => ({ said, row }) },
      ...(record ? { record } : {}),
      ...(listed ? { listed } : {}),
      logger: createNoopLogger(),
    },
  );
  return AgentContextResult.parse(JSON.parse(JSON.stringify(answer)));
}
const refusal = (asked: Promise<unknown>) =>
  asked.then(
    () => undefined,
    (error: unknown) => error,
  );

/** A window of 100,000 tokens with this in it. */
const holding = (
  entries: readonly AgentContextEntry[],
  id: AgentContextReading["parts"][number]["id"] = "system",
): AgentContextReceipt =>
  read({ usedTokens: 1_000, windowTokens: 100_000, parts: [{ id, entries }] });
const rowsOf = async (said: AgentContextReceipt) => (await ask(said)).parts?.[0]?.rows ?? [];

const FOUND = {
  name: "find-skills",
  tokens: 91,
  path: `${KAI}/.claude/skills/find-skills/SKILL.md`,
};
/** The golden's window as the agent's own reader says it: ids, its own names, whole paths, in no order of size. */
const CLAUDE: AgentContextReading = inHome({
  usedTokens: 81_852,
  windowTokens: 400_000,
  compactsAtTokens: 367_000,
  parts: [
    {
      id: "system",
      tokens: 14_916,
      entries: [
        { kind: "section", name: "system-prompt", tokens: 2_449 },
        { kind: "section", name: "builtin-tools", tokens: 12_467 },
      ],
    },
    {
      id: "mcp",
      tokens: 1_105,
      entries: [
        { kind: "server", name: "linear", state: "needs-auth" },
        {
          kind: "server",
          name: "Claude Docs",
          tokens: 470,
          holds: [
            { name: "guide", tokens: 117 },
            { name: "read", tokens: 182 },
            { name: "update", tokens: 171 },
          ],
        },
        {
          kind: "server",
          name: "vibefield",
          tokens: 635,
          holds: [
            { name: "canvas_list", about: "Everything on the canvas, with where it stands" },
            { name: "browser_open", about: "Open a page in a browser on the canvas" },
          ],
        },
      ],
    },
    {
      id: "skills",
      tokens: 826,
      entries: [
        {
          kind: "skills",
          name: "user",
          scope: "user",
          tokens: 91,
          holds: [FOUND],
        },
        {
          kind: "skills",
          name: "figma",
          scope: "plugin",
          tokens: 401,
          holds: [
            {
              name: "figma-use",
              tokens: 214,
              about: "The first step of any change to a Figma file",
            },
            {
              name: "figma-swiftui",
              tokens: 187,
              about: "Between SwiftUI and Figma, in either direction",
            },
          ],
        },
        {
          kind: "skills",
          name: "agent",
          scope: "agent",
          tokens: 334,
          holds: [
            { name: "code-review", tokens: 236, about: "Look for bugs in the current change" },
            { name: "loop", tokens: 98 },
          ],
        },
      ],
    },
    {
      id: "instructions",
      tokens: 21_129,
      entries: [
        { kind: "file", name: "/Users/kai/.claude/CLAUDE.md", scope: "user", tokens: 228 },
        {
          kind: "file",
          name: "/Users/kai/code/vibe-field/CLAUDE.md",
          scope: "project",
          tokens: 12_568,
        },
        {
          kind: "file",
          name: "/Users/kai/.claude/projects/-Users-kai-code-vibe-field/memory/MEMORY.md",
          scope: "user",
          tokens: 8_333,
        },
      ],
    },
    {
      id: "conversation",
      tokens: 43_876,
      entries: [
        { kind: "section", name: "your-messages", tokens: 810 },
        { kind: "section", name: "tool-results", tokens: 29_730 },
        { kind: "section", name: "replies", tokens: 6_240 },
        { kind: "section", name: "tool-calls", tokens: 5_110 },
        { kind: "section", name: "attachments", tokens: 1_986 },
      ],
    },
  ],
});
/** The golden names two of our server's 56 tools; the reading above has those two. */
const drawn = (name: string): AgentContextResult => {
  const answer = inHome(golden(name));
  const ours = answer.parts?.find((part) => part.id === "mcp")?.rows[0];
  expect(ours).toMatchObject({ name: "vibefield", count: 56 });
  if (ours) ours.count = ours.holds?.length;
  return answer;
};

describe("agent.context — the words, and who reads them", () => {
  it("an agent's own division is the contract's answer, the biggest of each part and of each row first", async () => {
    expect(await ask(read(CLAUDE))).toEqual(drawn("agent-context.valid"));
  });

  it("only this desktop's own windows are told where a file is; a plugin is told nothing", async () => {
    const kinds = Object.keys(MONITOR_AUDIENCE) as Principal["kind"][];
    for (const caller of kinds.filter((kind) => kind !== "plugin"))
      expect(await ask(read(CLAUDE), { caller }), caller).toEqual(
        drawn(
          MONITOR_AUDIENCE[caller] === "window" ? "agent-context.valid" : "agent-context.remote",
        ),
      );
    expect(await refusal(ask(read(CLAUDE), { caller: "plugin" }))).toMatchObject({
      kind: "FORBIDDEN_SCOPE",
    });
  });

  it("a row and a skill say where their file really is, and only while one stands there", async () => {
    const file = inHome(`${KAI}/.claude/skills/find-skills/SKILL.md`);
    // a profile's skills are the person's own, linked
    symlinkSync(dirname(dirname(file)), join(home, "profile-skills"), "junction");
    const linked = join(home, "profile-skills", "find-skills", "SKILL.md");
    for (const [path, stands] of [
      [file, file],
      [linked, file],
      [join(home, "gone", "SKILL.md"), undefined],
      [dirname(file), undefined],
      // a name with no folder is nobody's place, though a file of that name stands where fieldd runs
      ["package.json", undefined],
    ] as const) {
      const held = { name: "one", path };
      const [row] = await rowsOf(holding([{ kind: "file", name: path }], "instructions"));
      const [source] = await rowsOf(
        holding([{ kind: "skills", name: "user", holds: [held] }], "skills"),
      );
      expect([row?.path, source?.holds?.[0]?.path], path).toEqual([stands, stands]);
    }
  });

  it("an agent that counts what a part holds and names none of it is told as it says it", async () => {
    const grok: AgentContextReading = {
      usedTokens: 74_495,
      windowTokens: 256_000,
      compactsAtTokens: 204_800,
      parts: [
        {
          id: "system",
          tokens: 12_125,
          entries: [
            { kind: "section", name: "builtin-tools", tokens: 10_145 },
            { kind: "section", name: "system-prompt", tokens: 1_804 },
            { kind: "section", name: "workflows", tokens: 176 },
          ],
        },
        { id: "mcp", tokens: 114, count: 1, entries: [] },
        { id: "skills", tokens: 1_068, count: 3, entries: [] },
        { id: "instructions", entries: [] },
        {
          id: "conversation",
          tokens: 61_188,
          entries: [
            { kind: "section", name: "messages", tokens: 52_040 },
            { kind: "section", name: "reasoning", tokens: 9_148 },
          ],
        },
      ],
    };
    expect(await ask(read(grok))).toEqual(golden("agent-context.counted"));
  });

  it("VibeField's own server has the tools the run is listed where the agent names none, and no other server has", async () => {
    const tools = [
      { name: "canvas_list", description: "List what is on the desk.\nEach object by its ref." },
      { name: "browser_open", description: "Open a page." },
    ];
    const rowsWith = async (entry: Partial<AgentContextEntry>, listed = tools) => {
      const said = holding([{ kind: "server", name: "vibefield", tokens: 76, ...entry }], "mcp");
      return (await ask(said, { listed: () => listed })).parts?.[0]?.rows;
    };
    const row = { name: "vibefield", kind: "vibefield", tokens: 76 };
    expect(await rowsWith({})).toEqual([
      {
        ...row,
        count: 2,
        holds: [
          { name: "canvas_list", about: "List what is on the desk." },
          { name: "browser_open", about: "Open a page." },
        ],
      },
    ]);
    // the agent's own words stand
    const holds = [{ name: "canvas_list", tokens: 12 }];
    expect(await rowsWith({ holds })).toEqual([{ ...row, count: 1, holds }]);
    // a server that can't be used has put nothing in the window, and a run no one has placed yet is listed nothing
    expect(await rowsWith({ state: "failed" })).toEqual([{ ...row, off: "Can't connect" }]);
    expect(await rowsWith({}, [])).toEqual([row]);
    expect(await rowsWith({ name: "files" })).toEqual([{ name: "files", tokens: 76 }]);
  });

  it("every id a reader may say has a word, and one it may not is said by itself", async () => {
    const sections = {
      "builtin-tools": "Built-in tools",
      "system-prompt": "System prompt",
      "other-instructions": "Other instructions",
      subagents: "Subagents",
      workflows: "Workflows",
      plugins: "Plugins",
      flows: "Flows",
      "tool-results": "Tool results",
      "tool-calls": "Tool calls",
      replies: "Replies",
      reasoning: "Reasoning",
      summary: "Compaction summary",
      attachments: "Attachments",
      "your-messages": "Your messages",
      "system-messages": "System messages",
      messages: "Messages",
      overhead: "Overhead",
      "output-style": "output-style",
      // a word that every plain object has
      constructor: "constructor",
    };
    const said = await rowsOf(
      holding(Object.keys(sections).map((name) => ({ kind: "section", name }))),
    );
    expect(said.map(({ name }) => name)).toEqual(Object.values(sections));

    const servers = await rowsOf(
      holding(
        (["pending", "failed", "needs-auth", "disabled"] as const).map((state) => ({
          kind: "server",
          name: state,
          state,
        })),
        "mcp",
      ),
    );
    expect(servers.map(({ off }) => off)).toEqual([
      "Connecting…",
      "Can't connect",
      "Not signed in",
      "Turned off",
    ]);

    const sources = await rowsOf(
      holding(
        [
          ...(["agent", "user", "project", "managed"] as const).map((scope) => ({
            kind: "skills" as const,
            name: scope,
            scope,
          })),
          // a plugin's own name is its word, whatever it is called
          { kind: "skills", name: "user", scope: "plugin" },
          { kind: "skills", name: "marketplace" },
        ],
        "skills",
      ),
    );
    expect(sources.map(({ name, kind }) => [name, kind])).toEqual([
      ["Claude Code", "agent"],
      ["Yours", "yours"],
      ["This project", "project"],
      ["Managed", undefined],
      ["user", "plugin"],
      ["marketplace", undefined],
    ]);
  });

  it("our own server stands first, then those with the most tokens, then the most tools", async () => {
    const tools = (many: number) => Array.from({ length: many }, (_, at) => ({ name: `t${at}` }));
    const servers = await rowsOf(
      holding(
        [
          { kind: "server", name: "node_repl", holds: tools(3) },
          { kind: "server", name: "figma", holds: tools(45) },
          { kind: "server", name: "vibefield", tokens: 66, holds: tools(2) },
          { kind: "server", name: "codex_apps", tokens: 680 },
        ],
        "mcp",
      ),
    );
    expect(servers.map(({ name, kind }) => [name, kind])).toEqual([
      ["vibefield", "vibefield"],
      ["codex_apps", undefined],
      ["figma", undefined],
      ["node_repl", undefined],
    ]);
  });

  it("a file is told apart by the folder it stands in, never a hidden one", async () => {
    const files: [string, AgentContextEntry["scope"], string | undefined][] = [
      ["/Users/kai/code/vibe-field/.claude/CLAUDE.md", "project", "vibe-field"],
      ["/Users/kai/.claude/rules/style.md", "user", "rules"],
      ["/Users/kai/.codex/AGENTS.md", "user", "yours"],
      ["/AGENTS.md", "project", undefined],
      ["AGENTS.md", undefined, undefined],
    ];
    const rows = await rowsOf(
      holding(
        files.map(([name, scope]) => ({ kind: "file", name, scope })),
        "instructions",
      ),
    );
    expect(rows.map(({ name, of }) => [name, of])).toEqual([
      ["CLAUDE.md", "vibe-field"],
      ["style.md", "rules"],
      ["AGENTS.md", "yours"],
      ["AGENTS.md", undefined],
      ["AGENTS.md", undefined],
    ]);
  });
});

describe("agent.context — its bounds", () => {
  it("a long list is cut to its biggest and still says its count, and takes no other part's rows with it", async () => {
    const tools = Array.from({ length: 3_000 }, (_, at) => ({ name: `tool_${at}`, tokens: at }));
    const { parts } = await ask(
      read({
        usedTokens: 1_000,
        windowTokens: 100_000,
        parts: [
          { id: "mcp", entries: [{ kind: "server", name: "everything", holds: tools }] },
          { id: "instructions", entries: [{ kind: "file", name: "/repo/AGENTS.md" }] },
        ],
      }),
    );
    const server = parts?.[0]?.rows[0];
    expect(server?.count).toBe(3_000);
    expect(server?.holds).toHaveLength(AGENT_CONTEXT.MAX_ITEMS - 2);
    expect(server?.holds?.[0]?.name).toBe("tool_2999");
    expect(parts?.[1]?.rows).toHaveLength(1);
  });

  it("a peer desktop's answer fits its link, whatever the agent's names are made of", async () => {
    // each of these is six bytes on the wire
    const name = "\u0001".repeat(AGENT_CONTEXT.MAX_CHARS);
    const holds = Array.from({ length: 1_900 }, () => ({ name, about: name }));
    const said = holding([{ kind: "server", name: "everything", holds }], "mcp");
    const { parts } = await ask(said, { caller: "peer-fieldd" });
    expect(Buffer.byteLength(JSON.stringify(parts))).toBeLessThan(
      INDEX_MESH.PEER_ANSWER_BYTES * 1.01,
    );
    const [server] = parts?.[0]?.rows ?? [];
    expect(server?.count).toBe(1_900);
    expect(server?.holds?.length).toBeGreaterThan(500);
    // this desktop's own windows have no such link
    expect((await rowsOf(said))[0]?.holds).toHaveLength(1_900);
  });

  it("a name is one line of a bounded length, and a thing with no name still has a row", async () => {
    const [server] = await rowsOf(
      holding(
        [
          {
            kind: "server",
            name: "n".repeat(1_000),
            holds: [
              { name: " \n", about: "\n  Finds a library.\n\nYou MUST call this first." },
              { name: "a\nb" },
            ],
          },
        ],
        "mcp",
      ),
    );
    expect(server?.name).toHaveLength(AGENT_CONTEXT.MAX_CHARS);
    expect(server?.holds).toEqual([{ name: "Unnamed", about: "Finds a library." }, { name: "a" }]);
  });
});

/** The run's own figure, which stands where nobody says the parts. */
const TOTAL = { usedTokens: 82_000, windowTokens: 200_000 };

describe("agent.context — who answers", () => {
  it("the record answers for an agent with no way to say it, and is asked of no other", async () => {
    const asked: string[] = [];
    const record = async ({ runtimeRunId }: AgentSessionSummary) => {
      asked.push(runtimeRunId);
      return read(CLAUDE);
    };
    expect(await ask(NO_WAY, { record })).toEqual(drawn("agent-context.valid"));
    expect(asked).toEqual(["run-a"]);
    // the agent says it, only not now: its own answer will come, and the record is no second opinion
    expect(await ask({ status: "unavailable", reason: "no turn yet" }, { record })).toEqual({
      ...TOTAL,
      reason: "unread",
    });
    await ask(read(CLAUDE), { record });
    expect(asked).toEqual(["run-a"]);
  });

  it("where neither can say, the run's own total stands with why", async () => {
    expect(await ask(NO_WAY)).toEqual({ ...TOTAL, reason: "unsupported" });
    expect(await ask(NO_WAY, { record: async () => NO_WAY })).toEqual({
      ...TOTAL,
      reason: "unsupported",
    });
    // a record that can't be asked now may be asked again
    const down = async (): Promise<AgentContextReceipt> => {
      throw new Error("rosettad is starting");
    };
    expect(await ask(NO_WAY, { record: down })).toEqual({ ...TOTAL, reason: "unread" });
  });

  it("a run that has not said how much of which window is refused, and may be asked again", async () => {
    const saying = (context: object) =>
      ({ ...RUN, monitor: { ...RUN.monitor, context } }) as AgentSessionSummary;
    for (const row of [
      summary({ runtimeRunId: "run-new" }),
      saying({ usedTokens: 48 }),
      saying({ capacityTokens: 200_000 }),
    ])
      expect(await refusal(ask(NO_WAY, { row }))).toMatchObject({
        kind: "UNAVAILABLE",
        retryable: true,
      });
  });
});

describe("agent.context — what rosetta reads in the agent's own record", () => {
  const RUN_IN: AgentSessionSummary = {
    ...RUN,
    kind: "codex",
    label: "Codex",
    sessionId: "native-2",
  };
  /** The door's answer where rosettad gives this one, and the routes it was asked by. */
  async function overRecord(
    status: number,
    body: unknown,
    { row = RUN_IN, read = { "native-1": "codex:one", "native-2": "codex:two" } } = {},
  ): Promise<{ answer: AgentContextResult; asked: string[] }> {
    const asked: string[] = [];
    const health = { phase: "ready", detail: null, pid: 1, protocolVersion: PROTOCOL_VERSION };
    const index = new IndexService({
      supervisor: {
        health: () => health,
        state: () => ({ ...health, origin: "http://127.0.0.1:65012", announce: null }),
      } as unknown as RosettadSupervisor,
      record: testRecord("/stand-in/enrollment.json"),
      expectedProtocolVersion: PROTOCOL_VERSION,
      fetchFn: async (input) => {
        asked.push(new URL(String(input)).pathname);
        return new Response(typeof body === "string" ? body : JSON.stringify(body), {
          status,
          headers: { "x-rosetta-protocol-version": String(PROTOCOL_VERSION) },
        });
      },
    });
    const spend = {
      sessionIdOf: async (_run: string, native: string) =>
        (read as Record<string, string | undefined>)[native],
    };
    const agents = AGENT_CATALOG_READERS;
    const answer = await ask(NO_WAY, {
      row,
      record: (run) => recordedContext(run, { agents, spend, index }),
    });
    return { answer, asked };
  }

  it("a window is worded as an agent's own is, and asked for by the conversation the run is in", async () => {
    const file = inHome(`${KAI}/.codex/skills/find-a-word/SKILL.md`);
    const body = JSON.parse(JSON.stringify(wire("index-session-context.valid")), (_key, one) =>
      one?.name === "find-a-word" ? { ...one, path: file } : one,
    );
    const { answer, asked } = await overRecord(200, body);
    expect(asked).toEqual(["/api/sessions/codex%3Atwo/context"]);
    expect(answer).toEqual({
      usedTokens: 61_240,
      windowTokens: 258_400,
      compactsAtTokens: 244_800,
      parts: [
        {
          id: "system",
          name: "System",
          tokens: 13_100,
          rows: [
            { name: "Built-in tools", tokens: 7_900 },
            { name: "System prompt", tokens: 3_500 },
            { name: "Other instructions", tokens: 1_700 },
          ],
        },
        {
          id: "mcp",
          name: "MCP servers",
          tokens: 640,
          count: 5,
          rows: [
            {
              name: "boards",
              tokens: 640,
              count: 2,
              holds: [
                { name: "read_board", tokens: 400 },
                { name: "list_boards", tokens: 240, about: "Every board, with who made it" },
              ],
            },
            { name: "mail", off: "Not signed in" },
            { name: "maps", off: "Connecting…" },
            { name: "paper", off: "Can't connect" },
            { name: "weather", off: "Turned off" },
          ],
        },
        {
          id: "skills",
          name: "Skills",
          tokens: 900,
          count: 5,
          rows: [
            {
              name: "Codex",
              kind: "agent",
              tokens: 420,
              count: 2,
              holds: [{ name: "review" }, { name: "loop" }],
            },
            { name: "figures", kind: "plugin", tokens: 280, count: 1, holds: [{ name: "draw" }] },
            {
              name: "Yours",
              kind: "yours",
              tokens: 200,
              count: 1,
              holds: [{ name: "find-a-word", path: file }],
            },
            { name: "This project", kind: "project", count: 1, holds: [{ name: "release" }] },
          ],
        },
        {
          id: "instructions",
          name: "Instructions",
          tokens: 2_600,
          count: 2,
          rows: [
            // no file stands at either place here
            { name: "AGENTS.md", kind: "project", of: "app", tokens: 2_100 },
            { name: "AGENTS.md", of: "agent", tokens: 500 },
          ],
        },
        {
          id: "conversation",
          name: "Conversation",
          tokens: 44_000,
          rows: [
            { name: "Tool results", tokens: 38_000 },
            { name: "Tool calls", tokens: 4_000 },
            { name: "Reasoning", tokens: 1_200 },
            { name: "Replies", tokens: 600 },
            { name: "Your messages", tokens: 200 },
          ],
        },
      ],
    });
  });

  it("what it counts and names nothing of keeps its count, and what it has no figure for has none", async () => {
    const { answer } = await overRecord(200, wire("index-session-context.counted"));
    expect(answer).toEqual({
      usedTokens: 9_000,
      windowTokens: 200_000,
      parts: [
        { id: "system", name: "System", tokens: 4_000, rows: [] },
        { id: "mcp", name: "MCP servers", tokens: 300, count: 2, rows: [] },
        { id: "skills", name: "Skills", count: 14, rows: [] },
        { id: "instructions", name: "Instructions", rows: [] },
        { id: "conversation", name: "Conversation", tokens: 4_700, rows: [] },
      ],
    });
  });

  it("why there is none is one of two words: nobody can say it, or not now", async () => {
    const refused = wire("index-session-context-unavailable.valid") as { reason: string }[];
    const said: [status: number, body: unknown, reason: string][] = [
      ...refused.map((one): [number, unknown, string] => [
        200,
        one,
        one.reason === "unsupported" ? "unsupported" : "unread",
      ]),
      // a reason this build has not heard of, whatever it says of asking again
      [200, { status: "unavailable", reason: "archived", retryable: false }, "unread"],
      // one status, two answers: a session the daemon does not hold yet, and a daemon from before the route
      [404, { error: { code: "not_found", message: "no session codex:two" } }, "unread"],
      [404, "", "unsupported"],
      [405, "", "unsupported"],
      // no answer to the question at all
      [500, { error: { code: "internal", message: "the read failed" } }, "unread"],
      [200, { status: "read", reading: { used_tokens: 3 } }, "unread"],
    ];
    expect(refused.map(({ reason }) => reason)).toContain("unsupported");
    for (const [status, body, reason] of said)
      expect((await overRecord(status, body)).answer, JSON.stringify([status, body])).toEqual({
        ...TOTAL,
        reason,
      });
  });

  it("a conversation rosetta has not read is asked for later, and an agent it never reads not at all", async () => {
    const body = wire("index-session-context.valid");
    expect(await overRecord(200, body, { row: { ...RUN_IN, sessionId: "native-3" } })).toEqual({
      answer: { ...TOTAL, reason: "unread" },
      asked: [],
    });
    const kind = AGENT_CATALOG.find((row) => row.seams.rosetta === null)?.id ?? "";
    expect(kind).not.toBe("");
    expect(await overRecord(200, body, { row: { ...RUN_IN, kind } })).toEqual({
      answer: { ...TOTAL, reason: "unsupported" },
      asked: [],
    });
  });
});

describe("the row of an agent that gives no figure of its window", () => {
  const holds = (usedTokens: number) => read({ usedTokens, windowTokens: 100_000, parts: [] });

  /** Runs in panes, `lacking` those with no figure of their own. Each ask of the record waits for its `answer`. */
  function desk(...lacking: string[]) {
    type Sources = Parameters<typeof keepRecordedContext>[0];
    let moved: Parameters<Sources["spend"]["onMoved"]>[0] = () => {};
    let changed: Parameters<Sources["agents"]["onRunMonitor"]>[0] = () => {};
    const asked: string[] = [];
    const kept: [run: string, usedTokens: number][] = [];
    const answers: ((said: AgentContextReceipt | Error) => void)[] = [];
    keepRecordedContext({
      agents: {
        onRunMonitor(listener) {
          changed = listener;
          return () => {};
        },
        withoutContext: (id) =>
          lacking.includes(id) ? summary({ runtimeRunId: id, status: "idle" }) : undefined,
        keepContext: (run, { usedTokens }) => kept.push([run.runtimeRunId, usedTokens]),
      },
      spend: {
        onMoved(listener) {
          moved = listener;
          return () => {};
        },
      },
      record: ({ runtimeRunId }) => {
        asked.push(runtimeRunId);
        return new Promise((resolve, reject) => {
          answers.push((said) => (said instanceof Error ? reject(said) : resolve(said)));
        });
      },
    });
    const status = (id: string, now: AgentSessionSummary["status"]) =>
      changed(id, summary({ runtimeRunId: id, status: now }).monitor);
    return {
      kept,
      /** rosetta has read more of these runs' sessions */
      moved: (...runs: string[]) => moved(runs),
      status,
      turn: (id: string) => {
        status(id, "working");
        status(id, "idle");
      },
      answer: async (said: AgentContextReceipt | Error) => {
        answers.shift()?.(said);
        await new Promise(setImmediate);
      },
      /** the runs asked for since the last look */
      asked: () => asked.splice(0),
    };
  }

  it("is asked for when rosetta has read more of the run's sessions and when its turn ends, and at nothing else", async () => {
    const w = desk("a", "b");
    w.moved("a");
    expect(w.asked()).toEqual(["a"]);
    await w.answer(holds(40_000));
    w.status("b", "idle");
    w.status("b", "working");
    w.status("b", "working");
    w.moved();
    expect(w.asked()).toEqual([]);
    w.status("b", "idle");
    w.status("b", "idle");
    expect(w.asked()).toEqual(["b"]);
    await w.answer(holds(7_000));
    expect(w.kept).toEqual([
      ["a", 40_000],
      ["b", 7_000],
    ]);
  });

  it("has one ask on its way at a time, and what moved meanwhile is asked for after it, once", async () => {
    const w = desk("a", "b");
    w.moved("a");
    w.moved("a", "b");
    w.turn("a");
    expect(w.asked()).toEqual(["a"]);
    await w.answer(holds(1_000));
    expect(w.asked()).toEqual(["a"]);
    await w.answer(holds(2_000));
    expect(w.asked()).toEqual(["b"]);
    await w.answer(holds(3_000));
    expect(w.asked()).toEqual([]);
    expect(w.kept).toEqual([
      ["a", 1_000],
      ["a", 2_000],
      ["b", 3_000],
    ]);
  });

  it("asks for no agent that gives its own, and no more where no record can say; an answer that failed is asked for at the next move", async () => {
    const w = desk("a", "b");
    w.moved("own");
    w.turn("own");
    expect(w.asked()).toEqual([]);
    w.moved("a", "b");
    await w.answer({ status: "unavailable", reason: "unsupported", retryable: false });
    await w.answer({ status: "unavailable", reason: "uncounted", retryable: true });
    expect(w.asked()).toEqual(["a", "b"]);
    w.moved("a", "b");
    w.turn("a");
    await w.answer(new Error("the index is not up"));
    expect(w.asked()).toEqual(["b"]);
    w.moved("a", "b");
    await w.answer(holds(5_000));
    expect(w.asked()).toEqual(["b"]);
    expect(w.kept).toEqual([["b", 5_000]]);
  });
});
