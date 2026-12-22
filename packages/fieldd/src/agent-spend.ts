import { basename } from "node:path";
import {
  AGENT_FIELD,
  AGENT_SPEND,
  type AgentCatalogReaders,
  type AgentListResult,
  type AgentRunningTime,
  type AgentSpendAmount,
  type AgentSpendFigure,
  type AgentSpendKinds,
  type AgentSpendMember,
  type AgentSpendOpen,
  type AgentSpendParams,
  type AgentSpendResult,
  type AgentSpendSession,
  type AgentSpendStep,
  type IndexSpendAmountRow,
  type IndexSpendFigureRow,
  type IndexSpendKindsRow,
  type IndexSpendResponse,
  type IndexSpendSessionRow,
} from "@vibefield/contracts";
import { createNoopLogger, type Logger } from "@vibefield/logging";
import type { MonitorRecordedUsage, ProjectIdentityStore } from "@vibefield/puppeteer-monitor";
import { boundText, runningTimeOf } from "./agent-field";
import type { IndexService, SpendAsk } from "./agent-index";
import type { AgentMonitorFold } from "./agent-monitor";
import type { OpenStretch, RunLedger } from "./agent-run-ledger";
import type { IndexCatalog } from "./index-catalog";
import { RpcCallError } from "./native-link";
import type { SessionBound } from "./run-entry";

// 2026-12-22 — THE ONE COUNT, BESIDE THE RUNNING PANES. rosetta counts and prices what every session used, once, for
// every agent it reads. This module says which of its sessions a pane holds, and reads their figures: the row's cost,
// tokens and rate, and `agent.spend` for any window. It adds nothing of its own to a figure.
//
//   · A pane's figure covers every conversation it has held (the run ledger's list), so `/clear`, a branch and a resume
//     all go on from where the figure stood. A conversation is matched to rosetta's session by its agent, the data
//     folder it was written in and its own id, never by the id alone: a folder copied to another profile holds the
//     same ids.
//   · It asks when something moved: `usage_moved` names a session, a pane takes a conversation, a stream comes back.
//     One ask at most each second covers everything that moved.
//   · While rosetta cannot answer, and until it has read what it missed, a row stands still at the last figure known
//     and says "at least".

/** A row's short window, as puppeteer's own usage ledger cuts it: twenty steps of half a minute, the last still filling. */
const STEP_MS = 30_000;
const STEPS = 20;
/** the steps of the last five minutes, the one now running included */
const RATE_STEPS = 10;
/** the least time between two asks for the rows */
export const SPEND_ASK_MS = 1_000;
/** how long a refused ask waits */
export const SPEND_RETRY_MS = 5_000;

/** What a pane's row says: its title and project, which `agent.spend` calls its session by, and what it has used. */
export interface SpendRow {
  readonly title?: string | undefined;
  readonly project?: { readonly name: string; readonly seq?: number | undefined } | undefined;
  readonly tokens?: { readonly total?: number | undefined } | undefined;
}

export interface AgentSpendOptions {
  fold: AgentMonitorFold;
  /** each statement that a run holds a conversation (`AgentRuntimeService.onSessionBound`) */
  onSessionBound(listener: (bound: SessionBound) => void): () => void;
  ledger: Pick<RunLedger, "read" | "keepRecorded">;
  /** a session's clock is never less than what it has worked (`AgentRuntimeService.raiseClock`) */
  raiseClock(runtimeRunId: string, ranMs: number): void;
  catalog: Pick<IndexCatalog, "ready" | "phase" | "sessions" | "runtimeOf" | "on" | "off">;
  index: Pick<IndexService, "spend" | "profileOf">;
  agents: Pick<AgentCatalogReaders, "idForKind">;
  /** the row a pane is drawn by */
  rowOf(runtimeRunId: string): SpendRow | undefined;
  /** a project's colour, read and never dealt */
  identity: Pick<ProjectIdentityStore, "seq">;
  now?: () => number;
  logger?: Logger;
}

export interface AgentSpend {
  /** What the pane's sessions used; undefined while the record holds nothing of them. */
  recordedOf(runtimeRunId: string): MonitorRecordedUsage | undefined;
  /** Told when what `recordedOf` answers may have moved, with the runs whose sessions rosetta has just been read for.
   * Returns the unsubscribe. */
  onMoved(listener: (read: readonly string[]) => void): () => void;
  /** rosetta's id of a conversation the pane holds; undefined while rosetta has not read it. */
  sessionIdOf(runtimeRunId: string, nativeSessionId: string): Promise<string | undefined>;
  /** `agent.spend`. `everySession` false answers the running panes alone. */
  read(ask: AgentSpendParams, everySession: boolean): Promise<AgentSpendResult>;
  dispose(): void;
}

interface Pane {
  readonly runtimeRunId: string;
  readonly provider: string;
  /** null: the agent's own data folder */
  readonly profileId: string | null;
  readonly bornAt: number;
  /** its header's clock */
  ran: AgentRunningTime;
  /** each conversation it has held, oldest first, with rosetta's id of it once rosetta has one */
  readonly roots: Map<string, string | null>;
  /** those it worked in while rosetta had none */
  readonly unread: Set<string>;
  /** a conversation was matched since its clock was last held against what it worked */
  clockDue: boolean;
}

export function createAgentSpend(opts: AgentSpendOptions): AgentSpend {
  const logger = (opts.logger ?? createNoopLogger()).child({ component: "agent.spend" });
  const now = opts.now ?? Date.now;
  const listeners = new Set<(read: readonly string[]) => void>();
  let panes = new Map<string, Pane>();
  /** rosetta's session → the pane it counts for: the latest born of those that hold it */
  let holders = new Map<string, string>();
  /** the last answer for each session a pane holds */
  const answers = new Map<string, IndexSpendSessionRow>();
  /** sessions to ask for again */
  const marked = new Set<string>();
  /** sessions that may have used more than their last answer says: rosetta was away since, or gave none */
  const behind = new Set<string>();
  /** An ask from this moment on is answered with all that was written while rosetta was away: it answers as soon as it is
   * back, and reads what it missed after that. */
  let caughtUpAt = Number.NEGATIVE_INFINITY;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let edge: ReturnType<typeof setTimeout> | undefined;
  let askedAt = Number.NEGATIVE_INFINITY;
  let asking = false;
  /** something moved while an ask was out */
  let due = false;
  let disposed = false;

  /** rosetta's ids of what a pane holds, less what a later pane holds too: a session is counted once. */
  const rootsOf = (pane: Pane): string[] =>
    [...pane.roots.values()].filter(
      (root): root is string => root !== null && holders.get(root) === pane.runtimeRunId,
    );

  /** The last figure known, while a conversation of the pane is still to be read: after a restart they are read again
   * one by one. */
  const lastOf = (pane: Pane) =>
    [...pane.roots.values()].every((root) => root !== null && answers.has(root))
      ? undefined
      : opts.ledger.read(pane.runtimeRunId)?.recorded;

  /** `rows` are not all of what a pane used in its life. */
  const shortOf = (pane: Pane, rows: readonly IndexSpendSessionRow[]): boolean =>
    pane.unread.size > 0 ||
    rows.length < rootsOf(pane).length ||
    rootsOf(pane).some((root) => behind.has(root)) ||
    lifeOf(rows, false).tokens < (lastOf(pane)?.tokens ?? 0);

  const hold = (): void => {
    holders = new Map();
    for (const pane of [...panes.values()].sort((a, b) => a.bornAt - b.bornAt))
      for (const root of pane.roots.values())
        if (root !== null) holders.set(root, pane.runtimeRunId);
    for (const root of answers.keys()) if (!holders.has(root)) answers.delete(root);
  };

  const recordedOf = (runtimeRunId: string): MonitorRecordedUsage | undefined => {
    const pane = panes.get(runtimeRunId);
    if (pane === undefined) return undefined;
    const roots = rootsOf(pane);
    const rows = roots.flatMap((root) => answers.get(root) ?? []);
    const matched = [...pane.roots.values()].some((root) => root !== null);
    // its conversations went on in a later pane, and so did what they used
    if (matched && roots.length === 0) return { tokens: 0, coverage: "unavailable" };
    const total = lifeOf(rows, shortOf(pane, rows));
    const last = lastOf(pane);
    if (last && total.tokens < last.tokens)
      return { ...last, coverage: last.usd === undefined ? "unavailable" : "partial" };
    if (!uses(total)) return undefined;
    const lastStepAt = stepAt(now());
    const spent = shortWindow(rows, lastStepAt);
    const rate = sum(spent.slice(-RATE_STEPS));
    return {
      ...(total.costMicroUsd !== undefined ? { usd: usdOf(total.costMicroUsd) } : {}),
      coverage: total.costMicroUsd === undefined ? "unavailable" : total.coverage,
      tokens: total.tokens,
      ...(rate > 0 ? { burnPerHour: usdOf(rate * 12) } : {}),
      ...(spent.some((step) => step > 0)
        ? { series: { stepMs: STEP_MS, steps: spent.map(usdOf), lastStepAt } }
        : {}),
    };
  };

  const moved = (read: readonly string[] = []): void => {
    if (disposed) return;
    for (const listener of [...listeners]) listener(read);
    // a rate and a short window pass with the clock alone, with nothing new to ask
    clearTimeout(edge);
    const passing = shortWindow([...answers.values()], stepAt(now())).some((step) => step > 0);
    if (!passing) return;
    edge = setTimeout(moved, stepAt(now()) + STEP_MS - now());
    edge.unref?.();
  };

  const arm = (waitMs = 0): void => {
    due ||= asking;
    if (disposed || asking) return;
    clearTimeout(timer);
    timer = setTimeout(() => void refresh(), Math.max(waitMs, askedAt + SPEND_ASK_MS - now(), 0));
    timer.unref?.();
  };

  const mark = (root: string | null): void => {
    for (const held of root === null ? holders.keys() : [root])
      if (holders.has(held)) marked.add(held);
    // null is also a stream that came back, and what could not be matched while it was away is tried again
    if (root === null || marked.size > 0) arm();
  };

  /** The conversations rosetta has no session for yet, each with the panes that hold it. */
  const unmatched = (): Map<string, Pane[]> => {
    const wanted = new Map<string, Pane[]>();
    for (const pane of panes.values())
      for (const [id, root] of pane.roots)
        if (root === null) wanted.set(id, [...(wanted.get(id) ?? []), pane]);
    return wanted;
  };

  const match = async (): Promise<void> => {
    // one the index holds no more (its History was cleared) is looked for again, as one it never had
    for (const pane of panes.values())
      for (const [id, root] of pane.roots)
        if (root !== null && opts.catalog.sessions.get(root) === undefined)
          pane.roots.set(id, null);
    const wanted = unmatched();
    if (wanted.size === 0) return;
    for (const row of opts.catalog.sessions.rows()) {
      for (const pane of wanted.get(row.nativeSessionId) ?? []) {
        const runtime = opts.catalog.runtimeOf(row.sessionId);
        if (row.provider !== pane.provider || runtime === undefined) continue;
        if ((await opts.index.profileOf(runtime)) !== pane.profileId) continue;
        pane.roots.set(row.nativeSessionId, row.sessionId);
        pane.unread.delete(row.nativeSessionId);
        pane.clockDue = true;
        marked.add(row.sessionId);
      }
    }
    hold();
  };

  /** For an ask that may be as new as the pane or the conversation it names. */
  const matchNow = async (): Promise<void> => {
    await match();
    if (marked.size > 0) arm();
  };

  const ask = async (
    params: Omit<SpendAsk, "sessions">,
    roots: readonly string[],
  ): Promise<IndexSpendResponse> => {
    const chunks: string[][] = [];
    for (let at = 0; at < roots.length; at += AGENT_SPEND.MAX_SESSIONS)
      chunks.push(roots.slice(at, at + AGENT_SPEND.MAX_SESSIONS));
    const bodies = await Promise.all(
      chunks.map((sessions) => opts.index.spend({ ...params, sessions })),
    );
    return {
      truncated: bodies.some((body) => body.truncated),
      sessions: bodies.flatMap((body) => body.sessions),
    };
  };

  /** A session begun outside VibeField has no clock here: what it worked before its pane was born is the least it had
   * been open by then. */
  const holdClock = async (pane: Pane): Promise<void> => {
    const roots = rootsOf(pane);
    if (!pane.clockDue || !roots.every((root) => answers.has(root))) return;
    pane.clockDue = false;
    const older = roots.filter(
      (root) => (answers.get(root)?.first_ms ?? pane.bornAt) < pane.bornAt,
    );
    if (older.length === 0) return;
    try {
      const { sessions } = await ask({ sinceMs: 0, untilMs: pane.bornAt, worked: true }, older);
      opts.raiseClock(pane.runtimeRunId, sum(sessions.map((row) => row.worked_ms ?? 0)));
    } catch {
      pane.clockDue = true; // the next ask for the rows tries again
    }
  };

  const refresh = async (): Promise<void> => {
    asking = true;
    due = false;
    askedAt = now();
    let left: string[] = [];
    let read: string[] = [];
    let failed = false;
    try {
      await match();
      left = [...marked].filter((root) => holders.has(root));
      marked.clear();
      const window = { sinceMs: stepAt(now()) - (STEPS - 1) * STEP_MS, stepMs: STEP_MS };
      const { sessions } = await ask(window, left);
      for (const row of sessions) answers.set(row.id, row);
      read = sessions.flatMap((row) => holders.get(row.id) ?? []);
      if (askedAt >= caughtUpAt) {
        for (const row of sessions) behind.delete(row.id);
        left = left.filter((root) => !sessions.some((row) => row.id === root));
      }
    } catch (error) {
      failed = true;
      logger.debug("fieldd.agent_spend.unread", "The record did not say what the sessions used", {
        sessions: left.length,
        error: error instanceof Error ? error.message : String(error),
      });
    }
    // not answered (the daemon is away, or their store is still being read), or too soon after it came back
    for (const root of left) {
      behind.add(root);
      marked.add(root);
    }
    if (disposed) return;
    for (const { runtimeRunId } of panes.values()) {
      const { usd, tokens } = recordedOf(runtimeRunId) ?? {};
      if (tokens !== undefined) opts.ledger.keepRecorded(runtimeRunId, { usd, tokens });
    }
    moved(read);
    await Promise.all([...panes.values()].map(holdClock));
    asking = false;
    if (due) arm();
    // a daemon that is away says when it is back
    else if ((failed || left.length > 0) && opts.catalog.phase === "live") arm(SPEND_RETRY_MS);
  };

  /** The rows the runtime lists: a pane for each, with the conversations its ledger line names. */
  const readRows = (rows: AgentListResult): void => {
    const next = new Map<string, Pane>();
    for (const row of rows.sessions) {
      const ran = runningTimeOf(row);
      const pane: Pane = panes.get(row.runtimeRunId) ?? {
        runtimeRunId: row.runtimeRunId,
        provider: row.kind,
        profileId: row.profileId ?? null,
        bornAt: Date.parse(row.createdAt),
        ran,
        roots: new Map(
          (opts.ledger.read(row.runtimeRunId)?.conversations ?? []).map((id) => [id, null]),
        ),
        unread: new Set(),
        clockDue: false,
      };
      pane.ran = ran;
      if (row.status === "working" && pane.roots.get(row.sessionId) === null)
        pane.unread.add(row.sessionId);
      next.set(row.runtimeRunId, pane);
    }
    const same = next.size === panes.size && [...next.keys()].every((id) => panes.has(id));
    panes = next;
    if (same) return;
    hold();
    if (unmatched().size > 0) arm();
  };

  const onBound = (bound: SessionBound): void => {
    const pane = panes.get(bound.runtimeRunId);
    if (pane === undefined || pane.roots.has(bound.nativeSessionId)) return;
    pane.roots.set(bound.nativeSessionId, null);
    arm();
  };
  const onCatalog = (): void => {
    if (unmatched().size > 0) arm();
  };
  const onPhase = (): void => {
    const live = opts.catalog.phase === "live";
    caughtUpAt = live ? now() + SPEND_RETRY_MS : Number.POSITIVE_INFINITY;
    if (!live) for (const root of holders.keys()) behind.add(root);
    moved();
  };

  readRows(opts.fold.list());
  const unsubscribe = [opts.fold.subscribe(readRows), opts.onSessionBound(onBound)];
  opts.catalog.on("changed", onCatalog);
  opts.catalog.on("usage-moved", mark);
  opts.catalog.on("phase", onPhase);

  /** What a pane's row or the index calls a session. */
  const named = (rows: readonly IndexSpendSessionRow[], pane: Pane | undefined): SessionFacts => {
    const first = rows[0]?.id ?? "";
    if (pane !== undefined) {
      const { title, project } = opts.rowOf(pane.runtimeRunId) ?? {};
      return factsOf({
        key: [...pane.roots.values()].find((root) => root !== null) ?? first,
        runtimeRunId: pane.runtimeRunId,
        provider: pane.provider,
        title,
        project,
      });
    }
    const row = opts.catalog.sessions.get(first);
    const seq = row?.cwd ? opts.identity.seq(row.cwd) : undefined;
    return factsOf({
      key: first,
      provider: opts.agents.idForKind(rows[0]?.runtime ?? "") ?? "",
      title: row?.title,
      project: row?.cwd ? { name: basename(row.cwd), seq } : undefined,
    });
  };

  /** Over the pane's own life alone: a window that starts before its first moment starts there, so that its steps are
   * the finest the record gives. */
  const readPane = async (
    pane: Pane,
    asked: { sinceMs: number; untilMs: number; stepMs: number | undefined },
  ): Promise<AgentSpendResult> => {
    const { untilMs } = asked;
    const roots = rootsOf(pane);
    const recordedMs = Math.min(
      pane.bornAt,
      ...roots.flatMap((root) => opts.catalog.sessions.get(root)?.activity?.firstAt ?? []),
    );
    const kept = opts.ledger.read(pane.runtimeRunId)?.open ?? [];
    const open = openOf(pane, kept, recordedMs, untilMs);
    const firstMs = Math.min(recordedMs, ...open.map(({ fromMs }) => fromMs));
    const sinceMs = firstMs < untilMs ? Math.max(asked.sinceMs, firstMs) : asked.sinceMs;
    const finest = Math.ceil((untilMs - sinceMs) / AGENT_SPEND.MAX_PANE_STEPS);
    const window = {
      sinceMs,
      untilMs,
      ...(asked.stepMs !== undefined ? { stepMs: Math.max(asked.stepMs, finest) } : {}),
    };
    const { sessions } = await ask({ ...window, parts: true, worked: true }, roots);
    const answer = { ...window, truncated: false };
    // what the run has counted and rosetta has read nothing of yet is its row's to say, not a 0 here
    const counted = opts.rowOf(pane.runtimeRunId)?.tokens?.total ?? 0;
    if (sessions.length === 0 || (counted > 0 && !uses(lifeOf(sessions, false))))
      return { ...answer, sessions: [] };
    const short = shortOf(pane, sessions);
    const session = sessionOf(named(sessions, pane), sessions, sessions, short, true);
    return { ...answer, sessions: [{ ...session, open }] };
  };

  const readEvery = async (
    window: Omit<SpendAsk, "sessions">,
    everySession: boolean,
  ): Promise<{ truncated: boolean; sessions: AgentSpendSession[] }> => {
    const body = everySession
      ? await opts.index.spend(window)
      : await ask(window, [...holders.keys()]);
    const byHolder = new Map<string, IndexSpendSessionRow[]>();
    for (const row of body.sessions) {
      const key = holders.get(row.id) ?? row.id;
      byHolder.set(key, [...(byHolder.get(key) ?? []), row]);
    }
    const sessions: AgentSpendSession[] = [];
    for (const [key, rows] of byHolder) {
      const pane = panes.get(key);
      // a pane's whole life holds the conversations this window does not
      const whole =
        pane === undefined
          ? rows
          : rootsOf(pane).flatMap(
              (root) => rows.find((row) => row.id === root) ?? answers.get(root) ?? [],
            );
      const short = pane !== undefined && shortOf(pane, whole);
      const session = sessionOf(named(rows, pane), whole, rows, short, false);
      if (uses(session.window) && session.provider !== "") sessions.push(session);
    }
    return { truncated: body.truncated, sessions: sessions.sort(dearest((s) => s.window)) };
  };

  return {
    recordedOf,
    onMoved(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async sessionIdOf(runtimeRunId, nativeSessionId) {
      await matchNow();
      return panes.get(runtimeRunId)?.roots.get(nativeSessionId) ?? undefined;
    },
    async read({ runtimeRunId, sinceMs, untilMs = now(), stepMs }, everySession) {
      const pane = runtimeRunId === undefined ? undefined : panes.get(runtimeRunId);
      if (runtimeRunId !== undefined && pane === undefined)
        throw new RpcCallError("NOT_FOUND", "no such running agent", false, { runtimeRunId });
      if (!opts.catalog.ready)
        throw new RpcCallError("UNAVAILABLE", "the agent index has not been read yet", true, {
          service: "index",
          state: opts.catalog.phase,
        });
      await matchNow();
      if (pane !== undefined) return readPane(pane, { sinceMs, untilMs, stepMs });
      const window = { sinceMs, untilMs, ...(stepMs !== undefined ? { stepMs } : {}) };
      return { ...window, ...(await readEvery(window, everySession)) };
    },
    dispose() {
      disposed = true;
      for (const stop of unsubscribe) stop();
      opts.catalog.off("changed", onCatalog);
      opts.catalog.off("usage-moved", mark);
      opts.catalog.off("phase", onPhase);
      clearTimeout(timer);
      clearTimeout(edge);
      listeners.clear();
    },
  };
}

// ── rosetta's rows laid together ──

const sum = (amounts: readonly number[]): number => amounts.reduce((all, one) => all + one, 0);
const usdOf = (micro: number): number => micro / 1_000_000;
const stepAt = (ms: number): number => Math.floor(ms / STEP_MS) * STEP_MS;
const uses = ({ tokens, costMicroUsd = 0 }: AgentSpendAmount): boolean =>
  tokens > 0 || costMicroUsd > 0;

/** Micro-dollars in each step of the short window that ends at `lastStepAt`, oldest first. */
function shortWindow(rows: readonly IndexSpendSessionRow[], lastStepAt: number): number[] {
  const spent = new Array<number>(STEPS).fill(0);
  for (const row of rows)
    for (const step of row.steps ?? []) {
      const at = STEPS - 1 - (lastStepAt - step.at_ms) / STEP_MS;
      if (at >= 0 && at < STEPS) spent[at] = (spent[at] ?? 0) + (step.cost_micro_usd ?? 0);
    }
  return spent;
}

/** Amounts as one. Its cost is unknown only where tokens were used and none of them has a price. */
function together(parts: readonly IndexSpendAmountRow[]): AgentSpendAmount {
  const costs = parts
    .filter((part) => part.tokens > 0 || (part.cost_micro_usd ?? 0) > 0)
    .flatMap((part) => part.cost_micro_usd ?? []);
  const tokens = sum(parts.map((part) => part.tokens));
  return {
    tokens,
    ...(costs.length > 0 || tokens === 0 ? { costMicroUsd: sum(costs) } : {}),
  };
}

function kindsOf(rows: readonly (IndexSpendKindsRow | null | undefined)[]): AgentSpendKinds {
  const kind = (key: "input" | "cache_write" | "cache_read" | "output" | "other") =>
    together(rows.flatMap((row) => row?.[key] ?? []));
  const kinds = {
    input: kind("input"),
    cacheWrite: kind("cache_write"),
    cacheRead: kind("cache_read"),
    output: kind("output"),
    other: kind("other"),
  };
  return Object.fromEntries(Object.entries(kinds).filter(([, one]) => uses(one)));
}

/** Figures as one; `short` says the record has not read all of it. */
function figureOf(
  rows: readonly IndexSpendFigureRow[],
  short: boolean,
  parts = false,
): AgentSpendFigure {
  const unpricedTokens = sum(rows.map((row) => row.unpriced_tokens));
  const unrecordedOutput = sum(rows.map((row) => row.unrecorded_output));
  return {
    ...together(
      rows.map(({ tokens, cost_micro_usd }) => ({
        tokens: sum([
          tokens.input ?? 0,
          tokens.output ?? 0,
          tokens.cache_read ?? 0,
          tokens.cache_write ?? 0,
          tokens.cache_write_1h ?? 0,
          tokens.thinking ?? 0,
        ]),
        cost_micro_usd,
      })),
    ),
    coverage: short || unpricedTokens > 0 || unrecordedOutput > 0 ? "partial" : "complete",
    unpricedTokens,
    unrecordedOutput,
    ...(parts ? { byKind: kindsOf(rows.map((row) => row.by_kind)) } : {}),
  };
}

/** What sessions used in their whole lives. */
const lifeOf = (
  rows: readonly IndexSpendSessionRow[],
  short: boolean,
  parts = false,
): AgentSpendFigure =>
  figureOf(
    rows.map((row) => row.total),
    short,
    parts,
  );

type Steps = IndexSpendSessionRow["steps"];

function stepsOf(lists: readonly Steps[], parts: boolean): AgentSpendStep[] {
  const steps = new Map<number, NonNullable<Steps>>();
  for (const step of lists.flatMap((list) => list ?? []))
    steps.set(step.at_ms, [...(steps.get(step.at_ms) ?? []), step]);
  return [...steps]
    .sort(([a], [b]) => a - b)
    .map(([at, rows]) => ({
      at,
      ...together(rows),
      ...(parts
        ? {
            byKind: kindsOf(rows.map((row) => row.by_kind)),
            workedMs: sum(rows.map((row) => row.worked_ms ?? 0)),
          }
        : {}),
    }));
}

/** When a pane was open, as its header's clock counts it: this run, to `untilMs` or to its end, and each run before it
 * that its line of the ledger keeps. Time in the clock with no moments of its own is one stretch that was open for that
 * much of it, from the session's first recorded moment to the first run kept. Where it does not fit there, the session
 * went on outside VibeField between those runs, and all the time before this one is that stretch. */
function openOf(
  { bornAt, ran: { beforeMs, totalMs } }: Pane,
  kept: readonly OpenStretch[],
  recordedMs: number,
  untilMs: number,
): AgentSpendOpen[] {
  const long = ({ fromMs, toMs }: OpenStretch): number => toMs - fromMs;
  const endMs = totalMs === undefined ? untilMs : (kept.at(-1)?.toMs ?? bornAt);
  const own = { fromMs: bornAt, toMs: Math.max(bornAt, endMs) };
  const before = totalMs === undefined ? beforeMs : totalMs - long(own);
  const earlier = kept.filter(({ fromMs }) => fromMs < bornAt);
  const open = [...earlier, own].map((run) => ({ ...run, openMs: long(run) }));
  const rest = before - sum(earlier.map(long));
  if (rest <= 0) return open;
  const first = earlier[0]?.fromMs;
  const fits = first !== undefined && first - rest >= recordedMs;
  const [toMs, openMs] = fits ? [first, rest] : [bornAt, before];
  const unplaced = { fromMs: Math.min(recordedMs, toMs - openMs), toMs, openMs };
  return [unplaced, ...(fits ? open : open.slice(-1))];
}

/** Costliest first, then by tokens. */
const dearest =
  <Row>(of: (row: Row) => AgentSpendAmount) =>
  (a: Row, b: Row): number =>
    (of(b).costMicroUsd ?? 0) - (of(a).costMicroUsd ?? 0) || of(b).tokens - of(a).tokens;

type MemberRow = NonNullable<IndexSpendSessionRow["members"]>[number];

/** The agent itself, in every conversation the pane has held; its subagents, the dearest apart and the rest as one. */
function membersOf(
  rows: readonly IndexSpendSessionRow[],
  key: string,
  short: boolean,
): AgentSpendMember[] {
  const member = (
    parts: readonly MemberRow[],
    who: Pick<AgentSpendMember, "id" | "root" | "others" | "kind">,
  ): AgentSpendMember => {
    const most = [...parts].sort(
      (a, b) => figureOf([b], false).tokens - figureOf([a], false).tokens,
    );
    const model = most[0]?.model;
    const steps = parts.map((part) => part.steps);
    return {
      ...who,
      ...(model ? { model } : {}),
      workedMs: sum(parts.map((part) => part.worked_ms ?? 0)),
      ...figureOf(parts, short, true),
      ...(steps.some((list) => list) ? { steps: stepsOf(steps, true) } : {}),
    };
  };
  const all = rows.flatMap((row) => row.members ?? []);
  const own = all.filter((part) => part.root === true);
  const subagents = all
    .filter((part) => part.root !== true && !part.others)
    .sort(dearest((part) => figureOf([part], false)));
  const rest = [
    ...subagents.slice(AGENT_SPEND.MAX_SUBAGENTS),
    ...all.filter((part) => (part.others ?? 0) > 0),
  ];
  return [
    ...(own.length > 0 ? [member(own, { id: key, root: true })] : []),
    ...subagents.slice(0, AGENT_SPEND.MAX_SUBAGENTS).map((part) =>
      member([part], {
        id: part.id ?? "",
        root: false,
        ...(part.kind ? { kind: part.kind } : {}),
      }),
    ),
    ...(rest.length > 0
      ? [member(rest, { root: false, others: sum(rest.map((part) => part.others ?? 1)) })]
      : []),
  ];
}

type SessionFacts = Pick<
  AgentSpendSession,
  "key" | "runtimeRunId" | "provider" | "title" | "project"
>;

/** Facts with nothing unknown said. */
function factsOf(facts: {
  key: string;
  runtimeRunId?: string;
  provider: string;
  title: string | undefined;
  project: SpendRow["project"];
}): SessionFacts {
  const { title, project, ...rest } = facts;
  return {
    ...rest,
    ...(title ? { title } : {}),
    ...(project
      ? {
          project: {
            name: project.name,
            ...(project.seq !== undefined ? { seq: project.seq } : {}),
          },
        }
      : {}),
  };
}

/** One session of the answer: `whole` is what it has used in its life, `rows` what the window holds of it. */
function sessionOf(
  facts: SessionFacts,
  whole: readonly IndexSpendSessionRow[],
  rows: readonly IndexSpendSessionRow[],
  short: boolean,
  parts: boolean,
): AgentSpendSession {
  const firsts = whole.flatMap((row) => row.first_ms ?? []);
  const lasts = whole.flatMap((row) => row.last_ms ?? []);
  const steps = rows.map((row) => row.steps);
  return {
    ...facts,
    ...(firsts.length > 0 ? { firstMs: Math.min(...firsts) } : {}),
    ...(lasts.length > 0 ? { lastMs: Math.max(...lasts) } : {}),
    total: lifeOf(whole, short, parts),
    window: figureOf(
      rows.map((row) => row.window),
      short,
      parts,
    ),
    ...(parts
      ? {
          workedMs: sum(rows.map((row) => row.worked_ms ?? 0)),
          models: modelsOf(rows, short),
          members: membersOf(rows, facts.key, short),
        }
      : {}),
    ...(steps.some((list) => list) ? { steps: stepsOf(steps, parts) } : {}),
  };
}

function modelsOf(
  rows: readonly IndexSpendSessionRow[],
  short: boolean,
): AgentSpendSession["models"] {
  const models = new Map<string, IndexSpendFigureRow[]>();
  for (const row of rows.flatMap((one) => one.models ?? []))
    models.set(row.model, [...(models.get(row.model) ?? []), row]);
  return [...models]
    .map(([model, parts]) => ({ model, ...figureOf(parts, short, true) }))
    .sort(dearest((row) => row));
}

/** `agent.spend`'s answer as another screen reads it: no colour sequence, every title bounded. */
export function peerSpend(result: AgentSpendResult): AgentSpendResult {
  return {
    ...result,
    sessions: result.sessions.map(({ title, project, ...session }) => ({
      ...session,
      ...(title !== undefined ? { title: boundText(title, AGENT_FIELD.DESK_TEXT_CHARS) } : {}),
      ...(project !== undefined ? { project: { name: project.name } } : {}),
    })),
  };
}

/** The answer's first sessions, those that used the most, within the caller's rows and its link's bytes. */
export function clipSpend(
  result: AgentSpendResult,
  rows = Number.POSITIVE_INFINITY,
  bytes = Number.POSITIVE_INFINITY,
): AgentSpendResult {
  const sessions: AgentSpendSession[] = [];
  let used = 0;
  for (const session of result.sessions) {
    used += Buffer.byteLength(JSON.stringify(session));
    if (sessions.length >= rows || used > bytes) return { ...result, truncated: true, sessions };
    sessions.push(session);
  }
  return result;
}
