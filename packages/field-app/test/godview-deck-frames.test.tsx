// @vitest-environment happy-dom
/**
 * THE DECK WEARS THE RECORD'S FRAME (GT-6).
 *
 * The frame itself is `@vibefield/puppeteer-views`' since PU-14 and is tested
 * upstream; what is under test here is everything VibeField owns at that seam:
 * which pane gets which agent's facts, what the three verbs actually do, where
 * a remote device's name comes from, and that the deck element is marked so the
 * package's own stylesheet applies at all.
 *
 * The library is stubbed the way `godview-deck.test.tsx` stubs it, with ONE
 * deliberate difference: this fixture's workspace RENDERS pane elements, because
 * a frame is a portal into one. Everything else — the routed floor, the shell
 * policy, the host — is the same fixture floor, and the fold arrives through the
 * provider the overlay mounts in production.
 */

import type { SessionSummary } from "@vibecook/ghosttea-protocol";
import { FielddRpcError } from "@vibefield/fieldd-client";
import {
  monitorParameterDefaults,
  monitorViewFor,
  useMonitorPalette,
} from "@vibefield/puppeteer-views";
import {
  act,
  type ComponentType,
  type CSSProperties,
  type ReactElement,
  useEffect,
  useMemo,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { startSparksFeed } from "../src/chat/sparks-feed";
import type { AgentSessionSummary } from "../src/godview/monitor/facet-types";
import type { MonitorDoor } from "../src/godview/monitor/remote-door";
import { type MonitorPaneFacts, useMonitorAgents } from "../src/godview/monitor/useMonitorAgents";
import type { FieldHost } from "../src/host";
import { setHost } from "../src/host";
import type { RendererLogger } from "../src/logging";
import { setRendererLogger } from "../src/logging";
import { advanceChromeClock, holdChromeClock, nextTask } from "./chrome-clock-fixture";
import { managedSummary } from "./managed-session-fixture";
import { type ScriptedModelBoard, scriptedModelBoard, terminalInfoOf } from "./model-board-fixture";
import { bornSummary, routedTicket } from "./routed-terminal-fixture";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** One pane the fixture workspace lays out, and the session it shows. */
interface StubSession {
  id: string;
  exited: boolean;
  exitOutcome: "completed" | "crashed" | null;
  cwd: string | null;
  cols: number;
  rows: number;
  activity: { kind: string };
  createdAtMs?: number;
}
interface StubPane {
  id: string;
  session: StubSession;
}

function stubSession(id: string, overrides: Partial<StubSession> = {}): StubSession {
  return {
    id,
    exited: false,
    exitOutcome: null,
    cwd: "/home/tester/vibe-field",
    cols: 80,
    rows: 24,
    activity: { kind: "shell-idle" },
    ...overrides,
  };
}

/** The workspace's state, mutable from the test and from the deck's own door. */
const workspace = {
  panes: [] as StubPane[],
  activePaneId: "",
  /** Every session the deck asked the workspace to show, in order. */
  mounts: [] as string[],
  /** Ghosttea's concurrent-birth fence, closed: `createSessionInActivePane`
   * answers `undefined` without asking the override at all. */
  fenced: false,
  /** The live context's `mountSession`, so a test can land a birth the way
   * ghosttea lands what `createSplitSession` answers. */
  mount: (_summary: { id: string; cwd?: string | null }): void => undefined,
  /** The live context's `addSession` — ghosttea's split of the active pane,
   * where a ⌘D birth lands (and, from 2026-10-11 to GV-D4's re-ruling on
   * 2026-10-18, a session the deck opened beside the focused pane). */
  add: (_summary: { id: string; cwd?: string | null }): void => undefined,
  /** Panes a split has made, named in order: `beside-1`, `beside-2`. */
  splits: 0,
  refresh: (): void => undefined,
};

/**
 * Ghosttea's workspace, as much of it as a frame needs: the panes as real
 * elements carrying the class and the `data-pane-id` the mounter looks for, the
 * context published through the sidebar slot (the only seam an embedder gets),
 * and the verbs the deck drives it with — its mount into the active pane (GV-D4,
 * re-ruled 2026-10-18: where every session opens, a mirror allowed), its split
 * of the active pane (⌘D's) and its two births. The context object is memoized on
 * a version counter because the deck republishes on identity — a fresh one per
 * render would be an infinite loop, which is exactly what the real library
 * avoids by memoizing its own.
 */
function WorkspaceStub({
  sidebar: Sidebar,
  decoratePane,
  paneVisibility,
}: {
  sidebar: ComponentType<{ workspace: unknown }>;
  paneVisibility?: Readonly<Record<string, boolean>>;
  decoratePane?: (
    session: StubSession,
    paneId: string,
  ) => { color?: string; label?: string } | undefined;
}): ReactElement {
  const [version, setVersion] = useState(0);
  // A pane the workspace adds, and the pane it calls active, reach the deck
  // only through a republished context — and the deck's door WAITS for that
  // (an activation, a split). Under `act` a plain state update is held until
  // the scope ends, which the door's wait is inside; ghosttea's own commit is
  // not held by anything, so the stub commits these two at once.
  const publishNow = (): void => flushSync(() => setVersion((current) => current + 1));
  const context = useMemo(
    () => ({
      panes: workspace.panes,
      sessions: workspace.panes.map((pane) => pane.session),
      activePaneId: workspace.activePaneId,
      activeSession: workspace.panes.find((pane) => pane.id === workspace.activePaneId)?.session,
      replaceSession: (expectedId: string, summary: StubSession) => {
        const targets = workspace.panes.filter((pane) => pane.session.id === expectedId);
        if (targets.length === 0) return false;
        for (const pane of targets) pane.session = stubSession(summary.id, summary);
        workspace.mounts.push(summary.id);
        setVersion((current) => current + 1);
        return true;
      },
      // Ghosttea's `splitActive` (⌘D's own verb): the same override, called
      // first and synchronously, and the birth landed through `addSession`.
      splitActive: async () => {
        const active = workspace.panes.find((pane) => pane.id === workspace.activePaneId)!;
        const create = workspaceProps["createSplitSession"] as (
          session: StubSession,
          axis: "horizontal" | "vertical",
        ) => Promise<StubSession>;
        if (workspace.fenced) return undefined;
        try {
          const born = await create(active.session, "horizontal");
          workspace.add(born);
          return born;
        } catch {
          return undefined;
        }
      },
      // Ghosttea's `addSession`: a pane already showing the session is
      // activated; any other gets a new pane to the RIGHT of the active one,
      // which becomes the active one.
      addSession: (summary: { id: string; cwd?: string | null; exited?: boolean }) => {
        workspace.mounts.push(summary.id);
        const existing = workspace.panes.find((entry) => entry.session.id === summary.id);
        if (existing !== undefined) {
          workspace.activePaneId = existing.id;
        } else {
          workspace.splits += 1;
          const pane: StubPane = {
            id: `beside-${workspace.splits}`,
            session: stubSession(summary.id, {
              cwd: summary.cwd ?? null,
              exited: summary.exited === true,
            }),
          };
          const at = workspace.panes.findIndex((entry) => entry.id === workspace.activePaneId);
          workspace.panes = [
            ...workspace.panes.slice(0, at + 1),
            pane,
            ...workspace.panes.slice(at + 1),
          ];
          workspace.activePaneId = pane.id;
        }
        publishNow();
      },
      createSessionInActivePane: async () => {
        const active = workspace.panes.find((pane) => pane.id === workspace.activePaneId)!;
        const create = workspaceProps["createSplitSession"] as (
          session: StubSession,
          axis: "horizontal" | "vertical",
        ) => Promise<StubSession>;
        // Ghosttea's own shape (its Workspace.js): the override is called
        // first and synchronously, and its throw is caught and answered
        // `undefined` — the swallow SB-3's door has to see through.
        if (workspace.fenced) return undefined;
        try {
          const born = await create(active.session, "horizontal");
          workspace.mount(born);
          return born;
        } catch {
          return undefined;
        }
      },
      mountSession: (summary: { id: string; cwd?: string | null; exited?: boolean }) => {
        workspace.mounts.push(summary.id);
        const pane = workspace.panes.find((entry) => entry.id === workspace.activePaneId);
        if (pane !== undefined) {
          pane.session = stubSession(summary.id, {
            cwd: summary.cwd ?? null,
            exited: summary.exited === true,
          });
        }
        setVersion((current) => current + 1);
      },
      activateSession: (sessionId: string) => {
        const pane = workspace.panes.find((entry) => entry.session.id === sessionId);
        if (pane !== undefined) workspace.activePaneId = pane.id;
        publishNow();
      },
    }),
    [version],
  );
  workspace.mount = context.mountSession;
  workspace.add = context.addSession;
  workspace.refresh = () => setVersion((current) => current + 1);
  return (
    <>
      <Sidebar workspace={context} />
      {/* Fullscreen measures the library's terminal stage. */}
      <div className="ghostty-window terminal-host">
        {workspace.panes.map((pane) => {
          // The accent layer is ghosttea's, and the library draws it only for a
          // pane the host DEALT a colour — through this very prop. Hard-coding
          // it on every stub pane was more generous than the library, and since
          // PU-14b it is also a visible difference: the frame's line and glow
          // take the project colour under `[data-pane-accent]` and the
          // terminal's ink without it.
          const face = decoratePane?.(pane.session, pane.id);
          return (
            <div
              key={pane.id}
              className={`ghostty-pane${pane.id === workspace.activePaneId ? " is-active" : ""}`}
              data-pane-id={pane.id}
              data-workspace-visible={paneVisibility?.[pane.id] !== false}
              {...(face?.color !== undefined ? { "data-pane-accent": "" } : {})}
              style={
                face?.color !== undefined
                  ? ({ "--ghostty-pane-color": face.color } as CSSProperties)
                  : undefined
              }
            />
          );
        })}
      </div>
    </>
  );
}

/** M49 — the package's deck pieces, passed through unchanged unless a row of
 * "the deck's chrome behind its boundaries" makes one throw. */
const chromeFaults = vi.hoisted(() => ({
  frameFor: new Set<string>(),
  frames: false,
  launchers: false,
}));

/** How many times any pane's frame has drawn. */
const frameDraws = vi.hoisted(() => ({ count: 0 }));

vi.mock("@vibefield/puppeteer-views", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@vibefield/puppeteer-views")>();
  return {
    ...actual,
    PaneFrame: (props: Parameters<typeof actual.PaneFrame>[0]) => {
      frameDraws.count += 1;
      if (chromeFaults.frameFor.has(props.session.id)) {
        throw new Error("the frame's agent fact lost its model");
      }
      return <actual.PaneFrame {...props} />;
    },
    DeckFrames: (props: Parameters<typeof actual.DeckFrames>[0]) => {
      if (chromeFaults.frames) throw new Error("the frames lost their panes");
      return <actual.DeckFrames {...props} />;
    },
  };
});

vi.mock("@vibefield/puppeteer-views/launcher", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@vibefield/puppeteer-views/launcher")>();
  return {
    ...actual,
    DeckLaunchers: (props: Parameters<typeof actual.DeckLaunchers>[0]) => {
      if (chromeFaults.launchers) throw new Error("the launchers lost their agents");
      return <actual.DeckLaunchers {...props} />;
    },
  };
});

vi.mock("@vibecook/ghosttea-react", () => ({
  // QL-2: the deck hands the launch ghosttea's fixed cell metrics.
  CELL_WIDTH: 7.83,
  LINE_HEIGHT: 19,
  ORIGIN_X: 2,
  ORIGIN_Y: 2,
  createGhostteaTerminalRuntime: () => ({
    addEventListener: (type: string, listener: EventListener) =>
      runtimeEvents.addEventListener(type, listener),
    removeEventListener: (type: string, listener: EventListener) =>
      runtimeEvents.removeEventListener(type, listener),
    rendererBackend: "test",
    dispose: () => undefined,
    connect: () => Promise.resolve(),
    startPerformanceMeasurement: () => Promise.resolve(),
    finishPerformanceMeasurement: () => Promise.resolve({ backend: "test" }),
    listSessions: () => Promise.resolve(workspace.panes.map((pane) => ({ id: pane.session.id }))),
    createSession: () => Promise.resolve({ id: "s-created" }),
    routedActivation: () => undefined,
    discardParkedSession: () => undefined,
    registerSession: (session: SessionSummary) => nativeSummaries.set(session.id, session),
    sessionSummary: (id: string) =>
      nativeSummaries.get(id) ?? (runtimeBirths.has(id) ? bornSummary(id) : undefined),
    listRemoteHosts: () => Promise.resolve([]),
    openRemoteSession: (deviceId: string, remoteSessionId: string) =>
      Promise.resolve({
        id: `replica-${deviceId}-${remoteSessionId}`,
        cwd: "/Users/peer/src/truffle",
        exited: false,
        readWrite: true,
      }),
    terminate: () => undefined,
    sessionCreatedHere: (id: string) => runtimeBirths.has(id),
    sessionHasInput: (id: string) => usedSessions.has(id),
    remoteSession: (id: string) => (remoteSessions.has(id) ? {} : undefined),
  }),
  waitForGhostteaRendererPorts: () => new Promise(() => undefined),
  GhostteaProvider: ({ children }: { children: unknown }) => children,
}));

vi.mock("@vibecook/ghosttea-react/terminal-render.worker.js?worker", () => ({
  default: class {},
}));

vi.mock("@vibecook/ghosttea-react/workspace", () => ({
  GhostteaWorkspace: (props: Record<string, unknown>) => {
    // The props the deck hands the library, kept so a test can ask its birth
    // doors the way the workspace asks them.
    workspaceProps = props;
    return (
      <WorkspaceStub
        sidebar={props["sidebar"] as ComponentType<{ workspace: unknown }>}
        paneVisibility={props["paneVisibility"] as Readonly<Record<string, boolean>>}
        decoratePane={
          props["decoratePane"] as (
            session: StubSession,
            paneId: string,
          ) => { color?: string; label?: string } | undefined
        }
      />
    );
  },
  GHOSTTY_COLOR_THEMES: [],
  isGhostteaShaderEffect: () => false,
  TERMINAL_THEMES: {
    daylight: {
      background: [0.925, 0.91, 0.86, 1],
      foreground: [0.12, 0.12, 0.12, 1],
      cursor: [0.12, 0.12, 0.12, 1],
      selection: [0.3, 0.3, 0.3, 1],
      selectionForeground: [1, 1, 1, 1],
    },
    midnight: {
      background: [0.157, 0.173, 0.204, 1],
      foreground: [1, 1, 1, 1],
      cursor: [1, 1, 1, 1],
      selection: [0.3, 0.3, 0.3, 1],
      selectionForeground: [1, 1, 1, 1],
    },
  },
}));

const { configureTerminalPool, disposeTerminalPool, retryTerminalPool, terminalPoolSnapshot } =
  await import("../src/terminal/pool");
const { GodviewDeck } = await import("../src/godview/GodviewDeck");
const { resetLastRunForTests } = await import("../src/godview/last-run");
const { GodviewMonitor } = await import("../src/godview/GodviewMonitor");
const { GodviewAgentsProvider } = await import("../src/godview/monitor/GodviewAgentsProvider");
const { launcherOwnsKeyEvent, launcherOwnsKeys, resetLauncherKeys, setMonitorHoldsKeys } =
  await import("../src/godview/monitor/launcher-keys");
type RemoteSessionDoor = import("../src/godview/monitor/remote-door").RemoteSessionDoor;

let root: Root | null = null;
let container: HTMLElement | null = null;
let requests: Array<{ method: string; params: unknown }> = [];
/** What `agent.pause` answers with — or, when it is an Error, throws. */
let interruptAnswer: unknown = { accepted: true };
let terminateAnswer: Promise<unknown> | undefined;
let createAnswer: Promise<unknown> | undefined;
/** SB-2's fieldd answers a bound create with the set it applied; an older one
 * ignores the field and births unbound (`false`). */
let bindsProfiles = true;
/** SB-3 — what `agents.profileSets.subscribe` answers; null: no feed (the
 * subscription is refused, as a fixture without one always was). */
let profileSetsFeed: unknown[] | null = null;
/** Agents the fixture's `agent.providers` lists beside Claude. */
let extraProviders: unknown[] = [];
let spawnGate: Promise<void> | undefined;
let releaseAnswer: Promise<unknown> | undefined;
let rosterRows: Array<{ sessionId: string; workloadClass: string; health: string }> = [];
const runtimeBirths = new Set<string>();
const nativeSummaries = new Map<string, SessionSummary>();
const runtimeEvents = new EventTarget();
const usedSessions = new Set<string>();
const remoteSessions = new Set<string>();
let deckDoor: RemoteSessionDoor | null = null;
/** The fold rows fieldd's scripted board starts from (the window reads them off the model board). */
let foldRows: readonly AgentSessionSummary[] = [];
/** The fold's next publish, through the board (set by `foldDoor`). */
let foldFrame: ((rows: readonly AgentSessionSummary[]) => void) | null = null;
/** The props the deck handed the workspace — its birth doors live there. */
let workspaceProps: Record<string, unknown> = {};
/** Every renderer log line the deck wrote, with its level. */
let logged: Array<{ level: "info" | "error"; event: string; message: string }> = [];

const fieldd = {
  request: (method: string, params?: unknown): Promise<unknown> => {
    requests.push({ method, params });
    // DS-4e — another desktop's floor, as its daemon answers through this
    // window's: the attach mounts the OWNER's own session by its summary
    if (method === "terminal.sessions" && (params as { device?: unknown })?.device === "mini") {
      return Promise.resolve({
        sessions: [bornSummary("s1", { handle: "41", cwd: "/Users/peer/src/truffle" })],
      });
    }
    if (method === "terminal.roster") return Promise.resolve({ items: rosterRows });
    // LR — the window's restore question: no picture of a last run here
    if (method === "agent.lastRun") return Promise.resolve({ state: "none" });
    if (method === "agent.lastRunForget") return Promise.resolve({ forgotten: false });
    if (method === "terminal.release") return releaseAnswer ?? Promise.resolve({ accepted: true });
    if (method === "terminal.terminate")
      return terminateAnswer ?? Promise.resolve({ terminated: true });
    if (method === "terminal.openTicket") {
      return Promise.resolve(routedTicket((params as { sessionId: string }).sessionId));
    }
    if (method === "terminal.create") {
      if (createAnswer) return createAnswer;
      const profileSet = (params as { profileSet?: string } | undefined)?.profileSet;
      return Promise.resolve({
        sessionId: "born-1",
        // A shell that has not drawn its first prompt has announced no OSC 7,
        // so the floor reports no cwd — which is the case `fallbackCwd` is for.
        // (ERRATA 2026-09-25, GT-8b: a ghosttea 0.12.0 floor reports the spawn
        // directory from creation, so this `cwd: null` is an older floor's.)
        session: bornSummary("born-1", {
          cwd: null,
          creationId: (params as { creationId?: string })?.creationId,
        }),
        ...routedTicket("born-1"),
        ...(profileSet !== undefined && bindsProfiles ? { profileSet } : {}),
      });
    }
    if (method === "agent.pause") {
      return interruptAnswer instanceof Error
        ? Promise.reject(interruptAnswer)
        : Promise.resolve(interruptAnswer);
    }
    if (method === "agent.resume") {
      const resumed = managedSummary({
        runtimeRunId: "run-2",
        terminalSessionId: "pty-resumed",
        kind: "codex",
        label: "Codex",
      });
      return Promise.resolve({
        session: resumed,
        terminal: {
          sessionId: "pty-resumed",
          session: bornSummary("pty-resumed", {
            cwd: "/home/tester/rosetta",
            programKind: "application",
          }),
          ...routedTicket("pty-resumed"),
        },
      });
    }
    // QL-1 — the empty pane launcher's doors.
    if (method === "agent.providers") {
      return Promise.resolve({ providers: [...LAUNCHER_PROVIDERS, ...extraProviders] });
    }
    if (method === "agent.spawn") {
      const spawned = managedSummary({
        runtimeRunId: "run-launched",
        terminalSessionId: "pty-launched",
      });
      return (spawnGate ?? Promise.resolve()).then(() => ({
        session: spawned,
        terminal: {
          sessionId: "pty-launched",
          session: bornSummary("pty-launched", {
            cwd: "/home/tester/vibe-field",
            programKind: "application",
          }),
          ...routedTicket("pty-launched"),
        },
      }));
    }
    if (method === "index.recent") return Promise.resolve({ rows: [] });
    if (method === "index.status") return Promise.reject(new Error("no status in this fixture"));
    return Promise.reject(new Error(`unexpected method ${method}`));
  },
  subscribe: (method: string): Promise<unknown> => {
    if (method === "agents.profileSets.subscribe" && profileSetsFeed !== null) {
      return Promise.resolve({
        subId: "profile-sets",
        snapshot: { sets: profileSetsFeed, signIn: [], identity: [], signOut: [], reading: false },
        unsubscribe: () => undefined,
      });
    }
    return Promise.reject(new Error(`unexpected subscription ${method}`));
  },
};

/** QL-1: one agent the launcher can start, as `agent.providers` answers it. */
const LAUNCHER_PROVIDERS = [
  {
    id: "claude",
    label: "Claude Code",
    available: true,
    resumable: true,
    personas: [],
    status: "supported",
    offers: { spawn: true, resume: true },
  },
];

vi.mock("@vibefield/fieldd-client/react", () => ({
  useFielddClient: () => fieldd,
}));

/** The fold, as the overlay feeds it: the deck's own door would carry it in
 * production, and a fake one carries it here — the routing is ours, the
 * transport is not this fixture's subject. */
/** MV-3b — the model board the window's rows come from (`model-board-fixture.ts`):
 * fieldd's real backend on this fixture's fold rows, the deck's pane sessions
 * as the floor's PTYs. Built per test, disposed after it. */
let board: ScriptedModelBoard | null = null;

function foldDoor(): MonitorDoor {
  board ??= scriptedModelBoard({ rows: foldRows });
  // MV-3d — the frames read the window's one subscription, the model board: a
  // fold frame reaches them as fieldd's next publish, its rows cut by fieldd
  foldFrame = (rows) => board?.publish(rows);
  return {
    model: board.port,
    attach: vi.fn(async () => ({ state: "no-pane" as const })),
    createTerminal: vi.fn(async () => ({ state: "no-pane" as const })),
    mountLocal: vi.fn(async (sessionId: string) => ({ state: "mounted" as const, sessionId })),
    transcripts: {
      status: async () => ({ reachable: false, detail: "no index", checkedAt: "2026-09-13" }),
      facts: async () => [],
      search: async () => ({
        status: { reachable: false, detail: "no index", checkedAt: "2026-09-13" },
        answered: false,
        hits: [],
        clipped: false,
      }),
    },
    usage: {
      snapshot: async () => ({ refreshedAt: "2026-09-13", entries: [] }),
      subscribe: () => () => undefined,
    },
  };
}

function installHost(): void {
  // RECORDED, not silenced: the difference between "fieldd refused this state"
  // and "fieldd could not be reached" is a log level and an event name, and
  // that difference is the whole of the GT-6 review's M1.
  const record = (level: "info" | "error") => (event: string, message: string) =>
    logged.push({ level, event, message });
  setRendererLogger({
    child: () =>
      ({
        trace: () => undefined,
        debug: () => undefined,
        info: record("info"),
        warn: () => undefined,
        error: record("error"),
        fatal: () => undefined,
      }) as unknown as RendererLogger,
  } as unknown as RendererLogger);
  setHost({
    logger: {} as RendererLogger,
    getConnection: () => Promise.resolve({ port: 1, token: "t" }),
    onPrepareClose: () => () => undefined,
    completeClose: () => undefined,
    platform: "darwin",
    godview: { set: () => Promise.resolve({ open: false }), onState: () => () => undefined },
  } as unknown as FieldHost);
}

/** A refused answer the fixture hands out later, marked handled where it is
 * made. The deck reaches `terminal.create` only after its own steps (LR's ask
 * first), and React may yield across a task before then — an eager
 * `Promise.reject` waiting that long is reported unhandled although the deck
 * receives it. The deck still sees the rejection: a second handler changes
 * nothing for the first. */
function refused(error: Error): Promise<never> {
  const answer = Promise.reject(error);
  answer.catch(() => undefined);
  return answer;
}

async function settle(): Promise<void> {
  // Theme facts follow DOM mutations through a MutationObserver task.
  await act(async () => {
    await nextTask();
  });
  for (let i = 0; i < 6; i++) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

/** The monitor's rows beside the deck, as the swarm would read them: the model
 * board's rows (the deck's pane sessions are the floor's PTYs, so each pane is
 * a terminal row) joined with the deck's panes by the window. A bare terminal's
 * row id is its floor session. */
function PaneLinks({ panes }: { panes: MonitorPaneFacts }): ReactElement {
  const palette = useMonitorPalette();
  const { agents } = useMonitorAgents({ palette, panes });
  // fieldd's inventory lists every live PTY: the panes' sessions and the
  // roster's (a shell detached from its pane and kept, GT-6b)
  const floorKey = [
    ...(panes.sessions ?? []).map((session) => `${session.id}:${session.cwd ?? ""}`),
    ...(panes.floor ?? []).map((row) => `${row.sessionId}:${row.workloadClass}`),
  ].join("\n");
  useEffect(() => {
    const listed = new Set((panes.sessions ?? []).map((session) => session.id));
    board?.floor([
      ...(panes.sessions ?? []).map((session) => terminalInfoOf(session)),
      ...(panes.floor ?? [])
        .filter((row) => !listed.has(row.sessionId))
        .map((row) =>
          terminalInfoOf(
            { id: row.sessionId, createdAtMs: 0, title: row.title } as unknown as SessionSummary,
            row.workloadClass,
          ),
        ),
    ]);
    // keyed by the sessions' facts, not the array the deck republishes
  }, [floorKey]);
  return (
    <div>
      {agents.map((agent) => (
        <output
          key={agent.id}
          data-session={agent.id}
          // The SDK view's spatial identity falls back to its row id.
          data-visual-id={agent.visualId ?? agent.id}
          data-pane-color={agent.attachment?.colour}
          data-palette-lightness={palette.tint.l}
        />
      ))}
    </div>
  );
}

function DeckScene(): ReactElement {
  const [panes, setPanes] = useState<MonitorPaneFacts>({ sessionIds: [] });
  return (
    <>
      <GodviewDeck
        active
        theme="light"
        onPanes={setPanes}
        onRemoteDoor={(next) => {
          deckDoor = next;
        }}
      />
      <PaneLinks panes={panes} />
    </>
  );
}

async function mountDeck(): Promise<HTMLElement> {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(
      <GodviewAgentsProvider door={foldDoor()}>
        <DeckScene />
      </GodviewAgentsProvider>,
    );
  });
  await settle();
  return container as HTMLElement;
}

/** One frame, by the session it names (`data-vf-pane-frame` is the package's
 * own hook for exactly this). */
const frameFor = (host: HTMLElement, sessionId: string): HTMLElement | null =>
  host.querySelector<HTMLElement>(`[data-vf-pane-frame="${sessionId}"]`);
const paneOf = (host: HTMLElement, paneId: string): HTMLElement | null =>
  host.querySelector<HTMLElement>(`.ghostty-pane[data-pane-id="${paneId}"]`);
const headerButton = (frame: HTMLElement | null, card: string): HTMLButtonElement | null =>
  frame?.querySelector<HTMLButtonElement>(`[data-header-card="${card}"]`) ?? null;
const verb = (frame: HTMLElement | null, kind: string): HTMLButtonElement | null =>
  frame?.querySelector<HTMLButtonElement>(`.vf-pane-verb.is-${kind}`) ?? null;

beforeEach(() => {
  workspaceProps = {};
  logged = [];
  requests = [];
  deckDoor = null;
  foldRows = [];
  foldFrame = null;
  interruptAnswer = { accepted: true };
  releaseAnswer = undefined;
  terminateAnswer = undefined;
  createAnswer = undefined;
  bindsProfiles = true;
  profileSetsFeed = null;
  extraProviders = [];
  spawnGate = undefined;
  rosterRows = [];
  runtimeBirths.clear();
  nativeSummaries.clear();
  usedSessions.clear();
  remoteSessions.clear();
  workspace.panes = [{ id: "pane-1", session: stubSession("pty-1") }];
  workspace.activePaneId = "pane-1";
  workspace.mounts = [];
  workspace.fenced = false;
  workspace.splits = 0;
  localStorage.clear();
  // LR — the window's restore question is a per-window module store
  resetLastRunForTests();
  document.documentElement.style.setProperty("--tint-l", "0.6");
  document.documentElement.style.setProperty("--tint-c", "0.15");
  disposeTerminalPool();
  configureTerminalPool({ transport: "routed", defaultShell: "/bin/zsh", home: "/home/tester" });
  installHost();
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  board?.dispose();
  board = null;
  document.documentElement.style.removeProperty("--tint-l");
  document.documentElement.style.removeProperty("--tint-c");
  document.documentElement.classList.remove("godview-test-dark");
  vi.useRealTimers();
  vi.restoreAllMocks();
  // a row that records the palette's observers stubs the class; never leak it
  vi.unstubAllGlobals();
});

describe("the deck's pane frames", () => {
  it("opens an empty terminal through the same product birth door as a split", async () => {
    await mountDeck();
    let outcome: unknown;
    await act(async () => {
      outcome = await deckDoor?.createTerminal();
    });
    // GV-D4 (re-ruled 2026-10-18): the new terminal is born in the focused pane
    expect(outcome).toEqual({ state: "mounted", sessionId: "born-1", placement: "replace" });
    expect(requests.filter((request) => request.method === "terminal.create")).toHaveLength(1);
    expect(requests.some((request) => request.method === "agent.spawn")).toBe(false);
    expect(workspace.mounts).toContain("born-1");
    expect(workspace.panes.map((pane) => [pane.id, pane.session.id])).toEqual([
      ["pane-1", "born-1"],
    ]);
  });

  it("shares each pane's colour with Swarm across duplicate sessions, replacement and pane closure", async () => {
    // The palette re-reads the theme through a MutationObserver on <html>.
    // happy-dom (20.11) hands each observed node its report callback through a
    // WeakRef nothing else holds, so a collection mid-test can silence it (this
    // row went red 3 in 4 alone on 2026-09-30, and green 4 in 4 with a larger
    // young generation). The observers stay real — the frames follow the panes
    // through theirs — and the ones watching <html> are also RECORDED, so the
    // theme change below can be delivered to them as a live observer would.
    const Real = globalThis.MutationObserver;
    const watchingRoot: Array<{ observer: MutationObserver; callback: MutationCallback }> = [];
    class RecordingObserver extends Real {
      readonly #callback: MutationCallback;
      constructor(callback: MutationCallback) {
        super(callback);
        this.#callback = callback;
      }
      override observe(target: Node, options?: MutationObserverInit): void {
        super.observe(target, options);
        if (target === document.documentElement) {
          watchingRoot.push({ observer: this, callback: this.#callback });
        }
      }
    }
    vi.stubGlobal("MutationObserver", RecordingObserver);
    workspace.panes = [
      { id: "pane-1", session: stubSession("pty-1") },
      { id: "pane-2", session: stubSession("pty-2") },
    ];
    const host = await mountDeck();
    const colour = (id: string) => paneOf(host, id)?.style.getPropertyValue("--ghostty-pane-color");
    const ring = (id: string) =>
      host.querySelector(`output[data-session="${id}"]`)?.getAttribute("data-pane-color");
    const first = colour("pane-1");
    const second = colour("pane-2");
    expect(first).toBeTruthy();
    expect(second).toBeTruthy();
    expect(first).not.toBe(second);
    expect(frameFor(host, "pty-1")?.style.getPropertyValue("--pane-color")).toBe(first);
    expect(ring("pty-1")).toBe(first);
    expect(ring("pty-2")).toBe(second);
    expect(workspaceProps["splitSizing"]).toBe("equal");

    await act(async () => {
      workspace.activePaneId = "pane-2";
      workspace.mount(stubSession("pty-1"));
    });
    await settle();
    expect(colour("pane-1")).toBe(first);
    expect(colour("pane-2")).toBe(second);
    expect(ring("pty-1")).toBe(second);
    expect(
      paneOf(host, "pane-2")
        ?.querySelector<HTMLElement>("[data-vf-pane-frame]")
        ?.style.getPropertyValue("--pane-color"),
    ).toBe(second);

    await act(async () => {
      workspace.panes = workspace.panes.filter((pane) => pane.id !== "pane-1");
      workspace.panes.push({ id: "pane-3", session: stubSession("pty-3") });
      workspace.refresh();
    });
    await settle();
    expect(colour("pane-2")).toBe(second);
    expect(colour("pane-3")).toBeTruthy();
    expect(colour("pane-3")).not.toBe(first);
    expect(ring("pty-3")).toBe(colour("pane-3"));

    // The theme changes the tint, but both surfaces must move together even
    // though no pane/session identity changed (the deck's publication gate).
    await act(async () => {
      document.documentElement.style.setProperty("--tint-l", "0.74");
      document.documentElement.classList.add("godview-test-dark");
    });
    await vi.waitFor(
      async () => {
        // the class change, as the palette's observer would have heard it
        await act(async () => {
          for (const { observer, callback } of watchingRoot) callback([], observer);
        });
        await settle();
        // Wait for the observer-driven palette publication before reading pane styles.
        expect(host.querySelector("output")?.getAttribute("data-palette-lightness")).toBe("0.74");
        expect(colour("pane-2")).not.toBe(second);
      },
      { timeout: 3_000 },
    );
    expect(ring("pty-1")).toBe(colour("pane-2"));
    expect(frameFor(host, "pty-3")?.style.getPropertyValue("--pane-color")).toBe(colour("pane-3"));
  });

  it("marks the deck so the package's pane rules apply, and frames every pane", async () => {
    workspace.panes = [
      { id: "pane-1", session: stubSession("pty-1") },
      { id: "pane-2", session: stubSession("pty-2", { cwd: "/home/tester/rosetta" }) },
    ];
    const host = await mountDeck();
    expect(host.querySelector(".vf-deck-zoom")?.classList.contains("vf-deck-framed")).toBe(true);
    expect(frameFor(host, "pty-1")).not.toBeNull();
    expect(frameFor(host, "pty-2")).not.toBeNull();
    // The frame is drawn INSIDE ghosttea's own pane element, which is what
    // makes the record's safe areas and the pane's clipping apply to it.
    expect(paneOf(host, "pane-1")?.contains(frameFor(host, "pty-1"))).toBe(true);
  });

  it("draws nothing over the deck but the panes' own frames (GT-6a, record §07)", async () => {
    // The frame arrived in GT-6 while two older chips were still hanging in the
    // deck's corners — `zoom pane` at the top-left, the two-step `kill session`
    // at the top-right — which is exactly where the frame puts the readout and
    // the badge. James's 2026-09-13 pass photographed the collision. §07 names a
    // pane's whole chrome (badge · readout · meter · figure · the pointer's
    // verbs) and neither chip is in it, so this row is the boundary: the deck
    // layer owns the workspace, and every control a user can click belongs to a
    // frame.
    foldRows = [
      managedSummary({ runtimeRunId: "run-1", terminalSessionId: "pty-1", status: "working" }),
    ];
    const host = await mountDeck();
    expect(
      host.querySelector(".vf-godview-zoom"),
      "the zoom chip is the frame's verb now",
    ).toBeNull();
    expect(host.querySelector(".vf-godview-kill"), "the kill chip has no §07 home").toBeNull();
    const zoomHost = host.querySelector<HTMLElement>(".vf-deck-zoom");
    const frame = frameFor(host, "pty-1");
    expect(frame).not.toBeNull();
    // Counted, not just checked for absence: a button that belongs to no frame
    // is chrome over the pane whatever it is called, and the assertion has to
    // fail on the NEXT one as surely as it would have failed on those two.
    const strays = [...(zoomHost?.querySelectorAll("button") ?? [])].filter(
      (button) => frame?.contains(button) !== true,
    );
    expect(strays.map((button) => button.className)).toEqual([]);
    // …and the verbs a working agent's frame does draw are the record's three,
    // so "no chrome" has not quietly become "no affordances".
    expect(verb(frame, "stop")).not.toBeNull();
    expect(verb(frame, "zoom")).not.toBeNull();
  });

  it("gives a shell pane its folder and fullscreen, without agent controls", async () => {
    const host = await mountDeck();
    const frame = frameFor(host, "pty-1");
    expect(frame?.querySelector(".vf-pane-name")?.textContent).toBe("vibe-field");
    expect(frame?.querySelector(".vf-pane-mark")).toBeNull();
    expect(frame?.querySelector(".vf-pane-readout")).toBeNull();
    expect(verb(frame, "zoom")).not.toBeNull();
    expect(verb(frame, "stop")).toBeNull();
    expect(verb(frame, "resume")).toBeNull();
    expect(frame?.querySelector(".vf-pane-meter")).toBeNull();
  });

  it("names the agent in a managed pane and gives it the stop verb", async () => {
    foldRows = [
      managedSummary({
        runtimeRunId: "run-1",
        terminalSessionId: "pty-1",
        kind: "claude",
        label: "Claude",
        status: "working",
        cwd: "/home/tester/vibe-field",
        model: { id: "claude-opus-5", displayName: "Opus 5" },
        contextPercent: 86,
      }),
    ];
    const host = await mountDeck();
    const frame = frameFor(host, "pty-1");
    expect(frame?.querySelector(".vf-pane-mark")).not.toBeNull();
    expect(frame?.querySelector(".vf-header-readout")?.textContent).toContain("Opus 5");
    expect(headerButton(frame, "context")?.textContent).toBe("86%");
    expect(frame?.classList.contains("is-hot")).toBe(true);
    expect(verb(frame, "stop")).not.toBeNull();
    expect(verb(frame, "resume")).toBeNull();
  });

  // PF-23, PF-24 (2026-12-22): an agent's header is buttons, each opening a card over the terminals
  const spending = (usd: number, contextPercent = 40) => {
    const row = managedSummary({
      runtimeRunId: "run-1",
      terminalSessionId: "pty-1",
      kind: "claude",
      label: "Claude",
      model: { id: "claude-opus-5", displayName: "Opus 5" },
      contextPercent,
    });
    return {
      ...row,
      monitor: {
        ...row.monitor,
        usage: { samples: [], costUsd: usd, costCoverage: "complete" },
      } as unknown as NonNullable<typeof row.monitor>,
    };
  };

  it("puts an agent's header in buttons, and a new cost draws its own and no frame", async () => {
    foldRows = [spending(3.35)];
    const host = await mountDeck();
    const frame = frameFor(host, "pty-1");
    expect(frame?.querySelector(".vf-header-readout")?.textContent).toContain("Opus 5");
    expect(headerButton(frame, "context")?.textContent).toBe("40%");
    expect(headerButton(frame, "spend")?.textContent).toContain("~$3.35");
    // the frame's own words are not drawn beside them
    expect(frame?.querySelector(".vf-pane-readout")).toBeNull();
    const drawn = frameDraws.count;
    await act(async () => foldFrame?.([spending(3.41)]));
    await settle();
    expect(headerButton(frame, "spend")?.textContent).toContain("~$3.41");
    expect(frameDraws.count).toBe(drawn);
  });

  // SA-9 (2026-12-24): the spark that started an agent, on its pane
  it("puts the star of the spark that started its agent before a pane's badge, and none on another desktop's session of the same id", async () => {
    const never = (): Promise<never> => Promise.reject(new Error("a star asks fieldd nothing"));
    const at = "2026-12-24T05:00:00.000Z";
    const vela = {
      id: "sp-vela0001",
      name: "Vela",
      face: { seed: 7 },
      agent: "claude",
      profiles: ["this-mac"],
      thinksUnder: "this-mac",
      folder: "/f/vela",
      createdAt: at,
      updatedAt: at,
    };
    const stop = startSparksFeed({
      list: async () => [vela],
      watch: async (onFrame) => {
        onFrame({ revision: 1, rows: [] }, "snapshot");
        return () => undefined;
      },
      watchNeeds: async () => () => undefined,
      watchSparks: async () => () => undefined,
      onReconnected: () => () => undefined,
      answer: never,
      say: never,
      pause: never,
      terminate: never,
      open: never,
      pin: never,
    });
    onTestFinished(stop);
    const startedByVela = (runtimeRunId: string, terminalSessionId: string) => ({
      ...managedSummary({ runtimeRunId, terminalSessionId, status: "working" }),
      origin: { by: "spark", spark: vela.id },
    });
    // the second shows in no pane here; a session of the desktop beside goes by its id
    foldRows = [startedByVela("run-1", "pty-1"), startedByVela("run-2", "s1")];
    const host = await mountDeck();
    const star = (session: string): Element | null | undefined =>
      frameFor(host, session)?.querySelector(".vf-pane-top > .vf-pane-spark");
    expect(star("pty-1")?.getAttribute("title")).toBe("Vela's chat");

    await act(async () => {
      await deckDoor?.attach({ deviceId: "mini", deviceName: "mini", remoteSessionId: "s1" });
    });
    await settle();
    expect(frameFor(host, "s1")).not.toBeNull();
    expect(star("s1")).toBeNull();
  });

  it("opens a header's card beside the panes' element, and closes it when its run leaves the pane", async () => {
    foldRows = [spending(3.35)];
    const host = await mountDeck();
    const card = (): Element | null => host.querySelector(".vf-header-card");
    await act(async () => headerButton(frameFor(host, "pty-1"), "context")?.click());
    expect(card()?.getAttribute("aria-label")).toBe("Context");
    expect(host.querySelector(".vf-deck-zoom")?.contains(card())).toBe(false);
    await act(async () => foldFrame?.([]));
    await settle();
    expect(card()).toBeNull();
  });

  it("a card says the minute its header says, whatever the time is between two of the deck's ticks", async () => {
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
    });
    foldRows = [spending(3.35)];
    // four seconds before its 66th minute
    workspace.panes = [
      {
        id: "pane-1",
        session: stubSession("pty-1", { createdAtMs: Date.now() - 66 * 60_000 + 4_000 }),
      },
    ];
    const host = await mountDeck();
    await act(async () => headerButton(frameFor(host, "pty-1"), "spend")?.click());
    const said = (): (string | undefined)[] => [
      headerButton(frameFor(host, "pty-1"), "spend")?.textContent?.split("·")[0],
      host.querySelector(".vf-header-figure")?.textContent ?? undefined,
    ];
    expect(said()).toEqual(["1h 05m", "1h 05m"]);
    await advanceChromeClock(6_000);
    // a new fact draws the frame between two ticks, still at the last one's time
    await act(async () => foldFrame?.([spending(3.41, 41)]));
    await settle();
    expect(headerButton(frameFor(host, "pty-1"), "context")?.textContent).toBe("41%");
    expect(said()).toEqual(["1h 05m", "1h 05m"]);
    await advanceChromeClock(4_000);
    expect(said()).toEqual(["1h 06m", "1h 06m"]);
  });

  it("asks fieldd's record where a card's run stands in History, and closes the card", async () => {
    foldRows = [spending(3.35)];
    const host = await mountDeck();
    await act(async () => headerButton(frameFor(host, "pty-1"), "context")?.click());
    const card = host.querySelector(".vf-header-card");
    // no overlay owns this deck, so nothing lends it Settings
    const ways = [...(card?.querySelectorAll(".vf-header-way") ?? [])];
    expect(ways.map((way) => way.getAttribute("aria-label"))).toEqual(["Open in History"]);
    requests = [];
    await act(async () => card?.querySelector<HTMLButtonElement>(".vf-header-way")?.click());
    expect(requests).toEqual([
      { method: "index.sessions", params: { nativeSessionIds: ["run-1-native"] } },
    ]);
    expect(host.querySelector(".vf-header-card")).toBeNull();
  });

  it.each(
    ["claude", "grok", "codex"].flatMap((kind) =>
      (["working", "idle"] as const).map((status) => ({ kind, status })),
    ),
  )("ends $kind with one press while $status", async ({ kind, status }) => {
    foldRows = [
      managedSummary({ runtimeRunId: "run-42", terminalSessionId: "pty-1", kind, status }),
    ];
    const host = await mountDeck();
    const stop = verb(frameFor(host, "pty-1"), "stop");
    expect(stop?.getAttribute("aria-label")).toBe("Stop agent");
    await act(async () => stop?.click());
    await settle();
    expect(requests.filter((call) => call.method === "terminal.terminate")).toEqual([
      { method: "terminal.terminate", params: { sessionId: "pty-1" } },
    ]);
    expect(requests.some((call) => call.method === "agent.pause")).toBe(false);
    expect(workspace.panes[0]?.session.id).toBe("born-1");
    expect(paneOf(host, "pane-1")?.querySelector(".vf-pane-launcher")).not.toBeNull();
  });

  it("holds a Stop replacement announced before create answers, then morphs despite a late agent removal", async () => {
    foldRows = [managedSummary({ terminalSessionId: "pty-1", status: "idle" })];
    let answer!: (value: unknown) => void;
    createAnswer = new Promise((resolve) => {
      answer = resolve;
    });
    const host = await mountDeck();
    await act(async () => verb(frameFor(host, "pty-1"), "stop")?.click());
    await settle();
    expect(requests.filter((call) => call.method === "terminal.create")).toHaveLength(1);
    await act(async () =>
      board?.floor([
        terminalInfoOf(stubSession("pty-1") as SessionSummary),
        {
          ...terminalInfoOf(stubSession("born-1") as SessionSummary),
          creationId: (
            requests.find((r) => r.method === "terminal.create")!.params as { creationId: string }
          ).creationId,
        },
      ]),
    );
    await settle();
    expect(host.querySelector('[data-session="born-1"]')).toBeNull();
    await act(async () =>
      answer({
        sessionId: "born-1",
        session: bornSummary("born-1"),
        ...routedTicket("born-1"),
      }),
    );
    await settle();
    expect(workspace.panes[0]?.session.id).toBe("born-1");
    expect(host.querySelectorAll("[data-visual-id]")).toHaveLength(1);
    expect(host.querySelector('[data-session="born-1"]')?.getAttribute("data-visual-id")).toBe(
      "pty-1",
    );
    // The backend still lists the stopped agent until its child finishes reaping.
    expect(board?.rows()).not.toHaveLength(0);
    await act(async () => foldFrame?.([]));
    await settle();
    expect(host.querySelectorAll("[data-visual-id]")).toHaveLength(1);
  });

  it("coalesces Stop across mirrored panes and returns both to one shell after confirmation", async () => {
    workspace.panes = [
      { id: "pane-1", session: stubSession("pty-1") },
      { id: "mirror", session: stubSession("pty-1") },
    ];
    foldRows = [managedSummary({ terminalSessionId: "pty-1", status: "idle" })];
    let finish!: (answer: unknown) => void;
    terminateAnswer = new Promise((resolve) => {
      finish = resolve;
    });
    const host = await mountDeck();
    await act(async () => {
      for (const stop of host.querySelectorAll<HTMLButtonElement>(".vf-pane-verb.is-stop")) {
        stop.click();
        stop.click();
      }
    });
    await settle();
    expect(requests.filter((call) => call.method === "terminal.terminate")).toHaveLength(1);
    expect(requests.filter((call) => call.method === "terminal.create")).toHaveLength(0);
    expect(frameFor(host, "pty-1")?.classList.contains("is-stopping")).toBe(true);
    // The run row may disappear before the termination reply and native metadata.
    await act(async () => foldFrame?.([]));
    await act(async () => finish({ terminated: true }));
    await settle();
    expect(workspace.panes.map((pane) => pane.session.id)).toEqual(["born-1", "born-1"]);
    expect(requests.filter((call) => call.method === "terminal.create")).toHaveLength(1);
  });

  it("creates no replacement when the pane closes while Stop is pending", async () => {
    workspace.panes = [
      { id: "pane-1", session: stubSession("pty-1") },
      { id: "pane-2", session: stubSession("other-shell") },
    ];
    foldRows = [managedSummary({ terminalSessionId: "pty-1", status: "working" })];
    let finish!: (answer: unknown) => void;
    terminateAnswer = new Promise((resolve) => {
      finish = resolve;
    });
    const host = await mountDeck();
    await act(async () => verb(frameFor(host, "pty-1"), "stop")?.click());
    await act(async () => {
      workspace.panes = workspace.panes.slice(1);
      workspace.activePaneId = "pane-2";
      workspace.refresh();
    });
    await act(async () => finish({ terminated: true }));
    await settle();
    expect(requests.filter((call) => call.method === "terminal.create")).toHaveLength(0);
    expect(workspace.panes.map((pane) => pane.session.id)).toEqual(["other-shell"]);
  });

  it("pauses a turn through agent.pause, retaining its pane", async () => {
    foldRows = [
      managedSummary({
        runtimeRunId: "run-42",
        terminalSessionId: "pty-1",
        kind: "claude",
        label: "Claude",
        status: "working",
      }),
    ];
    const host = await mountDeck();
    await act(async () => verb(frameFor(host, "pty-1"), "pause")?.click());
    await settle();
    expect(requests.filter((call) => call.method === "agent.pause")).toEqual([
      { method: "agent.pause", params: { runtimeRunId: "run-42" } },
    ]);
    expect(requests.some((call) => call.method === "terminal.terminate")).toBe(false);
    expect(workspace.panes[0]?.session.id).toBe("pty-1");
    // Delivery is not the same as an observed idle turn.
    expect(frameFor(host, "pty-1")?.classList.contains("is-pausing")).toBe(true);
    await act(async () =>
      foldFrame?.([
        managedSummary({ runtimeRunId: "run-42", terminalSessionId: "pty-1", status: "idle" }),
      ]),
    );
    await settle();
    expect(frameFor(host, "pty-1")?.classList.contains("is-pausing")).toBe(false);
    expect(verb(frameFor(host, "pty-1"), "pause")?.disabled).toBe(true);
    expect(workspace.panes[0]?.session.id).toBe("pty-1");
    expect(requests.some((call) => call.method === "terminal.create")).toBe(false);
  });

  it("keeps the Pause ready when the daemon refuses the interrupt", async () => {
    interruptAnswer = { accepted: false, reason: "the run is not alive" };
    foldRows = [
      managedSummary({
        runtimeRunId: "run-43",
        terminalSessionId: "pty-1",
        status: "working",
      }),
    ];
    const host = await mountDeck();
    await act(async () => verb(frameFor(host, "pty-1"), "pause")?.click());
    await settle();
    expect(requests.some((call) => call.method === "agent.pause")).toBe(true);
    expect(frameFor(host, "pty-1")?.classList.contains("is-pausing")).toBe(false);
  });

  it("reads a THROWN refusal as the state it is, not as a daemon it could not reach", async () => {
    // fieldd refuses the two states a deck actually meets by THROWING: a run
    // whose process has ended (`PRECONDITION_FAILED`, `details.state:
    // "not-alive"`) and one it does not know (`NOT_FOUND`). Only the floor's
    // own refusal comes back as `{accepted: false}`
    // (`fieldd/src/agent-runtime.ts:755–789`). Before GT-6's review the catch
    // logged "could not reach fieldd" at ERROR on a perfectly healthy daemon.
    const rpc = Object.assign(
      new Error(
        "the session is not running under this daemon; interrupt is for a live, observed run",
      ),
      { name: "FielddRpcError", kind: "PRECONDITION_FAILED", details: { state: "not-alive" } },
    );
    interruptAnswer = rpc;
    foldRows = [
      managedSummary({ runtimeRunId: "run-44", terminalSessionId: "pty-1", status: "working" }),
    ];
    const host = await mountDeck();
    await act(async () => verb(frameFor(host, "pty-1"), "pause")?.click());
    await settle();
    expect(requests.filter((call) => call.method === "agent.pause")).toEqual([
      { method: "agent.pause", params: { runtimeRunId: "run-44" } },
    ]);
    // Not delivered, and said as a refusal: the square goes solid again rather
    // than blinking at a turn nobody is stopping.
    expect(frameFor(host, "pty-1")?.classList.contains("is-pausing")).toBe(false);
    // And said at the right level, in the daemon's own word for the state.
    expect(logged.filter((line) => line.event === "renderer.godview.interrupt_failed")).toEqual([]);
    expect(
      logged.filter((line) => line.event === "renderer.godview.interrupt_refused"),
    ).toHaveLength(1);
    expect(logged.find((line) => line.event === "renderer.godview.interrupt_refused")?.level).toBe(
      "info",
    );
  });

  it("refuses a shape the contract does not admit, rather than reading a stray field", async () => {
    // The answer is PARSED now (the contract row exists): a body with no
    // discriminant is not a delivery, whatever else it carries.
    interruptAnswer = { ok: true, accepted: "yes" };
    // An unreadable ANSWER is a different fact from a refused state: the parse
    // throws, nothing names a state, and the error path is the honest one.
    foldRows = [
      managedSummary({ runtimeRunId: "run-45", terminalSessionId: "pty-1", status: "working" }),
    ];
    const host = await mountDeck();
    await act(async () => verb(frameFor(host, "pty-1"), "pause")?.click());
    await settle();
    expect(frameFor(host, "pty-1")?.classList.contains("is-pausing")).toBe(false);
    expect(
      logged.filter((line) => line.event === "renderer.godview.interrupt_failed"),
    ).toHaveLength(1);
  });

  it("does not send Pause to an idle agent", async () => {
    foldRows = [managedSummary({ terminalSessionId: "pty-1", status: "idle" })];
    const host = await mountDeck();
    const pause = verb(frameFor(host, "pty-1"), "pause");
    expect(pause?.disabled).toBe(true);
    await act(async () => pause?.click());
    expect(requests.some((call) => call.method === "agent.pause")).toBe(false);
    expect(verb(frameFor(host, "pty-1"), "stop")?.disabled).toBe(false);
  });

  // ST-D4 (a) — the pane's own words for a Stop fieldd has not heard (`StopPaneState`)
  const stoppingRun = (stop: AgentSessionSummary["stop"]): AgentSessionSummary => ({
    ...managedSummary({
      runtimeRunId: "run-46",
      terminalSessionId: "pty-1",
      kind: "claude",
      label: "Claude",
      status: "working",
    }),
    ...(stop !== undefined ? { stop } : {}),
  });
  const stopState = (host: HTMLElement): HTMLElement | null =>
    frameFor(host, "pty-1")?.parentElement?.querySelector<HTMLElement>(".vf-godview-stop-state") ??
    null;
  const SENT_AT = "2026-10-31T06:00:00.000Z";

  it("follows fieldd's hold on a Stop: nothing while it is sent, Ending the run while fieldd ends it, gone when it is heard", async () => {
    foldRows = [stoppingRun({ sentAt: SENT_AT, stage: "sent" })];
    const host = await mountDeck();
    expect(frameFor(host, "pty-1")).not.toBeNull();
    expect(stopState(host)).toBeNull();
    await act(async () => {
      foldFrame?.([stoppingRun({ sentAt: SENT_AT, stage: "terminating" })]);
    });
    await settle();
    expect(stopState(host)?.getAttribute("data-stop-state")).toBe("ending");
    expect(stopState(host)?.querySelector("button")).toBeNull();
    await act(async () => {
      foldFrame?.([stoppingRun({ sentAt: SENT_AT, stage: "heard", heardBy: "status" })]);
    });
    await settle();
    expect(stopState(host)).toBeNull();
    expect(requests.some((call) => call.method === "terminal.terminate")).toBe(false);
  });

  it("says Still running once fieldd takes the Stop no further, and End run terminates the pane's OWN session", async () => {
    foldRows = [
      stoppingRun({ sentAt: SENT_AT, stage: "resent", unheardAt: "2026-10-31T06:00:06.000Z" }),
    ];
    const host = await mountDeck();
    const state = stopState(host);
    expect(state?.getAttribute("data-stop-state")).toBe("still-running");
    await act(async () => state?.querySelector<HTMLButtonElement>("button")?.click());
    await settle();
    expect(requests.filter((call) => call.method === "terminal.terminate")).toEqual([
      { method: "terminal.terminate", params: { sessionId: "pty-1" } },
    ]);
    // the person's act, never fieldd's: no Stop is sent again
    expect(requests.some((call) => call.method === "agent.pause")).toBe(false);
    expect(logged.some((entry) => entry.event === "renderer.godview.end_run")).toBe(true);
  });

  it.each(["refusal", "malformed reply"])(
    "keeps the agent pane on a Stop %s and permits retry",
    async (failure) => {
      terminateAnswer =
        failure === "refusal"
          ? refused(new FielddRpcError("UNAVAILABLE", "floor unavailable"))
          : Promise.resolve({ terminated: "yes" });
      foldRows = [managedSummary({ terminalSessionId: "pty-1", status: "working" })];
      const host = await mountDeck();
      await act(async () => verb(frameFor(host, "pty-1"), "stop")?.click());
      await settle();
      expect(workspace.panes[0]?.session.id).toBe("pty-1");
      expect(frameFor(host, "pty-1")?.classList.contains("is-stopping")).toBe(false);
      expect(requests.filter((call) => call.method === "terminal.create")).toHaveLength(0);
      expect(logged.some((line) => line.event === "renderer.godview.agent_stop_failed")).toBe(true);
      terminateAnswer = undefined;
      await act(async () => verb(frameFor(host, "pty-1"), "stop")?.click());
      await settle();
      expect(workspace.panes[0]?.session.id).toBe("born-1");
      expect(requests.filter((call) => call.method === "terminal.terminate")).toHaveLength(2);
    },
  );

  it("returns a completed agent to a fresh shell and launcher in the same background pane", async () => {
    workspace.panes = [
      { id: "pane-1", session: stubSession("pty-1") },
      { id: "pane-2", session: stubSession("working-shell") },
      { id: "mirror", session: stubSession("pty-1") },
    ];
    workspace.activePaneId = "pane-2";
    foldRows = [managedSummary({ terminalSessionId: "pty-1", alive: false })];
    const host = await mountDeck();
    // A SessionEnd hook alone cannot replace a PTY that has not actually exited.
    expect(requests.filter((call) => call.method === "terminal.create")).toHaveLength(0);
    await act(async () => {
      for (const pane of workspace.panes) {
        if (pane.session.id === "pty-1")
          pane.session = stubSession("pty-1", { exited: true, exitOutcome: "completed" });
      }
      workspace.refresh();
    });
    await settle();
    expect(workspace.panes.map((pane) => [pane.id, pane.session.id])).toEqual([
      ["pane-1", "born-1"],
      ["pane-2", "working-shell"],
      ["mirror", "born-1"],
    ]);
    expect(workspace.activePaneId).toBe("pane-2");
    // item 464: the shell's birth says the ended agent's PTY it takes the place of
    expect(requests.filter((call) => call.method === "terminal.create")).toEqual([
      {
        method: "terminal.create",
        params: {
          creationId: expect.any(String),
          succeeds: "pty-1",
          cwd: "/project/vibe-field",
          workloadClass: "interactive",
        },
      },
    ]);
    expect(requests.filter((call) => call.method === "terminal.release")).toEqual([
      { method: "terminal.release", params: { sessionId: "pty-1", condition: "exited" } },
    ]);
    expect(frameFor(host, "pty-1")).toBeNull();
    expect(verb(frameFor(host, "born-1"), "resume")).toBeNull();
    expect(paneOf(host, "pane-1")?.querySelector(".vf-pane-launcher")).not.toBeNull();
    expect(foldRows).toHaveLength(1); // Session history was not deleted.
  });

  it.each(["after the shell is drawn", "before the replacement render"])(
    "reaps the stopped agent's replacement when its pane closes %s",
    async (timing) => {
      workspace.panes = [
        { id: "pane-1", session: stubSession("pty-1") },
        { id: "pane-2", session: stubSession("empty-existing") },
      ];
      workspace.activePaneId = "pane-1";
      foldRows = [managedSummary({ terminalSessionId: "pty-1", status: "working" })];
      let finish!: (value: unknown) => void;
      createAnswer = new Promise((resolve) => {
        finish = resolve;
      });
      const host = await mountDeck();
      await act(async () => verb(frameFor(host, "pty-1"), "stop")?.click());
      await act(async () => {
        workspace.panes[0]!.session = stubSession("pty-1", {
          exited: true,
          exitOutcome: "completed",
        });
        workspace.refresh();
      });
      await settle();
      const close = () => {
        workspace.panes = workspace.panes.filter((pane) => pane.id !== "pane-1");
        workspace.activePaneId = "pane-2";
        workspace.refresh();
      };
      await act(async () => {
        finish({ sessionId: "born-1", session: bornSummary("born-1"), ...routedTicket("born-1") });
        // The replacement has landed in the workspace; React may batch its
        // publication with the person's close before the deck observes it.
        for (let i = 0; i < 30 && workspace.panes[0]?.session.id !== "born-1"; i += 1)
          await Promise.resolve();
        expect(workspace.panes[0]?.session.id).toBe("born-1");
        if (timing === "before the replacement render") close();
      });
      if (timing === "after the shell is drawn") {
        await settle();
        await act(async () => close());
      }
      await settle();
      expect(workspace.panes.map((pane) => pane.session.id)).toEqual(["empty-existing"]);
      expect(requests.filter((call) => call.method === "terminal.terminate")).toEqual([
        { method: "terminal.terminate", params: { sessionId: "pty-1" } },
      ]);
      expect(requests.filter((call) => call.method === "terminal.release")).toEqual([
        { method: "terminal.release", params: { sessionId: "pty-1", condition: "exited" } },
        { method: "terminal.release", params: { sessionId: "born-1", condition: "unused" } },
      ]);
    },
  );

  it.each(["shell", "remote", "crash"])("does not reset a %s on exit", async (kind) => {
    workspace.panes = [
      {
        id: "pane-1",
        session: stubSession("pty-1", {
          exited: true,
          exitOutcome: kind === "crash" ? "crashed" : "completed",
        }),
      },
    ];
    if (kind !== "shell") foldRows = [managedSummary({ terminalSessionId: "pty-1", alive: false })];
    if (kind === "remote") remoteSessions.add("pty-1");
    await mountDeck();
    expect(workspace.panes[0]?.session.id).toBe("pty-1");
    expect(requests.filter((call) => call.method === "terminal.create")).toHaveLength(0);
    expect(requests.filter((call) => call.method === "terminal.terminate")).toHaveLength(0);
  });

  it("retains the ended pane if a fresh shell cannot be created", async () => {
    workspace.panes = [
      {
        id: "pane-1",
        session: stubSession("pty-1", {
          exited: true,
          exitOutcome: "completed",
        }),
      },
    ];
    foldRows = [managedSummary({ terminalSessionId: "pty-1", alive: false })];
    createAnswer = refused(new Error("floor unavailable"));
    await mountDeck();
    expect(workspace.panes[0]?.session.id).toBe("pty-1");
    expect(requests.filter((call) => call.method === "terminal.create")).toHaveLength(1);
    expect(requests.filter((call) => call.method === "terminal.terminate")).toHaveLength(0);
    expect(logged.some((line) => line.event === "renderer.godview.agent_exit_shell_failed")).toBe(
      true,
    );
  });

  it.each(["closed", "reassigned", "unmounted"])(
    "releases a late replacement when its pane was %s",
    async (change) => {
      let finish!: (value: unknown) => void;
      createAnswer = new Promise((resolve) => {
        finish = resolve;
      });
      workspace.panes = [
        { id: "pane-1", session: stubSession("pty-1", { exited: true, exitOutcome: "completed" }) },
        { id: "pane-2", session: stubSession("working-shell") },
      ];
      workspace.activePaneId = "pane-2";
      foldRows = [managedSummary({ terminalSessionId: "pty-1", alive: false })];
      await mountDeck();
      expect(requests.filter((call) => call.method === "terminal.create")).toHaveLength(1);
      await act(async () => {
        if (change === "unmounted") {
          root?.unmount();
          root = null;
        } else {
          workspace.panes =
            change === "closed"
              ? workspace.panes.slice(1)
              : [{ id: "pane-1", session: stubSession("other-agent") }, workspace.panes[1]!];
          workspace.refresh();
        }
      });
      await act(async () =>
        finish({
          sessionId: "born-1",
          session: bornSummary("born-1"),
          ...routedTicket("born-1"),
        }),
      );
      await settle();
      expect(workspace.mounts).toEqual([]);
      expect(workspace.activePaneId).toBe("pane-2");
      expect(requests.filter((call) => call.method === "terminal.release")).toEqual([
        { method: "terminal.release", params: { sessionId: "born-1", condition: "unused" } },
      ]);
    },
  );

  it("resumes an ended run with unknown exit outcome and hands its pane the new terminal", async () => {
    workspace.panes = [{ id: "pane-1", session: stubSession("pty-1", { exited: true }) }];
    foldRows = [
      managedSummary({
        runtimeRunId: "run-1",
        terminalSessionId: "pty-1",
        kind: "codex",
        label: "Codex",
        alive: false,
      }),
    ];
    const host = await mountDeck();
    const frame = frameFor(host, "pty-1");
    expect(verb(frame, "resume")).not.toBeNull();
    expect(verb(frame, "stop")).toBeNull();

    await act(async () => verb(frame, "resume")?.click());
    await settle();
    expect(requests.filter((call) => call.method === "agent.resume")).toEqual([
      { method: "agent.resume", params: { runtimeRunId: "run-1" } },
    ]);
    // The new PTY lands in the pane the verb was pressed in (AR-4b's hand-over).
    expect(workspace.mounts).toEqual(["pty-resumed"]);
    expect(workspace.panes[0]?.session.id).toBe("pty-resumed");
  });

  it("re-reads the floor's roster when a pane changes hands (GT-6b)", async () => {
    // The sweep that keeps a displaced PTY reachable. A pane being taken over
    // is exactly when a live session can end up in no pane, so that — and not
    // a timer — is what makes the deck ask the floor what is still alive. The
    // ask is a READ: GT-D10 removed the adopt sweep because it PLACED unseen
    // sessions in panes, and listing one as a row takes no such authority.
    workspace.panes = [{ id: "pane-1", session: stubSession("pty-1", { exited: true }) }];
    foldRows = [
      managedSummary({
        runtimeRunId: "run-1",
        terminalSessionId: "pty-1",
        kind: "codex",
        label: "Codex",
        alive: false,
      }),
    ];
    const host = await mountDeck();
    const asks = (): number => requests.filter((call) => call.method === "terminal.roster").length;
    const atMount = asks();

    await act(async () => verb(frameFor(host, "pty-1"), "resume")?.click());
    await settle();

    expect(workspace.panes[0]?.session.id, "the pane changed hands").toBe("pty-resumed");
    expect(asks(), "the floor is asked what is still alive").toBeGreaterThan(atMount);
  });

  it("reaps the first shell born by the runtime when its attachment is replaced", async () => {
    runtimeBirths.add("pty-1");
    await mountDeck();
    await act(async () => {
      workspace.mount(stubSession("replacement"));
    });
    await settle();
    expect(requests.filter((r) => r.method === "terminal.release")).toEqual([
      { method: "terminal.release", params: { sessionId: "pty-1", condition: "unused" } },
    ]);
  });

  it("reaps an empty shell when another bubble takes its final attachment, before the door replies", async () => {
    const host = await mountDeck();
    await act(async () => {
      await deckDoor?.createTerminal();
    });
    await settle();
    rosterRows = [{ sessionId: "born-1", workloadClass: "interactive", health: "live" }];
    let accept!: (result: unknown) => void;
    releaseAnswer = new Promise((resolve) => {
      accept = resolve;
    });
    expect(host.querySelector('output[data-session="born-1"]')).not.toBeNull();

    await act(async () => {
      workspace.mount(stubSession("replacement"));
    });
    await settle();
    expect(requests.filter((r) => r.method === "terminal.release")).toEqual([
      { method: "terminal.release", params: { sessionId: "born-1", condition: "unused" } },
    ]);
    expect(host.querySelector('output[data-session="born-1"]')).not.toBeNull();
    expect(host.querySelector('output[data-session="replacement"]')).not.toBeNull();
    await act(async () => {
      accept({ accepted: true });
    });
    await settle();
    expect(host.querySelector('output[data-session="born-1"]')).not.toBeNull();
  });

  it("keeps an empty shell while mirrored, then reaps it when the last pane closes", async () => {
    await mountDeck();
    await act(async () => {
      await deckDoor?.createTerminal();
    });
    await settle();
    await act(async () => {
      workspace.panes = [...workspace.panes, { id: "mirror", session: stubSession("born-1") }];
      workspace.refresh();
    });
    await settle();
    await act(async () => {
      workspace.mount(stubSession("replacement"));
    });
    await settle();
    expect(requests.filter((r) => r.method === "terminal.release")).toEqual([]);
    await act(async () => {
      workspace.panes = workspace.panes.filter((pane) => pane.id !== "mirror");
      workspace.refresh();
    });
    await settle();
    expect(requests.filter((r) => r.method === "terminal.release")).toHaveLength(1);
  });

  it("cleans a shell closed during startup by queuing the native conditional check at detach", async () => {
    runtimeBirths.add("pty-1");
    workspace.panes[0]!.session.activity = { kind: "foreground-job" };
    await mountDeck();
    await act(async () => {
      workspace.mount(stubSession("replacement"));
    });
    await settle();
    expect(requests.filter((call) => call.method === "terminal.release")).toHaveLength(1);
    await act(async () => {
      runtimeEvents.dispatchEvent(
        new CustomEvent("session-metadata", { detail: stubSession("pty-1") }),
      );
    });
    await settle();
    expect(requests.filter((call) => call.method === "terminal.release")).toEqual([
      { method: "terminal.release", params: { sessionId: "pty-1", condition: "unused" } },
    ]);
  });

  it.each(["input", "agent", "remote"])(
    "retains a detached shell with %s evidence",
    async (kind) => {
      await mountDeck();
      await act(async () => {
        await deckDoor?.createTerminal();
      });
      await settle();
      if (kind === "input") usedSessions.add("born-1");
      if (kind === "remote") remoteSessions.add("born-1");
      if (kind === "foreground") {
        await act(async () => {
          // the born shell's pane (the focused one it was born in, GV-D4)
          const pane = workspace.panes.find((entry) => entry.session.id === "born-1");
          if (pane === undefined) throw new Error("the born shell is in no pane");
          pane.session = stubSession("born-1", { activity: { kind: "foreground-job" } });
          workspace.refresh();
        });
        await settle();
      }
      if (kind === "agent") {
        await act(async () => {
          foldFrame?.([managedSummary({ terminalSessionId: "born-1" })]);
        });
        await settle();
      }
      await act(async () => {
        workspace.mount(stubSession("replacement"));
      });
      await settle();
      expect(requests.filter((r) => r.method === "terminal.release")).toEqual([]);
    },
  );

  it("retains a cleanup intent when the owner cannot acknowledge it", async () => {
    const host = await mountDeck();
    await act(async () => {
      await deckDoor?.createTerminal();
    });
    await settle();
    rosterRows = [{ sessionId: "born-1", workloadClass: "interactive", health: "live" }];
    let refuse!: (cause: unknown) => void;
    releaseAnswer = new Promise((_resolve, reject) => {
      refuse = reject;
    });
    await act(async () => {
      workspace.mount(stubSession("replacement"));
    });
    await settle();
    expect(host.querySelector('output[data-session="born-1"]')).not.toBeNull();
    await act(async () => {
      refuse(new Error("denied"));
    });
    await settle();
    expect(host.querySelector('output[data-session="born-1"]')).not.toBeNull();
    expect(localStorage.getItem("vf-terminal-release-v1:born-1:unused")).not.toBeNull();
  });

  // GT-D5 (item 186): closing a pane detaches its session. The unused-shell reaper may release
  // only a shell the deck BIRTHED — its own birth receipt (LANDED "records that shell's birth for
  // the launcher and unused-shell reaper. There is no second birth authority"; puppeteer-views'
  // `UnusedPaneSessions`: "never grants ownership to a restored or previously used session").
  // A pane this deck never birthed — a claimed stranger, a pane restored after a reload — closes
  // to a detach even when the floor's lifetime fact says its shell was never used: vf-m1's
  // control run 166c killed exactly that pane (item186/diagnosis.md).
  describe("a pane closes to a detach unless the deck birthed its shell (GT-D5, item 186)", () => {
    /** The floor's own word on a shell this deck never birthed: interactive, never typed into. */
    const unusedOnTheFloor = (id: string): void => {
      nativeSummaries.set(id, bornSummary(id) as unknown as SessionSummary);
    };
    const releases = () => requests.filter((request) => request.method === "terminal.release");
    /** The releases naming this row's own sessions. The module's release outbox keeps a prior
     * row's unacknowledged intent in memory across `disposeTerminalPool` and replays it on the next
     * connect ("retains a cleanup intent…" leaves `born-1`'s), so a row reads its own ids. */
    const releasesOf = (...ids: string[]) =>
      releases().filter((request) =>
        ids.includes((request.params as { sessionId?: string } | undefined)?.sessionId ?? ""),
      );
    const closePane = async (paneId: string): Promise<void> => {
      await act(async () => {
        workspace.panes = workspace.panes.filter((pane) => pane.id !== paneId);
        workspace.refresh();
      });
      await settle();
    };

    it("never releases a claimed stranger — never typed, never born here — when its pane closes", async () => {
      workspace.panes = [
        { id: "pane-1", session: stubSession("pty-1") },
        { id: "pane-2", session: stubSession("stranger") },
      ];
      unusedOnTheFloor("stranger");
      await mountDeck();
      await closePane("pane-2");
      const closed = releasesOf("pty-1", "stranger");
      expect(closed, "the claimed stranger's close released it").toEqual([]);
      expect(requests.filter((request) => request.method === "terminal.terminate")).toEqual([]);
    });

    it("releases nothing when ⌘W closes a restored never-typed split that is the lowest-id, active pane (run 166c)", async () => {
      // After a reload the deck holds panes it never birthed, claimed in id order, the first active:
      // the restored split (never typed), the typed first pane, and the adopted stranger.
      workspace.panes = [
        { id: "pane-a", session: stubSession("3bd34cb1-split") },
        { id: "pane-b", session: stubSession("7360dd56-first") },
        { id: "pane-c", session: stubSession("9e0f1a2b-stranger") },
      ];
      workspace.activePaneId = "pane-a";
      unusedOnTheFloor("3bd34cb1-split");
      nativeSummaries.set("7360dd56-first", {
        ...(bornSummary("7360dd56-first") as unknown as SessionSummary),
        inputUsed: true,
      });
      unusedOnTheFloor("9e0f1a2b-stranger");
      await mountDeck();
      await closePane("pane-a");
      const ids = ["3bd34cb1-split", "7360dd56-first", "9e0f1a2b-stranger"];
      expect(releasesOf(...ids), "the restored split's close released a session").toEqual([]);
      // and the two that remain are as untouched by it
      await closePane("pane-c");
      expect(releasesOf(...ids), "the adopted stranger's close released a session").toEqual([]);
    });

    it("PIN: releases a shell the deck birthed, never typed, as unused when its pane closes", async () => {
      workspace.panes = [
        { id: "pane-1", session: stubSession("pty-1") },
        { id: "pane-2", session: stubSession("pty-2") },
      ];
      await mountDeck();
      await act(async () => {
        await deckDoor?.createTerminal();
      });
      await settle();
      expect(
        workspace.panes.find((pane) => pane.id === "pane-1")?.session.id,
        "the deck's birth lands in the focused pane (GV-D4)",
      ).toBe("born-1");
      await closePane("pane-1");
      expect(releases()).toEqual([
        { method: "terminal.release", params: { sessionId: "born-1", condition: "unused" } },
      ]);
    });
  });

  it("names a fresh split by the folder the deck opened it in, not 'terminal' (PU-14b)", async () => {
    workspace.panes = [
      { id: "pane-1", session: stubSession("pty-1", { cwd: "/home/tester/rosetta" }) },
    ];
    const host = await mountDeck();
    const split = workspaceProps["createSplitSession"] as (
      session: StubSession,
    ) => Promise<{ id: string; cwd: string | null }>;
    expect(typeof split).toBe("function");

    // Ghosttea's own birth door, asked as the workspace asks it and mounted as
    // the workspace mounts what comes back.
    await act(async () => {
      const born = await split(workspace.panes[0]?.session as StubSession);
      expect(born.cwd).toBeNull();
      workspace.mount(born);
    });
    await settle();

    // The floor says nothing about this shell's folder — a shell before its
    // first prompt has announced no OSC 7 — so the badge would read `terminal`
    // if the deck did not remember the folder it asked for the split in.
    // ERRATA (2026-09-25, GT-8b): a ghosttea 0.12.0 floor does say. A local
    // session reports its spawn directory from creation, so this stub's `cwd:
    // null` is the older floor, and the remembered folder is now the fallback
    // for a floor that says nothing rather than the only source.
    expect(frameFor(host, "born-1")?.querySelector(".vf-pane-name")?.textContent).toBe("rosetta");
  });

  it("zooms through the deck's own morph, never ghosttea's remount", async () => {
    workspace.panes = [
      { id: "pane-1", session: stubSession("pty-1") },
      { id: "pane-2", session: stubSession("pty-2") },
    ];
    const host = await mountDeck();
    // happy-dom has no layout engine; supply the stage and pane geometry.
    const stage = host.querySelector<HTMLElement>(".terminal-host")!;
    const pane = paneOf(host, "pane-1")!;
    vi.spyOn(stage, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 1000, 600));
    vi.spyOn(pane, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 500, 600));
    const zoomHost = host.querySelector<HTMLElement>(".vf-deck-zoom");
    expect(zoomHost?.dataset["zoomPhase"]).toBe("idle");
    const otherPane = paneOf(host, "pane-2");
    expect(otherPane?.getAttribute("data-workspace-visible")).toBe("true");
    const zoomVerb = verb(frameFor(host, "pty-1"), "zoom");
    expect(zoomVerb).not.toBeNull();
    await act(async () => zoomVerb?.click());
    expect(zoomHost?.dataset["zoomPhase"]).not.toBe("idle");
    expect(paneOf(host, "pane-1")?.hasAttribute("data-vf-zoom-pane")).toBe(true);
    // The configured workspace zoom route and the button share this controller.
    expect(workspaceProps["onTogglePaneZoom"]).toBeTypeOf("function");
    await act(async () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
    await act(async () => {
      pane.dispatchEvent(Object.assign(new Event("transitionend"), { propertyName: "width" }));
    });
    expect(zoomHost?.dataset["zoomPhase"]).toBe("zoomed");
    expect(paneOf(host, "pane-1")?.getAttribute("data-workspace-visible")).toBe("true");
    expect(paneOf(host, "pane-2")).toBe(otherPane);
    expect(otherPane?.getAttribute("data-workspace-visible")).toBe("false");
  });

  it("leaves a pane's fullscreen when a session lands behind it, and keeps it when it lands in it (GV-D4)", async () => {
    // A session lands in the FOCUSED pane (GV-D4, re-ruled 2026-10-18). A
    // fullscreen pane that is not the focused one covers where it lands, so the
    // fullscreen is left first: the keyboard never goes to a pane nobody can see.
    workspace.panes = [
      { id: "pane-1", session: stubSession("pty-1") },
      { id: "pane-2", session: stubSession("pty-2") },
    ];
    const host = await mountDeck();
    const stage = host.querySelector<HTMLElement>(".terminal-host")!;
    vi.spyOn(stage, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 1000, 600));
    const zoomHost = host.querySelector<HTMLElement>(".vf-deck-zoom");
    /** A pane held fullscreen by its frame's own verb, as a person clicks it. */
    const fullscreen = async (paneId: string, sessionId: string): Promise<void> => {
      const pane = paneOf(host, paneId)!;
      vi.spyOn(pane, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 500, 600));
      await act(async () => verb(frameFor(host, sessionId), "zoom")?.click());
      await act(async () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
      await act(async () => {
        pane.dispatchEvent(Object.assign(new Event("transitionend"), { propertyName: "width" }));
      });
      expect(zoomHost?.dataset["zoomPhase"]).toBe("zoomed");
    };

    // pane-2 fullscreen over pane-1, the focused pane: what lands in pane-1 —
    // its own session, picked again, which moves nothing — lets it go
    await fullscreen("pane-2", "pty-2");
    expect(paneOf(host, "pane-1")?.getAttribute("data-workspace-visible")).toBe("false");
    let outcome: unknown;
    await act(async () => {
      outcome = await deckDoor?.mountLocal("pty-1");
    });
    await settle();
    expect(outcome).toEqual({ state: "mounted", sessionId: "pty-1", placement: "focus" });
    expect(zoomHost?.dataset["zoomPhase"]).toBe("idle");
    expect(paneOf(host, "pane-2")?.hasAttribute("data-vf-zoom-pane")).toBe(false);
    expect(paneOf(host, "pane-1")?.getAttribute("data-workspace-visible")).toBe("true");

    // the focused pane fullscreen: the session from behind it (a body, a row, a
    // search result) lands IN it — a mirror of pane-2's — and it stays up
    await fullscreen("pane-1", "pty-1");
    await act(async () => {
      outcome = await deckDoor?.mountLocal("pty-2");
    });
    await settle();
    expect(outcome).toEqual({ state: "mounted", sessionId: "pty-2", placement: "replace" });
    expect(workspace.panes.map((pane) => [pane.id, pane.session.id])).toEqual([
      ["pane-1", "pty-2"],
      ["pane-2", "pty-2"],
    ]);
    expect(workspace.activePaneId).toBe("pane-1");
    expect(zoomHost?.dataset["zoomPhase"]).toBe("zoomed");
  });

  it("says where a peer's session lives, from the attach that put it there", async () => {
    const host = await mountDeck();
    expect(deckDoor).not.toBeNull();
    let outcome: unknown;
    await act(async () => {
      outcome = await deckDoor?.attach({
        deviceId: "mini",
        deviceName: "mini",
        remoteSessionId: "s1",
      });
    });
    await settle();
    expect(outcome).toMatchObject({ state: "attached", sessionId: "s1" });
    // DS-4e — the pane holds the OWNER's session (its own id), where ghosttea's
    // palette used to hand back a local replica of it
    const frame = frameFor(host, "s1");
    expect(frame).not.toBeNull();
    // GV-D4: it took the focused pane — the one pane showing — and wears its colour
    const paneColor = paneOf(host, "pane-1")?.style.getPropertyValue("--ghostty-pane-color");
    expect(paneColor).toBeTruthy();
    expect(frame?.style.getPropertyValue("--pane-color")).toBe(paneColor);
    expect(workspace.panes.map((pane) => [pane.id, pane.session.id])).toEqual([["pane-1", "s1"]]);
    expect(frameFor(host, "pty-1"), "the session it displaced is still framed").toBeNull();
    expect(frame?.querySelector(".vf-pane-badge-name")?.getAttribute("title")).toContain("on mini");
    expect(frame?.querySelector(".vf-pane-os")).not.toBeNull();
  });

  it("follows the fold: a frame gains its agent when the daemon's next frame names it", async () => {
    const host = await mountDeck();
    expect(frameFor(host, "pty-1")?.querySelector(".vf-pane-mark")).toBeNull();
    await act(async () => {
      foldFrame?.([
        managedSummary({
          runtimeRunId: "run-1",
          terminalSessionId: "pty-1",
          kind: "claude",
          label: "Claude",
          status: "working",
        }),
      ]);
    });
    await settle();
    expect(frameFor(host, "pty-1")?.querySelector(".vf-pane-mark")).not.toBeNull();
  });
});

describe("the empty pane launcher (QL-1)", () => {
  const launcherFor = (host: HTMLElement, sessionId: string): HTMLElement | null =>
    host.querySelector<HTMLElement>(`[data-vf-pane-launcher="${sessionId}"]`);
  const pressIn = (target: Element | null, code: string): KeyboardEvent => {
    const event = new KeyboardEvent("keydown", {
      code,
      key: code === "Enter" ? "Enter" : "",
      altKey: true,
      bubbles: true,
      cancelable: true,
    });
    target?.dispatchEvent(event);
    return event;
  };

  afterEach(() => {
    resetLauncherKeys();
  });

  it("draws on a shell the deck's new-pane door opened, and never on a restored one", async () => {
    const host = await mountDeck();
    // pty-1 was claimed, not born here: no receipt, no launcher
    expect(launcherFor(host, "pty-1")).toBeNull();
    await act(async () => {
      await deckDoor?.createTerminal();
    });
    await settle();
    expect(launcherFor(host, "born-1")?.querySelector(".vf-pane-launcher")).not.toBeNull();
    // the focused pane's launcher owns ⌥0–⌥9, so the tab strip yields (QL-D2)
    expect(launcherOwnsKeys()).toBe(true);
    // the agents came from agent.providers, listed with their keys
    expect(
      [...host.querySelectorAll(".vf-pane-launcher-agent .vf-pane-launcher-nm")].map(
        (name) => name.textContent,
      ),
    ).toEqual(["Claude Code"]);
  });

  it("never draws on a shell born under a runtime a pool retry replaced — its input history went with it", async () => {
    const host = await mountDeck();
    await act(async () => {
      await deckDoor?.createTerminal();
    });
    await settle();
    expect(launcherFor(host, "born-1")).not.toBeNull();
    // typed into, so the launcher goes and the reaper will never close it
    usedSessions.add("born-1");
    nativeSummaries.set("born-1", { ...nativeSummaries.get("born-1")!, inputUsed: true });
    workspace.refresh();
    await settle();
    expect(launcherFor(host, "born-1")).toBeNull();
    // the pool's recovery door: a replacement runtime, which remembers no input
    await act(async () => retryTerminalPool(["born-1"]));
    usedSessions.clear();
    workspace.refresh();
    await settle();
    expect(launcherFor(host, "born-1")).toBeNull();
    expect(launcherOwnsKeys()).toBe(false);
    // ⌥1 over it is the shell's, so no agent replaces (and leaks) the used shell
    // (its pane: the focused one it was born in, GV-D4)
    expect(workspace.panes.find((pane) => pane.id === "pane-1")?.session.id).toBe("born-1");
    await act(async () => {
      pressIn(paneOf(host, "pane-1"), "Digit1");
    });
    await settle();
    expect(requests.filter((call) => call.method === "agent.spawn")).toEqual([]);
  });

  it("restores the launcher for an untouched owned shell after runtime replacement", async () => {
    const host = await mountDeck();
    await act(async () => {
      await deckDoor?.createTerminal();
    });
    await settle();
    expect(launcherFor(host, "born-1")).not.toBeNull();
    await act(async () => retryTerminalPool(["born-1"]));
    runtimeBirths.clear();
    workspace.refresh();
    await settle();
    expect(launcherFor(host, "born-1")).not.toBeNull();
    // A different session takes its pane: the restored unused receipt owns cleanup.
    await act(async () => {
      workspace.panes = [{ id: "pane-1", session: stubSession("pty-2") }];
      workspace.refresh();
    });
    await settle();
    expect(requests.filter((call) => call.method === "terminal.release")).toContainEqual({
      method: "terminal.release",
      params: { sessionId: "born-1", condition: "unused" },
    });
  });

  it("never draws on a peer's pane — attached from the mesh, or a replica the runtime says is remote", async () => {
    const host = await mountDeck();
    await act(async () => {
      await deckDoor?.attach({ deviceId: "mini", deviceName: "mini", remoteSessionId: "s1" });
    });
    await settle();
    // the owner's session is framed (so its pane is there) and shows no launcher
    expect(frameFor(host, "s1")).not.toBeNull();
    expect(launcherFor(host, "s1")).toBeNull();
    expect(launcherOwnsKeys()).toBe(false);
  });

  it("never draws on a remote replica even with a birth receipt", async () => {
    runtimeBirths.add("pty-1");
    remoteSessions.add("pty-1");
    const host = await mountDeck();
    expect(frameFor(host, "pty-1")).not.toBeNull();
    expect(launcherFor(host, "pty-1")).toBeNull();
    expect(launcherOwnsKeys()).toBe(false);
  });

  it("draws on the workspace's first shell, which ghosttea's own receipt names", async () => {
    runtimeBirths.add("pty-1");
    const host = await mountDeck();
    expect(launcherFor(host, "pty-1")).not.toBeNull();
  });

  it.each(["input", "agent", "exited"])("draws on no fresh shell with %s", async (kind) => {
    runtimeBirths.add("pty-1");
    if (kind === "input") usedSessions.add("pty-1");
    if (kind === "exited") {
      workspace.panes = [{ id: "pane-1", session: stubSession("pty-1", { exited: true }) }];
    }
    if (kind === "agent") foldRows = [managedSummary({ terminalSessionId: "pty-1" })];
    const host = await mountDeck();
    expect(launcherFor(host, "pty-1")).toBeNull();
    expect(launcherOwnsKeys()).toBe(false);
  });

  it("claims only the keys routed into a pane that shows a launcher — the monitor and the other panes keep theirs", async () => {
    runtimeBirths.add("pty-1");
    workspace.panes = [
      { id: "pane-1", session: stubSession("pty-1") },
      { id: "pane-2", session: stubSession("pty-2") },
    ];
    const host = await mountDeck();
    expect(launcherFor(host, "pty-1")).not.toBeNull();
    const textarea = document.createElement("textarea");
    paneOf(host, "pane-1")?.append(textarea);
    expect(launcherOwnsKeyEvent({ target: textarea })).toBe(true);
    expect(launcherOwnsKeyEvent({ target: paneOf(host, "pane-2") })).toBe(false);
    expect(launcherOwnsKeyEvent({ target: document.body })).toBe(false);
    // another pane selected: pane-1's launcher rests, and a key that still
    // reaches pane-1 is still its launcher's (it takes the keys of the pane
    // that holds them); pane-2's keys stay the strip's
    workspace.activePaneId = "pane-2";
    workspace.refresh();
    await settle();
    expect(
      launcherFor(host, "pty-1")?.querySelector(".vf-pane-launcher.is-resting"),
    ).not.toBeNull();
    expect(launcherOwnsKeyEvent({ target: textarea })).toBe(true);
    expect(launcherOwnsKeyEvent({ target: paneOf(host, "pane-2") })).toBe(false);
    // put away (⎋ in its pane): its pane's keys are the shell's and the strip's again
    await act(async () => {
      pressIn(textarea, "Escape");
    });
    await settle();
    expect(launcherFor(host, "pty-1")).toBeNull();
    expect(launcherOwnsKeyEvent({ target: textarea })).toBe(false);
  });

  it("opens its field on ⌥↵ and asks index.recent for the pane's own folder", async () => {
    runtimeBirths.add("pty-1");
    const host = await mountDeck();
    await act(async () => {
      pressIn(paneOf(host, "pane-1"), "Enter");
    });
    await settle();
    expect(launcherFor(host, "pty-1")?.querySelector(".vf-pane-launcher.is-open")).not.toBeNull();
    expect(requests.filter((call) => call.method === "index.recent")).toEqual([
      {
        method: "index.recent",
        params: { cwd: "/home/tester/vibe-field", scope: "here", limit: 100 },
      },
    ]);
  });

  it("never hands a launch or a list the floor's raw cwd — another host's OSC 7 URL is no folder here", async () => {
    // this Mac's name, learned from one of its own shells
    localStorage.setItem("vf-godview-device-host-v1", "this-mac");
    runtimeBirths.add("pty-1");
    // a local shell that announced a folder on ANOTHER machine (an ssh session)
    workspace.panes = [
      { id: "pane-1", session: stubSession("pty-1", { cwd: "file://other-mac/Users/peer/src" }) },
    ];
    const host = await mountDeck();
    await act(async () => {
      pressIn(paneOf(host, "pane-1"), "Enter");
    });
    await settle();
    expect(requests.filter((call) => call.method === "index.recent")).toEqual([
      { method: "index.recent", params: { scope: "here", limit: 100 } },
    ]);
    await act(async () => {
      pressIn(paneOf(host, "pane-1"), "Escape");
    });
    await settle();
    await act(async () => {
      pressIn(paneOf(host, "pane-1"), "Digit1");
    });
    await settle();
    expect(requests.filter((call) => call.method === "agent.spawn")).toEqual([
      {
        method: "agent.spawn",
        params: { creationId: expect.any(String), succeeds: "pty-1", provider: "claude" },
      },
    ]);
  });

  it("yields ⎋ to a monitor sheet over the stage — the find sheet's Escape is the sheet's", async () => {
    runtimeBirths.add("pty-1");
    const host = await mountDeck();
    expect(launcherOwnsKeys()).toBe(true);
    await act(async () => setMonitorHoldsKeys(true));
    await settle();
    expect(launcherOwnsKeys()).toBe(false);
    let escaped: KeyboardEvent | undefined;
    await act(async () => {
      escaped = pressIn(paneOf(host, "pane-1"), "Escape");
    });
    await settle();
    expect(escaped?.defaultPrevented).toBe(false);
    // under the sheet the launcher is not drawn (a key into its pane would be
    // its, selected or not); it was not put away by a key it never saw
    expect(launcherFor(host, "pty-1")).toBeNull();
    await act(async () => setMonitorHoldsKeys(false));
    await settle();
    expect(launcherOwnsKeys()).toBe(true);
    expect(launcherFor(host, "pty-1")?.querySelector(".vf-pane-launcher")).not.toBeNull();
  });

  it("selects a resting pane when its launcher is clicked — the portal's pointer never reaches ghosttea's pane", async () => {
    runtimeBirths.add("pty-1");
    workspace.panes = [
      { id: "pane-1", session: stubSession("pty-1") },
      { id: "pane-2", session: stubSession("pty-2") },
    ];
    workspace.activePaneId = "pane-2";
    const host = await mountDeck();
    const resting = launcherFor(host, "pty-1");
    expect(resting?.querySelector(".vf-pane-launcher.is-resting")).not.toBeNull();
    await act(async () => {
      const field = resting?.querySelector<HTMLElement>(".vf-pane-launcher-field");
      field?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true }));
      field?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
      field?.click();
    });
    await settle();
    expect(workspace.activePaneId).toBe("pane-1");
    expect(launcherFor(host, "pty-1")?.querySelector(".vf-pane-launcher.is-resting")).toBeNull();
  });

  it("lands a launch in the launcher's OWN pane when the fresh shell is mirrored in another", async () => {
    runtimeBirths.add("pty-1");
    workspace.panes = [
      { id: "pane-1", session: stubSession("pty-1") },
      { id: "pane-2", session: stubSession("pty-1") },
    ];
    workspace.activePaneId = "pane-2";
    const host = await mountDeck();
    await act(async () => {
      pressIn(paneOf(host, "pane-2"), "Digit1");
    });
    await settle();
    expect(requests.filter((call) => call.method === "agent.spawn")).toHaveLength(1);
    expect(requests.filter((call) => call.method === "terminal.release")).toEqual([]);
    expect(
      host.querySelector('[data-session="pty-launched"]')?.getAttribute("data-visual-id"),
    ).toBe("pty-launched");
    // pane-2's launcher was used, so pane-2 takes the agent; pane-1 keeps the shell
    expect(workspace.panes.map((pane) => [pane.id, pane.session.id])).toEqual([
      ["pane-1", "pty-1"],
      ["pane-2", "pty-launched"],
    ]);
  });

  // Item 464 (2026-11-16): the launch names the shell it replaces (`succeeds`) only while ONE pane
  // shows it. A mirrored shell lives on in the other pane, so the launch names none: other
  // screens keep the live shell's body.
  it("says no `succeeds` for a launch from a shell mirrored in another pane (item 464)", async () => {
    runtimeBirths.add("pty-1");
    workspace.panes = [
      { id: "pane-1", session: stubSession("pty-1") },
      { id: "pane-2", session: stubSession("pty-1") },
    ];
    workspace.activePaneId = "pane-2";
    const host = await mountDeck();
    await act(async () => {
      pressIn(paneOf(host, "pane-2"), "Digit1");
    });
    await settle();
    expect(requests.filter((call) => call.method === "agent.spawn")).toEqual([
      {
        method: "agent.spawn",
        params: {
          creationId: expect.any(String),
          provider: "claude",
          cwd: "/home/tester/vibe-field",
        },
      },
    ]);
  });

  it("launches on ⌥1 into THIS pane, in its folder, and the reaper closes the shell it replaced", async () => {
    runtimeBirths.add("pty-1");
    const host = await mountDeck();
    await act(async () => {
      pressIn(paneOf(host, "pane-1"), "Digit1");
    });
    await settle();
    // a launch sends no profile (QL-D3 as revised): fieldd resolves the default; it says the
    // shell it takes the place of (item 464)
    expect(requests.filter((call) => call.method === "agent.spawn")).toEqual([
      {
        method: "agent.spawn",
        params: {
          creationId: expect.any(String),
          succeeds: "pty-1",
          provider: "claude",
          cwd: "/home/tester/vibe-field",
        },
      },
    ]);
    expect(workspace.panes[0]?.session.id).toBe("pty-launched");
    const releases = requests.filter((call) => call.method === "terminal.release");
    expect(releases.length).toBeGreaterThan(0);
    // Attachment cleanup and explicit handoff may deliver the same idempotent
    // intent again after acknowledgement. Every delivery remains conditional.
    for (const release of releases)
      expect(release).toEqual({
        method: "terminal.release",
        params: { sessionId: "pty-1", condition: "unused" },
      });
    expect(
      host.querySelector('[data-session="pty-launched"]')?.getAttribute("data-visual-id"),
    ).toBe("pty-1");
    expect(launcherFor(host, "pty-1")).toBeNull();
    expect(launcherOwnsKeys()).toBe(false);
  });
  it("launches during shell startup without stranding its shell or changing the bubble identity", async () => {
    runtimeBirths.add("pty-1");
    workspace.panes[0]!.session.activity = { kind: "foreground-job" };
    const host = await mountDeck();
    expect(launcherFor(host, "pty-1")).not.toBeNull();
    await act(async () => {
      pressIn(paneOf(host, "pane-1"), "Digit1");
    });
    await settle();
    expect(workspace.panes[0]?.session.id).toBe("pty-launched");
    const releases = requests.filter((call) => call.method === "terminal.release");
    expect(releases.length).toBeGreaterThan(0);
    // Attachment cleanup and explicit handoff may deliver the same idempotent
    // intent again after acknowledgement. Every delivery remains conditional.
    for (const release of releases)
      expect(release).toEqual({
        method: "terminal.release",
        params: { sessionId: "pty-1", condition: "unused" },
      });
    expect(
      host.querySelector('[data-session="pty-launched"]')?.getAttribute("data-visual-id"),
    ).toBe("pty-1");
  });
  it("keeps a shell that receives input while a click launch is in flight", async () => {
    runtimeBirths.add("pty-1");
    let accept!: () => void;
    spawnGate = new Promise<void>((resolve) => {
      accept = resolve;
    });
    const host = await mountDeck();
    await act(async () => {
      launcherFor(host, "pty-1")
        ?.querySelector<HTMLButtonElement>(".vf-pane-launcher-agent")
        ?.click();
    });
    expect(requests.filter((call) => call.method === "agent.spawn")).toHaveLength(1);
    usedSessions.add("pty-1");
    await act(async () => {
      accept();
    });
    await settle();
    expect(workspace.panes[0]?.session.id).toBe("pty-launched");
    expect(requests.filter((call) => call.method === "terminal.release")).toEqual([]);
    expect(
      host.querySelector('[data-session="pty-launched"]')?.getAttribute("data-visual-id"),
    ).toBe("pty-launched");
  });

  it("keeps committed identity when predecessor cleanup loses its acknowledgement", async () => {
    runtimeBirths.add("pty-1");
    let refuse!: (cause: Error) => void;
    releaseAnswer = new Promise((_resolve, reject) => {
      refuse = reject;
    });
    const host = await mountDeck();
    await act(async () => {
      pressIn(paneOf(host, "pane-1"), "Digit1");
    });
    await settle();
    expect(
      host.querySelector('[data-session="pty-launched"]')?.getAttribute("data-visual-id"),
    ).toBe("pty-1");
    await act(async () => {
      refuse(new Error("termination refused"));
    });
    await settle();
    expect(
      host.querySelector('[data-session="pty-launched"]')?.getAttribute("data-visual-id"),
    ).toBe("pty-1");
  });

  it("names the profile a pane was born under — New · Under Work — marks an agent it holds no sign-in for, and launches under it (SB-3)", async () => {
    const at = "2026-09-30T00:00:00.000Z";
    profileSetsFeed = [
      {
        id: "native",
        kind: "native",
        label: "This Mac",
        default: false,
        createdAt: at,
        personas: [],
      },
      {
        id: "work",
        kind: "managed",
        label: "Work",
        glyph: "briefcase",
        default: true,
        createdAt: at,
        personas: [
          {
            profileId: "w-claude",
            creationId: expect.any(String),
            provider: "claude",
            label: "Claude",
            kind: "managed",
            createdAt: at,
          },
        ],
      },
    ];
    extraProviders = [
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
    const host = await mountDeck();
    await act(async () => {
      await deckDoor?.createTerminal({ profileSet: "work" });
    });
    await settle();
    const launcher = launcherFor(host, "born-1");
    expect(launcher, "a bound birth is a fresh shell like any other").not.toBeNull();
    expect(launcher?.querySelector(".vf-pane-launcher-cap-under")?.textContent).toContain(
      "Under Work",
    );
    expect(launcher?.querySelector('[data-profile-glyph="briefcase"]')).not.toBeNull();
    expect(launcher?.querySelector('[title="Codex · no sign-in"]')).not.toBeNull();
    await act(async () => {
      // the born shell's pane: the focused one it was born in (GV-D4)
      pressIn(paneOf(host, "pane-1"), "Digit1");
    });
    await settle();
    expect(requests.filter((call) => call.method === "agent.spawn")).toEqual([
      {
        method: "agent.spawn",
        params: {
          creationId: expect.any(String),
          succeeds: "born-1",
          provider: "claude",
          cwd: "/home/tester/vibe-field",
          profileSet: "work",
        },
      },
    ]);
  });

  it("keeps the plain caption in a pane born under no profile, even with profiles to name (SB-3)", async () => {
    runtimeBirths.add("pty-1");
    const at = "2026-09-30T00:00:00.000Z";
    profileSetsFeed = [
      {
        id: "native",
        kind: "native",
        label: "This Mac",
        default: true,
        createdAt: at,
        personas: [],
      },
      { id: "work", kind: "managed", label: "Work", default: false, createdAt: at, personas: [] },
    ];
    const host = await mountDeck();
    await settle();
    const launcher = launcherFor(host, "pty-1");
    expect(launcher).not.toBeNull();
    expect(launcher?.querySelector(".vf-pane-launcher-cap-under")).toBeNull();
    expect(launcher?.querySelector("[data-profile-glyph]")).toBeNull();
  });
});

// ---- SB-3 — births under an Agent Profile --------------------------------------
//
// The spawn bloom's choice reaches the floor through the deck's ONE birth door:
// the door's ask rides a ref into ghosttea's synchronous call of the override,
// a split and the agent-exit shell are born under the set of the shell they
// follow, and a refusal is fieldd's answer to one birth — never the pool's fault.

/** The params of every `terminal.create` the deck sent, in order. */
const creates = (): Array<Record<string, unknown>> =>
  requests
    .filter((call) => call.method === "terminal.create")
    .map((call) => call.params as Record<string, unknown>);
const splitDoor = (): ((session: StubSession, axis: string) => Promise<unknown>) =>
  workspaceProps["createSplitSession"] as (session: StubSession, axis: string) => Promise<unknown>;

describe("births under an Agent Profile (SB-3)", () => {
  it("opens a terminal under the asked profile through the same birth door, and names the set fieldd applied", async () => {
    await mountDeck();
    let outcome: unknown;
    await act(async () => {
      outcome = await deckDoor?.createTerminal({ profileSet: "work" });
    });
    expect(outcome).toEqual({
      state: "mounted",
      sessionId: "born-1",
      placement: "replace",
      profileSet: "work",
    });
    expect(creates()).toEqual([
      { cwd: "/home/tester/vibe-field", workloadClass: "interactive", profileSet: "work" },
    ]);
    expect(workspace.mounts).toContain("born-1");
  });

  it("keeps the shell an older fieldd births unbound, and answers without a set", async () => {
    bindsProfiles = false;
    await mountDeck();
    let outcome: unknown;
    await act(async () => {
      outcome = await deckDoor?.createTerminal({ profileSet: "work" });
    });
    expect(outcome).toEqual({ state: "mounted", sessionId: "born-1", placement: "replace" });
    expect(requests.filter((call) => call.method === "terminal.release")).toEqual([]);
  });

  it("gives a ⌘D split the set of the shell it splits; an unbound shell's split and the door's plain create get none", async () => {
    await mountDeck();
    await act(async () => {
      await deckDoor?.createTerminal({ profileSet: "work" });
    });
    await act(async () => {
      await splitDoor()(stubSession("born-1"), "vertical");
    });
    await act(async () => {
      await splitDoor()(stubSession("pty-1"), "vertical");
    });
    // the door's own ask is the whole answer, even from a bound pane
    await act(async () => {
      await deckDoor?.createTerminal();
    });
    expect(creates().map((params) => params["profileSet"])).toEqual([
      "work",
      "work",
      undefined,
      undefined,
    ]);
    // Item 464: none of these takes another session's place. A new terminal in a focused pane
    // whose session runs on (GV-D4: a pane is a viewport) and a ⌘D split say no `succeeds`.
    for (const params of creates()) expect(params).not.toHaveProperty("succeeds");
  });

  it("keeps an unbound pane unbound after its agent exits, even one whose run was under a profile", async () => {
    // the pane's shell was born under none; the agent ran under Work (the
    // default set, QL-D3) — the run never decides the pane's binding
    foldRows = [managedSummary({ terminalSessionId: "pty-1", alive: false, profileSet: "work" })];
    await mountDeck();
    await act(async () => {
      workspace.panes[0]!.session = stubSession("pty-1", {
        exited: true,
        exitOutcome: "completed",
      });
      workspace.refresh();
    });
    await settle();
    expect(creates()).toEqual([
      {
        creationId: expect.any(String),
        succeeds: "pty-1",
        cwd: "/project/vibe-field",
        workloadClass: "interactive",
      },
    ]);
    const paneMeta = workspaceProps["paneMeta"] as (session: unknown, paneId: string) => unknown;
    expect(paneMeta(stubSession("pty-1"), "pane-1")).not.toHaveProperty("profileSet");
  });

  it("keeps a Work pane Work — its ⌘D split, its agent-exit shell and its meta — whatever its agent ran under", async () => {
    await mountDeck();
    // the pane's shell is born under Work — in the focused pane, the one
    // showing (GV-D4, re-ruled 2026-10-18)…
    await act(async () => {
      await deckDoor?.createTerminal({ profileSet: "work" });
    });
    await settle();
    const work = workspace.panes.find((pane) => pane.session.id === "born-1");
    if (work === undefined) throw new Error("the Work shell is in no pane");
    expect(work.id).toBe("pane-1");
    // …and an agent that ran under This Mac takes its place in the pane
    await act(async () => {
      foldFrame?.([
        managedSummary({ terminalSessionId: "agent-pty", alive: true, profileSet: "native" }),
      ]);
      work.session = stubSession("agent-pty");
      workspace.refresh();
    });
    await settle();
    const paneMeta = workspaceProps["paneMeta"] as (session: unknown, paneId: string) => unknown;
    expect(paneMeta(stubSession("agent-pty"), work.id)).toMatchObject({ profileSet: "work" });
    // ⌘D copies the SOURCE pane's set, not the agent's run's
    await act(async () => {
      await splitDoor()(stubSession("agent-pty"), "vertical");
    });
    // the agent exits: its pane returns to a shell under the pane's own set
    await act(async () => {
      foldFrame?.([
        managedSummary({ terminalSessionId: "agent-pty", alive: false, profileSet: "native" }),
      ]);
      work.session = stubSession("agent-pty", {
        exited: true,
        exitOutcome: "completed",
      });
      workspace.refresh();
    });
    await settle();
    expect(creates().map((params) => params["profileSet"])).toEqual(["work", "work", "work"]);
  });

  it("hands the door fieldd's own words for a refused birth and faults nothing — the next birth goes through", async () => {
    const host = await mountDeck();
    const phase = terminalPoolSnapshot().phase;
    createAnswer = refused(
      new FielddRpcError(
        "NOT_FOUND",
        "that profile no longer exists",
        false,
        { set: "work" },
        -32004,
      ),
    );
    let outcome: unknown;
    await act(async () => {
      outcome = await deckDoor?.createTerminal({ profileSet: "work" });
    });
    await settle();
    // defect 2: not "the workspace could not open a terminal"
    expect(outcome).toEqual({ state: "failed", reason: "that profile no longer exists" });
    // defect 1: the deck is not faulted for an answer
    expect(host.querySelector(".vf-godview-deck-fault")).toBeNull();
    expect(terminalPoolSnapshot().fault).toBeNull();
    expect(terminalPoolSnapshot().phase).toBe(phase);
    // no pane changed hands, and none was added for a birth that never was
    expect(workspace.panes.map((pane) => [pane.id, pane.session.id])).toEqual([
      ["pane-1", "pty-1"],
    ]);
    createAnswer = undefined;
    await act(async () => {
      outcome = await deckDoor?.createTerminal({ profileSet: "work" });
    });
    expect(outcome).toEqual({
      state: "mounted",
      sessionId: "born-1",
      placement: "replace",
      profileSet: "work",
    });
  });

  it("still faults the pool when fieldd could not be reached at all", async () => {
    const host = await mountDeck();
    // the client's own error for a request that never reached fieldd: no wire code
    createAnswer = refused(new FielddRpcError("UNAVAILABLE", "connection closed", true));
    await act(async () => {
      await deckDoor?.createTerminal({ profileSet: "work" });
    });
    await settle();
    expect(terminalPoolSnapshot().fault).toEqual({ plane: "fieldd", message: "connection closed" });
    expect(host.querySelector(".vf-godview-deck-fault")).not.toBeNull();
  });

  it("drops the ask of a birth ghosttea fenced, so the next split does not take it", async () => {
    await mountDeck();
    workspace.fenced = true;
    let outcome: unknown;
    await act(async () => {
      outcome = await deckDoor?.createTerminal({ profileSet: "work" });
    });
    expect(outcome).toEqual({ state: "failed", reason: "the workspace could not open a terminal" });
    workspace.fenced = false;
    await act(async () => {
      await splitDoor()(stubSession("pty-1"), "vertical");
    });
    expect(creates().map((params) => params["profileSet"])).toEqual([undefined]);
  });

  it("carries a let-go on Work from the swarm's bloom through the deck's own door to terminal.create {profileSet}, and says so", async () => {
    const at = "2026-09-30T00:00:00.000Z";
    profileSetsFeed = [
      {
        id: "native",
        kind: "native",
        label: "This Mac",
        default: true,
        createdAt: at,
        personas: [],
      },
      { id: "work", kind: "managed", label: "Work", default: false, createdAt: at, personas: [] },
    ];
    /** The overlay's composition: the deck hands its door to the monitor. */
    function Overlay(): ReactElement {
      const [door, setDoor] = useState<MonitorDoor | null>(null);
      const [panes, setPanes] = useState<MonitorPaneFacts>({ sessionIds: [] });
      const view = monitorViewFor("swarm");
      return (
        <>
          <GodviewDeck
            active
            theme="light"
            onPanes={setPanes}
            onRemoteDoor={(next) => {
              deckDoor = next;
              setDoor(next);
            }}
          />
          <GodviewMonitor
            view={view}
            parameters={monitorParameterDefaults(view.parameterGroups)}
            door={door}
            panes={panes}
          />
        </>
      );
    }
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root?.render(
        <GodviewAgentsProvider door={foldDoor()}>
          <Overlay />
        </GodviewAgentsProvider>,
      );
    });
    await settle();
    const field = container.querySelector<HTMLElement>(".vf-monitor-swarm");
    if (field === null) throw new Error("the monitor's swarm never mounted");
    Object.defineProperty(field, "clientWidth", { value: 1280, configurable: true });
    Object.defineProperty(field, "clientHeight", { value: 720, configurable: true });
    Object.defineProperty(field, "setPointerCapture", { value: vi.fn() });
    Object.defineProperty(field, "hasPointerCapture", { value: () => false });
    Object.defineProperty(field, "releasePointerCapture", { value: vi.fn() });
    const pointer = (type: string, x: number, y: number): void => {
      field.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          button: 0,
          buttons: type === "pointerup" ? 0 : 1,
          pointerId: 1,
          clientX: x,
          clientY: y,
        }),
      );
    };
    await act(async () => {
      pointer("pointermove", 640, 420);
      pointer("pointerdown", 640, 420);
      await new Promise((resolve) => setTimeout(resolve, 650));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 120));
    });
    const bud = container.querySelector<HTMLElement>(
      '[data-bloom-bud-kind="profile"][data-bloom-bud-id="work"]',
    );
    if (bud === null) throw new Error("the hold bloomed no Work bud");
    // the bud's geometry is the view's own properties (L18: `--mv-swarm-bloom-*` since MV-5)
    const px = (name: string): number => Number.parseFloat(bud.style.getPropertyValue(name));
    const work = {
      x: px("--mv-swarm-bloom-tx") + px("--mv-swarm-bloom-d") / 2,
      y: px("--mv-swarm-bloom-ty") + px("--mv-swarm-bloom-d") / 2,
    };
    await act(async () => {
      pointer("pointermove", work.x, work.y);
      await new Promise((resolve) => setTimeout(resolve, 40));
      pointer("pointerup", work.x, work.y);
    });
    await settle();
    expect(creates()).toEqual([
      { cwd: "/home/tester/vibe-field", workloadClass: "interactive", profileSet: "work" },
    ]);
    expect(workspace.mounts).toContain("born-1");
    // GV-D4 (re-ruled 2026-10-18): the bloom's birth took the focused pane
    expect(container.querySelector(".vf-monitor-ack")?.textContent).toBe(
      "terminal opened under Work in the active pane",
    );
    expect(workspace.panes.map((pane) => [pane.id, pane.session.id])).toEqual([
      ["pane-1", "born-1"],
    ]);
  });
});

// M49 / MV-8b — the deck's chrome behind its boundaries: each pane's frame, the
// frames as a whole and the launchers. A throw in any of them says so where it
// stood, and the terminals, the deck, its door and the monitor beside it stay
// standing: the deck builds the door, so a piece that took the deck down would
// take the monitor's rows with it (GT-D17).
describe("the deck's chrome behind its boundaries (M49)", () => {
  afterEach(() => {
    vi.useRealTimers();
    chromeFaults.frameFor.clear();
    chromeFaults.frames = false;
    chromeFaults.launchers = false;
  });

  /** The overlay's composition: the deck hands its door to the monitor. */
  function Scene(): ReactElement {
    const [door, setDoor] = useState<MonitorDoor | null>(null);
    const [panes, setPanes] = useState<MonitorPaneFacts>({ sessionIds: [] });
    const view = monitorViewFor("list");
    return (
      <>
        <GodviewDeck
          active
          theme="light"
          onPanes={setPanes}
          onRemoteDoor={(next) => {
            deckDoor = next;
            setDoor(next);
          }}
        />
        <GodviewMonitor
          view={view}
          parameters={monitorParameterDefaults(view.parameterGroups)}
          door={door}
          panes={panes}
        />
      </>
    );
  }

  async function mountScene(): Promise<HTMLElement> {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container, { onCaughtError: () => undefined });
    await act(async () => {
      root?.render(
        <GodviewAgentsProvider door={foldDoor()}>
          <Scene />
        </GodviewAgentsProvider>,
      );
    });
    await settle();
    return container;
  }

  /** What the boundaries say, where the deck's pieces stood. */
  const said = (host: HTMLElement): string[] =>
    [...host.querySelectorAll('.vf-deck-zoom > span[role="status"]')].map(
      (status) => status.textContent ?? "",
    );
  const launcherFor = (host: HTMLElement, sessionId: string): HTMLElement | null =>
    host.querySelector<HTMLElement>(`[data-vf-pane-launcher="${sessionId}"]`);
  /** The deck and the monitor as mounted: the same elements after a failure
   * prove that nothing above the failed piece remounted. */
  const standing = (host: HTMLElement) => ({
    zoom: host.querySelector(".vf-deck-zoom"),
    pane1: paneOf(host, "pane-1"),
    pane2: paneOf(host, "pane-2"),
    stage: host.querySelector(".vf-godview-monitor-stage"),
    view: host.querySelector("[data-monitor-view-root]"),
  });
  function expectStillStanding(host: HTMLElement, before: ReturnType<typeof standing>): void {
    const after = standing(host);
    for (const part of ["zoom", "pane1", "pane2", "stage", "view"] as const) {
      expect(before[part], part).not.toBeNull();
      expect(after[part], part).toBe(before[part]);
      expect(after[part]?.isConnected, part).toBe(true);
    }
    expect(deckDoor).not.toBeNull();
  }

  beforeEach(() => {
    workspace.panes = [
      { id: "pane-1", session: stubSession("pty-1") },
      { id: "pane-2", session: stubSession("pty-2") },
    ];
  });

  it("one pane's frame failing takes that frame alone: the other pane's, the terminals, the door and the monitor stand, and a new fact for it tries again", async () => {
    const host = await mountScene();
    expect(frameFor(host, "pty-1")).not.toBeNull();
    expect(frameFor(host, "pty-2")).not.toBeNull();
    const before = standing(host);

    // the pane's summary moves (a fact its frame is handed), and its read throws
    chromeFaults.frameFor.add("pty-1");
    await act(async () => {
      const [first] = workspace.panes;
      if (first !== undefined) first.session = stubSession("pty-1", { cwd: "/home/tester/a" });
      workspace.refresh();
    });
    await settle();
    expect(frameFor(host, "pty-1")).toBeNull();
    expect(frameFor(host, "pty-2")).not.toBeNull();
    expect(said(host)).toEqual(["Pane frame unavailable"]);
    expectStillStanding(host, before);

    // the next fact for that pane is a reason to try again, at the end of the
    // boundary's first window at the latest
    chromeFaults.frameFor.clear();
    holdChromeClock();
    await act(async () => {
      const [first] = workspace.panes;
      if (first !== undefined) first.session = stubSession("pty-1", { cwd: "/home/tester/b" });
      workspace.refresh();
    });
    await settle();
    await advanceChromeClock();
    await settle();
    expect(frameFor(host, "pty-1")).not.toBeNull();
    expect(said(host)).toEqual([]);
    expectStillStanding(host, before);
  });

  it("the frames failing whole leave the launchers, the terminals, the door and the monitor", async () => {
    const host = await mountScene();
    await act(async () => {
      await deckDoor?.createTerminal();
    });
    await settle();
    expect(launcherFor(host, "born-1")?.querySelector(".vf-pane-launcher")).not.toBeNull();
    const before = standing(host);

    chromeFaults.frames = true;
    await act(async () => workspace.refresh());
    await settle();
    expect(said(host)).toEqual(["Pane frames unavailable"]);
    expect(host.querySelector("[data-vf-pane-frame]")).toBeNull();
    expect(launcherFor(host, "born-1")?.querySelector(".vf-pane-launcher")).not.toBeNull();
    expectStillStanding(host, before);
  });

  it("the launchers failing leave every frame, the terminals, the door and the monitor", async () => {
    const host = await mountScene();
    await act(async () => {
      await deckDoor?.createTerminal();
    });
    await settle();
    expect(launcherFor(host, "born-1")).not.toBeNull();
    const before = standing(host);

    chromeFaults.launchers = true;
    await act(async () => workspace.refresh());
    await settle();
    expect(said(host)).toEqual(["Launchers unavailable"]);
    expect(launcherFor(host, "born-1")).toBeNull();
    expect(frameFor(host, "born-1")).not.toBeNull();
    expect(frameFor(host, "pty-2")).not.toBeNull();
    expectStillStanding(host, before);
  });
});
