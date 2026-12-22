import {
  type AgentModelsResult,
  type AgentProfileSet,
  type AgentSessionSummary,
  type IndexSearchResult,
  type IndexTimelineResult,
  personaSetsOf,
  type SparkRecord,
} from "@vibefield/contracts";
import { describe, expect, it } from "vitest";
import { createComposeVerbs, type VerbDeps } from "../src/tool-plane/rooms/compose/verbs";

// CP-1b — the six read verbs, held to a spark's Agent Profiles (TL-D5, NS-D5). The v2 page's CP-1 witness, at the
// verbs' level: a session from another profile never shows, and nothing outside the profiles can be read or searched.
// TU-1 (Q3) places every session, live or in History, by the one rule (`profileSetOfRun`).

const SPARK: SparkRecord = {
  format: 1,
  id: "sp-7k2m9q4x",
  name: "Vela",
  face: { seed: 7 },
  agent: "claude",
  profiles: ["work", "native"],
  thinksUnder: "work",
  folder: "/f/sparks/vela",
  createdAt: "2026-10-29T11:00:00.000Z",
  updatedAt: "2026-10-29T11:00:00.000Z",
};

const persona = (
  provider: string,
  profileId: string,
  runtimeId: string | undefined,
  loggedIn = true,
) => ({
  profileId,
  provider,
  label: provider,
  kind: "managed" as const,
  createdAt: "2026-10-01T00:00:00.000Z",
  identity: { loggedIn, verifiedAt: "2026-10-01T00:00:00.000Z" },
  ...(runtimeId ? { runtimeId } : {}),
});
const set = (
  id: string,
  label: string,
  personas: ReturnType<typeof persona>[],
): AgentProfileSet => ({
  id,
  kind: id === "native" ? "native" : "managed",
  label,
  default: id === "native",
  createdAt: "2026-10-01T00:00:00.000Z",
  personas,
});
const SETS = [
  set("native", "This Mac", [persona("claude", "claude:native-default", "rt-native-claude")]),
  set("work", "Work", [
    persona("claude", "claude:work", "rt-work-claude"),
    persona("grok", "grok:work", "rt-work-grok"),
    persona("codex", "codex:work", undefined, false),
  ]),
  set("home", "Home", [persona("claude", "claude:home", "rt-home-claude")]),
];

const row = (
  id: string,
  profileSet: string | undefined,
  extra: Partial<AgentSessionSummary> = {},
) =>
  ({
    sessionId: `native-${id}`,
    kind: "claude",
    label: "Claude Code",
    device: "dev-1",
    tier: "managed",
    runtimeRunId: id,
    runtimeEpoch: 1,
    ...(profileSet ? { profileSet } : {}),
    status: "working",
    observationLevel: "native-hooks",
    createdAt: "2026-10-29T10:00:00.000Z",
    stateChangedAt: "2026-10-29T10:00:00.000Z",
    workspace: { mode: "direct", root: `/code/${id}` },
    ...extra,
  }) as AgentSessionSummary;

const RUNS = [
  // SP-1e2 — a spark's agent, in the crew it joined
  row("run-work", "work", { origin: { by: "spark", spark: "sp-7k2m9q4x", crew: "cr-3n8w5t1v" } }),
  row("run-native", undefined, {
    status: "blocked",
    monitor: { blockers: [{ id: "b", kind: "permission", since: "x" }] } as never,
  }),
  row("run-home", "home"),
  row("run-remote", "work", { tier: "remote" }),
  row("run-ended", "work", { continuation: { persisted: true, resumable: true, exited: true } }),
];

function deps(over: Partial<VerbDeps> = {}) {
  const searched: string[] = [];
  const d: VerbDeps = {
    profileSets: async () => SETS,
    personaSets: () => personaSetsOf(SETS),
    agentLabel: (p) => ({ claude: "Claude Code", grok: "Grok", codex: "Codex" })[p],
    models: async (provider) => {
      if (provider === "grok") throw new Error("grok could not list");
      return {
        provider,
        refreshing: false,
        catalog: {
          provider,
          cwd: "/",
          observedAt: "x",
          source: { kind: "native", freshness: "fresh" },
          completeness: "complete",
          customModels: false,
          models: [
            {
              id: "claude-opus-5-5",
              label: "Opus 5.5",
              controls: [
                {
                  id: "effort",
                  label: "Effort",
                  role: "effort",
                  values: [{ id: "high", label: "High" }],
                },
              ],
            },
          ],
        },
      } as AgentModelsResult;
    },
    runs: () => RUNS,
    runFacts: (id) => (id === "run-work" ? { usd: 0.31, effort: "high" } : undefined),
    projects: () => [{ key: "pk-1", name: "vibe-field", folders: ["/code/vibe-field"] }],
    indexSessionFor: async (nativeId) => `ix-${nativeId}`,
    indexPhase: async () => "live",
    indexSessionProfile: async (sessionId) => ({
      profileId: sessionId.includes("home") ? "claude:home" : "claude:work",
    }),
    timeline: async (sessionId): Promise<IndexTimelineResult> => ({
      sessionId,
      nextCursor: "older-1",
      clipped: false,
      watermark: "w",
      entries: [
        {
          timelineId: "t3",
          sessionId,
          ordinal: 3,
          kind: "agent",
          text: "y".repeat(5000),
          group: { id: "g", kind: "turn" },
        },
        {
          timelineId: "t1",
          sessionId,
          ordinal: 1,
          kind: "user",
          text: "Research ACP.",
          at: 10,
          group: { id: "g", kind: "turn" },
        },
        {
          timelineId: "t2",
          sessionId,
          ordinal: 2,
          kind: "tool_use",
          text: "ls",
          group: { id: "g", kind: "turn" },
        },
      ],
    }),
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
            snippet: `[acp] from ${runtimeId}`,
            at: runtimeId === "rt-work-claude" ? 300 : 200,
            provider: "claude",
          },
        ],
      } as IndexSearchResult;
    },
    ...over,
  };
  return { verbs: createComposeVerbs(d), searched };
}

describe("the read verbs, held to a spark's profiles (CP-1b; TL-D5)", () => {
  it("agents_list: never a session from another profile, never another desktop's, ended ones only when asked", async () => {
    const { verbs } = deps();
    const live = await verbs.agents_list(SPARK, {});
    expect(live.sessions.map((s) => s.id)).toEqual(["run-work", "run-native"]);
    expect(live.sessions[0]).toMatchObject({
      state: "working",
      profile: "work",
      usd: 0.31,
      effort: "high",
      // SP-1e2 — the crew rides the origin a spark reads (a pin: agents_list carries the origin whole)
      origin: { by: "spark", crew: "cr-3n8w5t1v" },
    });
    expect(live.sessions[1]).toMatchObject({
      state: "asking",
      asking: "permission",
      profile: "native",
    });
    const all = await verbs.agents_list(SPARK, { ended: true });
    expect(all.sessions.map((s) => s.id)).toEqual(["run-work", "run-native", "run-ended"]);
    expect(all.sessions[2]?.state).toBe("ended");
  });

  it("agent_read: the latest turns, oldest first, each bounded; refuses a session outside the profiles", async () => {
    const { verbs } = deps();
    const read = await verbs.agent_read(SPARK, { session: "run-work" });
    expect(read.session).toBe("run-work");
    expect(read.turns.map((t) => t.who)).toEqual(["user", "agent"]);
    expect(read.turns[1]).toMatchObject({ cut: true });
    expect(read.turns[1]?.text).toHaveLength(4000);
    expect(read.before).toBe("older-1");
    await expect(verbs.agent_read(SPARK, { session: "run-home" })).rejects.toMatchObject({
      kind: "FORBIDDEN_SCOPE",
    });
    await expect(verbs.agent_read(SPARK, { session: "run-nope" })).rejects.toMatchObject({
      kind: "NOT_FOUND",
    });
  });

  // Spark QA F19 (2026-11-25) — found in real use: an agent a spark started is launched with no title, names itself
  // on its first turn, and was still listed untitled
  it("agents_list: a session is named by its launch's title, else by the title it gave itself", async () => {
    const runs = [
      row("run-own", "work", {
        monitor: { blockers: [], session: { title: "Automerge notes" } } as never,
      }),
      row("run-both", "work", {
        title: "my own helper",
        monitor: { blockers: [], session: { title: "READY" } } as never,
      }),
      row("run-none", "work"),
    ];
    const { verbs } = deps({ runs: () => runs });
    const listed = (await verbs.agents_list(SPARK, {})).sessions;
    expect(listed.map((s) => s.title)).toEqual(["Automerge notes", "my own helper", undefined]);
  });

  // Spark QA F8 (2026-11-25) — found in real use with History not brought in: every agent_read answered an empty
  // list and nothing else, and the spark read it as "my words never arrived" and sent them again
  // HR-V4 (vh-6, 2026-11-28) — changed in the open: the note says why by the marks too. `awaiting_consent` now means
  // that what ran outside VibeField is not brought in (a session that ran here is always taken in), so an unmarked
  // session's note says it began outside what VibeField saw; one that ran here is only not read yet; a cleared one is
  // said so. "History is not on for this Mac" stays for a Mac with no History at all (`unconfigured`).
  it("agent_read: a session History holds no words of answers no turns WITH its reason, by History's phase and the marks", async () => {
    const none = { indexSessionFor: async () => undefined };
    const off = await deps({
      ...none,
      indexPhase: async () => "awaiting_consent",
    }).verbs.agent_read(SPARK, { session: "run-work" });
    expect(off).toEqual({
      session: "run-work",
      turns: [],
      note: "This session is not in History: it began outside what VibeField saw, and this agent's sessions from outside VibeField are not brought in. Bringing them in is the person's to do, in History.",
    });
    const asked: string[] = [];
    const ranHere = await deps({
      ...none,
      indexPhase: async () => "awaiting_consent",
      markOf: (agent, nativeSessionId) => {
        asked.push(`${agent}/${nativeSessionId}`);
        return "ran-here";
      },
    }).verbs.agent_read(SPARK, { session: "run-work" });
    expect(ranHere.note).toBe("History has not read this session yet. Read it again in a moment.");
    // the marks are asked by the run's own agent and native id
    expect(asked).toEqual(["claude/native-run-work"]);
    const cleared = await deps({
      ...none,
      markOf: () => "cleared",
    }).verbs.agent_read(SPARK, { session: "run-work" });
    expect(cleared.note).toBe(
      "This session was cleared from History on this Mac, so VibeField no longer has a copy of its words.",
    );
    const noHistory = await deps({
      ...none,
      indexPhase: async () => "unconfigured",
      markOf: () => "ran-here",
    }).verbs.agent_read(SPARK, { session: "run-work" });
    expect(noHistory.note).toBe(
      "History is not on for this Mac, so VibeField has no copy of this session's words.",
    );
    const late = await deps({
      ...none,
      indexPhase: async () => "live",
      markOf: () => "ran-here",
    }).verbs.agent_read(SPARK, { session: "run-work" });
    expect(late.note).toBe("History has not read this session yet. Read it again in a moment.");
    expect(late.turns).toEqual([]);
    const down = await deps({ ...none, indexPhase: async () => "failed" }).verbs.agent_read(SPARK, {
      session: "run-work",
    });
    expect(down.note).toBe(
      "History is not running just now, so this session's words cannot be read.",
    );
    // a session it does hold says no note
    expect((await deps().verbs.agent_read(SPARK, { session: "run-work" })).note).toBeUndefined();
    // and the scope is read first: a session outside the profiles is refused, never noted
    await expect(
      deps({ ...none }).verbs.agent_read(SPARK, { session: "run-home" }),
    ).rejects.toMatchObject({ kind: "FORBIDDEN_SCOPE" });
  });

  // CP-5c (2026-12-22) — an agent that holds its session's file open while it runs (Codex) is read by History at
  // History's own look, up to half a minute after its turn. A spark told "finished" read no turns, or the answer before,
  // and nothing said so.
  describe("agent_read, while History is behind the session", () => {
    const ENDED = Date.parse("2026-12-22T06:00:00.000Z");
    const SAID = "The second river has 7 herons.";
    const BEHIND =
      "History has not read this session's newest answer yet; that can take half a minute. Read it again then.";
    const asked = { kind: "user" as const, text: "Count the herons.", at: ENDED - 60_000 };
    const before = { kind: "agent" as const, text: "42 rivers.", at: ENDED - 40_000 };
    const noteOf = async (
      entries: readonly { kind: "user" | "agent" | "tool_use"; text: string; at: number }[],
      over: { said?: object | undefined; turnedAt?: string | null; page?: string } = {},
    ) => {
      const said =
        "said" in over ? over.said : { text: SAID, at: new Date(ENDED).toISOString(), final: true };
      const run = row("run-work", "work", {
        status: "idle",
        turnedAt: "turnedAt" in over ? over.turnedAt : "2026-12-22T05:59:00.000Z",
        monitor: { blockers: [], ...(said ? { lastAssistantMessage: said } : {}) } as never,
      });
      const { verbs } = deps({
        runs: () => [run],
        timeline: async (sessionId) => ({
          sessionId,
          nextCursor: null,
          clipped: false,
          watermark: "w",
          entries: entries.map((entry, at) => ({
            ...entry,
            timelineId: `t${at}`,
            sessionId,
            ordinal: at + 1,
            group: { id: "g", kind: "turn" },
          })),
        }),
      });
      const read = await verbs.agent_read(SPARK, {
        session: "run-work",
        ...(over.page === undefined ? {} : { before: over.page }),
      });
      expect(read.turns.map((turn) => turn.text)).toEqual(
        entries.filter(({ kind }) => kind !== "tool_use").map(({ text }) => text.slice(0, 4000)),
      );
      return read.note;
    };

    it("says so beside the turns it has, and in place of none", async () => {
      expect(await noteOf([])).toBe(BEHIND);
      expect(await noteOf([asked, before])).toBe(BEHIND);
      // a turn has run and the row holds no words of it: still never an empty list alone
      expect(await noteOf([], { said: undefined })).toBe(BEHIND);
    });

    it("says nothing once History holds the answer, by its words or by its time", async () => {
      const read = { kind: "agent" as const, text: SAID, at: ENDED - 200 };
      expect(await noteOf([asked, before, read])).toBeUndefined();
      // the row's words are cut at the monitor's bound, and a long answer's time is when it began
      const long = `${"7 herons ".repeat(100)}end`;
      const cut = {
        text: `${long.slice(0, 400)}…`,
        at: new Date(ENDED).toISOString(),
        final: true,
      };
      expect(
        await noteOf([{ kind: "agent", text: long, at: ENDED - 30_000 }], { said: cut }),
      ).toBeUndefined();
      // History may write an answer otherwise than its agent says it; what stands at its time or after it is read
      expect(await noteOf([{ kind: "agent", text: "7 herons.", at: ENDED - 900 }])).toBeUndefined();
      expect(
        await noteOf([before, { kind: "tool_use", text: "ls", at: ENDED + 5_000 }]),
      ).toBeUndefined();
    });

    it("says nothing of older turns asked for, of an answer still being written, or of a session that never worked", async () => {
      expect(await noteOf([asked, before], { page: "older-1" })).toBeUndefined();
      const growing = { text: "The sec", at: new Date(ENDED).toISOString(), final: false };
      expect(await noteOf([asked, before], { said: growing })).toBeUndefined();
      expect(await noteOf([asked, before], { said: undefined })).toBeUndefined();
      expect(await noteOf([], { said: undefined, turnedAt: null })).toBeUndefined();
    });
  });

  it("history_search: one search per runtime under the profiles, merged by time, nothing from another profile", async () => {
    const { verbs, searched } = deps();
    const out = await verbs.history_search(SPARK, { query: "acp" });
    expect(searched.sort()).toEqual(["rt-native-claude", "rt-work-claude", "rt-work-grok"]);
    expect(out.answered).toBe(true);
    expect(out.hits[0]).toMatchObject({ session: "s-rt-work-claude", profile: "work" });
    expect(out.hits.some((h) => h.session.includes("home"))).toBe(false);
    const grok = deps();
    await grok.verbs.history_search(SPARK, { query: "acp", agent: "grok" });
    expect(grok.searched).toEqual(["rt-work-grok"]);
  });

  // HR-V4 (vh-6, 2026-11-28; S16 item 11, ruling Q28) — the rule's other side. A spark filed under This Mac reads what
  // History holds of This Mac; one that is NOT filed under This Mac gets no hit from This Mac's runtime and no read
  // of a session filed there, whatever History holds of it.
  it("a spark not filed under This Mac gets no hit and no read from it (Q28's other side)", async () => {
    const WORK_ONLY: SparkRecord = { ...SPARK, id: "sp-2w9r4k7m", profiles: ["work"] };
    const searched = deps();
    await searched.verbs.history_search(WORK_ONLY, { query: "acp" });
    expect(searched.searched).not.toContain("rt-native-claude");
    expect(searched.searched.sort()).toEqual(["rt-work-claude", "rt-work-grok"]);
    // a History session with no persona is This Mac's: refused to a spark filed elsewhere
    const { verbs } = deps({ indexSessionProfile: async () => ({}) });
    await expect(verbs.history_read(WORK_ONLY, { session: "ix-native-1" })).rejects.toMatchObject({
      kind: "FORBIDDEN_SCOPE",
    });
    await expect(verbs.agent_read(WORK_ONLY, { session: "run-native" })).rejects.toMatchObject({
      kind: "FORBIDDEN_SCOPE",
    });
    // and the same session, read by a spark filed under This Mac, is read
    expect((await verbs.history_read(SPARK, { session: "ix-native-1" })).turns).toHaveLength(2);
  });

  it("history_read: a session filed under another profile is refused", async () => {
    const { verbs } = deps();
    await expect(verbs.history_read(SPARK, { session: "ix-home-1" })).rejects.toMatchObject({
      kind: "FORBIDDEN_SCOPE",
    });
    expect((await verbs.history_read(SPARK, { session: "ix-work-1" })).turns).toHaveLength(2);
  });

  it("agents_available: the agents signed in under its profiles, with their models and efforts", async () => {
    const { verbs } = deps();
    const out = await verbs.agents_available(SPARK, {});
    expect(out.agents.map((a) => `${a.profile}:${a.agent}`)).toEqual([
      "native:claude",
      "work:claude",
      "work:grok",
    ]);
    expect(out.agents[0]?.models[0]).toEqual({
      id: "claude-opus-5-5",
      label: "Opus 5.5",
      efforts: ["high"],
    });
    expect(out.agents[2]).toMatchObject({
      models: [],
      modelsNote: "Grok could not list its models just now.",
    });
  });

  it("projects_list: the projects and their folders here", async () => {
    const { verbs } = deps();
    expect(await verbs.projects_list(SPARK, {})).toEqual({
      projects: [{ key: "pk-1", name: "vibe-field", folders: ["/code/vibe-field"] }],
    });
  });
});

describe("the read verbs place a session by the one rule (TU-1, Q3)", () => {
  const MINE: SparkRecord = { ...SPARK, profiles: ["native"], thinksUnder: "native" };
  const WORK: SparkRecord = { ...SPARK, profiles: ["work"], thinksUnder: "work" };
  // filed under none: its persona listed by Work; a persona no profile lists
  const PERSONA_RUNS = [
    ...RUNS,
    row("run-persona", undefined, { profileId: "claude:work" }),
    row("run-orphan", undefined, { profileId: "claude:gone" }),
  ];
  const listed = async (verbs: ReturnType<typeof deps>["verbs"], spark: SparkRecord) =>
    (await verbs.agents_list(spark, {})).sessions.map((s) => `${s.id}:${s.profile}`);

  it("lists a session filed under none under the profile listing its persona, and a persona no profile lists under none", async () => {
    const { verbs } = deps({ runs: () => PERSONA_RUNS });
    expect(await listed(verbs, MINE)).toEqual(["run-native:native"]);
    expect(await listed(verbs, WORK)).toEqual(["run-work:work", "run-persona:work"]);
    await expect(verbs.agent_read(MINE, { session: "run-orphan" })).rejects.toMatchObject({
      kind: "FORBIDDEN_SCOPE",
    });
    await expect(verbs.agent_read(MINE, { session: "run-persona" })).rejects.toMatchObject({
      kind: "FORBIDDEN_SCOPE",
    });
    expect((await verbs.agent_read(WORK, { session: "run-persona" })).session).toBe("run-persona");
  });

  it("fails closed until the profiles are read (§12 Q1 (a′)): a persona's session filed under none is listed nowhere, and read is refused retryably", async () => {
    const { verbs } = deps({ runs: () => PERSONA_RUNS, personaSets: () => null });
    expect(await listed(verbs, MINE)).toEqual(["run-native:native"]);
    expect(await listed(verbs, WORK)).toEqual(["run-work:work"]);
    for (const caller of [MINE, WORK])
      await expect(verbs.agent_read(caller, { session: "run-persona" })).rejects.toMatchObject({
        kind: "UNAVAILABLE",
        retryable: true,
      });
  });

  it("history_read places a History session by its persona, as before: no persona is This Mac's, a persona no profile lists is in none", async () => {
    const { verbs } = deps({
      indexSessionProfile: async (sessionId) =>
        sessionId === "ix-mine" ? {} : { profileId: "claude:gone" },
    });
    expect((await verbs.history_read(MINE, { session: "ix-mine" })).turns).toHaveLength(2);
    await expect(verbs.history_read(SPARK, { session: "ix-gone" })).rejects.toMatchObject({
      kind: "FORBIDDEN_SCOPE",
    });
  });
});

// HR-V2 (2026-11-26, S6) — a failed turn's end says why, as the error reply did before: rosetta's adapter projects a
// failed Claude turn as a `turn_ended` notice with its reason and no reply row, and fieldd's projection makes that
// reason the row's text. A stopped or finished end has no text and is no turn.
describe("a turn's end reaches a spark's reads (HR-V2)", () => {
  const pageWith =
    (end: { text?: string }) =>
    async (sessionId: string): Promise<IndexTimelineResult> => ({
      sessionId,
      nextCursor: null,
      clipped: false,
      watermark: "w",
      entries: [
        {
          timelineId: "t1",
          sessionId,
          ordinal: 1,
          kind: "user",
          text: "Summarize the notes.",
          at: 10,
          group: { id: "g1", kind: "human_turn" },
        },
        {
          timelineId: "t2",
          sessionId,
          ordinal: 2,
          kind: "agent",
          text: "Here are the notes.",
          at: 20,
          group: { id: "g1", kind: "human_turn" },
        },
        {
          timelineId: "t3",
          sessionId,
          ordinal: 3,
          kind: "notice",
          notice: "turn_ended",
          ...end,
          at: 30,
          group: { id: "g2", kind: "system_cycle" },
        },
        // a notice of another type, with text, is still no turn (HR-V2, mend of 2026-11-27): the filter keeps an end
        // alone, never every notice
        {
          timelineId: "t4",
          sessionId,
          ordinal: 4,
          kind: "notice",
          notice: "runtime_error",
          text: "the socket closed",
          at: 40,
          group: { id: "g2", kind: "system_cycle" },
        },
      ],
    });

  it("a failed end with its reason is the agent's third turn; a stopped end, with no text, is none", async () => {
    const failed = deps({ timeline: pageWith({ text: "API Error: 529 Overloaded" }) }).verbs;
    for (const read of [
      await failed.agent_read(SPARK, { session: "run-work" }),
      await failed.history_read(SPARK, { session: "ix-work-1" }),
    ]) {
      expect(read.turns).toHaveLength(3);
      expect(read.turns.at(-1)).toEqual({
        who: "agent",
        text: "API Error: 529 Overloaded",
        at: 30,
      });
    }
    const stopped = deps({ timeline: pageWith({}) }).verbs;
    for (const read of [
      await stopped.agent_read(SPARK, { session: "run-work" }),
      await stopped.history_read(SPARK, { session: "ix-work-1" }),
    ]) {
      expect(read.turns.map((t) => [t.who, t.text])).toEqual([
        ["user", "Summarize the notes."],
        ["agent", "Here are the notes."],
      ]);
    }
  });
});
