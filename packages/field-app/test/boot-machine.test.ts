import { type DesktopShellState, IPC_CHANNELS } from "@vibefield/contracts";
import type { FielddClient } from "@vibefield/fieldd-client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BootMachineDeps, BootPhase, WorkspaceModule } from "../src/boot/machine";
import { createBootMachine, FAILED_START, PLUGINS_CLOSE_MS } from "../src/boot/machine";
import type { FieldHost } from "../src/host";
import type { RendererLogger } from "../src/logging";

// The §12.5 regression suite for the central boot decisions (ESR §5.4.2 + §12.4–12.5;
// design-03 §4.3 v0.3). The machine is framework-free and every seam is injected, so
// these drive it with no DOM: a fake FieldHost, a fake workspace module whose DocManager
// is a hand-driven store, a scripted `now`/`raf` pair (the frame-stability streak is exact),
// a recorded `mark`, and fake timers so the stability cap fires on command. The reveal law
// under test: `interactive` only after the document warms (DocManager phase "ready") AND the
// frame gate passes — or its bounded cap forces a logged degraded reveal.

type FakeState = {
  phase: "loading" | "ready";
  loading: { stage: string; progress: number } | null;
};

/** The workspace module's DocManager, hand-driven: the machine constructs it via
 * `new mod.DocManager(client)`, so each instance registers itself for the test to reach. */
class FakeManager {
  static instances: FakeManager[] = [];
  /** Set to make the NEXT construction throw once — the only way to fail the
   * boot at a step past the onboarding hold, which is what the retry-after-
   * completion case needs. */
  static failNext = false;
  state: FakeState = { phase: "loading", loading: { stage: "opening doc", progress: 0 } };
  private readonly listeners = new Set<() => void>();
  constructor(readonly client: unknown) {
    if (FakeManager.failNext) {
      FakeManager.failNext = false;
      throw new Error("document open failed");
    }
    FakeManager.instances.push(this);
  }
  getState = (): FakeState => this.state;
  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  /** Test control: advance the warm pipeline and notify the machine's warming subscriber. */
  emit(next: FakeState): void {
    this.state = next;
    for (const fn of [...this.listeners]) fn();
  }
}

const workspaceModule = {
  DocManager: FakeManager,
  FieldView: () => null,
  FielddProvider: ({ children }: { children?: unknown }) => children,
  // P8b-3: the machine starts the staged load as soon as the workspace chunk
  // lands and awaits it just before opening the document. Empty here — what
  // this suite tests is the boot ORDER, and staged-loader.test owns the load.
  prepareFieldPlugins: async () => ({ generation: -1, staged: [], bundled: [] }),
} as unknown as WorkspaceModule;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Flush the microtask queue. The boot path is pure microtasks up to `await stabilize()`
 * (the only real timer is the cap), so this deterministically advances run() as far as its
 * pending awaits allow — it can never overrun a genuinely-pending promise. */
async function flush(): Promise<void> {
  for (let i = 0; i < 25; i++) await Promise.resolve();
}

/** VibeField's insides (DESIGN.md §9; AO-L8's list): words a sentence the boot shows a person never holds — Electron's
 * wrapping, an error's class, the daemon and its exit. "code" and "signal" fit the failed start's one sentence; a row
 * that reuses the list (item 281's stage words) checks that each word fits its own sentence. */
const INSIDE_WORDS = [
  "Error invoking",
  "window-bootstrap",
  "SupervisorError",
  "Error:",
  "fieldd",
  "daemon",
  "code",
  "signal",
  "pairing",
  "keychain",
] as const;

function harness(
  opts: {
    stableFrames?: number;
    frameBudgetMs?: number;
    stabilityCapMs?: number;
    /** Absent = a shell with no supervisor bridge, which is the default a
     * browser harness has and the state every pre-UA-3w test ran in. */
    usersUpdate?: FieldHost["usersUpdate"];
    onDesktopState?: FieldHost["onDesktopState"];
    vaultMaintenance?: FieldHost["vaultMaintenance"];
    forceOnboarding?: boolean;
    /** FG-L6's floor; off unless a row is about it. */
    floorMs?: number;
    isHidden?: () => boolean;
    /** BootRoot's part on a returning boot (FG-2): its ground opens and hands the desk over the
     * moment the machine is at `handing-over`. "held" keeps it, for the rows about the hold. The
     * Setup Assistant's last beat is always the row's own to give. */
    ground?: "opens" | "held";
  } = {},
) {
  const marks: string[] = [];
  const rafCbs: Array<() => void> = [];
  let clock = 0;

  const getConnection = vi.fn();
  const importWorkspace = vi.fn();
  const clientStub = { close: () => {} } as unknown as FielddClient;
  const makeClient = vi.fn(() => clientStub);
  const info = vi.fn<RendererLogger["info"]>();
  const warn = vi.fn<RendererLogger["warn"]>();
  const error = vi.fn<RendererLogger["error"]>();
  const logger: RendererLogger = {
    child: () => logger,
    trace: vi.fn(),
    debug: vi.fn(),
    info,
    warn,
    error,
    fatal: vi.fn(),
    isLevelEnabled: () => true,
  };
  const host = {
    logger,
    getConnection,
    onPrepareClose: () => () => {},
    completeClose: () => {},
    ...(opts.forceOnboarding === undefined ? {} : { forceOnboarding: opts.forceOnboarding }),
    ...(opts.usersUpdate === undefined ? {} : { usersUpdate: opts.usersUpdate }),
    onDesktopState: opts.onDesktopState,
    vaultMaintenance: opts.vaultMaintenance,
  } as unknown as FieldHost;

  const deps: BootMachineDeps = {
    host,
    importWorkspace: importWorkspace as unknown as () => Promise<WorkspaceModule>,
    makeClient,
    raf: (cb) => {
      rafCbs.push(cb);
    },
    now: () => clock,
    mark: (name) => {
      marks.push(name);
    },
    frameBudgetMs: opts.frameBudgetMs ?? 16,
    stableFrames: opts.stableFrames ?? 3,
    stabilityCapMs: opts.stabilityCapMs ?? 100_000,
    floorMs: opts.floorMs ?? 0,
    ...(opts.isHidden === undefined ? {} : { isHidden: opts.isHidden }),
  };

  const machine = createBootMachine(deps);
  if ((opts.ground ?? "opens") === "opens") {
    machine.subscribe(() => {
      if (machine.view().phase === "handing-over" && machine.onboarding === null) {
        machine.revealDesk();
      }
    });
  }
  return {
    machine,
    marks,
    getConnection,
    importWorkspace,
    makeClient,
    clientStub,
    info,
    warn,
    error,
    /** Set the scripted clock to `at`, then run the next queued rAF tick. */
    fireFrame(at: number) {
      clock = at;
      const cb = rafCbs.shift();
      if (cb === undefined) throw new Error("no raf frame queued");
      cb();
    },
  };
}

type Harness = ReturnType<typeof harness>;

/** The DocManager the machine constructed — throws (and narrows away `undefined`) if the
 * boot never reached opening-document. */
function firstManager(): FakeManager {
  const mgr = FakeManager.instances[0];
  if (mgr === undefined) throw new Error("DocManager was never constructed");
  return mgr;
}

/** start() → bootstrap resolves → workspace resolves → warm to "ready" → parked at
 * `await stabilize()` (view "stabilizing", one rAF tick queued, clock at 0 = `last`). */
async function bootToStabilizing(h: Harness): Promise<FakeManager> {
  h.getConnection.mockResolvedValue({ port: 4242, token: "abc" });
  h.importWorkspace.mockResolvedValue(workspaceModule);
  h.machine.start();
  await flush();
  const mgr = firstManager();
  mgr.emit({ phase: "ready", loading: null });
  await flush();
  return mgr;
}

/** UA-3w — a freshly minted user: the one record shape that opens the wizard. */
const NEW_USER = {
  userId: "01J8ZQ7W9K3M5N7P9R1T3V5X7Z",
  fuid: 1,
  name: "james",
  resident: true,
  onboarded: false,
};

/** start() → bootstrap + workspace resolve → parked wherever the §6 gate left
 * it: holding at `onboarding`, or already past it and warming. */
async function bootToOnboarding(h: Harness): Promise<void> {
  h.getConnection.mockResolvedValue({ port: 4242, token: "abc" });
  h.importWorkspace.mockResolvedValue(workspaceModule);
  h.machine.start();
  await flush();
}

/** Fire `need` frames whose deltas stay under budget — the clean streak that reveals. */
async function feedCleanFrames(h: Harness, need = 3, budget = 16): Promise<void> {
  const step = Math.floor(budget / 2);
  for (let i = 1; i <= need; i++) h.fireFrame(i * step);
  await flush();
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeManager.instances = [];
  FakeManager.failNext = false;
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("boot machine (ESR slice 4 — splash-gated boot)", () => {
  const tray: DesktopShellState["tray"] = {
    availability: "available",
    placement: "visible",
    backgroundShellEffective: false,
    issue: null,
  };
  it("shows the vault's pause on a late desktop snapshot and resumes after a tray reconnect", async () => {
    let publish!: (state: DesktopShellState) => void;
    const stop = vi.fn();
    const h = harness({
      onDesktopState: (handler) => {
        publish = handler;
        return stop;
      },
    });
    h.getConnection
      .mockRejectedValueOnce(new Error("private volume path"))
      .mockResolvedValue({ port: 4242, token: "abc" });
    h.importWorkspace.mockResolvedValue(workspaceModule);
    h.machine.start();
    await flush();
    expect(h.machine.view().unavailable?.reason).toBe(FAILED_START);
    const away = {
      drive: "Studio SSD",
      folder: "VibeField Vault",
      present: false,
      bytes: 78_100_000_000,
      checkedAt: 5,
    };
    const fieldd = { service: "fieldd", state: "vault-offline", vault: away } as const;
    publish({ tray, fieldd });
    // the pause is main's own state, whole: the splash draws its screen from it
    expect(h.machine.view().unavailable).toEqual({
      phase: "requesting-bootstrap",
      reason: "Studio SSD isn’t connected",
      retryable: true,
      pause: fieldd,
    });
    expect(JSON.stringify(h.machine.view().unavailable)).not.toContain("private volume path");
    expect(h.makeClient).not.toHaveBeenCalled();
    // the same state said again changes nothing a subscriber would redraw for
    const before = h.machine.view();
    publish({ tray, fieldd: { ...fieldd, vault: { ...away } } });
    expect(h.machine.view()).toBe(before);
    publish({ tray, fieldd: null });
    await flush();
    expect(h.getConnection).toHaveBeenCalledTimes(2);
    expect(h.machine.view().unavailable).toBeNull();
    expect(stop).toHaveBeenCalledOnce();
  });

  it.each([
    ["vault-wrong-drive", "This isn’t your vault’s drive"],
    ["vault-unclean", "VibeField stopped suddenly last time"],
    ["vault-incompatible", "This VibeField can’t open your vault"],
    ["vault-offline", "VibeField can’t open your vault"],
  ] as const)("draws a pause screen for %s, by its headline", async (state, headline) => {
    const h = harness({
      onDesktopState: (handler) => {
        handler({ tray, fieldd: { service: "fieldd", state } });
        return () => {};
      },
    });
    h.getConnection.mockRejectedValue(new Error("private"));
    h.importWorkspace.mockResolvedValue(workspaceModule);
    h.machine.start();
    await flush();
    expect(h.machine.view().unavailable).toMatchObject({
      reason: headline,
      retryable: true,
      pause: { state },
    });
    expect(h.machine.view().unavailable?.retryLabel).toBeUndefined();
  });

  it.each([
    ["vault-busy", "Check again"],
    ["vault-maintenance", "Check again"],
  ] as const)("keeps the splash's one sentence for %s, with its act", async (state, label) => {
    const h = harness({
      onDesktopState: (handler) => {
        handler({ tray, fieldd: { service: "fieldd", state } });
        return () => {};
      },
    });
    h.getConnection.mockRejectedValue(new Error("private"));
    h.importWorkspace.mockResolvedValue(workspaceModule);
    h.machine.start();
    await flush();
    const view = h.machine.view().unavailable;
    expect(view).toMatchObject({ retryable: true, retryLabel: label });
    expect(view?.pause).toBeUndefined();
    expect(view?.reason).toMatch(/vault/i);
  });

  it("holds the pause screen while a start is tried from it, and says the next pause without a flash", async () => {
    let publish!: (state: DesktopShellState) => void;
    const h = harness({
      onDesktopState: (handler) => {
        publish = handler;
        return () => {};
      },
    });
    const second = deferred<{ port: number; token: string }>();
    h.getConnection
      .mockRejectedValueOnce(new Error("paused"))
      .mockReturnValueOnce(second.promise)
      .mockRejectedValue(new Error("paused again"));
    h.importWorkspace.mockResolvedValue(workspaceModule);
    h.machine.start();
    await flush();
    const offline = { service: "fieldd", state: "vault-offline" } as const;
    publish({ tray, fieldd: offline });
    const seen: Array<string | null> = [];
    h.machine.subscribe(() => seen.push(h.machine.view().unavailable?.reason ?? null));

    h.machine.retry();
    expect(h.machine.view().unavailable).toMatchObject({ pause: offline, checking: true });
    second.reject(new Error("still paused"));
    await flush();
    // the screen stood through the try: neither the splash's bar nor a failed start's sentence was shown
    expect(h.machine.view().unavailable).toMatchObject({ pause: offline });
    expect(h.machine.view().unavailable?.checking).toBeUndefined();
    expect(seen).not.toContain(null);
    expect(seen).not.toContain(FAILED_START);

    // main says a different pause after the next try: the screen follows it
    h.machine.retry();
    await flush();
    publish({ tray, fieldd: { service: "fieldd", state: "vault-unclean" } });
    expect(h.machine.view().unavailable).toMatchObject({ pause: { state: "vault-unclean" } });
    expect(seen).not.toContain(FAILED_START);
  });

  it("stops saying a pause the vault no longer keeps, when the start still failed", async () => {
    let publish!: (state: DesktopShellState) => void;
    const h = harness({
      onDesktopState: (handler) => {
        publish = handler;
        return () => {};
      },
    });
    h.getConnection.mockRejectedValue(new Error("crashed"));
    h.importWorkspace.mockResolvedValue(workspaceModule);
    h.machine.start();
    await flush();
    publish({ tray, fieldd: { service: "fieldd", state: "vault-offline" } });
    h.machine.retry();
    await flush();
    // this try failed for another reason, and main's state says the field service is restarting
    publish({ tray, fieldd: { service: "fieldd", state: "recovering", attempt: 1, of: 3 } });
    expect(h.machine.view().unavailable).toEqual({
      phase: "requesting-bootstrap",
      reason: FAILED_START,
      retryable: true,
    });
    expect(h.getConnection).toHaveBeenCalledTimes(2);
  });

  it("says nothing of a pause while VibeField quits", async () => {
    const h = harness({
      onDesktopState: (handler) => {
        handler({
          tray,
          quitting: true,
          fieldd: { service: "fieldd", state: "vault-offline" },
        } as DesktopShellState);
        return () => {};
      },
    });
    h.getConnection.mockRejectedValue(new Error("private"));
    h.importWorkspace.mockResolvedValue(workspaceModule);
    h.machine.start();
    await flush();
    expect(h.machine.view().unavailable).toMatchObject({ reason: FAILED_START });
    expect(h.machine.view().unavailable?.pause).toBeUndefined();
  });

  it("paints a splash face with an honest stage before bootstrap resolves (delayed fieldd)", async () => {
    const h = harness();
    const conn = deferred<{ port: number; token: string }>();
    const ws = deferred<WorkspaceModule>();
    h.getConnection.mockReturnValue(conn.promise);
    h.importWorkspace.mockReturnValue(ws.promise);

    h.machine.start();
    // The workspace import fired concurrently, BEFORE the connection could resolve.
    expect(h.importWorkspace).toHaveBeenCalledTimes(1);
    const view = h.machine.view();
    expect(view.phase).toBe("requesting-bootstrap");
    expect(view.stage).toBe("waking the daemon");
    expect(view.unavailable).toBeNull();

    // Resolve later → the machine proceeds; the concurrent import is not repeated.
    conn.resolve({ port: 4242, token: "abc" });
    await flush();
    ws.resolve(workspaceModule);
    await flush();
    expect(h.machine.ready).not.toBeNull();
    expect(h.importWorkspace).toHaveBeenCalledTimes(1);
  });

  it("full happy path: bootstrap → client → workspace → document → warm → stabilize → hand over → interactive", async () => {
    const h = harness();
    const conn = deferred<{ port: number; token: string }>();
    const ws = deferred<WorkspaceModule>();
    h.getConnection.mockReturnValue(conn.promise);
    h.importWorkspace.mockReturnValue(ws.promise);

    const phases: BootPhase[] = [];
    h.machine.subscribe(() => {
      const p = h.machine.view().phase;
      if (phases[phases.length - 1] !== p) phases.push(p);
    });

    h.machine.start();
    await flush();
    conn.resolve({ port: 4242, token: "abc" });
    await flush();
    ws.resolve(workspaceModule);
    await flush();

    // opening-document: ready is set, DocManager constructed with the made client.
    const mgr = firstManager();
    expect(mgr.client).toBe(h.clientStub);
    expect(h.machine.client).toBe(h.clientStub);
    expect(h.machine.ready?.manager).toBe(mgr);
    expect(h.machine.ready?.mod).toBe(workspaceModule);

    // warming: the DocManager's honest stage/progress pass through the view verbatim.
    mgr.emit({ phase: "loading", loading: { stage: "fetching board", progress: 0.25 } });
    expect(h.machine.view()).toMatchObject({
      phase: "warming",
      stage: "fetching board",
      progress: 0.25,
    });
    mgr.emit({ phase: "loading", loading: { stage: "preparing previews", progress: 0.6 } });
    expect(h.machine.view()).toMatchObject({
      phase: "warming",
      stage: "preparing previews",
      progress: 0.6,
    });

    // phase "ready" → stabilizing gate.
    mgr.emit({ phase: "ready", loading: null });
    await flush();
    expect(h.machine.view()).toMatchObject({
      phase: "stabilizing",
      stage: "settling",
      progress: 1,
    });

    // N clean frames → handed over (the ground opens at once here) → interactive, un-degraded.
    await feedCleanFrames(h);
    expect(h.machine.view().phase).toBe("interactive");
    expect(h.machine.view().degradedReveal).toBe(false);
    expect(h.machine.view().stage).toBe("");

    expect(phases).toEqual([
      "requesting-bootstrap",
      "connecting-fieldd",
      "opening-document",
      "warming",
      "stabilizing",
      "handing-over",
      "interactive",
    ]);
  });

  it("applies main's terminal selector before workspace preparation can prewarm the pool", async () => {
    const h = harness();
    const order: string[] = [];
    const configureTerminalPool = vi.fn(() => order.push("configure"));
    const prepareFieldPlugins = vi.fn(async () => {
      order.push("prepare");
      return { generation: -1, staged: [], bundled: [] };
    });
    const mod = {
      ...workspaceModule,
      configureTerminalPool,
      prepareFieldPlugins,
    } as unknown as WorkspaceModule;
    const terminal = {
      transport: "routed" as const,
      defaultShell: "/bin/zsh",
      home: "/Users/test",
    };
    h.getConnection.mockResolvedValue({ port: 4242, token: "abc", terminal });
    h.importWorkspace.mockResolvedValue(mod);

    h.machine.start();
    await flush();

    expect(configureTerminalPool).toHaveBeenCalledWith(terminal);
    expect(order.slice(0, 2)).toEqual(["configure", "prepare"]);
  });

  it("hands the desk's pictures the window's client before a plugin or a board could ask for one", async () => {
    const h = harness();
    const order: string[] = [];
    const configureDeskPictures = vi.fn((_client: unknown) => order.push("pictures"));
    const prepareFieldPlugins = vi.fn(async () => {
      order.push("prepare");
      return { generation: -1, staged: [], bundled: [] };
    });
    h.getConnection.mockResolvedValue({ port: 4242, token: "abc" });
    h.importWorkspace.mockResolvedValue({
      ...workspaceModule,
      configureDeskPictures,
      prepareFieldPlugins,
    } as unknown as WorkspaceModule);

    h.machine.start();
    await flush();

    expect(configureDeskPictures.mock.calls).toEqual([[h.machine.client]]);
    expect(order).toEqual(["pictures", "prepare"]);
  });

  it("hands plugin activation the exact window client before FieldView mounts", async () => {
    const h = harness();
    const prepareFieldPlugins = vi.fn(async () => ({
      generation: -1,
      staged: [],
      bundled: [],
    }));
    const mod = { ...workspaceModule, prepareFieldPlugins } as unknown as WorkspaceModule;
    const rendererParticipant = {
      participantId: "renderer:desktop-test:window-1",
      incarnation: "renderer:desktop-test:window-1:document-1",
    };
    h.getConnection.mockResolvedValue({ port: 4242, token: "abc", rendererParticipant });
    h.importWorkspace.mockResolvedValue(mod);

    h.machine.start();
    await flush();

    expect(prepareFieldPlugins).toHaveBeenCalledWith({
      request: expect.any(Function),
      subscribe: expect.any(Function),
      pluginClientBackend: { windowClient: h.clientStub },
      windowId: rendererParticipant.participantId,
    });
    expect(h.machine.ready?.rendererParticipant).toEqual(rendererParticipant);
  });

  it("closes a staged plugin runtime even before the document-ready checkpoint", async () => {
    const h = harness();
    const prepared = deferred<Awaited<ReturnType<WorkspaceModule["prepareFieldPlugins"]>>>();
    const close = vi.fn(async () => undefined);
    const mod = {
      ...workspaceModule,
      prepareFieldPlugins: () => prepared.promise,
    } as unknown as WorkspaceModule;
    h.getConnection.mockResolvedValue({ port: 4242, token: "abc" });
    h.importWorkspace.mockResolvedValue(mod);
    h.machine.start();
    await flush();
    expect(h.machine.ready).toBeNull();

    const closing = h.machine.closePlugins();
    prepared.resolve({
      generation: 7,
      staged: [],
      bundled: [],
      runtime: { close } as unknown as Awaited<
        ReturnType<WorkspaceModule["prepareFieldPlugins"]>
      >["runtime"] &
        object,
    });
    await closing;
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("goes on to save the board when the plugins cannot leave: fieldd refuses, or is gone (2026-12-16)", async () => {
    const closes = [
      () => Promise.reject(new Error("client closed")),
      () => new Promise<void>(() => undefined),
    ];
    for (const [i, close] of closes.entries()) {
      const h = harness();
      const prepared = { generation: 7, staged: [], bundled: [], runtime: { close } };
      h.getConnection.mockResolvedValue({ port: 4242, token: "abc" });
      h.importWorkspace.mockResolvedValue({
        ...workspaceModule,
        prepareFieldPlugins: async () => prepared,
      } as unknown as WorkspaceModule);
      h.machine.start();
      await flush();
      let closed = false;
      void h.machine.closePlugins().then(() => {
        closed = true;
      });
      await vi.advanceTimersByTimeAsync(0);
      expect(closed, String(i)).toBe(i === 0);
      await vi.advanceTimersByTimeAsync(PLUGINS_CLOSE_MS);
      expect(closed, String(i)).toBe(true);
    }
  });

  it("emits the boot performance marks in order (bootstrap before the later workspace resolve)", async () => {
    const h = harness();
    const conn = deferred<{ port: number; token: string }>();
    const ws = deferred<WorkspaceModule>();
    h.getConnection.mockReturnValue(conn.promise);
    h.importWorkspace.mockReturnValue(ws.promise);

    h.machine.start();
    await flush();
    conn.resolve({ port: 4242, token: "abc" }); // fieldd-ready before...
    await flush();
    ws.resolve(workspaceModule); // ...workspace-import-end (scripted: connection first)
    await flush();
    firstManager().emit({ phase: "ready", loading: null });
    await flush();
    await feedCleanFrames(h);

    expect(h.machine.view().phase).toBe("interactive");
    expect(h.marks).toEqual([
      "vf:renderer:workspace-import-start",
      "vf:renderer:fieldd-ready",
      "vf:renderer:workspace-import-end",
      "vf:renderer:document-ready",
      "vf:renderer:warm-end",
      "vf:renderer:stable",
      "vf:renderer:interactive",
    ]);
  });

  it("logs each step of a good start once, in the machine's own words, as renderer.boot.stage (item 281)", async () => {
    // While a start goes well the bar alone speaks (DESIGN.md §8 "The boot splash"): the steps' words are
    // VibeField's insides, so they go to the log, one line a step, and never to the screen.
    const h = harness();
    h.getConnection.mockResolvedValue({ port: 4242, token: "abc" });
    h.importWorkspace.mockResolvedValue(workspaceModule);
    h.machine.start();
    await flush();
    const mgr = firstManager();
    // the warming passes the DocManager's step through with each progress tick: one line for the step
    mgr.emit({ phase: "loading", loading: { stage: "fetching board", progress: 0.25 } });
    mgr.emit({ phase: "loading", loading: { stage: "fetching board", progress: 0.4 } });
    mgr.emit({ phase: "loading", loading: { stage: "drawing the board", progress: 0.6 } });
    mgr.emit({ phase: "ready", loading: null });
    await flush();
    await feedCleanFrames(h);
    expect(h.machine.view().phase).toBe("interactive");

    const steps = h.info.mock.calls
      .filter(([event]) => event === "renderer.boot.stage")
      .map(([, , attrs]) => attrs);
    expect(steps).toEqual([
      { stage: "waking the daemon", phase: "requesting-bootstrap" },
      { stage: "loading the field", phase: "connecting-fieldd" },
      { stage: "staging plugins", phase: "opening-document" },
      { stage: "opening doc", phase: "opening-document" },
      { stage: "fetching board", phase: "warming" },
      { stage: "drawing the board", phase: "warming" },
      { stage: "settling", phase: "stabilizing" },
    ]);
    // the boot's marks stand as they were, one per phase, and carry no step's words
    expect(h.marks.some((name) => name.includes(" "))).toBe(false);
  });

  it("resets the stability streak on a long frame, then reveals after N consecutive clean frames", async () => {
    const h = harness({ stableFrames: 3, frameBudgetMs: 16 });
    await bootToStabilizing(h);
    expect(h.machine.view().phase).toBe("stabilizing");

    h.fireFrame(10); // clean (Δ10 ≤ 16) → streak 1
    expect(h.machine.view().phase).toBe("stabilizing");
    h.fireFrame(100); // hitch (Δ90 > 16) → streak resets to 0
    expect(h.machine.view().phase).toBe("stabilizing"); // no reveal mid-hitch

    h.fireFrame(110); // streak 1
    h.fireFrame(120); // streak 2
    h.fireFrame(130); // streak 3 → reveal
    await flush();
    expect(h.machine.view().phase).toBe("interactive");
    expect(h.machine.view().degradedReveal).toBe(false);
  });

  it("forces a logged degraded reveal when the stability cap expires without enough clean frames", async () => {
    const h = harness({ stableFrames: 10, frameBudgetMs: 16, stabilityCapMs: 50 });
    await bootToStabilizing(h);

    h.fireFrame(5); // one clean frame — never reaches the 10-frame streak
    expect(h.machine.view().phase).toBe("stabilizing");

    await vi.advanceTimersByTimeAsync(50); // the cap fires
    await flush();
    expect(h.machine.view().phase).toBe("interactive");
    expect(h.machine.view().degradedReveal).toBe(true);
    expect(h.warn).toHaveBeenCalledWith(
      "renderer.boot.stability_cap_reached",
      expect.stringContaining("bounded degraded reveal"),
    );
  });

  it("surfaces an unavailable+retryable state when bootstrap fails, and retry resumes from the failed step", async () => {
    const h = harness();
    h.getConnection
      .mockRejectedValueOnce(new Error("daemon unreachable"))
      .mockResolvedValue({ port: 4242, token: "abc" });
    const ws = deferred<WorkspaceModule>();
    h.importWorkspace.mockReturnValue(ws.promise);

    h.machine.start();
    await flush();
    const failed = h.machine.view().unavailable;
    expect(failed).not.toBeNull();
    expect(failed?.phase).toBe("requesting-bootstrap");
    // ONE sentence, whatever failed (DESIGN.md §9, item 280); what failed goes to the log, whole
    expect(failed?.reason).toBe(FAILED_START);
    expect(h.error).toHaveBeenCalledWith(
      "renderer.boot.failed",
      expect.any(String),
      expect.objectContaining({ message: "daemon unreachable" }),
      { phase: "requesting-bootstrap" },
    );
    expect(failed?.retryable).toBe(true);

    // retry() re-enters run() — completed checkpoints skip, so the workspace import (which
    // already fired on the first attempt) is NOT repeated; only the failed connection retries.
    h.machine.retry();
    ws.resolve(workspaceModule);
    await flush();
    const mgr = firstManager();
    mgr.emit({ phase: "ready", loading: null });
    await flush();
    await feedCleanFrames(h);

    expect(h.machine.view().phase).toBe("interactive");
    expect(h.machine.view().unavailable).toBeNull();
    expect(h.importWorkspace).toHaveBeenCalledTimes(1);
    expect(h.getConnection).toHaveBeenCalledTimes(2);
  });

  it("retries a failed workspace import from scratch — the failed fetch does not poison retry", async () => {
    // The design gap this slot originally anticipated (a cached rejected workspacePromise
    // making a failed import permanently un-retryable) is CLOSED in the current machine:
    // the `mod = await workspacePromise` catch resets `workspacePromise = null` ("a failed
    // fetch must not poison retry"). This pins that actual behavior — retry re-imports and
    // proceeds — while the connection checkpoint (which already succeeded) stays resumed.
    const h = harness();
    h.getConnection.mockResolvedValue({ port: 4242, token: "abc" });
    h.importWorkspace
      .mockRejectedValueOnce(new Error("workspace chunk failed"))
      .mockResolvedValue(workspaceModule);

    h.machine.start();
    await flush();
    const first = h.machine.view().unavailable;
    expect(first).not.toBeNull();
    expect(first?.reason).toBe(FAILED_START);
    expect(first?.phase).toBe("connecting-fieldd"); // failed at the workspace await, client made
    expect(h.error).toHaveBeenCalledWith(
      "renderer.boot.failed",
      expect.any(String),
      expect.objectContaining({ message: "workspace chunk failed" }),
      { phase: "connecting-fieldd" },
    );

    h.machine.retry();
    await flush();
    const mgr = firstManager(); // the retry re-imported and constructed the DocManager
    mgr.emit({ phase: "ready", loading: null });
    await flush();
    await feedCleanFrames(h);

    expect(h.machine.view().phase).toBe("interactive");
    expect(h.machine.view().unavailable).toBeNull();
    expect(h.importWorkspace).toHaveBeenCalledTimes(2); // re-imported — the reset let retry re-fetch
    expect(h.getConnection).toHaveBeenCalledTimes(1); // bootstrap checkpoint stayed resumed
  });

  // Item 280: what a person read when a start failed, cause by cause, as ob-foundation traced them on main
  // (2026-11-10 01:11Z): Electron's wrapping, the error's class name, then main's message (fieldd's own stderr tail
  // after an exit). The last is custody's cause (the keychain did not answer). None of it may reach the reason the
  // splash, the Setup Assistant's desk line and the switch draw (DESIGN.md §9, VibeField's insides).
  const WRAPPED = (thrown: string): Error =>
    new Error(`Error invoking remote method '${IPC_CHANNELS.windowBootstrap}': ${thrown}`);
  const TODAY = [
    "SupervisorError: fieldd did not come up within 20000ms (last probe: connect ECONNREFUSED 127.0.0.1:4242)",
    "SupervisorError: fieldd exited before readiness (code 1, signal null)\nfieldd failed to start: pairing verification failed",
    "SupervisorError: could not spawn fieldd: Error: spawn EACCES",
    "SupervisorError: a live fieldd from a different development build already owns this data root",
    "Error: fieldd crash loop: 3 automatic restarts did not keep it up",
    "Error: fieldd supervisor is unavailable",
    "Error: fieldd bin missing (build it): /Applications/VibeField.app/Contents/Resources/fieldd/bin.js",
    "Error: window bootstrap refused: unregistered sender",
    "Error: fieldd was not started",
  ];
  it.each(TODAY)("says one sentence for a failed start, none of its words: %s", async (thrown) => {
    const h = harness();
    const refusal = WRAPPED(thrown);
    h.getConnection.mockRejectedValueOnce(refusal);
    h.importWorkspace.mockReturnValue(deferred<WorkspaceModule>().promise);

    h.machine.start();
    await flush();
    const reason = h.machine.view().unavailable?.reason;
    expect(FAILED_START).toBe("VibeField couldn't start.");
    expect(reason).toBe(FAILED_START);
    // the wrapping, the class's name, the daemon, its code and its signal, and main's own words: none is drawn
    for (const word of INSIDE_WORDS) {
      expect(reason).not.toContain(word);
    }
    // what failed is in the log, whole: the very error main sent, at the step where the boot stopped
    expect(h.error).toHaveBeenCalledTimes(1);
    expect(h.error).toHaveBeenCalledWith("renderer.boot.failed", expect.any(String), refusal, {
      phase: "requesting-bootstrap",
    });
  });

  it("says the same one sentence whatever a failed start's message holds, words no row has seen included", async () => {
    // The nine above are a sample of today's, never the list: once OB's custody lands a start can fail in words of a
    // pairing or a signed code (VF-PM, 2026-11-10 02:21Z), and any message at all says only the sentence.
    const h = harness();
    const unseen = WRAPPED(
      "CustodyError: the floor refused this pairing: the signed code did not verify (quarantine 7f3a)",
    );
    h.getConnection.mockRejectedValueOnce(unseen);
    h.importWorkspace.mockReturnValue(deferred<WorkspaceModule>().promise);

    h.machine.start();
    await flush();
    expect(h.machine.view().unavailable?.reason).toBe(FAILED_START);
    expect(h.error).toHaveBeenCalledWith("renderer.boot.failed", expect.any(String), unseen, {
      phase: "requesting-bootstrap",
    });
  });

  it("start() is idempotent and retry() is a no-op unless unavailable", async () => {
    const h = harness();
    h.getConnection.mockReturnValue(new Promise<{ port: number; token: string }>(() => {}));
    h.importWorkspace.mockReturnValue(new Promise<WorkspaceModule>(() => {}));

    h.machine.start();
    h.machine.start(); // second call must not re-run
    expect(h.importWorkspace).toHaveBeenCalledTimes(1);
    expect(h.getConnection).toHaveBeenCalledTimes(1);

    // parked in requesting-bootstrap (not unavailable) → retry() does nothing
    h.machine.retry();
    expect(h.getConnection).toHaveBeenCalledTimes(1);
    expect(h.importWorkspace).toHaveBeenCalledTimes(1);

    // retry() on a machine that never started is equally inert
    const fresh = harness();
    fresh.machine.retry();
    expect(fresh.importWorkspace).not.toHaveBeenCalled();
    expect(fresh.machine.view().phase).toBe("requesting-bootstrap");
  });

  // 2026-12-19 — Delete all data: the person minted where a deleted one stood carries `afterDeletion`, and the first
  // window that opens for them forgets what its own storage kept of the person before (window-leftovers.ts, which
  // also holds it to once).
  const bootWith = async (
    profile: Record<string, unknown>,
    over: { forceOnboarding?: boolean; forget?: () => Promise<boolean> } = {},
  ) => {
    const forgetPersonBefore = vi.fn(over.forget ?? (async () => true));
    const h = harness({
      usersUpdate: vi.fn(async () => profile) as never,
      ...(over.forceOnboarding === undefined ? {} : { forceOnboarding: over.forceOnboarding }),
    });
    h.getConnection.mockResolvedValue({ port: 4242, token: "abc" });
    h.importWorkspace.mockResolvedValue({ ...workspaceModule, forgetPersonBefore });
    h.machine.start();
    await flush();
    return { h, forgetPersonBefore };
  };

  it("forgets the person before at the gate, for the one who stands where a deleted person stood", async () => {
    const { h, forgetPersonBefore } = await bootWith({ ...NEW_USER, afterDeletion: true });
    expect(h.machine.view().phase).toBe("onboarding");
    // by this person's own id, before the assistant is handed its window and before any document exists
    expect(forgetPersonBefore).toHaveBeenCalledExactlyOnceWith(NEW_USER.userId);
    expect(FakeManager.instances).toHaveLength(0);
    h.machine.completeOnboarding();
    await flush();
    expect(FakeManager.instances).toHaveLength(1);
    expect(forgetPersonBefore).toHaveBeenCalledOnce();
  });

  it("waits for the forgetting before the assistant shows", async () => {
    const gate = deferred<boolean>();
    const { h } = await bootWith(
      { ...NEW_USER, afterDeletion: true },
      { forget: () => gate.promise },
    );
    expect(h.machine.view().phase).not.toBe("onboarding");
    expect(h.machine.onboarding).toBeNull();
    gate.resolve(true);
    await flush();
    expect(h.machine.view().phase).toBe("onboarding");
  });

  it("a window that could not forget still shows the assistant, and says so in the log", async () => {
    const { h } = await bootWith(
      { ...NEW_USER, afterDeletion: true },
      {
        forget: async () => {
          throw new Error("storage refused");
        },
      },
    );
    expect(h.machine.view().phase).toBe("onboarding");
    expect(h.warn).toHaveBeenCalledWith(
      "renderer.boot.leftovers_kept",
      expect.any(String),
      expect.objectContaining({ reason: "storage refused" }),
    );
  });

  it("forgets nothing for anyone else: a new person, one who finished setup, a forced preview", async () => {
    expect((await bootWith(NEW_USER)).forgetPersonBefore).not.toHaveBeenCalled();
    FakeManager.instances = [];
    const finished = { ...NEW_USER, afterDeletion: true, onboarded: true };
    expect((await bootWith(finished)).forgetPersonBefore).not.toHaveBeenCalled();
    FakeManager.instances = [];
    const preview = await bootWith(finished, { forceOnboarding: true });
    expect(preview.h.machine.view().phase).toBe("onboarding");
    expect(preview.forgetPersonBefore).not.toHaveBeenCalled();
  });

  it("holds the gate for an older workspace that has no such door", async () => {
    const h = harness({ usersUpdate: vi.fn(async () => ({ ...NEW_USER, afterDeletion: true })) });
    await bootToOnboarding(h);
    expect(h.machine.view().phase).toBe("onboarding");
  });

  it("holds in `onboarding` for a user who has not been through setup, and resumes on demand", async () => {
    const usersUpdate = vi.fn(async () => NEW_USER);
    const h = harness({ usersUpdate });
    const phases: BootPhase[] = [];
    h.machine.subscribe(() => {
      const p = h.machine.view().phase;
      if (phases[phases.length - 1] !== p) phases.push(p);
    });
    await bootToOnboarding(h);

    expect(h.machine.view().phase).toBe("onboarding");
    // The empty update IS the read — the same door the wizard writes through.
    expect(usersUpdate).toHaveBeenCalledWith({});
    expect(h.machine.onboarding?.profile).toEqual(NEW_USER);
    // The hold is BEFORE the document: the wizard owns the window alone.
    expect(FakeManager.instances).toHaveLength(0);
    expect(h.machine.client).not.toBeNull(); // ...but the client is live for its panes

    h.machine.completeOnboarding();
    await flush();
    // AO-D2 — the answers released the hold, and the wizard keeps the window:
    // its input stays while the document opens behind its glass.
    expect(h.machine.onboarding?.profile).toEqual(NEW_USER);
    expect(FakeManager.instances).toHaveLength(1);
    firstManager().emit({ phase: "ready", loading: null });
    await flush();
    await feedCleanFrames(h);

    // Warm and stable, the desk waits for the wizard's last beat...
    expect(h.machine.view().phase).toBe("handing-over");
    h.machine.revealDesk();
    await flush();
    // ...and only then is it revealed.
    expect(h.machine.view().phase).toBe("interactive");
    expect(phases).toEqual([
      "requesting-bootstrap",
      "connecting-fieldd",
      "onboarding",
      "opening-document",
      "warming",
      "stabilizing",
      "handing-over",
      "interactive",
    ]);
  });

  it("holds the reveal at `handing-over` until the wizard's beat ends — `interactive` keeps meaning revealed (AO-D2)", async () => {
    const h = harness({ usersUpdate: vi.fn(async () => NEW_USER) });
    await bootToOnboarding(h);
    h.machine.completeOnboarding();
    await flush();
    firstManager().emit({ phase: "ready", loading: null });
    await flush();
    await feedCleanFrames(h);

    expect(h.machine.view().phase).toBe("handing-over");
    // The desk is stable, but the reveal's mark waits for the reveal itself.
    expect(h.marks).toContain("vf:renderer:stable");
    expect(h.marks).not.toContain("vf:renderer:interactive");
    await vi.advanceTimersByTimeAsync(60_000); // no timer stands in for the wizard
    expect(h.machine.view().phase).toBe("handing-over");

    h.machine.revealDesk();
    h.machine.revealDesk(); // twice is once
    await flush();
    expect(h.machine.view().phase).toBe("interactive");
    expect(h.marks.filter((name) => name === "vf:renderer:interactive")).toHaveLength(1);
  });

  it("keeps a hand-over given early: a wizard done before its desk was ready reveals it the moment it is stable", async () => {
    // The wizard's beat can end first (a second user has none): the desk then
    // reveals the moment it is stable, with no `handing-over` at all.
    const early = harness({ usersUpdate: vi.fn(async () => NEW_USER) });
    const seen: BootPhase[] = [];
    early.machine.subscribe(() => seen.push(early.machine.view().phase));
    await bootToOnboarding(early);
    early.machine.completeOnboarding();
    early.machine.revealDesk();
    await flush();
    firstManager().emit({ phase: "ready", loading: null });
    await flush();
    await feedCleanFrames(early);
    expect(early.machine.view().phase).toBe("interactive");
    expect(seen).not.toContain("handing-over");
  });

  it("holds a returning boot at `handing-over` too, until its ground has opened onto the desk (FG-2)", async () => {
    const h = harness({
      usersUpdate: vi.fn(async () => ({ ...NEW_USER, onboarded: true })),
      ground: "held",
    });
    await bootToOnboarding(h);
    expect(h.machine.onboarding).toBeNull();
    firstManager().emit({ phase: "ready", loading: null });
    await flush();
    await feedCleanFrames(h);

    expect(h.machine.view().phase).toBe("handing-over");
    expect(h.marks).toContain("vf:renderer:stable");
    expect(h.marks).not.toContain("vf:renderer:interactive");
    await vi.advanceTimersByTimeAsync(60_000); // only the ground releases it
    expect(h.machine.view().phase).toBe("handing-over");

    h.machine.revealDesk();
    h.machine.revealDesk(); // twice is once
    await flush();
    expect(h.machine.view().phase).toBe("interactive");
    expect(h.marks.filter((name) => name === "vf:renderer:interactive")).toHaveLength(1);
  });

  it("stands a returning boot's splash 700ms from its first frame before it hands over — a floor, never a stage (FG-L6)", async () => {
    const h = harness({ floorMs: 700, ground: "held" });
    await bootToStabilizing(h); // start() at clock 0
    await feedCleanFrames(h); // stable at clock 24
    expect(h.machine.view()).toMatchObject({ phase: "stabilizing", stage: "settling" });
    await vi.advanceTimersByTimeAsync(675);
    await flush();
    expect(h.machine.view().phase).toBe("stabilizing");
    await vi.advanceTimersByTimeAsync(1);
    await flush();
    expect(h.machine.view().phase).toBe("handing-over");
  });

  it("adds no floor to a boot slower than it, nor to a hidden window", async () => {
    const slow = harness({ floorMs: 700, ground: "held" });
    await bootToStabilizing(slow);
    // A clean streak that ends past the floor (the first delta, from 0, is long).
    for (const at of [990, 998, 1006, 1014]) slow.fireFrame(at);
    await flush();
    expect(slow.machine.view().phase).toBe("handing-over");

    FakeManager.instances = [];
    const hidden = harness({ floorMs: 700, ground: "held", isHidden: () => true });
    await bootToStabilizing(hidden); // a hidden window judges no frames, and stands no splash
    expect(hidden.machine.view().phase).toBe("handing-over");
  });

  it("the development preview reopens a fresh wizard without changing the durable profile", async () => {
    const durableProfile = {
      ...NEW_USER,
      color: "accent-5",
      setupVariant: "second-user",
      onboarded: true,
    };
    const usersUpdate = vi.fn(async () => durableProfile);
    const h = harness({ forceOnboarding: true, usersUpdate });

    await bootToOnboarding(h);

    expect(h.machine.view().phase).toBe("onboarding");
    expect(h.machine.onboarding?.profile).toEqual(NEW_USER);
    expect(durableProfile).toEqual({
      ...NEW_USER,
      color: "accent-5",
      setupVariant: "second-user",
      onboarded: true,
    });

    h.machine.completeOnboarding();
    await flush();
  });

  it("completeOnboarding is idempotent, and inert on a machine that is not holding", async () => {
    const h = harness({ usersUpdate: vi.fn(async () => NEW_USER) });
    h.machine.completeOnboarding(); // never started — must not throw or arm anything
    await bootToOnboarding(h);
    h.machine.completeOnboarding();
    h.machine.completeOnboarding(); // the second release must not double-advance
    await flush();
    expect(h.machine.view().phase).toBe("warming");
    expect(FakeManager.instances).toHaveLength(1);
    h.machine.completeOnboarding(); // long past the hold — still inert
    await flush();
    expect(h.machine.view().phase).toBe("warming");
  });

  it.each([
    ["there is no supervisor bridge at all", undefined],
    ["the supervisor refuses the read", vi.fn(async () => Promise.reject(new Error("locked")))],
    [
      "the record says setup is already done",
      vi.fn(async () => ({ ...NEW_USER, onboarded: true })),
    ],
    ["the answer is not a record", vi.fn(async () => "who knows" as never)],
    ["the record has no readable flag", vi.fn(async () => ({ name: "james" }) as never)],
  ])("skips the wizard when %s — boot is never blocked by it", async (_case, usersUpdate) => {
    const h = harness(usersUpdate === undefined ? {} : { usersUpdate });
    const phases: BootPhase[] = [];
    h.machine.subscribe(() => {
      const p = h.machine.view().phase;
      if (phases[phases.length - 1] !== p) phases.push(p);
    });
    await bootToOnboarding(h);

    expect(phases).not.toContain("onboarding");
    expect(h.machine.onboarding).toBeNull();
    firstManager().emit({ phase: "ready", loading: null });
    await flush();
    await feedCleanFrames(h);
    expect(h.machine.view().phase).toBe("interactive");
    expect(h.machine.view().unavailable).toBeNull();
  });

  it("logs the reason it skipped when the supervisor refuses the read", async () => {
    const h = harness({
      usersUpdate: vi.fn(async () => Promise.reject(new Error("users.json is locked"))),
    });
    await bootToOnboarding(h);
    expect(h.warn).toHaveBeenCalledWith(
      "renderer.boot.onboarding_skipped",
      expect.stringContaining("refused"),
      expect.objectContaining({ reason: expect.stringContaining("users.json is locked") }),
    );
  });

  it("re-derives the flag on retry — a completed wizard never reopens", async () => {
    // The wizard's last act flips the durable flag, so the record ITSELF is
    // what keeps the phase shut. Nothing here remembers "already shown".
    const usersUpdate = vi
      .fn<NonNullable<FieldHost["usersUpdate"]>>()
      .mockResolvedValueOnce(NEW_USER)
      .mockResolvedValue({ ...NEW_USER, onboarded: true });
    const h = harness({ usersUpdate });
    const phases: BootPhase[] = [];
    h.machine.subscribe(() => {
      const p = h.machine.view().phase;
      if (phases[phases.length - 1] !== p) phases.push(p);
    });
    await bootToOnboarding(h);
    expect(h.machine.view().phase).toBe("onboarding");

    // The wizard finishes, and the very next step of the boot fails — the one
    // way to reach retry() from PAST the hold.
    FakeManager.failNext = true;
    h.machine.completeOnboarding();
    await flush();
    const failed = h.machine.view().unavailable;
    expect(failed?.reason).toBe(FAILED_START);
    expect(h.error).toHaveBeenCalledWith(
      "renderer.boot.failed",
      expect.any(String),
      expect.objectContaining({ message: "document open failed" }),
      { phase: failed?.phase },
    );

    h.machine.retry();
    await flush();
    // Re-read (2 calls now), and no second visit to the wizard's questions...
    expect(usersUpdate).toHaveBeenCalledTimes(2);
    expect(phases.filter((p) => p === "onboarding")).toHaveLength(1);
    // ...while the wizard already on screen keeps the window (AO-D2): its
    // Setting up said why the desk failed and offered this very retry.
    expect(h.machine.onboarding?.profile).toEqual(NEW_USER);

    firstManager().emit({ phase: "ready", loading: null });
    await flush();
    await feedCleanFrames(h);
    expect(h.machine.view().phase).toBe("handing-over");
    h.machine.revealDesk();
    await flush();
    expect(h.machine.view().phase).toBe("interactive");
  });

  it("view() returns a stable reference between notifications (useSyncExternalStore contract)", () => {
    const h = harness();
    h.getConnection.mockReturnValue(new Promise<{ port: number; token: string }>(() => {}));
    h.importWorkspace.mockReturnValue(new Promise<WorkspaceModule>(() => {}));

    const before = h.machine.view();
    expect(h.machine.view()).toBe(before); // no state change → identical snapshot

    h.machine.start(); // patches the view → a fresh snapshot replaces it
    expect(h.machine.view()).not.toBe(before);

    const parked = h.machine.view();
    expect(h.machine.view()).toBe(parked); // stable again while bootstrap is pending
  });
});
