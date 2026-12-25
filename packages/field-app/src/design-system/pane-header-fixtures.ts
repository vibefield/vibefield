import {
  type AgentContextItem,
  type AgentContextPart,
  AgentContextResult,
  type AgentContextRow,
  type AgentModelChoice,
  AgentModelsResult,
  AgentSpendResult,
  type AgentSwitchModelChange,
  type SparkId,
} from "@vibefield/contracts";
import { SPARK_NEEDS_YOU, type SparkStatus } from "@vibefield/design-kit/spark-face";
import type { SparkShown } from "../chat/spark-shown";
import type { ChromeFacts, ChromeRun } from "../godview/monitor/chrome-facts";
import type { HeaderPort } from "../godview/pane-header/header-port";
import { HEADER_FILES } from "./pane-header-files";
import { FIXTURE_SPARKS } from "./spark-fixtures";

// THE PANE HEADER'S FIXTURES (docs/UI_SYSTEM.md "Catalog fidelity"): four agents as their rows reach the window, and what
// fieldd says of each, through the contract's own parse. Every figure is made up and they add up: a window's parts come to
// its total and to the header's percent, and a session's requests to its row's cost. The clock stands still, so a picture
// of the catalog is the same every time.

export const HEADER_NOW = Date.parse("2026-12-22T09:00:00.000Z");
const MINUTE = 60_000;

const sum = (all: readonly number[]): number => all.reduce((total, one) => total + one, 0);

/** What an agent or a subagent did: a request each half minute it worked. */
interface Work {
  /** from and to, in minutes of its session */
  readonly worked: readonly (readonly [from: number, to: number])[];
  /** the tokens in its window at its first request, and about how many each one after adds to it and writes */
  readonly holds: number;
  readonly adds: number;
  readonly writes: number;
  /** nobody has a price for its model */
  readonly unpriced?: true;
}

export interface HeaderAgent extends Work {
  readonly kind: string;
  readonly label: string;
  readonly title: string;
  /** its pane's */
  readonly colour: string;
  readonly status?: ChromeRun["status"];
  readonly models: readonly AgentModelChoice[];
  /** what it runs, by its own list */
  readonly model: string;
  readonly effort?: string | undefined;
  readonly ultracode?: string;
  /** it keeps a choice as its own default */
  readonly keeps?: true;
  /** it can't be switched while it runs */
  readonly fixed?: true;
  readonly window: AgentContextResult;
  /** how long its session has run, in minutes */
  readonly ran: number;
  /** it pays to keep what it sent for the next request */
  readonly caches?: true;
  /** the spark that started it; absent, you did */
  readonly startedBy?: SparkId;
  /** the spark whose own session it is */
  readonly spark?: SparkId;
  readonly subagents?: readonly (Work & { readonly kind: string; readonly model: string })[];
}

// Each agent's levels are the first of these, in this order.
const LEVELS = ["low", "medium", "high", "xhigh", "max", "ultra", "persistent"];
const effort = (many: number, lines?: readonly string[]): AgentModelChoice["controls"][number] => ({
  id: "effort",
  label: "Effort",
  role: "effort",
  values: LEVELS.slice(0, many).map((id, at) => ({ id, label: id, description: lines?.[at] })),
  defaultValue: "medium",
});
const ULTRACODE = {
  id: "ultracode",
  label: "Ultracode",
  role: "mode",
  values: ["off", "on"].map((id) => ({ id, label: id })),
};
const CLAUDE_CONTROLS = [effort(5), ULTRACODE];
const CODEX_LINES = [
  "Fast responses with lighter reasoning",
  "Balances speed and reasoning depth",
  "Greater depth for complex problems",
  "Extra high depth for complex problems",
  "Maximum depth, uses limits faster",
  "Delegates by itself, uses limits faster",
  "Keeps working until put to sleep",
];
const GROK_LINES = [
  "Fastest responses. Best for simple tasks",
  "Strong quality with a faster turnaround",
  "Thorough reasoning and quality",
  "Maximum reasoning for the hardest tasks",
];
const model = (
  id: string,
  label: string,
  description: string,
  controls: AgentModelChoice["controls"],
  resolvedModelId?: string,
): AgentModelChoice => ({ id, label, description, controls, resolvedModelId });

const row = (
  name: string,
  tokens?: number,
  more: Partial<AgentContextRow> = {},
): AgentContextRow => ({ name, tokens, ...more });
/** A part that comes to its rows, or to `tokens` where they give no figure of their own. */
const part = (
  id: string,
  name: string,
  rows: AgentContextRow[],
  { tokens = sum(rows.map((one) => one.tokens ?? 0)), count }: Partial<AgentContextPart> = {},
): AgentContextPart => ({ id, name, rows, count, tokens });
type Holding = Pick<AgentContextRow, "count" | "holds">;
const held = (...holds: AgentContextItem[]): Holding => ({ count: holds.length, holds });
const holding = (names: string): Holding => held(...names.split(" ").map((name) => ({ name })));
const windowOf = (
  windowTokens: number,
  compactsAtTokens: number | undefined,
  parts: AgentContextPart[],
): AgentContextResult =>
  AgentContextResult.parse({
    usedTokens: sum(parts.map(({ tokens }) => tokens ?? 0)),
    windowTokens,
    compactsAtTokens,
    parts,
  });

const NO_INSTRUCTIONS: AgentContextPart = { id: "instructions", name: "Instructions", rows: [] };
const VIBEFIELD = {
  kind: "vibefield",
  ...held(
    { name: "canvas_list", about: "Everything on the canvas, with where it stands" },
    { name: "canvas_show", about: "Bring something on the canvas into view" },
    { name: "browser_open", about: "Open a page in a browser on the canvas" },
    { name: "note_write", about: "Write a note on the canvas" },
    { name: "spark_say", about: "Say something to a spark" },
    { name: "terminal_read", about: "The last lines of a terminal" },
  ),
};
const FIGMA_SKILLS = {
  kind: "plugin",
  ...holding("figma-use figma-swiftui figma-generate-design figma-code-connect"),
};
const figmaSkill = (name: string, tokens: number, about: string): AgentContextItem => ({
  name,
  tokens,
  about,
  path: `/Users/kai/.claude/plugins/figma/skills/${name}/SKILL.md`,
});
/** the same, by an agent that says what each comes to and where it is */
const FIGMA_SKILLS_SAID = {
  kind: "plugin",
  ...held(
    figmaSkill("figma-use", 1_480, "The first step of any change to a Figma file"),
    figmaSkill("figma-swiftui", 1_120, "Between SwiftUI and Figma, in either direction"),
    figmaSkill("figma-generate-design", 910, "A page of the app, built again in Figma"),
    figmaSkill("figma-code-connect", 700, "Which component in the code a Figma one is"),
  ),
};
/** more tools than a list has room for */
const FIGMA_TOOLS = holding(
  ["get", "list", "create", "update", "delete"]
    .flatMap((verb) =>
      ["file", "page", "frame", "component", "style", "variable", "comment", "version"].map(
        (thing) => `${verb}_${thing}`,
      ),
    )
    .join(" "),
);

const HELPER = {
  kind: "general-purpose",
  model: "claude-opus-5-6",
  worked: [[33, 39]],
  holds: 14_000,
  adds: 900,
  writes: 300,
} as const;
const CLAUDE: HeaderAgent = {
  kind: "claude",
  label: "Claude Code",
  title: "pegboard spacing",
  colour: "oklch(0.62 0.15 285)",
  models: [
    model(
      "opus",
      "Opus 5.6",
      "For complex work and everyday tasks",
      CLAUDE_CONTROLS,
      "claude-opus-5-6",
    ),
    model(
      "fable",
      "Fable 5.2",
      "For your toughest challenges",
      CLAUDE_CONTROLS,
      "claude-fable-5-2",
    ),
    model(
      "sonnet",
      "Sonnet 5.6",
      "Most efficient for simpler tasks",
      CLAUDE_CONTROLS,
      "claude-sonnet-5-6",
    ),
    model("haiku", "Haiku 5.5", "Fastest for quick answers", CLAUDE_CONTROLS, "claude-haiku-5-5"),
  ],
  model: "opus",
  effort: "high",
  ultracode: "off",
  keeps: true,
  window: windowOf(400_000, 367_000, [
    part("system", "System", [row("Built-in tools", 12_470), row("System prompt", 2_450)]),
    part(
      "mcp",
      "MCP servers",
      [
        row("vibefield", 640, VIBEFIELD),
        row(
          "Claude Docs",
          470,
          held(
            { name: "read", tokens: 182 },
            { name: "update", tokens: 171 },
            { name: "guide", tokens: 117 },
          ),
        ),
        row("figma", undefined, FIGMA_TOOLS),
        row("github", undefined, holding("create_issue get_file list_commits search_code")),
      ],
      { count: 4 },
    ),
    part(
      "skills",
      "Skills",
      [
        row("Claude Code", 5_390, {
          kind: "agent",
          ...holding("code-review init loop run security-review simplify verify"),
        }),
        row("figma", 4_210, FIGMA_SKILLS_SAID),
        row("Yours", 1_360, {
          kind: "yours",
          ...held(
            {
              name: "release-notes",
              about: "Write a release's notes from its commits, for the people who use the app",
              path: "/Users/kai/.claude/skills/release-notes/SKILL.md",
            },
            { name: "standup" },
          ),
        }),
      ],
      { count: 13 },
    ),
    part(
      "instructions",
      "Instructions",
      [
        row("CLAUDE.md", 12_570, {
          kind: "project",
          of: "vibe-field",
          path: "/Users/kai/code/vibe-field/CLAUDE.md",
        }),
        row("MEMORY.md", 8_330, {
          kind: "yours",
          of: "memory",
          path: "/Users/kai/.claude/projects/-Users-kai-code-vibe-field/memory/MEMORY.md",
        }),
        row("CLAUDE.md", 230, { kind: "yours", of: "yours", path: "/Users/kai/.claude/CLAUDE.md" }),
      ],
      { count: 3 },
    ),
    part("conversation", "Conversation", [
      row("Tool results", 29_730),
      row("Replies", 6_240),
      row("Tool calls", 5_110),
      row("Attachments", 1_990),
      row("Your messages", 810),
    ]),
  ]),
  ran: 65,
  worked: [
    [0, 9],
    [12, 24],
    [31, 40],
    [55, 63],
  ],
  holds: 37_000,
  adds: 500,
  writes: 200,
  caches: true,
  subagents: [
    HELPER,
    {
      kind: "Explore",
      model: "claude-haiku-5-5",
      worked: [[13, 17]],
      holds: 9_000,
      adds: 1_100,
      writes: 100,
    },
  ],
};

const CODEX: HeaderAgent = {
  kind: "codex",
  label: "Codex",
  title: "index rebuild",
  colour: "oklch(0.62 0.12 180)",
  models: [
    model("gpt-6.3-astra", "GPT-6.3-Astra", "Our most capable model", [effort(7, CODEX_LINES)]),
    model("gpt-6.2-sol", "GPT-6.2-Sol", "Fast, for everyday work", [effort(6, CODEX_LINES)]),
    model("gpt-6.1-terra", "GPT-6.1 Terra", "Sees and uses a screen", [effort(6, CODEX_LINES)]),
    model("gpt-6-luna", "GPT-6-Luna", "Affordable for easier tasks", [effort(5, CODEX_LINES)]),
  ],
  model: "gpt-6.3-astra",
  effort: "medium",
  window: windowOf(258_400, 244_800, [
    part("system", "System", [
      row("Built-in tools", 7_910),
      row("System prompt", 3_560),
      row("Other instructions", 1_700),
      row("Plugins", 130),
    ]),
    part(
      "mcp",
      "MCP servers",
      [
        row("codex_apps", 680, holding("open_app read_window")),
        row("vibefield", 70, VIBEFIELD),
        row("node_repl", 70, holding("run reset")),
      ],
      { count: 3 },
    ),
    part(
      "skills",
      "Skills",
      [
        row("figma", 430, FIGMA_SKILLS),
        row("Codex", 350, { kind: "agent", ...holding("imagegen docs skill-installer") }),
        row("Yours", 110, { kind: "yours", ...holding("standup") }),
      ],
      { count: 8 },
    ),
    NO_INSTRUCTIONS,
    part("conversation", "Conversation", [
      row("Tool results", 38_740),
      row("Compaction summary", 9_840),
      row("Tool calls", 5_030),
      row("Reasoning", 1_310),
      row("Replies", 260),
      row("Your messages", 80),
    ]),
  ]),
  ran: 22,
  worked: [
    [0, 7],
    [10, 19],
  ],
  holds: 15_000,
  adds: 1_500,
  writes: 300,
};

const GROK: HeaderAgent = {
  kind: "grok",
  label: "Grok",
  title: "timeline first paint",
  colour: "oklch(0.66 0.13 60)",
  models: [
    model("grok-4.7", "Grok 4.7", "The latest frontier model", [effort(4, GROK_LINES)]),
    model("grok-4.7-fast", "Grok 4.7 Fast", "Twice the price", [effort(4, GROK_LINES)]),
    model("grok-4.6", "Grok 4.6", "", [effort(4, GROK_LINES)]),
    model("grok-4.5", "Grok 4.5", "", [effort(3, GROK_LINES)]),
  ],
  model: "grok-4.7",
  effort: "high",
  window: windowOf(256_000, 204_800, [
    part("system", "System", [
      row("Built-in tools", 10_150),
      row("System prompt", 1_800),
      row("Workflows", 180),
    ]),
    part("mcp", "MCP servers", [row("vibefield", undefined, VIBEFIELD)], { count: 1, tokens: 110 }),
    part(
      "skills",
      "Skills",
      [
        row("Grok", undefined, { kind: "agent", ...holding("design docs review") }),
        row("figma", undefined, FIGMA_SKILLS),
      ],
      { count: 7, tokens: 10_690 },
    ),
    part("instructions", "Instructions", [row("AGENTS.md", undefined, { of: "vibe-field" })], {
      count: 1,
      tokens: 8_050,
    }),
    part("conversation", "Conversation", [row("Messages", 52_430), row("Overhead", 8_760)]),
  ]),
  ran: 41,
  worked: [
    [0, 11],
    [15, 22],
    [30, 39],
  ],
  holds: 31_000,
  adds: 900,
  writes: 240,
};

const ANTIGRAVITY: HeaderAgent = {
  kind: "antigravity",
  label: "Antigravity",
  title: "artifacts, empty",
  colour: "oklch(0.62 0.15 250)",
  models: [
    model("neon", "Gemini Neon", "For deep reasoning at every step", [effort(4)]),
    model("carbon", "Gemini Carbon", "For deep reasoning at every step", [effort(3)]),
    model("helium", "Gemini Helium", "Fast, for focused execution", [effort(4)]),
    model("orchestrator", "Orchestrator", "Neon plans, Helium builds", []),
  ],
  model: "neon",
  effort: "medium",
  keeps: true,
  window: windowOf(512_000, undefined, [
    part("system", "System", [
      row("Built-in tools", 6_490),
      row("System prompt", 3_170),
      row("Subagents", 350),
      row("Flows", 100),
    ]),
    part("mcp", "MCP servers", [row("vibefield", 280, VIBEFIELD)], { count: 1 }),
    part("skills", "Skills", [row("Yours", 950, { kind: "yours", ...holding("standup triage") })], {
      count: 2,
    }),
    NO_INSTRUCTIONS,
    part("conversation", "Conversation", [
      row("Tool results", 3_210),
      row("Replies", 810),
      row("Your messages", 180),
      row("System messages", 90),
    ]),
  ]),
  ran: 9,
  worked: [
    [0, 3],
    [5, 8],
  ],
  holds: 11_500,
  adds: 300,
  writes: 60,
};

export const HEADER_AGENTS = [CLAUDE, CODEX, GROK, ANTIGRAVITY] as const;

const sparkOf = (name: string, status: SparkStatus): SparkShown => ({
  spark: `sp-${name.toLowerCase()}0001`,
  name,
  seed: FIXTURE_SPARKS.find((one) => one.name === name)?.seed ?? 0,
  status,
  needsYou: SPARK_NEEDS_YOU.has(status),
});
const VELA = sparkOf("Vela", "running");
const KIWI = sparkOf("Kiwi", "asking");

/** The sparks some of them are, or were started by, as Chat's list holds them. */
export const HEADER_SPARKS: readonly SparkShown[] = [VELA, KIWI];

const withParts = (
  agent: HeaderAgent,
  of: (part: AgentContextPart) => AgentContextPart,
): HeaderAgent => ({ ...agent, window: { ...agent.window, parts: agent.window.parts?.map(of) } });

/** The four again, as they stand seldom. */
export const SELDOM = {
  working: { ...CLAUDE, status: "working" },
  blocked: { ...CLAUDE, status: "blocked" },
  max: { ...CLAUDE, effort: "max", ultracode: "on" },
  ultra: { ...CODEX, effort: "ultra" },
  persistent: { ...CODEX, effort: "persistent" },
  fixed: { ...CODEX, fixed: true },
  serverOff: withParts(CLAUDE, (one) =>
    one.id === "mcp"
      ? {
          ...one,
          rows: one.rows.map((server) =>
            server.name === "github" ? row("github", undefined, { off: "Can't connect" }) : server,
          ),
        }
      : one,
  ),
  /** it counts what a part holds, and names none of it */
  counted: withParts(GROK, (one) => (one.count ? { ...one, rows: [] } : one)),
  total: {
    ...ANTIGRAVITY,
    window: { ...ANTIGRAVITY.window, parts: undefined, reason: "unsupported" },
  },
  partlyPriced: {
    ...CLAUDE,
    subagents: [{ ...HELPER, model: "a-model-of-ours", unpriced: true }],
  },
  unpriced: { ...CODEX, unpriced: true },
  /** Vela started it, and it works */
  velas: { ...CODEX, status: "working", startedBy: VELA.spark },
  /** the session Kiwi thinks in, which waits for your answer */
  kiwi: { ...CLAUDE, title: "release notes", status: "blocked", spark: KIWI.spark },
} satisfies Record<string, HeaderAgent>;

/** in millionths of a dollar a token */
const PRICES = { input: 5, cacheWrite: 6, cacheRead: 0.5, output: 25 };
type Kind = keyof typeof PRICES;
const KINDS = Object.keys(PRICES) as Kind[];

interface Request {
  readonly at: number;
  readonly tokens: Readonly<Record<Kind, number>>;
  readonly priced: boolean;
}

/** No two requests alike, and none in an odd number of tokens, whose price would be no whole number. */
const UNEVEN = [10, 4, 22, 8, 14, 2, 10];
const uneven = (each: number, turn: number): number =>
  (each * (UNEVEN[turn % UNEVEN.length] ?? 0)) / 10;

function requestsOf(work: Work, began: number, caches: boolean): Request[] {
  let held = 0;
  return work.worked
    .flatMap(([from, to]) =>
      Array.from({ length: 2 * (to - from) }, (_, at) => began + (from + at / 2 + 0.25) * MINUTE),
    )
    .map((at, turn) => {
      const fresh = turn === 0 ? work.holds : uneven(work.adds, turn);
      const output = uneven(work.writes, turn * 3);
      const tokens = {
        input: caches ? 10 : fresh,
        cacheWrite: caches ? fresh : 0,
        cacheRead: held,
        output,
      };
      held += fresh + output;
      return { at, tokens, priced: !work.unpriced };
    });
}

/** What some requests come to: a kind with nothing in it is left out, and so is a price nobody has. */
function amountOf(requests: readonly Request[]) {
  const priced = requests.filter((one) => one.priced);
  const of = (kind: Kind) => ({
    tokens: sum(requests.map((one) => one.tokens[kind])),
    ...(priced.length > 0 && {
      costMicroUsd: PRICES[kind] * sum(priced.map((one) => one.tokens[kind])),
    }),
  });
  const kinds = KINDS.map((kind) => [kind, of(kind)] as const).filter(
    ([, { tokens }]) => tokens > 0,
  );
  return {
    tokens: sum(kinds.map(([, { tokens }]) => tokens)),
    ...(priced.length > 0 && {
      costMicroUsd: sum(kinds.map(([, { costMicroUsd = 0 }]) => costMicroUsd)),
    }),
    byKind: Object.fromEntries(kinds),
  };
}
function figureOf(requests: readonly Request[]) {
  const unpriced = amountOf(requests.filter((one) => !one.priced)).tokens;
  return {
    ...amountOf(requests),
    coverage: unpriced > 0 ? "partial" : "complete",
    unpricedTokens: unpriced,
    unrecordedOutput: 0,
  };
}

/** What a run used, cut into the steps it is asked in, as fieldd cuts it. */
function spendOf(agent: HeaderAgent, stepMs: number): AgentSpendResult {
  const began = HEADER_NOW - agent.ran * MINUTE;
  const steps = (requests: readonly Request[], { worked }: Work) => {
    const cut = new Map<number, { requests: Request[]; workedMs: number }>();
    const stepAt = (ms: number) => {
      const at = Math.floor(ms / stepMs) * stepMs;
      const step = cut.get(at) ?? { requests: [], workedMs: 0 };
      cut.set(at, step);
      return { step, ends: at + stepMs };
    };
    for (const request of requests) stepAt(request.at).step.requests.push(request);
    for (const [from, to] of worked) {
      const until = began + to * MINUTE;
      for (let at = began + from * MINUTE; at < until; ) {
        const { step, ends } = stepAt(at);
        const next = Math.min(ends, until);
        step.workedMs += next - at;
        at = next;
      }
    }
    return [...cut]
      .sort(([a], [b]) => a - b)
      .map(([at, step]) => ({ at, workedMs: step.workedMs, ...amountOf(step.requests) }));
  };
  const caches = agent.caches === true;
  const member = (id: string, work: Work, requests: readonly Request[], more: object) => ({
    id,
    workedMs: sum(work.worked.map(([from, to]) => to - from)) * MINUTE,
    ...figureOf(requests),
    steps: steps(requests, work),
    ...more,
  });
  const own = requestsOf(agent, began, caches);
  const theirs = (agent.subagents ?? []).map((work) => ({
    work,
    requests: requestsOf(work, began, caches),
  }));
  const all = [...own, ...theirs.flatMap(({ requests }) => requests)];
  return AgentSpendResult.parse({
    sinceMs: began,
    untilMs: HEADER_NOW,
    stepMs,
    truncated: false,
    sessions: [
      {
        key: agent.kind,
        provider: agent.kind,
        open: [{ fromMs: began, toMs: HEADER_NOW, openMs: HEADER_NOW - began }],
        total: figureOf(all),
        window: figureOf(all),
        members: [
          member("itself", agent, own, { root: true, model: agent.model }),
          ...theirs.map(({ work, requests }, at) =>
            member(`subagent-${at}`, work, requests, {
              root: false,
              kind: work.kind,
              model: work.model,
            }),
          ),
        ],
        steps: steps(all, agent),
      },
    ],
  });
}

/** An agent's terminal: its session goes by the agent's kind, as a deck here holds one of each. */
export const headerSessionOf = ({ kind, ran }: HeaderAgent) => ({
  id: `pty-${kind}`,
  exited: false,
  cwd: "/Users/kai/code/vibe-field",
  createdAtMs: HEADER_NOW - ran * MINUTE,
});

/** An agent's row of the model board, with the chrome's facts beside it. */
function rowOf(agent: HeaderAgent): ChromeRun {
  const { kind, label, title, window } = agent;
  const since = HEADER_NOW - 4 * MINUTE;
  const at = new Date(since).toISOString();
  const status = agent.status ?? "idle";
  const [session] = spendOf(agent, agent.ran * MINUTE).sessions;
  const { tokens, costMicroUsd, coverage } = session?.window ?? { tokens: 0, coverage: "partial" };
  const runs = agent.models.find(({ id }) => id === agent.model);
  return {
    runtimeRunId: `run-${kind}`,
    revision: 1,
    kind,
    label,
    tier: "managed",
    device: "this-device",
    status,
    statusSince: at,
    stateChangedAt: at,
    createdAt: at,
    alive: true,
    blockers: [],
    model: { id: agent.model, displayName: runs?.label },
    ...(agent.effort && { effort: { value: agent.effort, intent: "observed" } }),
    context: {
      usedPercent: (100 * window.usedTokens) / window.windowTokens,
      usedTokens: window.usedTokens,
      windowTokens: window.windowTokens,
    },
    terminal: { hosted: "local", runtimeSessionId: `pty-${kind}` },
    ...(agent.spark && { spark: agent.spark }),
    ...(agent.startedBy && { origin: { by: "spark", spark: agent.startedBy } }),
    monitorRow: {
      id: `run-${kind}`,
      kind: "agent",
      createdAt: since,
      status: status === "unknown" ? "idle" : status,
      statusSince: since,
      stale: false,
      alive: true,
      observed: true,
      detail: "",
      title,
      project: { name: "vibe-field" },
      ...(costMicroUsd !== undefined && { cost: { usd: costMicroUsd / 1e6, coverage } }),
      tokens: { total: tokens },
      unread: false,
      device: { id: "this-device", name: "This Mac" },
      attachable: true,
    },
    local: {
      nativeSessionId: `native-${kind}`,
      cwd: "/Users/kai/code/vibe-field",
      ran: { beforeMs: 0 },
      ...(!agent.fixed && {
        modelSwitch: {
          model: true,
          controls: agent.ultracode ? ["effort", "mode"] : ["effort"],
          persistence: agent.keeps ? "default" : "session",
          now: {
            model: runs?.resolvedModelId ?? agent.model,
            ...(agent.ultracode && { controls: { mode: agent.ultracode } }),
          },
        },
      }),
      mirror: { alive: true },
    },
  };
}

/** An agent once it has taken a change: a model without the level it ran at runs at its own default. */
function taken(agent: HeaderAgent, change: AgentSwitchModelChange): HeaderAgent {
  if (change.kind === "control") {
    return change.controlId === ULTRACODE.id
      ? { ...agent, ultracode: change.value }
      : { ...agent, effort: change.value };
  }
  const levels = agent.models.find(({ id }) => id === change.modelId)?.controls[0];
  const has = levels?.values.some(({ id }) => id === agent.effort);
  return { ...agent, model: change.modelId, effort: has ? agent.effort : levels?.defaultValue };
}

/** how long an agent takes over a change before its row says it */
const TAKES_MS = 900;

/** What a deck of these agents reads: their rows, and fieldd's answers, any of them said otherwise by `answers`. */
export function headerDeck(
  first: readonly HeaderAgent[],
  answers: Partial<HeaderPort> = {},
): { chrome: ChromeFacts; port: HeaderPort } {
  let agents = first;
  let runs = agents.map(rowOf);
  const listeners = new Set<() => void>();
  const about = async (runtimeRunId: string): Promise<HeaderAgent> => {
    const agent = agents.find(({ kind }) => runtimeRunId === `run-${kind}`);
    if (agent === undefined) throw new Error(`no run ${runtimeRunId}`);
    return agent;
  };
  return {
    chrome: {
      runs: () => runs,
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    port: {
      models: async (provider) =>
        AgentModelsResult.parse({
          provider,
          refreshing: false,
          catalog: {
            provider,
            cwd: "/Users/kai/code/vibe-field",
            observedAt: new Date(HEADER_NOW).toISOString(),
            source: { kind: "native-protocol", freshness: "unknown" },
            completeness: "complete",
            customModels: false,
            models: agents.find(({ kind }) => kind === provider)?.models ?? [],
          },
        }),
      async switchModel(runtimeRunId, change) {
        const { kind } = await about(runtimeRunId);
        setTimeout(() => {
          agents = agents.map((one) => (one.kind === kind ? taken(one, change) : one));
          runs = agents.map(rowOf);
          for (const listener of listeners) listener();
        }, TAKES_MS);
        return { status: "sent" };
      },
      context: async (runtimeRunId) => (await about(runtimeRunId)).window,
      spend: async (runtimeRunId, stepMs) => spendOf(await about(runtimeRunId), stepMs),
      files: HEADER_FILES,
      ...answers,
    },
  };
}
