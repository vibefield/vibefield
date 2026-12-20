// @vitest-environment node
/**
 * THE EMPTY PANE LAUNCHER'S PORT (QL-1), as an adapter.
 *
 * The launcher is the views package's and is tested there. What is VibeField's
 * is the translation between it and fieldd's doors — `launcherPortOver`,
 * `launcherAgents` and the refusal sentences in `src/godview/launcher-doors.ts`
 * — and that is all this file holds. The door's answers are the CONTRACT's own
 * fixtures (`index-recent.valid.json`, `agent-providers.valid.json`,
 * `agent-spawn.valid.json`), so a shape that moves there fails here.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  type AgentPersona,
  type AgentProviderSummary,
  AgentProvidersResult,
  IndexRecentResult,
} from "@vibefield/contracts";
import { describe, expect, it, vi } from "vitest";
import {
  AGENT_SESSION_MISSING,
  FOLDER_MISSING,
  historyStatusFromRefusal,
  type LauncherPortDeps,
  launcherAgents,
  launcherPortOver,
  launcherSession,
  launchPreview,
  missingSaidBy,
  NO_SIGN_IN,
  refusalReason,
  UNTITLED_SESSION,
} from "../src/godview/launcher-doors";

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "contracts", "fixtures");

function fixture(name: string): unknown {
  return JSON.parse(readFileSync(join(FIXTURES, name), "utf8"));
}

const RECENT = fixture("index-recent.valid.json");
const SPAWNED = fixture("agent-spawn.valid.json");
const PROVIDERS = AgentProvidersResult.parse(fixture("agent-providers.valid.json")).providers;

/** The fixture's providers plus the one its rows name that the fixture lacks. */
const WITH_CODEX: readonly AgentProviderSummary[] = [
  ...PROVIDERS,
  {
    id: "codex",
    label: "Codex",
    available: true,
    resumable: true,
    personas: [],
    status: "supported",
    offers: { spawn: true, resume: true, personas: true },
  },
];

/** An RpcCallError as the renderer sees it: a rejected object with kind and details. */
function refusal(kind: string, message: string, details: Record<string, unknown> = {}): Error {
  return Object.assign(new Error(message), { kind, details });
}

function deps(
  answers: Record<string, unknown | ((params: Record<string, unknown>) => unknown)>,
  providers: readonly AgentProviderSummary[] = WITH_CODEX,
): { deps: LauncherPortDeps; request: ReturnType<typeof vi.fn>; place: ReturnType<typeof vi.fn> } {
  const request = vi.fn(async (method: string, params: Record<string, unknown>) => {
    if (!(method in answers)) throw new Error(`unexpected door ${method}`);
    const answer = answers[method];
    return typeof answer === "function" ? await answer(params) : answer;
  });
  const place = vi.fn(async () => ({ accepted: true as const }));
  return { deps: { client: { request }, providers: () => providers, place }, request, place };
}

const READY_STATUS = fixture("index-status.valid.json") as { search: Record<string, unknown> };

describe("index.recent → the launcher's sessions", () => {
  const rows = IndexRecentResult.parse(RECENT).rows;

  it("maps a row: its key, agent, title, folder, here and last activity", () => {
    const [first] = rows;
    if (first === undefined) throw new Error("fixture has rows");
    expect(launcherSession(first, WITH_CODEX)).toEqual({
      key: "s_7c1e2f9a",
      providerId: "claude",
      nativeSessionId: "3b9d4c2e-6f18-4a7b-9c3d-2e1f0a8b7c6d",
      title: "Port the swarm to WebGPU",
      cwd: "/Users/kim/Projects/vibe-field",
      here: true,
      lastAt: 1789232460000,
      resumable: true,
    });
  });

  it("titles a row by its title, then its summary, then the design's words", () => {
    const [first] = rows;
    if (first === undefined) throw new Error("fixture has rows");
    const { title: _title, ...untitled } = first;
    expect(launcherSession(untitled, WITH_CODEX).title).toBe(
      "Moved the swarm's physics behind a driver port.",
    );
    const { summary: _summary, ...bare } = untitled;
    expect(launcherSession({ ...bare, title: "   " }, WITH_CODEX).title).toBe(UNTITLED_SESSION);
  });

  it("dates a row by its conversation's last activity, else by its update stamp", () => {
    const [first] = rows;
    if (first === undefined) throw new Error("fixture has rows");
    expect(launcherSession({ ...first, activity: null, updatedAt: 42 }, WITH_CODEX).lastAt).toBe(
      42,
    );
    const { updatedAt: _updated, ...stampless } = first;
    expect(launcherSession({ ...stampless, activity: null }, WITH_CODEX).lastAt).toBeUndefined();
  });

  it("withholds ↵ with a reason: no agent, an agent not offered here, one that can't resume, one not installed", () => {
    const [first, , orphan] = rows;
    if (first === undefined || orphan === undefined) throw new Error("fixture has rows");
    expect(launcherSession(orphan, WITH_CODEX)).toMatchObject({
      resumable: false,
      unresumable: "can’t resume",
    });
    expect(launcherSession(first, [])).toMatchObject({
      resumable: false,
      unresumable: "not offered here",
    });
    const claude = WITH_CODEX.filter((row) => row.id === "claude");
    expect(
      launcherSession(
        first,
        claude.map((row) => ({ ...row, resumable: false })),
      ),
    ).toMatchObject({ resumable: false, unresumable: "can’t resume" });
    expect(
      launcherSession(
        first,
        claude.map((row) => ({ ...row, available: false })),
      ),
    ).toMatchObject({ resumable: false, unresumable: "not installed" });
    expect(
      launcherSession(
        first,
        claude.map((row) => ({ ...row, status: "declined" })),
      ),
    ).toMatchObject({ resumable: false, unresumable: "not offered here" });
  });

  it("withholds ↵ where fieldd says the folder is missing — and only where it says so", () => {
    const [first] = rows;
    if (first === undefined) throw new Error("fixture has rows");
    // the fixture's first row: its folder is here
    expect(first.cwdExists).toBe(true);
    expect(launcherSession(first, WITH_CODEX)).toMatchObject({ resumable: true });
    expect(launcherSession({ ...first, cwdExists: false }, WITH_CODEX)).toMatchObject({
      resumable: false,
      unresumable: FOLDER_MISSING,
    });
    // an older daemon says nothing, and nothing is withheld for it
    const { cwdExists: _said, ...unsaid } = first;
    expect(launcherSession(unsaid, WITH_CODEX)).toMatchObject({ resumable: true });
    // a missing folder outranks a missing install: installing would not bring it back
    const claude = WITH_CODEX.filter((row) => row.id === "claude");
    expect(
      launcherSession(
        { ...first, cwdExists: false },
        claude.map((row) => ({ ...row, available: false })),
      ),
    ).toMatchObject({ unresumable: FOLDER_MISSING });
  });

  it("withholds ↵ where fieldd says the agent no longer holds the session — only its plain no, after the folder and before the install", () => {
    const [first] = rows;
    if (first === undefined) throw new Error("fixture has rows");
    expect(launcherSession({ ...first, agentSessionExists: false }, WITH_CODEX)).toMatchObject({
      resumable: false,
      unresumable: AGENT_SESSION_MISSING,
    });
    expect(AGENT_SESSION_MISSING).toBe("agent session missing");
    // held, and "cannot say" (the column absent): it resumes as it always did
    expect(launcherSession({ ...first, agentSessionExists: true }, WITH_CODEX)).toMatchObject({
      resumable: true,
    });
    expect(launcherSession(first, WITH_CODEX)).toMatchObject({ resumable: true });
    // both missing: one reason, the folder's
    expect(
      launcherSession({ ...first, cwdExists: false, agentSessionExists: false }, WITH_CODEX),
    ).toMatchObject({ unresumable: FOLDER_MISSING });
    // it outranks a missing install: installing would not bring the session back
    const claude = WITH_CODEX.filter((row) => row.id === "claude");
    expect(
      launcherSession(
        { ...first, agentSessionExists: false },
        claude.map((row) => ({ ...row, available: false })),
      ),
    ).toMatchObject({ unresumable: AGENT_SESSION_MISSING });
  });

  it("reads the contract's stale list: its agent session missing, its folder too, and a row the index said nothing of", () => {
    const stale = IndexRecentResult.parse(fixture("index-recent.stale.json")).rows;
    expect(stale.map((row) => launcherSession(row, WITH_CODEX).unresumable)).toEqual([
      undefined,
      AGENT_SESSION_MISSING,
      FOLDER_MISSING,
      undefined,
    ]);
  });
});

describe("the port's list and its status", () => {
  it("asks index.recent with the pane's folder and scope, and reads the index's readiness beside it", async () => {
    const { deps: port, request } = deps({
      "index.recent": RECENT,
      "index.status": {
        ...READY_STATUS,
        search: {
          ...READY_STATUS.search,
          readiness: "catching-up",
          progress: { done: 1204, total: 3880 },
        },
      },
    });
    const answer = await launcherPortOver(port).recent({ cwd: "/repo", scope: "here", limit: 100 });
    expect(request).toHaveBeenCalledWith("index.recent", {
      cwd: "/repo",
      scope: "here",
      limit: 100,
    });
    expect(answer.sessions.map((session) => session.key)).toEqual([
      "s_7c1e2f9a",
      "s_1f9e8d7c",
      "s_0a4b5c6d",
    ]);
    expect(answer.status).toEqual({
      readiness: "catching-up",
      progress: { done: 1204, total: 3880 },
    });
  });

  it("answers ready when the list answered and the status could not be read", async () => {
    const { deps: port } = deps({
      "index.recent": RECENT,
      "index.status": () => {
        throw new Error("no status");
      },
    });
    expect((await launcherPortOver(port).recent({ scope: "all" })).status).toEqual({
      readiness: "ready",
    });
  });

  it("says a refused list in the launcher's readiness words, with the door's sentence", async () => {
    const cases: [unknown, string][] = [
      [
        refusal("UNAVAILABLE", "the agent index is starting", {
          service: "index",
          state: "starting",
        }),
        "building",
      ],
      [refusal("UNAVAILABLE", "restarting", { service: "index", state: "restarting" }), "building"],
      // DEBTS — the schema upgrade: coming, never failed
      [refusal("UNAVAILABLE", "rebuilding", { service: "index", state: "rebuilding" }), "building"],
      [
        refusal("UNAVAILABLE", "the agent index is failed", { service: "index", state: "failed" }),
        "failed",
      ],
      [refusal("UNAVAILABLE", "malformed", { service: "index", state: "malformed" }), "failed"],
      [
        refusal("UNAVAILABLE", "the agent index is stopped", {
          service: "index",
          state: "stopped",
        }),
        "unreachable",
      ],
      [
        refusal("UNAVAILABLE", "unconfigured", { service: "index", state: "unconfigured" }),
        "unreachable",
      ],
      [new Error("socket closed"), "unreachable"],
    ];
    for (const [cause, readiness] of cases) {
      expect(historyStatusFromRefusal(cause).readiness, String(cause)).toBe(readiness);
      const { deps: port } = deps({
        "index.recent": () => {
          throw cause;
        },
        "index.status": READY_STATUS,
      });
      const answer = await launcherPortOver(port).recent({ scope: "here" });
      expect(answer).toEqual({
        status: { readiness, detail: (cause as Error).message },
        sessions: [],
      });
    }
  });

  it("says an unreadable list as a failed index, never as no sessions", async () => {
    const { deps: port } = deps({ "index.recent": { rows: "nope" }, "index.status": READY_STATUS });
    expect((await launcherPortOver(port).recent({ scope: "here" })).status.readiness).toBe(
      "failed",
    );
  });
});

describe("the words lane", () => {
  it("asks index.search over the sessions the last list named, joining a hit to its root", async () => {
    const { deps: port, request } = deps({
      "index.recent": RECENT,
      "index.status": READY_STATUS,
      "index.search": {
        answered: true,
        clipped: false,
        state: { readiness: "ready" },
        hits: [
          {
            sessionId: "s_7c1e2f9a",
            rootSessionId: "s_7c1e2f9a",
            nativeSessionId: "3b9d4c2e-6f18-4a7b-9c3d-2e1f0a8b7c6d",
            timelineId: "t1",
            kind: "user",
            snippet: "the [swarm] physics",
          },
          {
            sessionId: "s_child",
            rootSessionId: "s_1f9e8d7c",
            nativeSessionId: "child-native",
            timelineId: "t2",
            kind: "agent",
            snippet: "a [gate]",
          },
        ],
      },
    });
    const launcher = launcherPortOver(port);
    await launcher.recent({ cwd: "/repo", scope: "here" });
    const words = launcher.words;
    if (words === undefined) throw new Error("the port has a words lane");
    const answer = await words({ query: "swarm", scope: "here", limit: 100 });
    expect(request).toHaveBeenLastCalledWith("index.search", {
      q: "swarm",
      nativeSessionIds: [
        "3b9d4c2e-6f18-4a7b-9c3d-2e1f0a8b7c6d",
        "019247aa-5c3e-7d21-b8f0-3a6e2c1d9b47",
        "8e2f1a0b-9c7d-4e6f-8a1b-0c9d8e7f6a5b",
      ],
      limit: 100,
      prefix: true,
    });
    expect(answer).toEqual({
      answered: true,
      hits: [
        {
          sessionKey: "s_7c1e2f9a",
          nativeSessionId: "3b9d4c2e-6f18-4a7b-9c3d-2e1f0a8b7c6d",
          kind: "user",
          snippet: "the [swarm] physics",
        },
        // a delegated child's hit: joined to the root, never by the child's id
        { sessionKey: "s_1f9e8d7c", kind: "agent", snippet: "a [gate]" },
      ],
    });
  });

  it("is unanswered, never no matches, when the search is refused", async () => {
    const { deps: port } = deps({
      "index.search": () => {
        throw new Error("down");
      },
    });
    const words = launcherPortOver(port).words;
    expect(await words?.({ query: "x", scope: "all" })).toEqual({ answered: false, hits: [] });
  });
});

describe("the verbs", () => {
  it("launches with agent.spawn in the pane's folder under NO profile, and hands the ticket to the pane it replaces", async () => {
    const { deps: port, request, place } = deps({ "agent.spawn": SPAWNED });
    const outcome = await launcherPortOver(port).launch({
      paneId: "pane-1",
      sessionId: "shell-1",
      providerId: "claude",
      cwd: "/repo",
    });
    expect(request).toHaveBeenCalledWith("agent.spawn", { provider: "claude", cwd: "/repo" });
    // THIS pane, in place of the shell it sat on
    expect(place).toHaveBeenCalledWith((SPAWNED as { terminal: unknown }).terminal, {
      paneId: "pane-1",
      replacing: "shell-1",
    });
    expect(outcome).toEqual({ accepted: true });
  });

  it("resumes with the native form and the ROW's persona — never another", async () => {
    const {
      deps: port,
      request,
      place,
    } = deps({
      "index.recent": RECENT,
      "index.status": READY_STATUS,
      "agent.resume": SPAWNED,
    });
    const launcher = launcherPortOver(port);
    const { sessions } = await launcher.recent({ cwd: "/pane", scope: "here" });
    const [claude, codex] = sessions;
    if (claude === undefined || codex === undefined) throw new Error("fixture has rows");

    await launcher.resume({ paneId: "p", sessionId: "shell-1", session: codex, cwd: "/pane" });
    expect(request).toHaveBeenLastCalledWith("agent.resume", {
      provider: "codex",
      nativeSessionId: "019247aa-5c3e-7d21-b8f0-3a6e2c1d9b47",
      // the conversation's own folder, not the pane's
      cwd: "/Users/kim/Projects/vibe-field-lanes/ql",
      profileId: "codex:work-1c7e",
      title: "Launcher gate",
    });

    await launcher.resume({ paneId: "p-2", sessionId: "shell-2", session: claude, cwd: "/pane" });
    const last = request.mock.lastCall?.[1] as Record<string, unknown>;
    expect(last).not.toHaveProperty("profileId");
    expect(last).not.toHaveProperty("profileSet");
    expect(place).toHaveBeenLastCalledWith((SPAWNED as { terminal: unknown }).terminal, {
      paneId: "p-2",
      replacing: "shell-2",
    });
  });

  // Item 464 (2026-11-16): a launch or a resume the deck correlates with the pane it replaces
  // (`beginReplacement`) also SAYS the shell the deck's birth names as `succeeds`, so other
  // screens draw the new session on the shell's body. The deck names none for a shell another
  // pane also shows (it lives on there): that birth sends its creationId alone. A port with no
  // `beginReplacement` sends neither (the rows above ask for the exact params).
  it("says the shell a launch or a resume takes the place of as `succeeds`, when the deck's birth names it (item 464)", async () => {
    const begun: string[] = [];
    const finished: string[] = [];
    const { deps: bare, request } = deps({
      "index.recent": RECENT,
      "index.status": READY_STATUS,
      "agent.spawn": SPAWNED,
      "agent.resume": SPAWNED,
    });
    const launcher = launcherPortOver({
      ...bare,
      beginReplacement: (previous) => {
        begun.push(previous);
        return {
          creationId: `birth-${begun.length}`,
          // the deck's one-pane rule, as a stub: the mirrored shell is named by nothing
          ...(previous === "mirrored-shell" ? {} : { succeeds: previous }),
          finish: () => finished.push(previous),
        };
      },
    });

    await launcher.launch({
      paneId: "pane-1",
      sessionId: "shell-1",
      providerId: "claude",
      cwd: "/repo",
    });
    expect(request).toHaveBeenLastCalledWith("agent.spawn", {
      creationId: "birth-1",
      succeeds: "shell-1",
      provider: "claude",
      cwd: "/repo",
    });

    const { sessions } = await launcher.recent({ cwd: "/pane", scope: "here" });
    const codex = sessions[1];
    if (codex === undefined) throw new Error("fixture has rows");
    await launcher.resume({ paneId: "p", sessionId: "shell-2", session: codex, cwd: "/pane" });
    expect(request).toHaveBeenLastCalledWith("agent.resume", {
      creationId: "birth-2",
      succeeds: "shell-2",
      provider: "codex",
      nativeSessionId: "019247aa-5c3e-7d21-b8f0-3a6e2c1d9b47",
      cwd: "/Users/kim/Projects/vibe-field-lanes/ql",
      profileId: "codex:work-1c7e",
      title: "Launcher gate",
    });
    // a birth that names no predecessor: its creationId alone
    await launcher.launch({
      paneId: "pane-2",
      sessionId: "mirrored-shell",
      providerId: "claude",
      cwd: "/repo",
    });
    expect(request).toHaveBeenLastCalledWith("agent.spawn", {
      creationId: "birth-3",
      provider: "claude",
      cwd: "/repo",
    });
    // one correlation per birth, each finished
    expect(begun).toEqual(["shell-1", "shell-2", "mirrored-shell"]);
    expect(finished).toEqual(["shell-1", "shell-2", "mirrored-shell"]);
  });

  it("refuses a row it never listed rather than guessing its agent", async () => {
    const { deps: port, request } = deps({});
    const outcome = await launcherPortOver(port).resume({
      paneId: "p",
      sessionId: "s",
      session: { key: "unknown", title: "t", here: true, resumable: true },
    });
    expect(outcome).toEqual({ accepted: false, reason: "no agent here can resume it" });
    expect(request).not.toHaveBeenCalled();
  });

  it("says fieldd's refusals as plain sentences, leaving the shell where it is", async () => {
    const cases: [Error, string][] = [
      [
        refusal("PRECONDITION_FAILED", "x", { reason: "unsupported-agent", capability: "resume" }),
        "this agent can’t resume sessions here",
      ],
      [
        refusal("PRECONDITION_FAILED", "x", { reason: "unsupported-agent", capability: "spawn" }),
        "this agent can’t start sessions here",
      ],
      [
        refusal("PRECONDITION_FAILED", "x", { runtimeRunId: "run-9", state: "terminal-alive" }),
        "it is already running",
      ],
      [
        refusal("PRECONDITION_FAILED", "x", { nativeSessionId: "n", state: "resuming" }),
        "it is already being resumed",
      ],
      [refusal("PRECONDITION_FAILED", "x", { state: "signed-out" }), "its profile is signed out"],
      [
        refusal("NOT_FOUND", "no profile p", { provider: "a", code: "AGENT_PROFILE_NOT_FOUND" }),
        "its profile no longer exists",
      ],
      [
        refusal("NOT_FOUND", "x", { nativeSessionId: "n", reason: "unknown-conversation" }),
        "the history no longer knows it",
      ],
      [
        refusal("NOT_FOUND", "x", { nativeSessionId: "n", reason: "other-agent" }),
        "the history files it under another agent",
      ],
      [
        refusal("NOT_FOUND", "no agent a in the catalog", { reason: "unsupported-agent" }),
        "this agent is not offered here",
      ],
      // a NOT_FOUND the launcher has no sentence for is fieldd's own words,
      // never a guess that a profile went missing
      [
        refusal("NOT_FOUND", "no managed session run-9", { runtimeRunId: "run-9" }),
        "no managed session run-9",
      ],
      [refusal("NOT_FOUND", "the agent vanished"), "the agent vanished"],
      [
        refusal("PRECONDITION_FAILED", "x", { nativeSessionId: "n", reason: "other-profile" }),
        "it is held under another profile",
      ],
      [
        refusal("PRECONDITION_FAILED", "x", { reason: "missing-cwd", cwd: "/gone" }),
        "its folder is missing",
      ],
      [
        refusal("PRECONDITION_FAILED", "x", { nativeSessionId: "n", reason: "missing-session" }),
        "its agent session is missing",
      ],
      [
        refusal("PRECONDITION_FAILED", "x", { reason: "malformed-native-id" }),
        "its id is not one an agent can resume",
      ],
      [
        refusal("RESOURCE_EXHAUSTED", "the floor holds its cap of sessions"),
        "the floor holds its cap of sessions",
      ],
    ];
    for (const [cause, sentence] of cases) {
      expect(refusalReason(cause)).toBe(sentence);
      const { deps: port, place } = deps({
        "agent.spawn": () => {
          throw cause;
        },
      });
      expect(
        await launcherPortOver(port).launch({ paneId: "p", sessionId: "s", providerId: "claude" }),
      ).toEqual({ accepted: false, reason: sentence });
      expect(place).not.toHaveBeenCalled();
    }
  });

  it("reads what a refused resume says is missing out of either spelling: a row's own words and fieldd's refusal (2026-12-19)", () => {
    // fieldd's refusals, as `refusalReason` says them
    const folder = refusalReason(refusal("PRECONDITION_FAILED", "x", { reason: "missing-cwd" }));
    const session = refusalReason(
      refusal("PRECONDITION_FAILED", "x", { reason: "missing-session" }),
    );
    expect(missingSaidBy(folder)).toBe(FOLDER_MISSING);
    expect(missingSaidBy(session)).toBe(AGENT_SESSION_MISSING);
    // a row's own words, which the launcher's reading waits in
    expect(missingSaidBy(FOLDER_MISSING)).toBe(FOLDER_MISSING);
    expect(missingSaidBy(AGENT_SESSION_MISSING)).toBe(AGENT_SESSION_MISSING);
    // a refusal that names nothing missing
    for (const other of [
      refusalReason(refusal("PRECONDITION_FAILED", "x", { state: "signed-out" })),
      "not installed",
      "can’t resume",
      "",
    ])
      expect(missingSaidBy(other)).toBeNull();
  });

  // DS-D15's client half (DS wave 2, 2026-10-01) — "a window echoes the key
  // from an outcome-unknown". A launch or resume carried to its owner whose
  // answer was lost may have run: retried under a fresh key it would run twice,
  // reported as refused it would lie. It is asked ONCE more with the key the
  // failure named, and the owner answers from its receipt.
  const outcomeUnknown = (key: string): Error =>
    Object.assign(new Error("the forward was cut before an answer; its outcome is unknown"), {
      kind: "UNAVAILABLE",
      retryable: true,
      details: { service: "peer-link", state: "outcome-unknown", idempotencyKey: key },
      forward: { idempotencyKey: key },
    });

  it("DS-D15: a launch whose outcome is unknown is asked once more with the SAME key, and placed once", async () => {
    let asked = 0;
    const {
      deps: port,
      request,
      place,
    } = deps({
      "agent.spawn": () => {
        asked += 1;
        if (asked === 1) throw outcomeUnknown("wk_launch_1");
        return SPAWNED;
      },
    });
    const outcome = await launcherPortOver(port).launch({
      paneId: "pane-1",
      sessionId: "shell-1",
      providerId: "claude",
      cwd: "/repo",
    });
    expect(outcome).toEqual({ accepted: true });
    expect(request.mock.calls).toEqual([
      ["agent.spawn", { provider: "claude", cwd: "/repo" }],
      ["agent.spawn", { provider: "claude", cwd: "/repo" }, { idempotencyKey: "wk_launch_1" }],
    ]);
    expect(place).toHaveBeenCalledTimes(1);
  });

  it("DS-D15: a resume is resolved the same way; a second unknown and a lost answer are said, never retried again", async () => {
    let resumes = 0;
    const answers: Array<() => unknown> = [
      () => {
        throw outcomeUnknown("wk_resume_1");
      },
      () => SPAWNED,
    ];
    const {
      deps: port,
      request,
      place,
    } = deps({
      "index.recent": RECENT,
      "index.status": READY_STATUS,
      "agent.resume": () => {
        const next = answers[resumes];
        resumes += 1;
        if (next === undefined) throw new Error("asked too often");
        return next();
      },
    });
    const launcher = launcherPortOver(port);
    const { sessions } = await launcher.recent({ cwd: "/pane", scope: "here" });
    const codex = sessions[1];
    if (codex === undefined) throw new Error("fixture has rows");
    const where = { paneId: "p", sessionId: "shell-1", session: codex, cwd: "/pane" };
    expect(await launcher.resume(where)).toEqual({ accepted: true });
    const resumed = request.mock.calls.filter(([method]) => method === "agent.resume");
    expect(resumed.map((call) => call[2])).toEqual([undefined, { idempotencyKey: "wk_resume_1" }]);
    expect(place).toHaveBeenCalledTimes(1);

    // unknown twice: said as unknown — it may be running — and not asked a third time
    answers.splice(
      0,
      answers.length,
      ...[
        () => {
          throw outcomeUnknown("wk_resume_2");
        },
        () => {
          throw outcomeUnknown("wk_resume_2");
        },
      ],
    );
    resumes = 0;
    expect(await launcher.resume(where)).toEqual({
      accepted: false,
      reason: "it may have started — its answer was lost; look before trying again",
    });
    expect(resumes).toBe(2);

    // the retry answered with the owner's RECEIPT in place of the result: it
    // ran, and what it answered is gone — said, and not asked again
    answers.splice(
      0,
      answers.length,
      ...[
        () => {
          throw outcomeUnknown("wk_resume_3");
        },
        () => ({
          idempotencyKey: "wk_resume_3",
          method: "agent.resume",
          device: "dev-b",
          state: "applied",
          at: 1,
          resultOmitted: true,
        }),
      ],
    );
    resumes = 0;
    expect(await launcher.resume(where)).toEqual({
      accepted: false,
      reason: "it started, and its answer was lost; look before trying again",
    });
    expect(resumes).toBe(2);
    expect(place).toHaveBeenCalledTimes(1);
  });
});

describe("the agents", () => {
  it("lists the rows that start sessions, in the door's order, with their last launch and a reason for the uninstalled", () => {
    const agents = launcherAgents([
      ...PROVIDERS,
      { ...PROVIDERS[0], id: "old", label: "Old", status: "deprecated" } as AgentProviderSummary,
      {
        ...PROVIDERS[0],
        id: "nospawn",
        label: "No spawn",
        offers: { spawn: false },
      } as AgentProviderSummary,
      { ...PROVIDERS[0], id: "odd", label: "Odd", status: "someday" } as AgentProviderSummary,
      { id: "bare", label: "Bare", available: true, resumable: false, personas: [] },
    ]);
    expect(agents).toEqual([
      {
        providerId: "claude",
        label: "Claude Code",
        lastLaunchedAt: 1789232460000,
        preview: "Claude Code · its defaults",
      },
      { providerId: "pi", label: "Pi", unavailable: "not installed", preview: "Pi · its defaults" },
      // a row from a daemon before AC-3 decides nothing, and launches as before
      { providerId: "bare", label: "Bare", preview: "Bare · its defaults" },
    ]);
  });

  it("previews the default Agent Profile where a launch with no profile runs under it", () => {
    const [claude] = PROVIDERS;
    if (claude === undefined) throw new Error("fixture has rows");
    const work = { id: "work", label: "Work", default: true };
    const native = { id: "native", label: "This Mac", default: true };
    // the default profile holds no sign-in for the agent: the agent's own folder
    expect(launchPreview(claude, [work])).toBe("Claude Code · its defaults");
    const signedIn = {
      ...claude,
      personas: claude.personas.map((persona) => ({ ...persona, set: "work" })),
    };
    expect(launchPreview(signedIn, [work])).toBe("Claude Code · Work");
    expect(launchPreview(signedIn, [{ ...work, default: false }])).toBe(
      "Claude Code · its defaults",
    );
    expect(launchPreview(claude, [native])).toBe("Claude Code · This Mac");
    // a row that claims no personas runs as itself whatever the default is
    expect(launchPreview({ ...signedIn, offers: { personas: false } }, [work])).toBe(
      "Claude Code · its defaults",
    );
  });
});

// ---- SB-3 — a pane born under an Agent Profile launches under it --------------

describe("the launcher in a pane born under a profile (SB-3)", () => {
  const signIn = (provider: string): AgentPersona => ({
    profileId: `w-${provider}`,
    provider,
    label: provider,
    kind: "managed",
    createdAt: "2026-09-30T00:00:00.000Z",
  });
  const WORK = { label: "Work", kind: "managed" as const, personas: [signIn("claude")] };
  const NATIVE = { label: "This Mac", kind: "native" as const, personas: [] };

  it("lists the pane's agents: one its profile holds no sign-in for is `no sign-in`, and the preview names the profile", () => {
    const agents = launcherAgents(WITH_CODEX, [], WORK);
    expect(agents).toEqual([
      {
        providerId: "claude",
        label: "Claude Code",
        lastLaunchedAt: 1789232460000,
        preview: "Claude Code · Work",
      },
      // not installed is the more basic reason, and it stays
      { providerId: "pi", label: "Pi", unavailable: "not installed", preview: "Pi · Work" },
      { providerId: "codex", label: "Codex", unavailable: NO_SIGN_IN, preview: "Codex · Work" },
    ]);
    // This Mac is every agent's own folder: every agent launches as today
    const native = launcherAgents(WITH_CODEX, [], NATIVE);
    expect(native.filter((agent) => agent.unavailable === NO_SIGN_IN)).toEqual([]);
    expect(native.map((agent) => agent.preview)).toEqual([
      "Claude Code · This Mac",
      "Pi · This Mac",
      "Codex · This Mac",
    ]);
  });

  it("launches under the pane's profile, and under none in a pane born under none", async () => {
    const { deps: port, request } = deps({ "agent.spawn": SPAWNED });
    const launcher = launcherPortOver({
      ...port,
      profileSetOf: (sessionId) => (sessionId === "work-shell" ? "work" : undefined),
    });
    await launcher.launch({
      paneId: "p",
      sessionId: "work-shell",
      providerId: "claude",
      cwd: "/repo",
    });
    expect(request).toHaveBeenLastCalledWith("agent.spawn", {
      provider: "claude",
      cwd: "/repo",
      profileSet: "work",
    });
    await launcher.launch({
      paneId: "p2",
      sessionId: "bare-shell",
      providerId: "claude",
      cwd: "/r",
    });
    expect(request).toHaveBeenLastCalledWith("agent.spawn", { provider: "claude", cwd: "/r" });
  });

  it("says a bound launch's refusal about the pane's profile, in the catalog's label", async () => {
    const profileNotFound = (message: string): Error =>
      refusal("NOT_FOUND", message, { provider: "codex", code: "AGENT_PROFILE_NOT_FOUND" });
    const cases: [Error, string][] = [
      [profileNotFound("Work has no codex account"), "Work has no Codex sign-in"],
      [profileNotFound("unknown profile set: work"), "its profile no longer exists"],
      [
        profileNotFound("agent provider does not expose account profiles: codex"),
        "Work cannot hold a Codex sign-in",
      ],
      // anything else about the set is fieldd's own words
      [profileNotFound("account profiles could not be read"), "account profiles could not be read"],
    ];
    for (const [cause, sentence] of cases) {
      expect(refusalReason(cause, { set: "Work", agent: "Codex" })).toBe(sentence);
      const { deps: port, place } = deps({
        "agent.spawn": () => {
          throw cause;
        },
      });
      const launcher = launcherPortOver({
        ...port,
        profileSetOf: () => "work",
        profileSets: () => [{ id: "work", label: "Work" }],
      });
      expect(await launcher.launch({ paneId: "p", sessionId: "s", providerId: "codex" })).toEqual({
        accepted: false,
        reason: sentence,
      });
      expect(place).not.toHaveBeenCalled();
    }
    // a launch that named no set keeps the old reading: a persona gone since
    expect(refusalReason(profileNotFound("Work has no codex account"))).toBe(
      "its profile no longer exists",
    );
  });
});
