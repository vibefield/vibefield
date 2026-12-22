import { realpath, stat } from "node:fs/promises";
import { basename, dirname, isAbsolute } from "node:path";
import {
  AGENT_CONTEXT,
  type AgentCatalogReaders,
  type AgentContextItem,
  AgentContextParams,
  type AgentContextResult,
  type AgentContextRow,
  type AgentSessionSummary,
  MONITOR_AUDIENCE,
  oneLineWords,
  type Principal,
} from "@vibefield/contracts";
import type { Logger } from "@vibefield/logging";
import type {
  AgentContextEntry,
  AgentContextPart,
  AgentContextReading,
  AgentContextReceipt,
} from "@vibefield/puppeteer-core";
import { SERVER } from "./agent-briefing";
import type { IndexService } from "./agent-index";
import type { AgentRuntimeService } from "./agent-runtime";
import type { AgentSpend } from "./agent-spend";
import { RpcCallError } from "./native-link";
import { peerAnswerBytes } from "./tailnet-rows";
import type { McpTool } from "./tool-plane/mcp";

// 2026-12-22 — `agent.context`: what stands in a running agent's context window. The agent says its parts itself, or the
// record does for an agent with no way to; both say them by id and by the agent's own names. The words on them are put
// here, once for every screen.

const PARTS: Record<AgentContextPart["id"], string> = {
  system: "System",
  mcp: "MCP servers",
  skills: "Skills",
  instructions: "Instructions",
  conversation: "Conversation",
};

const SECTIONS: ReadonlyMap<string, string> = new Map([
  ["builtin-tools", "Built-in tools"],
  ["system-prompt", "System prompt"],
  ["other-instructions", "Other instructions"],
  ["subagents", "Subagents"],
  ["workflows", "Workflows"],
  ["plugins", "Plugins"],
  ["flows", "Flows"],
  ["tool-results", "Tool results"],
  ["tool-calls", "Tool calls"],
  ["replies", "Replies"],
  ["reasoning", "Reasoning"],
  ["summary", "Compaction summary"],
  ["attachments", "Attachments"],
  ["your-messages", "Your messages"],
  ["system-messages", "System messages"],
  ["messages", "Messages"],
  ["overhead", "Overhead"],
]);

const OFF: Record<NonNullable<AgentContextEntry["state"]>, string> = {
  pending: "Connecting…",
  failed: "Can't connect",
  "needs-auth": "Not signed in",
  disabled: "Turned off",
};

/** Whose a thing is: its mark, and what the skills of one source are called. A plugin's go by the plugin's own name, and
 * the agent's by the agent's. */
const WHOSE: Record<
  NonNullable<AgentContextEntry["scope"]>,
  { readonly kind?: string; readonly skills?: string }
> = {
  agent: { kind: "agent" },
  user: { kind: "yours", skills: "Yours" },
  project: { kind: "project", skills: "This project" },
  plugin: { kind: "plugin" },
  managed: { skills: "Managed" },
};

/** A server's tool, a source's skill. The runtime's type has no `path` until its next release. */
type Held = NonNullable<AgentContextEntry["holds"]>[number] & {
  readonly path?: string | undefined;
};

type Listed = Pick<McpTool, "name" | "description">;

export interface ContextSources {
  agents: {
    /** what the agent says of itself, and the run's row, which has the total where it says nothing */
    readContext(
      runtimeRunId: string,
    ): Promise<{ said: AgentContextReceipt; row: AgentSessionSummary }>;
  };
  /** what the record says of a run's conversation */
  record?: (run: AgentSessionSummary) => Promise<AgentContextReceipt>;
  /** what VibeField's own server lists a run */
  listed?: (run: AgentSessionSummary) => readonly Listed[];
  logger: Logger;
}

/** `agent.context`, to one caller. */
export async function agentContext(
  caller: Principal,
  params: unknown,
  { agents, record, listed, logger }: ContextSources,
): Promise<AgentContextResult> {
  // a plugin's `agent.observe` was consented as watching the agents, not as reading which servers, skills and files a
  // person has
  if (caller.kind === "plugin")
    throw new RpcCallError("FORBIDDEN_SCOPE", "agent.context is not offered to plugins", false);
  const parsed = AgentContextParams.safeParse(params);
  if (!parsed.success)
    throw new RpcCallError("PRECONDITION_FAILED", "expected { runtimeRunId, device? }", false);
  const { runtimeRunId } = parsed.data;
  const { said: own, row } = await agents.readContext(runtimeRunId);
  const noWay = own.status === "unavailable" && own.retryable === false;
  const said = noWay && record !== undefined ? await record(row).catch(unsaid) : own;
  if (said.status === "read")
    return worded(
      said.reading,
      row,
      caller,
      await filesIn(said.reading, caller),
      listed?.(row) ?? [],
    );

  logger.debug("fieldd.agent_context.unsaid", "What stands in an agent's window was not said", {
    runtimeRunId,
    reason: said.reason,
  });
  const total = row.monitor?.context;
  if (total?.usedTokens === undefined || total.capacityTokens === undefined)
    throw new RpcCallError("UNAVAILABLE", "the agent has given no figure yet", true, {
      service: "agent.context",
      state: "no-figure",
    });
  return {
    usedTokens: total.usedTokens,
    windowTokens: total.capacityTokens,
    reason: said.retryable === false ? "unsupported" : "unread",
  };
}

/** An ask that failed, which a later one may not. */
export const unsaid = (error: unknown): AgentContextReceipt => ({
  status: "unavailable",
  reason: error instanceof Error ? error.message : String(error),
});

/** What rosetta says of the conversation a run is in, from the agent's own record, as the agent would say it. */
export async function recordedContext(
  { kind, runtimeRunId, sessionId }: AgentSessionSummary,
  {
    agents,
    spend,
    index,
  }: {
    agents: Pick<AgentCatalogReaders, "kindFor">;
    spend: Pick<AgentSpend, "sessionIdOf">;
    index: Pick<IndexService, "sessionContext">;
  },
): Promise<AgentContextReceipt> {
  if (agents.kindFor(kind) === undefined) return refused("unsupported");
  const recorded = await spend.sessionIdOf(runtimeRunId, sessionId);
  if (recorded === undefined) return refused("missing");
  const said = await index.sessionContext(recorded);
  if (said.status === "unavailable") return refused(said.reason);
  const { used_tokens, window_tokens, compacts_at_tokens, parts } = said.reading;
  return {
    status: "read",
    reading: {
      usedTokens: used_tokens,
      windowTokens: window_tokens,
      compactsAtTokens: compacts_at_tokens,
      parts: parts.map((part) => ({
        ...part,
        entries: part.entries.map((entry) => ({
          ...entry,
          state: entry.state === "needs_auth" ? "needs-auth" : entry.state,
        })),
      })),
    },
  };
}

/** An agent that gives no share of its window has its record's on its row: read when rosetta has read more of the run's
 * sessions and when its turn ends, one at a time, and no more for a run whose record can't say. */
export function keepRecordedContext({
  agents,
  spend,
  record,
}: {
  agents: Pick<AgentRuntimeService, "onRunMonitor" | "withoutContext" | "keepContext">;
  spend: Pick<AgentSpend, "onMoved">;
  record: NonNullable<ContextSources["record"]>;
}): void {
  const due = new Set<string>();
  const unsupported = new Set<string>();
  const working = new Set<string>();
  let asking = false;

  const ask = async (runs: readonly string[]): Promise<void> => {
    for (const id of runs) due.add(id);
    if (asking) return;
    asking = true;
    // a run that comes due again while its ask is out is met again before this ends
    for (const id of due) {
      due.delete(id);
      const run = unsupported.has(id) ? undefined : agents.withoutContext(id);
      if (run === undefined) continue;
      const said = await record(run).catch(unsaid);
      if (said.status === "read") agents.keepContext(run, said.reading);
      else if (said.retryable === false) unsupported.add(id);
    }
    asking = false;
  };

  spend.onMoved((runs) => void ask(runs));
  agents.onRunMonitor((id, mirror) => {
    if (mirror?.status === "working") working.add(id);
    else if (working.delete(id)) void ask([id]);
  });
}

/** In rosetta's words: only `unsupported` is for good. */
const refused = (reason: string): AgentContextReceipt => ({
  status: "unavailable",
  reason,
  retryable: reason !== "unsupported",
});

/** Where the files a reading names really are, for this desktop's own windows alone (EL7 B1). A reader names the best
 * path it knows and checks nothing. A window opens a file through a door that refuses a linked folder, and a profile's
 * skills are links. */
async function filesIn(
  { parts }: AgentContextReading,
  caller: Principal,
): Promise<ReadonlyMap<string, string>> {
  const files = new Map<string, string>();
  if (MONITOR_AUDIENCE[caller.kind] !== "window") return files;
  const named = parts
    .flatMap(({ entries }) => entries)
    .flatMap(({ kind, name, holds = [] }) => [
      ...(kind === "file" ? [name] : []),
      ...holds.flatMap(({ path }: Held) => path ?? []),
    ])
    .filter((path) => isAbsolute(path));
  await Promise.all(
    named.slice(0, AGENT_CONTEXT.MAX_ITEMS).map(async (path) => {
      try {
        const real = await realpath(path);
        if ((await stat(real)).isFile()) files.set(path, real);
      } catch {
        // no file stands there
      }
    }),
  );
  return files;
}

/** A reading in words. The rows come before what they hold where the answer is cut, so that a server with thousands of
 * tools hides no other part. */
function worded(
  reading: AgentContextReading,
  { label }: AgentSessionSummary,
  caller: Principal,
  files: ReadonlyMap<string, string>,
  listed: readonly Listed[],
): AgentContextResult {
  let things: number = AGENT_CONTEXT.MAX_ITEMS;
  let bytes = peerAnswerBytes(caller) ?? Number.POSITIVE_INFINITY;
  // both only fall, so nothing fits after the first that does not
  const fits = (one: object): boolean => {
    things -= 1;
    bytes -= Buffer.byteLength(JSON.stringify(one));
    return things >= 0 && bytes >= 0;
  };
  const parts = reading.parts.map((part) => ({
    ...part,
    rows: part.entries
      .map((entry) => opened(entry, listed))
      .sort(biggestFirst)
      .map((entry) => ({ row: rowOf(entry, label, files), holds: entry.holds }))
      .filter(({ row }) => fits(row)),
  }));
  return {
    usedTokens: reading.usedTokens,
    windowTokens: reading.windowTokens,
    compactsAtTokens: reading.compactsAtTokens,
    parts: parts.map(({ id, tokens, count, entries, rows }) => ({
      id,
      name: PARTS[id],
      tokens,
      count: count ?? (entries.reduce((sum, entry) => sum + thingsOf(entry), 0) || undefined),
      rows: rows.map(({ row, holds }) => ({
        ...row,
        holds:
          holds &&
          [...holds]
            .sort(moreTokens)
            .map((one) => itemOf(one, files))
            .filter(fits),
      })),
    })),
  };
}

const ours = ({ kind, name }: AgentContextEntry): boolean => kind === "server" && name === SERVER;

/** An agent may name VibeField's own server and none of its tools: Codex writes a server it looks into later as one
 * line. What the server lists the run is known here. One that can't be used has put nothing into the window. */
const opened = (entry: AgentContextEntry, listed: readonly Listed[]): AgentContextEntry =>
  ours(entry) && !entry.state && !entry.holds?.length && listed.length > 0
    ? { ...entry, holds: listed.map(({ name, description }) => ({ name, about: description })) }
    : entry;

type Counted = { readonly tokens?: number | undefined };
const moreTokens = (a: Counted, b: Counted): number => (b.tokens ?? 0) - (a.tokens ?? 0);

/** VibeField's own server first, then the most tokens, then the most things. */
const biggestFirst = (a: AgentContextEntry, b: AgentContextEntry): number =>
  Number(ours(b)) - Number(ours(a)) ||
  moreTokens(a, b) ||
  (b.holds?.length ?? 0) - (a.holds?.length ?? 0);

/** What an entry adds to its part's count: the skills of a source, a server or a file. A section is no thing. */
const thingsOf = ({ kind, holds }: AgentContextEntry): number =>
  kind === "section" ? 0 : kind === "skills" ? (holds?.length ?? 0) : 1;

const itemOf = (
  { name, tokens, about, path }: Held,
  files: ReadonlyMap<string, string>,
): AgentContextItem => ({
  name: nameOf(name),
  tokens,
  about: line(about ?? "") || undefined,
  path: path && files.get(path),
});

/** A row without what it holds. */
function rowOf(
  entry: AgentContextEntry,
  agent: string,
  files: ReadonlyMap<string, string>,
): AgentContextRow {
  const { name, tokens, scope, state, holds } = entry;
  const kind = scope && WHOSE[scope].kind;
  switch (entry.kind) {
    case "section":
      return { name: SECTIONS.get(name) ?? nameOf(name), tokens };
    case "server":
      return {
        name: nameOf(name),
        kind: ours(entry) ? "vibefield" : undefined,
        tokens,
        count: holds?.length,
        off: state && OFF[state],
      };
    case "skills":
      return {
        name: scope === "agent" ? agent : ((scope && WHOSE[scope].skills) ?? nameOf(name)),
        kind,
        tokens,
        count: holds?.length,
      };
    case "file":
      return {
        name: nameOf(basename(name)),
        kind,
        of: folderOf(entry),
        path: files.get(name),
        tokens,
      };
  }
}

/** The folder a file stands in, by name. The agent's own folder is a hidden one: there a person's file is theirs, and a
 * project's is the project's. */
function folderOf({ name, scope }: AgentContextEntry): string | undefined {
  const folders = dirname(name).split(/[\\/]/).filter(Boolean).reverse();
  if (scope === "user" && folders[0]?.startsWith(".")) return "yours";
  const folder = folders.find((one) => !one.startsWith("."));
  return folder && line(folder);
}

/** An author's own first line, which came out of the agent's process. */
const line = (text: string): string =>
  oneLineWords(text.trimStart().split("\n", 1)[0] ?? "", AGENT_CONTEXT.MAX_CHARS);
const nameOf = (text: string): string => line(text) || "Unnamed";
