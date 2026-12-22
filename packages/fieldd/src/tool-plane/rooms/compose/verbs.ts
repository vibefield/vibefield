import {
  AgentDeskMessage,
  type AgentModelsResult,
  type AgentProfileSet,
  type AgentProfileSetId,
  type AgentSessionSummary,
  type ComposeAgentReadInput,
  type ComposeAgentsAvailableOutput,
  type ComposeAgentsListInput,
  type ComposeAgentsListOutput,
  type ComposeHistoryHit,
  type ComposeHistoryReadInput,
  type ComposeHistorySearchInput,
  type ComposeHistorySearchOutput,
  type ComposeModel,
  type ComposeProject,
  type ComposeProjectsListOutput,
  type ComposeReadOutput,
  type ComposeSession,
  type ComposeTurn,
  type IndexPhase,
  type IndexSearchResult,
  type IndexTimelineResult,
  personaSetsOf,
  profileSetOfRun,
} from "@vibefield/contracts";
import { RpcCallError } from "../../../native-link";

// CP-1b — the six read verbs served first (the compose plane, version 2), the compose room of the tool plane since
// MT-0 (its rows and schemas are tools.ts's). Each is held to the caller's Agent Profiles (TL-D5, NS-D5): a spark's
// record's, or the one a plain run is filed under (the MT lead's ruling 5). It lists, reads and searches only what
// those profiles hold, and this join is the whole of History's profile bound: the index's doors carry no profile
// (the rooms survey, 23:45Z). The audience a row is served to is the plane's (index.ts), never a check here. fieldd's own services answer them through VerbDeps, so nothing here imports puppeteer or rosetta (wall R29) and
// nothing reads a vendor's transcript. They change nothing; the audit line around each call is the caller's (index.ts).
// TU-1 (Q3) — a session, live or in History, is in the caller's profiles by the one rule every reader shares
// (`profileSetOfRun`): filed, else This Mac's with no persona, else its persona's, else none, which no caller reads.
// Until the monitor's first frame a persona's live session filed under none is not placed yet: a read of it is refused
// `unavailable`, retryably (§12 Q1 (a′)), and `agents_list`, a list, leaves it out until the frame places it.

/** A read's bounds: what a turn may carry, and the page asked of the index for each turn kept. */
const TURN_TEXT_MAX = 4000;
const TURNS_DEFAULT = 4;

/** HR-V4 (vh-6, 2026-11-28) — what the marks record says of a run's session (S14): it ran in VibeField and stands
 * (`ran-here`), a clear took it out (`cleared`: a standing tomb names it), or no line names it (`unmarked`: it began
 * where VibeField could not see it start, HR-D13). */
export type SessionMarkState = "ran-here" | "cleared" | "unmarked";

/** Spark QA F8 (2026-11-25) — agent_read's note for a session History holds no words of, by History's phase: it is
 * not running, it has not read the session yet, or it does not hold it. A spark that was told nothing read an empty
 * list as "my words never arrived" and sent them again. HR-V4 (vh-6, 2026-11-28) — and, by the marks, why History
 * does not hold it: a session that ran in VibeField is always taken in and is only not read yet; one a clear took out
 * is said so; one no mark names began outside what VibeField saw and comes in only when the person brings in that
 * agent's sessions from outside VibeField. */
export function unreadNote(phase: IndexPhase, mark: SessionMarkState = "unmarked"): string {
  if (phase === "failed" || phase === "stopped" || phase === "unknown")
    return "History is not running just now, so this session's words cannot be read.";
  if (mark === "cleared")
    return "This session was cleared from History on this Mac, so VibeField no longer has a copy of its words.";
  if (mark === "ran-here" && phase !== "unconfigured")
    return "History has not read this session yet. Read it again in a moment.";
  if (phase === "unconfigured")
    return "History is not on for this Mac, so VibeField has no copy of this session's words.";
  return "This session is not in History: it began outside what VibeField saw, and this agent's sessions from outside VibeField are not brought in. Bringing them in is the person's to do, in History.";
}

/** CP-5c (2026-12-22) — agent_read's note for a session whose newest answer History has not read yet. An agent that
 * holds its session's file open while it runs (Codex) is read at History's own look, up to half a minute after its
 * turn. A spark told "finished" read an empty list, or the answer before, and took it for the new one. */
const BEHIND_NOTE =
  "History has not read this session's newest answer yet; that can take half a minute. Read it again then.";
/** How much earlier than fieldd heard it History may put one answer. */
const SAME_ANSWER_MS = 2000;

/** Who says a row of a session's timeline, when it says words: `user`, `agent`, or no one (a tool, a thought). HR-V2
 * (2026-11-26, S6) — a turn's end with text (a failed turn's reason) is the agent's, as its error reply was. */
function speakerOf(entry: IndexTimelineResult["entries"][number]): "user" | "agent" | undefined {
  if ((entry.text ?? "").trim() === "") return undefined;
  if (entry.notice === "turn_ended") return "agent";
  return entry.kind === "user" || entry.kind === "agent" ? entry.kind : undefined;
}

/** Whether History's newest rows of a session end before the answer its run's row holds: puppeteer's monitor keeps the
 * newest one, its words cut at its own bound, and its time. A session that has worked and has no words there is behind
 * too. PURE. */
function historyIsBehind(row: AgentSessionSummary, { entries }: IndexTimelineResult): boolean {
  if (typeof row.turnedAt === "string" && !entries.some((e) => speakerOf(e) !== undefined))
    return true;
  const said = AgentDeskMessage.safeParse(row.monitor?.lastAssistantMessage).data;
  if (said === undefined || said.final === false || said.at === undefined) return false;
  const start = said.text.replace(/…$/u, "").trim();
  const from = Date.parse(said.at) - SAME_ANSWER_MS;
  return !entries.some(
    (e) =>
      (e.at !== undefined && e.at >= from) ||
      (speakerOf(e) === "agent" && (e.text ?? "").trim().startsWith(start)),
  );
}
const SEARCH_DEFAULT = 20;
const MODELS_WAIT_MS = 4000;

/** fieldd's own services, as the verbs need them (daemon.ts adapts the real ones). */
export interface VerbDeps {
  /** Agent Profiles and their sign-ins (`agents.profiles.sets()`). */
  profileSets(): Promise<readonly AgentProfileSet[]>;
  /** TU-1 — each persona to the profile listing it (the monitor's latest frame); null until fieldd has read one */
  personaSets(): ReadonlyMap<string, AgentProfileSetId> | null;
  /** The catalog's label for an agent (AC-D4). */
  agentLabel(provider: string): string | undefined;
  /** An agent's models under a profile (`agents.models`, 0.2–3.2 s, held 60 s). */
  models(provider: string, profileSet: string): Promise<AgentModelsResult>;
  /** This desktop's runs (`agents.list()`): managed, pending and exited. */
  runs(): readonly AgentSessionSummary[];
  /** What Godview's row knows of a run that the fold's row does not: its spend in US dollars and its effort. */
  runFacts(runtimeRunId: string): { readonly usd?: number; readonly effort?: string } | undefined;
  /** This desktop's projects and their folders (the projects service, read as the person's own window reads it). */
  projects(): readonly ComposeProject[];
  /** The index's id for a run's conversation, by its native id; undefined when the index has not read it. */
  indexSessionFor(nativeSessionId: string): Promise<string | undefined>;
  /** History's phase now (`index.status`), read only when a session has no index row: it words agent_read's note */
  indexPhase(): Promise<IndexPhase>;
  /** HR-V4 (vh-6) — what the marks record says of an agent's session (`SessionMarks`), read only when a session has
   * no index row: it says why in agent_read's note. Absent: `unmarked`. */
  markOf?(agent: string, nativeSessionId: string): SessionMarkState;
  /** The persona a History session was filed under (`index.session`), to hold history_read to the profiles. */
  indexSessionProfile(sessionId: string): Promise<{ profileId?: string | undefined }>;
  /** One backward page of a session's timeline: the newest rows first asked, `cursor` for older. */
  timeline(
    sessionId: string,
    cursor: string | undefined,
    limit: number,
  ): Promise<IndexTimelineResult>;
  /** One search, held to one runtime (rosetta's `runtime` filter). */
  search(
    query: string,
    runtimeId: string,
    limit: number,
    afterMs: number | undefined,
  ): Promise<IndexSearchResult>;
}

/** Who a verb answers: the Agent Profiles its calls are held to (the door's settled caller). */
export interface VerbCaller {
  readonly profiles: readonly string[];
}

export interface ComposeVerbs {
  agents_available(caller: VerbCaller, input: unknown): Promise<ComposeAgentsAvailableOutput>;
  projects_list(caller: VerbCaller, input: unknown): Promise<ComposeProjectsListOutput>;
  agents_list(caller: VerbCaller, input: ComposeAgentsListInput): Promise<ComposeAgentsListOutput>;
  agent_read(caller: VerbCaller, input: ComposeAgentReadInput): Promise<ComposeReadOutput>;
  history_search(
    caller: VerbCaller,
    input: ComposeHistorySearchInput,
  ): Promise<ComposeHistorySearchOutput>;
  history_read(caller: VerbCaller, input: ComposeHistoryReadInput): Promise<ComposeReadOutput>;
}

export type ComposeVerbName = keyof ComposeVerbs;
const COMPOSE_VERBS: readonly ComposeVerbName[] = [
  "agents_available",
  "projects_list",
  "agents_list",
  "agent_read",
  "history_search",
  "history_read",
];
export const isComposeVerb = (name: string): name is ComposeVerbName =>
  (COMPOSE_VERBS as readonly string[]).includes(name);

/** Run a compose verb on input its own schema has already parsed (the one place the union is widened). */
export function runVerb(
  verbs: ComposeVerbs,
  name: ComposeVerbName,
  caller: VerbCaller,
  input: unknown,
) {
  return (verbs[name] as (caller: VerbCaller, input: unknown) => Promise<unknown>)(caller, input);
}

/** A refusal the model reads as the tool's own answer (never a protocol error). */
const outside = (what: string) =>
  new RpcCallError("FORBIDDEN_SCOPE", `${what} is outside your Agent Profiles`, false);

export function createComposeVerbs(deps: VerbDeps): ComposeVerbs {
  /** Whether a profile is one of the caller's; a session in none is in no caller's. */
  const inScope = (profiles: readonly string[], profile: string | undefined): profile is string =>
    profile !== undefined && profiles.includes(profile);
  const placed = (row: AgentSessionSummary) => profileSetOfRun(row, deps.personaSets());
  const scopedSets = async (caller: VerbCaller) =>
    (await deps.profileSets()).filter((set) => inScope(caller.profiles, set.id));

  /** The runtimes History reads under the caller's profiles: one per signed-in persona that has one. */
  const runtimes = async (caller: VerbCaller, agent: string | undefined) =>
    (await scopedSets(caller)).flatMap((set) =>
      set.personas
        .filter((p) => p.runtimeId !== undefined && (agent === undefined || p.provider === agent))
        .map((p) => ({ runtimeId: p.runtimeId as string, profile: set.id, provider: p.provider })),
    );

  const stateOf = (row: AgentSessionSummary): string => {
    if (row.continuation?.exited) return "ended";
    if (row.status === "blocked") {
      const failed = row.monitor?.blockers.some((b) => /fail|error|crash/i.test(b.kind));
      return failed ? "failed" : "asking";
    }
    return row.status;
  };

  const session = (row: AgentSessionSummary, profile: AgentProfileSetId): ComposeSession => {
    const blocker = row.monitor?.blockers[0];
    const facts = deps.runFacts(row.runtimeRunId);
    // Spark QA F19 (2026-11-25) — the title a launch gave, else the one the session gave itself (the board's own
    // order): an agent a spark started is launched with none, and was listed untitled while its row had a name
    const own = row.monitor?.session?.title;
    const title = row.title || (typeof own === "string" ? own : undefined);
    return {
      id: row.runtimeRunId,
      agent: row.kind,
      ...(title ? { title } : {}),
      state: stateOf(row),
      ...(stateOf(row) === "asking" && blocker ? { asking: blocker.kind } : {}),
      folder: row.monitor?.environment?.cwd ?? row.workspace?.root ?? "",
      profile,
      ...(row.monitor?.model?.id ? { model: row.monitor.model.id } : {}),
      ...(facts?.effort ? { effort: facts.effort } : {}),
      ...(facts?.usd !== undefined ? { usd: facts.usd } : {}),
      startedAt: row.createdAt,
      ...(row.origin ? { origin: row.origin } : {}),
      ...(row.spark ? { spark: row.spark } : {}),
    };
  };

  /** A run the caller may read: on this desktop, under its profiles. */
  const scopedRun = (caller: VerbCaller, id: string): AgentSessionSummary => {
    const row = deps.runs().find((r) => r.runtimeRunId === id && r.tier !== "remote");
    if (!row)
      throw new RpcCallError("NOT_FOUND", `no session ${id}; agents_list names them`, false);
    const personaSets = deps.personaSets();
    const profile = profileSetOfRun(row, personaSets);
    if (profile === undefined && personaSets === null)
      throw new RpcCallError(
        "UNAVAILABLE",
        `VibeField hasn't read the Agent Profiles yet, so session ${id} is not placed; try again in a moment`,
        true,
      );
    if (!inScope(caller.profiles, profile)) throw outside(`session ${id}`);
    return row;
  };

  /** A page of a conversation as turns: what was asked and what was answered, oldest first, each bounded. */
  const turnsOf = (page: IndexTimelineResult, keep: number): ComposeReadOutput => {
    const turns: ComposeTurn[] = page.entries
      .filter((e) => speakerOf(e) !== undefined)
      .sort((a, b) => a.ordinal - b.ordinal)
      .slice(-keep)
      .map((e) => {
        const text = e.text ?? "";
        const cut = text.length > TURN_TEXT_MAX || e.textClipped === true;
        return {
          who: speakerOf(e) ?? e.kind,
          text: text.slice(0, TURN_TEXT_MAX),
          ...(e.at !== undefined ? { at: e.at } : {}),
          ...(cut ? { cut: true } : {}),
        };
      });
    return {
      session: page.sessionId,
      turns,
      ...(page.nextCursor ? { before: page.nextCursor } : {}),
    };
  };

  // tool rows, thoughts and notices sit between the turns: ask for several rows per turn kept
  const pageOf = (sessionId: string, before: string | undefined, keep: number) =>
    deps.timeline(sessionId, before, Math.min(keep * 8, 200));

  return {
    async agents_available(caller) {
      const sets = await scopedSets(caller);
      const offers = sets.flatMap((set) =>
        [
          ...new Set(
            set.personas.filter((p) => p.identity?.loggedIn === true).map((p) => p.provider),
          ),
        ].map((provider) => ({ set, provider })),
      );
      const agents = await Promise.all(
        offers.map(async ({ set, provider }) => {
          const label = deps.agentLabel(provider) ?? provider;
          const asked = deps.models(provider, set.id).then(
            (r) => r,
            () => undefined,
          );
          const answer = await Promise.race([
            asked,
            new Promise<undefined>((r) => setTimeout(() => r(undefined), MODELS_WAIT_MS).unref?.()),
          ]);
          const models: ComposeModel[] = (answer?.catalog?.models ?? []).map((m) => {
            const effort = m.controls.find((c) => c.role === "effort");
            return {
              id: m.id,
              label: m.label,
              ...(effort ? { efforts: effort.values.map((v) => v.id) } : {}),
            };
          });
          return {
            agent: provider,
            label,
            profile: set.id,
            profileName: set.label,
            models,
            ...(models.length === 0
              ? { modelsNote: `${label} could not list its models just now.` }
              : {}),
          };
        }),
      );
      return { agents };
    },

    async projects_list() {
      return { projects: [...deps.projects()] };
    },

    async agents_list(caller, input) {
      const sessions = deps
        .runs()
        .filter((r) => r.tier !== "remote")
        .filter((r) => input.ended === true || !r.continuation?.exited)
        .flatMap((r) => {
          const profile = placed(r);
          return inScope(caller.profiles, profile) ? [session(r, profile)] : [];
        });
      return { sessions };
    },

    async agent_read(caller, input) {
      const row = scopedRun(caller, input.session);
      const indexId = await deps.indexSessionFor(row.sessionId);
      // Spark QA F8 (2026-11-25) — no turns is said with its reason: History is the one copy of a session's words
      if (!indexId)
        return {
          session: input.session,
          turns: [],
          note: unreadNote(
            await deps.indexPhase(),
            deps.markOf?.(row.kind, row.sessionId) ?? "unmarked",
          ),
        };
      const keep = input.turns ?? TURNS_DEFAULT;
      const page = await pageOf(indexId, input.before, keep);
      return {
        ...turnsOf(page, keep),
        session: input.session,
        ...(input.before === undefined && historyIsBehind(row, page) ? { note: BEHIND_NOTE } : {}),
      };
    },

    async history_search(caller, input) {
      const under = await runtimes(caller, input.agent);
      const limit = input.limit ?? SEARCH_DEFAULT;
      const afterMs = input.since !== undefined ? Date.parse(input.since) : undefined;
      if (afterMs !== undefined && Number.isNaN(afterMs))
        throw new RpcCallError("PRECONDITION_FAILED", "since is an ISO date or time", false);
      // rosetta filters by one runtime per request: one search per runtime under the profiles, merged by time
      // (scores are per index and never merged, DS-6's rule).
      const answers = await Promise.all(
        under.map(async (rt) => ({
          rt,
          result: await deps.search(input.query, rt.runtimeId, limit, afterMs),
        })),
      );
      const hits: ComposeHistoryHit[] = answers
        .flatMap(({ rt, result }) =>
          result.hits.map((h) => ({
            session: h.rootSessionId ?? h.sessionId,
            ...(h.title ? { title: h.title } : {}),
            agent: h.provider ?? rt.provider,
            profile: rt.profile,
            ...(h.cwd ? { folder: h.cwd } : {}),
            ...(h.at !== undefined ? { at: h.at } : {}),
            snippet: h.snippet,
          })),
        )
        .sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
        .slice(0, limit);
      const unanswered = answers.filter((a) => !a.result.answered).length;
      return {
        answered: under.length === 0 || unanswered < answers.length,
        hits,
        ...(under.length === 0
          ? { note: "No History is filed under your profiles yet." }
          : unanswered > 0
            ? {
                note: `History could not answer for ${unanswered} of ${answers.length} sign-ins just now.`,
              }
            : {}),
      };
    },

    async history_read(caller, input) {
      // a History session has no filed set: its persona places it, over the profiles read now
      const { profileId } = await deps.indexSessionProfile(input.session);
      const profile = profileSetOfRun({ profileId }, personaSetsOf(await deps.profileSets()));
      if (!inScope(caller.profiles, profile)) throw outside(`session ${input.session}`);
      const keep = input.turns ?? TURNS_DEFAULT;
      return turnsOf(await pageOf(input.session, input.before, keep), keep);
    },
  };
}
